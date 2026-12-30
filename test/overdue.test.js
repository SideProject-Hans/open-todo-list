import assert from 'node:assert/strict';
import { test } from 'node:test';
import { isOverdue } from '../src/overdue.js';

for (const zone of ['Asia/Taipei', 'UTC', 'America/New_York']) {
  test(`${zone} 到期日隔天零時才算逾期`, () => {
    process.env.TZ = zone;
    const dueDate = '2026-01-15';
    assert.equal(isOverdue(dueDate, new Date(2026, 0, 14, 23, 59, 59, 999)), false);
    assert.equal(isOverdue(dueDate, new Date(2026, 0, 15, 0, 0)), false);
    assert.equal(isOverdue(dueDate, new Date(2026, 0, 15, 23, 59, 59, 999)), false);
    assert.equal(isOverdue(dueDate, new Date(2026, 0, 16, 0, 0)), true);
  });
}

test('同一時刻在台北已逾期，在紐約仍是到期日', () => {
  const now = new Date('2026-01-15T17:00:00Z');
  process.env.TZ = 'Asia/Taipei';
  assert.equal(isOverdue('2026-01-15', now), true);
  process.env.TZ = 'America/New_York';
  assert.equal(isOverdue('2026-01-15', now), false);
});

test('跨年後前一年的最後一天已逾期', () => {
  assert.equal(isOverdue('2025-12-31', new Date(2026, 0, 1)), true);
});

test('省略 now 時使用今天的本地日期', () => {
  assert.equal(isOverdue('2000-01-01'), true);
  assert.equal(isOverdue('9999-12-31'), false);
});

test('閏日可作為到期日', () => {
  assert.equal(isOverdue('2028-02-29', new Date(2028, 1, 29)), false);
});

test('無效的日期或格式會拋出 RangeError', () => {
  for (const dueDate of [
    '', 'abc', '2026-02-29', '2026-13-01', '2026-1-5',
    '2026/01/15', '2026-01-15 ', '2026-01-15T00:00:00',
  ]) {
    assert.throws(() => isOverdue(dueDate), RangeError, JSON.stringify(dueDate));
  }
});

test('非字串的 dueDate 會拋出 RangeError', () => {
  for (const dueDate of [undefined, null, new Date(2026, 0, 15), Object.create(null)]) {
    assert.throws(() => isOverdue(dueDate), RangeError);
  }
});

test('無效的 now 會拋出 RangeError', () => {
  for (const now of [new Date(NaN), '2026-01-16', null]) {
    assert.throws(() => isOverdue('2026-01-15', now), RangeError);
  }
});

test('now 可使用毫秒時間戳記', () => {
  assert.equal(isOverdue('2026-01-15', new Date(2026, 0, 16).getTime()), true);
});

test('now 為五位數年份或西元前仍能比較日期', () => {
  assert.equal(isOverdue('9999-12-31', new Date(10000, 0, 1)), true);
  assert.equal(isOverdue('2026-01-15', new Date(-2026, 0, 15)), false);
});

test('聖保羅午夜切換日光節約時間時仍以隔天為逾期起點', () => {
  process.env.TZ = 'America/Sao_Paulo';
  assert.equal(isOverdue('2018-11-04', new Date(2018, 10, 4, 12, 0)), false);
  assert.equal(isOverdue('2018-11-04', new Date(2018, 10, 5, 0, 0)), true);
});
