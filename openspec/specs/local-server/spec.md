# local-server Specification

## Purpose

在使用者自己的電腦上提供看板頁面與資料存取，資料存成本機檔案。因為沒有帳號，它也負責確保只有本機的看板能讀寫資料，區域網路與其他網站都不行。

## Requirements

### Requirement: 啟動本機看板

安裝套件後只需執行 `npm start`，系統 MUST 在 `http://127.0.0.1:4870` 提供與目前程式碼一致的看板，並在終端機顯示網址與資料檔位置。沒有指定資料檔時 MUST 使用家目錄的 `.open-todo-list/todos.db`，資料夾不存在時 MUST 自動建立。

#### Scenario: [UI] 執行 npm start 後可在本機網址開啟看板

- **WHEN** 在剛執行完 `npm ci`、沒有建置過的資料夾執行 `npm start`，再用瀏覽器開啟 `http://127.0.0.1:4870`
- **THEN** 頁面顯示「待辦」、「進行中」、「完成」三欄
- **AND** 終端機顯示的網址是 `http://127.0.0.1:4870`，資料檔是家目錄下的 `.open-todo-list/todos.db`，而且該檔案存在

### Requirement: 資料保存在本機檔案

系統 MUST 把所有待辦與專案存在資料檔內，重新啟動或清除瀏覽器資料都 MUST NOT 遺失。

#### Scenario: 用同一個資料檔重新啟動後資料都還在

- **GIVEN** 使用一個新的資料檔，新增一個專案，以及屬於該專案的一筆待辦
- **WHEN** 關閉資料檔，再用同一個檔案重新啟動
- **THEN** 讀到的專案與待辦和關閉前完全相同

#### Scenario: [UI] 清除瀏覽器資料並重開 server 後看板內容不變

- **GIVEN** 看板上已有專案與待辦
- **WHEN** 清除該網站的瀏覽器資料、停止 server，再以同一個資料檔啟動並開啟看板
- **THEN** 看板顯示與先前相同的專案與待辦，選擇的專案與排序回到「全部」與依優先級

### Requirement: 只提供看板需要的檔案

系統 MUST 提供看板的頁面、程式與樣式，MUST NOT 提供專案內的其他檔案。

#### Scenario: 可取得看板的頁面與程式和樣式

- **WHEN** 分別讀取 `/`、`/app.js`、`/style.css`
- **THEN** 都回傳 200 與不為空的內容
- **AND** `Content-Type` 分別是 `text/html; charset=utf-8`、`text/javascript; charset=utf-8`、`text/css; charset=utf-8`

#### Scenario: 讀取看板以外的檔案時回傳 404

- **WHEN** 讀取 `/package.json`、`/src/app.js`、`/../package.json` 或 `/..%2fpackage.json`
- **THEN** 都回傳 404

### Requirement: 只接受本機的請求

系統 MUST 只接受從本機連線，而且網址主機名稱是 `127.0.0.1` 或 `localhost` 的請求，其他主機名稱 MUST 回傳 403 且不處理。回應 MUST NOT 允許其他網站跨來源讀取。

#### Scenario: 用 127.0.0.1 或 localhost 都能讀取資料

- **WHEN** 分別以主機名稱 `127.0.0.1` 與 `localhost` 讀取資料
- **THEN** 都回傳 200

#### Scenario: 其他主機名稱的請求回傳 403 且資料不變

- **WHEN** 以主機名稱 `evil.example` 讀取頁面 `/`、讀取資料，以及用有效內容新增待辦
- **THEN** 都回傳 403，沒有新增待辦

#### Scenario: 回應不允許其他網站跨來源存取

- **WHEN** 帶有 `Origin: http://evil.example` 的請求讀取資料，或以 `OPTIONS` 詢問能否新增待辦
- **THEN** 回應都沒有 `Access-Control-Allow-Origin` 標頭，`OPTIONS` 回傳 404

#### Scenario: [UI] 從區域網路位址無法連線

- **WHEN** server 執行中，用瀏覽器開啟 `http://<本機的區域網路 IP>:4870`
- **THEN** 瀏覽器顯示無法連線，而不是收到任何回應（包含 403）

### Requirement: 看板不能被其他網頁嵌入

看板頁面 MUST NOT 被任何其他網頁嵌入，包含同一台電腦上的其他網頁，否則其他網頁可以誘導使用者點擊看板而改到資料。頁面的回應 MUST 以標頭要求瀏覽器拒絕嵌入，MUST NOT 依賴瀏覽器對本機位址的其他限制。

#### Scenario: 看板頁面的回應標頭禁止任何網頁嵌入

- **WHEN** 分別以主機名稱 `127.0.0.1` 與 `localhost` 讀取頁面 `/`
- **THEN** 都回傳 200，而且 `Content-Security-Policy` 標頭的值是 `frame-ancestors 'none'`

### Requirement: 只接受 JSON 物件

新增與修改的內容 MUST 是 JSON 物件。媒體類型不是 `application/json` 時 MUST 回傳 415；JSON 格式錯誤或內容不是物件時 MUST 回傳 400。這些情況都 MUST NOT 改變資料。媒體類型 MUST 只看 `Content-Type` 第一個分號前的部分，後面的參數不影響結果，否則其他網站可以用 `text/plain; application/json` 繞過瀏覽器的跨來源檢查。

#### Scenario: 媒體類型不是 JSON 時回傳 415 且資料不變

- **WHEN** 新增、修改待辦或專案，內容本身有效，但 `Content-Type` 是 `text/plain`、`text/plain; application/json`、`application/x-www-form-urlencoded`、空字串，或完全沒有這個標頭
- **THEN** 都回傳 415，所有資料不變

#### Scenario: 媒體類型是 JSON 且帶有參數時正常處理

- **WHEN** 以 `Content-Type` 為 `application/json; charset=utf-8` 新增標題為 `買牛奶` 的待辦
- **THEN** 回傳 201，之後讀得到標題為 `買牛奶` 的待辦

#### Scenario: JSON 格式錯誤時回傳 400 且資料不變

- **WHEN** 新增、修改待辦或專案，`Content-Type` 是 `application/json`，內容是 `{` 或空的
- **THEN** 都回傳 400，所有資料不變

#### Scenario: JSON 內容不是物件時回傳 400 且資料不變

- **WHEN** 新增、修改待辦或專案，內容是 `null`、`[]`、`123` 或 `"x"`
- **THEN** 都回傳 400，所有資料不變

### Requirement: 一致的錯誤回應

所有錯誤回應 MUST 是 JSON 物件，其中 `error` 是不為空的說明文字。不存在的路徑、不支援的方法與無效的 id MUST 回傳 404；無法預期的錯誤 MUST 回傳 500。

#### Scenario: 每一種錯誤都附上說明文字

- **WHEN** 分別觸發 400（空白標題）、403（主機名稱 `evil.example`）、404（刪除不存在的待辦）、415（`text/plain`）
- **THEN** 每個回應的內容都是 JSON 物件，`error` 是不為空的字串

#### Scenario: 不存在的路徑或不支援的方法回傳 404

- **WHEN** 送出 `GET /api/unknown`、`GET /api/todos`、`PUT /api/todos/1` 或 `DELETE /api/todos/abc`
- **THEN** 都回傳 404

#### Scenario: 資料檔無法使用時回傳 500

- **GIVEN** 啟動後資料庫連線已被關閉
- **WHEN** 讀取資料
- **THEN** 回傳 500，內容是 JSON 物件，`error` 是不為空的字串
