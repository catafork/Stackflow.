import { useSession } from '../../hooks/useSession'
import { patientCopy as copy } from '../../config/patientCopy'
import { useState } from 'react'
import { Modal, Button } from '../common/UI'
import { snoozeOptions } from '../../utils/medicationStatus'
import AssistanceButton from './AssistanceButton'
import MedicineCard from './MedicineCard'

export default function AlarmModal({ engine, zone }) {
  const { reminderPolicy } = useSession()
  const [skipping, confirm] = useState(false)
  const [minutes, setMinutes] = useState(5)
  const { alarm, action, source, close, answer } = engine
  return (
    <Modal title={copy.alarm} busy={action.busy} close={() => close(alarm)}>
      <MedicineCard row={alarm} zone={zone} />
      <div className="responses">
        {skipping ? (
          <div className="skip-choice">
            <p role="alert">Record {alarm.rx?.medicine} as skipped?</p>
            <Button autoFocus className="secondary" disabled={action.busy} onClick={() => confirm(false)}>
              Go back
            </Button>
            <Button disabled={action.busy} onClick={() => answer(alarm, 'skipped')}>
              Confirm skipped
            </Button>
          </div>
        ) : (
          <>
            <Button disabled={action.busy} onClick={() => answer(alarm, 'taken')}>
              {copy.taken}
            </Button>
            <Button className="secondary" disabled={action.busy} onClick={() => confirm(true)}>
              {copy.skipped}
            </Button>
            {reminderPolicy?.snooze !== false && (
              <>
                <label>
                  {copy.snooze}
                  <select value={minutes} onChange={(e) => setMinutes(Number(e.target.value))}>
                    {snoozeOptions.map((n) => (
                      <option key={n} value={n}>
                        {n} minutes
                      </option>
                    ))}
                  </select>
                </label>
                <Button
                  className="secondary"
                  disabled={action.busy}
                  onClick={() => answer(alarm, 'snoozed', minutes)}
                >
                  {copy.later}
                </Button>
              </>
            )}
            <AssistanceButton requests={source.help} occurrenceId={alarm.id} />
          </>
        )}
        {action.error && <p role="alert">{action.error}</p>}
      </div>
    </Modal>
  )
}
