// Cron expression parser, DST-safe next-run calculator, interval guard, and humanizer.

import { resolveTimezone } from '../core/paths.mjs';

const DAY_NAMES = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const MONTH_NAMES = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December'
];

function parseCronField(fieldStr, min, max) {
  const values = new Set();
  for (const part of String(fieldStr || '*').split(',')) {
    const [rangePart, stepPart] = part.trim().split('/');
    const step = stepPart ? Math.max(1, parseInt(stepPart, 10) || 1) : 1;
    let start = min;
    let end = max;
    if (rangePart !== '*' && rangePart !== '') {
      if (rangePart.includes('-')) {
        const [a, b] = rangePart.split('-').map((n) => parseInt(n, 10));
        if (!Number.isFinite(a) || !Number.isFinite(b)) throw new Error(`Invalid cron range "${part}"`);
        start = a;
        end = b;
      } else {
        const val = parseInt(rangePart, 10);
        if (!Number.isFinite(val)) throw new Error(`Invalid cron value "${part}"`);
        start = val;
        end = stepPart ? max : val;
      }
    }
    if (start < min || end > max || start > end) throw new Error(`Cron value out of range "${part}"`);
    for (let i = start; i <= end; i += step) values.add(max === 7 && i === 7 ? 0 : i);
  }
  return values;
}

export function parseCron(expression) {
  let raw = String(expression || '').trim();
  let tz = null;
  const tzMatch = /^(?:CRON_TZ|TZ)=(\S+)\s+(.+)$/.exec(raw);
  if (tzMatch) {
    tz = tzMatch[1];
    raw = tzMatch[2].trim();
  }
  const fields = raw.split(/\s+/);
  if (fields.length !== 5) throw new Error('A schedule needs 5 cron fields: minute hour day month weekday.');
  return {
    tz,
    raw,
    minutes: parseCronField(fields[0], 0, 59),
    hours: parseCronField(fields[1], 0, 23),
    days: parseCronField(fields[2], 1, 31),
    months: parseCronField(fields[3], 1, 12),
    weekdays: parseCronField(fields[4], 0, 7),
    domStar: fields[2] === '*',
    dowStar: fields[4] === '*',
    fields
  };
}

export function getZonedDateParts(date = new Date(), timeZone = 'UTC') {
  let tz = timeZone || 'UTC';
  try {
    Intl.DateTimeFormat('en-US', { timeZone: tz });
  } catch {
    tz = 'UTC';
  }
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat('en-US', {
      timeZone: tz,
      year: 'numeric',
      month: 'numeric',
      day: 'numeric',
      weekday: 'short',
      hour: 'numeric',
      minute: 'numeric',
      hour12: false
    })
      .formatToParts(date)
      .map((p) => [p.type, p.value])
  );
  const dowMap = { Sun: 0, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6 };
  const hourRaw = parseInt(parts.hour, 10);
  return {
    year: parseInt(parts.year, 10),
    month: parseInt(parts.month, 10),
    day: parseInt(parts.day, 10),
    hour: hourRaw === 24 ? 0 : hourRaw,
    minute: parseInt(parts.minute, 10),
    dayOfWeek: dowMap[parts.weekday] ?? date.getUTCDay()
  };
}

function cronMatchesParsed(c, date, tz) {
  const p = getZonedDateParts(date, c.tz || tz);
  if (!c.minutes.has(p.minute) || !c.hours.has(p.hour) || !c.months.has(p.month)) return false;
  const domOk = c.days.has(p.day);
  const dowOk = c.weekdays.has(p.dayOfWeek);
  if (!c.domStar && !c.dowStar) return domOk || dowOk;
  return domOk && dowOk;
}

export function matchesCron(cronExpression, date = new Date(), fallbackTz = 'UTC') {
  try {
    return cronMatchesParsed(parseCron(cronExpression), date, fallbackTz);
  } catch {
    return false;
  }
}

