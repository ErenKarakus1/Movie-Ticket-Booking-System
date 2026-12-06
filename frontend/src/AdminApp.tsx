import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from 'react'
import { api, readTokenUser, type Movie, type Showtime } from './api'

type Auditorium = { id: string; name: string; created_at: string }
type Panel = 'overview' | 'movies' | 'showtimes' | 'auditoriums' | 'checkin'

const tokenKey = 'reelhouse_token'
const panelInfo: Record<Panel, { eyebrow: string; title: string; description: string }> = {
  overview: { eyebrow: 'YOUR CINEMA AT A GLANCE', title: 'Good evening, admin.', description: 'A clear view of what’s playing and what’s coming up.' },
  movies: { eyebrow: 'THE LINEUP', title: 'Manage films.', description: 'Add a new title to the catalog or update its details.' },
  showtimes: { eyebrow: 'ON THE SCHEDULE', title: 'Set the scene.', description: 'Schedule a screening in an available auditorium.' },
  auditoriums: { eyebrow: 'YOUR ROOMS', title: 'Build your rooms.', description: 'Create an auditorium, then give it a seating plan.' },
  checkin: { eyebrow: 'AT THE DOOR', title: 'Welcome them in.', description: 'Redeem a booking when a guest arrives for the show.' },
}

