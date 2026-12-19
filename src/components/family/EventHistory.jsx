import { useState, useEffect } from 'react'
import { orderBy } from 'firebase/firestore'
import { watchRows } from '../../services/connectionService'
import { formatTime } from '../../utils/medicationStatus'

export function Events({ events, link }) {
  if (!events) return <p role="status">Loading activity…</p>
  if (events === 'error') return <p role="alert">Cannot load activity.</p>
  if (!events.length) return <p>No recorded events yet.</p>
  return (
    <ol className="events">
      {events.map((e) => (
        <li key={e.id}>
          <strong>{e.type.replace('.', ' · ').replace('sharingUpdated', 'sharing updated')}</strong>
          <small>
            {formatTime(e.createdAt.toMillis(), link.timeZone, true)} ·{' '}
            {e.actorId === 'system'
              ? 'Reminder service'
              : e.actorId === link.patientId
                ? 'Patient'
                : e.actorId === link.familyId
                  ? 'You'
                  : 'ID …' + e.actorId.slice(-6)}
          </small>
        </li>
      ))}
    </ol>
  )
}
export function EventHistory({ link, entityId, scope = 'care', title }) {
  const [open, set] = useState(false)
  const [events, receive] = useState(null)
  useEffect(() => {
    if (open)
      return watchRows(
        'careEvents',
        { patientId: link.patientId, scope, entityId },
        receive,
        () => receive('error'),
        [orderBy('createdAt', 'desc')],
      )
  }, [open, link.patientId, scope, entityId])
  return (
    <details onToggle={(e) => set(e.currentTarget.open)}>
      <summary>{title}</summary>
      {open && <Events events={events} link={link} />}
    </details>
  )
}
