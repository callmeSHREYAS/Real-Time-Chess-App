function getSpectatorRoom(matchId) {
    return `match:${matchId}`
}

export function registerSpectateHandlers(
    socket,
    { getGame, getSpectatorSnapshot },
) {
    socket.on('spectate', async (payload = {}) => {
        const requestedMatchId = typeof payload?.matchId === 'string'
            ? payload.matchId.trim()
            : ''
        if (!requestedMatchId) {
            socket.emit('spectate-error', { reason: 'not_found' })
            return
        }

        let joinedMatchId
        try {
            const previousMatchId = socket.data.spectatingMatchId
            if (previousMatchId && previousMatchId !== requestedMatchId) {
                await socket.leave(getSpectatorRoom(previousMatchId))
            }

            await socket.join(getSpectatorRoom(requestedMatchId))
            socket.data.spectatingMatchId = requestedMatchId
            joinedMatchId = requestedMatchId

            const game = await getGame(requestedMatchId)
            const snapshot = game
                ? createSpectatorSnapshot(game)
                : await getSpectatorSnapshot(requestedMatchId)
            if (!snapshot) {
                await socket.leave(getSpectatorRoom(requestedMatchId))
                delete socket.data.spectatingMatchId
                socket.emit('spectate-error', { reason: 'not_found' })
                return
            }

            socket.emit('spectate-snapshot', snapshot)
        } catch (error) {
            if (joinedMatchId) {
                await socket.leave(getSpectatorRoom(joinedMatchId))
                delete socket.data.spectatingMatchId
            }
            console.error(`Could not join spectating session for ${requestedMatchId}:`, error)
            socket.emit('spectate-error', { reason: 'unavailable' })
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

export function createSpectatorSnapshot(game, status = game.gameStatus) {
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
        createSpectatorSnapshot(game, status),
    )
}

export function getSpectatorEndStatus(game) {
    return ['checkmate-white', 'checkmate-black', 'stalemate'].includes(game.gameStatus)
        ? game.gameStatus
        : 'ended'
}

export async function endSpectating(io, game, reason) {
    const room = getSpectatorRoom(game.matchId)
    publishSpectatorState(io, game, getSpectatorEndStatus(game))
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
