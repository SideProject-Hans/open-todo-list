# todo-app

## 需求

使用者原話：我想要製作 todo 工具，我參考的對象是 clickup、linear、todoist 這些工具。

已確認的答案：

- 使用者：「我自己用，但是做到一定的程度，我想要開源，當作 side-project」。
- 使用形式：瀏覽器網頁。
- 資料儲存：在自己電腦跑一個小 server，資料存成本機檔案或資料庫；清除瀏覽器資料不會遺失，也容易備份。
- 第一版的基本功能：新增、編輯、完成、刪除、到期日與逾期標示。
- 第一版另外要有：
  - 專案分組：把待辦分到不同專案或清單。
  - 優先級與排序：P1 到 P4 之類的等級，可依優先級或到期日排序。
  - 狀態與看板：待辦、進行中、完成等欄位，可以拖曳卡片。
- 使用者看過但沒有選：快速輸入（自然語言解析）與快捷鍵、帳號與多人協作、雲端同步、桌面應用程式、CLI。

## 目標

執行 `npm start` 後，用瀏覽器開 `http://127.0.0.1:4870` 就能使用單人看板：

- 待辦可以新增、編輯、完成、刪除，欄位有標題、狀態、優先級 P1 到 P4、到期日、專案。
- 看板有「待辦、進行中、完成」三欄，拖曳卡片即可改狀態。
- 可依專案篩選，欄內可依優先級或到期日排序，逾期的卡片有明顯標示。
- 資料存在本機的 SQLite 檔案，重開 server 或清除瀏覽器資料都不會遺失。

## 不做的事

- 使用者沒有選的項目：快速輸入、快捷鍵、帳號、同步、桌面版、CLI。
- 另一個清單檢視：看板已涵蓋所有基本功能。
- 欄內手動排序：欄內順序只由「優先級」或「到期日」決定，拖曳只改狀態。
- 標籤、子任務、描述、留言、搜尋、提醒、重複任務、自訂狀態欄位。
- 手機與觸控拖曳：server 只聽本機，手機連不到。
- 前端框架、打包工具、TypeScript、lint、CI、瀏覽器自動化測試。
- 開源的準備（LICENSE、貢獻指南、發佈到 npm）：等使用者決定開源時再做。

## 做法

不新增套件：server 用 Node.js 24 內建的 `node:http` 與 `node:sqlite`，前端用原生 HTML、CSS、JavaScript。

### 1. `src/app.js`：資料與 API

匯出 `createApp(db)`，`db` 是 `DatabaseSync`。它建立資料表並回傳 `async handle(request)`，輸入是標準的 `Request`，輸出是 `Response`。測試直接呼叫 `handle`，不用開 port（理由見「設計理由」）。

```sql
CREATE TABLE IF NOT EXISTS projects (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS todos (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  title TEXT NOT NULL,
  status TEXT NOT NULL,
  priority INTEGER NOT NULL,
  dueDate TEXT,
  projectId INTEGER REFERENCES projects(id) ON DELETE SET NULL
);
```

`AUTOINCREMENT` 讓刪除後的 id 不會重複使用，避免另一個沒更新的分頁刪到別的待辦。

| 路由 | 行為 |
|---|---|
| `GET /`、`/app.js`、`/style.css` | 回傳 `public/` 的檔案。用固定的三筆對照表，不把網址拼成檔案路徑 |
| `GET /api/data?sort=priority\|dueDate` | 回傳 `{ projects, todos }`，省略或其他值都當作 `priority` |
| `POST /api/todos`、`POST /api/projects` | 新增，回傳 201 與 `{ id }` |
| `PATCH /api/todos/:id`、`PATCH /api/projects/:id` | 只更新有傳的欄位，回傳 204 |
| `DELETE /api/todos/:id`、`DELETE /api/projects/:id` | 刪除，回傳 204。刪除專案時，其待辦改為未分組 |

排序由 SQL 處理，沒有到期日的排在有到期日的後面：

- `priority`：`ORDER BY priority, dueDate IS NULL, dueDate, id`
- `dueDate`：`ORDER BY dueDate IS NULL, dueDate, priority, id`

每筆 todo 附上 `overdue`：狀態不是 `done`、有到期日，而且現有的 `isOverdue(dueDate)` 為 `true`。

`POST` 與 `PATCH` 解析 JSON 後，先在同一處確認 `body` 是物件：`typeof body === 'object' && body !== null && !Array.isArray(body)`，不是就丟出 `RangeError`。這一步必須在合併之前，因為 `{ ...existing, ...null }` 不會出錯，會被當成有效的修改。

