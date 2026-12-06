import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react'
import { QRCodeSVG } from 'qrcode.react'
import { ApiError, api, type Booking, type Hold, type Movie, type Seat, type Showtime, readTokenUser } from './api'

const tokenKey = 'reelhouse_token'
const posterStyles = ['poster-violet', 'poster-coral', 'poster-blue', 'poster-amber', 'poster-green']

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
  const [copiedBookingID, setCopiedBookingID] = useState('')
  const [qrBookingID, setQrBookingID] = useState('')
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
      setSelectedSeatIDs([])
      setNotice('Your seat hold expired. Choose seats to start again.')
      if (selectedShowtime) void loadSeats(selectedShowtime.id)
    }, Math.max(0, new Date(hold.expires_at).getTime() - Date.now()))
    return () => window.clearTimeout(timeout)
    // The timeout belongs to this hold instance.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hold?.hold_id])

  async function chooseMovie(movie: Movie) {
    if (hold && token) await api<void>(`/holds/${hold.hold_id}`, { method: 'DELETE' }, token).catch(() => undefined)
    setLastBookingID('')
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
    setSelectedSeatIDs((current) => current.includes(id) ? current.filter((seatID) => seatID !== id) : [...current, id])
  }

  async function createHold() {
    if (!selectedShowtime || selectedSeatIDs.length === 0) return
    if (!token) { setAuthOpen(true); return }
    setBusy(true); setError(''); setNotice('')
    try {
      const result = await api<Hold>(`/showtimes/${selectedShowtime.id}/holds`, {
        method: 'POST', body: JSON.stringify({ seat_ids: selectedSeatIDs }),
      }, token)
      setHold(result)
      setSelectedSeatIDs([])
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
    setBusy(true); setError(''); setNotice('')
    try {
      const booking = await api<Booking>(`/holds/${hold.hold_id}/confirm`, { method: 'POST' }, token)
      setHold(null)
      setSelectedSeatIDs([])
      setLastBookingID(booking.id)
      setNotice('Booking confirmed. Save your booking ID for check-in.')
      if (selectedShowtime) await loadSeats(selectedShowtime.id)
      await loadBookings(token)
    } catch (err) {
      setError(errorMessage(err))
      if (selectedShowtime) await loadSeats(selectedShowtime.id)
    } finally { setBusy(false) }
  }

  async function releaseHold() {
    if (!hold || !token) return
    setBusy(true); setError('')
    try {
      await api<void>(`/holds/${hold.hold_id}`, { method: 'DELETE' }, token)
      setHold(null)
      setSelectedSeatIDs([])
      setNotice('Your seat hold has been released.')
      if (selectedShowtime) await loadSeats(selectedShowtime.id)
    } catch (err) { setError(errorMessage(err)) }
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
    <div className="app-shell">
      <header className="topbar">
        <a className="brand" href="#top" aria-label="Reelhouse home"><span className="brand-mark">R</span><span>reelhouse<span className="brand-period">.</span></span></a>
        <nav className="main-nav"><a className="active" href="#films">Now showing</a><a href="#how-it-works">How it works</a></nav>
        <div className="top-actions">
          {user ? <button className="account-button" onClick={() => setAccountOpen((open) => !open)}><span className="avatar">{user.name.slice(0, 1).toUpperCase()}</span><span className="account-name">{user.name}</span><span className="chevron">⌄</span></button> : <button className="button button-outline button-small" onClick={() => { setAuthMode('login'); setAuthOpen(true) }}>Sign in <span>↗</span></button>}
          {accountOpen && user && <div className="account-menu"><strong>{user.email || user.name}</strong><button onClick={() => { setAccountOpen(false); document.getElementById('my-bookings')?.scrollIntoView({ behavior: 'smooth' }) }}>My bookings <span>{bookings.length}</span></button><button className="signout" onClick={signOut}>Sign out</button></div>}
        </div>
      </header>

      <main id="top">
        <section className="hero">
          <div className="hero-copy"><div className="eyebrow"><span className="eyebrow-line" /> YOUR NEXT NIGHT OUT STARTS HERE</div><h1>Good films.<br /><em>Great seats.</em></h1><p>Find the film you’ve been waiting for. Pick your seats. Make a night of it.</p><a className="button button-primary" href="#films">Explore films <span>↓</span></a><div className="hero-footnote"><span className="pulse-dot" /> The big screen is calling</div></div>
          <div className="hero-art" aria-hidden="true"><div className="hero-orbit orbit-one" /><div className="hero-orbit orbit-two" /><div className="hero-ticket"><span className="ticket-kicker">TONIGHT’S PLAN</span><span className="ticket-star">✳</span><span className="ticket-title">Your seat<br />is waiting.</span><span className="ticket-rule" /><span className="ticket-footer">GOOD FILM · GOOD COMPANY</span></div><div className="floating-label label-top">01 <span>Pick a film</span></div><div className="floating-label label-bottom">02 <span>Claim your seat</span></div><div className="hero-spark spark-one">✳</div><div className="hero-spark spark-two">✦</div></div>
          <div className="hero-index">01 — 03 <span /></div>
        </section>

        <section className="films-section section-wrap" id="films">
          <div className="section-heading"><div><div className="eyebrow dark-eyebrow"><span className="eyebrow-line" /> ON THE BIG SCREEN</div><h2>Now <em>showing</em></h2></div><div className="section-side">A good story is closer than you think.<span>✳</span></div></div>
          {error && <div className="notice notice-error" role="alert"><span>!</span>{error}<button aria-label="Dismiss error" onClick={() => setError('')}>×</button></div>}
          {notice && <div className="notice notice-success" role="status"><span>✓</span>{notice}<button aria-label="Dismiss notice" onClick={() => setNotice('')}>×</button></div>}
          {lastBookingID && <div className="booking-receipt"><QRCodeSVG value={lastBookingID} size={78} level="M" bgColor="#ffffff" fgColor="#17171b" aria-label={`QR code for booking ${lastBookingID}`} /><div className="receipt-icon">✓</div><div className="receipt-copy"><span>BOOKING CONFIRMED · KEEP THIS ID</span><strong>{lastBookingID}</strong><small>Show this QR code or ID to staff when you arrive.</small></div><button className="copy-booking-id" onClick={() => void copyBookingID(lastBookingID)}>{copiedBookingID === lastBookingID ? 'Copied ✓' : 'Copy ID ↗'}</button><button className="receipt-dismiss" aria-label="Dismiss booking ID" onClick={() => setLastBookingID('')}>×</button></div>}
          {loadingMovies ? <div className="empty-state"><div className="loader" /><p>Finding what’s on…</p></div> : movies.length === 0 ? <div className="empty-state"><span className="empty-spark">✳</span><h3>The screen is quiet for now.</h3><p>There aren’t any films listed yet. Check back soon.</p><button className="text-button" onClick={() => void loadMovies()}>Refresh films <span>↻</span></button></div> : <div className="movie-grid">{movies.map((movie, index) => <article className={`movie-card ${selectedMovie?.id === movie.id ? 'movie-card-selected' : ''}`} key={movie.id}>
            <button className={`movie-poster ${posterStyles[index % posterStyles.length]}`} onClick={() => void chooseMovie(movie)} aria-label={`Choose ${movie.title}`}><span className="poster-grain" /><span className="poster-number">FILM NO. {String(index + 1).padStart(2, '0')}</span><span className="poster-orbit" /><span className="poster-monogram">{movie.title.split(/\s+/).slice(0, 2).map((part) => part[0]).join('').toUpperCase()}</span><span className="poster-title">{movie.title}</span><span className="poster-bottom">REELHOUSE PICTURES <span>✳</span></span><span className="poster-arrow">↗</span></button>
            <div className="movie-meta"><div><h3>{movie.title}</h3><p>{movie.duration_minutes} min <span>·</span> {formatRelease(movie.release_date)}</p></div><button className="round-arrow" onClick={() => void chooseMovie(movie)} aria-label={`See showtimes for ${movie.title}`}>↗</button></div>
          </article>)}</div>}
        </section>

        {selectedMovie && <section className="booking-section section-wrap" id="booking">
          <div className="section-heading booking-heading"><div><div className="eyebrow dark-eyebrow"><span className="eyebrow-line" /> MAKE IT A MOVIE NIGHT</div><h2>Pick your <em>showtime</em></h2></div><button className="close-selection" onClick={closeBooking}>Close <span>×</span></button></div>
          <div className="booking-layout">
            <div className="booking-main"><div className="selected-film"><div className={`mini-poster ${posterStyles[Math.max(0, movies.findIndex((movie) => movie.id === selectedMovie.id)) % posterStyles.length]}`}>{selectedMovie.title.split(/\s+/).slice(0, 2).map((part) => part[0]).join('').toUpperCase()}</div><div><span className="selected-kicker">YOU’RE BOOKING</span><h3>{selectedMovie.title}</h3><p>{selectedMovie.duration_minutes} min <span>·</span> {formatRelease(selectedMovie.release_date)}</p></div></div>
              <div className="showtime-block"><h3 className="subheading">Choose a showtime <span>Local cinema time</span></h3>{loadingShowtimes ? <div className="inline-loading"><div className="loader loader-small" /> Loading showtimes…</div> : showtimes.length === 0 ? <p className="muted-copy">No upcoming showtimes are available for this film.</p> : <div className="showtime-grid">{[...showtimes].sort((a, b) => a.starts_at.localeCompare(b.starts_at)).map((showtime) => <button key={showtime.id} className={`showtime-option ${selectedShowtime?.id === showtime.id ? 'showtime-selected' : ''}`} onClick={() => void chooseShowtime(showtime)}><span className="showtime-date">{formatDay(showtime.starts_at)}</span><strong>{formatTime(showtime.starts_at)}</strong><span className="showtime-price">{formatMoney(showtime.price_cents)} <small>/ seat</small></span></button>)}</div>}</div>
              {selectedShowtime && <div className="seat-picker"><div className="seat-heading"><div><span className="selected-kicker">THE GOOD PART</span><h3>Choose your seats</h3></div><div className="seat-live-meta"><span className="seat-count">{seats.length} seats in this room</span><span className="seat-live-indicator"><i className={liveSeatsConnected ? 'connected' : ''} />{liveSeatsConnected ? 'Live availability' : 'Reconnecting…'}</span></div></div><div className="screen-wrap"><div className="screen-glow" /><div className="screen-shape" /><span>SCREEN</span></div>
                {loadingSeats ? <div className="inline-loading"><div className="loader loader-small" /> Loading the room…</div> : seats.length === 0 ? <p className="muted-copy">No seats found for this showtime.</p> : <div className="seat-map">{groupedSeats.map(([row, rowSeats]) => <div className="seat-row" key={row}><span className="row-label">{row}</span><div className="row-seats">{rowSeats.sort((a, b) => a.seat_number - b.seat_number).map((seat) => { const selected = selectedSeatIDs.includes(seat.id) || Boolean(hold?.seat_ids.includes(seat.id)); const unavailable = seat.status !== 'available' && !hold?.seat_ids.includes(seat.id); return <button key={seat.id} title={`${row}${seat.seat_number} · ${seat.status}`} aria-label={`Row ${row}, seat ${seat.seat_number}, ${selected ? 'selected' : seat.status}`} disabled={unavailable || Boolean(hold)} onClick={() => toggleSeat(seat.id)} className={`seat ${unavailable ? `seat-${seat.status}` : ''} ${selected ? 'seat-selected' : ''}`}><span>{seat.seat_number}</span></button> })}</div></div>)}</div>}
                <div className="seat-legend"><span><i className="legend-seat" /> Available</span><span><i className="legend-seat legend-selected" /> Your pick</span><span><i className="legend-seat legend-unavailable" /> Taken</span></div>
              </div>}
            </div>
            <aside className="order-card"><div className="order-top"><span className="selected-kicker">YOUR EVENING</span><span className="order-mark">✳</span></div><h3>{selectedMovie.title}</h3><p className="order-time">{selectedShowtime ? `${formatDay(selectedShowtime.starts_at)} · ${formatTime(selectedShowtime.starts_at)}` : 'Choose a showtime to begin'}</p><div className="order-divider" />
              {hold ? <><div className="hold-banner"><span className="hold-clock">◷</span><span><strong>Seats held for you</strong><small>Until {new Date(hold.expires_at).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}</small></span></div><div className="order-row"><span>Seats</span><strong>{holdSeats.map((seat) => `${seat.row_label}${seat.seat_number}`).join(', ') || `${hold.seat_ids.length} selected`}</strong></div><div className="order-row"><span>Tickets</span><strong>{hold.seat_ids.length}</strong></div></> : selectedSeatIDs.length > 0 ? <><div className="order-row"><span>Seats</span><strong>{seats.filter((seat) => selectedSeatIDs.includes(seat.id)).map((seat) => `${seat.row_label}${seat.seat_number}`).join(', ')}</strong></div><div className="order-row"><span>Tickets</span><strong>{selectedSeatIDs.length}</strong></div></> : <div className="order-hint">{selectedShowtime ? 'Pick a seat in the room to add it to your evening.' : 'Your movie night is just a few clicks away.'}</div>}
              <div className="order-divider" /><div className="order-total"><span>Total <small>{(hold?.seat_ids.length ?? selectedSeatIDs.length) || 0} tickets</small></span><strong>{formatMoney(totalPrice)}</strong></div>
              {hold ? <div className="order-buttons"><button className="button button-primary button-full" disabled={busy} onClick={() => void confirmHold()}>{busy ? 'Confirming…' : 'Confirm booking'} <span>↗</span></button><button className="release-button" disabled={busy} onClick={() => void releaseHold()}>Release seats</button></div> : <button className="button button-primary button-full" disabled={!selectedShowtime || selectedSeatIDs.length === 0 || busy} onClick={() => void createHold()}>{busy ? 'Holding seats…' : token ? 'Hold these seats' : 'Sign in to continue'} <span>↗</span></button>}
              <p className="order-note">{hold ? 'Your seats are held temporarily while you confirm.' : 'No charge now. Seats are held for a few minutes.'}</p>
              {lastBookingID && <div className="order-booking-reference"><span>BOOKING ID · SHOW THIS AT CHECK-IN</span><code>{lastBookingID}</code><button onClick={() => void copyBookingID(lastBookingID)}>{copiedBookingID === lastBookingID ? 'Copied ✓' : 'Copy booking ID'}</button></div>}
            </aside>
          </div>
        </section>}

        {user && <section className="bookings-section section-wrap" id="my-bookings"><div className="section-heading"><div><div className="eyebrow dark-eyebrow"><span className="eyebrow-line" /> SAVED FOR THE CREDITS</div><h2>Your <em>bookings</em></h2></div><span className="booking-count">{String(bookings.length).padStart(2, '0')} TOTAL</span></div>{bookings.length === 0 ? <div className="booking-empty">Nothing booked yet. Pick a film and let’s change that. <a href="#films">Find a film ↗</a></div> : <div className="booking-list">{bookings.map((booking) => { const movie = movies.find((item) => item.id === bookingShowtimes[booking.showtime_id]?.movie_id); const price = booking.seats?.reduce((sum, seat) => sum + seat.price_cents, 0) ?? 0; return <article className="booking-item" key={booking.id}><span className="booking-icon">✳</span><div className="booking-info"><strong>{movie?.title ?? 'Movie ticket'}</strong><span>{booking.seats?.length ?? 0} tickets · {formatDay(bookingShowtimes[booking.showtime_id]?.starts_at ?? booking.created_at)} · {bookingShowtimes[booking.showtime_id] ? formatTime(bookingShowtimes[booking.showtime_id].starts_at) : 'Showtime'}</span><span className="booking-reference">Booking ID <code>{booking.id}</code></span></div><span className={`booking-status ${booking.status === 'checked' ? 'status-checked' : ''}`}>{booking.status === 'checked' ? 'CHECKED IN' : 'CONFIRMED'}</span><button className="booking-copy-button" onClick={() => void copyBookingID(booking.id)}>{copiedBookingID === booking.id ? 'Copied ✓' : 'Copy ID'}</button><button className="booking-qr-button" onClick={() => setQrBookingID(booking.id)}>Show QR</button><strong className="booking-price">{formatMoney(price)}</strong></article> })}</div>}</section>}

        <section className="how-section section-wrap" id="how-it-works"><div className="how-heading"><div className="eyebrow"><span className="eyebrow-line" /> EASY AS ONE, TWO, THREE</div><h2>Make a night <em>of it.</em></h2></div><div className="steps"><article><span>01</span><h3>Find your film</h3><p>Browse what’s showing and find the story you want to see.</p></article><article><span>02</span><h3>Pick your seats</h3><p>Choose your spots. We’ll hold them while you confirm.</p></article><article><span>03</span><h3>Enjoy the show</h3><p>Your booking is saved. All that’s left is the popcorn.</p></article></div></section>
      </main>
      <footer className="footer"><a className="brand" href="#top"><span className="brand-mark">R</span><span>reelhouse<span className="brand-period">.</span></span></a><span>Made for nights worth remembering.</span><a className="staff-link" href="/admin">Staff portal ↗</a><span>© {new Date().getFullYear()} REELHOUSE CINEMA</span></footer>
      {authOpen && <AuthDialog mode={authMode} setMode={setAuthMode} onClose={() => setAuthOpen(false)} onAuthenticated={handleAuthenticated} />}
      {qrBookingID && <BookingQRDialog bookingID={qrBookingID} onClose={() => setQrBookingID('')} onCopy={() => void copyBookingID(qrBookingID)} copied={copiedBookingID === qrBookingID} />}
    </div>
  )
}

