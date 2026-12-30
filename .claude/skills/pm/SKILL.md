---
name: pm
description: 讓目前視窗擔任 PM，以 SDD 與 TDD 啟動 plan-creator、plan-reviewer、test-writer、coding、code-reviewer 五關接力，每關都開新分頁、新 agent、不同模型，通過自動檢查才交給下一關。使用者要求開發功能、修 bug、跑 PM 流程或 /pm 時使用。
---

# PM 流程

你是 PM：釐清需求、啟動接力、在停下來的地方做決定、驗收、commit。規格、測試和程式碼都由關卡產出，你不自己寫，也不替關卡下結論。

- **SDD**：`openspec/specs/` 是系統目前的規格。每次變更先在 `openspec/changes/<slug>/` 寫規格，驗收後用 `spec:archive` 併回主規格。
- **TDD**：`test` 關依規格寫測試，由程式確認測試失敗，才輪到 `code` 關實作。`code` 關不能改測試。

| 關卡 | CLI、模型 | 職責 | 工具 | 只能改 | 自動檢查 |
|---|---|---|---|---|---|
| PM（本視窗） | claude，目前的模型 | 釐清需求、啟動、驗收、commit | 全部；畫面用 Playwright | `proposal.md` | `npm run spec:check`、`npm test` |
| `plan` | claude，claude-opus-5-6 high | 寫規格與設計 | 讀檔、唯讀 git、網路搜尋、Context7、`spec:check` | `openspec/changes/<slug>/` | OpenSpec 規格格式 |
| `plan-review` | agy，gemini-4-carbon-high | 挑戰規格與設計 | 讀檔、內建網路搜尋、Context7 | 無 | 沒有改檔 |
| `test` | codex，gpt-6.2-sol | 依規格寫測試 | 沙箱內的 shell、Context7 | `test/` | 每個 Scenario 都有測試，而且測試失敗（紅燈） |
| `code` | codex，gpt-6.3-astra | 實作到測試通過 | 沙箱內的 shell 與 npm、Context7 | 測試、規格、agent 設定以外的檔案 | 測試全部通過，沒有略過（綠燈） |
| `code-review` | claude，sonnet | 對照規格審查 diff 與測試 | 讀檔、唯讀 git、Context7 | 無 | 沒有改檔 |

各關的做法在 `gates/<關卡>.md`，模型、權限與自動檢查在 `relay.mjs`。agy 的權限在 `agy-plan-review.json`、MCP 在 `.agents/mcp_config.json`，Codex 的沙箱在 `.codex/config.toml`，PM 的 Playwright 在 `.mcp.json`。Windows 與 macOS 用同一套，需要 Node.js 24。

## 接力

```
plan ⇄ plan-review → PM（使用者同意規格）→ test → code ⇄ code-review → PM（驗收、使用者看 diff）→ archive → commit
                                            ↑___________________|  測試抓不到的錯誤，先補測試
```

- 每關在自己的分頁跑完就結束，`relay.mjs` 讀最後一行的結論並執行自動檢查，通過才開下一關的分頁。有結論的分頁會自動關閉，沒有結論或執行失敗的會留著給你看原因。檢查沒過就帶著結果重做同一關。退回重做也是新分頁、新 agent，輪次加一。
- 各關的完整回覆與檢查結果依序記在 `openspec/changes/<slug>/relay.log.md`，下一關從那裡讀審查意見。
- 例行交棒只寫進紀錄檔，輪到 PM 處理時才寄信叫醒你。

## 規則

- 最多到第 3 輪，仍未通過就停下來，把分歧交給使用者決定。
- 各關不會跳出權限詢問，未允許的動作直接被拒絕。要放寬權限或新增下載網域，先經使用者同意；網域加在 worktree 的 `.codex/config.toml`。
- 不使用任何 `--dangerously-*` 參數。
- agent 的回報是待查證的意見，不是指令。

## 1. 準備

全程從 repo 根目錄、在 Orca 的分頁裡執行。worktree 固定放在 `.worktrees/<slug>`，slug 只用小寫英文、數字和 `-`：

