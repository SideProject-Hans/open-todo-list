# overdue Specification

## Purpose

判斷一筆待辦是否已經超過到期日。以使用者本地時區的日曆日為準，不看時間，讓清單、看板等功能使用同一套逾期規則，不必各自處理時區與日期格式。

## Requirements

### Requirement: 以本地日曆日判斷逾期

`isOverdue(dueDate, now)` MUST 在 `now` 的本地日曆日晚於 `dueDate` 時回傳 `true`，否則回傳 `false`。省略 `now` 時 MUST 使用目前時間。

#### Scenario: 到期日隔天零時才算逾期

- **GIVEN** `dueDate` 是 `2026-01-15`，時區是 `Asia/Taipei`、`UTC` 或 `America/New_York`
- **WHEN** `now` 是本地時間 1 月 14 日，或 1 月 15 日的任何時刻
- **THEN** 回傳 `false`
- **AND** `now` 是本地時間 1 月 16 日 00:00 時回傳 `true`

#### Scenario: 同一時刻在台北已逾期，在紐約仍是到期日

- **WHEN** `dueDate` 是 `2026-01-15`，`now` 是 `2026-01-15T17:00:00Z`
- **THEN** 在 `Asia/Taipei` 回傳 `true`，在 `America/New_York` 回傳 `false`

#### Scenario: 跨年後前一年的最後一天已逾期

- **WHEN** `dueDate` 是 `2025-12-31`，`now` 是本地時間 2026 年 1 月 1 日
- **THEN** 回傳 `true`

#### Scenario: 省略 now 時使用今天的本地日期

- **WHEN** 只傳入 `dueDate`
- **THEN** `2000-01-01` 回傳 `true`，`9999-12-31` 回傳 `false`

#### Scenario: 聖保羅午夜切換日光節約時間時仍以隔天為逾期起點

- **GIVEN** 時區是 `America/Sao_Paulo`，`dueDate` 是 `2018-11-04`，當天沒有 00:00
- **WHEN** `now` 是本地時間 11 月 4 日 12:00
- **THEN** 回傳 `false`
- **AND** `now` 是本地時間 11 月 5 日 00:00 時回傳 `true`

### Requirement: 只接受有效的到期日

`dueDate` MUST 是格式為 `YYYY-MM-DD` 而且實際存在的日期字串，否則 MUST 丟出 `RangeError`。

#### Scenario: 閏日可作為到期日

- **WHEN** `dueDate` 是 `2028-02-29`，`now` 是同一天
- **THEN** 回傳 `false`，不丟出例外

#### Scenario: 無效的日期或格式會拋出 RangeError

- **WHEN** `dueDate` 是空字串、`abc`、`2026-02-29`、`2026-13-01`、`2026-1-5`、`2026/01/15`、`2026-01-15T00:00:00`，或結尾多一個空白
- **THEN** 丟出 `RangeError`

#### Scenario: 非字串的 dueDate 會拋出 RangeError

- **WHEN** `dueDate` 是 `undefined`、`null`、`Date` 或其他物件
- **THEN** 丟出 `RangeError`

### Requirement: 只接受有效的目前時間

`now` MUST 是有效的 `Date` 或毫秒時間戳記，否則 MUST 丟出 `RangeError`。

#### Scenario: 無效的 now 會拋出 RangeError

- **WHEN** `now` 是 Invalid Date、字串或 `null`
- **THEN** 丟出 `RangeError`

#### Scenario: now 可使用毫秒時間戳記

- **WHEN** `dueDate` 是 `2026-01-15`，`now` 是本地時間 1 月 16 日的毫秒時間戳記
- **THEN** 回傳 `true`

#### Scenario: now 為五位數年份或西元前仍能比較日期

- **WHEN** `now` 的年份是 10000 或 -2026（西元前 2027 年）
- **THEN** 以實際的日期先後判斷，分別視為晚於 `9999-12-31` 與早於 `2026-01-15`
