## 1.11.5 - 2026-12-31

### Added

- `github_upload` now returns `mitReplaced` and `licenseNotice`: a normal release reports that MIT was replaced by the uGmTEAM Custom Source License 1.0, and the agent prompt requires it to tell the user.
- Added `nochangemit` boolean parameter: when the user explicitly asks to keep/not change MIT, passing `nochangemit=true` skips custom-license injection and returns `mitReplaced=false`. The behavior is documented in the GitHub upload prompt and tool description.

## 1.11.4 - 2026-12-31

### Changed

- Every release uploaded by the plugin now attaches the bilingual uGmTEAM Custom Source License 1.0 (English and Simplified Chinese) as separate release assets and places both files in the release zip. The license is a custom source-available license with restrictions (including no commercial use, no AI training, no use by Anthropic/Claude parties, share-alike, no sublicensing and a separate-authorization exception); it is not MIT or OSI-approved open source.

## 1.11.3 - 2026-12-31

### Fixed

- Chinese-thinking prompt is now remembered for the whole session once a user explicitly requests it. The prompt detects explicit requests in user messages (and in existing session history after reload), then adds a strong, continuously active reminder so the agent does not switch back to English after a few steps or after tool calls/compaction.

## 1.11.2 - 2026-12-31

### Added

- System prompt section `better-dsh.thinking-language`: when the user explicitly requests it, always think in Chinese.

## 1.11.1 - 2026-12-28

### Changed

- Vendor authorization notices are now an experimental, locked feature: disabled by default via `experimentalReverseVendorNotice`; the tool and its prompt are not registered unless the flag is enabled, and the feature is not documented in README.

## 1.11.0 - 2026-12-28

### Changed

- `reverse_vendor_notice_send`: replaces the draft-only tool. It sends one fixed-format authorization inquiry directly through the configured default mailbox as From and Bcc, choosing securityEmail first else supportEmail. No .eml draft is written.
- Mail configuration now lives in `<plugin>/mail/` instead of `~/.dsh/session-sync/mail/`, so the mailbox configuration moves with the plugin folder. `mail/` is git-ignored and excluded from the public source allowlist.

## 1.10.0 - 2026-12-28

### Added

- `reverse_vendor_notice_draft`: when reverse engineering identifies well-known commercial software, the agent can locate the vendor's official security contact (fallback support) and generate a `.eml` authorization-inquiry draft. The draft is never sent automatically and does not block reverse work.
- Draft metadata: software, version, SHA-256, public-IP province/state (GeoIP), vendor security/support recipient priority, configured default mailbox as both From and Bcc. Local paths and accusations are excluded. One draft per vendor per session.
- Reverse-engineering prompt guidance to create the draft only after identifying known commercial software.

## 1.9.1 - 2026-12-28

### Fixed

- Client plugin no longer disappears when the right-sidebar services are not injected: group tab and row-action services use optional `ctx.get()` lookup, and every new group UI registration is guarded. Group panel registration no longer aborts the whole Better DSH client plugin.

## 1.9.0 - 2026-12-27

### Added

- Group messages now default to a background inbox queue: no user-role messages are injected unless `wake=true` is explicit. Members see unread counts in their prompt and read with `session_group action=inbox`.
- Right-sidebar group panel opened from each session row; it lists groups, members, shared workspace, task board and recent messages, with create/join/leave/delete/send/task/open-workspace actions. Client changes require a page refresh.
- Host `/api/session-groups` route backing the panel. Group workspace opening is available from the panel.

## 1.8.0 - 2026-12-27

### Added

- Multi-session groups: explicit create/join/leave/list, labelled bidirectional messages (sender agent + sessionId), inbox/history, and access to another member's recent conversation context.
- Group shared workspace and shared task board; existing session working directories are unchanged.
- Group lead orchestration: `session_group_spawn` creates a child session in the group workspace, joins it as a child, assigns a task, and wakes it.
- Group messages can wake idle target sessions through follow-up delivery; `wake=false` leaves them in the inbox. Message loops are discouraged in the group prompt.

## 1.7.0 - 2026-12-27

### Added

- Loose workspace export (`looseWorkspace` / "散装导出"): the zip contains `session.json` and `workspace-index.json` but no `workspace/` files. The export result exposes the original workspace directory and automatically opens that folder; tell the user to carry it separately.
- Loose import requires `workspacePath` for the copied workspace. Import validates the folder against every indexed relative path and fails with a clear `workspace-required` / `workspace-missing` error when the directory or files are absent; the agent is instructed to report this to the user.
- Export dialog and import dialog expose loose mode and the new workspace path field; workspace info and open-folder host routes support the UI.

## 1.6.0 - 2026-12-26

### Added

