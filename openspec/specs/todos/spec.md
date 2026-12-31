# todos Specification

## Purpose

管理單人使用的待辦：新增、修改、刪除，並提供狀態、優先級、到期日與所屬專案。同時負責排序與逾期標示，讓看板只要照結果顯示，不必自己計算。

## Requirements

### Requirement: 新增待辦

系統 MUST 在收到有效的標題時新增一筆待辦，並回傳它的 id。標題 MUST 去除前後空白後儲存。省略的欄位 MUST 使用預設值：狀態 `todo`、優先級 4、沒有到期日、沒有專案。內容中的 `id`、`overdue` 與未知欄位 MUST 被忽略。

#### Scenario: 只填標題時使用預設值並去除標題前後空白

- **WHEN** 新增待辦，內容只有 `title` 為 `"  買牛奶  "`
- **THEN** 回傳 201 與新待辦的整數 `id`
- **AND** 之後讀到的該筆待辦，`title` 是 `買牛奶`、`status` 是 `todo`、`priority` 是 `4`、`dueDate` 是 `null`、`projectId` 是 `null`

#### Scenario: 新增待辦時可指定所有欄位

- **GIVEN** 已有一個專案
- **WHEN** 新增待辦，`title` 是 `寫報告`、`status` 是 `doing`、`priority` 是 `1`、`dueDate` 是 `9999-12-31`、`projectId` 是該專案的 id
- **THEN** 回傳 201，之後讀到的五個欄位與輸入相同

#### Scenario: 新增待辦時忽略 id 和 overdue 與未知欄位

- **WHEN** 新增待辦，`title` 是 `買牛奶`，另外帶有 `id` 為 `999`、`overdue` 為 `true`、`color` 為 `"red"`
- **THEN** 回傳 201，新待辦的 `id` 不是 `999`、`overdue` 是 `false`，而且讀到的內容沒有 `color`

### Requirement: 修改待辦

系統 MUST 只更新有傳入的欄位，其他欄位保持不變。標題 MUST 去除前後空白後儲存。要修改哪一筆 MUST 只由請求指定的 id 決定。內容中的 `id`、`overdue` 與未知欄位 MUST 被忽略。待辦不存在時 MUST 回傳 404。

#### Scenario: 修改標題時去除前後空白

- **WHEN** 修改一筆待辦，內容只有 `title` 為 `"  新標題  "`
- **THEN** 回傳 204，之後讀到的 `title` 是 `新標題`

#### Scenario: 只修改狀態時其他欄位不變

- **GIVEN** 一筆待辦的優先級是 2、到期日是 `9999-12-31`，並屬於某個專案
- **WHEN** 修改該待辦，內容只有 `status` 為 `done`
- **THEN** 回傳 204，之後讀到的 `status` 是 `done`，`title`、`priority`、`dueDate`、`projectId` 與修改前相同

#### Scenario: 可清除到期日並移出專案

- **GIVEN** 一筆待辦有到期日，並屬於某個專案
- **WHEN** 修改該待辦，`dueDate` 與 `projectId` 都是 `null`
- **THEN** 回傳 204，之後讀到的 `dueDate` 與 `projectId` 都是 `null`

#### Scenario: 修改內容帶有別筆待辦的 id 時只改指定的那一筆

- **GIVEN** 有甲、乙兩筆待辦
- **WHEN** 修改甲，內容的 `id` 是乙的 id，`title` 是 `新標題`
- **THEN** 回傳 204，甲的標題變成 `新標題` 且 id 不變，乙完全不變

#### Scenario: 修改待辦時忽略 overdue 與未知欄位

- **GIVEN** 一筆 `todo` 狀態、沒有到期日的待辦
- **WHEN** 修改該待辦，`status` 是 `doing`，另外帶有 `overdue` 為 `true`、`color` 為 `"red"`
- **THEN** 回傳 204，之後讀到的 `status` 是 `doing`、`overdue` 是 `false`，沒有 `color`，其他欄位與修改前相同

#### Scenario: 空的修改內容不改變待辦

- **WHEN** 修改一筆待辦，內容是空物件
- **THEN** 回傳 204，該待辦的所有欄位與修改前相同

### Requirement: 刪除待辦

系統 MUST 能刪除指定的待辦，待辦不存在時 MUST 回傳 404。刪除後的 id MUST NOT 給之後新增的待辦使用，避免沒更新的分頁改到別的待辦。

#### Scenario: 刪除後讀不到該待辦

- **GIVEN** 有甲、乙兩筆待辦
- **WHEN** 刪除甲
- **THEN** 回傳 204，之後只讀得到乙

#### Scenario: 修改或刪除不存在的待辦時回傳 404

- **GIVEN** 一筆待辦已被刪除
- **WHEN** 以有效內容修改它，或再次刪除它
- **THEN** 兩者都回傳 404

#### Scenario: 刪除最新的待辦後再新增會得到不同的 id

- **WHEN** 新增一筆待辦、刪除它，再新增另一筆
- **THEN** 第二筆的 id 與第一筆不同

