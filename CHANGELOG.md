## 1.4.0 - 2026-12-26

### Added

- Official DSH session-log export import: `session_sync_import` now recognizes official `session[.vN].jsonl` + `media/` archives. The root session is imported into a new independent workspace; subagent logs and generic file bodies are not expanded.
- Official DeepSeek chat export import: `deepseek_data-*.zip` (manifest v3 + chat index) is detected and delegated to the mounted official `deepseek-chat-import` route. It creates a new workspace and can return multiple `sessionIds`; the UI reports multi-session imports.
- Existing plugin `session.json` archives and legacy `.dshsync` files remain supported.
## 1.3.1 - 2026-12-25

### Fixed

- Timer follow-up reminders now use `createUserMessage` from `@deepseek-ai/dsh-llm`, so `agent.followup()` receives a complete user message with `role: 'user'` and no longer fails with `missing field role` during model requests.
- Added `@deepseek-ai/dsh-llm` to peer dependencies.
## 1.3.0 - 2026-12-25

### Added

- Agent timer tools: `agent_timer_set`, `agent_timer_status`, and `agent_timer_cancel`.
- Timers are session-scoped countdowns. Periodic reminders (default every 60 seconds) and an expiry reminder are delivered via `agent.followup()`, waking the agent with elapsed and remaining time.
- Added the `better-dsh.agent-timers` prompt section. Timers clear on agent/plugin reload or restart and do not grant any permission.
## 1.2.9 - 2026-12-25

### Added

- Added AssetStudio to the reverse-tool links, installation candidates, inventory, and `reverse_open` (`assetstudio`). This only registers the tool; it is not downloaded or installed automatically.
## 1.2.8 - 2026-12-24

### Changed

- Removed the embedded agent-directed comment headers from 32 commentable code/config files. Rules are no longer embedded as instructions to agents.
- Switched the project license from MIT to All rights reserved from this version onward: viewing and use of official unmodified releases are permitted; modification, copying, redistribution, and derivative works require prior written permission.
- Added `NOTICE`, `CONTRIBUTING.md`, and a README copyright/issue policy; change requests should go through GitHub Issues instead of direct code edits. Earlier releases through v1.2.7 remain under MIT.
## 1.2.5 - 2026-12-23

### Added

- Autonomous task contract: confirm objective, targets/accounts, allowed/forbidden actions, trigger/frequency, budgets, stop conditions, reporting and out-of-contract policy before starting. After confirmation execute at level 4 without per-step questions.
- `autonomy_status` reads the out-of-contract setting; settings UI adds `autonomyOutOfContract` with `low-risk` default, `allow`, and `forbid`.
- Session-only deferred backlog tools: `autonomy_defer`, `autonomy_pending`, `autonomy_resolve`. Completely undecidable work is parked, other work continues, and pending questions are asked when the session wakes.
- Bilibili upload: `bili_upload` using `@re3lab/bili-api` (GPL dependency), logged-in account required, private by default, verifies returned bvid; no live upload was performed because no account is logged in.
- All trigger types (manual, scheduled, polling, event) require their own explicit requirements/contract. Bilibili/website and GUI long-flow rules added; autonomous user actions allowed within contract.
- QQ red-dot autonomous reply is explicitly deferred to the session backlog.
## 1.2.4 - 2026-12-23

### Added

- Mail autonomy: after mail_accounts or a successful mail_doctor confirms a usable mailbox, the agent may read/search/organize/mark and send/reply/forward within an explicitly authorized autonomous task or active goal without asking for per-message confirmation. Non-autonomous requests remain limited to their explicit scope; ambiguous recipients/content/scope require a question.
- New `better-dsh.autonomy` prompt section for general autonomous operation: act within explicit scope, prefer reversible/read-only steps, ask on ambiguity or expansion, verify results, and report actual actions.
- If no mailbox is configured or authentication fails, the agent must say so and not claim access.
## 1.2.3 - 2026-12-23

### Changed

- Corrected the ambiguity rule: an explicit flag is not ambiguous. `shutdown -h` unambiguously requests hibernate; never ask shutdown-vs-hibernate again and never substitute `/s`. Ask only when the request omits the action, conflicts with itself, or leaves the target unclear.
- Added the same disambiguation distinction to the general Ask-when-unsure prompt.
## 1.2.2 - 2026-12-23

### Added

- Power-action prompt rule: never reinterpret shutdown/hibernate shorthand. On Windows /h/-h is hibernate, /s is shutdown; ambiguous requests must be clarified, and "after finishing" only authorizes the exact named power action.
- Window-visibility prompt rule: before the first coordinate input, after launching/restoring a window, or after it moves, compare the window's DWM rect with physical screen bounds and bring any off-screen part into view first.
## 1.2.1 - 2026-12-22

### Added

- Disk-space guard: `disk_space` returns free percentage per drive; agents check it before downloads, installs, builds and large files. Below 15% the agent must ask; Bilibili downloads and mail attachment downloads refuse until the user approves `allow_low_disk=true`.
- Reverse tools are not preinstalled or auto-downloaded; download only the tool needed by the current task, after checking disk space.
- Disk-space prompt section (`better-dsh.disk-space`) and tool documentation.

