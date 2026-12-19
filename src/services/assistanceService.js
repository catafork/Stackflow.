import { clinical } from './connectionService'
export const askForHelp = (occurrenceId, message) => clinical('help', { occurrenceId, message })
export const coordinate = (action, link, request, notes = '') =>
  clinical(action, {
    connectionId: link.id,
    grantId: link.grantId,
    id: request.id,
    revision: request.revision || 0,
    notes,
  })
export const cancelHelp = (id) => clinical('cancelHelp', { id })
