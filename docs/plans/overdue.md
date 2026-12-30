# overdue

## 需求

使用者原話：做一個判斷待辦是否逾期的函式。

已確認的答案：

- Node.js 24、ESM、純 JavaScript，不需要 UI。
- `src/overdue.js` 匯出 `isOverdue(dueDate, now = new Date())`，`dueDate` 是 `YYYY-MM-DD` 字串，以使用者本地時區的日曆日比較：到期日當天不算逾期，隔天起才算。
- `dueDate` 無效時丟出 `RangeError`。
- 日期解析用 `date-fns`，測試用內建的 `node:test`，以 `npm test` 執行。

## 目標

提供 `isOverdue(dueDate, now)`：`now` 的本地日曆日晚於 `dueDate` 時回傳 `true`，否則回傳 `false`；`dueDate` 或 `now` 無效時丟出 `RangeError`。

## 不做的事

- 不做 UI、CLI、待辦資料結構或儲存。
- 不支援其他日期格式、含時間的到期日或指定時區的參數。
- 不加 TypeScript、lint、打包工具或 CI。

## 做法

1. 建立 `package.json`：`name` 為 `open-todo-list`、`private: true`、`type: "module"`，`scripts.test` 為 `node --test "test/*.test.js"`（JSON 內寫成 `\"`；不可改用單引號，Windows 的 npm 以 `cmd.exe` 執行 script，不會移除單引號）。指定 glob 是因為預設規則 `**/*.test.js` 的範圍是整個資料夾，從主 repo 根目錄執行時可能掃到 `.worktrees/` 內的測試。
2. 在 `.gitignore` 加上 `node_modules/` 與 `.npm-cache/`。
3. 執行 `npm install date-fns@4.4.0 --cache .npm-cache`，產生相依設定與 `package-lock.json`。Windows 的 Codex 沙箱要把 `npm` 換成 `npm.cmd`。
4. 實作 `src/overdue.js`：

   ```js
   import { format, isValid, parse, startOfDay } from 'date-fns';

   const DATE_FORMAT = 'yyyy-MM-dd';

   export function isOverdue(dueDate, now = new Date()) {
     if (typeof dueDate !== 'string') {
       throw new RangeError('dueDate must be a YYYY-MM-DD string');
     }
     const due = parse(dueDate, DATE_FORMAT, new Date());
     // parse 也接受 2026-1-5 這類未補零的字串，所以要轉回字串比對
     if (!isValid(due) || format(due, DATE_FORMAT) !== dueDate) {
       throw new RangeError(`Invalid dueDate: ${dueDate}`);
     }
     if (!isValid(now)) {
       throw new RangeError('now must be a valid Date');
     }
     return startOfDay(now) > due;
   }
   ```

5. 撰寫 `test/overdue.test.js`，涵蓋下方驗收條件。

設計理由：

- `parse` 的結果與 `startOfDay(now)` 都是本地日曆日的起點，直接比較 `Date`，不受 `now` 的年份範圍影響。改用格式化後的字串比較，會在 `now` 為西元前或五位數年份時出錯。
- 有些時區的日光節約時間在午夜切換，當天沒有 00:00。兩邊都以 `setHours(0, 0, 0, 0)` 取得起點，會得到同一時刻，不影響比較。
- 不用 `new Date('YYYY-MM-DD')`，它會當成 UTC 解析，在部分時區會差一天。
- 先檢查 `dueDate` 的型別，讓所有非字串輸入都得到 `RangeError`；錯誤訊息不轉換該值，因為 `Object.create(null)` 這類物件轉成字串時會丟出 `TypeError`。
- `isValid(now)` 對字串、`null` 與 Invalid Date 都回傳 `false`。少了這個檢查，字串會被當成 UTC 解析，Invalid Date 則會靜默回傳 `false`。需求沒有規定 `now` 無效時的行為，這裡比照 `dueDate` 丟出 `RangeError`。`isValid` 也接受數字，所以毫秒時間戳記可以使用，不另外阻擋。
- coding 關卡的沙箱只能寫 worktree，而 npm cache 預設在使用者資料夾（Windows 為 `%LocalAppData%\npm-cache`，macOS 為 `~/.npm`），所以安裝指令以 `--cache .npm-cache` 改放在 worktree 內並由 `.gitignore` 忽略。`npm ls` 與 `npm test` 不用加：npm 無法寫入 log 時只留下 verbose 訊息，不會失敗。

已查證（Context7、date-fns 與 npm 原始碼、npm registry、Node.js 24 文件）：

