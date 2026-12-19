const TIME_24H_RE = /^([01]\d|2[0-3]):([0-5]\d)$/;

export const DEFAULT_ROUTINE_TIMES = {
  wakeUpTime: '07:00',
  lunchTime: '13:00',
  dinnerTime: '19:30',
  sleepTime: '22:00',
};

export const ROUTINE_SLOTS = [
  {
    key: 'wakeUpTime',
    label: 'Wake-up Time',
    shortLabel: 'Wake-up',
    defaultTime: DEFAULT_ROUTINE_TIMES.wakeUpTime,
    hint: 'Morning dose after waking up',
  },
  {
    key: 'lunchTime',
    label: 'Lunch Time',
    shortLabel: 'Lunch',
    defaultTime: DEFAULT_ROUTINE_TIMES.lunchTime,
    hint: 'Midday / afternoon dose',
  },
  {
    key: 'dinnerTime',
    label: 'Dinner Time',
    shortLabel: 'Dinner',
    defaultTime: DEFAULT_ROUTINE_TIMES.dinnerTime,
    hint: 'Evening / dinner dose',
  },
  {
    key: 'sleepTime',
    label: 'Sleeping Time',
    shortLabel: 'Sleeping',
    defaultTime: DEFAULT_ROUTINE_TIMES.sleepTime,
    hint: 'Bedtime / night dose',
  },
];

export function isValidHHMM(value) {
  return typeof value === 'string' && TIME_24H_RE.test(value.trim());
}

export function sanitizeRoutineTimes(raw = {}) {
  return {
    wakeUpTime: isValidHHMM(raw?.wakeUpTime)
      ? raw.wakeUpTime.trim()
      : DEFAULT_ROUTINE_TIMES.wakeUpTime,
    lunchTime: isValidHHMM(raw?.lunchTime)
      ? raw.lunchTime.trim()
      : DEFAULT_ROUTINE_TIMES.lunchTime,
    dinnerTime: isValidHHMM(raw?.dinnerTime)
      ? raw.dinnerTime.trim()
      : DEFAULT_ROUTINE_TIMES.dinnerTime,
    sleepTime: isValidHHMM(raw?.sleepTime)
      ? raw.sleepTime.trim()
      : DEFAULT_ROUTINE_TIMES.sleepTime,
  };
}

export function addHoursToTime(hhmm, deltaHours) {
  const base = isValidHHMM(hhmm) ? hhmm : DEFAULT_ROUTINE_TIMES.wakeUpTime;
  const [h, m] = base.split(':').map(Number);
  const totalMinutes = (((h * 60 + m + Math.round(deltaHours * 60)) % 1440) + 1440) % 1440;
  const nextH = String(Math.floor(totalMinutes / 60)).padStart(2, '0');
  const nextM = String(totalMinutes % 60).padStart(2, '0');
  return `${nextH}:${nextM}`;
}

/**
 * Automatically selects administration times based on the Prescribed Frequency
 * using the user's configured Wake-up, Lunch, Dinner, and Sleeping times.
 */
export function getAutoTimesForFrequency(frequency, routineTimes = DEFAULT_ROUTINE_TIMES) {
  const rt = sanitizeRoutineTimes(routineTimes);
  const dedupeSorted = (list) => [...new Set(list.filter(isValidHHMM))];

  switch (frequency) {
    case 'Once daily':
      return [rt.wakeUpTime];
    case 'Twice daily':
      return dedupeSorted([rt.wakeUpTime, rt.dinnerTime]);
    case 'Three times daily':
      return dedupeSorted([rt.wakeUpTime, rt.lunchTime, rt.dinnerTime]);
    case 'Four times daily':
      return dedupeSorted([rt.wakeUpTime, rt.lunchTime, rt.dinnerTime, rt.sleepTime]);
    case 'Every 8 hours':
      return dedupeSorted([
        rt.wakeUpTime,
        addHoursToTime(rt.wakeUpTime, 8),
        addHoursToTime(rt.wakeUpTime, 16),
      ]);
    case 'Every 12 hours':
      return dedupeSorted([rt.wakeUpTime, addHoursToTime(rt.wakeUpTime, 12)]);
    case 'Weekly':
    case 'Specific days':
    case 'Custom':
      return [rt.wakeUpTime];
    case 'As directed':
      return [];
    default:
      return [rt.wakeUpTime];
  }
}

export function describeFrequencyAutoSlots(frequency) {
  switch (frequency) {
    case 'Once daily':
      return 'Auto-selected: Wake-up';
    case 'Twice daily':
      return 'Auto-selected: Wake-up & Dinner';
    case 'Three times daily':
      return 'Auto-selected: Wake-up, Lunch & Dinner';
    case 'Four times daily':
      return 'Auto-selected: Wake-up, Lunch, Dinner & Sleeping';
    case 'Every 8 hours':
      return 'Auto-selected: Every 8 hrs from Wake-up';
    case 'Every 12 hours':
      return 'Auto-selected: Every 12 hrs from Wake-up';
    case 'Weekly':
    case 'Specific days':
    case 'Custom':
      return 'Auto-selected: Wake-up (customize below)';
    case 'As directed':
      return 'Optional: pick any routine time below';
    default:
      return 'Auto-selected from your routine times';
  }
}

export function matchRoutineSlotLabel(hhmm, routineTimes = DEFAULT_ROUTINE_TIMES) {
  const rt = sanitizeRoutineTimes(routineTimes);
  if (hhmm === rt.wakeUpTime) return 'Wake-up';
  if (hhmm === rt.lunchTime) return 'Lunch';
  if (hhmm === rt.dinnerTime) return 'Dinner';
  if (hhmm === rt.sleepTime) return 'Sleeping';
  return '';
}
