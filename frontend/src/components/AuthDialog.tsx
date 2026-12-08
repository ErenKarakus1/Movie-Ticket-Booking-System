import { useState, type FormEvent } from 'react'
import { api } from '../api'
import { errorMessage } from '../utils/format'

export default function AuthDialog({ mode, setMode, onClose, onAuthenticated }: { mode: 'login' | 'register'; setMode: (mode: 'login' | 'register') => void; onClose: () => void; onAuthenticated: (token: string) => void }) {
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