- `date-fns` 最新版是 4.4.0，`type` 為 `module`，提供 ESM 的 `import` 入口，授權為 MIT。
- `parse` 遇到不符格式、多餘的非空白字元或不存在的日期（含平年 2 月 29 日）時回傳 Invalid Date，不會丟出例外；`yyyy`、`MM` 的比對規則是 `^\d{1,4}`、`^\d{1,2}`，所以會接受未補零的數字。
- `isValid` 只接受 `Date` 與數字，其他型別一律回傳 `false`；`startOfDay` 會複製 `Date` 再設定本地時間，不會改到傳入的 `now`。
- npm 的 `cache` 設定可用相對路徑，以目前的工作目錄為基準。
- Node.js 24 的 `node --test` 可接受 glob 參數，官方建議加雙引號。
- 執行中修改 `process.env.TZ` 會切換時區，macOS 等 POSIX 系統自 v13.0.0 起支援，Windows 自 v16.2.0 起支援。所以時區在測試檔內設定，不用 `TZ=... npm test` 這種 PowerShell 不支援的寫法。
- `node --test` 預設讓每個測試檔在獨立的子行程執行，修改 `TZ` 不會影響其他測試檔。

## 會改的檔案

| 檔案 | 變更 |
|---|---|
| `package.json` | 新增 |
| `package-lock.json` | 新增，由 npm 產生 |
| `.gitignore` | 加上 `node_modules/` 與 `.npm-cache/` |
| `src/overdue.js` | 新增 |
| `test/overdue.test.js` | 新增 |

## 新增的套件與要連線的網域

- 套件：`date-fns` `^4.4.0`（dependencies）。沒有 devDependencies，`node:test` 與 `node:assert/strict` 為內建。
- 網域：`registry.npmjs.org`，已在 `.codex/config.toml` 的白名單內，不需新增。
- 間接相依與安裝腳本：npm registry 的 4.4.0 資料沒有 `dependencies`、`peerDependencies`、`optionalDependencies`、`scripts`、`hasInstallScript` 欄位。間接相依另由下方的 `npm ls --all` 驗證。

## 驗收條件

在 worktree 根目錄、commit 之前逐行執行。Windows（PowerShell）與 macOS（zsh）的指令相同；只有 Windows 的 Codex 沙箱要把 `npm` 換成 `npm.cmd`。

```text
node --version
npm ci --cache .npm-cache
npm ls --all
npm test
git status --short --untracked-files=all
```

預期結果：

- `node --version` 為 `v24.x`。
- `npm ci` 成功；`npm ls --all` 只列出 `date-fns@4.4.0`。
- `npm test` 結束代碼為 0，`fail 0`，且執行的測試數大於 0。
- `git status` 不出現 `node_modules/` 與 `.npm-cache/`；除了 `docs/plans/` 內的檔案，只有「會改的檔案」所列的 5 個項目。

通過標準：在執行驗收的平台上，以上結果全部成立。回報要寫明實際執行的平台，以及未驗證的平台；另一個平台未驗證不阻擋 commit。

`test/overdue.test.js` 必須包含下列案例。除了第 1、2、8 項，其他案例的結果都與時區無關；整個檔案在獨立的子行程執行，所以測試後不需要還原 `process.env.TZ`。

1. 分別把 `process.env.TZ` 設為 `Asia/Taipei`、`UTC`、`America/New_York`，以 `dueDate = '2026-01-15'` 驗證。`now` 用本地時間建立，而且每次都要在設定 `TZ` 之後才建立，不可先建好再跨時區共用：

   | `now` | 結果 |
   |---|---|
   | `new Date(2026, 0, 14, 23, 59, 59, 999)` | `false` |
   | `new Date(2026, 0, 15, 0, 0)` | `false` |
   | `new Date(2026, 0, 15, 23, 59, 59, 999)` | `false` |
   | `new Date(2026, 0, 16, 0, 0)` | `true` |

2. 同一時刻 `new Date('2026-01-15T17:00:00Z')`、`dueDate = '2026-01-15'`：`Asia/Taipei` 為 `true`，`America/New_York` 為 `false`。這同時證明時區切換有生效。
3. 跨年：`dueDate = '2025-12-31'`、`now = new Date(2026, 0, 1)` 為 `true`。
4. 省略 `now`：`'2000-01-01'` 為 `true`，`'9999-12-31'` 為 `false`。
5. 閏日 `'2028-02-29'` 有效，不丟出例外。
6. 下列 `dueDate` 都丟出 `RangeError`：`''`、`'abc'`、`'2026-02-29'`、`'2026-13-01'`、`'2026-1-5'`、`'2026/01/15'`、`'2026-01-15 '`（尾端空白）、`'2026-01-15T00:00:00'`、`undefined`、`null`、`new Date(2026, 0, 15)`、`Object.create(null)`。
7. `now` 的邊界：
   - `dueDate = '2026-01-15'`，`now` 為 `new Date(NaN)`、`'2026-01-16'`、`null` 時都丟出 `RangeError`。
   - `dueDate = '9999-12-31'`、`now = new Date(10000, 0, 1)` 為 `true`。
   - `dueDate = '2026-01-15'`、`now = new Date(-2026, 0, 15)` 為 `false`。
8. 午夜切換日光節約時間：`process.env.TZ` 設為 `America/Sao_Paulo`，`dueDate = '2018-11-04'`（當天沒有 00:00）。`now = new Date(2018, 10, 4, 12, 0)` 為 `false`，`now = new Date(2018, 10, 5, 0, 0)` 為 `true`。

## 待確認

無。

## 審查紀錄
