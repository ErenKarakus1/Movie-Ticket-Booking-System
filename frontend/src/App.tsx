import { useCallback, useEffect, useMemo, useState } from 'react'
import { ApiError, api, type Booking, type Hold, type Movie, type Seat, type Showtime, readTokenUser } from './api'
import AppView from './components/AppView'
import { errorMessage } from './utils/format'

const tokenKey = 'reelhouse_token'

function App() {
  const [movies, setMovies] = useState<Movie[]>([])
  const [selectedMovie, setSelectedMovie] = useState<Movie | null>(null)
  const [showtimes, setShowtimes] = useState<Showtime[]>([])
  const [selectedShowtime, setSelectedShowtime] = useState<Showtime | null>(null)
  const [seats, setSeats] = useState<Seat[]>([])
  const [selectedSeatIDs, setSelectedSeatIDs] = useState<string[]>([])
  const [hold, setHold] = useState<Hold | null>(null)
  const [bookings, setBookings] = useState<Booking[]>([])
  const [bookingShowtimes, setBookingShowtimes] = useState<Record<string, Showtime>>({})
  const [lastBookingID, setLastBookingID] = useState('')
  const [orderBookingID, setOrderBookingID] = useState('')
  const [copiedBookingID, setCopiedBookingID] = useState('')
  const [qrBookingID, setQrBookingID] = useState('')
  const [paymentOpen, setPaymentOpen] = useState(false)
  const [token, setToken] = useState(() => localStorage.getItem(tokenKey))
  const [authOpen, setAuthOpen] = useState(false)
  const [authMode, setAuthMode] = useState<'login' | 'register'>('login')
  const [accountOpen, setAccountOpen] = useState(false)
  const [loadingMovies, setLoadingMovies] = useState(true)
  const [loadingShowtimes, setLoadingShowtimes] = useState(false)
  const [loadingSeats, setLoadingSeats] = useState(false)
  const [liveSeatsConnected, setLiveSeatsConnected] = useState(false)
  const [busy, setBusy] = useState(false)
  const [notice, setNotice] = useState('')
  const [error, setError] = useState('')

  const user = token ? readTokenUser(token) : null
  const holdSeats = useMemo(() => seats.filter((seat) => hold?.seat_ids.includes(seat.id)), [hold, seats])
  const totalPrice = (selectedShowtime?.price_cents ?? 0) * (hold ? hold.seat_ids.length : selectedSeatIDs.length)

  const loadMovies = useCallback(async () => {
    setLoadingMovies(true)
    try {
      setMovies(await api<Movie[]>('/movies'))
      setError('')
    } catch (err) {
      setError(errorMessage(err))
    } finally {
      setLoadingMovies(false)
    }
  }, [])

  const loadBookings = useCallback(async (currentToken: string) => {
    try {
      const result = await api<{ bookings: Booking[] }>('/users/me/bookings', {}, currentToken)
      setBookings(result.bookings ?? [])
      const details = await Promise.all((result.bookings ?? []).map(async (booking) => {
        try { return [booking.showtime_id, await api<Showtime>(`/showtimes/${booking.showtime_id}`)] as const }
        catch { return null }
      }))
      setBookingShowtimes(Object.fromEntries(details.filter((item): item is readonly [string, Showtime] => item !== null)))
    } catch {
      setBookings([])
      setBookingShowtimes({})
    }
  }, [])

  useEffect(() => { void loadMovies() }, [loadMovies])
  useEffect(() => {
    if (token) void loadBookings(token)
    else setBookings([])
  }, [token, loadBookings])

  useEffect(() => {
    if (!hold) return
    const timeout = window.setTimeout(() => {
      setHold(null)
      setPaymentOpen(false)
      setSelectedSeatIDs([])
      setNotice('')
      setError('Your seat hold expired. Choose seats to start again.')
      if (selectedShowtime) void loadSeats(selectedShowtime.id)
    }, Math.max(0, new Date(hold.expires_at).getTime() - Date.now()))
    return () => window.clearTimeout(timeout)
    // The timeout belongs to this hold instance.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hold?.hold_id])

  async function chooseMovie(movie: Movie) {
    if (hold && token) await api<void>(`/holds/${hold.hold_id}`, { method: 'DELETE' }, token).catch(() => undefined)
    setLastBookingID('')
    setOrderBookingID('')
    setSelectedMovie(movie)
    setSelectedShowtime(null)
    setShowtimes([])
    setSeats([])
    setSelectedSeatIDs([])
    setHold(null)
    setNotice('')
    setError('')
    setLoadingShowtimes(true)
    try {
      const result = await api<Showtime[]>(`/movies/${movie.id}/showtimes`)
      setShowtimes(result ?? [])
    } catch (err) {
      setError(errorMessage(err))
    } finally {
      setLoadingShowtimes(false)
    }
  }

  async function chooseShowtime(showtime: Showtime) {
    if (hold && token) await api<void>(`/holds/${hold.hold_id}`, { method: 'DELETE' }, token).catch(() => undefined)
    setLastBookingID('')
    setOrderBookingID('')
    setSelectedShowtime(showtime)
    setSelectedSeatIDs([])
    setHold(null)
    setSeats([])
    setNotice('')
    setError('')
    await loadSeats(showtime.id)
  }

  async function loadSeats(showtimeID: string) {
    setLoadingSeats(true)
    try {
      const result = await api<Seat[]>(`/showtimes/${showtimeID}/seats`)
      const refreshedSeats = result ?? []
      setSeats(refreshedSeats)
      const availableSeatIDs = new Set(refreshedSeats.filter((seat) => seat.status === 'available').map((seat) => seat.id))
      setSelectedSeatIDs((current) => current.filter((seatID) => availableSeatIDs.has(seatID)))
    } catch (err) {
      setError(errorMessage(err))
    } finally {
      setLoadingSeats(false)
    }
  }

  useEffect(() => {
    const showtimeID = selectedShowtime?.id
    if (!showtimeID) {
      setLiveSeatsConnected(false)
      return
    }

    let stopped = false
    let retryDelay = 1000
    let socket: WebSocket | null = null
    let reconnectTimer = 0
    const socketURL = new URL(`/api/showtimes/${showtimeID}/seats/ws`, window.location.href)
    socketURL.protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:'

    const connect = () => {
      if (stopped) return
      socket = new WebSocket(socketURL)
      socket.onopen = () => {
        retryDelay = 1000
        setLiveSeatsConnected(true)
        void loadSeats(showtimeID)
      }
      socket.onmessage = (event) => {
        try {
          const update = JSON.parse(String(event.data)) as { type?: string; showtime_id?: string }
          if (update.type === 'seats_changed' && update.showtime_id === showtimeID) void loadSeats(showtimeID)
        } catch {
          // Ignore unexpected messages and keep the REST seat snapshot.
        }
      }
      socket.onclose = () => {
        setLiveSeatsConnected(false)
        if (stopped) return
        reconnectTimer = window.setTimeout(connect, retryDelay)
        retryDelay = Math.min(retryDelay * 2, 15000)
      }
      socket.onerror = () => socket?.close()
    }

    connect()
    const fallbackRefresh = window.setInterval(() => void loadSeats(showtimeID), 15000)
    return () => {
      stopped = true
      window.clearInterval(fallbackRefresh)
      window.clearTimeout(reconnectTimer)
      socket?.close()
      setLiveSeatsConnected(false)
    }
  }, [selectedShowtime?.id])

  function toggleSeat(id: string) {
    if (hold) return
    if (!selectedSeatIDs.includes(id)) setOrderBookingID('')
    setSelectedSeatIDs((current) => current.includes(id) ? current.filter((seatID) => seatID !== id) : [...current, id])
  }

  async function createHold() {
    if (!selectedShowtime || selectedSeatIDs.length === 0) return
    if (user?.role === 'admin') {
      setError('Admin accounts cannot book tickets from the customer site.')
      return
    }
    if (!token) { setAuthOpen(true); return }
    setBusy(true); setError(''); setNotice('')
    try {
      const result = await api<Hold>(`/showtimes/${selectedShowtime.id}/holds`, {
        method: 'POST', body: JSON.stringify({ seat_ids: selectedSeatIDs }),
      }, token)
      setHold(result)
      setSelectedSeatIDs([])
      setPaymentOpen(true)
      await loadSeats(selectedShowtime.id)
    } catch (err) {
      setError(err instanceof ApiError && err.status === 409 && err.message === 'seat is already held'
        ? 'That seat was just held by someone else. It has been removed from your selection; review your remaining seats and try again.'
        : errorMessage(err))
      await loadSeats(selectedShowtime.id)
    } finally { setBusy(false) }
  }

  async function confirmHold() {
    if (!hold || !token) return
    if (user?.role === 'admin') {
      setError('Admin accounts cannot confirm customer bookings.')
      return
    }
    setBusy(true); setError(''); setNotice('')
    try {
      const booking = await api<Booking>(`/holds/${hold.hold_id}/confirm`, { method: 'POST' }, token)
      setHold(null)
      setPaymentOpen(false)
      setSelectedSeatIDs([])
      setLastBookingID(booking.id)
      setOrderBookingID(booking.id)
      setNotice('Booking confirmed. Save your booking ID for check-in.')
      if (selectedShowtime) await loadSeats(selectedShowtime.id)
      await loadBookings(token)
    } catch (err) {
      setError(errorMessage(err))
      if (selectedShowtime) await loadSeats(selectedShowtime.id)
    } finally { setBusy(false) }
  }

  async function releaseHold(): Promise<boolean> {
    if (!hold || !token) return false
    setBusy(true); setError('')
    try {
      await api<void>(`/holds/${hold.hold_id}`, { method: 'DELETE' }, token)
      setHold(null)
      setPaymentOpen(false)
      setSelectedSeatIDs([])
      setNotice('Your seat hold has been released.')
      if (selectedShowtime) await loadSeats(selectedShowtime.id)
      return true
    } catch (err) { setError(errorMessage(err)); return false }
    finally { setBusy(false) }
  }

  async function signOut() {
    if (hold && token) await api<void>(`/holds/${hold.hold_id}`, { method: 'DELETE' }, token).catch(() => undefined)
    localStorage.removeItem(tokenKey)
    setToken(null)
    setAccountOpen(false)
    setHold(null)
    setNotice('You have signed out.')
  }

  function closeBooking() {
    if (hold && token) void api<void>(`/holds/${hold.hold_id}`, { method: 'DELETE' }, token).catch(() => undefined)
    setSelectedMovie(null)
    setSelectedShowtime(null)
    setHold(null)
  }

  function handleAuthenticated(newToken: string) {
    localStorage.setItem(tokenKey, newToken)
    setToken(newToken)
    setAuthOpen(false)
    setNotice('You’re signed in. Your seats are ready to hold.')
  }

  async function copyBookingID(id: string) {
    try {
      await navigator.clipboard.writeText(id)
      setCopiedBookingID(id)
      window.setTimeout(() => setCopiedBookingID(''), 1800)
    } catch {
      setCopiedBookingID('')
    }
  }

  const groupedSeats = useMemo(() => {
    const groups = new Map<string, Seat[]>()
    for (const seat of seats) groups.set(seat.row_label, [...(groups.get(seat.row_label) ?? []), seat])
    return [...groups.entries()].sort(([a], [b]) => a.localeCompare(b, undefined, { numeric: true }))
  }, [seats])
  return (
    <AppView
      user={user}
      accountOpen={accountOpen}
      setAccountOpen={setAccountOpen}
      bookings={bookings}
      signOut={signOut}
      setAuthMode={setAuthMode}
      setAuthOpen={setAuthOpen}
      authOpen={authOpen}
      authMode={authMode}
      error={error}
      setError={setError}
      notice={notice}
      setNotice={setNotice}
      lastBookingID={lastBookingID}
      orderBookingID={orderBookingID}
      setLastBookingID={setLastBookingID}
      copiedBookingID={copiedBookingID}
      loadingMovies={loadingMovies}
      movies={movies}
      loadMovies={loadMovies}
      chooseMovie={chooseMovie}
      selectedMovie={selectedMovie}
      closeBooking={closeBooking}
      selectedShowtime={selectedShowtime}
      loadingShowtimes={loadingShowtimes}
      showtimes={showtimes}
      chooseShowtime={chooseShowtime}
      seats={seats}
      liveSeatsConnected={liveSeatsConnected}
      loadingSeats={loadingSeats}
      groupedSeats={groupedSeats}
      selectedSeatIDs={selectedSeatIDs}
      hold={hold}
      toggleSeat={toggleSeat}
      holdSeats={holdSeats}
      totalPrice={totalPrice}
      busy={busy}
      confirmHold={confirmHold}
      releaseHold={releaseHold}
      createHold={createHold}
      token={token}
      bookingShowtimes={bookingShowtimes}
      setQrBookingID={setQrBookingID}
      qrBookingID={qrBookingID}
      paymentOpen={paymentOpen}
      setPaymentOpen={setPaymentOpen}
      copyBookingID={copyBookingID}
      handleAuthenticated={handleAuthenticated}
    />
  )
}

export default App
