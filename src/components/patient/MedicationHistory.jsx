import { patientCopy as copy } from '../../config/patientCopy'
import { useEffect, useContext } from 'react'
import { Reminders } from './PatientReminders'
import { joinDoses } from '../../utils/familyReport'
import { useSession } from '../../hooks/useSession'
import { watchHistoryDay } from '../../services/reminderService'
import { useState } from 'react'
import { Field } from '../common/UI'
import { labels, formatTime, dayKey } from '../../utils/medicationStatus'
import ProgressSummary from './ProgressSummary'

export default function MedicationHistory({ rows, zone, now }) {
  const today = dayKey(now, zone)
  const [date, setDate] = useState(today)
  const { user } = useSession()
  const { source } = useContext(Reminders)
  const [archive, save] = useState({})
  const key = [date, zone, user.uid].join('/')
  const past = date && date < today
  useEffect(() => {
    if (!past) return
    return watchHistoryDay(
      user.uid,
      date,
      zone,
      (doses) => save({ key, doses }),
      () => save({ key, error: true }),
    )
  }, [past, date, zone, user.uid, key])
  const loaded = archive.key === key && archive.doses
  const items = (past && loaded ? joinDoses({ ...source, doses: loaded }) : rows).filter(
    (row) => dayKey(row.scheduledAt.toMillis(), zone) === date && row.scheduledAt.toMillis() <= now,
  )
  return (
    <section id="history">
      <h2>{copy.records}</h2>
      <Field
        label={copy.date}
        type="date"
        value={date}
        max={today}
        onChange={(e) => setDate(e.target.value)}
      />
      {past && !loaded ? (
        archive.key === key && archive.error ? (
          <p role="alert">Unable to load history. Please retry.</p>
        ) : (
          <p role="status">Loading history…</p>
        )
      ) : (
        <>
          <ProgressSummary rows={items} now={now} />
          {items.length === 0 && <p>{copy.noRecords}</p>}
          {items.map((row) => (
            <article key={row.id}>
              <strong>
                {row.rx?.medicine} · {labels[row.status]}
              </strong>
              <p>Prescribed time: {formatTime(row.scheduledAt.toMillis(), zone)}</p>
              <p>
                Response:{' '}
                {row.responseAt ? formatTime(row.responseAt.toMillis(), zone, true) : 'None recorded'}
              </p>
              {row.discontinued && <p>Prescription discontinued</p>}
            </article>
          ))}
        </>
      )}
    </section>
  )
}
