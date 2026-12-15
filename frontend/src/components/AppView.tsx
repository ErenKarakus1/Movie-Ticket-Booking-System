import type { Dispatch, SetStateAction } from 'react'
import { useEffect } from 'react'
import { createPortal } from 'react-dom'
import { QRCodeSVG } from 'qrcode.react'
import type { Booking, Hold, Movie, Seat, Showtime, User } from '../api'
import AuthDialog from './AuthDialog'
import BookingQRDialog from './BookingQRDialog'
import PaymentDialog from './PaymentDialog'
import posterStyles from '../utils/posterStyles'
import { formatDay, formatMoney, formatRelease, formatTime } from '../utils/format'

type AppViewProps = {
  user: User | null
  accountOpen: boolean
  setAccountOpen: Dispatch<SetStateAction<boolean>>
  bookings: Booking[]
  signOut: () => Promise<void>
  setAuthMode: Dispatch<SetStateAction<'login' | 'register'>>
  setAuthOpen: Dispatch<SetStateAction<boolean>>
  authOpen: boolean
  authMode: 'login' | 'register'
  error: string
  setError: Dispatch<SetStateAction<string>>
  notice: string
  setNotice: Dispatch<SetStateAction<string>>
  lastBookingID: string
  orderBookingID: string
  setLastBookingID: Dispatch<SetStateAction<string>>
  copiedBookingID: string
  loadingMovies: boolean
  movies: Movie[]
  loadMovies: () => Promise<void>
  chooseMovie: (movie: Movie) => Promise<void>
  selectedMovie: Movie | null
  closeBooking: () => void
  selectedShowtime: Showtime | null
  loadingShowtimes: boolean
  showtimes: Showtime[]
  chooseShowtime: (showtime: Showtime) => Promise<void>
  seats: Seat[]
  liveSeatsConnected: boolean
  loadingSeats: boolean
  groupedSeats: [string, Seat[]][]
  selectedSeatIDs: string[]
  hold: Hold | null
  toggleSeat: (id: string) => void
  holdSeats: Seat[]
  totalPrice: number
  busy: boolean
  confirmHold: () => Promise<void>
  releaseHold: () => Promise<boolean>
  createHold: () => Promise<void>
  paymentOpen: boolean
  setPaymentOpen: Dispatch<SetStateAction<boolean>>
  token: string | null
  bookingShowtimes: Record<string, Showtime>
  setQrBookingID: Dispatch<SetStateAction<string>>
  qrBookingID: string
  copyBookingID: (id: string) => Promise<void>
  handleAuthenticated: (newToken: string) => void
}

