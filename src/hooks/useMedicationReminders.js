import { useEffect, useMemo, useRef, useState } from 'react'
import { watchPatient, transition, chime, enableAudio } from '../services/reminderService'
import { dueAction, labels, dayKey, wakeAt, finalStatus } from '../utils/medicationStatus'
import { useAction } from './useClinical'
import { joinDoses } from '../utils/familyReport'

export function useMedicationReminders(uid, zone) {
  const [source, set] = useState({})
  const [now, tick] = useState(Date.now)
  const today = dayKey(now, zone)
  const [queue, setQueue] = useState([])
  const [sound, setSound] = useState(false)
  const [warning, warn] = useState('')
  const [notice, notify] = useState('')
  const action = useAction()
  const [manual, show] = useState(null)
  const running = useRef(new Map())
  const sounded = useRef(new Set())
  useEffect(() => {
    const update = () => tick(Date.now())

    document.addEventListener('visibilitychange', update)
    const stop = watchPatient(
      uid,
      (key, rows) => {
        tick(Date.now())
        set((prev) => ({ ...prev, [key]: rows }))
      },
      () => set({ error: true }),
      today,
      zone,
    )
    return () => {
      document.removeEventListener('visibilitychange', update)
      stop()
    }
  }, [uid, today, zone])
  const rows = useMemo(() => {
    if (!source.doses || !source.prescriptions || !source.history) return []
    return joinDoses({
      ...source,
      doses: [
        ...new Map(
          [...source.doses, ...(source.later || []), ...(source.earlier || [])].map((row) => [row.id, row]),
        ).values(),
      ],
    })
  }, [source])
  // Refresh displayed times on the minute and wake for exact deadlines, including snoozes.
  useEffect(() => {
    let wake = now - (now % 60000) + 60000
    for (const row of rows) {
      if (finalStatus(row) || row.discontinued) continue
      const at = wakeAt(row)
      wake = Math.min(wake, at > now ? at : now + 5000)
    }
    const timer = setTimeout(() => tick(Date.now()), Math.max(1, wake - Date.now()))
    return () => clearTimeout(timer)
  }, [rows, now])
  useEffect(() => {
    if (document.hidden) return
    for (const row of rows) {
      const event = dueAction(row, Date.now())
      const key = [row.id, row.responseVersion, row.presentation, row.followUps].join(':')
      if (!event || !row.rx || (running.current.get(key) ?? 0) > now) continue
      running.current.set(key, Infinity)
      transition(row, event)
        .then((result) => {
          if (result.claimed)
            setQueue((old) => [
              ...old.filter((x) => x.id !== row.id),
              {
                id: row.id,
                revision: result.revision,
                attempt: result.attempt,
              },
            ])
          warn('')
        })
        .catch(() => warn('Cannot synchronize reminders. Retrying…'))
        .finally(() => running.current.set(key, Date.now() + 5000))
    }
  }, [rows, now])
  const findPending = (entry) =>
    entry &&
    rows.find(
      (row) =>
        row.id === entry.id &&
        !row.discontinued &&
        row.status === 'pending_confirmation' &&
        row.responseVersion === entry.revision &&
        (entry.attempt === undefined || entry.attempt === (row.followUps ?? 0)),
    )
  const alarm = findPending(manual) || queue.map(findPending).find(Boolean)
  useEffect(() => {
    if (!alarm || manual) return
    const key = [alarm.id, alarm.responseVersion, alarm.followUps].join(':')
    if (sounded.current.has(key)) return
    sounded.current.add(key)
    if (sound) chime()
  }, [alarm, manual, sound])
  function close(row) {
    show(null)
    setQueue((old) => old.filter((item) => item.id !== row.id || item.revision !== row.responseVersion))
  }
  function answer(row, event, minutes) {
    action.run(async () => {
      await transition(row, event, minutes)
      tick(Date.now())
      close(row)
      notify(row.rx.medicine + ' · ' + labels[event] + (minutes ? ' for ' + minutes + ' minutes' : ''))
    })
  }
  return {
    rows,
    now,
    source,
    warning,
    notice,
    alarm,
    answer,
    close,
    action,
    sound,
    toggle: () =>
      action.run(async () => {
        if (!sound) await enableAudio()
        setSound(!sound)
      }),
    open: (row) => show({ id: row.id, revision: row.responseVersion }),
  }
}
