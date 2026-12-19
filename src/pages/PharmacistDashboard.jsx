import { MobileNav, useInitialTab } from '../components/common/Mobile'
import { useEffect, useState } from 'react'
import { CalendarPlus, UsersRound, Pill, LayoutDashboard, ChevronRight } from 'lucide-react'
import { Button } from '../components/common/UI'
import {
  Slot,
  PageHeader,
  SectionHeader,
  ErrorState,
  Status,
  Empty,
  Toast,
} from '../components/common/Workspace'
import { Loading } from '../components/common/UI'
import PatientList from '../components/pharmacist/PatientList'
import MedicineList from '../components/pharmacist/MedicineList'
import MedicineForm from '../components/pharmacist/MedicineForm'
import PrescriptionDetails from '../components/pharmacist/PrescriptionDetails'
import { useConnections } from '../hooks/useClinical'
import { stateOf } from '../utils/medicationScheduler'

export default function PharmacistDashboard() {
  const { approved, links, rows, error } = useConnections()
  const initial = useInitialTab()
  const [page, setPage] = useState(initial)
  const [selected, select] = useState('')
  const [editing, setEditing] = useState(null)
  const [notice, setNotice] = useState('')
  const [, tick] = useState(0)
  useEffect(() => {
    const timer = setInterval(() => tick((n) => n + 1), 60000)
    return () => clearInterval(timer)
  }, [])
  function go(next, rx = null) {
    setNotice('')
    setEditing(rx)
    setPage(next)
    window.scrollTo(0, 0)
  }
  function done(message) {
    go('medications')
    setNotice(message || '')
  }
  if (error) return <ErrorState>Cannot read patient records. Check access.</ErrorState>
  if (!rows) return <Loading />
  const patients = new Map(approved.map((link) => [link.id, link]))
  const prescriptions = rows
    .filter((r) => patients.has(r.connectionId))
    .map((r) => ({ ...r, patientName: patients.get(r.connectionId).patientName }))
    .sort((a, b) => b.createdAt.toMillis() - a.createdAt.toMillis())
  const current = prescriptions.find((r) => r.id === editing?.id)
  const filter = patients.has(selected) ? selected : ''
  const active = prescriptions.filter((rx) => stateOf(rx) === 'Active')
  const upcoming = prescriptions
    .filter((rx) => ['Active', 'Upcoming'].includes(stateOf(rx)))
    .sort((a, b) => a.end.localeCompare(b.end))
  const open = (rx) => go('details', rx)
  const pending = links.filter((l) => l.status === 'pending')
  const headings = {
    overview: 'Pharmacy overview',
    patients: 'Patient directory',
    medications: filter ? patients.get(filter).patientName : 'Prescriptions',
    form: editing ? 'Edit schedule' : 'New prescription',
    details: 'Prescription details',
  }
  return (
    <div className="pharmacy">
      <MobileNav
        page={page}
        navigate={(id) => {
          select('')
          go(id)
        }}
        title={page === 'form' || page === 'details' ? headings[page] : undefined}
        hidden={page === 'form'}
        back={page === 'details' ? () => go('medications') : null}
      />
      <Slot>
        {[
          ['overview', LayoutDashboard],
          ['patients', UsersRound],
          ['medications', Pill],
        ].map(([item, Icon]) => (
          <button
            key={item}
            aria-label={item}
            title={item}
            aria-pressed={item === page || (['details', 'form'].includes(page) && item === 'medications')}
            onClick={() => {
              select('')
              go(item)
            }}
          >
            <Icon />
            <span>{item}</span>
          </button>
        ))}
      </Slot>
      <PageHeader
        title={headings[page]}
        subtitle={
          page === 'medications' && filter
            ? 'Patient record · ' + patients.get(filter).timeZone
            : page === 'overview'
              ? new Date().toLocaleDateString('en-GB', { dateStyle: 'full' })
              : null
        }
      >
        {approved.length > 0 && !['form', 'details'].includes(page) && (
          <Button onClick={() => go('form')}>
            <CalendarPlus size={19} />
            New schedule
          </Button>
        )}
      </PageHeader>
      <Toast>{notice}</Toast>
      {page === 'overview' && (
        <>
          <section className="summary-strip">
            {[
              [approved.length, 'Authorized patients', 'patients'],
              [active.length, 'Active schedules', 'medications'],
              [pending.length, 'Awaiting approval', 'patients'],
            ].map(([n, label, dest]) => (
              <button key={label} onClick={() => go(dest)}>
                <span>{label}</span>
                <strong>{n}</strong>
                <ChevronRight size={18} />
              </button>
            ))}
          </section>
          {!approved.length ? (
            <section className="first-step">
              <h2>Connect your first patient</h2>
              <p>Request approval with the patient’s one-time connection code before creating a schedule.</p>
              <Button onClick={() => go('patients')}>Connect a patient</Button>
            </section>
          ) : (
            <div className="overview-grid">
              <section>
                <SectionHeader title="Recent prescriptions">
                  <button className="link" onClick={() => go('medications')}>
                    View all
                  </button>
                </SectionHeader>
                {!prescriptions.length && <Empty>No prescriptions recorded.</Empty>}
                {[...prescriptions]
                  .sort((a, b) => b.updatedAt.toMillis() - a.updatedAt.toMillis())
                  .slice(0, 6)
                  .map((rx) => (
                    <button key={rx.id} className="rx-row" onClick={() => open(rx)}>
                      <span>
                        <strong>{rx.medicine}</strong>
                        <small>
                          {rx.patientName} · {rx.dosage} {rx.unit}
                        </small>
                      </span>
                      <span>
                        <Status value={stateOf(rx)} />
                        <small>
                          {rx.updatedAt
                            .toDate()
                            .toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })}{' '}
                          · v{rx.version}
                        </small>
                      </span>
                    </button>
                  ))}
              </section>
              <section>
                <SectionHeader title="Treatment ending soon" />
                {!upcoming.length && <Empty>No upcoming completions.</Empty>}
                {upcoming.slice(0, 5).map((rx) => (
                  <button key={rx.id} className="rx-row" onClick={() => open(rx)}>
                    <time dateTime={rx.end}>
                      {new Date(rx.end + 'T12:00').toLocaleDateString('en-GB', {
                        day: '2-digit',
                        month: 'short',
                      })}
                    </time>
                    <span>
                      <strong>{rx.patientName}</strong>
                      <small>{rx.medicine}</small>
                    </span>
                    <ChevronRight size={18} />
                  </button>
                ))}
              </section>
            </div>
          )}
        </>
      )}
      {page === 'patients' && (
        <PatientList
          links={links}
          rows={prescriptions}
          view={(id) => {
            select(id)
            go('medications')
          }}
        />
      )}
      {page === 'medications' && (
        <MedicineList
          rows={prescriptions}
          patients={approved}
          selected={filter}
          select={select}
          open={open}
        />
      )}
      {editing && !current && <p role="alert">This prescription is no longer accessible.</p>}
      {page === 'details' && current && (
        <PrescriptionDetails key={current.version} rx={current} edit={(rx) => go('form', rx)} done={done} />
      )}
      {page === 'form' && (!editing || current) && (
        <MedicineForm patients={approved} selected={filter} initial={editing} done={done} />
      )}
    </div>
  )
}