function AdminApp() {
  const [token, setToken] = useState(() => localStorage.getItem(tokenKey))
  const [panel, setPanel] = useState<Panel>('overview')
  const [movies, setMovies] = useState<Movie[]>([])
  const [auditoriums, setAuditoriums] = useState<Auditorium[]>([])
  const [showtimes, setShowtimes] = useState<Showtime[]>([])
  const [selectedMovie, setSelectedMovie] = useState<Movie | null>(null)
  const [selectedAuditoriumID, setSelectedAuditoriumID] = useState('')
  const [loading, setLoading] = useState(true)
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState('')
  const [error, setError] = useState('')
  const [authError, setAuthError] = useState('')
  const [bookingID, setBookingID] = useState('')
  const [scanning, setScanning] = useState(false)
  const videoRef = useRef<HTMLVideoElement>(null)
  const scannerControlsRef = useRef<{ stop: () => void } | null>(null)
  const [movieForm, setMovieForm] = useState({ title: '', description: '', duration_minutes: '', release_date: '' })
  const [auditoriumName, setAuditoriumName] = useState('')
  const [seatRows, setSeatRows] = useState('A, B, C, D')
  const [seatsPerRow, setSeatsPerRow] = useState('8')
  const [schedule, setSchedule] = useState({ movie_id: '', auditorium_id: '', starts_at: '', price: '' })

  const user = token ? readTokenUser(token) : null
  const authorized = user?.role === 'admin'
  const activeShowtimes = useMemo(() => showtimes.filter((showtime) => new Date(showtime.starts_at) > new Date()), [showtimes])

  const loadData = useCallback(async () => {
    setLoading(true)
    setError('')
    try {
      const [movieRows, roomRows] = await Promise.all([
        api<Movie[]>('/movies'),
        api<Auditorium[]>('/auditoriums'),
      ])
      const timesByMovie = await Promise.all((movieRows ?? []).map(async (movie) => {
        try { return await api<Showtime[]>(`/movies/${movie.id}/showtimes`) }
        catch { return [] }
      }))
      setMovies(movieRows ?? [])
      setAuditoriums(roomRows ?? [])
      setShowtimes(timesByMovie.flat())
      if (movieRows?.[0]) setSchedule((current) => ({ ...current, movie_id: current.movie_id || movieRows[0].id }))
      if (roomRows?.[0]) setSchedule((current) => ({ ...current, auditorium_id: current.auditorium_id || roomRows[0].id }))
    } catch (err) {
      setError(messageOf(err))
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    if (token && authorized) void loadData()
    else setLoading(false)
  }, [token, authorized, loadData])

  useEffect(() => {
    if (!scanning || !videoRef.current) return
    let stopped = false
    void import('@zxing/browser').then(({ BrowserQRCodeReader }) => {
      if (stopped || !videoRef.current) return undefined
      const reader = new BrowserQRCodeReader()
      return reader.decodeFromConstraints({ video: { facingMode: { ideal: 'environment' } } }, videoRef.current, (result) => {
        if (!result || stopped) return
        setBookingID(result.getText().trim())
        setScanning(false)
        setMessage('QR code scanned. Confirm the booking ID, then redeem it.')
        scannerControlsRef.current?.stop()
      })
    }).then((controls) => {
      if (!controls) return
      scannerControlsRef.current = controls
      if (stopped) controls.stop()
    }).catch(() => {
      if (stopped) return
      setScanning(false)
      setError('Could not access the camera. Allow camera access or enter the booking ID manually.')
    })
    return () => {
      stopped = true
      scannerControlsRef.current?.stop()
      scannerControlsRef.current = null
    }
  }, [scanning])

  function signOut() {
    localStorage.removeItem(tokenKey)
    setToken(null)
    setAuthError('')
  }

  async function login(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setBusy(true)
    setAuthError('')
    const form = new FormData(event.currentTarget)
    try {
      const result = await api<{ token: string }>('/auth/login', {
        method: 'POST',
        body: JSON.stringify({ email: form.get('email'), password: form.get('password') }),
      })
      const account = readTokenUser(result.token)
      if (account?.role !== 'admin') {
        setAuthError('This account does not have administrator access.')
        return
      }
      localStorage.setItem(tokenKey, result.token)
      setToken(result.token)
    } catch (err) {
      setAuthError(messageOf(err))
    } finally {
      setBusy(false)
    }
  }

  async function submitMovie(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!token) return
    setBusy(true); setError(''); setMessage('')
    try {
      const method = selectedMovie ? 'PUT' : 'POST'
      const path = selectedMovie ? `/movies/${selectedMovie.id}` : '/movies'
      const result = await api<Movie>(path, { method, body: JSON.stringify({
        ...movieForm, duration_minutes: Number(movieForm.duration_minutes),
      }) }, token)
      setMessage(selectedMovie ? `${result.title} has been updated.` : `${result.title} is now in the lineup.`)
      setSelectedMovie(null)
      setMovieForm({ title: '', description: '', duration_minutes: '', release_date: '' })
      await loadData()
    } catch (err) { setError(messageOf(err)) }
    finally { setBusy(false) }
  }

  async function submitAuditorium(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!token) return
    setBusy(true); setError(''); setMessage('')
    try {
      const result = await api<Auditorium>('/auditoriums', { method: 'POST', body: JSON.stringify({ name: auditoriumName }) }, token)
      setAuditoriumName('')
      setSelectedAuditoriumID(result.id)
      setMessage(`${result.name} has been created. Add its seats below.`)
      await loadData()
    } catch (err) { setError(messageOf(err)) }
    finally { setBusy(false) }
  }

  async function submitSeats(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!token || !selectedAuditoriumID) return
    const rows = [...new Set(seatRows.split(',').map((row) => row.trim().toUpperCase()).filter(Boolean))]
    const count = Number(seatsPerRow)
    const seats = rows.flatMap((row) => Array.from({ length: count }, (_, index) => ({ row_label: row, seat_number: index + 1 })))
    if (seats.length === 0 || seats.length > 500) { setError('Create between 1 and 500 seats in one request.'); return }
    setBusy(true); setError(''); setMessage('')
    try {
      await api(`/auditoriums/${selectedAuditoriumID}/seats`, { method: 'POST', body: JSON.stringify(seats) }, token)
      setMessage(`${seats.length} seats have been added.`)
    } catch (err) { setError(messageOf(err)) }
    finally { setBusy(false) }
  }

  async function submitShowtime(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!token) return
    setBusy(true); setError(''); setMessage('')
    try {
      const { movie_id, auditorium_id, starts_at, price } = schedule
      await api<Showtime>(`/movies/${movie_id}/showtimes`, { method: 'POST', body: JSON.stringify({
        auditorium_id, starts_at: new Date(starts_at).toISOString(), price_cents: Math.round(Number(price) * 100),
      }) }, token)
      const movieTitle = movies.find((movie) => movie.id === movie_id)?.title ?? 'The film'
      setMessage(`A showtime for ${movieTitle} has been scheduled.`)
      setSchedule((current) => ({ ...current, starts_at: '', price: '' }))
      await loadData()
    } catch (err) { setError(messageOf(err)) }
    finally { setBusy(false) }
  }

  async function redeemBooking(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!token) return
    setBusy(true); setError(''); setMessage('')
    try {
      await api<void>(`/bookings/${bookingID.trim()}/redeem`, { method: 'POST' }, token)
      setMessage('Booking checked in. Enjoy the show!')
      setBookingID('')
    } catch (err) { setError(messageOf(err)) }
    finally { setBusy(false) }
  }

  if (!authorized) {
    return <div className="admin-login-page"><a className="admin-back-link" href="/">← Back to Reelhouse</a><section className="admin-login-card"><span className="admin-logo-mark">R</span><div className="admin-kicker">REELHOUSE · STAFF ACCESS</div><h1>Behind the <em>screen.</em></h1><p>Sign in with your administrator account to manage the cinema.</p>{user && <div className="admin-access-denied">Signed in as {user.email || user.name}. This account is not an admin.<button onClick={signOut}>Sign out</button></div>}<form onSubmit={(event) => void login(event)}><label>Email address<input name="email" type="email" autoComplete="username" required /></label><label>Password<input name="password" type="password" autoComplete="current-password" required /></label>{authError && <div className="admin-form-error" role="alert">{authError}</div>}<button className="admin-primary-button" disabled={busy}>{busy ? 'Signing in…' : 'Enter the dashboard'} <span>↗</span></button></form><small>Administrator access is assigned to your account by the service.</small></section></div>
  }

  return <div className="admin-shell">
    <aside className="admin-sidebar"><a className="admin-brand" href="/admin"><span className="admin-logo-mark">R</span><span>reelhouse<small>THE HOUSE MANAGER</small></span></a><div className="sidebar-label">WORKSPACE</div><nav className="admin-nav">{([
      ['overview', '⌂', 'Overview'], ['movies', '▣', 'Movies'], ['showtimes', '◷', 'Showtimes'], ['auditoriums', '▥', 'Auditoriums'], ['checkin', '↗', 'Check-in'],
    ] as [Panel, string, string][]).map(([id, icon, label]) => <button key={id} className={panel === id ? 'admin-nav-active' : ''} onClick={() => { setPanel(id); setMessage(''); setError('') }}><span>{icon}</span>{label}{panel === id && <i />}</button>)}</nav><div className="sidebar-bottom"><div className="admin-profile"><span className="admin-avatar">{(user?.name || user?.email || 'A').slice(0, 1).toUpperCase()}</span><div><strong>{user?.name || 'Administrator'}</strong><small>{user?.email}</small></div></div><button className="sidebar-signout" onClick={signOut}>Sign out <span>↗</span></button><a href="/" className="customer-site-link">← View customer site</a></div></aside>
    <main className="admin-main"><header className="admin-topbar"><div><span className="admin-live-dot" /> CINEMA CONTROL ROOM</div><span>{new Intl.DateTimeFormat('en', { weekday: 'long', month: 'long', day: 'numeric' }).format(new Date())}</span></header><div className="admin-content"><div className="admin-page-heading"><div><div className="admin-page-eyebrow">{panelInfo[panel].eyebrow}</div><h1>{panelInfo[panel].title}</h1><p>{panelInfo[panel].description}</p></div><button className="admin-refresh" onClick={() => void loadData()} disabled={loading}>↻ <span>Refresh</span></button></div>
      {error && <div className="admin-alert admin-alert-error" role="alert"><span>!</span>{error}<button onClick={() => setError('')}>×</button></div>}{message && <div className="admin-alert admin-alert-success" role="status"><span>✓</span>{message}<button onClick={() => setMessage('')}>×</button></div>}
      {loading ? <div className="admin-loading"><div className="admin-spinner" />Loading your cinema…</div> : <>
        {panel === 'overview' && <Overview movies={movies} auditoriums={auditoriums} showtimes={activeShowtimes} setPanel={setPanel} />}
        {panel === 'movies' && <div className="admin-two-column"><section className="admin-card"><div className="admin-card-heading"><div><span className="admin-card-kicker">{selectedMovie ? 'EDIT TITLE' : 'NEW TITLE'}</span><h2>{selectedMovie ? 'Update film details' : 'Add a film'}</h2></div><span className="admin-card-symbol">✳</span></div><form className="admin-form" onSubmit={(event) => void submitMovie(event)}><label>Film title<input required maxLength={128} value={movieForm.title} onChange={(event) => setMovieForm({ ...movieForm, title: event.target.value })} placeholder="e.g. The Grand Budapest Hotel" /></label><label>Synopsis<textarea required minLength={3} maxLength={512} rows={4} value={movieForm.description} onChange={(event) => setMovieForm({ ...movieForm, description: event.target.value })} placeholder="A short description for the film listing" /></label><div className="admin-form-row"><label>Duration <span className="field-suffix">MIN</span><input type="number" min="1" required value={movieForm.duration_minutes} onChange={(event) => setMovieForm({ ...movieForm, duration_minutes: event.target.value })} placeholder="120" /></label><label>Release date<input type="date" required value={movieForm.release_date} onChange={(event) => setMovieForm({ ...movieForm, release_date: event.target.value })} /></label></div><div className="admin-form-actions">{selectedMovie && <button className="admin-secondary-button" type="button" onClick={() => { setSelectedMovie(null); setMovieForm({ title: '', description: '', duration_minutes: '', release_date: '' }) }}>Cancel</button>}<button className="admin-primary-button" disabled={busy}>{busy ? 'Saving…' : selectedMovie ? 'Save changes' : 'Add to lineup'} <span>↗</span></button></div></form></section><section className="admin-card admin-list-card"><div className="admin-card-heading"><div><span className="admin-card-kicker">{movies.length} TITLES</span><h2>In your catalog</h2></div></div>{movies.length === 0 ? <p className="admin-muted">Your catalog is waiting for its first film.</p> : <div className="admin-record-list">{movies.map((movie, index) => <div className="admin-record" key={movie.id}><span className={`admin-record-poster admin-poster-${index % 5}`}>{movie.title.slice(0, 1)}</span><div className="admin-record-info"><strong>{movie.title}</strong><small>{movie.duration_minutes} min · {dateYear(movie.release_date)}</small></div><button className="admin-record-action" onClick={() => { setSelectedMovie(movie); setMovieForm({ title: movie.title, description: movie.description, duration_minutes: String(movie.duration_minutes), release_date: movie.release_date.slice(0, 10) }) }}>Edit <span>↗</span></button></div>)}</div>}</section></div>}
        {panel === 'showtimes' && <div className="admin-two-column"><section className="admin-card"><div className="admin-card-heading"><div><span className="admin-card-kicker">PLAN A SCREENING</span><h2>Schedule a showtime</h2></div><span className="admin-card-symbol">◷</span></div><form className="admin-form" onSubmit={(event) => void submitShowtime(event)}><label>Film<select required value={schedule.movie_id} onChange={(event) => setSchedule({ ...schedule, movie_id: event.target.value })}><option value="">Choose a film</option>{movies.map((movie) => <option value={movie.id} key={movie.id}>{movie.title}</option>)}</select></label><label>Auditorium<select required value={schedule.auditorium_id} onChange={(event) => setSchedule({ ...schedule, auditorium_id: event.target.value })}><option value="">Choose a room</option>{auditoriums.map((room) => <option value={room.id} key={room.id}>{room.name}</option>)}</select></label><label>Starts at<input type="datetime-local" required value={schedule.starts_at} onChange={(event) => setSchedule({ ...schedule, starts_at: event.target.value })} /></label><label>Ticket price <span className="field-suffix">TRY</span><input type="number" required min="0" step="0.01" value={schedule.price} onChange={(event) => setSchedule({ ...schedule, price: event.target.value })} placeholder="250.00" /></label><p className="admin-form-hint">The end time is calculated from the film duration. The room must be free for the full screening.</p><button className="admin-primary-button" disabled={busy || !movies.length || !auditoriums.length}>{busy ? 'Scheduling…' : 'Schedule screening'} <span>↗</span></button></form></section><section className="admin-card admin-list-card"><div className="admin-card-heading"><div><span className="admin-card-kicker">{activeShowtimes.length} UPCOMING</span><h2>Coming up</h2></div></div><ShowtimeList showtimes={activeShowtimes} movies={movies} auditoriums={auditoriums} /></section></div>}
        {panel === 'auditoriums' && <div className="admin-two-column"><section className="admin-card"><div className="admin-card-heading"><div><span className="admin-card-kicker">A NEW ROOM</span><h2>Create an auditorium</h2></div><span className="admin-card-symbol">▥</span></div><form className="admin-form" onSubmit={(event) => void submitAuditorium(event)}><label>Auditorium name<input required minLength={3} maxLength={64} value={auditoriumName} onChange={(event) => setAuditoriumName(event.target.value)} placeholder="e.g. Screen 4" /></label><button className="admin-primary-button" disabled={busy}>{busy ? 'Creating…' : 'Create auditorium'} <span>↗</span></button></form></section><section className="admin-card"><div className="admin-card-heading"><div><span className="admin-card-kicker">SEATING PLAN</span><h2>Add seats to a room</h2></div><span className="admin-card-symbol">⌗</span></div><form className="admin-form" onSubmit={(event) => void submitSeats(event)}><label>Choose auditorium<select required value={selectedAuditoriumID} onChange={(event) => setSelectedAuditoriumID(event.target.value)}><option value="">Choose a room</option>{auditoriums.map((room) => <option value={room.id} key={room.id}>{room.name}</option>)}</select></label><label>Row labels <small>Separate rows with commas</small><input required value={seatRows} onChange={(event) => setSeatRows(event.target.value)} placeholder="A, B, C, D" /></label><label>Seats per row<input type="number" required min="1" max="500" value={seatsPerRow} onChange={(event) => setSeatsPerRow(event.target.value)} /></label><div className="seat-plan-preview"><span>PREVIEW</span><strong>{seatRows.split(',').filter((row) => row.trim()).length * Number(seatsPerRow || 0)} seats</strong><small>Seat numbers start at 1 in each row</small></div><button className="admin-primary-button" disabled={busy || !auditoriums.length}>{busy ? 'Adding seats…' : 'Create seating plan'} <span>↗</span></button></form></section><section className="admin-card admin-room-list"><div className="admin-card-heading"><div><span className="admin-card-kicker">{auditoriums.length} ROOMS</span><h2>Your auditoriums</h2></div></div>{auditoriums.length === 0 ? <p className="admin-muted">No auditoriums created yet.</p> : <div className="room-chip-list">{auditoriums.map((room, index) => <article className="room-chip" key={room.id}><span className="room-number">{String(index + 1).padStart(2, '0')}</span><div><strong>{room.name}</strong><small>Added {dateOnly(room.created_at)}</small></div><span className="room-icon">▥</span></article>)}</div>}</section></div>}
        {panel === 'checkin' && <div className="checkin-layout"><section className="admin-card checkin-card"><div className="checkin-illustration"><span>✳</span><i /><i /><i /></div><span className="admin-card-kicker">GUEST ARRIVAL</span><h2>Scan in the good times.</h2><p>Scan a guest’s ticket QR code or enter its booking ID. Confirm the ID before redeeming; each booking can only be checked in once.</p><form className="admin-form" onSubmit={(event) => void redeemBooking(event)}><label>Booking ID<input required value={bookingID} onChange={(event) => setBookingID(event.target.value)} placeholder="Paste or scan booking UUID" /></label><button className="admin-primary-button" disabled={busy}>{busy ? 'Checking booking…' : 'Redeem booking'} <span>↗</span></button></form><button className="scan-qr-button" type="button" onClick={() => { setError(''); setMessage(''); setScanning((current) => !current) }}>{scanning ? 'Close camera' : '▦ Scan ticket QR'}</button>{scanning && <div className="qr-scanner"><video ref={videoRef} autoPlay muted playsInline /><p>Hold the ticket QR code inside the frame.</p><button type="button" onClick={() => setScanning(false)}>Stop scanning</button></div>}<div className="checkin-footnote"><span>i</span> This action is permanent. A checked-in booking cannot be redeemed again.</div></section><aside className="checkin-side"><div className="checkin-side-mark">R</div><p>One scan and they’re<br /><em>part of the story.</em></p><span>REELHOUSE · GUEST SERVICES</span></aside></div>}
      </>}
    </div></main>
  </div>
}