接著新增與修改共用一個驗證函式，修改時傳入 `{ ...existing, ...body }`；要更新哪一筆一律以網址的 id 為準，忽略 `body` 內的 `id`。無效時丟出 `RangeError`：

- `title`、專案的 `name`：必須是字串，去除前後空白後不可為空。存入去除空白後的值。
- `status`：`todo`、`doing`、`done`，預設 `todo`。
- `priority`：整數 1 到 4，預設 4。
- `dueDate`：`null` 或有效的 `YYYY-MM-DD`，預設 `null`。直接呼叫 `isOverdue(dueDate)`，無效時它會丟出 `RangeError`。
- `projectId`：`null` 或已存在的專案 id，預設 `null`。先確認是整數再查資料庫。

所有值都用參數綁定，不拼進 SQL。錯誤一律回傳 `{ error: '訊息' }`：

| 狀況 | 狀態碼 |
|---|---|
| 網址的 hostname 不是 `127.0.0.1` 或 `localhost` | 403 |
| `POST`、`PATCH` 的 `Content-Type` 不是 `application/json` | 415 |
| JSON 格式錯誤（`SyntaxError`）或驗證失敗（`RangeError`） | 400 |
| 路由或 id 不存在 | 404 |
| 其他錯誤 | 500，並用 `console.error` 印出 |

### 2. `src/server.js`：啟動

