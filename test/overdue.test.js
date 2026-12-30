import assert from 'node:assert/strict';
import { test } from 'node:test';
import { isOverdue } from '../src/overdue.js';

for (const zone of ['Asia/Taipei', 'UTC', 'America/New_York']) {
  test(`${zone} Overdue only from midnight on the day after the due date`, () => {
    process.env.TZ = zone;
    const dueDate = '2026-01-15';
    assert.equal(isOverdue(dueDate, new Date(2026, 0, 14, 23, 59, 59, 999)), false);
    assert.equal(isOverdue(dueDate, new Date(2026, 0, 15, 0, 0)), false);
    assert.equal(isOverdue(dueDate, new Date(2026, 0, 15, 23, 59, 59, 999)), false);
    assert.equal(isOverdue(dueDate, new Date(2026, 0, 16, 0, 0)), true);
  });
}

test('The same instant is overdue in Taipei but still the due date in New York', () => {
  const now = new Date('2026-01-15T17:00:00Z');
  process.env.TZ = 'Asia/Taipei';
  assert.equal(isOverdue('2026-01-15', now), true);
  process.env.TZ = 'America/New_York';
  assert.equal(isOverdue('2026-01-15', now), false);
});

test('The last day of the previous year is overdue after New Year', () => {
  assert.equal(isOverdue('2025-12-31', new Date(2026, 0, 1)), true);
});

test('Uses the local date of today when now is omitted', () => {
  assert.equal(isOverdue('2000-01-01'), true);
  assert.equal(isOverdue('9999-12-31'), false);
});

test('A leap day is a valid due date', () => {
  assert.equal(isOverdue('2028-02-29', new Date(2028, 1, 29)), false);
});

test('An invalid date or format throws RangeError', () => {
  for (const dueDate of [
    '', 'abc', '2026-02-29', '2026-13-01', '2026-1-5',
    '2026/01/15', '2026-01-15 ', '2026-01-15T00:00:00',
  ]) {
    assert.throws(() => isOverdue(dueDate), RangeError, JSON.stringify(dueDate));
  }
});

test('A non-string dueDate throws RangeError', () => {
  for (const dueDate of [undefined, null, new Date(2026, 0, 15), Object.create(null)]) {
    assert.throws(() => isOverdue(dueDate), RangeError);
  }
});

test('An invalid now throws RangeError', () => {
  for (const now of [new Date(NaN), '2026-01-16', null]) {
    assert.throws(() => isOverdue('2026-01-15', now), RangeError);
  }
});

test('now accepts a millisecond timestamp', () => {
  assert.equal(isOverdue('2026-01-15', new Date(2026, 0, 16).getTime()), true);
});

test('Dates still compare correctly when now has a five-digit or BC year', () => {
  assert.equal(isOverdue('9999-12-31', new Date(10000, 0, 1)), true);
  assert.equal(isOverdue('2026-01-15', new Date(-2026, 0, 15)), false);
});

test('Overdue still starts the next day when Sao Paulo switches to daylight saving time at midnight', () => {
  process.env.TZ = 'America/Sao_Paulo';
  assert.equal(isOverdue('2018-11-04', new Date(2018, 10, 4, 12, 0)), false);
  assert.equal(isOverdue('2018-11-04', new Date(2018, 10, 5, 0, 0)), true);
});