export function nextRunAt(cronExpression, timezone = 'UTC', from = new Date()) {
  let c;
  try {
    c = parseCron(cronExpression);
  } catch {
    return null;
  }
  const tz = c.tz || timezone || 'UTC';
  const startMs = Math.floor(from.getTime() / 60000) * 60000 + 60000;
  const limit = 366 * 24 * 60;
  for (let i = 0; i < limit; i++) {
    const d = new Date(startMs + i * 60000);
    const p = getZonedDateParts(d, tz);
    if (!c.months.has(p.month)) {
      const skip = p.hour < 22 ? (22 - p.hour) * 60 + (59 - p.minute) : 0;
      if (skip > 0) i += skip;
      continue;
    }
    const domOk = c.days.has(p.day);
    const dowOk = c.weekdays.has(p.dayOfWeek);
    const dayOk = !c.domStar && !c.dowStar ? domOk || dowOk : domOk && dowOk;
    if (!dayOk) {
      const skip = p.hour < 22 ? (22 - p.hour) * 60 + (59 - p.minute) : 0;
      if (skip > 0) i += skip;
      continue;
    }
    if (!c.hours.has(p.hour)) {
      const skip = 59 - p.minute;
      if (skip > 0) i += skip;
      continue;
    }
    if (c.minutes.has(p.minute)) return d.toISOString();
  }
  return null;
}

export function minIntervalMinutes(cronExpression) {
  const c = parseCron(cronExpression);
  const mins = [...c.minutes].sort((a, b) => a - b);
  const hours = [...c.hours].sort((a, b) => a - b);
  const times = [];
  for (const h of hours) for (const m of mins) times.push(h * 60 + m);
  if (times.length <= 1) return 24 * 60;
  let best = Infinity;
  for (let i = 1; i < times.length; i++) best = Math.min(best, times[i] - times[i - 1]);
  best = Math.min(best, times[0] + 24 * 60 - times[times.length - 1]);
  return best;
}

function fmtTime(h, m) {
  const suffix = h >= 12 ? 'PM' : 'AM';
  const hh = h % 12 === 0 ? 12 : h % 12;
  return `${hh}:${String(m).padStart(2, '0')} ${suffix}`;
}

function describeDays(c) {
  const dows = [...c.weekdays].sort((a, b) => a - b);
  if (c.dowStar && c.domStar) return 'Every day';
  if (!c.dowStar) {
    const key = dows.join(',');
    if (key === '1,2,3,4,5') return 'Every weekday';
    if (key === '0,6') return 'Every weekend';
    if (dows.length === 7) return 'Every day';
    return `Every ${dows
      .map((d) => DAY_NAMES[d])
      .join(', ')
      .replace(/, ([^,]*)$/, ' and $1')}`;
  }
  const doms = [...c.days].sort((a, b) => a - b);
  const ord = (n) => `${n}${['th', 'st', 'nd', 'rd'][(n % 100 > 10 && n % 100 < 14) || n % 10 > 3 ? 0 : n % 10]}`;
  const monthPart =
    c.fields[3] === '*' ? 'of every month' : `of ${[...c.months].map((m) => MONTH_NAMES[m - 1]).join(', ')}`;
  return `On the ${doms.map(ord).join(', ')} ${monthPart}`;
}

export function humanizeCron(expression) {
  let c;
  try {
    c = parseCron(expression);
  } catch {
    return String(expression || '');
  }
  const [mF, hF] = c.fields;
  const mins = [...c.minutes].sort((a, b) => a - b);
  const hours = [...c.hours].sort((a, b) => a - b);
  const days = describeDays(c);
  const dayPrefix = days === 'Every day' ? '' : `${days}, `;
  const stepMatch = /^\*\/(\d+)$/.exec(mF);
  if (stepMatch && hF === '*') return `${dayPrefix}every ${stepMatch[1]} minutes`.replace(/^./, (s) => s.toUpperCase());
  const hourStep = /^\*\/(\d+)$/.exec(hF);
  if (hourStep && mins.length === 1) {
    const base = `every ${hourStep[1]} hours${mins[0] ? ` at :${String(mins[0]).padStart(2, '0')}` : ''}`;
    return `${dayPrefix}${base}`.replace(/^./, (s) => s.toUpperCase());
  }
  if (hF === '*' && mins.length === 1) {
    const base = mins[0] === 0 ? 'every hour' : `every hour at :${String(mins[0]).padStart(2, '0')}`;
    return `${dayPrefix}${base}`.replace(/^./, (s) => s.toUpperCase());
  }
  if (hours.length * mins.length <= 4) {
    const times = [];
    for (const h of hours) for (const m of mins) times.push(fmtTime(h, m));
    return `${days} at ${times.join(', ').replace(/, ([^,]*)$/, ' and $1')}`;
  }
  return `${days}, ${hours.length * mins.length} times a day`;
}

export function routineTimezone(routine, settings) {
  if (routine.timezone && routine.timezone !== 'auto') {
    try {
      Intl.DateTimeFormat('en-US', { timeZone: routine.timezone });
      return routine.timezone;
    } catch {
      // fall through
    }
  }
  return resolveTimezone(settings);
}
