import { useEffect, useId, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { HeartPulse, Search, X, LogOut } from 'lucide-react'
import { logout } from '../../services/auth'

export function Brand() {
  return (
    <Link className="brand" to="/">
      <span className="logo">
        <HeartPulse size={24} />
      </span>
      <span className="brand-text">
        Medi<span>Reminder</span>
      </span>
    </Link>
  )
}

export function Button({ children, className = '', ...props }) {
  return (
    <button
      type="button"
      className={['button', ...className.split(' ').filter((token) => token && token !== 'button')].join(' ')}
      {...props}
    >
      {children}
    </button>
  )
}

export function Field({ label, ...props }) {
  return (
    <label>
      {label}
      {props.type === 'search' ? (
        <span className="search">
          <Search size={18} />
          <input type="search" {...props} />
        </span>
      ) : (
        <input required {...props} />
      )}
    </label>
  )
}

export function Modal({ title, close, children, busy = false, drawer = false }) {
  const titleId = useId()
  const ref = useRef(null)
  useEffect(() => {
    const dialog = ref.current
    dialog.showModal()
    return () => dialog.close()
  }, [])
  return (
    <dialog
      className={drawer ? 'drawer' : ''}
      aria-labelledby={titleId}
      ref={ref}
      onCancel={(event) => (busy ? event.preventDefault() : close())}
    >
      <button className="icon" aria-label="Close" disabled={busy} onClick={close}>
        <X />
      </button>
      <h2 id={titleId}>{title}</h2>
      {children}
    </dialog>
  )
}

export function Loading() {
  return (
    <div className="skeleton" role="status">
      <span className="sr">Loading…</span>
      <i />
      <i />
      <i />
    </div>
  )
}

export function SignOut() {
  const [status, set] = useState('')
  return (
    <div>
      <Button
        disabled={status === 'busy'}
        onClick={async () => {
          set('busy')
          try {
            await logout()
          } catch {
            set('error')
          }
        }}
      >
        <LogOut size={19} /> Sign out
      </Button>
      {status === 'error' && <p role="alert">Sign out failed. Please retry.</p>}
    </div>
  )
}