function Overview({ movies, auditoriums, showtimes, setPanel }: { movies: Movie[]; auditoriums: Auditorium[]; showtimes: Showtime[]; setPanel: (panel: Panel) => void }) {
  const nextTimes = [...showtimes].sort((a, b) => a.starts_at.localeCompare(b.starts_at)).slice(0, 5)
  return <><div className="admin-stat-grid"><article><div><span>IN THE CATALOG</span><b>▣</b></div><strong>{String(movies.length).padStart(2, '0')}</strong><small>Films ready for their close-up</small></article><article><div><span>UPCOMING SHOWTIMES</span><b>◷</b></div><strong>{String(showtimes.length).padStart(2, '0')}</strong><small>Screenings on the schedule</small></article><article><div><span>YOUR AUDITORIUMS</span><b>▥</b></div><strong>{String(auditoriums.length).padStart(2, '0')}</strong><small>Rooms in the house</small></article></div><div className="admin-overview-grid"><section className="admin-card admin-list-card"><div className="admin-card-heading"><div><span className="admin-card-kicker">THE NEXT FEW SCENES</span><h2>Upcoming showtimes</h2></div><button className="admin-text-link" onClick={() => setPanel('showtimes')}>View schedule ↗</button></div><ShowtimeList showtimes={nextTimes} movies={movies} auditoriums={auditoriums} /></section><section className="admin-card quick-actions"><div className="admin-card-heading"><div><span className="admin-card-kicker">MAKE IT HAPPEN</span><h2>Quick actions</h2></div></div><button onClick={() => setPanel('movies')}><span>＋</span><div><strong>Add a film</strong><small>Expand the lineup</small></div><b>↗</b></button><button onClick={() => setPanel('showtimes')}><span>◷</span><div><strong>Schedule a show</strong><small>Fill a seat, set a time</small></div><b>↗</b></button><button onClick={() => setPanel('checkin')}><span>✓</span><div><strong>Check in a guest</strong><small>Redeem a booking</small></div><b>↗</b></button></section></div></>
}

