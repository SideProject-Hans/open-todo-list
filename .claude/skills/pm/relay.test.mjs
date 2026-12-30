// Run: node --test .claude/skills/pm/relay.test.mjs
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { test } from 'node:test';
import { changed, command, greenProblem, inScope, next, redProblem, scenariosIn, snapshot, verdictOf } from './relay.mjs';

test('moves to the next gate on approval, goes back one round later when changes are requested', () => {
  assert.deepEqual(next('plan', 1, 'PLAN: READY'), ['plan-review', 1]);
  assert.deepEqual(next('plan-review', 1, 'VERDICT: CHANGES_REQUESTED'), ['plan', 2]);
  assert.deepEqual(next('test', 1, 'TEST: READY'), ['code', 1]);
  assert.deepEqual(next('code', 2, 'CODE: DONE'), ['code-review', 2]);
  assert.deepEqual(next('code-review', 2, 'VERDICT: CHANGES_REQUESTED'), ['code', 3]);
  assert.deepEqual(next('code-review', 1, 'VERDICT: TESTS_REQUESTED'), ['test', 2]);
});

test('reruns the same gate when the automatic checks fail', () => {
  for (const gate of ['plan', 'test', 'code']) assert.deepEqual(next(gate, 1, 'CHECK: FAILED'), [gate, 2]);
  assert.equal(next('code', 3, 'CHECK: FAILED'), null);
});

test('stops and hands over to the PM when a person has to decide', () => {
  assert.equal(next('plan', 1, 'PLAN: NEEDS_INPUT'), null);
  assert.equal(next('plan-review', 1, 'VERDICT: APPROVED'), null);
  assert.equal(next('test', 1, 'TEST: BLOCKED'), null);
  assert.equal(next('code', 1, 'CODE: BLOCKED'), null);
  assert.equal(next('code-review', 1, 'VERDICT: APPROVED'), null);
  assert.equal(next('code-review', 1, 'VERDICT: BLOCKED'), null);
  assert.equal(next('plan-review', 3, 'VERDICT: CHANGES_REQUESTED'), null);
  assert.equal(next('code', 1, 'run failed (exit 1)'), null);
  assert.equal(next('code', 1, 'PLAN: READY'), null);
  assert.equal(next('code', 1, 'CHECK: OUT_OF_SCOPE'), null);
});

test('accepts a verdict only on the last line', () => {
  assert.equal(verdictOf('Issue one\r\n\r\nVERDICT: APPROVED\r\n'), 'VERDICT: APPROVED');
  assert.equal(verdictOf('**PLAN: READY**'), 'PLAN: READY');
  assert.equal(verdictOf('TEST: READY'), 'TEST: READY');
  assert.equal(verdictOf('VERDICT: APPROVED\nOne more thing'), undefined);
  assert.equal(verdictOf('VERDICT: APPROVED or VERDICT: CHANGES_REQUESTED'), undefined);
  assert.equal(verdictOf('CHECK: FAILED'), undefined);
  assert.equal(verdictOf(''), undefined);
});

test('every gate has its own prompt with the slug filled in', () => {
  for (const gate of ['plan', 'plan-review', 'test', 'code', 'code-review']) {
    const prompt = command(gate, 'demo').args.at(-1);
    assert.match(prompt, /openspec\/changes\/demo\//, gate);
    assert.doesNotMatch(prompt, /\{\{/, gate);
  }
  assert.throws(() => command('nope', 'demo'), /No such gate/);
});

test('every gate can change only the files it is responsible for', () => {
  const allowed = {
    plan: ['openspec/changes/demo/design.md', 'openspec/changes/demo/specs/todo/spec.md'],
    'plan-review': [],
    test: ['test/app.test.js'],
    code: ['src/app.js', 'package.json', 'package-lock.json', '.gitignore', 'README.md'],
    'code-review': [],
  };
  const files = [...Object.values(allowed).flat(), 'openspec/changes/demo/proposal.md', 'openspec/changes/other/design.md',
    'openspec/specs/todo/spec.md', 'AGENTS.md', 'CLAUDE.md', '.mcp.json', '.claude/settings.json', '.codex/config.toml', '.agents/mcp_config.json'];
  for (const [gate, own] of Object.entries(allowed)) {
    assert.deepEqual(files.filter((f) => inScope(gate, 'demo', f)), own, gate);
  }
});

test('lists the Scenarios to test automatically and skips [UI]', () => {
  assert.deepEqual(
    scenariosIn('#### Scenario: Blank title is rejected\r\n- **WHEN** x\r\n#### Scenario: [UI] Drag a card\r\n#### Scenario:  Rename \n'),
    ['Blank title is rejected', 'Rename'],
  );
});

const tap = ({ tests = 2, fail = 0, skipped = 0, todo = 0 }) =>
  `# tests ${tests}\n# suites 0\n# pass ${tests - fail}\n# fail ${fail}\n# cancelled 0\n# skipped ${skipped}\n# todo ${todo}\n`;

test('red: counts only when the tests really ran and failed', () => {
  assert.equal(redProblem(tap({ fail: 1 })), undefined);
  assert.match(redProblem(tap({ fail: 0 })), /passed before/);
  assert.match(redProblem('spawn codex ENOENT'), /did not run/);
});

test('green: every test passed and none were skipped', () => {
  assert.equal(greenProblem(tap({})), undefined);
  assert.match(greenProblem(tap({ fail: 1 })), /fail 1/);
  assert.match(greenProblem(tap({ skipped: 1 })), /skipped 1/);
  assert.match(greenProblem(tap({ todo: 1 })), /todo 1/);
  assert.match(greenProblem(tap({ tests: 0 })), /did not run/);
  assert.match(greenProblem('spawn codex ENOENT'), /did not run/);
});

test('a snapshot finds added, changed and deleted files without touching the git index', (t) => {
  const cwd = mkdtempSync(join(tmpdir(), 'relay-'));
  t.after(() => rmSync(cwd, { recursive: true, force: true }));
  const git = (...args) => execFileSync('git', args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] });
  const write = (file, text) => {
    mkdirSync(dirname(join(cwd, file)), { recursive: true });
    writeFileSync(join(cwd, file), text);
  };
  git('init');
  write('.gitignore', '*.log.md\n');
  write('src/a.js', '1');
  write('src/b.js', '1');
  const before = snapshot(cwd);
  write('src/a.js', '2');
  rmSync(join(cwd, 'src/b.js'));
  write('test/中文.test.js', '1');
  write('relay.log.md', '1');
  assert.deepEqual(changed(cwd, before, snapshot(cwd)), ['src/a.js', 'src/b.js', 'test/中文.test.js']);
  assert.equal(git('ls-files'), '');
});
