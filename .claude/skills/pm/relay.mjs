// 跑一關、檢查產出、開下一關的分頁，需要 PM 處理時寄信叫醒它。
// PM 派工：node .claude/skills/pm/relay.mjs <plan|test|code> <slug> [輪次]
// 分頁內由腳本自己呼叫，最後多帶一個 PM 的 terminal handle。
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

// 對話不留存（codex 用 --ephemeral，agy 沒有這種參數），否則 Orca 可能用略過權限的方式把它重新打開
// 指令工具在 macOS 叫 Bash、在 Windows 叫 PowerShell，所以 tools 兩個都列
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
  if (!existsSync(file)) throw new Error(`沒有這一關：${gate}`);
  const prompt = readFileSync(file, 'utf8').replaceAll('{{slug}}', slug);
  const cwd = join(ROOT, '.worktrees', slug);
  return {
    plan: { cmd: 'claude', cwd, args: claudeArgs(
      'Read,Grep,Glob,Bash,PowerShell,Edit,Write,WebSearch,WebFetch',
      `Edit(openspec/changes/${slug}/**),Bash(npm run spec:check),PowerShell(npm run spec:check),WebSearch,WebFetch,mcp__context7__*`,
      ['--model', 'claude-opus-5-6', '--effort', 'high'], prompt) },
    // agy 對每個資料夾分別詢問信任，所以從 repo 根目錄啟動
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

// 回傳 [下一關, 輪次]；null 代表停下來交給 PM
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
  // code 不能改測試、規格，以及約束 agent 自己的設定
  if (gate === 'code') return !/^((test|openspec|\.claude|\.codex|\.agents)\/|(AGENTS\.md|CLAUDE\.md|\.mcp\.json)$)/.test(file);
  return false;
}

const git = (cwd, args, env) => execFileSync('git', args, { cwd, env: { ...process.env, ...env }, encoding: 'utf8', stdio: 'pipe' });

// 用暫時的 index 把目前的檔案（含未追蹤）存成 git tree，比對前後兩個 tree 就知道改了什麼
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

// 測試自己印的字也會變成「# 」開頭，所以取最後一個，那才是總結
const count = (tap, name) => Number([...tap.matchAll(new RegExp(`^# ${name} (\\d+)`, 'gm'))].at(-1)?.[1] ?? 0);

export function redProblem(tap) {
  if (!count(tap, 'tests')) return '測試沒有跑起來';
  return count(tap, 'fail') ? undefined : '還沒實作就通過，沒有測到新行為';
}

export function greenProblem(tap) {
  if (!count(tap, 'tests')) return '測試沒有跑起來';
  const bad = ['fail', 'cancelled', 'skipped', 'todo'].filter((n) => count(tap, n)).map((n) => `${n} ${count(tap, n)}`);
  return bad.length ? `測試沒有全部通過：${bad.join('、')}` : undefined;
}

const attempt = (cmd, args, cwd) =>
  promisify(execFile)(cmd, args, { cwd, maxBuffer: 2 ** 26, timeout: CHECK_MINUTES * 60_000 }).then(
    ({ stdout, stderr }) => ({ ok: true, output: stdout + stderr }),
    (e) => ({ ok: false, output: `${e.stdout ?? ''}${e.stderr ?? ''}` || e.message }),
  );

// 測試是 agent 寫的，還沒經過審查，所以放在 Codex 沙箱內執行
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
    const problem = greenProblem(output) ?? (ok ? undefined : '測試的結束代碼不是 0');
    return { ok: !problem, report: `${problem ?? '綠燈：測試全部通過'}\n\n${quote(output)}` };
  }

  const change = join(cwd, 'openspec', 'changes', slug);
  const names = filesIn(join(change, 'specs'), '.md').flatMap((f) => scenariosIn(readFileSync(f, 'utf8')));
  const source = filesIn(join(cwd, 'test'), '.test.js').map((f) => readFileSync(f, 'utf8')).join('\n');
  const problems = names.filter((name) => !source.includes(name)).map((name) => `沒有對應的測試：${name}`);
  const files = changed(cwd, 'HEAD', snapshot(cwd)).filter((f) => /^test\/.*\.test\.js$/.test(f) && existsSync(join(cwd, f)));
  if (names.length && !files.length) problems.push('沒有新增或修改測試');

  // code 關跑過之後，補的測試可能一寫就通過，只記錄結果
  const log = join(change, 'relay.log.md');
  const implemented = existsSync(log) && /^## code-r/m.test(readFileSync(log, 'utf8'));
  const results = [];
  for (const file of files) {
    const syntax = await attempt(process.execPath, ['--check', file], cwd);
    const { output } = syntax.ok ? await runTests(cwd, file) : syntax;
    const problem = syntax.ok ? redProblem(output) : '語法錯誤';
    if (problem && !(implemented && syntax.ok)) problems.push(`${file}：${problem}`);
    results.push(`${file}：${problem ?? '紅燈，測試失敗'}\n\n${quote(output)}`);
  }
  return { ok: !problems.length, report: [...problems.map((p) => `- ${p}`), ...results].join('\n\n') };
}

