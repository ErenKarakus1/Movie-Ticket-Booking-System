import { useEffect, useState, type FormEvent } from 'react'
import { formatMoney } from '../utils/format'

type PaymentDialogProps = {
  movieTitle: string
  seatLabels: string[]
  totalPrice: number
  expiresAt: string
  busy: boolean
  onFinish: () => Promise<void>
  onCancel: () => Promise<void>
}

export default function PaymentDialog({ movieTitle, seatLabels, totalPrice, expiresAt, busy, onFinish, onCancel }: PaymentDialogProps) {
  const [cardNumber, setCardNumber] = useState('')
  const [cardName, setCardName] = useState('')
  const [expiry, setExpiry] = useState('')
  const [securityCode, setSecurityCode] = useState('')
  const [secondsRemaining, setSecondsRemaining] = useState(() => Math.max(0, Math.ceil((new Date(expiresAt).getTime() - Date.now()) / 1000)))

  useEffect(() => {
    const updateCountdown = () => setSecondsRemaining(Math.max(0, Math.ceil((new Date(expiresAt).getTime() - Date.now()) / 1000)))
    updateCountdown()
    const interval = window.setInterval(updateCountdown, 1000)
    return () => window.clearInterval(interval)
  }, [expiresAt])

  const minutes = Math.floor(secondsRemaining / 60).toString().padStart(2, '0')
  const seconds = (secondsRemaining % 60).toString().padStart(2, '0')

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    void onFinish()
  }

  function updateCardNumber(value: string) {
    const digits = value.replace(/\D/g, '').slice(0, 16)
    setCardNumber(digits.replace(/(\d{4})(?=\d)/g, '$1 '))
  }

  function updateExpiry(value: string) {
    const digits = value.replace(/\D/g, '').slice(0, 4)
    setExpiry(digits.length > 2 ? `${digits.slice(0, 2)}/${digits.slice(2)}` : digits)
  }

  return (
    <div className="payment-backdrop" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget && !busy) void onCancel() }}>
      <section className="payment-modal" role="dialog" aria-modal="true" aria-labelledby="payment-title">
        <div className="payment-modal-top"><span className="payment-brand-mark">R</span><span>REELHOUSE CHECKOUT</span><span className="payment-lock">DEMO</span></div>
        <span className="payment-kicker">YOUR SEATS ARE ON HOLD</span>
        <h2 id="payment-title">Finish your booking.</h2>
        <p className="payment-copy">Enter any made-up card details to complete this demo checkout. No payment will be taken.</p>
        <div className={`payment-countdown${secondsRemaining <= 60 ? ' payment-countdown-urgent' : ''}`} role="timer" aria-live="off">
          <span>Time left to complete your booking</span>
          <strong>{minutes}:{seconds}</strong>
        </div>

        <div className="payment-summary">
          <div><span>Film</span><strong>{movieTitle}</strong></div>
          <div><span>Seats</span><strong>{seatLabels.length ? seatLabels.join(', ') : 'Selected seats'}</strong></div>
          <div className="payment-total"><span>Total</span><strong>{formatMoney(totalPrice)}</strong></div>
        </div>

        <form className="payment-form" onSubmit={submit}>
          <label>Card number<input required inputMode="numeric" autoComplete="off" maxLength={19} pattern="[0-9]{4} [0-9]{4} [0-9]{4} [0-9]{4}" placeholder="4242 4242 4242 4242" value={cardNumber} onChange={(event) => updateCardNumber(event.target.value)} /></label>
          <label>Name on card<input required autoComplete="off" minLength={3} maxLength={60} placeholder="Alex Morgan" value={cardName} onChange={(event) => setCardName(event.target.value)} /></label>
          <div className="payment-fields-row">
            <label>Expiry date<input required inputMode="numeric" autoComplete="off" maxLength={5} pattern="(0[1-9]|1[0-2])/[0-9]{2}" placeholder="MM/YY" value={expiry} onChange={(event) => updateExpiry(event.target.value)} /></label>
            <label>Security code<input required inputMode="numeric" autoComplete="off" maxLength={4} pattern="[0-9]{3,4}" placeholder="123" value={securityCode} onChange={(event) => setSecurityCode(event.target.value)} /></label>
          </div>
          <button className="button button-primary button-full payment-finish" type="submit" disabled={busy}>{busy ? 'Finishing booking…' : `Finish payment · ${formatMoney(totalPrice)}`} <span>↗</span></button>
        </form>
        <button className="payment-cancel" type="button" disabled={busy} onClick={() => void onCancel()}>{busy ? 'Please wait…' : 'Cancel and release my seats'}</button>
        <p className="payment-disclaimer">Demo only. Card details are not stored or sent anywhere.</p>
      </section>
    </div>
  )
}
