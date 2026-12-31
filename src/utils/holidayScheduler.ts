import { HolidayEntry, HolidayTargetGroup } from '../types/dtr';
import { getDaysInMonth, getHolidayTargetGroupLabel, MONTH_NAMES } from './dtrEngine';

export interface BuildHolidayRangeInput {
  existing: HolidayEntry[];
  month: number;
  year: number;
  startDay: number;
  endDay?: number | null;
  label: string;
  targetGroup: HolidayTargetGroup;
}

export interface BuildHolidayRangeResult {
  ok: boolean;
  error?: string;
  nextHolidays: HolidayEntry[];
  addedDays: number[];
  preservedEntries: HolidayEntry[];
  effectiveStartDay: number;
  effectiveEndDay: number;
}

/**
 * Determines whether two target groups could conflict on the same calendar day.
 * Only disjoint pairs (teachers vs non_teaching, jhs vs shs) can share a day without
 * overriding each other in attendance calculations.
 */
export function doHolidayGroupsConflict(
  existingGroup: HolidayTargetGroup | undefined,
  incomingGroup: HolidayTargetGroup | undefined
): boolean {
  const a: HolidayTargetGroup = existingGroup || 'all';
  const b: HolidayTargetGroup = incomingGroup || 'all';
  if (a === 'all' || b === 'all') return true;
  if (a === b) return true;
  if (
    (a === 'teachers' && b === 'non_teaching') ||
    (a === 'non_teaching' && b === 'teachers')
  ) {
    return false;
  }
  if ((a === 'jhs' && b === 'shs') || (a === 'shs' && b === 'jhs')) {
    return false;
  }
  return true;
}

export function sortHolidayEntries(entries: HolidayEntry[]): HolidayEntry[] {
  return [...entries].sort(
    (a, b) => a.day - b.day || (a.appliesTo || 'all').localeCompare(b.appliesTo || 'all')
  );
}

/**
 * Adds a single-day event or an inclusive [startDay..endDay] range without overriding
 * any existing holidays or events that conflict on those dates.
 */
export function buildHolidayRangeAdditions(
  input: BuildHolidayRangeInput
): BuildHolidayRangeResult {
  const maxDays = getDaysInMonth(input.year, input.month);
  const trimmedLabel = (input.label || '').trim();
  const targetGroup: HolidayTargetGroup = input.targetGroup || 'all';

  if (!trimmedLabel) {
    return {
      ok: false,
      error: 'Please enter a holiday or event description.',
      nextHolidays: sortHolidayEntries(input.existing),
      addedDays: [],
      preservedEntries: [],
      effectiveStartDay: 1,
      effectiveEndDay: 1,
    };
  }

  if (!Number.isFinite(input.startDay)) {
    return {
      ok: false,
      error: `Please enter a valid Start Day (1–${maxDays}).`,
      nextHolidays: sortHolidayEntries(input.existing),
      addedDays: [],
      preservedEntries: [],
      effectiveStartDay: 1,
      effectiveEndDay: 1,
    };
  }

  const startDay = Math.round(input.startDay);
  const hasEndDay =
    input.endDay !== undefined && input.endDay !== null && Number.isFinite(input.endDay);
  const endDay = hasEndDay ? Math.round(input.endDay as number) : startDay;

  if (startDay < 1 || startDay > maxDays) {
    return {
      ok: false,
      error: `Start Day must be between 1 and ${maxDays} for ${MONTH_NAMES[input.month - 1]} ${input.year}.`,
      nextHolidays: sortHolidayEntries(input.existing),
      addedDays: [],
      preservedEntries: [],
      effectiveStartDay: startDay,
      effectiveEndDay: endDay,
    };
  }

  if (endDay < 1 || endDay > maxDays) {
    return {
      ok: false,
      error: `End Day must be between 1 and ${maxDays} for ${MONTH_NAMES[input.month - 1]} ${input.year}.`,
      nextHolidays: sortHolidayEntries(input.existing),
      addedDays: [],
      preservedEntries: [],
      effectiveStartDay: startDay,
      effectiveEndDay: endDay,
    };
  }

  if (endDay < startDay) {
    return {
      ok: false,
      error: `End Day (${endDay}) cannot be earlier than Start Day (${startDay}).`,
      nextHolidays: sortHolidayEntries(input.existing),
      addedDays: [],
      preservedEntries: [],
      effectiveStartDay: startDay,
      effectiveEndDay: endDay,
    };
  }

  const addedDays: number[] = [];
  const preservedEntries: HolidayEntry[] = [];
  const additions: HolidayEntry[] = [];

  for (let day = startDay; day <= endDay; day++) {
    const conflicts = input.existing.filter(
      (entry) =>
        entry.day === day && doHolidayGroupsConflict(entry.appliesTo || 'all', targetGroup)
    );

    if (conflicts.length > 0) {
      preservedEntries.push(...conflicts);
    } else {
      addedDays.push(day);
      additions.push({
        day,
        label: trimmedLabel,
        appliesTo: targetGroup,
      });
    }
  }

  return {
    ok: true,
    nextHolidays: sortHolidayEntries([...input.existing, ...additions]),
    addedDays,
    preservedEntries: sortHolidayEntries(preservedEntries),
    effectiveStartDay: startDay,
    effectiveEndDay: endDay,
  };
}

export function formatPreservedHolidaySummary(
  preservedEntries: HolidayEntry[],
  month: number,
  maxItems = 4
): string {
  if (preservedEntries.length === 0) return '';
  const monthShort = MONTH_NAMES[month - 1].slice(0, 3);
  const shown = preservedEntries
    .slice(0, maxItems)
    .map(
      (e) =>
        `${monthShort} ${e.day} (${e.label} · ${getHolidayTargetGroupLabel(e.appliesTo || 'all')})`
    );
  const remaining = preservedEntries.length - shown.length;
  return remaining > 0 ? `${shown.join(', ')}, +${remaining} more` : shown.join(', ');
}