export default function AppView(props: AppViewProps) {
  const {
    user,
    accountOpen,
    setAccountOpen,
    bookings,
    signOut,
    setAuthMode,
    setAuthOpen,
    authOpen,
    authMode,
    error,
    setError,
    notice,
    setNotice,
    lastBookingID,
    orderBookingID,
    setLastBookingID,
    copiedBookingID,
    loadingMovies,
    movies,
    loadMovies,
    chooseMovie,
    selectedMovie,
    closeBooking,
    selectedShowtime,
    loadingShowtimes,
    showtimes,
    chooseShowtime,
    seats,
    liveSeatsConnected,
    loadingSeats,
    groupedSeats,
    selectedSeatIDs,
    hold,
    toggleSeat,
    holdSeats,
    totalPrice,
    busy,
    confirmHold,
    releaseHold,
    createHold,
    paymentOpen,
    setPaymentOpen,
    token,
    bookingShowtimes,
    setQrBookingID,
    qrBookingID,
    copyBookingID,
    handleAuthenticated,
  } = props

  useEffect(() => {
    if (!error) return
    const timeout = window.setTimeout(() => setError((current) => current === error ? '' : current), 5000)
    return () => window.clearTimeout(timeout)
  }, [error, setError])

  useEffect(() => {
    if (!notice) return
    const timeout = window.setTimeout(() => setNotice((current) => current === notice ? '' : current), 5000)
    return () => window.clearTimeout(timeout)
  }, [notice, setNotice])

  return (
    <div className="app-shell">
      {(error || notice) && createPortal(
        <div className="notice-stack">
          {error && <div className="notice notice-error" role="alert"><span>!</span>{error}<button aria-label="Dismiss error" onClick={() => setError('')}>×</button></div>}
          {notice && <div className="notice notice-success" role="status"><span>✓</span>{notice}<button aria-label="Dismiss notice" onClick={() => setNotice('')}>×</button></div>}
        </div>,
        document.body,
      )}
      <header className="topbar">
        <a className="brand" href="#top" aria-label="Reelhouse home"><span className="brand-mark">R</span><span>reelhouse<span className="brand-period">.</span></span></a>
        <nav className="main-nav"><a className="active" href="#films">Now showing</a><a href="#how-it-works">How it works</a></nav>
        <div className="top-actions">
          {user ? <button className="account-button" onClick={() => setAccountOpen((open) => !open)}><span className="avatar">{user.name.slice(0, 1).toUpperCase()}</span><span className="account-name">{user.name}</span><span className="chevron" aria-hidden="true" /></button> : <button className="button button-outline button-small" onClick={() => { setAuthMode('login'); setAuthOpen(true) }}>Sign in <span>↗</span></button>}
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
              {user?.role === 'admin' ? <p className="admin-booking-notice">Admin accounts can’t book tickets from the customer site.</p> : hold ? <div className="order-buttons"><button className="button button-primary button-full" disabled={busy} onClick={() => setPaymentOpen(true)}>Continue to payment <span>↗</span></button><button className="release-button" disabled={busy} onClick={() => void releaseHold()}>Release seats</button></div> : <button className="button button-primary button-full" disabled={!selectedShowtime || selectedSeatIDs.length === 0 || busy} onClick={() => void createHold()}>{busy ? 'Holding seats…' : token ? 'Continue to payment' : 'Sign in to continue'} <span>↗</span></button>}
              {user?.role !== 'admin' && <p className="order-note">{hold ? 'Your seats are held temporarily while you complete the demo checkout.' : 'Seats are held for a few minutes while you complete checkout.'}</p>}
              {orderBookingID && <div className="order-booking-reference"><span>BOOKING ID · SHOW THIS AT CHECK-IN</span><code>{orderBookingID}</code><div className="order-booking-actions"><button onClick={() => void copyBookingID(orderBookingID)}>{copiedBookingID === orderBookingID ? 'Copied ✓' : 'Copy booking ID'}</button><button onClick={() => setQrBookingID(orderBookingID)}>Show QR</button></div></div>}
            </aside>
          </div>
        </section>}

        {user && <section className="bookings-section section-wrap" id="my-bookings"><div className="section-heading"><div><div className="eyebrow dark-eyebrow"><span className="eyebrow-line" /> SAVED FOR THE CREDITS</div><h2>Your <em>bookings</em></h2></div><span className="booking-count">{String(bookings.length).padStart(2, '0')} TOTAL</span></div>{bookings.length === 0 ? <div className="booking-empty">Nothing booked yet. Pick a film and let’s change that. <a href="#films">Find a film ↗</a></div> : <div className="booking-list">{bookings.map((booking) => { const movie = movies.find((item) => item.id === bookingShowtimes[booking.showtime_id]?.movie_id); const price = booking.seats?.reduce((sum, seat) => sum + seat.price_cents, 0) ?? 0; return <article className="booking-item" key={booking.id}><span className="booking-icon">✳</span><div className="booking-info"><strong>{movie?.title ?? 'Movie ticket'}</strong><span>{booking.seats?.length ?? 0} tickets · {formatDay(bookingShowtimes[booking.showtime_id]?.starts_at ?? booking.created_at)} · {bookingShowtimes[booking.showtime_id] ? formatTime(bookingShowtimes[booking.showtime_id].starts_at) : 'Showtime'}</span><span className="booking-reference">Booking ID <code>{booking.id}</code></span></div><span className={`booking-status ${booking.status === 'checked' ? 'status-checked' : ''}`}>{booking.status === 'checked' ? 'CHECKED IN' : 'CONFIRMED'}</span><button className="booking-copy-button" onClick={() => void copyBookingID(booking.id)}>{copiedBookingID === booking.id ? 'Copied ✓' : 'Copy ID'}</button><button className="booking-qr-button" onClick={() => setQrBookingID(booking.id)}>Show QR</button><strong className="booking-price">{formatMoney(price)}</strong></article> })}</div>}</section>}

        <section className="how-section section-wrap" id="how-it-works"><div className="how-heading"><div className="eyebrow"><span className="eyebrow-line" /> EASY AS ONE, TWO, THREE</div><h2>Make a night <em>of it.</em></h2></div><div className="steps"><article><span>01</span><h3>Find your film</h3><p>Browse what’s showing and find the story you want to see.</p></article><article><span>02</span><h3>Pick your seats</h3><p>Choose your spots. We’ll hold them while you confirm.</p></article><article><span>03</span><h3>Enjoy the show</h3><p>Your booking is saved. All that’s left is the popcorn.</p></article></div></section>
      </main>
      <footer className="footer"><a className="brand" href="#top"><span className="brand-mark">R</span><span>reelhouse<span className="brand-period">.</span></span></a><span>Made for nights worth remembering.</span><a className="staff-link" href="/admin">Staff portal ↗</a><span>© {new Date().getFullYear()} REELHOUSE CINEMA</span></footer>
      {authOpen && <AuthDialog mode={authMode} setMode={setAuthMode} onClose={() => setAuthOpen(false)} onAuthenticated={handleAuthenticated} />}
      {qrBookingID && <BookingQRDialog bookingID={qrBookingID} onClose={() => setQrBookingID('')} onCopy={() => void copyBookingID(qrBookingID)} copied={copiedBookingID === qrBookingID} />}
      {paymentOpen && hold && user?.role !== 'admin' && <PaymentDialog movieTitle={selectedMovie?.title ?? 'Movie tickets'} seatLabels={holdSeats.map((seat) => `${seat.row_label}${seat.seat_number}`)} totalPrice={totalPrice} expiresAt={hold.expires_at} busy={busy} onFinish={confirmHold} onCancel={async () => { if (await releaseHold()) setPaymentOpen(false) }} />}
    </div>
  )
}
