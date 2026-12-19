import Stock from '../common/Stock'
import { useEffect, useState } from 'react'
import { Button, Modal } from '../common/UI'
import { discontinue, watchHistory, watchResponses } from '../../services/medicineService'
import { labels, formatTime } from '../../utils/medicationStatus'
import { useAction } from '../../hooks/useClinical'
import SchedulePreview from './SchedulePreview'

export default function PrescriptionDetails({ rx, edit, done }) {
  const [history, setHistory] = useState(null)
  const [responses, setResponses] = useState(null)
  useEffect(() => watchResponses(rx, setResponses, () => setResponses('error')), [rx.id])
  const [confirm, setConfirm] = useState(false)
  const { run, busy, error } = useAction()
  useEffect(() => watchHistory(rx, setHistory, () => setHistory('error')), [rx.id, rx.version])
  return (
    <section>
      <h2>{rx.medicine}</h2>
      <p>
        {rx.patientName} · {rx.patientId}
      </p>
      <SchedulePreview rx={rx} />
      <Stock rx={rx} now={Date.now()}/>
      <div className="actions">
        <Button onClick={() => done()}>Back</Button>
        {!rx.discontinued && (
          <>
            <Button onClick={() => edit(rx)}>Edit schedule</Button>
            <Button className="button danger" onClick={() => setConfirm(true)}>
              Discontinue
            </Button>
          </>
        )}
      </div>
      <details>
        <summary>Patient responses</summary>
        {!responses && <p>Loading…</p>}
        {responses === 'error' && <p role="alert">Cannot load patient responses.</p>}
        {Array.isArray(responses) && (
          <>
            <p>Patient reports only · {rx.timeZone}</p>
            {responses
              .filter((r) => r.status !== 'scheduled')
              .sort((a, b) => b.scheduledAt.toMillis() - a.scheduledAt.toMillis())
              .map((row) => (
                <p key={row.id}>
                  {formatTime(row.scheduledAt.toMillis(), rx.timeZone, true)} · {labels[row.status]}
                  {row.responseAt &&
                    ' · Recorded ' + formatTime(row.responseAt.toMillis(), rx.timeZone, true)}
                </p>
              ))}
          </>
        )}
      </details>
      <h3>Schedule revisions</h3>
      {!history && <p role="status">Loading history…</p>}
      {history === 'error' && <p role="alert">Cannot load history. Reopen to retry.</p>}
      {Array.isArray(history) &&
        [...history]
          .sort((a, b) => b.version - a.version)
          .map((h) => (
            <details key={h.id}>
              <summary>
                Version {h.version} · {h.action} · {h.updatedAt.toDate().toLocaleString()}
              </summary>
              <p>Pharmacist UID: {h.pharmacistId}</p>
              <SchedulePreview rx={h} />
            </details>
          ))}
      {confirm && (
        <Modal title="Discontinue prescription?" busy={busy} close={() => setConfirm(false)}>
          <p>
            Remove future scheduled doses of {rx.medicine} for {rx.patientName}? Prior records and responses
            will be retained.
          </p>
          <Button
            disabled={busy}
            className="button danger"
            onClick={() =>
              run(async () => {
                await discontinue(rx)
                done('Prescription discontinued.')
              })
            }
          >
            Confirm discontinuation
          </Button>
          {error && <p role="alert">{error}</p>}
        </Modal>
      )}
    </section>
  )
}