function BookingQRDialog({ bookingID, onClose, onCopy, copied }: { bookingID: string; onClose: () => void; onCopy: () => void; copied: boolean }) {
  return <div className="modal-backdrop" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose() }}><section className="booking-qr-modal" role="dialog" aria-modal="true" aria-labelledby="booking-qr-title"><button className="modal-close" onClick={onClose} aria-label="Close QR code">×</button><span className="selected-kicker">YOUR TICKET</span><h2 id="booking-qr-title">Ready for check-in.</h2><p>Show this code to a staff member when you arrive.</p><div className="booking-qr-frame"><QRCodeSVG value={bookingID} size={220} level="M" bgColor="#ffffff" fgColor="#17171b" /></div><code>{bookingID}</code><button className="button button-primary button-full" onClick={onCopy}>{copied ? 'Copied ✓' : 'Copy booking ID'} <span>↗</span></button></section></div>
}

function AuthDialog({ mode, setMode, onClose, onAuthenticated }: { mode: 'login' | 'register'; setMode: (mode: 'login' | 'register') => void; onClose: () => void; onAuthenticated: (token: string) => void }) {
  const [name, setName] = useState('')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); setBusy(true); setError('')
    try {
      if (mode === 'register') {
        await api('/auth/register', { method: 'POST', body: JSON.stringify({ name, email, password }) })
      }
      const result = await api<{ token: string }>('/auth/login', { method: 'POST', body: JSON.stringify({ email, password }) })
      onAuthenticated(result.token)
    } catch (err) { setError(errorMessage(err)) }
    finally { setBusy(false) }
  }

  return <div className="modal-backdrop" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose() }}><section className="auth-modal" role="dialog" aria-modal="true" aria-labelledby="auth-title"><button className="modal-close" onClick={onClose} aria-label="Close">×</button><span className="auth-mark">✳</span><div className="eyebrow dark-eyebrow"><span className="eyebrow-line" /> YOUR SEAT IS WAITING</div><h2 id="auth-title">{mode === 'login' ? 'Welcome back.' : 'Let’s get you in.'}</h2><p className="auth-copy">{mode === 'login' ? 'Sign in to hold your seats and keep your bookings close.' : 'Create an account to make your next movie night yours.'}</p><form onSubmit={(event) => void submit(event)}>{mode === 'register' && <label>Your name<input autoComplete="name" required minLength={3} maxLength={50} value={name} onChange={(event) => setName(event.target.value)} placeholder="Alex Morgan" /></label>}<label>Email address<input type="email" autoComplete="email" required value={email} onChange={(event) => setEmail(event.target.value)} placeholder="you@example.com" /></label><label>Password<input type="password" autoComplete={mode === 'login' ? 'current-password' : 'new-password'} required minLength={mode === 'register' ? 8 : undefined} maxLength={mode === 'register' ? 32 : undefined} value={password} onChange={(event) => setPassword(event.target.value)} placeholder={mode === 'register' ? 'At least 8 characters' : 'Your password'} /></label>{error && <div className="form-error" role="alert">{error}</div>}<button className="button button-primary button-full" disabled={busy}>{busy ? 'One moment…' : mode === 'login' ? 'Sign in' : 'Create account'} <span>↗</span></button></form><p className="auth-switch">{mode === 'login' ? 'New around here?' : 'Already have an account?'} <button onClick={() => { setError(''); setMode(mode === 'login' ? 'register' : 'login') }}>{mode === 'login' ? 'Create an account' : 'Sign in'}</button></p><p className="auth-foot">By continuing, you agree to make room for a good story.</p></section></div>
}

function errorMessage(error: unknown) { return error instanceof Error ? error.message : 'Something went wrong. Please try again.' }
function formatMoney(cents: number) { return new Intl.NumberFormat(undefined, { style: 'currency', currency: 'TRY' }).format(cents / 100) }
function formatDay(value: string) { return new Intl.DateTimeFormat(undefined, { weekday: 'short', month: 'short', day: 'numeric' }).format(new Date(value)) }
function formatTime(value: string) { return new Intl.DateTimeFormat(undefined, { hour: 'numeric', minute: '2-digit' }).format(new Date(value)) }
function formatRelease(value: string) { const date = new Date(value); return Number.isNaN(date.getTime()) ? '' : date.getFullYear().toString() }

export default App
