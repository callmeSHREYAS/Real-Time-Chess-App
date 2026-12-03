function getSpectatorRoom(matchId) {
    return `match:${matchId}`
}

export function registerSpectateHandlers(
    socket,
    { getGame },
) {
    socket.on('spectate', async (payload = {}) => {
        const requestedMatchId = typeof payload?.matchId === 'string'
            ? payload.matchId.trim()
            : ''
        if (!requestedMatchId) {
            socket.emit('spectate-error', { reason: 'Enter a valid match ID.' })
            return
        }

        let joinedMatchId
        try {
            const game = await getGame(requestedMatchId)
            if (!game) {
                socket.emit('spectate-error', { reason: 'That match could not be found.' })
                return
            }

            const previousMatchId = socket.data.spectatingMatchId
            if (previousMatchId && previousMatchId !== game.matchId) {
                await socket.leave(getSpectatorRoom(previousMatchId))
            }

            await socket.join(getSpectatorRoom(game.matchId))
            socket.data.spectatingMatchId = game.matchId
            joinedMatchId = game.matchId

            const snapshot = await getGame(game.matchId)
            if (!snapshot) {
                await socket.leave(getSpectatorRoom(game.matchId))
                delete socket.data.spectatingMatchId
                socket.emit('spectate-error', { reason: 'That match could not be found.' })
                return
            }

            socket.emit('spectate-snapshot', getSpectatorSnapshot(snapshot))
        } catch (error) {
            if (joinedMatchId) {
                await socket.leave(getSpectatorRoom(joinedMatchId))
                delete socket.data.spectatingMatchId
            }
            console.error(`Could not join spectating session for ${requestedMatchId}:`, error)
            socket.emit('spectate-error', { reason: 'Could not load this match right now.' })
        }
    })

    socket.on('spectate-leave', async () => {
        const matchId = socket.data.spectatingMatchId
        if (matchId) {
            await socket.leave(getSpectatorRoom(matchId))
            delete socket.data.spectatingMatchId
        }
        socket.emit('spectate-left')
    })

    socket.on('disconnect', () => {
        delete socket.data.spectatingMatchId
    })
}

function getSpectatorSnapshot(game, status = game.gameStatus) {
    return {
        matchId: game.matchId,
        board: game.board,
        turn: game.currentTurn,
        status,
    }
}

export function publishSpectatorState(io, game, status = game.gameStatus) {
    io.to(getSpectatorRoom(game.matchId)).emit(
        'spectate-move',
        getSpectatorSnapshot(game, status),
    )
}

export async function endSpectating(io, game, reason) {
    const room = getSpectatorRoom(game.matchId)
    publishSpectatorState(io, game, game.gameStatus ?? reason)
    try {
        await new Promise(resolve => {
            io.in(room)
                .timeout(1500)
                .emit('spectate-ended', { reason }, resolve)
        })
    } finally {
        await io.in(room).disconnectSockets(true)
    }
}
