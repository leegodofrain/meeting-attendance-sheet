import {
  getAttendeeStatus,
  type AttendanceStats,
  type Attendee,
  type MealPreferenceStat,
  type UnitAttendanceStat,
} from '../types/meeting';

export function computeAttendanceStats(attendees: Attendee[]): AttendanceStats {
  const expected = attendees.length;
  let attended = 0;
  let proxyCount = 0;
  let leave = 0;
  let markedAbsent = 0;

  for (const a of attendees) {
    const st = getAttendeeStatus(a);
    if (st === 'checked_in') {
      attended += 1;
      if (a.proxyName?.trim()) proxyCount += 1;
    } else if (st === 'leave') {
      leave += 1;
    } else if (st === 'absent') {
      markedAbsent += 1;
    }
  }

  const absent = expected - attended - leave;
  const rate = expected > 0 ? Math.round((attended / expected) * 1000) / 10 : 0;
  return { expected, attended, proxyCount, leave, absent, markedAbsent, rate };
}

export function computeUnitStats(attendees: Attendee[]): UnitAttendanceStat[] {
  const map = new Map<string, { expected: number; attended: number; leave: number }>();

  for (const person of attendees) {
    const unit = person.unit.trim() || '未填寫單位';
    const current = map.get(unit) ?? { expected: 0, attended: 0, leave: 0 };
    current.expected += 1;
    const st = getAttendeeStatus(person);
    if (st === 'checked_in') {
      current.attended += 1;
    } else if (st === 'leave') {
      current.leave += 1;
    }
    map.set(unit, current);
  }

  return Array.from(map.entries())
    .map(([unit, data]) => ({
      unit,
      expected: data.expected,
      attended: data.attended,
      leave: data.leave,
      absent: data.expected - data.attended - data.leave,
      rate: data.expected > 0 ? Math.round((data.attended / data.expected) * 1000) / 10 : 0,
    }))
    .sort((a, b) => b.expected - a.expected || a.unit.localeCompare(b.unit, 'zh-Hant'));
}

const MEAL_ORDER = ['葷食', '素食', '不需用餐'];

export function computeMealStats(attendees: Attendee[]): MealPreferenceStat[] {
  const map = new Map<string, { total: number; attended: number }>();

  for (const person of attendees) {
    const meal = person.mealPreference?.trim();
    if (!meal) continue;
    const current = map.get(meal) ?? { total: 0, attended: 0 };
    current.total += 1;
    if (getAttendeeStatus(person) === 'checked_in') {
      current.attended += 1;
    }
    map.set(meal, current);
  }

  return Array.from(map.entries())
    .map(([meal, data]) => ({
      meal,
      total: data.total,
      attended: data.attended,
    }))
    .sort((a, b) => {
      const idxA = MEAL_ORDER.indexOf(a.meal);
      const idxB = MEAL_ORDER.indexOf(b.meal);
      if (idxA !== -1 || idxB !== -1) {
        if (idxA === -1) return 1;
        if (idxB === -1) return -1;
        return idxA - idxB;
      }
      return b.total - a.total || a.meal.localeCompare(b.meal, 'zh-Hant');
    });
}
