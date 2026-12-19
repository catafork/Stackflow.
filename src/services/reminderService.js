import { where, Timestamp, limit, orderBy } from 'firebase/firestore'
import { startMs, addDays } from '../utils/care'
import { clinical, watchRows } from './connectionService'

export function watchHistoryDay(uid, date, zone, receive, fail) {
  return watchRows('medicationOccurrences', { patientId: uid }, receive, fail, [
    where('scheduledAt', '>=', Timestamp.fromMillis(startMs(date, zone))),
    where('scheduledAt', '<', Timestamp.fromMillis(startMs(addDays(date, 1), zone))),
  ])
}
export const watchPatient = (uid, receive, fail, today, zone) => {
  const midnight = Timestamp.fromMillis(startMs(today, zone))
  const tomorrow = Timestamp.fromMillis(startMs(addDays(today, 1), zone))
  const sources = {
    prescriptions: 'prescriptions',
    history: 'prescriptionHistory',
    help: 'assistanceRequests',
  }
  const stops = Object.entries(sources).map(([key, path]) =>
    watchRows(
      path,
      { patientId: uid },
      (rows) => receive(key, rows),
      fail,
      key === 'help' ? [where('status', 'in', ['pending', 'acknowledged'])] : [],
    ),
  )
  // Include outstanding reminders across midnight, even after an extended absence.
  const live = (name, filters) =>
    watchRows('medicationOccurrences', { patientId: uid }, (rows) => receive(name, rows), fail, filters)
  stops.push(
    live('doses', [where('scheduledAt', '>=', midnight), where('scheduledAt', '<', tomorrow)]),
    live('later', [where('scheduledAt', '>=', tomorrow), orderBy('scheduledAt'), limit(4)]),
    live('earlier', [
      where('scheduledAt', '<', midnight),
      where('status', 'in', ['scheduled', 'pending_confirmation', 'snoozed']),
    ]),
  )
  return () => stops.forEach((stop) => stop())
}

// The clinical API arbitrates every foreground or future background delivery.
export function transition(row, event, minutes) {
  return clinical('dose', { occurrenceId: row.id, revision: row.responseVersion ?? 0, event, minutes })
}
let audio
export async function enableAudio() {
  audio ??= new AudioContext()
  await audio.resume()
  if (audio.state !== 'running') throw new Error('Sound is unavailable in this browser.')
}
export function chime() {
  if (audio?.state !== 'running') return
  const tone = audio.createOscillator()
  const gain = audio.createGain()
  gain.gain.setValueAtTime(0.1, audio.currentTime)
  gain.gain.exponentialRampToValueAtTime(0.001, audio.currentTime + 0.7)
  tone.connect(gain).connect(audio.destination)
  tone.start()
  tone.stop(audio.currentTime + 0.7)
}
export const saveReminderPolicy = (policy) => clinical('reminderPolicy', { policy })