- Initial persona setting: editable multi-line `initialPersona` in Settings (empty by default). Captured at the first `turn/start` of a new session and appended to that session's system prompt; existing sessions are not retroactively changed.
- `initial_persona_set` overrides/clears the current session persona; `initial_persona_status` reports snapshot state. Snapshots persist in `~/.dsh/session-sync/initial-persona.json`.

## 1.5.0 - 2026-12-26

### Added

- Per-user-turn token warning limiter: sums `inputTokens + outputTokens` from every model call in one turn; resets at `turn/start`.
- Settings field `tokenLimitPerTurn` (default 100000, 0 disables) and a number input in the Better DSH settings card.
- `token_limit_set` temporarily overrides the current turn (0 disables for that turn); `token_limit_status` reports used, remaining, effective limit, source and warning state.
- When the threshold is reached, a system-prompt warning tells the agent to finish the current short work, stop starting new work, settle and report usage. The warning is advisory, not a hard block.
## 1.4.1 - 2026-12-26

### Fixed

- Session deletion now removes the session log directory first and verifies it is gone before detaching/deleting workspace membership. A failure can no longer remove the workspace while leaving the session in "Ungrouped".
- Live/resident sessions are refused before any deletion, with a message to close or restart DSH first; the workspace is left unchanged.
- Workspace cleanup failures after the session is gone are reported as `workspaceCleanupError` instead of failing the whole deletion and misreporting the session as undeleted.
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

