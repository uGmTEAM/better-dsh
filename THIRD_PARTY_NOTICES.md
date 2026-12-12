# Third-party notices

## BlueArchive-Cursors — Millennium Edition

- Source: https://github.com/makipom/BlueArchive-Cursors
- Release used: `millennium-1.3` (`Millennium Edition/millennium_base.cur`)
- License: MIT (repository license metadata). See the upstream repository for the copyright notice.
- Included file: `millennium_base.cur`, used only while `computer_start` is active.

## DSH plugin SDK packages

- `@deepseek-ai/schemastery`, `@deepseek-ai/dsh-session`, `@deepseek-ai/dsh-session-persistence`, `@deepseek-ai/dsh-tools`, and the DSH client UI packages are MIT-licensed DeepSeek Harness packages used as peer dependencies.

## mail-cli

- Source: https://github.com/uGmTEAM/mail-cli
- The upstream repository has no detected SPDX license file. `bin/mail.exe` was built locally from that source for this working copy.
- **Not included in the public release archive unless the upstream author grants redistribution permission.** Users who need mail tools can build the binary locally:
  - Go 1.22+; `CGO_ENABLED=0 go build -o bin/mail.exe .`
  - The rest of the plugin works without `bin/mail.exe`; `mail_*` tools report a missing-binary error.

## Former animation dependency

`ba-click-fx` was evaluated during development and has been removed. No `ba-click-fx` code or assets are part of this release.
