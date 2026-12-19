import { useState } from 'react'
import { Link, Navigate } from 'react-router-dom'
import { Eye, EyeOff, ArrowLeft, CheckCircle2 } from 'lucide-react'
import { Brand, Button, Field, Loading, SignOut } from '../components/common/UI'
import { Selector } from '../components/common/Workspace'
import { useSession } from '../hooks/useSession'
import { missing } from '../config/firebase'
import { login, register, enroll, recover } from '../services/auth'
import { dashboardPath } from '../utils/roles'

const roles = [
  ['patient', 'Patient'],
  ['family', 'Family member'],
  ['pharmacist', 'Pharmacist'],
]
function RequestFields() {
  return (
    <>
      <Field name="name" label="Full name" autoComplete="name" maxLength={80} />
      <Selector label="Requested role" required name="role" options={roles}>
        <option value="">Choose a role</option>
      </Selector>
      <p>All roles require administrator approval. Pharmacist credentials must be verified before access.</p>
    </>
  )
}
export default function Login({ mode }) {
  const { status, role, user } = useSession()
  const [busy, setBusy] = useState(false)
  const [success, setSuccess] = useState('')
  const [error, setError] = useState('')
  const [show, toggle] = useState(false)
  const signup = mode === 'register',
    reset = mode === 'recover',
    pending = status === 'unassigned'
  const title = pending ? 'Request access' : signup ? 'Create account' : reset ? 'Reset password' : 'Sign in'
  async function submit(e) {
    e.preventDefault()
    if (busy) return
    const data = new FormData(e.currentTarget)
    setBusy(true)
    setError('')
    try {
      const args = [data.get('email'), data.get('password'), data.has('shared')]
      if (pending || signup) {
        if (!pending) await register(...args)
        await enroll(data.get('name'), data.get('role'))
        setSuccess('Access requested. Your dashboard will be available after administrator approval.')
      } else if (reset) {
        await recover(args[0])
        setSuccess('If an account exists, check your email for a password reset link.')
      } else await login(...args)
    } catch (err) {
      setError(
        {
          'auth/network-request-failed': 'Check your connection and try again.',
          'auth/invalid-credential': 'Check your email address and password.',
          'auth/weak-password': 'Choose a stronger password.',
          'auth/email-already-in-use': 'Try signing in or resetting your password.',
          'auth/too-many-requests': 'Please wait before trying again.',
        }[err.code] || 'Unable to complete this request. Check your details or contact your administrator.',
      )
    } finally {
      setBusy(false)
    }
  }
  if (status === 'ready') return <Navigate to={dashboardPath(role)} replace />
  return (
    <main className="auth">
      <div className="auth-box">
        <Brand />
        <section>
          {status === 'setup' ? (
            <>
              <h1>Firebase setup required</h1>
              <p>Add {missing.join(', ')} to .env.local using .env.example and restart Vite.</p>
            </>
          ) : success ? (
            <>
              <CheckCircle2 />
              <h1>{reset ? 'Check your inbox' : 'Request received'}</h1>
              <p role="status">{success}</p>
            </>
          ) : status === 'checking' ? (
            <p role="status">Waiting for a connection to verify your access…</p>
          ) : status === 'error' ? (
            <>
              <p role="alert">Unable to verify your account.</p>
              <Button onClick={() => location.reload()}>Retry</Button>
            </>
          ) : status === 'loading' ? (
            <Loading />
          ) : (
            <form onSubmit={submit}>
              <h1>{title}</h1>
              {pending && <p>Your account has no assigned role. Submit a request if you haven’t already.</p>}
              {(signup || pending) && <RequestFields />}
              {!pending && <Field label="Email address" name="email" type="email" autoComplete="username" />}
              {!pending && !reset && (
                <>
                  <div className="pass">
                    <Field
                      label="Password"
                      name="password"
                      type={show ? 'text' : 'password'}
                      minLength={signup ? 8 : undefined}
                      autoComplete={signup ? 'new-password' : 'current-password'}
                    />
                    <button
                      type="button"
                      className="icon"
                      aria-label={show ? 'Hide password' : 'Show password'}
                      onClick={() => toggle(!show)}
                    >
                      {show ? <EyeOff /> : <Eye />}
                    </button>
                  </div>
                  <label className="inline">
                    <input type="checkbox" name="shared" />
                    Shared device · this tab only
                  </label>
                </>
              )}
              {error && <p role="alert">{error}</p>}
              <Button type="submit" disabled={busy}>
                {busy ? 'Please wait…' : reset ? 'Send reset link' : title}
              </Button>
              {!signup && !reset && !pending && <Link to="/recover">Forgot password?</Link>}
            </form>
          )}
          {user && <SignOut />}
        </section>
        {!user &&
          (mode === 'login' ? (
            <Link to="/register">Create an account</Link>
          ) : (
            <Link to="/login">
              <ArrowLeft size={16} /> Back to sign in
            </Link>
          ))}
      </div>
    </main>
  )
}
