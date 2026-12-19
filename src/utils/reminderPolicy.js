// Demonstration settings in minutes. No prescribed times or doses are modified.
export const defaults = {
  delay: 0,
  interval: 10,
  attempts: 2,
  threshold: 60,
  inbox: true,
  snooze: true,
  grants: [],
}
export const minutes = 60000
export function timeline(start, policy) {
  return {
    start,
    deadline: start + policy.threshold * minutes,
    interval: policy.interval * minutes,
    max: policy.attempts,
  }
}
export function nextStep(clock, count) {
  return count >= clock.max
    ? clock.deadline
    : Math.min(clock.deadline, clock.start + (count + 1) * clock.interval)
}
export const transitions = {
  medication: {
    scheduled: ['pending_confirmation', 'unconfirmed'],
    snoozed: ['pending_confirmation', 'unconfirmed'],
    pending_confirmation: ['taken', 'skipped', 'snoozed', 'unconfirmed'],
  },
  delivery: {
    queued: ['processing', 'cancelled', 'failed'],
    processing: ['submitted', 'failed', 'cancelled'],
    failed: ['queued', 'cancelled'],
  },
  escalation: {
    pending: ['active', 'cancelled'],
    active: ['acknowledged', 'cancelled'],
    acknowledged: ['active', 'resolved', 'cancelled'],
  },
}
export function move(kind, from, to) {
  if (!transitions[kind]?.[from]?.includes(to)) throw new Error('Invalid ' + kind + ' transition')
  return to
}
