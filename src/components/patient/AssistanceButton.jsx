import { patientCopy as copy } from '../../config/patientCopy'
import { HandHeart } from 'lucide-react'
import { useState } from 'react'
import { Button } from '../common/UI'
import { useAction } from '../../hooks/useClinical'
import { askForHelp, cancelHelp } from '../../services/assistanceService'

export default function AssistanceButton({ requests, occurrenceId = null }) {
  const { busy, run, error } = useAction()
  const [message, setMessage] = useState('')
  const pending = requests?.find(
    (item) =>
      item.kind !== 'escalation' &&
      item.occurrenceId === occurrenceId &&
      ['pending', 'acknowledged'].includes(item.status),
  )
  return (
    <div className="help">
      {pending?.status === 'acknowledged' ? (
        <p role="status">{pending.handlerName} is checking on you.</p>
      ) : pending ? (
        <>
          <p role="status">
            Help request pending.{' '}
            {pending.notificationIds.length
              ? 'Family notification recorded.'
              : 'No authorized family member to notify.'}
          </p>
          <Button disabled={busy} onClick={() => run(() => cancelHelp(pending.id))}>
            {copy.cancel}
          </Button>
        </>
      ) : (
        <>
          <details>
            <summary>{copy.addMessage}</summary>
            <label>
              {copy.message}
              <input maxLength={500} value={message} onChange={(e) => setMessage(e.target.value)} />
            </label>
          </details>
          <Button
            disabled={busy || !requests}
            onClick={() =>
              run(async () => {
                await askForHelp(occurrenceId, message)
                setMessage('')
              })
            }
          >
            <HandHeart />
            {copy.help}
          </Button>
        </>
      )}
      <small>Shared with approved caregivers. No emergency response or push delivery.</small>
      {error && <p role="alert">{error}</p>}
    </div>
  )
}