### Requirement: 標示逾期的待辦

讀取待辦時，系統 MUST 為每一筆附上 `overdue`。狀態不是 `done`、有到期日，而且依 `overdue` 規格判斷為逾期時是 `true`，否則是 `false`。

#### Scenario: 未完成且到期日已過的待辦標示為逾期

- **WHEN** 兩筆待辦的到期日都是 `2000-01-01`，狀態分別是 `todo` 與 `doing`
- **THEN** 兩筆的 `overdue` 都是 `true`

#### Scenario: 逾期的待辦完成後不再標示逾期

- **GIVEN** 一筆待辦的到期日是 `2000-01-01`，`overdue` 是 `true`
- **WHEN** 把狀態改為 `done`
- **THEN** 之後讀到的 `overdue` 是 `false`

#### Scenario: 尚未到期或沒有到期日的待辦不算逾期

- **WHEN** 兩筆 `todo` 狀態的待辦，到期日分別是 `9999-12-31` 與 `null`
- **THEN** 兩筆的 `overdue` 都是 `false`

### Requirement: 排序待辦

系統 MUST 能依優先級或到期日排序，沒有指定或指定其他值時依優先級。依優先級時，同優先級的 MUST 再依到期日由早到晚排列；依到期日時，同一天的 MUST 再依優先級排列。沒有到期日的 MUST 排在有到期日的後面，仍然相同時依建立順序。

#### Scenario: 依優先級排序時同級的再依到期日排列

- **GIVEN** 依序建立七筆待辦：A 是 P4、`2030-01-01`；B 是 P3、沒有到期日；C 是 P1、`2030-02-01`；D 是 P1、`2030-01-01`；E 是 P1、沒有到期日；F 是 P1、`2030-01-01`；G 是 P2、`2029-01-01`
- **WHEN** 以 `priority` 排序讀取
- **THEN** 順序是 D、F、C、E、G、B、A

#### Scenario: 依到期日排序時同一天的再依優先級排列

- **GIVEN** 依序建立七筆待辦：A 是 P4、`2030-01-01`；B 是 P3、沒有到期日；C 是 P1、`2030-02-01`；D 是 P1、`2030-01-01`；E 是 P1、沒有到期日；F 是 P1、`2030-01-01`；G 是 P2、`2029-01-01`
- **WHEN** 以 `dueDate` 排序讀取
- **THEN** 順序是 G、D、F、A、C、E、B

#### Scenario: 未指定或無法辨識的排序方式視為依優先級

- **GIVEN** 先建立甲：P2、`2029-01-01`，再建立乙：P1、`2030-01-01`
- **WHEN** 不指定排序方式，或指定 `unknown`
- **THEN** 兩種情況都回傳 200，順序都是乙、甲

### Requirement: 拒絕無效的待辦內容

欄位無效時，系統 MUST 回傳 400，而且 MUST NOT 新增或改變任何資料。標題必須是去除空白後不為空的字串；狀態只能是 `todo`、`doing`、`done`；優先級只能是整數 1 到 4；到期日只能是 `null` 或 `overdue` 規格接受的日期；專案只能是 `null` 或已存在的專案 id。

#### Scenario: 新增時標題無效會被拒絕

- **WHEN** 新增待辦，`title` 是省略、`""`、`"   "`、`123` 或 `null`
- **THEN** 每一種都回傳 400，待辦數量不變

#### Scenario: 新增時狀態無效會被拒絕

- **WHEN** 新增標題有效的待辦，`status` 是 `"x"`、`""` 或 `null`
- **THEN** 每一種都回傳 400，待辦數量不變

#### Scenario: 新增時優先級無效會被拒絕

- **WHEN** 新增標題有效的待辦，`priority` 是數字 `0`、`5`、`1.5`、字串 `"1"` 或 `null`
- **THEN** 每一種都回傳 400，待辦數量不變

#### Scenario: 新增時到期日無效會被拒絕

- **WHEN** 新增標題有效的待辦，`dueDate` 是 `""`、`"2026-02-29"`、`"2026/01/15"` 或數字 `20260115`
- **THEN** 每一種都回傳 400，待辦數量不變

#### Scenario: 新增時專案無效會被拒絕

- **GIVEN** 只有一個專案
- **WHEN** 新增標題有效的待辦，`projectId` 是不存在的整數 id、該專案 id 的字串形式、`1.5` 或 `{}`
- **THEN** 每一種都回傳 400，待辦數量不變

#### Scenario: 修改時只要有一個欄位無效就完全不修改

- **WHEN** 修改一筆待辦，內容的 `title` 是有效的 `新標題`，另外帶有一個無效欄位：`status` 為 `"x"`、`priority` 為 `5`、`dueDate` 為 `"2026-02-29"` 或 `projectId` 為不存在的整數 id；以及內容只有 `title` 為 `"   "`
- **THEN** 每一種都回傳 400，該待辦的所有欄位與修改前相同
