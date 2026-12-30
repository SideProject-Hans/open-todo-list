# Shared rules

Claude Code, Codex and Antigravity all read this file.

- Communicate in Traditional Chinese (zh-TW). Keep code identifiers and technical terms in their original form.
- Your role and scope are set by the instructions you were started with. Do only what you are assigned.
- SDD: `openspec/specs/` is the source of truth for system behavior. To change behavior, change the spec in `openspec/changes/` first, then the code.
- TDD: write the implementation only after there are tests that follow the spec and fail.
- Only the PM may commit. Pushing, opening a PR and merging all need the user's approval.
- Include the actual output when you report test results. If you did not run them, say so.
