import Stock from '../components/common/Stock'
import { ReceiveInvite } from '../components/common/Invitation'
import { MobileNav, useMobile, useInitialTab } from '../components/common/Mobile'
import { useState } from 'react'
import { patientCopy as copy } from '../config/patientCopy'
import { useContext } from 'react'
import { Bell, BellOff, CalendarDays, History, Users } from 'lucide-react'
import { Reminders } from '../components/patient/PatientReminders'
import { Slot } from '../components/common/Workspace'
import { Button, Loading } from '../components/common/UI'
import { useSession } from '../hooks/useSession'
import { dayKey, finalStatus, formatTime } from '../utils/medicationStatus'
import { stateOf } from '../utils/medicationScheduler'
import ConnectionRequests from '../components/patient/ConnectionRequests'
import AssistanceButton from '../components/patient/AssistanceButton'
import MedicineCard from '../components/patient/MedicineCard'
import MedicationHistory from '../components/patient/MedicationHistory'
import TodayMedications from '../components/patient/TodayMedications'
import UpcomingReminder from '../components/patient/UpcomingReminder'

export default function PatientDashboard() {
  const mobile = useMobile()
  const initial = useInitialTab()
  const [page, go] = useState(initial)
  const home = !mobile || page === 'overview'
  const { displayName, user } = useSession()
  const { source, rows, now, zone, sound, toggle, open, notice, action } = useContext(Reminders)
  const today = dayKey(now, zone)
  const day = rows.filter(
    (r) => dayKey(r.scheduledAt.toMillis(), zone) === today && (!r.discontinued || finalStatus(r)),
  )
  const outstanding = rows.filter(
    (r) => !r.discontinued && !day.includes(r) && ['pending_confirmation', 'snoozed'].includes(r.status),
  )
  const active = source.prescriptions?.filter((rx) => ['Active','Upcoming'].includes(stateOf(rx)))
  if (!source.doses || !source.history || !source.prescriptions || !source.help) return <Loading />
  const quick = (
    <section className="quick">
      <AssistanceButton requests={source.help} />
      <div>
        <Button className="secondary" aria-pressed={sound} onClick={toggle}>
          {sound ? <Bell /> : <BellOff />}
          {sound ? copy.soundOn : copy.soundOff}
        </Button>
        <small>{copy.keepOpen}</small>
      </div>
    </section>
  )
  return (
    <div className="patient-home">
      <MobileNav page={page} navigate={go} />
      {home && (
        <>
          <h1>Hello, {displayName || user.displayName || user.email?.split('@')[0] || 'there'}</h1>
          <p>
            {formatTime(now, zone, true)} · {zone}
          </p>
        </>
      )}
      <Slot>
        {[
          ['today', copy.today, CalendarDays],
          ['history', copy.history, History],
          ['connections', copy.connections, Users],
        ].map(([id, label, Icon]) => (
          <a key={id} href={'#' + id} aria-label={label}>
            <Icon />
            <span>{label}</span>
          </a>
        ))}
      </Slot>
      {home && (
        <>
          <div className="patient-lead" id="today">
            <UpcomingReminder
              rows={rows}
              zone={zone}
              now={now}
              connect={mobile ? () => go('family') : undefined}
            />
            {!mobile && quick}
          </div>
          {action.error && <p role="alert">{action.error}</p>}
          {notice && (
            <div role="status" className="toast">
              {notice}
            </div>
          )}
          {source.help
            .filter(
              (item) =>
                item.kind !== 'escalation' &&
                item.occurrenceId &&
                ['pending', 'acknowledged'].includes(item.status),
            )
            .map((item) => (
              <section key={item.id}>
                <h2>
                  Help with {rows.find((r) => r.id === item.occurrenceId)?.rx?.medicine || 'medication'}
                </h2>
                <AssistanceButton occurrenceId={item.occurrenceId} requests={source.help} />
              </section>
            ))}

          {outstanding.length > 0 && (
            <section>
              <h2>{copy.earlier}</h2>
              {outstanding.map((row) => (
                <MedicineCard key={row.id} row={row} zone={zone} open={open} />
              ))}
            </section>
          )}
          <TodayMedications rows={day} now={now} zone={zone} open={open} />
          {mobile && quick}
        </>
      )}
      {(!mobile || page === 'medicines') && (
        <>
          <section>
            <h2>{copy.active}</h2>
            {mobile && (
              <div className="invite-actions">
                <ReceiveInvite />
              </div>
            )}
            {!active.length && <p>{copy.empty}</p>}
            {active.map((rx) => (
              <details key={rx.id}>
                <summary>
                  {rx.medicine} · {rx.dosage} {rx.unit}
                </summary>
                <p>
                  {rx.start} – {rx.end}
                </p>
                <p>
                  {rx.times.join(', ')} · {rx.timeZone}
                </p>
                <p>{rx.meal}</p>
                <p className="notes">{rx.instructions}</p>
              <Stock rx={rx} now={now}/>
              </details>
            ))}
          </section>
          <MedicationHistory rows={rows} zone={zone} now={now} />
        </>
      )}
      {(!mobile || page === 'family') && <ConnectionRequests now={now} />}
    </div>
  )
}
