# 共用規則

Claude Code、Codex、Antigravity 都會讀這份檔案。

- 使用繁體中文（zh-TW）溝通；程式碼識別字與技術名詞保留原文。
- 你的角色與範圍以啟動時的指示為準，只做被指派的事。
- SDD：系統行為以 `openspec/specs/` 為準。要改變行為，先在 `openspec/changes/` 改規格，再改程式。
- TDD：先有依規格寫好、而且會失敗的測試，才寫實作。
- 只有 PM 可以 commit。push、開 PR、合併都需要使用者同意。
- 回報測試結果時附上實際輸出；沒跑就說沒跑。