const orca = (...args) => JSON.parse(execFileSync('orca', [...args, '--json'], { encoding: 'utf8' })).result;

const open = (gate, slug, round, pm) =>
  orca('terminal', 'create', '--worktree', 'active', '--title', `${gate}-r${round}`,
    '--command', `node .claude/skills/pm/relay.mjs ${gate} ${slug} ${round} ${pm}`).terminal.handle;

// 任何信都會叫醒 PM，所以只在輪到 PM 時寄；例行交棒只寫進 log
const mail = (pm, subject, body) =>
  orca('orchestration', 'send', '--to', pm, '--type', 'handoff', '--subject', subject, '--body', body);

function run({ cmd, args, cwd }) {
  return new Promise((done) => {
    let reply = '';
    // shortcut: 只找得到原生執行檔，Windows 上用 npm 裝的 .cmd 版 CLI 要改成完整路徑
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
  process.on('SIGINT', () => {}); // 按 Ctrl+C 只中斷 agent，這裡還要通知 PM
  setTimeout(() => mail(pm, `${slug} ${name}: 已跑 ${REMIND_MINUTES} 分鐘`, '還沒結束，請看一下分頁。'),
    REMIND_MINUTES * 60_000).unref();

  console.log(`[relay] ${slug} ${name} 開始`);
  const before = snapshot(cwd);
  const { reply, code } = await run(command(gate, slug));
  let verdict = code === 0 ? verdictOf(reply) ?? '沒有結論' : `執行失敗 (exit ${code})`;
  let report = '';
  const stray = changed(cwd, before, snapshot(cwd)).filter((f) => !inScope(gate, slug, f));
  if (stray.length) {
    verdict = 'CHECK: OUT_OF_SCOPE';
    report = `改了不屬於這一關的檔案：${stray.join('、')}。改之前的內容在 git tree ${before}。`;
  } else if (verdict === READY[gate]) {
    console.log('\n[relay] 自動檢查');
    const result = await check(gate, slug, cwd);
    report = result.report;
    if (!result.ok) verdict = 'CHECK: FAILED';
  }
  appendFileSync(join(ROOT, log), `## ${name}：${verdict}\n\n分頁：${process.env.ORCA_TERMINAL_HANDLE}\n\n${reply.trim()}\n\n${report && `### 自動檢查\n\n${report}\n\n`}`);

  let to = next(gate, round, verdict);
  try {
    if (to) open(to[0], slug, to[1], pm);
  } catch (e) {
    to = null;
    verdict += `，但開不了下一關：${e.message}`;
  }
  if (!to) mail(pm, `${slug} ${name}: ${verdict}`, `輪到 PM 處理，完整回覆在 ${log}`);
  console.log(`\n[relay] ${verdict} → ${to ? `${to[0]}-r${to[1]}` : 'PM'}`);
  // 回覆已寫進 log，分頁用完就關；沒有結論時留著畫面給 PM 找原因
  if (code === 0 && verdictOf(reply)) orca('terminal', 'close', '--terminal', process.env.ORCA_TERMINAL_HANDLE, '--tab');
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const [gate, slug, round = '1', pm] = process.argv.slice(2);
  // slug 會進到終端機指令，只收安全字元
  if (!/^[a-z0-9-]+$/.test(slug ?? '') || !/^[1-9]\d*$/.test(round)) throw new Error('用法：relay.mjs <關卡> <slug> [輪次]');
  command(gate, slug); // 關卡名稱打錯時在這裡就報錯
  for (const [file, todo] of [[`openspec/changes/${slug}/proposal.md`, '先寫需求'], [OPENSPEC, '先在 worktree 執行 npm ci']]) {
    if (!existsSync(join(ROOT, '.worktrees', slug, file))) throw new Error(`沒有 .worktrees/${slug}/${file}，${todo}`);
  }
  process.env.OPENSPEC_TELEMETRY = '0';
  if (pm) {
    await relay(gate, slug, Number(round), pm).catch((e) => {
      mail(pm, `${slug} ${gate}-r${round}: relay 出錯`, e.message);
      throw e;
    });
  } else if (process.env.ORCA_TERMINAL_HANDLE) {
    console.log(open(gate, slug, round, process.env.ORCA_TERMINAL_HANDLE));
  } else {
    throw new Error('請從 Orca 的分頁執行');
  }
}
