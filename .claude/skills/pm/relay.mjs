// Runs one gate, checks its output and opens the next gate's tab. Mails the PM to wake it when it has to act.
// Started by the PM: node .claude/skills/pm/relay.mjs <plan|test|code> <slug> [round]
// Inside a tab the script calls itself, with the PM's terminal handle as an extra last argument.
import { execFile, execFileSync, spawn } from 'node:child_process';
import { appendFileSync, existsSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';

const MAX_ROUNDS = 3;
const REMIND_MINUTES = 30;
const CHECK_MINUTES = 10;
const SKILL = fileURLToPath(new URL('.', import.meta.url));
const ROOT = resolve(SKILL, '../../..');
const OPENSPEC = 'node_modules/@fission-ai/openspec/bin/openspec.js';

// Sessions are not kept (codex uses --ephemeral, agy has no such flag), or Orca might reopen them with permissions bypassed
// The shell tool is called Bash on macOS and PowerShell on Windows, so tools lists both
const claudeArgs = (tools, allowed, model, prompt) => [
  '-p', '--no-session-persistence', '--disable-slash-commands', '--strict-mcp-config', '--mcp-config', join(SKILL, 'mcp.json'),
  '--tools', tools, '--allowedTools', allowed, '--permission-mode', 'dontAsk', ...model, prompt,
];

const codexArgs = (model, prompt) => [
  'exec', '--ephemeral', '--disable', 'plugins', '--disable', 'apps',
  '-c', 'mcp_servers.node_repl.enabled=false', '-c', 'mcp_servers.playwright.enabled=false',
  '-c', 'approval_policy="never"', '-m', model, '-s', 'workspace-write', prompt,
];

export function command(gate, slug) {
  const file = join(SKILL, 'gates', `${gate}.md`);
  if (!existsSync(file)) throw new Error(`No such gate: ${gate}`);
  const prompt = readFileSync(file, 'utf8').replaceAll('{{slug}}', slug);
  const cwd = join(ROOT, '.worktrees', slug);
  return {
    plan: { cmd: 'claude', cwd, args: claudeArgs(
      'Read,Grep,Glob,Bash,PowerShell,Edit,Write,WebSearch,WebFetch',
      `Edit(openspec/changes/${slug}/**),Bash(npm run spec:check),PowerShell(npm run spec:check),WebSearch,WebFetch,mcp__context7__*`,
      ['--model', 'claude-opus-5-6', '--effort', 'high'], prompt) },
    // agy asks for trust per folder, so start it from the repo root
    'plan-review': { cmd: 'agy', cwd: ROOT, args: [
      '--mode', 'plan', '--settings', join(SKILL, 'agy-plan-review.json'), '--model', 'gemini-4-carbon-high', '-p', prompt] },
    test: { cmd: 'codex', cwd, args: codexArgs('gpt-6.2-sol', prompt) },
    code: { cmd: 'codex', cwd, args: codexArgs('gpt-6.3-astra', prompt) },
    'code-review': { cmd: 'claude', cwd, args: claudeArgs(
      'Read,Grep,Glob,Bash,PowerShell', 'mcp__context7__*', ['--model', 'sonnet'], prompt) },
  }[gate];
}

export const verdictOf = (reply) =>
  reply.trim().split('\n').at(-1).match(/^\W*((?:PLAN|TEST|CODE|VERDICT): [A-Z_]+)\W*$/)?.[1];

// Returns [next gate, round]; null means stop and hand over to the PM
export function next(gate, round, verdict) {
  const to = {
    'plan PLAN: READY': ['plan-review', round],
    'plan-review VERDICT: CHANGES_REQUESTED': ['plan', round + 1],
    'test TEST: READY': ['code', round],
    'code CODE: DONE': ['code-review', round],
    'code-review VERDICT: CHANGES_REQUESTED': ['code', round + 1],
    'code-review VERDICT: TESTS_REQUESTED': ['test', round + 1],
    'plan CHECK: FAILED': ['plan', round + 1],
    'test CHECK: FAILED': ['test', round + 1],
    'code CHECK: FAILED': ['code', round + 1],
  }[`${gate} ${verdict}`];
  return to && to[1] <= MAX_ROUNDS ? to : null;
}

export function inScope(gate, slug, file) {
  const change = `openspec/changes/${slug}/`;
  if (gate === 'plan') return file.startsWith(change) && file !== `${change}proposal.md`;
  if (gate === 'test') return file.startsWith('test/');
  // code cannot change tests, specs or the settings that constrain the agent itself
  if (gate === 'code') return !/^((test|openspec|\.claude|\.codex|\.agents)\/|(AGENTS\.md|CLAUDE\.md|\.mcp\.json)$)/.test(file);
  return false;
}

const git = (cwd, args, env) => execFileSync('git', args, { cwd, env: { ...process.env, ...env }, encoding: 'utf8', stdio: 'pipe' });

// Saves the current files (untracked included) as a git tree through a temporary index; comparing two trees shows what changed
export function snapshot(cwd) {
  const GIT_INDEX_FILE = join(tmpdir(), `relay-${process.pid}.index`);
  try {
    git(cwd, ['add', '-A'], { GIT_INDEX_FILE });
    return git(cwd, ['write-tree'], { GIT_INDEX_FILE }).trim();
  } finally {
    rmSync(GIT_INDEX_FILE, { force: true });
  }
}

export const changed = (cwd, from, to) =>
  git(cwd, ['diff', '--name-only', '--no-renames', '-z', from, to]).split('\0').filter(Boolean);

export const scenariosIn = (spec) =>
  [...spec.matchAll(/^#### Scenario:[ \t]*(.+?)\s*$/gm)].map((m) => m[1]).filter((name) => !name.startsWith('[UI]'));

// Text printed by the tests also starts with "# ", so take the last match, which is the summary
const count = (tap, name) => Number([...tap.matchAll(new RegExp(`^# ${name} (\\d+)`, 'gm'))].at(-1)?.[1] ?? 0);

export function redProblem(tap) {
  if (!count(tap, 'tests')) return 'the tests did not run';
  return count(tap, 'fail') ? undefined : 'passed before the implementation, so no new behavior is tested';
}

export function greenProblem(tap) {
  if (!count(tap, 'tests')) return 'the tests did not run';
  const bad = ['fail', 'cancelled', 'skipped', 'todo'].filter((n) => count(tap, n)).map((n) => `${n} ${count(tap, n)}`);
  return bad.length ? `not all tests passed: ${bad.join(', ')}` : undefined;
}

const attempt = (cmd, args, cwd) =>
  promisify(execFile)(cmd, args, { cwd, maxBuffer: 2 ** 26, timeout: CHECK_MINUTES * 60_000 }).then(
    ({ stdout, stderr }) => ({ ok: true, output: stdout + stderr }),
    (e) => ({ ok: false, output: `${e.stdout ?? ''}${e.stderr ?? ''}` || e.message }),
  );

// The tests were written by an agent and not reviewed yet, so run them inside the Codex sandbox
const runTests = (cwd, files) =>
  attempt('codex', ['sandbox', '-P', ':workspace', '--', 'node', '--test', '--test-reporter=tap', files], cwd);

const filesIn = (dir, suffix) =>
  existsSync(dir) ? readdirSync(dir, { recursive: true }).filter((f) => f.endsWith(suffix)).map((f) => join(dir, f)) : [];

const quote = (output) => `\`\`\`text\n${output.trim().split('\n').slice(-80).join('\n')}\n\`\`\``;

const READY = { plan: 'PLAN: READY', test: 'TEST: READY', code: 'CODE: DONE' };

export async function check(gate, slug, cwd) {
  if (gate === 'plan') {
    const { ok, output } = await attempt(process.execPath, [OPENSPEC, 'validate', '--all', '--strict', '--no-interactive'], cwd);
    return { ok, report: quote(output) };
  }
  if (gate === 'code') {
    const { ok, output } = await runTests(cwd, 'test/**/*.test.js');
    const problem = greenProblem(output) ?? (ok ? undefined : 'the test run exited with a non-zero code');
    return { ok: !problem, report: `${problem ?? 'green: all tests passed'}\n\n${quote(output)}` };
  }

  const change = join(cwd, 'openspec', 'changes', slug);
  const names = filesIn(join(change, 'specs'), '.md').flatMap((f) => scenariosIn(readFileSync(f, 'utf8')));
  const source = filesIn(join(cwd, 'test'), '.test.js').map((f) => readFileSync(f, 'utf8')).join('\n');
  const problems = names.filter((name) => !source.includes(name)).map((name) => `no matching test: ${name}`);
  const files = changed(cwd, 'HEAD', snapshot(cwd)).filter((f) => /^test\/.*\.test\.js$/.test(f) && existsSync(join(cwd, f)));
  if (names.length && !files.length) problems.push('no tests were added or changed');

  // Once the code gate has run, added tests may pass right away, so only record the result
  const log = join(change, 'relay.log.md');
  const implemented = existsSync(log) && /^## code-r/m.test(readFileSync(log, 'utf8'));
  const results = [];
  for (const file of files) {
    const syntax = await attempt(process.execPath, ['--check', file], cwd);
    const { output } = syntax.ok ? await runTests(cwd, file) : syntax;
    const problem = syntax.ok ? redProblem(output) : 'syntax error';
    if (problem && !(implemented && syntax.ok)) problems.push(`${file}: ${problem}`);
    results.push(`${file}: ${problem ?? 'red, the tests fail'}\n\n${quote(output)}`);
  }
  return { ok: !problems.length, report: [...problems.map((p) => `- ${p}`), ...results].join('\n\n') };
}

const orca = (...args) => JSON.parse(execFileSync('orca', [...args, '--json'], { encoding: 'utf8' })).result;

const open = (gate, slug, round, pm) =>
  orca('terminal', 'create', '--worktree', 'active', '--title', `${gate}-r${round}`,
    '--command', `node .claude/skills/pm/relay.mjs ${gate} ${slug} ${round} ${pm}`).terminal.handle;

// Any mail wakes the PM, so send one only when it is the PM's turn; routine handovers are only written to the log
const mail = (pm, subject, body) =>
  orca('orchestration', 'send', '--to', pm, '--type', 'handoff', '--subject', subject, '--body', body);

function run({ cmd, args, cwd }) {
  return new Promise((done) => {
    let reply = '';
    // shortcut: finds only native executables; a CLI installed by npm as .cmd on Windows needs its full path here
    const child = spawn(cmd, args, { cwd, stdio: ['ignore', 'pipe', 'inherit'] });
    child.stdout.setEncoding('utf8').on('data', (s) => { reply += s; process.stdout.write(s); });
    child.on('error', (e) => done({ reply: String(e), code: 1 }));
    child.on('close', (code) => done({ reply, code }));
  });
}

async function relay(gate, slug, round, pm) {
  const name = `${gate}-r${round}`;
  const cwd = join(ROOT, '.worktrees', slug);
  const log = join('.worktrees', slug, 'openspec', 'changes', slug, 'relay.log.md');
  process.on('SIGINT', () => {}); // Ctrl+C interrupts only the agent; this process still has to notify the PM
  setTimeout(() => mail(pm, `${slug} ${name}: running for ${REMIND_MINUTES} minutes`, 'Not finished yet. Please check the tab.'),
    REMIND_MINUTES * 60_000).unref();

  console.log(`[relay] ${slug} ${name} started`);
  const before = snapshot(cwd);
  const { reply, code } = await run(command(gate, slug));
  let verdict = code === 0 ? verdictOf(reply) ?? 'no verdict' : `run failed (exit ${code})`;
  let report = '';
  const stray = changed(cwd, before, snapshot(cwd)).filter((f) => !inScope(gate, slug, f));
  if (stray.length) {
    verdict = 'CHECK: OUT_OF_SCOPE';
    report = `Changed files that do not belong to this gate: ${stray.join(', ')}. Their previous contents are in git tree ${before}.`;
  } else if (verdict === READY[gate]) {
    console.log('\n[relay] automatic checks');
    const result = await check(gate, slug, cwd);
    report = result.report;
    if (!result.ok) verdict = 'CHECK: FAILED';
  }
  appendFileSync(join(ROOT, log), `## ${name}: ${verdict}\n\nTab: ${process.env.ORCA_TERMINAL_HANDLE}\n\n${reply.trim()}\n\n${report && `### Automatic checks\n\n${report}\n\n`}`);

  let to = next(gate, round, verdict);
  try {
    if (to) open(to[0], slug, to[1], pm);
  } catch (e) {
    to = null;
    verdict += `, but the next gate could not be opened: ${e.message}`;
  }
  if (!to) mail(pm, `${slug} ${name}: ${verdict}`, `It is the PM's turn. The full reply is in ${log}`);
  console.log(`\n[relay] ${verdict} → ${to ? `${to[0]}-r${to[1]}` : 'PM'}`);
  // The reply is in the log, so close the tab; without a verdict, keep the screen so the PM can find the cause
  if (code === 0 && verdictOf(reply)) orca('terminal', 'close', '--terminal', process.env.ORCA_TERMINAL_HANDLE, '--tab');
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const [gate, slug, round = '1', pm] = process.argv.slice(2);
  // The slug ends up in a terminal command, so accept only safe characters
  if (!/^[a-z0-9-]+$/.test(slug ?? '') || !/^[1-9]\d*$/.test(round)) throw new Error('Usage: relay.mjs <gate> <slug> [round]');
  command(gate, slug); // fails here if the gate name is mistyped
  for (const [file, todo] of [[`openspec/changes/${slug}/proposal.md`, 'write the requirements first'], [OPENSPEC, 'run npm ci in the worktree first']]) {
    if (!existsSync(join(ROOT, '.worktrees', slug, file))) throw new Error(`Missing .worktrees/${slug}/${file}: ${todo}`);
  }
  process.env.OPENSPEC_TELEMETRY = '0';
  if (pm) {
    await relay(gate, slug, Number(round), pm).catch((e) => {
      mail(pm, `${slug} ${gate}-r${round}: relay error`, e.message);
      throw e;
    });
  } else if (process.env.ORCA_TERMINAL_HANDLE) {
    console.log(open(gate, slug, round, process.env.ORCA_TERMINAL_HANDLE));
  } else {
    throw new Error('Run this from an Orca tab');
  }
}
