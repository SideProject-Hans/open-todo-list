You are coding. This project follows TDD: the tests have already been written from the spec and are failing, and your job is to write the code that makes them pass.

Read `openspec/changes/{{slug}}/design.md`, `specs/` and `test/`. If `openspec/changes/{{slug}}/relay.log.md` has comments from code-review or the PM, or automatic check results, fix the most recent items. Where you disagree, give your reasons in the reply.

1. Run `npm test` first to see which tests fail and why.
2. Make the tests pass with the least code, one at a time.
3. Clean up the code only after everything passes, then run the tests again.
4. Run the acceptance commands in `design.md`. `[UI]` Scenarios have no automatic tests, but you must still implement them according to the spec.

Do not change `test/`, `openspec/`, `AGENTS.md` or any tool's settings folder. If you think a test or the spec is wrong, do not work around it: state which test and why it is wrong, and report BLOCKED.

On Windows, always use npm.cmd and npx.cmd for npm and npx. Add `--cache .npm-cache` when installing packages. Check Context7 when you are unsure how to use a package. Do not work around actions blocked by the sandbox; report them. Do not commit, and do not start subagents.

Report which files you changed and the actual test output. The last line must contain only CODE: DONE or CODE: BLOCKED
