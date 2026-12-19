import { patientCopy as copy } from '../../config/patientCopy'
import { labels, formatTime, dueAt } from '../../utils/medicationStatus'
import { Button } from '../common/UI'

export default function MedicineCard({ row, zone, open }) {
  const { rx, status } = row
  const instructions = rx && (
    <>
      <p>{rx.meal}</p>
      <p className="notes">{rx.instructions}</p>
    </>
  )
  return (
    <article className="medicine">
      {rx?.image && <img loading="lazy" decoding="async" src={rx.image} alt={rx.medicine} />}
      <h3>{rx?.medicine || 'Loading prescription…'}</h3>
      <p>Scheduled {formatTime(row.scheduledAt.toMillis(), zone, !open)}</p>
      {rx && (
        <>
          <strong>
            {rx.dosage} {rx.unit}
          </strong>
          {open ? (
            <details>
              <summary>Instructions</summary>
              {instructions}
            </details>
          ) : (
            instructions
          )}
        </>
      )}
      <p aria-live="polite" className={'dose-status ' + status}>
        {labels[status]}
      </p>
      {status === 'snoozed' && <p>Reminder: {formatTime(dueAt(row), zone, true)}</p>}
      {rx && open && !row.discontinued && status === 'pending_confirmation' && (
        <Button onClick={() => open(row)}>{copy.respond}</Button>
      )}
    </article>
  )
}
