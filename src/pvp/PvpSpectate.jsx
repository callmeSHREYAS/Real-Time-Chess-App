import { useEffect, useRef, useState } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import { io } from 'socket.io-client'
import { Color } from '../computer/engine/board.js'
import PvpChessBoard from './PvpChessBoard'

const FINISHED_STATUSES = new Set(['checkmate-white', 'checkmate-black', 'stalemate', 'ended'])

function getViewerSnapshot({ matchId, board, turn, status }) {
  return {
    matchId,
    board,
    currentTurn: turn,
    gameStatus: status,
    yourColor: Color.White,
    yourName: 'White',
    opponentName: 'Black',
    gameState: {},
    enPassantSquare: null,
    capturedWhite: [],
    capturedBlack: [],
  }
}

export default function PvpSpectate() {
  const location = useLocation()
  const navigate = useNavigate()
  const initialMatchId = typeof location.state?.matchId === 'string'
    ? location.state.matchId.trim()
    : ''
  const socketRef = useRef(null)
  const [matchId, setMatchId] = useState(initialMatchId)
  const matchIdRef = useRef(initialMatchId)
  const [matchInput, setMatchInput] = useState(initialMatchId)
  const [snapshot, setSnapshot] = useState(null)
  const [message, setMessage] = useState('')
  const [error, setError] = useState('')
  const [connectionState, setConnectionState] = useState('reconnecting')
  const connectionStateRef = useRef('reconnecting')

  useEffect(() => {
    const socket = io(import.meta.env.VITE_PVP_URL || window.location.origin, {
      transports: ['websocket'],
      autoConnect: false,
      reconnection: true,
      reconnectionDelay: 1000,
      reconnectionDelayMax: 10000,
      randomizationFactor: 0.5,
      timeout: 5000,
    })
    socketRef.current = socket

    function updateConnectionState(state) {
      connectionStateRef.current = state
      setConnectionState(state)
    }

    function onConnect() {
      const requestedMatchId = matchIdRef.current.trim()
      if (!requestedMatchId) return
      updateConnectionState('reconnecting')
      setMessage('Connected. Refreshing the snapshot; the board is not live until it arrives.')
      setError('')
      socket.emit('spectate', { matchId: requestedMatchId })
    }

    function onDisconnect() {
      if (connectionStateRef.current === 'ended' || connectionStateRef.current === 'error') return
      updateConnectionState('reconnecting')
      setMessage('Connection lost. Showing the last position (not live) while reconnecting...')
      setError('')
    }

    function onSnapshot(game) {
      if (!game || game.matchId !== matchIdRef.current) return
      const isEnded = FINISHED_STATUSES.has(game.status)
      setSnapshot(getViewerSnapshot(game))
      setMatchId(game.matchId)
      matchIdRef.current = game.matchId
      updateConnectionState(isEnded ? 'ended' : 'live')
      setMessage(isEnded ? 'This match has ended.' : '')
      setError('')
      if (isEnded) socket.disconnect()
    }

    function onMove(game) {
      if (!game || game.matchId !== matchIdRef.current) return
      setSnapshot(getViewerSnapshot(game))
      setMatchId(game.matchId)
      const isEnded = FINISHED_STATUSES.has(game.status)
      updateConnectionState(isEnded ? 'ended' : 'live')
      setMessage(isEnded ? 'This match has ended.' : '')
      setError('')
    }

    function onSpectateError({ reason } = {}) {
      updateConnectionState('error')
      setError(reason === 'not_found' ? 'That match could not be found.' : 'Could not load this match.')
      setMessage('')
      if (reason === 'not_found') socket.disconnect()
    }

    function onSpectateEnded({ reason } = {}, acknowledge) {
      updateConnectionState('ended')
      setMessage(reason || 'This match has ended.')
      setError('')
      acknowledge?.()
    }

    function onConnectError() {
      if (connectionStateRef.current === 'ended' || connectionStateRef.current === 'error') return
      updateConnectionState('reconnecting')
      setMessage('Could not connect. Retrying...')
    }

    socket.on('connect', onConnect)
    socket.on('disconnect', onDisconnect)
    socket.on('spectate-snapshot', onSnapshot)
    socket.on('spectate-move', onMove)
    socket.on('spectate-error', onSpectateError)
    socket.on('spectate-ended', onSpectateEnded)
    socket.on('connect_error', onConnectError)

    if (matchIdRef.current) {
      setMessage('Connecting to match...')
      socket.connect()
    }

    return () => {
      socket.off('connect', onConnect)
      socket.off('disconnect', onDisconnect)
      socket.off('spectate-snapshot', onSnapshot)
      socket.off('spectate-move', onMove)
      socket.off('spectate-error', onSpectateError)
      socket.off('spectate-ended', onSpectateEnded)
      socket.off('connect_error', onConnectError)
      socket.disconnect()
      socketRef.current = null
    }
  }, [])

  function joinMatch(event) {
    event.preventDefault()
    const requestedMatchId = matchInput.trim()
    if (!requestedMatchId) {
      setError('Enter a match ID to spectate.')
      connectionStateRef.current = 'error'
      setConnectionState('error')
      return
    }

    matchIdRef.current = requestedMatchId
    setMatchId(requestedMatchId)
    setSnapshot(null)
    setError('')
    setMessage('Connecting to match...')
    connectionStateRef.current = 'reconnecting'
    setConnectionState('reconnecting')
    const socket = socketRef.current
    if (socket?.connected) {
      socket.emit('spectate', { matchId: requestedMatchId })
    } else {
      socket?.connect()
    }
  }

  function leaveSpectating() {
    socketRef.current?.emit('spectate-leave')
    socketRef.current?.disconnect()
    navigate('/pvp')
  }

  return (
    <main style={styles.container}>
      <form style={styles.form} onSubmit={joinMatch}>
        <label style={styles.label} htmlFor="spectate-match-id">Match ID</label>
        <input
          id="spectate-match-id"
          value={matchInput}
          onChange={event => setMatchInput(event.target.value)}
          placeholder="Enter match ID"
          style={styles.input}
        />
        <button type="submit" style={styles.button}>Spectate</button>
      </form>

      {message && <p role="status" style={styles.status}>{message}</p>}
      {connectionState === 'live' && matchId && (
        <p role="status" style={styles.status}>Live: {matchId}</p>
      )}
      {connectionState === 'error' && error && <p role="alert" style={styles.error}>{error}</p>}
      {snapshot && (
        <div style={connectionState === 'reconnecting' ? styles.staleBoard : undefined}>
          <PvpChessBoard snapshot={snapshot} onSubmitMove={() => {}} error="" readOnly />
        </div>
      )}
      <button type="button" style={styles.back} onClick={leaveSpectating}>
        Back to PvP
      </button>
    </main>
  )
}

