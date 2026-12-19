import { patientCopy as copy } from '../../config/patientCopy'
import { Clock3 } from 'lucide-react'
import { dueAt, formatTime } from '../../utils/medicationStatus'
export default function UpcomingReminder({ rows, now, zone, connect }) {
  const upcoming = rows
    .filter((row) => !row.discontinued && ['scheduled', 'snoozed'].includes(row.status) && dueAt(row) > now)
    .sort((a, b) => dueAt(a) - dueAt(b))
  const next = upcoming[0]
  return (
    <section className="next-dose">
      <h2>
        <Clock3 aria-hidden="true" /> {copy.next}
      </h2>
      {next ? (
        <>
          {next.rx?.image && <img decoding="async" src={next.rx.image} alt={next.rx.medicine} />}
          <time dateTime={new Date(dueAt(next)).toISOString()}>{formatTime(dueAt(next), zone, true)}</time>
          <h3>{next.rx?.medicine || 'Loading prescription…'}</h3>
          <strong>
            {next.rx?.dosage} {next.rx?.unit} · {next.rx?.meal}
          </strong>
          <p className="notes">{next.rx?.instructions}</p>
          {next.status === 'snoozed' && (
            <p>Snoozed · Originally scheduled {formatTime(next.scheduledAt.toMillis(), zone, true)}</p>
          )}
          {upcoming.length > 1 && (
            <details>
              <summary>{copy.upcoming}</summary>
              {upcoming.slice(1, 4).map((r) => (
                <p key={r.id}>
                  {formatTime(dueAt(r), zone, true)} · {r.rx?.medicine}
                </p>
              ))}
            </details>
          )}
        </>
      ) : (
        <>
          <p>{copy.none}</p>
          {!rows.length && (
            <>
              <p>{copy.consent}</p>
              {connect ? (
                <button className="button" onClick={connect}>
                  {copy.connect}
                </button>
              ) : (
                <a className="button" href="#connections">
                  {copy.connect}
                </a>
              )}
            </>
          )}
        </>
      )}
    </section>
  )
}
