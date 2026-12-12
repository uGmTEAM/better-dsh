# Changelog

## 1.0.1 work copy — attachment repair

### Added

- Global left-click effect at the pointer: small full-circle rings, four-point stars and a warm flash with lower opacity; the session-switch sweep band was removed. Reduced-motion is respected.
- Experimental self-service preset bundle (`@local/dsh-self-service-preset`): full access + approval never, effectively unbounded goals, `self_service_wait` token-free idle wait, and a stop file. It never auto-starts on first launch, interruption, resume or fork; a new human requirement is required, and a stop-file hit disarms the goal.
- `computer_steps`: run an ordered multi-step mouse/keyboard/UIA/wait/screenshot sequence in one call, with optional keep-open and stop-on-error behavior and per-step results.
- Turn undo: a pre-turn workspace snapshot and a "撤回本轮" button beside the latest user message copy action. It restores files, then opens a fork before that message; the original session is kept. Only the latest turn is retained.
- Whole-shell warm yellow identity-gate palette via `theme.overrideTokens`, with light and dark variants.
- Export now carries referenced image attachments under `attachments/` plus an `attachments` manifest in `session.json`.
- Import restores attachment objects into the local store and rewrites image references to the new refs.
- Legacy/old archives without attachment bytes: import probes the local store and replaces dangling images with `[image unavailable: ...]` text, preventing `DeepSeek Messages transport failed`.
- `better_health` now audits image references and reports missing attachments.
- App operation recipes: `app-operations/<App>.md` records short verified steps; the host prompt points agents at them, and package files include the directory. Sending/paying/deleting asks first when target or intent is unclear; recipes update only after success and confirmation.
- Exclusive mouse hook while `computer_start` is active: physical mouse movement/clicks/wheel are swallowed, injected DSH events pass, Ctrl+E still stops; `computer_stop` releases the hook. The prompt now requires releasing control before asking the user and prefers UIA/keyboard/batched actions.

## 1.0.1 — 2026-12-12

### Added

- Missing-capability prompt sections: `better-dsh.mail-missing` (build `bin/mail.exe`), `better-dsh.computer-disabled` (turn the setting back on), and `better-dsh.computer-conflict` (another `computerUse` provider is active).
- Mail tools are now registered only when `bin/mail.exe` exists; the public archive shows the build-guide prompt instead of broken tools.
- Computer tools are skipped while another `computerUse` provider owns the slot, preventing duplicate controllers.
- README section describing how the host injects these prompts and where to extend them.

## 1.0.0 — 2026-12-12

### Added

- Session zip export/import with optional workspace, import root, managed-session deletion and health scan.
- Startup splash with dense star field, colored 3/4 rings, typing `Hello World!` and loading dots.
- Bilibili tools: search, video, popular, comments, danmaku, cover, live, login, subtitle/download, comment/danmaku send.
- Mail bridge for IMAP/SMTP, Gmail API and Graph (agent tools only; `bin/mail.exe` optional in the public archive).
- Windows computer-use tools: temporary Millennium cursor, screenshot, slow-fast-slow mouse, keyboard, window list, title-bar drag, UIA tree/verify/click/set-value.
- Settings switch `computerEnabled` to register or hide the computer tools and release the `computerUse` provider slot.
- Cursor asset: BlueArchive-Cursors Millennium Edition `millennium_base.cur` (MIT).

### Changed

- Computer tool image-reading policy: confirm once, then proceed from UIA/window geometry; re-read only after a window move, interruption, target change or failure.
- Mouse movement uses smoothstep slow-fast-slow easing.

### Removed

- Experimental ba-click-fx WebGL integration and WPF click animation; the cursor is now the native Windows cursor.
- Unused overlay/click FX assets and routes.

### Known release blockers

- `mail-cli` upstream has no SPDX license file; `bin/mail.exe` is not part of the public archive until redistribution permission is confirmed.
- DSH/Electron web content (including DSH and QQ) is not exposed through UI Automation; image verification is still required there.
- Other computer-use providers must be disabled separately if they are already registered; this bundle claims the slot when loaded first and logs a warning otherwise.