const styles = {
  container: {
    minHeight: '100vh',
    display: 'flex',
    flexDirection: 'column',
    alignItems: 'center',
    justifyContent: 'center',
    gap: '20px',
    padding: '24px',
    boxSizing: 'border-box',
    backgroundColor: '#1a1a1a',
  },
  form: {
    width: 'min(100%, 520px)',
    display: 'flex',
    alignItems: 'center',
    gap: '10px',
  },
  label: {
    color: '#b8a58c',
    fontFamily: 'monospace',
    whiteSpace: 'nowrap',
  },
  input: {
    flex: 1,
    minWidth: 0,
    padding: '12px',
    border: '1px solid #594734',
    borderRadius: '6px',
    backgroundColor: '#24201c',
    color: '#f0d9b5',
    fontFamily: 'monospace',
  },
  button: {
    padding: '12px 16px',
    border: '1px solid #b58863',
    borderRadius: '6px',
    backgroundColor: '#3c2f24',
    color: '#f0d9b5',
    cursor: 'pointer',
    fontFamily: 'monospace',
  },
  status: { color: '#b8a58c', fontFamily: 'monospace' },
  error: { color: '#f0a500', fontFamily: 'monospace' },
  staleBoard: { filter: 'grayscale(1)', opacity: 0.55, pointerEvents: 'none' },
  back: {
    padding: '10px 18px',
    border: '1px solid #444',
    borderRadius: '6px',
    background: 'none',
    color: '#888',
    cursor: 'pointer',
    fontFamily: 'monospace',
  },
}