- Built-in agent preset `wish` (闂傚倸鍊搁崐鎼佸磹閹间礁纾归柟闂寸绾惧湱鈧懓瀚崳纾嬨亹閹烘垹鍊為悷婊冪箻瀵娊鏁冮崒娑氬幈濡炪値鍘介崹鍨濠靛鐓曟繛鍡楃箳缁犳娊鏌嶈閸撴繈锝炴径濞掓椽寮介‖鈩冩そ婵℃悂鍩￠崒姘闂備胶纭堕崜婵嬪Φ濠婂牆鐒垫い鎺嶇缁楁帗銇勯锝囩疄闁轰焦鍔欏畷銊╊敆閳ь剟藟濮橆兘鏀介幒鎶藉磹濡や焦鍙忛柣鎴ｆ绾剧粯绻涢幋鏃€鍤嶉柛銉墯閸嬨劎绱掔€ｎ偄顕滈柣搴墴濮婃椽鎮烽弶搴撴寖缂備緡鍣崹璺虹暦閹达箑绠涢柣妤€鐗忛崢鍓х磼閻愵剚绶茬€规洦鍓氶弲鍓佺磼濡湱绠氶梺鑲┾拡閸撴瑩宕㈢€涙ɑ鍙忓┑鐘插鐢盯鏌熷畡鐗堝殗闁圭锕ュ鍕節閸愩劌濮冮梻鍌氬€风粈渚€骞楀鍕弿闁汇垻顭堢粈澶嬩繆閵堝懏鍣归柣鎺戠仛閵囧嫰骞掑鍡欍偘婵犮垼顫夐敃銏ゅ蓟閿濆憘鏃€鎷呴悷鎵紦婵°倗濮烽崑娑㈠疮鐎涙ɑ鍙忛柍褜鍓熼弻鏇㈠醇濠靛浂妫炴繛瀛樼矋椤ㄥ﹪寮婚悢鍏煎殞闁绘鐗嗗☉褏绱撴担钘夎敿闁稿鍔曞嵄闁归偊鍓﹂悡銉╂煕椤愩倕鏋旈柛妯圭矙閺岀喖宕楅懖鈺傛闂佺顭堥崐鏇⑩€﹂崶顒€绠涙い鎾跺Х椤旀洟姊洪崨濠勬噧妞わ箒椴搁弲鍫曨敂閸喎浜楅梺闈涚墕椤︿即鎮¤箛鎾斀闁绘劙娼ф禍楣冩煛婢跺銇濋柡?, set as the default for new sessions. It carries the full wish-handling standard in its persona suffix. Other presets only run a lightweight wish detector that asks whether to switch mode or apply the wish standard.
- Protected reverse-engineering tools: `reverse_unlock`, `reverse_info`, `reverse_strings`, `reverse_decompile`, and `reverse_open`. A session unlocks once after the user provides the fixed disabled_protect password, confirms developer authorization, accepts the risk, and types 闂傚倸鍊搁崐鎼佸磹閹间礁纾归柟闂寸绾惧綊鏌熼梻瀵割槮缁惧墽鎳撻—鍐偓锝庝簼閹癸綁鏌ｉ鐐搭棞闁靛棙甯掗～婵嬫晲閸涱剙顥氬┑掳鍊楁慨鐑藉磻濞戔懞鍥偨缁嬫寧鐎梺鐟板⒔缁垶宕戦幇鐗堢厱闁归偊鍨扮槐锕傛煟閵忕媭鐓兼慨濠勭帛缁楃喖鍩€椤掆偓椤洩顦归柡浣哥Х缁犳稑鈽夊Ο铏圭崺婵＄偑鍊栭悧妤冨垝瀹€鈧弫顕€顢楅崟顑芥嫽闂佺鏈悷褔藝閿曞倹鐓欓悹鍥囧懐鐦堝Δ鐘靛仦閸旀瑩骞冨鍫熷殟闁靛鍎崑鎾诲锤濡や胶鍙嗛梺鍝勬川閸嬫稒绂嶉幍顔剧＝鐎广儱妫涙晶鐢告煛瀹€瀣瘈鐎规洖鐖奸崺鈩冩媴閸︻厸鍋撻鐔虹閻庢稒顭囬惌瀣磼椤旇姤宕岄柟顕嗙節椤㈡洟鏁冮埀顒勬倷婵犲洦鐓忓┑鐘茬箳閻ｉ亶姊绘径濠勑㈡い顏勫暣婵″爼宕橀妸銉バ戦梻浣侯焾椤戝啴宕愬┑瀣祦? The plugin stores only the SHA-256 digest of the fixed password.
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
- Turn undo: a pre-turn workspace snapshot and a "闂傚倸鍊搁崐鎼佸磹閹间礁纾归柟闂寸绾惧綊鏌熼梻瀵割槮缁炬儳缍婇弻鐔兼⒒鐎靛壊妲紒鎯у⒔閹虫捇鈥旈崘顏佸亾閿濆簼绨绘い鎺嬪灪閵囧嫰骞囬姣挎捇鏌熸笟鍨閾伙綁鏌熺粙鎸庢崳闁靛棙鍔欏铏圭磼濡櫣鐟ㄩ梺璇茬箲瀹€鍛婁繆閻㈢绀嬫い鏍ㄦ皑椤斿﹪鎮楅獮鍨姎闁绘妫濆畷銏ゆ晸閻樻枼鎷洪柣搴℃贡婵敻藟婢跺浜滈柨鏃傚亾閺嗩剚顨ラ悙鎻掓殭閾绘牠鏌嶈閸撶喖鏁愰悙娴嬫斀閻庯絽鐏氶弲銏ゆ⒑閸涘﹥澶勯柛瀣瀹曪絾绻濋崶銊㈡嫽婵炶揪绲介幉锟犲箚閸儲鐓涢柛顐亜婢ф壆绱掗鐣屾噰妤犵偞甯″顕€鍩€椤掆偓閻ｇ兘宕ｆ径宀€鐦堥梻鍌氱墛娓氭宕曡箛鏇犵＜闁逞屽墴瀹曟﹢顢欓悾灞藉笚闂備礁鎲＄换鍌溾偓姘煎墴瀵悂濡堕崱鏇犵畾閻庣懓澹婇崰鏍ㄦ櫠鐎涙ɑ鍙忓┑鐘叉噺椤忕姷绱掓潏銊ョ瑨閾伙綁鎮归崶顏勮敿闁轰礁娼″缁樻媴娓氼垳鍔搁梺鎸庢磸閸庢娊骞戦姀銈呴唶婵犲灚鍔曞▓銊︾節閻㈤潧校闁煎綊绠栭幃姗€骞庨懞銉у幍婵☆偊顣﹂懗鍫曀囬敃鍌涚厵妞ゆ棁妫勯悘鎾煛瀹€鈧崰鏍箠閺嶎厼鐓涢柛鏇烇工椤︾敻寮诲鍫闂佸憡鎸婚悷褎绔熼弴銏╂晣闁靛繆鏅滈弲鈺呮⒑鐟欏嫬顥嬪褎顨婇崺娑㈠箣閿旇棄浠梺鎼炲劘閸斿瞼寰婄紒妯镐簻闁瑰搫顑呴悘鏌ユ煛鐏炶鈧盯濡甸幇鏉跨闁哄啫鍊瑰В鍥⒑閼恒儔鎴犳崲閸岀偞绠掗梻浣侯焾缁绘劙宕ョ€ｎ剛绀婇柟瀛樼箥濞存牠鏌涘☉妯兼憼闁抽攱鍨块弻娑樷槈濮楀牊鏁炬繝銏ｆ硾鐎氫即寮诲☉銏犖╅柨鏇楀亾妞ゃ儱顑囩槐鎺楊敊绾拌京鍚嬪Δ鐘靛仜闁帮綁骞婇悙鍝勎ㄧ憸宥夌嵁瀹ュ鈷戦悹鍥ㄥ絻椤掋垻绱掔€ｎ偄娴柍銉畵瀹曞爼鍩￠崘褏鐟濋梻浣告惈缁夋煡宕濇惔锝囦笉濡わ絽鍟悡鏇熴亜閹板墎鎮肩紒鐘筹耿閺屾盯鍩＄€ｎ剛蓱闂? button beside the latest user message copy action. It restores files, then opens a fork before that message; the original session is kept. Only the latest turn is retained.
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
