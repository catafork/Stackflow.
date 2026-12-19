import { clinical, watchRows } from './connectionService'

export const savePrescription = (id, connectionId, form, version) =>
  clinical(version ? 'edit' : 'create', { id, connectionId, form, version })
export const discontinue = ({ id, connectionId, version }) =>
  clinical('discontinue', { id, connectionId, version })

const scope = ({ patientId, pharmacistId, connectionId, id }) => ({
  patientId,
  pharmacistId,
  connectionId: connectionId ?? id,
})
export const watchHistory = (rx, receive, fail) =>
  watchRows('prescriptionHistory', { ...scope(rx), prescriptionId: rx.id }, receive, fail)
export const watchResponses = (rx, receive, fail) =>
  watchRows('medicationOccurrences', { ...scope(rx), prescriptionId: rx.id }, receive, fail)

export function watchPrescriptions(links, receive, fail) {
  const groups = new Map()
  if (!links.length) receive([])
  const stops = links.map((link) =>
    watchRows(
      'prescriptions',
      scope(link),
      (rows) => {
        if (!rows) groups.delete(link.id)
        else groups.set(link.id, rows)
        receive(groups.size === links.length ? Array.from(groups.values()).flat() : null)
      },
      fail,
    ),
  )
  return () => stops.forEach((stop) => stop())
}