```js
const PORT = 4870;
const dbPath = process.argv[2] ?? join(homedir(), '.open-todo-list', 'todos.db');
mkdirSync(dirname(dbPath), { recursive: true });
const handle = createApp(new DatabaseSync(dbPath));

createServer(async (req, res) => {
  let response;
  try {
    let body = '';
    for await (const chunk of req.setEncoding('utf8')) body += chunk;
    response = await handle(new Request(`http://${req.headers.host}${req.url}`, {
      method: req.method,
      headers: { 'content-type': req.headers['content-type'] ?? '' },
      body: body || undefined,
    }));
  } catch {
    // 網址或 method 無法組成 Request
    response = new Response(null, { status: 400 });
  }
  res.writeHead(response.status, Object.fromEntries(response.headers))
    .end(Buffer.from(await response.arrayBuffer()));
}).listen(PORT, '127.0.0.1', () => console.log(`http://127.0.0.1:${PORT}（資料：${dbPath}）`));
```

`package.json` 加上 `"start": "node src/server.js"`。

### 3. `public/`：畫面

- `index.html`（`lang="zh-Hant"`）：左側是「全部」、「未分組」與各專案，可新增、改名、刪除；右側是「新增待辦」按鈕、排序選單與三欄看板。`<head>` 加上 `<link rel="icon" href="data:,">`，避免瀏覽器自動請求 `/favicon.ico` 而在 console 出現 404。
- 新增與編輯共用一個 `<dialog>` 表單，以 `showModal()` 開啟。新增時專案預設為目前篩選的專案。儲存失敗時不關閉，保留已輸入的內容。
- 卡片顯示完成勾選框、標題、優先級、到期日、專案、編輯與刪除按鈕。勾選改為 `done`，取消勾選改回 `todo`。逾期除了紅色，也要顯示「逾期」文字。
- 標題用一般文字而不是按鈕，因為 Firefox 從按鈕開始拖曳有已知問題。
- 專案名稱用 `prompt()` 輸入。刪除前用 `confirm()` 確認，刪除專案的訊息要說明待辦會移到未分組。
- 拖曳用原生 Drag and Drop：`dragstart` 以自訂型別 `todo-id` 存入 id；欄位的 `dragover` 只在 `types` 含有 `todo-id` 時呼叫 `preventDefault()`；`drop` 送出 `PATCH` 改狀態。編輯表單的狀態選單是鍵盤的替代操作。
- 使用者輸入的文字一律用 `textContent` 或表單的 `value` 顯示，不用 `innerHTML`。
- 每次修改成功後重新取得 `/api/data` 並重畫。切換排序，以及分頁重新可見（`visibilitychange`）時也重新取得，讓過夜後的逾期標示更新。
- 專案篩選在前端處理。目前篩選的專案若已不存在，改回「全部」。
- 重畫會換掉卡片的 DOM，所以控制項要有固定的 `id`，重畫後把焦點還給同一個控制項。
- API 失敗在同一處處理：監聽 `unhandledrejection`，用 `alert()` 顯示錯誤並以現有資料重畫，讓勾選框回到實際狀態。

### 4. 其他

- `.gitignore` 加上 `.tmp/`，供測試與驗收的資料庫使用。
- `README.md` 只寫：需要 Node.js 24、`npm ci` 與 `npm start`、資料位置、備份方式（先停止 server，再複製 `todos.db`）。

### 設計理由

- **`handle` 用 `Request` 與 `Response`**：Codex 沙箱的 network proxy 預設擋掉 loopback（`allow_local_binding` 預設 `false`），開 port 的測試在 coding 關卡可能失敗。直接呼叫 `handle` 就不用放寬權限。沒測到的只有 `server.js` 的轉接，由 PM 用瀏覽器驗收。
- **資料放在家目錄**：worktree 會在合併後移除，資料放在 repo 內會一起遺失。資料庫路徑可由第一個參數指定，讓驗收不碰到真實資料；用參數而不用環境變數，是因為兩個平台的寫法相同。
- **SQLite 而不是 JSON 檔**：寫入中斷時不會留下寫一半的檔案，不用自己處理。
- **逾期由 server 計算**：直接重用 `isOverdue`，瀏覽器不必載入 `date-fns`。server 與瀏覽器在同一台電腦，時區相同。
- **沒有帳號仍要擋外部網站**：瀏覽器內的任何網站都能對 `127.0.0.1` 送請求。只聽 `127.0.0.1` 擋掉區域網路；檢查 hostname 擋掉 DNS rebinding；要求 `application/json` 擋掉不經 preflight 的 `POST`；`PATCH`、`DELETE` 本來就要 preflight，而 server 不回傳任何 CORS 標頭。

### 已查證

- `node:sqlite`（Node.js 24.24.0 文件）：不需要旗標，v24.15.0 起為 Release candidate（1.2），更早的 24.x 仍屬實驗性。`DatabaseSync` 預設啟用外鍵；`get()` 查無資料時回傳 `undefined`；`run()` 回傳 `changes` 與 `lastInsertRowid`；傳入 SQL 沒有的具名參數會丟出例外，所以只傳需要的欄位。
- Node.js 24 的 `Request`、`Response` 是全域物件；`response.writeHead()` 回傳自己，可以接 `.end()`。`Response.json(data, { status })` 會設定 `application/json`（MDN）。
- SQLite 的 `ON DELETE SET NULL` 會在刪除專案時把待辦的 `projectId` 設為 `NULL`（SQLite 文件）。
- `<dialog>` 自 2022 年 3 月起各瀏覽器都支援，`showModal()` 開啟後可用 Esc 關閉（MDN）。
- 自訂拖曳型別加上 `types.includes()` 檢查，是 MDN 看板範例的做法。
- 免 preflight 的 `Content-Type` 只有 `application/x-www-form-urlencoded`、`multipart/form-data`、`text/plain`，method 只有 `GET`、`HEAD`、`POST`（MDN）。
- 頁面沒有 `rel="icon"` 的 `<link>` 時，瀏覽器才可以自行請求 `/favicon.ico`（HTML 標準）。
- 物件展開原始型別不會出錯；字串與陣列則會展開成索引欄位（MDN）。

未查證：本機安裝的 Node.js 小版本，以及 Codex 沙箱實際上能否開 port。兩者都不影響上述做法。

## 會改的檔案

| 檔案 | 變更 |
|---|---|
| `src/app.js` | 新增 |
| `src/server.js` | 新增 |
| `public/index.html` | 新增 |
| `public/app.js` | 新增 |
| `public/style.css` | 新增 |
| `test/app.test.js` | 新增 |
| `package.json` | 加上 `start` |
| `.gitignore` | 加上 `.tmp/` |
| `README.md` | 新增 |

`src/overdue.js`、`test/overdue.test.js`、`package-lock.json` 不變。

## 新增的套件與要連線的網域

- 套件：無。沿用已安裝的 `date-fns`。
- 網域：無新增。`npm ci` 使用的 `registry.npmjs.org` 已在白名單內。執行時不連外部網路，畫面不使用 CDN 或外部字型。

## 驗收條件

### 自動測試（coding 與 PM）

在 worktree 根目錄、commit 之前逐行執行。Windows（PowerShell）與 macOS（zsh）的指令相同，只有 Windows 的 Codex 沙箱要把 `npm` 換成 `npm.cmd`。

```text
node --version
npm ci --cache .npm-cache
npm ls --all
npm test
git status --short --untracked-files=all
```

- `node --version` 為 `v24.x`。
- `npm ls --all` 只列出 `date-fns@4.4.0`。
- `npm test` 結束代碼為 0、`fail 0`，且同時執行了 `overdue` 與 `app` 兩個測試檔。
- `git status` 除了 `docs/plans/` 內的檔案，只有「會改的檔案」所列的 9 個項目。

`test/app.test.js` 除了第 9 項，都使用 `new DatabaseSync(':memory:')`，並直接呼叫 `handle`。必須包含：

1. 只傳 `title` 新增待辦：回傳 201，之後讀到的是 `todo`、優先級 4、沒有到期日與專案，標題前後空白已去除。
2. `PATCH` 只傳 `status`：狀態改變，其他欄位不變。
3. `DELETE` 後讀不到該待辦；再次 `DELETE`、`PATCH` 同一 id，以及不存在的路由都回傳 404。
4. 逾期：到期日 `2000-01-01` 為 `true`，改成 `done` 後為 `false`；`9999-12-31` 與沒有到期日為 `false`。
5. 排序：建立順序與預期順序不同的多筆資料，分別驗證 `priority` 與 `dueDate`，包含同值時的次要排序，以及沒有到期日的排在後面。
6. 專案可新增、改名。刪除專案後其待辦仍在，`projectId` 為 `null`。
7. 無效輸入都回傳 400，且資料沒有新增或改變：
   - `POST`：空白標題、非字串標題、`status: 'x'`、`priority` 為 `0`、`5`、`'1'`，`dueDate` 為 `''`、`'2026-02-29'`，`projectId` 為不存在的 id 或物件，空白的專案名稱。
   - `PATCH`：至少一個無效的欄位值。
   - `POST` 與 `PATCH` 都要測：body 為 `null`、`[]`、`123`、`"x"`，以及格式錯誤的 JSON。待辦與專案的 `PATCH` 都要涵蓋。
8. 網址為 `http://evil.example/api/data` 時回傳 403；`POST` 的 `Content-Type` 為 `text/plain` 時回傳 415，且沒有新增資料。
9. 持久性：在 `.tmp/` 內用 `mkdtempSync` 建立資料夾與資料庫檔案，新增後 `db.close()`，重新開啟仍讀得到。測試後先關閉資料庫再刪除資料夾，否則 Windows 會刪除失敗。
10. `GET /`、`/app.js`、`/style.css` 回傳 200 與正確的 `Content-Type`；`GET /package.json` 回傳 404。

