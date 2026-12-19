import { createContext } from 'react'
import { useSession } from '../../hooks/useSession'
import { useMedicationReminders } from '../../hooks/useMedicationReminders'
import { DEFAULT_ZONE } from '../../utils/medicationScheduler'
import AlarmModal from './AlarmModal'

export const Reminders = createContext(null)
export default function PatientReminders({ children }) {
  const { user, timeZone = DEFAULT_ZONE } = useSession()
  const engine = useMedicationReminders(user.uid, timeZone)
  return (
    <Reminders.Provider value={{ ...engine, zone: timeZone }}>
      {engine.source.error ? <p role="alert">Unable to load patient data. Reload to retry.</p> : children}
      {engine.warning && <p role="alert">{engine.warning}</p>}
      {engine.alarm && <AlarmModal key={engine.alarm.id} engine={engine} zone={timeZone} />}
    </Reminders.Provider>
  )
}