function ShowtimeList({ showtimes, movies, auditoriums }: { showtimes: Showtime[]; movies: Movie[]; auditoriums: Auditorium[] }) {
  if (!showtimes.length) return <div className="admin-empty-list"><span>◷</span><strong>No upcoming screenings</strong><small>Schedule one to see it here.</small></div>
  return <div className="admin-record-list">{showtimes.map((showtime) => <article className="admin-showtime-record" key={showtime.id}><div className="showtime-date-block"><strong>{new Date(showtime.starts_at).toLocaleDateString('en', { day: '2-digit' })}</strong><span>{new Date(showtime.starts_at).toLocaleDateString('en', { month: 'short' }).toUpperCase()}</span></div><div className="showtime-record-info"><strong>{movies.find((movie) => movie.id === showtime.movie_id)?.title ?? 'Film'}</strong><small>{new Date(showtime.starts_at).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })} · {auditoriums.find((room) => room.id === showtime.auditorium_id)?.name ?? 'Auditorium'}</small></div><strong className="showtime-record-price">{money(showtime.price_cents)}</strong></article>)}</div>
}

function messageOf(err: unknown) { return err instanceof Error ? err.message : 'Something went wrong. Please try again.' }
function money(cents: number) { return new Intl.NumberFormat('tr-TR', { style: 'currency', currency: 'TRY' }).format(cents / 100) }
function dateOnly(value: string) { return new Intl.DateTimeFormat('en', { month: 'short', day: 'numeric', year: 'numeric' }).format(new Date(value)) }
function dateYear(value: string) { return new Date(value).getFullYear() }

export default AdminApp
