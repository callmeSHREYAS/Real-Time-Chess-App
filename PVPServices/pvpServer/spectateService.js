function getSpectatorRoom(matchId) {
    return `spectators:${matchId}`
}

export function registerSpectateHandlers(
    io,
    socket,
    { getGame, getGameServerUrl, getGameSnapshot, serverId },
) {
    socket.on('spectate-join', async ({ matchId } = {}) => {
        if (typeof matchId !== 'string' || !matchId.trim()) {
            socket.emit('spectate-error', { reason: 'Enter a valid match ID.' })
            return
        }

        try {
            const game = await getGame(matchId.trim())
            if (!game) {
                socket.emit('spectate-error', { reason: 'That match could not be found.' })
                return
            }

            if (game.ownerId !== serverId) {
                socket.emit('spectate-redirect', {
                    matchId: game.matchId,
                    serverUrl: getGameServerUrl(game),
                })
                return
            }

            const previousMatchId = socket.data.spectatingMatchId
            if (previousMatchId && previousMatchId !== game.matchId) {
                await socket.leave(getSpectatorRoom(previousMatchId))
            }

            await socket.join(getSpectatorRoom(game.matchId))
            socket.data.spectatingMatchId = game.matchId
            socket.emit('spectate-state', getGameSnapshot(game))
        } catch (error) {
            console.error(`Could not join spectating session for ${matchId}:`, error)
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

export function publishSpectatorState(io, game, snapshot) {
    io.to(getSpectatorRoom(game.matchId)).emit('spectate-state', snapshot)
}

export async function endSpectating(io, matchId, reason, snapshot) {
    const room = getSpectatorRoom(matchId)
    if (snapshot) publishSpectatorState(io, { matchId }, snapshot)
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
