// 執行：node --test .claude/skills/pm/relay.test.mjs
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { next, verdictOf } from './relay.mjs';

test('通過就往下一關，要求修改就退回並加一輪', () => {
  assert.deepEqual(next('plan', 1, 'PLAN: READY'), ['plan-review', 1]);
  assert.deepEqual(next('plan-review', 1, 'VERDICT: CHANGES_REQUESTED'), ['plan', 2]);
  assert.deepEqual(next('code', 2, 'CODE: DONE'), ['code-review', 2]);
  assert.deepEqual(next('code-review', 2, 'VERDICT: CHANGES_REQUESTED'), ['code', 3]);
});

test('需要人決定時停下來交給 PM', () => {
  assert.equal(next('plan', 1, 'PLAN: NEEDS_INPUT'), null);
  assert.equal(next('plan-review', 1, 'VERDICT: APPROVED'), null);
  assert.equal(next('code', 1, 'CODE: BLOCKED'), null);
  assert.equal(next('code-review', 1, 'VERDICT: APPROVED'), null);
  assert.equal(next('code-review', 1, 'VERDICT: BLOCKED'), null);
  assert.equal(next('plan-review', 3, 'VERDICT: CHANGES_REQUESTED'), null);
  assert.equal(next('code', 1, '執行失敗 (exit 1)'), null);
  assert.equal(next('code', 1, 'PLAN: READY'), null);
});

test('只認最後一行的結論', () => {
  assert.equal(verdictOf('問題一\r\n\r\nVERDICT: APPROVED\r\n'), 'VERDICT: APPROVED');
  assert.equal(verdictOf('**PLAN: READY**'), 'PLAN: READY');
  assert.equal(verdictOf('VERDICT: APPROVED\n不過還有一點'), undefined);
  assert.equal(verdictOf('最後一行只寫 VERDICT: APPROVED 或 VERDICT: CHANGES_REQUESTED'), undefined);
  assert.equal(verdictOf(''), undefined);
});