### Changed

- GitHub settings are now general configuration only (PAT and trigger). `github_upload` requires explicit repository, branch and content, plus releaseZip and releaseTag for release uploads; it no longer reads upload parameters from settings.
## 1.2.0 - 2026-12-22

### Added

- Built-in agent preset `wish` (闂傚倸鍊搁崐鎼佸磹瀹勬噴褰掑炊瑜忛弳锕傛煕椤垵浜濋柛娆忕箳閳ь剝顫夊ú鏍洪妸鈺傚剹闁糕剝銇滈埀顒佸笒椤繈鏁愰崨顒€顥氬┑掳鍊楁慨鐑藉磻濞戔懞鍥偨缁嬫寧鐎梺鐟板⒔缁垶宕戦幇鐗堢厾缁炬澘宕晶缁樹繆閼碱剙鍘存慨濠勭帛閹峰懘鎸婃径濠冨劒闂備礁鎽滄慨鐢稿礉濡ゅ懎鐒垫い鎺嶆祰婢规﹢鏌ｅΔ浣瑰磳妤犵偛鍟存慨鈧柕鍫濇娴滄鏌熼懝鐗堝涧缂佽尪鍋愬Σ鎰煥閸喓鍘介柟鍏肩暘閸娿倕顭囬幇顓犵闁告瑥顦辨晶顏堟偂閵堝鐓忓┑鐐靛亾閺夋椽鏌?, set as the default for new sessions. It carries the full wish-handling standard in its persona suffix. Other presets only run a lightweight wish detector that asks whether to switch mode or apply the wish standard.
- Protected reverse-engineering tools: `reverse_unlock`, `reverse_info`, `reverse_strings`, `reverse_decompile`, and `reverse_open`. A session unlocks once after the user provides the fixed disabled_protect password, confirms developer authorization, accepts the risk, and types 闂傚倸鍊搁崐鎼佸磹閹间礁纾瑰瀣捣閻棗銆掑锝呬壕濡ょ姷鍋涢ˇ鐢稿极閹剧粯鍋愰柛鎰紦閻㈠姊绘笟鈧褔鏁嶈箛娑樺窛妞ゆ牗绮岀敮顒勬⒒閸屾瑧顦﹂柟璇х節楠炴劙鎮滈懞銉モ偓鍧楁煥閺囩偛浜扮紓宥嗙墵閺岋繝宕堕埡浣圭€繛瀛樼矋缁捇鎮￠锕€鐐婇柕濠忕畱闂夊秴顪冮妶鍐ㄥ姢闁稿鍊濋獮? The plugin stores only the SHA-256 digest of the fixed password.
- `reverse_info` includes Detect It Easy when available and a built-in read-only PE header/section/entropy fallback; `reverse_decompile` uses ILSpyCmd (or dnSpy.Console); `reverse_open` targets ExeInfo PE, dnSpy, x64dbg/x32dbg, ILSpy, Resource Hacker, and HxD when installed.
- Reverse-tool install hints and per-session unlock state; tools are installed outside the plugin under `~/.dsh/tools/reverse` (override with `DSH_REVERSE_TOOLS`).

# Changelog

## 1.1.1 闂?work copy

### Added

- Ctrl+E interruption is reported explicitly to the agent as a user interruption; computer_steps no longer auto-restarts after a Ctrl+E stop.
- Automatic computer action recording: computer_start and computer_recording_start record mouse/keyboard/UIA/wait actions; app_operation_record{use_recording:true} saves the segment and can clear it after writing.
- Settings toggle `focusUiOnQuestion` (default on): ask_user_question brings the DeepSeek Harness window to the foreground so questions are visible over a game; implementation uses a host user-questions/request listener and focus-dsh-ui.ps1.
- Screen text monitor: `screen_text_watch` blocks while OCR watches for phrases and returns as soon as one appears; `self_service_wait` accepts `watch_text` and returns early with `interrupted:true`/matched phrases.
- Mouse input helper now settles 500 ms after moving to a target before click/drag/scroll and after the action, so callers no longer need separate wait steps for input registration.
- End-turn clicks are specified as: click once, wait 100 ms, click again; do not spend time verifying the click.
- Game-rule learning prompt: cross-check official documentation and third-party wikis/guides, record source/date, mark conflicts and confirm uncertain rules with the user. KARDS draft rules were added to app-operations/KARDS/notes.md.
- App operations are now stored per app in a folder: `app-operations/<App>/how-to.md` for procedures and `app-operations/<App>/notes.md` for rules/explanations. `app_operation_record` writes only how-to.md and keeps history under the app folder; per-app templates moved to `app-operations/<App>/templates/`.
- Native DSH CUA coexistence: when another provider owns `computerUse`, `coexistWithNativeCua` (default on) keeps `game_observe`, `screen_*`, and `observer_*` tools registered while Better DSH's `computer_*` tools remain disabled. The new toggle is available in Settings 闂?Better DSH.

## 1.1.0 闂?2026-12-19

### Added

- Global left-click effect at the pointer: small full-circle rings, four-point stars and a warm flash with lower opacity; the session-switch sweep band was removed. Reduced-motion is respected.
- Experimental self-service preset bundle (`@local/dsh-self-service-preset`): full access + approval never, effectively unbounded goals, `self_service_wait` token-free idle wait, and a stop file. It never auto-starts on first launch, interruption, resume or fork; a new human requirement is required, and a stop-file hit disarms the goal.
- App operation recipes now auto-record effective segments through `app_operation_record` (question only when unsure whether to record), prune screenshots/failed/no-op/duplicate actions, and keep version history. High-risk segments are recorded automatically too; only recording is automatic.
- Game perception tools `game_observe` and `screen_localize`: dHash state cache, OpenCV template localization, Windows OCR/Tesseract hooks; VLM image reads only when uncertain.
- Desktop observer boxes (`observer_box_add/remove/list/clear`, `observer_observe`): click-through topmost overlay, AI-set name at top-left, multi-box, TTL, optional template relocalization, fixed mode (`auto_relocate:false`), crop/state observation; screenshots hide the overlay.
- Window-relative observer anchors: `observer_box_add` accepts a `window` anchor (hwnd or process/title fallback, DWM-frame or client-area space); window moves follow Win32 geometry with no screenshot, `observer_observe{mode:"position"}` reports coordinates without an image, and resize uses template vision (`resize:"vision"`) or optional ratio/fixed behavior. Minimized windows hide their boxes. Full observer toolchain is injected into the session prompt.
- Card-game guidance and masked templates: templates accept `maskPath` (white = visible, black = ignored) for partially occluded cards; observer boxes carry masks for relocalization. The prompt defines a card fallback chain (rank/suit/cost/frame -> art template -> name OCR -> slot/deck context) and requires candidates/asking instead of guessing when a card has no name or is covered.
- Turn undo: a pre-turn workspace snapshot and a "闂傚倸鍊搁崐鎼佸磹閹间礁纾归柟闂寸绾剧懓顪冪€ｎ亜顒㈡い鎰Г閹便劌螣閹稿海銆愰梺缁樺笒閻忔岸濡甸崟顖氱鐎广儱鐗嗛崢锟犳⒑鐎圭姵顥夋い锔炬暬楠炲啫螖閳ь剟锝炲┑瀣垫晢闁告洦鍋勯崣濠囨⒒娴ｅ憡鎯堥柡鍫墰缁瑩骞掗弮鈧畷鍙夌節闂堟侗鍎忕紒鈧崘顔界厓闁告繂瀚弸銈嗕繆瀹割喖澧存慨濠呮缁辨帒螣鐠囪尪鏁块梻浣侯焾閿曘儳鎹㈤崼婵愬殨濠电姵鑹鹃悘鎶芥煙妫颁胶顦﹂柟顔藉灴閺岀喖鎳栭埡鍕婂鏌嶈閸撴瑧澹曢銏╂晩闁规壆澧楅埛鎴︽偣閸ャ劌绲绘い鎺嬪灲閺屻倛銇愰幒鏃傛毇闁芥ɑ绻傞湁闁稿繐鍚嬬紞鎴濐浖閸涘瓨鈷戦柛娑橈攻婢跺嫰鏌涢妸锕€顥嬬紒顔碱煼楠炲酣鎳為妷褍骞嶉梺璇插缁嬫帡鈥﹂崶鈺冧笉闁哄秲鍔庣粻楣冩煕椤愶絿绠橀柛鈺嬬稻閹? button beside the latest user message copy action. It restores files, then opens a fork before that message; the original session is kept. Only the latest turn is retained.
- Whole-shell warm yellow identity-gate palette via `theme.overrideTokens`, with light and dark variants.
- Export now carries referenced image attachments under `attachments/` plus an `attachments` manifest in `session.json`.
- Import restores attachment objects into the local store and rewrites image references to the new refs.
- Legacy/old archives without attachment bytes: import probes the local store and replaces dangling images with `[image unavailable: ...]` text, preventing `DeepSeek Messages transport failed`.
- `better_health` now audits image references and reports missing attachments.
- `computer_steps`: run an ordered multi-step mouse/keyboard/UIA/wait/screenshot sequence in one call, with optional keep-open and stop-on-error behavior and per-step results.
- Exclusive mouse hook while `computer_start` is active: physical mouse movement/clicks/wheel are swallowed, injected DSH events pass, Ctrl+E still stops; `computer_stop` releases the hook. The prompt now requires releasing control before asking the user and prefers UIA/keyboard/batched actions.

## 1.0.1 闂?2026-12-12

### Added

- Missing-capability prompt sections: `better-dsh.mail-missing` (build `bin/mail.exe`), `better-dsh.computer-disabled` (turn the setting back on), and `better-dsh.computer-conflict` (another `computerUse` provider is active).
- Mail tools are now registered only when `bin/mail.exe` exists; the public archive shows the build-guide prompt instead of broken tools.
- Computer tools are skipped while another `computerUse` provider owns the slot, preventing duplicate controllers.
- README section describing how the host injects these prompts and where to extend them.

## 1.0.0 闂?2026-12-12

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
