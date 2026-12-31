import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildHolidayRangeAdditions,
  doHolidayGroupsConflict,
  formatPreservedHolidaySummary,
} from './holidayScheduler';
import { HolidayEntry } from '../types/dtr';

test('buildHolidayRangeAdditions adds 21..29 while preserving existing holidays and events', () => {
  const existing: HolidayEntry[] = [
    { day: 21, label: 'Christmas Break', appliesTo: 'all' },
    { day: 25, label: 'Christmas Day', appliesTo: 'all' },
    { day: 30, label: 'Rizal Day', appliesTo: 'all' },
  ];

  const result = buildHolidayRangeAdditions({
    existing,
    month: 12,
    year: 2026,
    startDay: 21,
    endDay: 29,
    label: 'Christmas Break',
    targetGroup: 'all',
  });

  assert.equal(result.ok, true);
  assert.deepEqual(result.addedDays, [22, 23, 24, 26, 27, 28, 29]);
  assert.deepEqual(
    result.preservedEntries.map((e) => `${e.day}:${e.label}`),
    ['21:Christmas Break', '25:Christmas Day']
  );

  const day25 = result.nextHolidays.find((h) => h.day === 25);
  assert.equal(day25?.label, 'Christmas Day');
  const day30 = result.nextHolidays.find((h) => h.day === 30);
  assert.equal(day30?.label, 'Rizal Day');
  assert.equal(result.nextHolidays.length, 10);
});

test('buildHolidayRangeAdditions never overrides an existing single-day event', () => {
  const existing: HolidayEntry[] = [
    { day: 25, label: 'Christmas Day', appliesTo: 'all' },
  ];

  const result = buildHolidayRangeAdditions({
    existing,
    month: 12,
    year: 2026,
    startDay: 25,
    endDay: null,
    label: 'School Party',
    targetGroup: 'all',
  });

  assert.equal(result.ok, true);
  assert.deepEqual(result.addedDays, []);
  assert.equal(result.preservedEntries.length, 1);
  assert.equal(result.nextHolidays.length, 1);
  assert.equal(result.nextHolidays[0].label, 'Christmas Day');
});

test('buildHolidayRangeAdditions preserves group-specific events and allows disjoint groups', () => {
  const existing: HolidayEntry[] = [
    { day: 22, label: 'JHS Recognition', appliesTo: 'jhs' },
    { day: 24, label: 'Christmas Eve', appliesTo: 'all' },
  ];

  // Adding All Employees 21..25 preserves both Dec 22 (JHS) and Dec 24 (All)
  const allResult = buildHolidayRangeAdditions({
    existing,
    month: 12,
    year: 2026,
    startDay: 21,
    endDay: 25,
    label: 'Year-End Break',
    targetGroup: 'all',
  });
  assert.equal(allResult.ok, true);
  assert.deepEqual(allResult.addedDays, [21, 23, 25]);
  assert.deepEqual(
    allResult.preservedEntries.map((e) => e.day),
    [22, 24]
  );

  // Adding SHS 21..23 can share Dec 22 with JHS because JHS and SHS are disjoint
  const shsResult = buildHolidayRangeAdditions({
    existing,
    month: 12,
    year: 2026,
    startDay: 21,
    endDay: 23,
    label: 'SHS Research Week',
    targetGroup: 'shs',
  });
  assert.equal(shsResult.ok, true);
  assert.deepEqual(shsResult.addedDays, [21, 22, 23]);
  assert.equal(shsResult.preservedEntries.length, 0);
});

test('buildHolidayRangeAdditions validates month bounds and endDay >= startDay', () => {
  const reversed = buildHolidayRangeAdditions({
    existing: [],
    month: 12,
    year: 2026,
    startDay: 29,
    endDay: 21,
    label: 'Break',
    targetGroup: 'all',
  });
  assert.equal(reversed.ok, false);
  assert.match(reversed.error || '', /earlier than Start Day/i);

  const febInvalid = buildHolidayRangeAdditions({
    existing: [],
    month: 2,
    year: 2026,
    startDay: 25,
    endDay: 29,
    label: 'Midterm Break',
    targetGroup: 'all',
  });
  assert.equal(febInvalid.ok, false);
  assert.match(febInvalid.error || '', /between 1 and 28/i);

  const leapFebValid = buildHolidayRangeAdditions({
    existing: [],
    month: 2,
    year: 2024,
    startDay: 28,
    endDay: 29,
    label: 'Leap Break',
    targetGroup: 'all',
  });
  assert.equal(leapFebValid.ok, true);
  assert.deepEqual(leapFebValid.addedDays, [28, 29]);
});

test('doHolidayGroupsConflict checks disjoint vs overlapping target groups', () => {
  assert.equal(doHolidayGroupsConflict('jhs', 'shs'), false);
  assert.equal(doHolidayGroupsConflict('teachers', 'non_teaching'), false);
  assert.equal(doHolidayGroupsConflict('all', 'jhs'), true);
  assert.equal(doHolidayGroupsConflict('teachers', 'jhs'), true);
  assert.equal(doHolidayGroupsConflict('non_teaching', 'shs'), true);
  assert.equal(doHolidayGroupsConflict('jhs', 'jhs'), true);
});

test('formatPreservedHolidaySummary formats preserved entries clearly', () => {
  const summary = formatPreservedHolidaySummary(
    [
      { day: 21, label: 'Christmas Break', appliesTo: 'all' },
      { day: 25, label: 'Christmas Day', appliesTo: 'all' },
    ],
    12
  );
  assert.match(summary, /Dec 21 \(Christmas Break/);
  assert.match(summary, /Dec 25 \(Christmas Day/);
});
