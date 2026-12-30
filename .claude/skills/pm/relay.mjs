// 跑一關、讀結論、開下一關的分頁，需要 PM 處理時寄信叫醒它。
// PM 派工：node .claude/skills/pm/relay.mjs <plan|code> <slug> [輪次]
// 分頁內由腳本自己呼叫，最後多帶一個 PM 的 terminal handle。
import { execFileSync, spawn } from 'node:child_process';
import { appendFileSync, existsSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const MAX_ROUNDS = 3;
const REMIND_MINUTES = 30;
const SKILL = fileURLToPath(new URL('.', import.meta.url));
const ROOT = resolve(SKILL, '../../..');

// 對話不留存（codex 用 --ephemeral，agy 沒有這種參數），否則 Orca 可能用略過權限的方式把它重新打開
// 指令工具在 macOS 叫 Bash、在 Windows 叫 PowerShell，所以 tools 兩個都列
const claudeArgs = (tools, allowed, model, prompt) => [
  '-p', '--no-session-persistence', '--disable-slash-commands', '--strict-mcp-config', '--mcp-config', join(SKILL, 'mcp.json'),
  '--tools', tools, '--allowedTools', allowed, '--permission-mode', 'dontAsk', ...model, prompt,
];

export function command(gate, slug, prompt) {
  const worktree = join(ROOT, '.worktrees', slug);
  const plan = `docs/plans/${slug}.md`;
  const log = `docs/plans/${slug}.log.md`;
  const verdict = '最後一行只寫 VERDICT: APPROVED 或 VERDICT: CHANGES_REQUESTED';
  switch (gate) {
    case 'plan':
      return { cmd: 'claude', cwd: worktree, args: claudeArgs(
        'Read,Grep,Glob,Bash,PowerShell,Edit,Write,WebSearch,WebFetch',
        'Edit(docs/plans/**),WebSearch,WebFetch,mcp__context7__*',
        ['--model', 'claude-opus-5-6', '--effort', 'high'],
        prompt ?? `你是 plan-creator。讀 ${plan} 的「需求」與相關程式碼，在同一個檔案補上：目標、不做的事、做法、會改的檔案、新增的套件與要連線的網域、驗收條件（可執行的測試指令，Windows 與 macOS 都要能跑）、待確認。用到的套件與 API 先用 Context7 或官方文件查證版本與用法。若有 ${log}，讀最近一次的審查意見並逐項修正計畫，不同意的在回覆寫明理由。不要改「需求」與 ${log}，不要改其他檔案，不要實作，不要開子 agent。最後一行只寫 PLAN: READY 或 PLAN: NEEDS_INPUT`,
      ) };
    case 'plan-review':
      // agy 對每個資料夾分別詢問信任，所以從 repo 根目錄啟動
      return { cmd: 'agy', cwd: ROOT, args: [
        '--mode', 'plan', '--settings', join(SKILL, 'agy-plan-review.json'), '--model', 'gemini-4-carbon-high', '-p',
        prompt ?? `你是 plan-reviewer。工作資料夾是 .worktrees/${slug}。閱讀其中的 ${plan} 與相關程式碼，找出缺漏、錯誤假設、過度設計、無法驗證的驗收條件。套件與 API 的說法用網路搜尋對照官方文件。若有 ${log}，確認先前的意見已修正，或作者不同意的理由成立。只用讀檔與搜尋工具，只看與計畫有關的檔案，不要執行終端機指令，不要讀 .git。不要改檔、不要實作、不要開子 agent。直接在回覆中條列問題與理由，${verdict}`,
      ] };
    case 'code':
      return { cmd: 'codex', cwd: worktree, args: [
        'exec', '--ephemeral', '--disable', 'plugins', '--disable', 'apps',
        '-c', 'mcp_servers.node_repl.enabled=false', '-c', 'mcp_servers.playwright.enabled=false',
        '-c', 'approval_policy="never"', '-m', 'gpt-6.3-astra', '-s', 'workspace-write',
        prompt ?? `你是 coding。依 ${plan} 實作並執行其中的驗收指令。若 ${log} 有 code-review 或 PM 的意見，修正最近一次的項目，不同意的在回覆寫明理由。套件用法不確定時查 Context7。${process.platform === 'win32' ? 'npm、npx 一律用 npm.cmd、npx.cmd。' : ''}被沙箱擋下的動作不要繞過，直接回報。不要改 docs/plans、不要 commit、不要開子 agent。回報改了哪些檔案與測試的實際輸出，最後一行只寫 CODE: DONE 或 CODE: BLOCKED`,
      ] };
    case 'code-review':
      return { cmd: 'claude', cwd: worktree, args: claudeArgs(
        'Read,Grep,Glob,Bash,PowerShell', 'mcp__context7__*', ['--model', 'sonnet'],
        prompt ?? `你是 code-reviewer。變更還沒 commit：先執行 git status --short，再執行 git diff main，未追蹤的檔案用 Read 讀。只執行這類唯讀的 git 指令，而且一次一個，串接其他指令會整串被拒絕。對照 ${plan}，找出 bug、安全問題、遺漏的驗收條件與缺少的測試。若 ${log} 有先前的 code-review，確認意見已修正，或作者不同意的理由成立。只回報有把握的問題，附檔案與行號。不要改檔。${verdict}；看不到 diff 就不能通過，改寫 VERDICT: BLOCKED`,
      ) };
  }
  throw new Error(`沒有這一關：${gate}`);
}

export const verdictOf = (reply) =>
  reply.trim().split('\n').at(-1).match(/^\W*((?:PLAN|CODE|VERDICT): [A-Z_]+)\W*$/)?.[1];

// 回傳 [下一關, 輪次]；null 代表停下來交給 PM
export function next(gate, round, verdict) {
  const to = {
    'plan PLAN: READY': ['plan-review', round],
    'plan-review VERDICT: CHANGES_REQUESTED': ['plan', round + 1],
    'code CODE: DONE': ['code-review', round],
    'code-review VERDICT: CHANGES_REQUESTED': ['code', round + 1],
  }[`${gate} ${verdict}`];
  return to && to[1] <= MAX_ROUNDS ? to : null;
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
  const log = join('.worktrees', slug, 'docs', 'plans', `${slug}.log.md`);
  process.on('SIGINT', () => {}); // 按 Ctrl+C 只中斷 agent，這裡還要通知 PM
  setTimeout(() => mail(pm, `${slug} ${name}: 已跑 ${REMIND_MINUTES} 分鐘`, '還沒結束，請看一下分頁。'),
    REMIND_MINUTES * 60_000).unref();

  console.log(`[relay] ${slug} ${name} 開始`);
  const { reply, code } = await run(command(gate, slug));
  let verdict = code === 0 ? verdictOf(reply) ?? '沒有結論' : `執行失敗 (exit ${code})`;
  appendFileSync(join(ROOT, log), `## ${name}：${verdict}\n\n分頁：${process.env.ORCA_TERMINAL_HANDLE}\n\n${reply.trim()}\n\n`);

  let to = next(gate, round, verdict);
  try {
    if (to) open(to[0], slug, to[1], pm);
  } catch (e) {
    to = null;
    verdict += `，但開不了下一關：${e.message}`;
  }
  if (!to) mail(pm, `${slug} ${name}: ${verdict}`, `輪到 PM 處理，完整回覆在 ${log}`);
  console.log(`\n[relay] ${verdict} → ${to ? `${to[0]}-r${to[1]}` : 'PM'}`);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const [gate, slug, round = '1', pm] = process.argv.slice(2);
  // slug 會進到終端機指令，只收安全字元
  if (!/^[a-z0-9-]+$/.test(slug ?? '') || !/^[1-9]\d*$/.test(round)) throw new Error('用法：relay.mjs <關卡> <slug> [輪次]');
  command(gate, slug); // 關卡名稱打錯時在這裡就報錯
  if (!existsSync(join(ROOT, '.worktrees', slug))) throw new Error(`沒有 .worktrees/${slug}`);
  if (pm) await relay(gate, slug, Number(round), pm);
  else if (process.env.ORCA_TERMINAL_HANDLE) console.log(open(gate, slug, round, process.env.ORCA_TERMINAL_HANDLE));
  else throw new Error('請從 Orca 的分頁執行');
}
