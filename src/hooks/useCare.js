import { useEffect, useState } from 'react'
import { where, Timestamp, limit, orderBy, documentId } from 'firebase/firestore'
import { watchRows } from '../services/connectionService'
import { addDays, startMs } from '../utils/care'
import { weekStart } from '../utils/familyReport'

// All queries scoped to a grant. Each effect owns and disposes its listeners.
export function useCare(link, today, selected, from, to) {
  const [source, set] = useState({})
  const { patientId, timeZone: zone, grantId } = link
  const start = selected ? weekStart(today) : today
  const end = addDays(today, selected ? 8 : 1)
  const key = [grantId, start, end, zone].join('/')
  useEffect(() => {
    let live = true
    const stops = []
    const listen = (name, path, fields, options = []) => {
      stops.push(
        watchRows(
          path,
          { patientId, ...fields },
          (rows) => {
            if (live) set((old) => ({ ...old, [name]: rows, key }))
          },
          () => {
            if (live) set({ key, error: true })
          },
          options,
        ),
      )
    }
    set({ key })
    const at = (day) => Timestamp.fromMillis(startMs(day, zone))
    listen('doses', 'medicationOccurrences', {}, [
      where('scheduledAt', '>=', at(start)),
      where('scheduledAt', '<', at(end)),
    ])
    listen('active', 'assistanceRequests', {}, [where('status', 'in', ['pending', 'active', 'acknowledged'])])
    if (selected) listen('prescriptions', 'prescriptions', {})
    else
      listen('prescriptions', 'prescriptions', { discontinued: false }, [
        where('end', '>=', addDays(today, -1)),
      ])
    if (selected) {
      listen('past', 'assistanceRequests', {}, [
        where('status', 'in', ['cancelled', 'resolved']),
        orderBy('createdAt', 'desc'),
        limit(30),
      ])
      listen('history', 'prescriptionHistory', {}, [orderBy('updatedAt', 'desc'), limit(30)])
      listen('events', 'careEvents', { scope: 'care' }, [orderBy('createdAt', 'desc'), limit(20)])
    }
    return () => {
      live = false
      stops.forEach((stop) => stop())
    }
  }, [key, selected, patientId, start, end, today, zone])

  // Load only the part of a report or timeline outside the live workspace.
  const until = to && to < start ? addDays(to, 1) : start
  const [extra, update] = useState({})
  const rangeKey = [key, from, until].join('/')
  const needed = selected && from && from < until
  useEffect(() => {
    if (needed)
      return watchRows(
        'medicationOccurrences',
        { patientId },
        (rows) => update({ rangeKey, rows }),
        () => update({ rangeKey, error: true }),
        [
          where('scheduledAt', '>=', Timestamp.fromMillis(startMs(from, zone))),
          where('scheduledAt', '<', Timestamp.fromMillis(startMs(until, zone))),
        ],
      )
  }, [needed, rangeKey, patientId, from, until, zone])
  const ready =
    source.key === key &&
    source.doses &&
    source.active &&
    source.prescriptions &&
    (!selected || (source.history && source.events && source.past))
  const doses = ready
    ? [...source.doses, ...(needed && extra.rangeKey === rangeKey ? extra.rows || [] : [])]
    : []
  // Older occurrences reference immutable prescription versions. Fetch only missing versions.
  const ids = new Set((source.history || []).map((r) => r.id))
  const missing = selected
    ? [...new Set(doses.map((d) => d.prescriptionId + '-' + d.version).filter((id) => !ids.has(id)))]
        .sort()
        .join(',')
    : ''
  const [archive, store] = useState({})
  useEffect(() => {
    if (!missing) return
    const list = missing.split(','),
      stops = []
    store({})
    for (let i = 0; i < list.length; i += 30) {
      stops.push(
        watchRows(
          'prescriptionHistory',
          { patientId },
          (rows) => store((old) => ({ ...old, [i]: rows })),
          () => store({ error: true }),
          [where(documentId(), 'in', list.slice(i, i + 30))],
        ),
      )
    }
    return () => stops.forEach((stop) => stop())
  }, [missing, patientId])
  if (source.error || (needed && extra.rangeKey === rangeKey && extra.error) || (missing && archive.error))
    return { error: true }
  if (!ready) return null
  return {
    ...source,
    doses,
    help: [...source.active, ...(source.past || [])],
    history: [...(source.history || []), ...(missing ? Object.values(archive).flat().filter(Boolean) : [])],
    rangeLoading: needed && (extra.rangeKey !== rangeKey || !extra.rows),
  }
}
