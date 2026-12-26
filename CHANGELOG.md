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

- Built-in agent preset `wish` (闂傚倸鍊搁崐鎼佸磹閹间礁纾圭€瑰嫭鍣磋ぐ鎺戠倞鐟滃繘寮抽敃鍌涚厱妞ゎ厽鍨垫禍婵嬫煕濞嗗繒绠抽柍褜鍓濋～澶娒洪弽顬℃椽濡搁埡鍌氬壒闂佺硶鍓濋妵婊堝焵椤掍礁绗掓い顐ｇ箞閺佹劙宕ㄩ鈧ˉ姘攽鎺抽崐妤佹叏閻戣棄纾绘繛鎴旀嚍閸ヮ剚鍋ㄧ紒瀣閻庮剟姊洪悷鏉库挃缂侇噮鍨跺畷鎴﹀箛閻楀牏鍘剧紒鐐緲瀹曨剚鏅剁紒妯圭箚闁肩⒈鍓欓崢瀛樻叏婵犲嫮甯涢柟宄版嚇閹稿﹥寰勬繝鍐ㄥ姃闂傚倷绀侀幗婊勬叏閻㈢绀夋俊銈呮噹閻掑灚銇勯幒宥嗙グ濠㈣锕㈤弻锝呂旀担鐟扮３濡ょ姷鍋涢崯瀛樻叏閳ь剟鏌曢崼婵囶棞濞存粍顨婇弻鐔兼嚌閻楀牆娑х紓浣藉蔼閸嬫劕危閹邦剦鐓ラ柛顐ゅ枔閸樹粙鏌熼崗鑲╂殬闁稿鍊曢…鍥箛椤撶姷顔曢梺鍛婄懃椤﹁鲸鏅堕鍫熷亗闁靛牆顦伴悡蹇撯攽閻愰潧浜鹃柡澶嬫そ閺?, set as the default for new sessions. It carries the full wish-handling standard in its persona suffix. Other presets only run a lightweight wish detector that asks whether to switch mode or apply the wish standard.
- Protected reverse-engineering tools: `reverse_unlock`, `reverse_info`, `reverse_strings`, `reverse_decompile`, and `reverse_open`. A session unlocks once after the user provides the fixed disabled_protect password, confirms developer authorization, accepts the risk, and types 闂傚倸鍊搁崐鎼佸磹閹间礁纾归柟闂寸绾剧懓顪冪€ｎ亝鎹ｉ柣顓炴閵嗘帒顫濋敐鍛婵°倗濮烽崑娑⑺囬悽绋挎瀬闁瑰墽绮崑鎰版煕閹邦垰绱﹂柣銏狀煼濮婄粯绗熼埀顒€顭囪閺佸秷绠涘☉妯虹獩濡炪倖鐗楃划宀€鏁鍕拻闁稿本鐟чˇ锕傛煙鐠囇呯瘈妤犵偞鍔欓幃婊堟嚍閵夈儮鍋撻崸妤佺叆闁哄洨鍋涙禍鎵磽瀹ュ棛澧甸柡宀嬬節瀹曞爼鍩℃担鍦偓顓熺箾鐎涙鐭嬬紒顔芥崌閹繝顢曢敃鈧悙濠囨煏婵犲繒鐣遍梻澶婄Т椤啴濡堕崘銊ュБ闂佺顑冮崐婵嬬嵁? The plugin stores only the SHA-256 digest of the fixed password.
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
- Turn undo: a pre-turn workspace snapshot and a "闂傚倸鍊搁崐鎼佸磹閹间礁纾归柟闂寸绾惧綊鏌熼梻瀵割槮缁惧墽鎳撻—鍐偓锝庝簻椤掋垺銇勯幇顖毿撻柟渚垮妼铻ｉ柟绋挎捣閵嗘劙姊虹紒妯虹瑨闁诲繑宀告俊鐢稿礋椤栨氨顔婇悗骞垮劚閻楀棝宕㈤敓鐘斥拺閻庡湱濮甸ˉ澶嬨亜閿旂偓鏆鐐插暙铻栭柍褜鍓熼敐鐐测攽鐎ｅ灚鏅㈤梺鍛婃处閸嬪嫰宕ｆ繝鍥ㄢ拻濞达絽鎲￠幆鍫ユ煛閸偄澧扮紒顔界懇楠炴帡寮埀顒€鐣烽崣澶岀瘈闂傚牊渚楅崕蹇曠磼閳ь剟宕橀鐣屽帗闂佸憡绻傜€氼剟寮搁妶鍡曠箚鐎瑰壊鍠栨晶瀛樻叏婵犲懏顏犵紒杈ㄥ笒铻ｉ悹鍥蔼閺佸潡姊绘担渚劸闁挎洏鍎抽幑銏ゅ醇濠垫劕娈ㄦ繝鐢靛У閼归箖鎮橀幎鑺ョ厵濡鑳堕ˇ锕傛煙椤旇棄鐏撮柡宀€鍠栭幊鏍煛閸曞﹤顦甸弻宥堫檨闁告挻鐟ф竟鏇㈩敇閵忊晜鏅╅梺瑙勫婢ф鍩涢幋锔藉仯闁搞儯鍔岀徊缁樸亜閹哄鐏查柡灞诲€涢妵鎰板箳閺冨倹姣囬梺鑺ド戠换鍌炴箒闂佺绻愰崥瀣礊閹存繍娴栭柛娑樼摠閳锋垿鏌涘☉姗堟敾濠㈣泛瀚伴弻娑㈠Ω閿曗偓椤ュ绱掗纰辩吋妤犵偛閰ｉ幊鐐哄Ψ瑜嶉獮宥夋⒑鐠囨彃顒㈢紒瀣浮閳ワ箓宕堕埡鍐х瑝闂佸搫绉查崝搴ｇ不妤ｅ啯鐓曟い鎰剁悼缁犳﹢鏌涢埡瀣ɑ闁? button beside the latest user message copy action. It restores files, then opens a fork before that message; the original session is kept. Only the latest turn is retained.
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
