import { useEffect, useRef, useState } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import { io } from 'socket.io-client'
import { Color } from '../computer/engine/board.js'
import PvpChessBoard from './PvpChessBoard'

function getViewerSnapshot(game) {
  const whitePlayer = game.players.find(player => player.color === Color.White)
  const blackPlayer = game.players.find(player => player.color === Color.Black)
  return {
    ...game,
    yourColor: Color.White,
    yourName: whitePlayer?.name || 'White',
    opponentName: blackPlayer?.name || 'Black',
  }
}

export default function PvpSpectate() {
  const location = useLocation()
  const navigate = useNavigate()
  const initialMatchId = location.state?.matchId || ''
  const socketRef = useRef(null)
  const pendingSocketRef = useRef(null)
  const [matchId, setMatchId] = useState(initialMatchId)
  const [snapshot, setSnapshot] = useState(null)
  const [message, setMessage] = useState('')
  const [error, setError] = useState('')

  useEffect(() => {
    const normalizedMatchId = initialMatchId.trim()
    if (!normalizedMatchId) return undefined

    let activeSocket = null
    let pendingUrl = null

    function connect(url, requestedMatchId) {
      const normalizedUrl = new URL(url, window.location.origin).origin
      if (pendingUrl === normalizedUrl) return
      pendingUrl = normalizedUrl
      setMessage('Connecting to match...')
      setError('')

      const socket = io(normalizedUrl, {
        transports: ['websocket'],
        autoConnect: false,
        reconnection: false,
        timeout: 5000,
      })
      pendingSocketRef.current = socket

      socket.on('connect', () => socket.emit('spectate-join', { matchId: requestedMatchId }))
      socket.on('spectate-redirect', ({ serverUrl, matchId: redirectedMatchId }) => {
        if (!serverUrl || !redirectedMatchId) {
          setError('The game server returned an invalid redirect.')
          return
        }
        if (!activeSocket) activeSocket = socket
        connect(serverUrl, redirectedMatchId)
      })
      socket.on('spectate-state', game => {
        const previousSocket = activeSocket
        activeSocket = socket
        socketRef.current = socket
        pendingSocketRef.current = null
        pendingUrl = null
        setSnapshot(getViewerSnapshot(game))
        setMatchId(game.matchId)
        setMessage('')
        setError('')
        if (previousSocket && previousSocket !== socket) {
          previousSocket.emit('spectate-leave')
          previousSocket.disconnect()
        }
      })
      socket.on('spectate-error', ({ reason }) => {
        setError(reason || 'Could not spectate this match.')
        setMessage('')
      })
      socket.on('spectate-ended', ({ reason }, acknowledge) => {
        setMessage(reason || 'This match has ended.')
        acknowledge?.()
      })
      socket.on('connect_error', () => {
        pendingUrl = null
        pendingSocketRef.current = null
        setError('Could not connect to the game server.')
        setMessage('')
      })
      socket.connect()
    }

    connect(import.meta.env.VITE_PVP_URL || window.location.origin, normalizedMatchId)
    return () => {
      socketRef.current?.emit('spectate-leave')
      socketRef.current?.disconnect()
      pendingSocketRef.current?.disconnect()
      socketRef.current = null
      pendingSocketRef.current = null
    }
  }, [initialMatchId])

  function joinMatch(event) {
    event.preventDefault()
    const requestedMatchId = matchId.trim()
    if (!requestedMatchId) {
      setError('Enter a match ID to spectate.')
      return
    }

    setSnapshot(null)
    setError('')
    setMessage('Connecting to match...')
    const socket = socketRef.current
    if (socket?.connected) {
      socket.emit('spectate-leave')
      socket.emit('spectate-join', { matchId: requestedMatchId })
      return
    }

    navigate('/pvp/spectate', { replace: true, state: { matchId: requestedMatchId } })
  }

  function leaveSpectating() {
    socketRef.current?.emit('spectate-leave')
    socketRef.current?.disconnect()
    pendingSocketRef.current?.disconnect()
    navigate('/pvp')
  }

  return (
    <main style={styles.container}>
      <form style={styles.form} onSubmit={joinMatch}>
        <label style={styles.label} htmlFor="spectate-match-id">Match ID</label>
        <input
          id="spectate-match-id"
          value={matchId}
          onChange={event => setMatchId(event.target.value)}
          placeholder="Enter match ID"
          style={styles.input}
        />
        <button type="submit" style={styles.button}>Spectate</button>
      </form>

      {message && <p role="status" style={styles.status}>{message}</p>}
      {error && <p role="alert" style={styles.error}>{error}</p>}
      {snapshot && (
        <PvpChessBoard
          snapshot={snapshot}
          onSubmitMove={() => {}}
          error=""
          readOnly
        />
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
