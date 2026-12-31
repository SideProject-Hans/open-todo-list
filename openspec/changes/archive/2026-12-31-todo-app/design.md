# todo-app 設計

行為以 `specs/` 為準，這裡只寫怎麼做。後端、資料庫與 API 沿用已通過審查的版本，只有前端與靜態檔案的來源改變。

## 目標

執行 `npm start` 後，用瀏覽器開 `http://127.0.0.1:4870` 就能使用深色科技感、有豐富動態效果的單人看板，資料存在本機的 SQLite 檔案。

## 不做的事

- 使用者沒有選的項目：快速輸入、快捷鍵、帳號、同步、桌面版、CLI。
- 另一個清單檢視、欄內手動排序。
- 標籤、子任務、描述、留言、搜尋、提醒、重複任務、自訂狀態欄位。
- 檢查專案是否同名。
- 淺色主題、手機與觸控拖曳（server 只聽本機，手機連不到）、用鍵盤拖曳（用表單改狀態代替）。
- React Bits、Animate UI 等帶有 Commons Clause 的元件。
- 後端、測試與 `vite.config.js` 改用 TypeScript。使用者只要求前端用 TypeScript。
- 路由、狀態管理與資料請求套件、開發用 server、lint、CI、瀏覽器自動化測試。
- 開源的準備（LICENSE、貢獻指南、發佈到 npm）：等使用者決定開源時再做。屆時要附上複製進 repo 的 shadcn/ui 與 Magic UI 的 MIT 授權聲明。

## 公開介面

### `src/app.js`

```js
export function createApp(db) // 回傳 async (request) => response
```

- `db`：`node:sqlite` 的 `DatabaseSync`，由呼叫者開啟與關閉。`createApp` 會建立還不存在的資料表，對已有資料的 `db` 再次呼叫是安全的。
- `request`、`response`：Node.js 全域的 `Request` 與 `Response`。測試直接呼叫回傳的函式，不開 port：

```js
const handle = createApp(new DatabaseSync(':memory:'));
const response = await handle(new Request('http://127.0.0.1:4870/api/todos', {
  method: 'POST',
  headers: { 'content-type': 'application/json' },
  body: JSON.stringify({ title: '買牛奶' }),
}));
```

### 路由

| 路由 | 成功時的回應 |
|---|---|
| `GET /`、`GET /app.js`、`GET /style.css` | 200，`dist/` 的 `index.html`、`app.js`、`style.css` |
| `GET /api/data?sort=priority\|dueDate` | 200，`{ projects, todos }` |
| `POST /api/todos`、`POST /api/projects` | 201，`{ id }` |
| `PATCH /api/todos/:id`、`PATCH /api/projects/:id` | 204，沒有內容 |
| `DELETE /api/todos/:id`、`DELETE /api/projects/:id` | 204，沒有內容 |

`GET /` 的回應另外帶有 `Content-Security-Policy: frame-ancestors 'none'`，值完全相同，結尾沒有分號。

輸出的格式：

- `projects` 的每一筆：`{ id, name }`
- `todos` 的每一筆：`{ id, title, status, priority, dueDate, projectId, overdue }`

輸入的欄位：

- 待辦：`title`、`status`、`priority`、`dueDate`、`projectId`。型別與預設值見 `specs/todos/spec.md`。
- 專案：`name`。
- 其他欄位（包含 `id`、`overdue`）一律忽略。

### 錯誤

一律回傳 `{ error: '訊息' }`，訊息文字不固定：

| 狀況 | 狀態碼 |
|---|---|
| 網址的 hostname 不是 `127.0.0.1` 或 `localhost`（所有路由，包含靜態檔案） | 403 |
| `POST`、`PATCH` 的媒體類型不是 `application/json`（只比對分號前的部分），或沒有 `Content-Type` | 415 |
| JSON 格式錯誤，或驗證失敗 | 400 |
| 路由、方法或 id 不存在 | 404 |
| 其他錯誤 | 500，並用 `console.error` 印出 |

403 最先檢查。其他錯誤同時發生時的優先順序不規定，測試每次只放一種錯誤，例如測 415 時內容與 id 都要有效。

### `src/server.js`

`node src/server.js [資料檔路徑]`，省略時使用家目錄的 `.open-todo-list/todos.db`。它不負責建置，直接執行前要先有 `dist/`。

### npm 指令

| 指令 | 作用 |
|---|---|
| `npm run build` | 先用 `tsc` 檢查 `web/` 的型別，再用 Vite 產生 `dist/index.html`、`dist/app.js`、`dist/style.css`，剛好三個檔案。型別有錯就停止 |
| `npm start` | 先建置，再以預設資料檔啟動 |
| `npm test` | 先建置，再執行全部測試 |

### 寫測試時的注意事項

- 除了「用同一個資料檔重新啟動後資料都還在」，都使用 `:memory:`。
- 需要檔案的測試在 repo 的 `.tmp/` 內用 `mkdtempSync` 建立資料夾（先 `mkdirSync('.tmp', { recursive: true })`）。結束時先 `db.close()` 再刪除，否則 Windows 會刪除失敗。
- 「資料檔無法使用時回傳 500」：呼叫 `createApp(db)` 後執行 `db.close()`，再送請求。
- `Request` 的內容是字串時會自動帶 `text/plain`，所以測試要明確設定 `content-type`；要測沒有標頭時，內容改用位元組（`TextEncoder`）。
- 「可取得看板的頁面與程式和樣式」讀的是真正的建置結果。測試檔不要自己執行建置，由 `npm test` 或 `code` 關事先完成。

