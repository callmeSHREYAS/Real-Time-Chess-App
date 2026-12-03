import assert from 'node:assert/strict'
import test from 'node:test'
import { registerSpectateHandlers } from './spectateService.js'

function createSocket() {
    const handlers = new Map()
    const calls = []
    const emitted = []
    return {
        data: {},
        handlers,
        calls,
        emitted,
        on(event, handler) {
            handlers.set(event, handler)
        },
        async join(room) {
            calls.push(['join', room])
        },
        async leave(room) {
            calls.push(['leave', room])
        },
        emit(event, payload) {
            emitted.push({ event, payload })
        },
    }
}

test('joins before reading Redis and safely handles repeated spectate requests', async () => {
    const socket = createSocket()
    registerSpectateHandlers(socket, {
        async getGame(matchId) {
            assert.deepEqual(socket.calls.at(-1), ['join', `match:${matchId}`])
            return { matchId, board: [1], currentTurn: 8, gameStatus: null }
        },
        async getSpectatorSnapshot() {
            return null
        },
    })

    await socket.handlers.get('spectate')({ matchId: 'live-1' })
    await socket.handlers.get('spectate')({ matchId: 'live-1' })

    assert.equal(socket.calls.filter(([operation]) => operation === 'join').length, 2)
    assert.equal(socket.emitted.filter(({ event }) => event === 'spectate-snapshot').length, 2)
    assert.deepEqual(socket.emitted.at(-1), {
        event: 'spectate-snapshot',
        payload: { matchId: 'live-1', board: [1], turn: 8, status: null },
    })
})

test('returns a retained final snapshot after the active game is removed', async () => {
    const socket = createSocket()
    registerSpectateHandlers(socket, {
        async getGame() {
            return null
        },
        async getSpectatorSnapshot(matchId) {
            return { matchId, board: [2], turn: 16, status: 'ended' }
        },
    })

    await socket.handlers.get('spectate')({ matchId: 'ended-1' })

    assert.deepEqual(socket.emitted.at(-1), {
        event: 'spectate-snapshot',
        payload: { matchId: 'ended-1', board: [2], turn: 16, status: 'ended' },
    })
})

test('leaves the room and reports not_found when no snapshot exists', async () => {
    const socket = createSocket()
    registerSpectateHandlers(socket, {
        async getGame() {
            return null
        },
        async getSpectatorSnapshot() {
            return null
        },
    })

    await socket.handlers.get('spectate')({ matchId: 'missing' })

    assert.deepEqual(socket.calls, [
        ['join', 'match:missing'],
        ['leave', 'match:missing'],
    ])
    assert.deepEqual(socket.emitted.at(-1), {
        event: 'spectate-error',
        payload: { reason: 'not_found' },
    })
    assert.equal(socket.data.spectatingMatchId, undefined)
})
