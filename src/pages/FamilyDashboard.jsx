import { ReceiveInvite } from '../components/common/Invitation'
import { MobileNav, useMobile, useInitialTab } from '../components/common/Mobile'
import { useState, useEffect, useMemo } from 'react'
import { UserRoundPlus } from 'lucide-react'
import { Button, Field, Loading } from '../components/common/UI'
import { useAction, useConnections } from '../hooks/useClinical'
import { useCare } from '../hooks/useCare'
import { requestAccess } from '../services/connectionService'
import { attention } from '../utils/care'
import { dayKey } from '../utils/medicationStatus'
import { summary as daily, joinDoses } from '../utils/familyReport'
import Circle from '../components/family/Circle'
import NotificationCenter from '../components/family/NotificationCenter'
import Monitor from '../components/family/PatientWorkspace'
function Connections({ links }) {
  const [code, setCode] = useState('')
  const [relationship, describe] = useState('')
  const [sent, setSent] = useState(false)
  const { busy, error, run } = useAction()
  return (
    <section>
      <h2>Connect a patient</h2>
      <div className="invite-actions">
        <ReceiveInvite />
      </div>
      <form
        onSubmit={(e) => {
          e.preventDefault()
          setSent(false)
          run(async () => {
            const result = await requestAccess(code, relationship)
            setCode('')
            setSent(result.id)
          })
        }}
      >
        <Field
          label="Patient connection code"
          autoComplete="off"
          value={code}
          onChange={(e) => setCode(e.target.value)}
        />
        <Field
          label="Relationship to patient (optional)"
          required={false}
          maxLength={50}
          value={relationship}
          onChange={(e) => describe(e.target.value)}
        />
        <Button type="submit" disabled={busy}>
          <UserRoundPlus size={20} />
          {busy ? 'Sending…' : 'Request access'}
        </Button>
      </form>
      {links.some((l) => l.id === sent && l.status === 'pending') && (
        <p role="status">Request sent. Waiting for patient approval.</p>
      )}
      {error && <p role="alert">{error}</p>}
      {links
        .filter((l) => l.status !== 'approved')
        .map((l) => (
          <p key={l.id}>
            Request · {l.createdAt.toDate().toLocaleString()} · {l.status}
          </p>
        ))}
    </section>
  )
}

function Relative({ link, select, now }) {
  const today = dayKey(now, link.timeZone)
  const source = useCare(link, today, false)
  if (!source || source.error)
    return (
      <p>
        {link.patientName} · {source?.error ? 'Access unavailable' : 'Loading…'}
      </p>
    )
  const doses = joinDoses(source)
  const state = attention({ ...source, doses }, now)
  const counts = daily(doses, now)
  const count = state.active.length
  return (
    <button
      className="relative"
      style={{ order: state.first.rank }}
      onClick={() => select(link.id, state.first.page)}
    >
      <strong>
        {count
          ? link.patientName +
            ' · ' +
            count +
            (state.active.some((r) => r.kind === 'escalation') ? ' open check-in or help ' : ' open help ') +
            (count === 1 ? 'request' : 'requests') +
            ' · View'
          : link.patientName + ' · ' + state.first.text}
      </strong>
      <small>
        Today · {counts.taken}/{counts.total} due marked taken · {counts.unconfirmed} unconfirmed
      </small>
    </button>
  )
}

export default function FamilyDashboard() {
  const { links, error } = useConnections()
  const [chosen, choose] = useState('')
  const initial = useInitialTab()
  const mobile = useMobile()
  const [page, setPage] = useState(initial)
  function navigate(id) {
    setPage(id)
    window.scrollTo(0, 0)
  }
  const [preferences, save] = useState({})
  const [now, tick] = useState(Date.now)
  const [online, update] = useState(navigator.onLine)
  useEffect(() => {
    const refresh = () => update(navigator.onLine)
    const timer = setInterval(() => tick(Date.now()), 10000)
    window.addEventListener('online', refresh)
    window.addEventListener('offline', refresh)
    return () => {
      clearInterval(timer)
      window.removeEventListener('online', refresh)
      window.removeEventListener('offline', refresh)
    }
  }, [])
  const approved = useMemo(() => links?.filter((l) => l.status === 'approved') || [], [links])
  useEffect(() => {
    save((prev) =>
      Object.fromEntries(Object.entries(prev).filter(([grant]) => approved.some((l) => l.grantId === grant))),
    )
  }, [approved])
  const link = approved.find((l) => l.id === chosen) || approved[0]
  function select(id, tab = 'overview') {
    choose(id)
    navigate(tab)
  }
  function change(patch) {
    save((prev) => ({ ...prev, [link.grantId]: { ...prev[link.grantId], ...patch } }))
  }
  if (!online) return <p role="alert">Offline. Reconnect to verify access and load family care.</p>
  if (error) return <p role="alert">Cannot load connections. Reload to retry.</p>
  if (!links) return <Loading />
  return (
    <div className="family-home">
      <MobileNav
        page={page}
        navigate={navigate}
        title={
          ['reports', 'help', 'connections', 'prescriptions'].includes(page)
            ? page[0].toUpperCase() + page.slice(1)
            : undefined
        }
        back={
          ['reports', 'help', 'connections', 'prescriptions'].includes(page)
            ? () => navigate(page === 'connections' ? 'circle' : 'timeline')
            : undefined
        }
      />
      <div className="care-row">
        <h1>{link?.monitoring ? page[0].toUpperCase() + page.slice(1) : 'Family care'}</h1>
        {link && (
          <>
            <label>
              Connected patients
              <select value={link.id} onChange={(e) => select(e.target.value, page)}>
                {approved.map((l) => (
                  <option key={l.id} value={l.id}>
                    {l.patientName} · {l.patientId.slice(-6)}
                  </option>
                ))}
              </select>
            </label>
          </>
        )}
      </div>
      {link && (
        <>
          {(!mobile || page === 'overview' || page === 'reports') && (
            <div className="relatives">
              {approved
                .filter((l) => l.monitoring && l.id !== link.id)
                .map((l) => (
                  <Relative key={l.grantId} link={l} select={select} now={now} />
                ))}
            </div>
          )}
          <NotificationCenter links={approved} select={select} />
        </>
      )}
      {!link ? (
        <p>Enter a code shared by the patient. Monitoring starts after their approval.</p>
      ) : link.monitoring ? (
        <Monitor
          key={link.grantId}
          link={link}
          page={page}
          navigate={navigate}
          now={Date.now()}
          filters={preferences[link.grantId] || {}}
          change={change}
        />
      ) : (
        <>
          <p>Help notifications only. The patient can enable monitoring in My connections.</p>
          <Circle link={link} />
        </>
      )}
      {(!link || !link.monitoring || page === 'connections') && <Connections links={links} />}
    </div>
  )
}