## 做法

### 1. `src/app.js`：資料與 API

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

- 媒體類型取 `Content-Type` 第一個分號前的部分，去除空白後與 `application/json` 完全相等才接受，不可用 `includes()`。瀏覽器判斷要不要 preflight 時會忽略分號後的參數，所以 `text/plain; application/json` 不經 preflight 就能送到 server。
- `AUTOINCREMENT` 讓刪除後的 id 不會重複使用。`ON DELETE SET NULL` 讓刪除專案時待辦改為未分組。
- 靜態檔案用固定的三筆對照表，不把網址拼成檔案路徑。路徑以 `import.meta.url` 為準，不受執行時的目前資料夾影響。收到請求時才讀檔，所以沒有建置過也能測 API。
- 靜態檔案的回應一律加上 `'content-security-policy': "frame-ancestors 'none'"`，不必為 `/` 另寫判斷，`.js` 與 `.css` 帶著它沒有影響。不能改用 `index.html` 的 `<meta>`，瀏覽器不支援用它設定 `frame-ancestors`。不加 `X-Frame-Options`：目前的瀏覽器都支援 `frame-ancestors`。`src/server.js` 已會轉送所有回應標頭，不用改。
- `:id` 只接受數字，其他視為路由不存在。
- 排序由 SQL 處理，專案依 `id`：
  - `priority`：`ORDER BY priority, dueDate IS NULL, dueDate, id`
  - `dueDate`：`ORDER BY dueDate IS NULL, dueDate, priority, id`
