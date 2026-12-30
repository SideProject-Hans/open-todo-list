# overdue Specification

## Purpose

Decides whether a todo is past its due date. It compares calendar days in the user's local time zone and ignores the time of day, so that lists, boards and other features share one overdue rule instead of each handling time zones and date formats.

## Requirements

### Requirement: Decide overdue by local calendar day

`isOverdue(dueDate, now)` MUST return `true` when the local calendar day of `now` is later than `dueDate`, and `false` otherwise. When `now` is omitted, it MUST use the current time.

#### Scenario: Overdue only from midnight on the day after the due date

- **GIVEN** `dueDate` is `2026-01-15` and the time zone is `Asia/Taipei`, `UTC` or `America/New_York`
- **WHEN** `now` is January 14 local time, or any time on January 15
- **THEN** it returns `false`
- **AND** it returns `true` when `now` is January 16 00:00 local time

#### Scenario: The same instant is overdue in Taipei but still the due date in New York

- **WHEN** `dueDate` is `2026-01-15` and `now` is `2026-01-15T17:00:00Z`
- **THEN** it returns `true` in `Asia/Taipei` and `false` in `America/New_York`

#### Scenario: The last day of the previous year is overdue after New Year

- **WHEN** `dueDate` is `2025-12-31` and `now` is January 1, 2026 local time
- **THEN** it returns `true`

#### Scenario: Uses the local date of today when now is omitted

- **WHEN** only `dueDate` is passed
- **THEN** `2000-01-01` returns `true` and `9999-12-31` returns `false`

#### Scenario: Overdue still starts the next day when Sao Paulo switches to daylight saving time at midnight

- **GIVEN** the time zone is `America/Sao_Paulo` and `dueDate` is `2018-11-04`, a day that has no 00:00
- **WHEN** `now` is November 4 12:00 local time
- **THEN** it returns `false`
- **AND** it returns `true` when `now` is November 5 00:00 local time

### Requirement: Accept only a valid due date

`dueDate` MUST be a string in `YYYY-MM-DD` format for a date that really exists; otherwise it MUST throw `RangeError`.

#### Scenario: A leap day is a valid due date

- **WHEN** `dueDate` is `2028-02-29` and `now` is the same day
- **THEN** it returns `false` and does not throw

#### Scenario: An invalid date or format throws RangeError

- **WHEN** `dueDate` is an empty string, `abc`, `2026-02-29`, `2026-13-01`, `2026-1-5`, `2026/01/15`, `2026-01-15T00:00:00`, or has an extra trailing space
- **THEN** it throws `RangeError`

#### Scenario: A non-string dueDate throws RangeError

- **WHEN** `dueDate` is `undefined`, `null`, a `Date` or another object
- **THEN** it throws `RangeError`

### Requirement: Accept only a valid current time

`now` MUST be a valid `Date` or a millisecond timestamp; otherwise it MUST throw `RangeError`.

#### Scenario: An invalid now throws RangeError

- **WHEN** `now` is an Invalid Date, a string or `null`
- **THEN** it throws `RangeError`

#### Scenario: now accepts a millisecond timestamp

- **WHEN** `dueDate` is `2026-01-15` and `now` is the millisecond timestamp of January 16 local time
- **THEN** it returns `true`

#### Scenario: Dates still compare correctly when now has a five-digit or BC year

- **WHEN** the year of `now` is 10000 or -2026 (2027 BC)
- **THEN** it compares by actual date order: the first is later than `9999-12-31` and the second is earlier than `2026-01-15`
