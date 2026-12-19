import { MobileNav, Preferences } from './Mobile'
import { lazy, useState, useEffect, useRef } from 'react'
import { Navigate, Outlet, Link, useLocation } from 'react-router-dom'
import { PanelLeft, Bell, UserRound, ChevronDown, Home, Type } from 'lucide-react'
import { Loading, Brand, SignOut, Modal } from './UI'
import { Slots, Empty, PageHeader } from './Workspace'
import { useSession } from '../../hooks/useSession'
import { dashboardPath } from '../../utils/roles'
import { watchRows } from '../../services/connectionService'
import { limit, orderBy } from 'firebase/firestore'
const ManageInvites = lazy(() => import('./Invitation').then((m) => ({ default: m.ManageInvites })))
const ReminderSettings = lazy(() => import('../patient/ReminderSettings'))
const PatientReminders = lazy(() => import('../patient/PatientReminders'))

function Inbox({ user, role }) {
  const [open, setOpen] = useState(false)
  const [rows, set] = useState(null)
  useEffect(() => {
    if (!open) return
    set(null)
    const patient = role === 'patient'
    return watchRows(
      patient ? 'notifications' : 'connections',
      patient ? { recipientId: user.uid } : { pharmacistId: user.uid },
      set,
      () => set('error'),
      [orderBy(patient ? 'createdAt' : 'updatedAt', 'desc'), limit(30)],
    )
  }, [open, user.uid, role])
  return (
    <>
      <button className="icon" aria-label="Notifications" onClick={() => setOpen(true)}>
        <Bell size={21} />
      </button>
      {open && (
        <Modal drawer title="Notifications" close={() => setOpen(false)}>
          {!rows ? (
            <Loading />
          ) : rows === 'error' ? (
            <p role="alert">Unable to load notifications.</p>
          ) : !rows.length ? (
            <Empty>No updates yet.</Empty>
          ) : (
            rows.map((r) => (
              <article className="update" key={r.id}>
                <strong>{r.medicine || r.patientName || 'Connection request'}</strong>
                <p>
                  {r.status ||
                    {
                      supply:'Estimated supply shortfall. Review Medicines.',
                      reminder: 'Medication reminder',
                      followUp: 'Reminder follow-up',
                      create: 'Prescription created',
                      edit: 'Schedule updated',
                      discontinue: 'Prescription discontinued',
                    }[r.action] ||
                    'Update'}{' '}
                  · {(r.updatedAt || r.createdAt).toDate().toLocaleString()}
                </p>
              </article>
            ))
          )}
        </Modal>
      )}
    </>
  )
}
function Shell({ user, role }) {
  const [bottom, setBottom] = useState(null)
  const [mobileTitle, setTitle] = useState(null)
  const [connected, online] = useState(navigator.onLine)
  useEffect(() => {
    const refresh = () => online(navigator.onLine)
    window.addEventListener('online', refresh)
    window.addEventListener('offline', refresh)
    return () => {
      window.removeEventListener('online', refresh)
      window.removeEventListener('offline', refresh)
    }
  }, [])
  const [nav, setNav] = useState(null)
  const [inbox, setInbox] = useState(null)
  const [compact, setCompact] = useState(false)
  const [large, setLarge] = useState(false)
  const account = useLocation().pathname.endsWith('/account')
  const menu = useRef(null)
  const { displayName } = useSession()
  const name = displayName || user.displayName || user.email?.split('@')[0] || role
  const path = dashboardPath(role)
  useEffect(() => {
    const outside = (e) => {
      if (!menu.current?.contains(e.target) || e.key === 'Escape') menu.current?.removeAttribute('open')
    }
    document.addEventListener('pointerdown', outside)
    document.addEventListener('keydown', outside)
    return () => {
      document.removeEventListener('pointerdown', outside)
      document.removeEventListener('keydown', outside)
    }
  }, [])
  const body = <Outlet />
  return (
    <Slots.Provider value={{ nav, inbox, bottom, mobileTitle }}>
      <div className={['dashboard', role, compact ? 'compact' : '', large ? 'large' : ''].join(' ')}>
        <a className="skip" href="#content">
          Skip to content
        </a>
        <aside>
          <Brand />
          <nav aria-label="Workspace">
            {account && (
              <Link aria-label="Overview" to={path}>
                <Home />
                <span>Overview</span>
              </Link>
            )}
            <div ref={setNav} className="nav-list" />
          </nav>
          <span className="byline">Care beyond distance</span>
        </aside>
        <header className="toolbar">
          <button
            className="icon collapse"
            aria-label="Toggle sidebar"
            aria-expanded={!compact}
            onClick={() => setCompact(!compact)}
          >
            <PanelLeft size={20} />
          </button>
          <Brand />
          <div ref={setTitle} className="mobile-title" />
          <strong className="role-title">
            {{ family: 'Family care', patient: 'Patient portal', pharmacist: 'Pharmacy workspace' }[role]}
          </strong>
          <div className="tools">
            {role === 'patient' && (
              <button
                className="icon"
                title="Larger text"
                aria-label="Larger text"
                aria-pressed={large}
                onClick={() => setLarge(!large)}
              >
                <Type />
              </button>
            )}
            {role === 'family' ? <div ref={setInbox} /> : <Inbox user={user} role={role} />}
            <details ref={menu} className="account-menu">
              <summary aria-label="Account menu">
                <span className="avatar">{name[0].toUpperCase()}</span>
                <span>{name}</span>
                <ChevronDown size={16} />
              </summary>
              <div>
                <Link to={path + '/account'} onClick={() => (menu.current.open = false)}>
                  <UserRound size={18} />
                  Account
                </Link>
                <SignOut />
              </div>
            </details>
          </div>
        </header>
        {!connected && role !== 'family' && <p role="alert">Offline. Reconnect to load or save changes.</p>}
        <main id="content" tabIndex={-1}>
          {role === 'patient' ? <PatientReminders>{body}</PatientReminders> : body}
        </main>
        <div ref={setBottom} />
      </div>
    </Slots.Provider>
  )
}
export function ProtectedDashboard({ required }) {
  const { status, role, user } = useSession()
  if (status === 'loading') return <Loading />
  if (status !== 'ready' || role !== required) return <Navigate replace to={dashboardPath(role)} />
  return <Shell key={user.uid} role={role} user={user} />
}
export function Account() {
  const { user, role, timeZone } = useSession()
  return (
    <>
      <MobileNav page="account" />
      <PageHeader title="Account" />
      <section>
        <h2>{user.email}</h2>
        <p>Assigned role: {role}</p>
        {timeZone && <p>Time zone: {timeZone}</p>}
        <SignOut />
      </section>
      <Preferences />
      {role !== 'family' && <ManageInvites />}
      {role === 'patient' && <ReminderSettings />}
    </>
  )
}