- `overdue`：狀態不是 `done`、有到期日，而且現有的 `isOverdue(dueDate)` 為 `true`。
- `POST` 與 `PATCH` 解析 JSON 後，先在同一處確認是物件：`typeof body === 'object' && body !== null && !Array.isArray(body)`，不是就丟出 `RangeError`。必須在合併之前檢查，因為 `{ ...existing, ...null }` 不會出錯，會被當成有效的修改。
- 新增與修改共用驗證函式，修改時傳入 `{ ...existing, ...body }`。要更新哪一筆一律用網址的 id。
- 到期日直接呼叫 `isOverdue(dueDate)` 驗證，無效時它會丟出 `RangeError`。`projectId` 先確認是整數再查資料庫。
- `SyntaxError` 與 `RangeError` 轉成 400。
- 所有值都用參數綁定，不拼進 SQL，而且只傳需要的欄位。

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
    response = Response.json({ error: '無效的請求' }, { status: 400 });
  }
  res.writeHead(response.status, Object.fromEntries(response.headers))
    .end(Buffer.from(await response.arrayBuffer()));
}).listen(PORT, '127.0.0.1', () => console.log(`http://127.0.0.1:${PORT}（資料：${dbPath}）`));
```

port 4870 被占用時（例如重複執行 `npm start`）不另外處理：Node.js 會印出 `EADDRINUSE` 後結束。

### 3. 建置：TypeScript 與 Vite

`index.html` 放在 repo 根目錄（Vite 的預設位置），前端程式放在 `web/`，產出到 `dist/`（不進 git）。

```js
// vite.config.js
export default defineConfig({
  plugins: [react(), tailwindcss()],
  resolve: { alias: { '@': fileURLToPath(new URL('./web', import.meta.url)) } },
  build: {
    rolldownOptions: {
      // 固定檔名、不分割，server 才能只開放三個檔案
      output: { codeSplitting: false, entryFileNames: 'app.js', assetFileNames: 'style.[ext]' },
    },
  },
});
```

- **`codeSplitting: false` 不可省略**：Motion 15 第一次用到 `layout` 或拖曳時才載入那部分程式，預設會多出檔案，server 會回 404，移動動畫就不會動。Magic UI 的元件固定從 `motion/react` 匯入，所以從建置設定處理，不改用 `motion/react-sync`。
- 不使用網頁字型與圖片檔，否則會多出檔案。字型用系統字型。
- `package.json` 的 `scripts`：

```json
"build": "tsc && vite build",
"prestart": "npm run build",
"start": "node src/server.js",
"pretest": "npm run build"
```

  `test` 不變。每次啟動多花一點建置時間，換來畫面一定與程式碼一致，也不必把產物放進 git。

Vite 只轉譯 TypeScript，不檢查型別，所以由 `tsc` 檢查。放在 `build` 裡，`npm test` 與 `npm start` 就都會檢查，不必另外記得一個指令。`tsconfig.json`：

```json
{
  "compilerOptions": {
    "noEmit": true,
    "jsx": "react-jsx",
    "module": "esnext",
    "moduleResolution": "bundler",
    "isolatedModules": true,
    "skipLibCheck": true,
    "types": ["vite/client"],
    "paths": { "@/*": ["./web/*"] }
  },
  "include": ["web"]
}
```

- `strict` 在 TypeScript 7 預設就是開啟。
- 不可加 `baseUrl`：shadcn/ui 的安裝文件仍有這一行，但 TypeScript 7 已移除，寫了會報錯。
- `types` 要有 `vite/client`，否則 `import './index.css'` 會報錯（TypeScript 7 預設檢查只有副作用的匯入）。
- 不用 `any`、`@ts-ignore` 或關閉 `strict` 來避開錯誤。

### 4. 前端結構

| 檔案 | 內容 |
|---|---|
| `index.html` | `<html lang="zh-Hant" class="dark">`，`<head>` 有 `<link rel="icon" href="data:,">`，載入 `/web/main.tsx`。這裡不寫 Tailwind class，因為不在掃描範圍內 |
| `web/main.tsx` | 掛載 `<MotionConfig reducedMotion="user">` 與 `App`，匯入 `index.css` |
| `web/index.css` | Tailwind、shadcn 的樣式、深色色票、背景與逾期光暈的 keyframes |
| `web/api.ts` | `Todo`、`Project` 等型別（照「公開介面」）與送出請求的函式 |
| `web/app.tsx` | 資料、篩選與排序的狀態、專案列表、錯誤訊息、確認刪除 |
| `web/board.tsx` | 三欄、拖曳、數量 |
| `web/card.tsx` | 卡片 |
| `web/todo-form.tsx` | 新增與編輯的表單 |
| `web/rolling-number.tsx` | 滾動數字 |
| `web/celebrate.ts` | 噴彩帶的函式，勾選與拖曳共用 |
| `web/lib/utils.ts` | 一行 `export { cn } from 'cn'`，Magic UI 的元件會用到 |
| `web/components/ui/` | 從 shadcn/ui 與 Magic UI 複製的元件，只放實際用到的 |

`components.json` 手寫，不執行 `shadcn init`（它會加入用不到的設定）。CLI 靠 `tsconfig.json` 的 `paths` 決定檔案位置。內容：

- `style` 是 `base-nova`、`rsc` 是 `false`、`tsx` 是 `true`、`tailwind.config` 留空、`tailwind.css` 是 `web/index.css`、`baseColor` 是 `neutral`、`cssVariables` 是 `true`、`iconLibrary` 是 `lucide`，`aliases` 用 `@/components`、`@/components/ui`、`@/lib`、`@/lib/utils`、`@/hooks`。

`web/index.css` 依 shadcn 手動安裝文件，開頭是 `@import "tailwindcss" source(".");`、`@import "tw-animate-css";`、`@import "shadcn/tailwind.css";`。`source(".")` 的路徑相對於這個 CSS 檔，所以只掃描 `web/`，不會掃到 `openspec/`、`docs/`、`test/`。色票只寫一組深色，並設定 `color-scheme: dark`，讓日期選擇器與捲軸也是深色。

先安裝套件，再加入元件：

```text
npx shadcn add --yes button input label checkbox select dialog alert-dialog
npx shadcn add --yes https://magicui.design/r/magic-card.json
```

- 使用已安裝的 `shadcn@4.24.1`，不要用 `@latest`。CLI 內部會再執行 `npm install`，沙箱寫不到預設的 npm 快取，所以先設定環境變數 `npm_config_cache` 為 `.npm-cache`。
- 加入後檢查：檔案是 `.tsx`、沒有多出未列的套件、`button`、`dialog` 等都從 `@base-ui/react` 匯入。
- 複製進來的元件是 repo 的程式，可以直接改。需要改的有 `checkbox.tsx`、`dialog.tsx`、`alert-dialog.tsx`、`magic-card.tsx`，內容見下節。

### 5. 前端行為

**資料**

- 元件樹只有一份資料：`GET /api/data` 的結果。每次修改成功、切換排序，以及分頁重新可見（`visibilitychange`）時重新取得。連續送出時只採用最後一次請求的結果，避免較慢的舊回應蓋掉新的。
- 所有請求經過同一個函式：不是 2xx 就丟出 server 給的 `error`，連不上時丟出「無法連線到 server」。
- 錯誤顯示在頁面上方 `role="alert"` 的橫幅，下次操作成功後消失；表單與詢問視窗內的錯誤顯示在視窗裡，避免被遮住。不另外加入 toast 套件。
- 待辦表單、專案名稱表單用 `Dialog`，刪除詢問用 `AlertDialog`。`Dialog` 的開關由狀態控制，儲存成功才關閉。
- 視窗內的操作已成功、只有重新取得資料失敗時，仍算成功並關閉視窗，避免重試時重複新增。做法是 `App` 傳給 `EditorDialog` 的 `refresh` 自己接住錯誤，`submit()` 不用改：

```tsx
refresh={() => refresh().catch(cause => setError(`修改已成功，但畫面沒有更新，請重新整理頁面：${message(cause)}`))}
```

  訊息要說明修改已成功，否則使用者看不到新卡片，會以為沒存到而再新增一次。不要改 `refresh()` 本身，初次載入、切換排序、勾選與拖曳仍要收到它的錯誤。
- 新增待辦只有右上角的「新增待辦」按鈕。每欄底部的「新增卡片」由 `code` 移除：`web/board.tsx` 的按鈕、`add` 參數與 `Plus` 匯入，`web/app.tsx` 傳給 `Board` 的 `add`（`add()` 不再需要 `status` 參數，固定用 `todo`），以及 `web/index.css` 的 `.add-card` 樣式。
- 日期用 `<Input type="date">`，不加入日曆元件。
- `Select` 的 `Root` 要傳入 `items`，否則會顯示原始值（例如 `doing`）而不是「進行中」。「未分組」的值是 `null`。
- 使用者輸入的文字一律由 React 顯示，不用 `dangerouslySetInnerHTML`。

**記住選擇**

- 用 `localStorage` 存 `project`（`all`、`none` 或專案 id）與 `sort`。只在使用者改變選擇時寫入。
- `localStorage` 讀出的一律是字串，專案 id 要先用 `Number()` 轉回整數，才能和 `projects[].id` 比對或傳給 `Select`。
- 讀到的 `sort` 不是 `dueDate` 就當作 `priority`。取得專案列表後，記住的專案不在列表內就改為 `all`；還沒取得或取得失敗時不要改。

**拖曳（`@dnd-kit/core`）**

- `DndContext` 用 `PointerSensor`，`activationConstraint: { distance: 8 }`，讓卡片上的按鈕與勾選框仍可點擊。`collisionDetection` 用 `pointerWithin`，指標在三欄以外時 `over` 是 `null`。
- 欄位用 `useDroppable`，卡片用 `useDraggable`。只套用 `listeners`，不套用 `attributes`：它會把整張卡片標成按鈕，裡面又有按鈕，螢幕閱讀器會誤讀，而且這裡沒有鍵盤拖曳。
- `onDragOver` 記下 `{ id, status }` 作為預覽，畫面把該筆待辦的狀態換成目標欄後再分欄。排序與狀態無關，所以從同一份已排序的資料依狀態過濾，讓出的位置就是放下後的位置，前端不必再寫排序。`over` 是 `null` 時立刻清除預覽，離開三欄後才不會留著空位。
- 各欄的數量用實際資料計算，不算預覽，所以拖曳中不會變動。
- 原本的卡片在拖曳中變成半透明的佔位，跟著指標的是 `DragOverlay` 內的複本，用 Motion 傾斜約 3 度、放大並加上陰影。`DragOverlay` 要一直掛著，只有內容依條件顯示，否則放下的動畫不會播放；裡面的複本不可使用 `useDraggable` 或 `layoutId`。
- `dropAnimation` 用約 300 ms 與會超過終點的曲線 `cubic-bezier(0.18, 0.67, 0.6, 1.22)`，做出回彈。放下動畫只移動複本的外框，不會把傾斜轉正，所以另外傳 `sideEffects`：先呼叫預設的 `defaultDropAnimationSideEffects({ styles: { active: { opacity: '0' } } })`，再用 `element.animate()` 以相同時間把複本轉回水平，並回傳預設函式給的清理函式。
- `useDraggable` 的 `setNodeRef` 要放在卡片最外層、由 Motion 移動的那個 `motion.div`：dnd-kit 量測放下的終點時會扣除該元素自己的 `transform`，但不會扣除父層的。
- 拖曳中或有預覽的那張卡片，`transition` 設為 `{ layout: { duration: 0 } }`，直接就定位，移動只由 `DragOverlay` 負責，兩邊不會互相干擾。保留 `layoutId`，不要在拖曳時移除再加回。
- `onDragEnd`：`over` 是 `null` 或原本的欄位時清除預覽；換欄時送出 `PATCH`，預覽保留到重新取得資料後才清除，避免卡片先跳回原欄。目標是「完成」欄時，`PATCH` 成功後從放開的位置（`active.rect.current.translated`）噴彩帶。失敗時清除預覽並顯示錯誤，不噴彩帶。`onDragCancel`（按 Esc）清除預覽。

**卡片的移動與進出場（Motion）**

- 卡片用 `motion.div`，加上 `layout="position"` 與 `layoutId={`todo-${id}`}`，換欄、重排與讓位都由它產生。
- 每欄用 `<AnimatePresence mode="popLayout" initial={false}>` 包住卡片，直接子元件要能接收 `ref`，欄位要有 `position: relative`。
- 換欄時舊欄的卡片也會離場，會短暫出現兩張。用 `custom` 傳入目前仍顯示的 id，仍在其他欄的卡片離場時間設為 0，只有刪除或被篩掉的才淡出。

**完成慶祝**

- `celebrate.ts` 匯出一個函式：收到矩形後換算中心點的比例，呼叫 `confetti({ origin, disableForReducedMotion: true })`。只有勾選與拖曳到「完成」欄會呼叫，表單不會。
- 勾選後先在原地播放：`pathLength` 由 0 到 1 的勾號，與標題由左到右的劃線，約 450 ms；同時送出 `PATCH`。兩者都完成後，從勾選框的位置噴彩帶，再重新取得資料，卡片才移到「完成」欄。
- 失敗時恢復未勾選並顯示錯誤，不噴彩帶。
- 動畫期間忽略同一張卡片的再次勾選，但不要設為 `disabled`，否則會失去焦點。
- 「完成」欄重新掛載的卡片直接顯示完成的勾號與劃線，不重播。
- `checkbox.tsx` 內的圖示改成 `motion` 的 SVG path。

**焦點**

卡片換欄時 React 會重新掛載，焦點會遺失，要自己放回去：

- 欄位加上 `data-status`、卡片加上 `data-todo-id`、按鈕與勾選框加上 `data-control`。用一個函式在「目前狀態的欄位」內找該卡片的控制項。一定要限定欄位，因為離場中的舊卡片還留在舊的欄位。找不到（例如被篩選隱藏）就用「新增待辦」按鈕。
- 勾選與取消勾選：重新取得資料並更新畫面後，把焦點放到新卡片的勾選框。只在焦點原本就在舊的勾選框時才做，避免使用者已移到別處又被拉回。
- 編輯表單：儲存成功後先等資料更新完成或失敗，再關閉視窗。`finalFocus` 用函式，儲存成功時回傳該卡片的編輯按鈕，取消時回傳 `true`（預設行為，回到開啟它的按鈕）。更新失敗時畫面仍是舊資料，卡片還在原本的欄位，所以同一個函式會找到原位的編輯按鈕。新增表單則一律回到開啟它的按鈕。
- 刪除詢問：`finalFocus` 用函式，確認刪除成功時回傳「新增待辦」按鈕，取消或按 Esc 時回傳 `true`。用「是否刪除成功」判斷，不要用按鈕是否還在 DOM 判斷，因為離場動畫期間它還在。刪除成功但更新失敗時舊卡片也還在，焦點同樣放到「新增待辦」按鈕。

**外觀與光效**

- 背景：看板後方固定的一層，2 到 3 個模糊的漸層光暈，用 CSS keyframes 以 20 到 30 秒的週期移動，`pointer-events: none` 與 `aria-hidden`。只動 `transform`，不用 canvas 或另外的元件。
- 玻璃質感：卡片與視窗用半透明底色加 `backdrop-filter: blur()`。欄位只用半透明底色，不加 `backdrop-filter`，否則裡面卡片的模糊會看不到後方的背景。
- `dialog.tsx` 與 `alert-dialog.tsx`：把不透明的 `bg-popover` 改成 `bg-popover/70 backdrop-blur-xl`。不要改 `--popover` 色票，選單也用它，要維持不透明才容易閱讀。
- 滑過發光：Magic UI 的 `MagicCard`（`gradient` 模式），邊框漸層跟著指標。原版用不透明的底色蓋住整張卡片，而且無法用參數改掉，所以修改 `magic-card.tsx`：
  1. 移除外層 `style` 的 `background: borderBackground` 與透明邊框，底色改由 `className` 傳入半透明色與模糊。
  2. 把內層 `bg-background absolute inset-px` 的 `div` 換成只有邊框的發光層：`motion.div`、`aria-hidden`、`pointer-events-none absolute inset-0 rounded-[inherit] p-px`，`background` 用 `borderBackground` 的 `radial-gradient` 部分（去掉 `linear-gradient` 與 `border-box`）。
  3. 發光層用遮罩挖空中間，只留 1px 邊框：`mask: linear-gradient(#000 0 0) content-box exclude, linear-gradient(#000 0 0)`。否則漸層會透出整張卡片。
- 逾期脈動：紅色 `box-shadow` 的 CSS keyframes，只套在 `overdue` 的卡片。
- 數量：自己寫 `RollingNumber`，不用 Magic UI 的 `NumberTicker`。後者是把數字逐一遞增後直接換字，只差 1 時看不到任何過程。做法是每個位數一欄，直排 0 到 9，用 `overflow: hidden` 只露出一格，再用 Motion 移動：

```tsx
<motion.span className="flex flex-col" initial={{ y: '0%' }} animate={{ y: `-${digit * 10}%` }}>
```

  位數的 `key` 從個位數算起，9 變 10 時個位數才會是同一欄；新出現的位數由 0 滾動進來，所以 1 變 11 也看得到滾動。各位數加上 `aria-hidden`，另外放一個 `sr-only` 的完整數字給螢幕閱讀器。

**減少動態效果**

- `MotionConfig reducedMotion="user"` 會關閉位移、縮放與 `layout` 動畫，保留淡入淡出。數字的滾動也由它關閉，直接顯示新數字。
- 它管不到的部分另外處理：
  - 背景與脈動用 `@media (prefers-reduced-motion: reduce)` 停止，`tw-animate-css` 的視窗縮放一併停用。
  - 用 Motion 的 `useReducedMotion()` 把 `dropAnimation` 設為 `null`、拿起的複本不設定傾斜與放大（只關閉動畫的話，仍會直接變成傾斜的樣子）、勾選不等待動畫。
  - 彩帶靠 `disableForReducedMotion`。

### 6. 其他

- `.gitignore` 加上 `dist/` 與 `.tmp/`。
- `README.md` 只寫：需要 Node.js 24、`npm ci` 與 `npm start`、資料位置、備份方式（先停止 server，再複製 `todos.db`）。

### 後端的設計理由

- **用 `Request` 與 `Response`**：Codex 沙箱預設擋掉 loopback，開 port 的測試可能失敗。直接呼叫函式就不用放寬權限。沒有自動測試的只有 `server.js` 的轉接，由 PM 用瀏覽器驗收。
- **資料放在家目錄**：worktree 會在合併後移除，資料放在 repo 內會一起遺失。用參數指定路徑而不用環境變數，是因為兩個平台的寫法相同。
- **SQLite 而不是 JSON 檔**：寫入中斷時不會留下寫一半的檔案，不用自己處理。
- **逾期由 server 計算**：直接重用 `isOverdue`，瀏覽器不必載入 `date-fns`。兩者在同一台電腦，時區相同。
- **沒有帳號仍要擋外部網站**：瀏覽器內的任何網站都能對 `127.0.0.1` 送請求。只聽 `127.0.0.1` 擋掉區域網路；檢查 hostname 擋掉 DNS rebinding；要求 `application/json` 擋掉不經 preflight 的 `POST`；`PATCH`、`DELETE` 本來就要 preflight，而 server 不回傳任何 CORS 標頭。被嵌入的看板送出的是同源請求，以上都擋不住，所以另外用 `frame-ancestors 'none'` 禁止嵌入。

### 已查證

這次查證（Context7、官方文件、npm registry）：

- Vite 8：`build.rolldownOptions.output.codeSplitting: false` 會把動態 `import()` 併進同一個檔案，取代舊的 `inlineDynamicImports`；`outDir` 預設是 `dist`。需要 Node.js `^20.19.0 || >=22.12.0`。
- Motion 15：`layout`、`layoutId`、`drag` 的程式在第一次使用時才載入；只產出一個檔案時，這些程式會直接放進該檔案。`reducedMotion="user"` 關閉位移與 `layout` 動畫，保留透明度與背景色。`AnimatePresence` 的 `custom` 可改變離場動畫。
- TypeScript 7：正式版於 2026 年 7 月發布，指令仍是 `tsc`。`strict`、`noUncheckedSideEffectImports` 預設開啟，`types` 預設是空的，`baseUrl` 已移除，`paths` 不需要它。Vite 文件要求 `isolatedModules` 與 `vite/client`，並建議建置時另外執行 `tsc`。
- shadcn/ui：`tsx: true` 產生 `.tsx`；別名可由 `tsconfig.json` 的 `paths` 提供；Tailwind CSS v4 時 `tailwind.config` 留空；`add` 接受網址；2026 年 7 月起預設底層是 Base UI，Radix 仍支援；2026 年 9 月起 `cn` 來自獨立套件。
- Magic UI：`magic-card` 只依賴 `motion`，從 `motion/react` 匯入，本身會處理減少動態效果。原始碼中外層的 `background` 寫在 `...style` 之後，傳入 `style` 也蓋不掉；內層固定有 `bg-background`。`number-ticker` 直接改寫 `textContent`，沒有上下滾動。授權是 MIT。
- Base UI：`Select` 傳入 `items` 才會顯示標籤，`null` 是有效的值；`Dialog` 可用 `open` 與 `onOpenChange` 控制；`finalFocus` 可以是函式，回傳元素就聚焦它，回傳 `true` 是預設行為，取消關閉時也會呼叫。
- `canvas-confetti` 沒有附型別，要另外安裝 `@types/canvas-confetti`。
- `@dnd-kit/core`：放下的終點用 `getTransformAgnosticClientRect` 量測，會扣除元素自己的 `transform`；只傳 `duration` 與 `easing` 時，其他放下動畫的預設值不變，動畫期間原位的卡片是隱藏的；`DragOverlay` 必須一直掛著；`dropAnimation` 接受 `duration`、`easing` 或 `null`；`PointerSensor` 的 `distance`；`pointerWithin` 只在指標位於欄位內時才算碰到。
- `canvas-confetti`：`origin` 是 0 到 1 的比例；`disableForReducedMotion` 預設是 `false`，要自己打開。

審查後補充查證（MDN、Playwright 文件）：

- `frame-ancestors 'none'` 禁止任何網頁嵌入，效果類似 `X-Frame-Options: DENY`；不會回退到 `default-src`，也不能用 `<meta>` 設定；各瀏覽器自 2018 年 1 月起都支援。
- Playwright 的 `page.route()` 搭配 `route.abort()` 可讓指定網址的請求失敗，`page.unroute()` 可恢復。

沿用先前已查證並通過審查的結果：

- `node:sqlite`（Node.js 24）是 Release candidate（1.2），不需要旗標。`DatabaseSync` 預設啟用外鍵；`get()` 查無資料時回傳 `undefined`；傳入 SQL 沒有的具名參數會丟出例外。
- `response.writeHead()` 回傳自己，可以接 `.end()`。port 被占用且沒有監聽 `error` 時，會印出 stack trace 並結束程式。
- 瀏覽器判斷 `Content-Type` 是否免 preflight 時，只看 MIME type，忽略參數（MDN）。
- `ON DELETE SET NULL`（SQLite 文件）、`rel="icon"` 與 `/favicon.ico` 的關係（HTML 標準）。

未查證，由 `code` 關實作時確認：

- 沒有實際建置過，`dist/` 是否剛好三個檔案以驗收指令確認。
- 複製進來的元件在 TypeScript 7 的 `strict` 下是否沒有型別錯誤。有錯就修正該元件的型別。
- shadcn CLI 在 `tsconfig.json` 沒有 `baseUrl` 時，是否把檔案放進 `web/components/ui/`。文件只說讀取 `paths`；放錯位置就移到正確的位置。
- 放下動畫與 Motion 的 `layout` 同時作用是否順暢。依原始碼判斷不會互相干擾，沒有實際執行過。

## 會改的檔案

| 檔案 | 變更 | 關卡 |
|---|---|---|
| `test/todos.test.js`、`test/projects.test.js` | 補上三個還沒有測試的 Scenario：「新增待辦時忽略 id 和 overdue 與未知欄位」、「修改待辦時忽略 overdue 與未知欄位」、「新增與修改專案時忽略 id 與未知欄位」 | `test` |
| `test/local-server.test.js` | 補上「看板頁面的回應標頭禁止任何網頁嵌入」 | `test` |
| `src/app.js`、`src/server.js` | 新增 | `code` |
| `index.html`、`vite.config.js`、`components.json`、`tsconfig.json` | 新增 | `code` |
| `web/` | 新增，內容見「前端結構」 | `code` |
| `package.json`、`package-lock.json` | 加上套件與 `build`、`prestart`、`start`、`pretest` | `code` |
| `.gitignore` | 加上 `dist/`、`.tmp/` | `code` |
| `README.md` | 新增 | `code` |

除了 `test/local-server.test.js`，上表都已完成。審查後這一輪，`test` 只改 `test/local-server.test.js`，`code` 只改 `src/app.js`（標頭）、`web/app.tsx`、`web/board.tsx`、`web/index.css`。

`src/overdue.js`、`test/overdue.test.js` 不變。`.codex/config.toml` 的兩個網域是 PM 已加入的。

## 新增的套件與要連線的網域

版本是 2026-12-30 在 npm registry 查到的最新版，安裝時用這些版本並寫進 `package-lock.json`。

### 會進到瀏覽器（`dependencies`）

| 套件 | 授權 | 用途與選擇理由 |
|---|---|---|
| `react`、`react-dom` 19.3.1 | MIT | 使用者指定 |
| `motion` 15.0.3 | MIT | 使用者指定。移動、進出場、打勾動畫 |
| `@base-ui/react` 1.10.0 | MIT | shadcn/ui 目前預設的底層，負責視窗與選單的焦點和鍵盤操作。另一個選項是 Radix，功能相同，沒有理由偏離預設 |
| `cn` 0.5.2 | MIT | shadcn/ui 元件合併樣式名稱用，元件會直接匯入 |
| `class-variance-authority` 0.7.1 | Apache-2.0 | shadcn/ui 的 `button` 會用到 |
| `lucide-react` 1.97.0 | ISC | shadcn/ui 預設的圖示 |
| `@dnd-kit/core` 6.3.1 | MIT | 拖曳，理由見下表 |
| `canvas-confetti` 1.9.4 | ISC | 彩帶。Magic UI 的 `confetti` 就是包裝它；這裡只需要一次函式呼叫，直接用比較少程式 |

### 只在建置時用（`devDependencies`）

| 套件 | 授權 | 用途 |
|---|---|---|
| `vite` 8.4.6、`@vitejs/plugin-react` 6.4.0 | MIT | 使用者指定的建置工具與它的 React 外掛 |
| `tailwindcss`、`@tailwindcss/vite` 4.3.5 | MIT | shadcn/ui 與 Magic UI 的樣式都用它寫成 |
| `tw-animate-css` 1.5.0 | MIT | shadcn/ui 視窗與選單的開關動畫 |
| `shadcn` 4.24.1 | MIT | 加入元件的 CLI，建置時也需要它的 `shadcn/tailwind.css` |
| `typescript` 7.1.2 | Apache-2.0 | 檢查 `web/` 的型別 |
| `@types/react` 19.3.4、`@types/react-dom` 19.3.0 | MIT | React 的型別，React 本身沒有附 |
| `@types/canvas-confetti` 1.9.0 | MIT | `canvas-confetti` 的型別 |

不需要 `@types/node`，因為 `vite.config.js` 維持 JavaScript。

沿用 `date-fns@4.4.0` 與 `@fission-ai/openspec@2.5.0`。

### 需要選擇的技術

| 項目 | 選擇 | 理由 | 沒選的 |
|---|---|---|---|
| 前端語言 | TypeScript | 使用者指定，兩個元件庫的原始碼也是 TypeScript | JavaScript：先前的提案，已被取代 |
| 滾動數字 | 自己寫 | 約 20 行，只差 1 時也會滾動 | Magic UI 的 `NumberTicker`：只差 1 時是直接換字 |
| 樣式 | Tailwind CSS v4 | 指定的兩個元件庫都依賴它 | 純 CSS：等於要重寫元件的樣式 |
| 拖曳 | `@dnd-kit/core` | 有跟著指標的複本與放下動畫，也支援自動捲動，剛好對應「傾斜浮起、彈回定位」 | 原生 Drag and Drop：拖曳中的影像無法做動畫。Motion 的 `drag`：官方文件說明沒有放置區功能。`@dnd-kit/react` 0.5.4：dnd-kit 的新版，仍是 0.x，API 可能再變 |
| 背景與逾期光暈 | 自己寫 CSS | 幾行就夠，而且容易配合減少動態效果 | Magic UI 的背景元件：多為格線與粒子，不是流動的光 |

`@dnd-kit/core` 的代價：官方文件已把它列為舊版（legacy），之後可能要遷移到 `@dnd-kit/react`。拖曳只集中在 `web/board.tsx` 與 `web/card.tsx`，遷移範圍小。

### 網域

- `registry.npmjs.org`：安裝套件。
- `ui.shadcn.com`、`magicui.design`：只在 `code` 關下載元件時使用，使用者已同意。
- 執行時不連外部網路，畫面不使用 CDN 或外部字型。

## 驗收指令

在 worktree 根目錄執行。Windows（PowerShell）與 macOS（zsh）的指令相同，只有 Windows 的 Codex 沙箱要把 `npm`、`npx` 換成 `npm.cmd`、`npx.cmd`。

### 自動檢查（code 與 PM）

```text
node --version
npm ci --cache .npm-cache
npm ls --depth=0
npm run spec:check
npm test
node -p "fs.readdirSync('dist', { recursive: true }).sort().join()"
git status --short --untracked-files=all
```

- `node --version` 為 `v24.x`。
- `npm ls --depth=0` 只列出「新增的套件」兩張表與沿用的兩個套件，沒有錯誤。
- `npm run spec:check` 與 `npm test` 的結束代碼為 0，`npm test` 顯示 `fail 0`，且包含原有的 `overdue` 測試。`npm test` 會先建置，所以也代表 `tsc` 沒有型別錯誤。Vite 提示檔案超過 500 kB 可以忽略，因為只從本機載入。
- `dist` 的內容剛好是 `app.js,index.html,style.css`。
- `git status` 只有「會改的檔案」、`openspec/changes/todo-app/`、`docs/plans/todo-app.md` 與 `.codex/config.toml`，沒有 `dist/`。

### 瀏覽器驗收（PM）

先清掉舊的驗收資料，再用獨立的資料檔啟動，逐項驗收 `[UI]` 的 Scenario：

```text
node -e "fs.rmSync('.tmp', { recursive: true, force: true })"
npm run build
node src/server.js .tmp/acceptance.db
```

- 啟動後確認 `.tmp/acceptance.db` 存在。`.tmp` 剛被刪除，所以這就驗證了「資料夾不存在時自動建立」。
- 「從區域網路位址無法連線」用這個指令取得 IP：

  ```text
  node -p "Object.values(os.networkInterfaces()).flat().find(i => i.family === 'IPv4' && i.internal === false)?.address"
  ```

- 「執行 npm start 後可在本機網址開啟看板」要先刪除 `dist/`。它會用到真實的資料檔，只確認畫面與終端機訊息，不要新增或修改資料。
- 動態效果用連續截圖比對動作的中間狀態，例如拖曳中不放開、勾選後 200 ms、放下後 100 ms。
- 淺色系統與減少動態效果，用 Playwright 的 `page.emulateMedia({ colorScheme: 'light' })` 與 `page.emulateMedia({ reducedMotion: 'reduce' })`。
- 重新取得資料失敗，用 Playwright 的 `page.route('**/api/data*', route => route.abort())` 模擬，用 `page.unroute('**/api/data*')` 恢復。這時 console 會有請求失敗的訊息，不算違反「正常操作時 console 沒有錯誤」。
- 自動測試不經過 `src/server.js`，所以另外確認實際收到的標頭是 `frame-ancestors 'none'`，再從其他本機網址（例如 `http://localhost:5099`）的 `iframe` 載入看板，確認瀏覽器拒絕顯示：

  ```text
  node -e "fetch('http://127.0.0.1:4870').then(r => console.log(r.headers.get('content-security-policy')))"
  ```

- 每欄底部沒有「新增卡片」按鈕。
- 動畫是否順暢、好看無法自動判斷，最後請使用者親自看一次。
- 回報要寫明實際執行的平台與未驗證的平台；另一個平台未驗證不阻擋 commit。

## 待確認

沒有必須先回答的問題。以下是改用 TypeScript 與這次修正才出現的選擇，請 PM 在使用者看規格時逐項確認：

1. 新增四個只在開發時用的套件：`typescript`、`@types/react`、`@types/react-dom`、`@types/canvas-confetti`。
2. 建置時先檢查型別，所以前端有型別錯誤時，`npm start` 與 `npm test` 會直接停止。
3. 滾動數字自己寫，不用 Magic UI 的元件，因為它在只差 1 筆時看不到滾動。Magic UI 只剩 `MagicCard`，而且要修改才能半透明。
4. 控制項因刪除或篩選而消失時，鍵盤焦點移到「新增待辦」按鈕。
5. 修改成功但重新取得資料失敗時，頁面上方的錯誤除了原因，也說明修改已成功並請使用者重新整理。

使用者已同意、不必再問：Tailwind CSS v4、Base UI、`@dnd-kit/core`、`canvas-confetti`、`npm start` 每次先建置、勾選與拖曳到「完成」欄都噴彩帶而表單不噴、「減少動態效果」的範圍。

先前確認過的行為繼續沿用：刪除專案時保留待辦、只有看板、預設 P4、取消勾選回到「待辦」、資料位置與 port 4870。