### 瀏覽器驗收（PM）

先清掉舊的驗收資料，再用獨立的資料庫啟動。兩個平台的指令相同：

```text
node -e "fs.rmSync('.tmp', { recursive: true, force: true })"
node src/server.js .tmp/acceptance.db
```

在 `http://127.0.0.1:4870` 操作：

1. 新增兩個專案，並在不同專案與未分組各新增待辦；篩選結果正確。
2. 新增到期日為昨天、今天、明天的待辦：只有昨天的顯示「逾期」，勾選完成後標示消失。
3. 把卡片拖到「進行中」與「完成」，重新整理後仍在新的欄位。
4. 編輯標題、優先級、到期日與專案，並清除到期日，結果都正確。
5. 切換兩種排序，欄內順序正確。
6. 刪除待辦與刪除專案都先詢問；取消時沒有變更；刪除專案後其待辦出現在「未分組」。
7. 標題輸入 `<img src=x onerror=alert(1)>`，畫面顯示原文，不執行。
8. 只用鍵盤完成新增、改狀態、勾選完成；勾選後焦點留在同一張卡片的勾選框。
9. 清除該網站的瀏覽器資料，按 Ctrl+C 停止 server，再用同一個指令啟動，資料都還在。
10. 停止 server 後勾選一張卡片：顯示錯誤，勾選框恢復原狀。
11. 瀏覽器的 console 沒有第 10 項以外的錯誤。

通過標準：在執行驗收的平台上全部成立。回報要寫明實際執行的平台與未驗證的平台；另一個平台未驗證不阻擋 commit。

## 待確認

無必須先回答的問題。以下是需求沒寫、由計畫決定的行為，請使用者同意計畫時一併確認：

- 刪除專案不會刪除待辦，待辦改為未分組。
- 第一版只有看板，沒有另外的清單檢視；欄內不能手動排序。
- 未指定優先級時是 P4；取消勾選完成的待辦會回到「待辦」。
- 資料存在家目錄的 `.open-todo-list/todos.db`；網址固定使用 port 4870。
