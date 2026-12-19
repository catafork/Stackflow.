import { Button, Modal } from '../common/UI'
import { useState } from 'react'
import { EventHistory } from './EventHistory'
import { coordinate } from '../../services/assistanceService'
import { useAction } from '../../hooks/useClinical'
import { formatTime } from '../../utils/medicationStatus'

function Request({ request: r, link, rows }) {
  const { busy, error, run } = useAction()
  const escalation = r.kind === 'escalation'
  const [note, setNote] = useState('')
  const [open, setOpen] = useState(false)
  const [notes, setNotes] = useState('')
  const time = (ts) => formatTime(ts.toMillis(), link.timeZone, true)
  const related = rows.find((row) => row.id === r.occurrenceId)
  const mine = r.handlerId === link.familyId
  return (
    <article>
      <strong>
        {link.patientName} · {r.status}
      </strong>
      {escalation && (
        <>
          <p>
            <strong>{r.medicine} · Unconfirmed</strong>
          </p>
          <p>
            Scheduled {time(r.scheduledAt)} · {link.timeZone}
          </p>
          <p>
            Unanswered at {time(r.unresolvedAt)} · {r.followUps} follow-ups recorded
          </p>
          <small>Checking in does not confirm consumption.</small>
          {r.coordinationNote && <p>Check-in note: {r.coordinationNote}</p>}
        </>
      )}
      <button className="case-link" onClick={() => setOpen(true)}>
        Case details
      </button>
      {open && (
        <Modal drawer title="Assistance case" close={() => setOpen(false)}>
          <h3>
            {link.patientName} · {r.status}
          </h3>
          <p>
            Requested {time(r.createdAt)} · {link.timeZone}
          </p>
          {r.message && <p className="notes">{r.message}</p>}
          {escalation && (
            <>
              <p>
                {r.medicine} · Unconfirmed · Scheduled {time(r.scheduledAt)}
              </p>
              <p>
                Unanswered at {time(r.unresolvedAt)} · {r.followUps} follow-ups recorded
              </p>
            </>
          )}
          {related && !escalation && (
            <p>
              {related.rx?.medicine} · Scheduled {time(related.scheduledAt)}
            </p>
          )}
          {r.handlerName && <p>Handled by {r.handlerName}</p>}
          {r.resolutionNotes && <p>{r.resolutionNotes}</p>}
          <small>Case {r.id}</small>
          <EventHistory link={link} entityId={r.id} title="Case history" />
        </Modal>
      )}
      <p>
        {time(r.createdAt)}
        {!escalation && r.occurrenceId && ' · ' + (related?.rx?.medicine || 'Medication request')}
      </p>
      {r.message && <p className="notes">{r.message}</p>}
      {r.handlerId && (
        <p>
          {r.handlerName}
          {mine ? ' (you)' : ''} acknowledged at {time(r.acknowledgedAt)}
        </p>
      )}
      {r.resolvedAt && <p>Resolved {time(r.resolvedAt)}</p>}
      {r.cancelledAt && <p>Cancelled {time(r.cancelledAt)}</p>}
      {escalation && r.status === 'active' && (
        <label>
          Check-in note (optional)
          <input maxLength={300} value={note} onChange={(e) => setNote(e.target.value)} />
        </label>
      )}
      {['pending', 'active'].includes(r.status) && (
        <Button disabled={busy} onClick={() => run(() => coordinate('acknowledge', link, r, note))}>
          Acknowledge
        </Button>
      )}
      {mine && r.status === 'acknowledged' && (
        <>
          <label>
            {escalation ? 'Check-in outcome (required)' : 'Resolution notes (optional)'}
            <textarea rows={2} maxLength={800} value={notes} onChange={(e) => setNotes(e.target.value)} />
          </label>
          <div className="care-actions">
            <Button disabled={busy} onClick={() => run(() => coordinate('resolve', link, r, notes))}>
              Mark resolved
            </Button>
            <button disabled={busy} onClick={() => run(() => coordinate('release', link, r))}>
              Release to circle
            </button>
          </div>
        </>
      )}
      {r.resolutionNotes && <p>Resolution: {r.resolutionNotes}</p>}
      <EventHistory link={link} entityId={r.id} title="Case history" />
      {error && <p role="alert">{error}</p>}
    </article>
  )
}
export default function Assistance({ requests, link, rows, all }) {
  const sorted = [...requests].sort((a, b) => b.createdAt.toMillis() - a.createdAt.toMillis())
  const active = sorted.filter((r) => ['pending', 'active', 'acknowledged'].includes(r.status))
  if (!all && !active.length) return null
  return (
    <section className={active.length ? 'needs-care' : ''}>
      <h2>
        {active.some((r) => r.kind === 'escalation') ? 'Check-ins and assistance' : 'Active assistance'}
      </h2>
      {!active.length && <p>No open requests.</p>}
      {active.map((r) => (
        <Request key={r.id} request={r} link={link} rows={rows} />
      ))}
      {all && (
        <>
          <h3>Previous requests</h3>
          {sorted.length === active.length && <p>No previous requests.</p>}
          {sorted
            .filter((r) => !active.includes(r))
            .map((r) => (
              <Request key={r.id} request={r} link={link} rows={rows} />
            ))}
        </>
      )}
    </section>
  )
}