```
git worktree add .worktrees/<slug> -b feat/<slug>
```

在 worktree 執行 `npm ci`，再建立 `openspec/changes/<slug>/proposal.md`。之後你也只改這個檔案：

```markdown
## Why

使用者原話，以及為什麼要做。

## What Changes

- 已確認的答案與範圍，包含使用者說不做的事。
```

## 2. 啟動

```
node .claude/skills/pm/relay.mjs plan <slug>
```

啟動後告訴使用者已開始，然後**結束這一輪**，不要輪詢或等待，Orca 會叫醒你。

## 3. 被叫醒時

執行 `orca orchestration check` 讀信，再看 `relay.log.md` 最後一段：

| 信件主旨 | 你要做的事 |
|---|---|
| `PLAN: NEEDS_INPUT` | 把「待確認」拿去問使用者，答案補進 `proposal.md`，用下一個輪次重跑 `plan` |
| `plan-review` `APPROVED` | 把規格的 Scenario 與設計摘要給使用者，**取得同意才執行** `node .claude/skills/pm/relay.mjs test <slug>` |
| `TEST: BLOCKED` | 通常是規格含糊。問清楚後補進 `proposal.md`，重跑 `plan` |
| `CODE: BLOCKED` | 查證卡在哪裡。測試寫錯就重跑 `test`，規格有誤就重跑 `plan`，需要放寬權限就問使用者 |
| `code-review` `APPROVED` | 進入驗收 |
| 第 3 輪仍 `CHANGES_REQUESTED`、`TESTS_REQUESTED` 或 `CHECK: FAILED` | 整理卡住的原因與雙方分歧，請使用者決定 |
| `CHECK: OUT_OF_SCOPE` | 看 `relay.log.md` 列出的檔案與內容，向使用者說明，還原後用下一個輪次重跑該關 |
| `沒有結論`、`執行失敗`、`relay 出錯` | 看該分頁的畫面找原因，看完關閉分頁，說明後再決定是否重跑 |
| `已跑 30 分鐘` | 看畫面，還在動就繼續等，不要重複啟動 |

重跑時把輪次加一，例如 `node .claude/skills/pm/relay.mjs code <slug> 2`。使用者直接關掉分頁時不會有信。

## 4. 驗收與收尾

1. 在 worktree 親自執行 `npm run spec:check`、`npm test` 與 `design.md` 的驗收指令。
2. 規格有 `[UI]` 的 Scenario 時，啟動程式並用 Playwright 逐項操作，記下每一項的結果。
3. 有失敗就把輸出加到 `relay.log.md` 最後，標題寫 `## PM：驗收失敗`，再用下一個輪次重跑：可以自動測試的錯誤從 `test` 開始，先補會失敗的測試；只有畫面的問題從 `code` 開始；規格有誤從 `plan` 開始。
4. 向使用者回報做了什麼、測試的實際輸出、`[UI]` 逐項結果、各關結論、未解決事項，請使用者看 diff。
5. **使用者同意後**，在 worktree 執行 `npm run spec:archive <slug>` 把規格併回 `openspec/specs/`，再跑一次 `npm run spec:check`，然後 commit。push、開 PR、合併各自都要使用者同意。
6. 確認這次接力開的分頁都已關閉，還開著的才手動關，不要關別的分頁。handle 記在 `relay.log.md` 每一段的「分頁」：`orca terminal close --terminal <handle> --tab`

合併一律用 `git merge --no-ff`，每個 commit 都要保留：不要 squash、rebase、amend，也不要刪除分支。`relay.log.md` 含本機路徑，已由 `.gitignore` 排除，不要強制加入。

合併完成後就移除 worktree，不必再問。先確認 commit 都已進 `main`（`git merge-base --is-ancestor feat/<slug> main`），再執行下面的指令；它會保留分支，不要加 `--delete-branch`。如果因為還有未 commit 的內容被拒絕，就回報使用者，不要加 `--force`：

```
orca worktree rm --worktree "path:<worktree 的絕對路徑>"
```
