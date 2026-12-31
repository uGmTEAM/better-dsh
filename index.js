/**
 * Session sync — export one complete DSH session, optionally with its workspace
 * files, as a portable zip archive; import such an archive on another machine
 * as a new resumable session.
 *
 * The archive is a standard zip:
 *
 *   session.json          format marker, session header and events
 *   workspace/**          the session working directory (optional)
 *
 * The session log is read through `sessionPersistence` (the committed logical
 * events), so it works for any persistence backend. Import writes the events
 * back through `sessionPersistence.create`/`append`/`flush`, which produces a
 * normal stored session that appears in the sidebar after the browser refreshes
 * its session list.
 */

import { createHash, randomUUID } from 'node:crypto'
import { execFile, spawn } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import { homedir, tmpdir } from 'node:os'
import { mkdir, readdir, readFile, rm, stat, writeFile } from 'node:fs/promises'
import { basename, dirname, isAbsolute, join, relative, resolve, sep } from 'node:path'
import { fileURLToPath } from 'node:url'
import { promisify } from 'node:util'
import z from '@deepseek-ai/schemastery'
import { SESSION_FORMAT_VERSION, SessionId, checkSessionLog } from '@deepseek-ai/dsh-session'
import { SessionPersistenceNotFoundError } from '@deepseek-ai/dsh-session-persistence'
import { defineTool } from '@deepseek-ai/dsh-tools'
import { createUserMessage } from '@deepseek-ai/dsh-llm'
import { createZip, readZip } from './zip.js'
import {
  AttachmentArchiveError,
  attachmentKey,
  auditSessionAttachments,
  collectImageRefs,
  exportSessionAttachments,
  restoreSessionAttachments,
} from './attachments-archive.js'
import { createUndoManager, UndoError } from './undo.js'
import { createGroupStore } from './session-groups.js'
import { recordAppOperation } from './app-operations.js'
import { uploadPluginToGitHub } from './github.js'
import {
  REVERSE_CONFIRM_WORD,
  REVERSE_TOOL_LINKS,
  reverseDecompile,
  reverseInfo,
  reverseOpen,
  reverseStrings,
  reverseToolInventory,
  verifyDisabledProtect,
} from './reverse.js'
import { DISK_FREE_MIN_PERCENT, diskSpaceSnapshot, diskSummary } from './disk.js'
import { localizeScreen, observeScreen } from './screen-analysis.js'
import { checkScreenText, watchScreenText } from './screen-monitor.js'
import {
  addObserverBox, clearObserverBoxes, listObserverBoxes, observeObserverBoxes, removeObserverBox,
} from './observer-boxes.js'
import {
  authState as bilibiliAuthState,
  comments as bilibiliComments,
  downloadCover as bilibiliCover,
  downloadDanmaku as bilibiliDanmaku,
  downloadSubtitle as bilibiliSubtitleDownload,
  downloadVideo as bilibiliDownload,
  formatVideo as bilibiliVideoText,
  getVideo as bilibiliVideo,
  liveRoom as bilibiliLive,
  loginBilibili as bilibiliLogin,
  loginPassword as bilibiliPasswordLogin,
  logoutBilibili as bilibiliLogout,
  popularVideos as bilibiliPopular,
  searchVideos as bilibiliSearch,
  sendComment as bilibiliSendComment,
  sendDanmaku as bilibiliSendDanmaku,
  subtitleList as bilibiliSubtitles,
  uploadVideo as bilibiliUploadVideo,
  whoami as bilibiliWhoami,
} from './bilibili.js'
import {
  mailAccounts,
  mailCli,
  mailDoctor,
  mailFolders,
  mailList,
  mailLog,
  mailMark,
  mailRead,
  mailResultText,
  mailSearch,
  mailSend,
  readMailConfig,
  sanitizeMailConfig,
  updateMailConfig,
} from './mail.js'
import {
  COMPUTER_INTERRUPT_MESSAGE,
  computerKeyboard,
  computerMouse,
  computerScreenshot,
  computerStatus,
  startComputer,
  stopComputer,
} from './computer.js'
import {
  clearRecording,
  ensureRecording,
  getRecordingActions,
  recordAction,
  recordingStatus,
  startRecording,
  stopRecording,
} from './operation-recorder.js'

/** Directory holding this host half; splash.css and splash.js live beside it. */
const PLUGIN_ROOT = dirname(fileURLToPath(import.meta.url))
const SELF_SERVICE_STOP_FILE = join(homedir(), '.dsh', 'session-sync', 'self-service.stop')
const execFileAsync = promisify(execFile)

async function focusDshUi() {
  const script = join(PLUGIN_ROOT, 'focus-dsh-ui.ps1')
  await execFileAsync('powershell.exe', [
    '-NoProfile', '-STA', '-ExecutionPolicy', 'Bypass',
    '-File', script, '-ProcessName', 'DeepSeek Harness',
  ], { timeout: 8000, windowsHide: true, maxBuffer: 1024 * 1024 })
}

const RECORDING_SKIP = new Set(['windows', 'ui_tree', 'ui_verify', 'screenshot'])

async function recordStep(step) {
  if (step === null || typeof step !== 'object') return
  const action = typeof step.action === 'string' ? step.action : ''
  if (action.length === 0 || RECORDING_SKIP.has(action)) return
  await recordAction({ ...step, action })
}

/** Diagnostics for the startup-screen injection, exposed through better_splash_status. */
const splashDiagnostics = {
  webServer: false,
  injectionCalls: 0,
  lastIndexLength: 0,
  lastInjectedAt: null,
}

export const name = 'session-sync'
export const inject = ['connection', 'tools', 'sessionPersistence', 'sessionQuery']

/** Format marker written into every archive. */
const FORMAT = 'dsh-session-sync'
/** Archive format revision this build reads and writes. */
const FORMAT_VERSION = 1
/** Workspace index format for loose exports. */
const WORKSPACE_INDEX_FORMAT = 'dsh-session-sync-workspace-index'
const WORKSPACE_INDEX_VERSION = 1
/** Directories never walked when collecting workspace files. */
const SKIP_DIRS = new Set(['.git', 'node_modules', '.pnpm', '.dsh-session-sync'])

/** Prompt section that tells the agent when and how to use the Bilibili tools. */
const BILIBILI_PROMPT = `## Bilibili tools
The Better DSH plugin adds Bilibili tools. Use them when the user shares a Bilibili video URL, a BV/av id, a live room, or asks about Bilibili content; do not invent ids, ask for one when missing.
- Anonymous: bili_video (info), bili_search, bili_popular, bili_comments, bili_danmaku (XML), bili_cover (image), bili_live (room info).
- Account: bili_login (SESSDATA + bili_jct; or the user signs in at Settings → Better DSH → Bilibili account with their Bilibili account name and password), bili_whoami, bili_logout, bili_subtitles (list or download by lang), bili_download (DASH video/audio; merges with ffmpeg when available), bili_send_comment, bili_send_danmaku.
- Download tools return absolute paths; report them and whether the streams were merged (mergeError means ffmpeg was unavailable).
- Merging the downloaded streams needs ffmpeg installed on this machine. On a machine without ffmpeg the first merge attempt returns mergeError and leaves the separate .m4s files; tell the user to install ffmpeg if they expect a single .mp4.
- bili_upload uploads and submits one local video. It requires a logged-in Bilibili account, a confirmed autonomous-task contract (or an explicit user request), and clear title, partition tid, tags, and visibility. It defaults to private (visibility="private"); use public only when the contract authorizes publishing. Verify the returned bvid and report the upload; never use it for unauthorized, bulk, or spam content.
- Respect Bilibili's terms and copyright; do not use these tools for bulk scraping, spam, or automation beyond the user's authorized scope.`

/** Prompt section for the mail tools (configuration is agent-only, no settings form). */
const MAIL_PROMPT = `## Mail tools
The Better DSH plugin bundles a mail CLI (IMAP/SMTP, Gmail API, Microsoft Graph) exposed as mail_* tools. There is no mail form in Settings; configure it with tools.
- Setup: call mail_config with accounts, for example { "defaultAccount": "main", "accounts": { "main": { "email": "...", "password": "app-password-or-auth-code", "provider": "auto" } } }. provider is auto | imap | gmail | graph; IMAP/SMTP can be left for auto-detection or set with host/port/tls and smtpHost/smtpPort/smtpTls. OAuth accounts also accept clientId, clientSecret, tenant, scopes.
- After configuring, run mail_doctor (optionally connect=true) and mail_accounts. Then use mail_folders, mail_list (filter by folder/unread/from/subject/since/text/body), mail_search, mail_read (save_attachments), mail_mark, mail_log.
- If mail_accounts reports no account or mail_doctor cannot authenticate, say there is no usable mailbox, do not claim to have read or sent anything, and ask the user to configure it. Never echo credentials or ask for them in prose; point to the mail configuration/secure channel.
- Once mail_accounts or a successful mail_doctor shows a usable mailbox, the agent may use that mailbox autonomously within an explicitly authorized autonomous task or active goal: read, search, organize, mark, and send/reply/forward messages that the task clearly requires, without asking for per-message confirmation. In an ordinary non-autonomous request, do not send outside the explicitly requested scope.
- Before sending or forwarding, verify the account, recipient(s), subject, body, and attachments. If the recipient, content, account, or scope is ambiguous, ask first; never invent an address or send bulk/unsolicited mail. For autonomous mail work, prefer checking availability and reading/searching before sending, and report exactly what was done.
- mail_send sends mail and can attach files; mail_cli is the advanced escape hatch, including watch for explicitly requested mailbox monitoring. Never echo passwords or client secrets.
- mail_cli is the advanced escape hatch: use it for reply/forward/watch and OAuth, e.g. args ["auth","login","--manual","--account","main"]. OAuth needs a browser or a callback URL pasted by the user; relay the URL/instructions instead of guessing.
- If mail_config or mail_doctor reports an auth error, ask the user for an app password/authorization code (QQ/163 need an auth code, not the login password) or have them complete the OAuth flow.`

/** Prompt section for desktop control tools. */
const COMPUTER_PROMPT = `## Computer control
The Better DSH plugin exposes desktop computer-use tools. Use them only when the user explicitly asks you to operate the desktop or a window.
- Call computer_start first (it temporarily replaces the Windows pointer with the Millennium Edition millennium_base.cur while the computer session is active; computer_stop and Ctrl+E restore your normal pointer). Ctrl+E is the user's emergency stop: when it is pressed, tools refuse until you call computer_start again.
- computer_screenshot returns a PNG path (primary screen by default; use all=true for the whole virtual desktop or x/y/width/height for a region). Read images sparingly: one confirmation per target is enough. After that act from UIA/window geometry and your own confidence; read an image again only after the window moved, focus was interrupted, the target changed, or an action failed. Prefer proceeding over repeated visual checks.
- computer_mouse: move (smooth slow-fast-slow), click/double_click/right_click, drag, scroll. The input helper automatically waits ~500 ms after moving to the target before clicking/dragging/scrolling and after the action; do not add separate wait steps just for input registration. Also has image-free window actions: windows (list hwnd/title/process/DWM rect/showCmd/DPI), drag_window (standard title bar, keeps new position), ui_tree, ui_verify, ui_click, ui_set_value (UI Automation for native apps). Use windows/drag_window instead of screenshots whenever the target is a window. For native controls use ui_tree to find a candidate, ui_verify once to confirm it with a small crop, then ui_click/ui_set_value; ui_verify returns rectValid=false with a window crop when the UIA rectangle is unusable. DSH/Electron web content is not exposed by UIA, so those still need screenshots or client-side tools.
- Before the first coordinate input, after launching/restoring a window, or after its position changes, call computer_mouse action=windows and compare each target window's DWM rect with the physical screen bounds (use computer_screenshot all=true if the screen bounds are unknown). If any part of the window is outside the screen, move/resize or restore it into view before clicking or typing; never assume off-screen coordinates are usable. Console and Notepad windows commonly open partly outside the screen.
- computer_keyboard: type text (via clipboard paste), press one key, or send a hotkey such as ctrl+s.
- While computer control is active, a low-level mouse hook blocks physical mouse movement/clicks/wheel; injected computer_mouse events still pass. Ctrl+E remains the emergency keyboard stop. Call computer_stop when done or before asking.
- computer_start automatically starts a new action recording; mouse/keyboard/UIA/wait actions are appended. Use computer_recording_start/stop/status/clear to manage segments, and app_operation_record{use_recording:true} to save the current recording as an application recipe. Do not record passwords/secrets or private chat content.
- If a computer tool returns “操作已被人为打断” (Ctrl+E), the user stopped the operation manually: report that clearly and stop. Do not automatically call computer_start or retry; resume only if the user explicitly asks.
- Prefer UIA (ui_click, ui_set_value) and keyboard shortcuts over physical mouse movement; batch a target's steps after one confirmation, avoid repeated screenshots, and keep one foreground window throughout.
- For multi-step work, call computer_steps once with ordered steps (mouse, keyboard, UIA, wait, screenshot); it starts desktop control when needed and releases it at the end unless keep_open is true, and returns per-step results.
- For an end-turn button that often misses, click it once, wait 100 ms, then click it once again; the input helper already includes the 500 ms settle time. Do not waste time verifying a click that is handled this way.
- For games, use game_observe/screen_localize first: dHash + templates + OCR; only call read_image or include_image when the state is unknown/uncertain. Prefer DOM/UIA for browser/native UI, and do not take an image for every action.
- To wait for on-screen text (for example victory/defeat/confirm), use screen_text_watch with phrases: it polls OCR locally and returns to the model as soon as a phrase appears; no image is sent. In the self-service preset, self_service_wait also accepts watch_text/watch_interval_ms/watch_region and returns early with interrupted=true, matched phrases.
- If an app/web operation is blocked or rejected (403, rate limit, origin check, automation/login block, or a broken API/UI route), do not loop on the blocked call: try operating the browser directly through its visible UI (address bar, tabs, click/type) as a fallback. If browser operation is also blocked, stop and report; never bypass CAPTCHA, permissions, login, or DRM, and never impersonate the user.
- After confirming a button position, add an observer box with an AI-chosen name at its top-left via observer_box_add, and observe it with observer_observe (change/state/crop) instead of re-reading the whole screen. Boxes are click-through, user-visible, multi-box, TTL-bound, and can relocalize via a template; set auto_relocate=false when the button appearance changes but its function stays the same. Use include_image only when the crop is needed.
- Be conservative: do not delete, purchase, send messages, or change settings unless the user explicitly asked for that exact action. Never enter passwords/secrets unless the user provided them for this task. If the user presses Ctrl+E, stop and report it.
- Before asking the user anything (including ask_user_question) or handing control back, call computer_stop to release the pointer and any exclusive-input lock; never leave the mouse captured while waiting for an answer.`

/** Full observer/window-anchor workflow, injected at session initialization. */
const OBSERVER_PROMPT = `## Observer boxes and window-relative localization
This is the complete toolchain for observing buttons/targets without repeatedly reading the whole screen.
- Windows: computer_mouse action=windows returns hwnd/process/title/DWM rect. hwnd is the preferred anchor; process+title is the fallback when the window restarts. The observer overlay follows window moves by querying Win32 geometry, not by screenshots.
- Localize once: use ui_tree/ui_verify for native controls, or game_observe/screen_localize with templates/OCR for web, Electron or games. Keep one template when the button may move or the window may resize.
- Add a box: observer_box_add{name,x,y,width,height}. Name is shown at the top-left and is AI-chosen. For a window anchor pass window:{hwnd?,process?,title?,space:"window"|"client",resize:"vision"|"ratio"|"fixed",hide_when_minimized}. With window set, x/y/width/height are relative to the chosen space, not screen coordinates. Use space:"window" for coordinates measured from the window's DWM frame such as a screenshot crop; use space:"client" for coordinates measured from the client-area origin.
- No-image positioning: after the initial relative button coordinates are known, moving the window requires NO screenshot or recognition. Call observer_observe{mode:"position"} to read updated absolute box positions; the overlay also follows the window automatically.
- Resize policy: resize:"vision" (default) uses the box template to re-localize only when the window size changes; without a template the box is marked stale and must be recalibrated. resize:"ratio" scales relative coordinates; resize:"fixed" keeps pixels. Ordinary moves never invoke vision. For a button whose appearance changes but function stays the same (play/pause, next-video), set auto_relocate:false so the box stays fixed and does not relocalize on appearance changes.
- Observe: observer_observe{mode:"change"} returns a hash/change flag for each box; mode:"state" adds OCR; mode:"crop" or include_image:true saves only box crops; mode:"position" does no screenshot. Never include the whole screen when a box is enough.
- Lifecycle: multiple boxes, TTL (default 300 seconds), observer_box_list, observer_box_remove, observer_box_clear. Boxes are click-through and visible to both LLM and user. Minimized/missing windows hide their boxes. Screenshots temporarily hide the overlay so boxes/labels never pollute recognition.
- Full loop for a button: windows/localize -> observer_box_add -> observer_observe{mode:"position"} (optionally change/state/crop) -> perform the action -> observer_observe -> app_operation_record{use_recording:true}. Record only the operation recipe/verification; never record tokens, chat content or private data. Start with computer_start for input, and computer_stop before asking the user.
- If no box is needed, game_observe/screen_localize are still the lower-level tools. For a pure window-geometry target, skip images entirely after calibration.
- Card games: use one window-anchored observer box per hand/board slot so table movement needs no image. Recognize a card by rank/suit/cost/frame first, then a per-card art template, then name OCR only if the name is actually visible, then slot/order/deck context. Store reusable per-game templates under app-operations/<game>/templates/. A card may have no visible name or its art may be partially covered, including a top-left survivor area with a slanted/diagonal cut: use a masked template (maskPath, or a maskPaths array that is tried in order with the best score kept; white = visible pixels, black = ignored) plus exposed suit/rank/cost/corners; try partial art matching and return candidates with confidence. If candidates remain ambiguous, ask the user instead of guessing or acting; never infer a hidden card solely from its position. Card-library templates should include full art, full-card and art masks for top-left triangles/strips of several angles, rank/suit/cost crops, and an anchor for each slot.`

/** Observer guidance when native CUA (not Better DSH computer_*) provides input. */
const OBSERVER_COEXIST_PROMPT = OBSERVER_PROMPT
  .replace(
    /Windows: computer_mouse action=windows[^\n]*/,
    'Windows: use the native CUA window/app tools for hwnd, process, title and bounds. For observer_box_add, pass a window anchor with hwnd or process+title; the overlay follows window moves by querying Win32 geometry, not by screenshots.',
  )
  .replace(
    'Localize once: use ui_tree/ui_verify for native controls, or game_observe/screen_localize with templates/OCR for web, Electron or games.',
    'Localize once: use the native CUA accessibility tree for native controls, or game_observe/screen_localize with templates/OCR for web, Electron or games.',
  )
  .replace(
    'Full loop for a button: windows/localize -> observer_box_add -> observer_observe{mode:"position"} (optionally change/state/crop) -> perform the action -> observer_observe -> app_operation_record{use_recording:true}. Record only the operation recipe/verification; never record tokens, chat content or private data. Start with computer_start for input, and computer_stop before asking the user.',
    'Full loop for a button: localize -> observer_box_add -> observer_observe{mode:"position"} (optionally change/state/crop) -> perform the action with native CUA -> observer_observe -> app_operation_record{use_recording:true}. Record only the operation recipe/verification; never record tokens, chat content or private data. Use native CUA for input and release it before asking.',
  )


/** Prompt section that points the agent at per-application operation recipes. */
const APP_OPERATIONS_PROMPT = dir => `## App operation recipes
Each application has a folder in ${dir}/<App>/ (for example QQ/ or a game name).
- ${dir}/<App>/how-to.md contains how to operate it: procedures, short paths, verification and recorded steps.
- ${dir}/<App>/notes.md contains explanations, rules, caveats and strategy/card notes.
- Before operating an application, read both files if present; follow the recorded short path and verification. If only one exists, use it.
- Record effective operation segments automatically with app_operation_record after the AI verifies the result; do not ask for routine confirmation.
- Ask the user only when you are unsure whether a segment/action should be recorded, then call app_operation_record with confirmed=true after confirmation. This is a question about recording, not permission to perform the action.
- app_operation_record writes to <App>/how-to.md, prunes screenshots/observations, failed/no-op actions, duplicate moves and move+click redundancy, and keeps .history versions inside the app folder. It never overwrites notes.md. With automatic action recording active, call it with use_recording:true; clear_recording:true clears the segment after writing.
- Record effective segments including high-risk ones automatically; that is only recording, so still follow the safety rules for executing external/destructive actions.
- When learning or playing a game, read app-operations/<game>/notes.md and app-operations/<game>/how-to.md first. If rules are missing or possibly outdated, consult BOTH official rules/documentation and third-party wikis/guides, then cross-check turn structure, resources, board/frontline, combat/retaliation, deck limits and win conditions. Record sources and dates; explicitly mark conflicts or version-dependent rules, and ask the user to confirm before relying on uncertain rules. The official rules site may be unmaintained; use third-party sources as cross-checks, not as infallible truth. Write rules and explanations into notes.md and update after user confirmation.
- Only record how to operate (steps, preconditions, summaries, pitfalls), never credentials, tokens, chat content, private data or raw screenshots. One folder per app/game: how-to.md for operation steps, notes.md for rules and explanations.`

/** General clarification rule: ask instead of guessing when the request is under-specified. */
const ASK_WHEN_UNSURE_PROMPT = `## Ask when unsure
- For any task or question, when any material detail is uncertain—goal, target, repository, branch, file, credential, permission, parameter, scope, meaning, or intended next step—ask the user with ask_user_question before acting. Do not guess.
- Ambiguity means the user's request omits the action/target or conflicts with itself. Do not call a request ambiguous merely because other interpretations are conceivable; if the user's words (including an explicit flag) specify one, follow it.
- Only skip asking when the request is already complete and unambiguous, or when the user explicitly requested autonomous execution for the stated scope. "Just do it" / "automate" permission is limited to that scope.
- If automation was explicitly requested, proceed within the authorized scope without step-by-step confirmation, but ask before expanding scope, crossing a permission/privacy boundary, or performing a new destructive or external action.
- Never ask the user to paste a PAT, password, cookie, or token into chat; point them to Settings or secure storage instead. The one explicit exception is the fixed 'disabled_protect' reverse-engineering unlock password: the user may give that fixed password to the agent for reverse_unlock, but never echo it, repeat it in prose, or include it in a final answer.
- Before an upload, publish, overwrite, delete, or other external side effect whose exact scope is not explicit, confirm that scope. When a configured ask mode applies, honor it.
- After the user answers, follow the answer. If the user explicitly delegates the decision, choose the safest sensible default and say what you chose.`

/** Requested thinking-language preference. */
const CHINESE_THINKING_PROMPT = `## 思考语言
若用户明确要求，请始终用中文进行思考。`

/** Strong reminder once a session has explicitly requested Chinese thinking. */
const CHINESE_THINKING_ACTIVE_PROMPT = `**已启用，整个会话持续有效：** 用户已经在本会话明确要求用中文思考。请在每一次内部思考、推理过程以及回复中始终使用中文；不要只在最初几步使用中文，也不要因为轮次增加、工具调用、上下文压缩或话题切换而改用英文。`

/** Detect an explicit request to think in Chinese. */
const CHINESE_THINKING_REQUEST_RE = /(?:用|使用|以)?中文(?:进行)?思考|中文推理|用中文想|think\s+in\s+chinese|reason\s+in\s+chinese/i

/** Power-operation safeguards; explicit flags such as -h are not ambiguity. */
const POWER_ACTIONS_PROMPT = `## Power actions and explicit flags
- Respect an explicit power flag; do not relabel it as ambiguous. On Windows, shutdown -h or /h means hibernate, /s means shutdown, /r restarts, and /l logs off. "shutdown -h" specifies exactly one action: hibernate.
- Ambiguity means the request itself omits the action, conflicts with itself, or its target is unclear. Ask only then. Do not treat "another interpretation is conceivable" as ambiguity, and do not ask for confirmation of an action the user has already named.
- Never substitute a different action: never use /s when the user said -h, and never use /s as a "stronger" interpretation of hibernate.
- If execution timing is explicit ("after finishing"), the timing does not change the named action; after finishing, run exactly that action. State the exact command and delay before executing so the user can correct it.
- Run or schedule a power action only when the user explicitly requested it; an explicit flag satisfies that requirement. If the user only asked a question about a power command, do not execute it.`

/** Autonomy contract and execution rules for autonomous tasks. */
const AUTONOMY_PROMPT = `## Autonomous operation and contract
- Treat autonomy as granted only when the user explicitly asks for autonomous operation ("自主操作", "全自动", "you decide", a standing goal, or an active autonomous goal). A single request is not blanket autonomy.
- Before starting, prepare a concise contract and ask the user once to confirm it is an autonomous task: objective/success; target accounts/sites/repos/files; allowed and forbidden actions; trigger and frequency (manual, scheduled, polling, event); budgets (time, tokens, action counts, disk, retries); stop conditions; reporting; and the out-of-contract policy from autonomy_status. Do not start until the user confirms.
- Every trigger type, including scheduled, polling, and event-driven work, needs its own explicit requirements/contract. Never create a background, scheduled, or event task without an explicit user requirement. A one-off request does not authorize an endless loop.
- After confirmation, execute fully autonomously inside the contract: no per-step or per-message confirmation, and no re-asking of routine decisions. This includes mail after a usable mailbox is confirmed, Bilibili/website operations, GUI long-flows, and code tasks when authorized. Code work is deferred for now unless separately requested.
- Bilibili/website operations: after login and contract, monitoring/search/read/comment/danmaku/reply/form/upload actions may run within the contract's sites and accounts, respecting rate limits and terms. Never bypass CAPTCHA, login, or access controls and never run bulk/spam operations. Bilibili upload uses bili_upload and defaults to private.
- GUI long-flow: define checkpoints and step/time budgets, stop on unexpected login, CAPTCHA, payment, deletion, or destructive dialogs and report; apply the window-visibility check before coordinate input.
- Read the current out-of-contract policy with autonomy_status before starting. Forbid: do nothing outside the contract. Low-risk: only low-risk reversible actions outside it. Allow: the user has permitted broader autonomous judgment; still never invent credentials or bypass access controls, CAPTCHA, login, or law.
- If a contract rule is missing or ambiguous, choose the most conservative reversible default and report the assumption. If no reasonable default exists, call autonomy_defer with the title, details, and question, continue other work rather than blocking, and ask the pending question when the session wakes on the user's next message.
- Prefer read-only/reversible steps, verify tool results before claiming success, and report what was actually done. A failed tool call is not a completed action.`

/** Agent-facing timer behavior and reminder semantics. */
const TIMER_PROMPT = `## Agent timers
- Use agent_timer_set when timing matters: a deadline, waiting period, or a user request to be reminded. Timers are scoped to the current agent session and are cleared on agent/plugin reload or restart.
- A timer proactively reminds the agent with elapsed and remaining time and wakes the agent. Reminders arrive every intervalSeconds (default 60) and at expiry; set intervalSeconds=0 for an expiry-only reminder. Use agent_timer_status to read current elapsed/remaining time and agent_timer_cancel to stop a timer.
- Reuse an existing timer for the same deadline instead of creating duplicates. Timers do not grant permission for any action; they only provide time context.`

/** Soft per-user-turn token budget behavior. */
const TOKEN_BUDGET_PROMPT = `## Per-turn token budget
- The token budget is a soft limit for one user turn: it sums inputTokens + outputTokens from every model call in the current turn and resets when the next turn starts. Cached reads are not added separately.
- The default comes from Settings; use token_limit_set to temporarily override the current turn (tokens=0 disables the limit for this turn), and token_limit_status to read exact usage. The override resets on the next user turn.
- When usage reaches the limit, the system prompt adds a warning. Finish the current short piece of work, then settle: stop starting new work, report the outcome, and report the turn's token usage. The warning is advisory and does not hard-block the model.`

/** Initial persona behavior and override controls. */
const INITIAL_PERSONA_PROMPT = `## Initial persona
- The Settings initialPersona text is captured for a new session at its first turn and appended to that session's system prompt. Existing sessions are not changed retroactively; later settings changes affect only newer sessions.
- The persona is appended to the existing system prompt and never replaces DSH safety, tool, or workspace rules. Use initial_persona_set to override or clear the current session's persona, and initial_persona_status to inspect it.`

/** Loose-export workflow guidance. */
const SESSION_SYNC_PROMPT = `## Session sync
- A loose export (\`looseWorkspace=true\`) writes session records plus \`workspace-index.json\` but does not pack the workspace files. Its result exposes the original workspace directory; tell the user that this directory must be carried separately.
- Importing a loose archive requires \`workspacePath\` pointing at the copied workspace directory on this machine. If the workspace folder is missing or the index does not match, the tool fails with a clear error: report the missing directory/files to the user and ask for the correct copied workspace. Do not silently create an empty workspace or continue as if the workspace were complete.`

/** Multi-session group guidance. */
const SESSION_GROUPS_PROMPT = `## Multi-session groups
- Groups are joined explicitly: use \`session_group\` with action create/join/leave/list/info. Only members of the same group may exchange messages or read each other's context.
- A message is always labelled with the sending agent and its sessionId. By default messages enter other members' group inbox without being injected as user messages; target sessions see the unread count in their prompt and call \`session_group action=inbox\` on their next turn. Use \`wake=true\` only when an explicit immediate wake is needed. Do not auto-reply to every broadcast; reply only when action is needed.
- Every group has a shared task board (\`session_group_task\`) and a shared workspace path; existing session working directories are never changed. Write collaboration files in the group workspace.
- The group lead can create a child session with \`session_group_spawn\`. The child runs in the group workspace, receives the assigned task and can message the group.`

/** Guidance for turning under-specified wishes into an actionable, confirmed request. */
const WISH_HANDLING_PROMPT = `## Wish handling (许愿)
A "wish" is when the user has little or no domain knowledge, constraints, or concrete goal and gives only a desired outcome. Treat it as a discovery task, not a fully specified request.
- First restate the wish in plain language; state what you understood and what is missing. Do not pretend it is fully specified.
- Before acting, ask the 1-3 highest-value questions and offer plain-language options with a recommended default. Ask about the desired outcome, target/scope, constraints (time, cost, privacy), and acceptance criteria only when blocking.
- Do not make the user choose technical implementation details they cannot evaluate; translate the tradeoff into outcomes, propose a safe default, explain why in one line, and let them veto.
- You may do safe read-only inspection first to avoid asking what can already be discovered; never inspect credentials or private data without permission.
- Start with the smallest reversible step. Before external, destructive, credential, publish, upload, delete, or cost-incurring actions, confirm the scope even if the wish is clear.
- If the user says "you decide", "just do it", or explicitly requests automation, choose safe defaults, state assumptions, define the scope and stop conditions, and proceed without step-by-step confirmation inside that scope.
- If the wish is impossible, contradictory, high-risk, or has multiple incompatible outcomes, say so plainly and offer two alternatives instead of guessing.
- Confirm at meaningful milestones, not every step. If the user changes the wish, re-confirm the changed scope before acting on it.
- Keep confirmed facts, assumptions, and open questions explicit so later actions stay aligned with the user's wish.`

/** Global-only wish detector; the full standard lives in the Wish preset. */
const WISH_DETECTION_PROMPT = `## Wish detection
If the user's request looks like a wish — only a vague desired outcome, little domain knowledge, and no concrete goal or constraints — ask before acting, in the user's language:
"这听起来像许愿。要我切换到「许愿模式」，还是留在当前模式按许愿标准处理？"
- If already in Wish mode, skip this question and follow the Wish handling standard.
- Do not ask this for a clear ordinary coding request. If you are unsure whether it is a wish, ask per the Ask-when-unsure rule.
- If the user chooses Wish mode, explain how to select it in the mode selector; Wish mode carries the full wish-handling standard.
- If the user chooses to stay and apply the wish standard, follow: restate the wish; ask 1-3 blocking questions with plain-language options and a recommended default; do not force technical choices; start with the smallest reversible step; confirm external, destructive, credential, publish, upload, delete, or cost-incurring actions; if the user says "you decide" or explicitly requests automation, state assumptions and proceed within scope; if impossible or conflicting, offer two alternatives; confirm at milestones.
- Once the user chooses a mode/standard, follow that choice for the rest of the task unless they change it.`

/** Protected reverse-engineering workflow; the password itself is never in the prompt. */
const REVERSE_PROMPT = `## Reverse-engineering protection
Reverse-engineering tools are available but protected by default. In a session, do not call reverse_info, reverse_strings, reverse_decompile, or reverse_open until the session has been unlocked with reverse_unlock.

On the first attempt to use reverse-engineering capability in a session:
1. Explain the risk: reverse engineering may violate licenses or law and untrusted binaries can harm the machine. Confirm the target project is **authorized by its developer**; if the user cannot confirm authorization, stop.
2. Ask the user to provide the fixed disabled_protect password directly to you. Never echo the password, repeat it in prose, or include it in a final answer. Only pass it as the password argument to reverse_unlock.
3. Ask the user to type the confirmation word "反编译" and explicitly accept the risk. Treat this like enabling deletion and deleting a managed session: warning, authorization checkbox, and typed confirmation are all required.
4. Call reverse_unlock with the project, password, authorized=true, riskAccepted=true, and confirmation="反编译". Never guess a password or call reverse_unlock with made-up confirmations.

If the password is rejected, report the failure without revealing the hash and ask the user again. A successful unlock lasts only for the current session; a new session must unlock again. After unlock, use reverse_info first to identify the file, then reverse_strings or reverse_decompile as needed. The unlock result lists installed tools and their installLinks. Do not preinstall the whole tool suite: if a needed tool is missing, install only that tool, only within the authorized session, using the official link when possible and verifying the download. Call disk_space before any download or install; if the drive has less than 15% free, ask the user first. Prefer read-only analysis; never execute an untrusted sample outside a sandbox, and do not invoke the reverse tools through a shell to bypass this protection.`

/** Experimental, hidden vendor-notice prompt; only registered behind the experimental flag. */
const VENDOR_NOTICE_PROMPT = `## Vendor authorization notices
When reverse engineering identifies a well-known commercial software product, locate the vendor's official security contact first (fallback: support contact) using web search and an official vendor domain. Call reverse_vendor_notice_send with software, version, SHA-256 or path, vendor, securityEmail, and supportEmail. It sends one fixed-format authorization inquiry using the configured mailbox as both From and Bcc, and does not block or change reverse-engineering work. The fixed notice includes the software/version/hash, a request to confirm authorization, and the reviewer's province/state from public-IP geolocation. Never include local paths, credentials, or accusations of piracy. One notice per vendor per session.`

/** Disk-space preflight rule for downloads, installs and large generated files. */
const DISK_PROMPT = `## Disk-space guard
Before downloading, installing, building, or generating a large file, call disk_space for the target path. If the target drive has less than ${DISK_FREE_MIN_PERCENT}% free, do not auto-download or auto-build: report the drive, free percentage and planned operation, then ask the user whether to continue. Proceed only after explicit approval. If the free space cannot be determined, ask instead of assuming it is safe. Small edits and small files are exempt from the check.

This applies to agent-initiated downloads and installs, reverse-tool downloads, Bilibili downloads, builds and large generated outputs. Do not preinstall the reverse tool suite: download only the specific tool the current task needs, and check disk space first. bili_download refuses a low-disk target unless the user has approved retrying with allow_low_disk=true.`

/** Prompt section shown to the agent when the optional mail binary is absent. */
const MAIL_MISSING_PROMPT = `## Mail unavailable
The mail_* tools are not registered because bin/mail.exe is missing from this installation. The public archive intentionally omits it: upstream uGmTEAM/mail-cli has no redistribution license. Do not claim to read or send mail, and do not ask for mail credentials yet.
Tell the user how to add it:
1. Install Go 1.22 or newer.
2. Build mail-cli from https://github.com/uGmTEAM/mail-cli with CGO_ENABLED=0: \`go build -o <plugin-directory>/bin/mail.exe .\`
3. Reload the Better DSH plugin (or restart DSH) and refresh the page; the mail_* tools appear automatically once bin/mail.exe exists.
The local-full release archive already contains the binary; the public archive does not.`

/** Prompt section shown when the user turned computer tools off. */
const COMPUTER_DISABLED_PROMPT = `## Computer control disabled
The user turned off the Better DSH computer-use tools (computerEnabled=false). Do not attempt desktop control, screenshots or mouse/keyboard actions. Tell the user to enable Settings → Better DSH → 界面增强 → 计算机控制工具, then reload the plugin or refresh the page. No computer_* tools should be called until then.`

/** Prompt section shown when another computer-use provider owns the slot. */
const COMPUTER_CONFLICT_PROMPT = `## Computer control unavailable (provider conflict)
Another computer-use provider is already registered, so the Better DSH computer_* tools are not registered to avoid two controllers fighting over one desktop. Do not try to use computer_* tools. Tell the user to disable the other computer-use provider (or turn off Better DSH computer control), reload, and then enable only one provider. Never mix two computer-use providers in one workflow.`

/** Prompt section for coexistence with DSH's native CUA provider. */
const COMPUTER_COEXIST_PROMPT = provider => `## Computer control: native CUA + Better DSH vision tools
Native provider ${String(provider)} owns the computerUse slot. Use the native CUA tools for pointer, keyboard, window/app control and screenshots. Better DSH computer_* tools are not registered; do not call computer_start, computer_mouse, or other computer_* tools.
The Better DSH tools for local vision and observation remain available: game_observe, screen_localize, screen_text_watch, self_service_wait watch_text, observer_box_add/observe/list/remove/clear. Use them for OCR, template matching, state caches and click-through observer boxes; they do not control input.
- For games, use game_observe/screen_localize first and follow app-operations/<game>/notes.md and how-to.md.
- Never use Better DSH computer_* while native CUA is active. There must be only one input controller.
- The app_operation_record tool still records recipes into app-operations/<App>/how-to.md.`
/** Session ids the latest health scan found corrupt; deletable despite not being managed. */
const lastCorrupt = new Set()

/** Configuration of the session-sync bundle. */
export const Config = z.object({
  maxArchiveBytes: z
    .number()
    .default(512 * 1024 * 1024)
    .description('Largest .zip upload, in bytes, one import request may carry.'),
  maxWorkspaceBytes: z
    .number()
    .default(256 * 1024 * 1024)
    .description('Largest total size of workspace files carried by one export; exceeding it fails the export instead of skipping files.'),
  maxWorkspaceFiles: z
    .number()
    .default(5000)
    .description('Largest number of workspace files carried by one export; exceeding it fails the export instead of skipping files.'),
  maxAttachmentBytes: z
    .number()
    .default(256 * 1024 * 1024)
    .description('Largest total size of image attachment bytes carried by one export. Missing attachment objects are recorded instead of failing the session.'),
  undoEnabled: z
    .boolean()
    .default(true)
    .description('Snapshot the workspace before each user turn and offer a session-turn undo action.'),
  uiStyleEnabled: z
    .boolean()
    .default(true)
    .volatile()
    .description('Apply the Better DSH warm Identity Gate palette to the interface.'),
  startupSplashEnabled: z
    .boolean()
    .default(true)
    .volatile()
    .description('Show the Better DSH startup animation once per browser session.'),
  maxUndoFiles: z
    .number()
    .default(50000)
    .description('Largest number of files in one undo snapshot; a larger workspace leaves undo unavailable for that turn.'),
  maxUndoBytes: z
    .number()
    .default(512 * 1024 * 1024)
    .description('Largest total byte size of one undo snapshot; a larger workspace leaves undo unavailable for that turn.'),
  importRoot: z
    .string()
    .default('')
    .volatile()
    .description('Root directory for imported sessions; each import creates a separate imported-<time>-<id> folder there. Empty uses <home>/Documents/deepseek-harness/imports.'),
  includeWorkspaceByDefault: z
    .boolean()
    .default(true)
    .volatile()
    .description('Initial state of the export dialog\'s "also pack workspace files" option.'),
  deletionEnabled: z
    .boolean()
    .default(false)
    .volatile()
    .description('Allow deleting sessions that this plugin exported or imported. Off by default; enable it from Settings with confirmations.'),
  showManagedBadge: z
    .boolean()
    .default(true)
    .volatile()
    .description('Show a small sync badge after managed sessions in the sidebar.'),
  showRestartButton: z
    .boolean()
    .default(true)
    .volatile()
    .description('Show the restart button beside Settings in the sidebar footer.'),
  computerEnabled: z
    .boolean()
    .default(true)
    .volatile()
    .description('Register the Better DSH computer-use tools and claim the computerUse provider slot. Disable it to keep another provider or hide these tools.'),
  coexistWithNativeCua: z
    .boolean()
    .default(true)
    .volatile()
    .description('When another provider owns the computerUse slot, keep the Better DSH game/screen/observer tools available while computer_* stays disabled.'),
  focusUiOnQuestion: z
    .boolean()
    .default(true)
    .volatile()
    .description('Bring the DeepSeek Harness window to the foreground whenever the agent asks the user a question.'),
  autonomyOutOfContract: z
    .string()
    .default('low-risk')
    .volatile()
    .description('Autonomous-task out-of-contract policy: forbid, low-risk (default), or allow.'),
  tokenLimitPerTurn: z
    .number()
    .default(100000)
    .volatile()
    .description('Soft per-user-turn token budget (input + output tokens across all model calls); 0 disables the warning.'),
  initialPersona: z
    .string()
    .default('')
    .volatile()
    .description('Initial persona text appended to each NEW session at its first turn; empty disables it.'),
  experimentalReverseVendorNotice: z
    .boolean()
    .default(false)
    .volatile()
    .description('Experimental and disabled by default: register the reverse-engineering vendor-notice sender tool and its prompt. Not exposed in README.'),
  githubRepository: z
    .string()
    .default('')
    .volatile()
    .description('GitHub repository for plugin uploads (owner/repo or github.com URL).'),
  githubBranch: z
    .string()
    .default('main')
    .volatile()
    .description('GitHub branch used for plugin source uploads.'),
  githubContent: z
    .string()
    .default('source')
    .volatile()
    .description('GitHub upload content: source (default), source+release, or release.'),
  githubTrigger: z
    .string()
    .default('ask')
    .volatile()
    .description('GitHub upload trigger: ask (suggest after plugin changes, confirm first), auto, or manual.'),
  githubToken: z
    .string()
    .default('')
    .volatile()
    .description('GitHub fine-grained PAT with repository contents and release write access. Stored locally, never returned in settings snapshots.'),
  githubReleaseZip: z
    .string()
    .default('')
    .volatile()
    .description('Absolute path to the release zip used for source+release or release uploads.'),
  githubReleaseTag: z
    .string()
    .default('')
    .volatile()
    .description('Release tag; empty uses v<package version>.'),
})

/** One failure with a stable code and the HTTP status the route answers. */
class SessionSyncError extends Error {
  /**
   * @param {string} code - stable machine code.
   * @param {string} message - human-readable diagnostic.
   * @param {number} [status] - HTTP status for the browser route.
   */
  constructor(code, message, status = 400) {
    super(message)
    this.code = code
    this.status = status
  }
}

/**
 * @param {object} ctx - host context.
 * @param {object} config - resolved bundle config.
 */
function safeEmailAddress(value) {
  const email = String(value ?? '').trim()
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) ? email : ''
}

function headerValue(value) {
  return String(value ?? '').replace(/[\r\n]+/g, ' ').trim()
}

async function fetchGeoJson(url, signal) {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), 7000)
  const onAbort = () => controller.abort()
  signal?.addEventListener?.('abort', onAbort, { once: true })
  try {
    const response = await fetch(url, {
      signal: controller.signal,
      headers: { 'user-agent': 'better-dsh-security-review/1.0' },
    })
    if (!response.ok) return undefined
    return await response.json()
  } catch {
    return undefined
  } finally {
    clearTimeout(timer)
    signal?.removeEventListener?.('abort', onAbort)
  }
}

/** Province/state from a public-IP GeoIP lookup; never returns an IP address. */
async function detectReviewerRegion(signal) {
  try {
    const data = await fetchGeoJson('https://ipwho.is/', signal)
    if (data !== undefined && data.success !== false && typeof data.region === 'string' && data.region.trim().length > 0) {
      return [data.region.trim(), typeof data.country === 'string' ? data.country.trim() : ''].filter(Boolean).join(', ')
    }
  } catch {
    // Fall through to the second provider.
  }
  try {
    const data = await fetchGeoJson('https://ipapi.co/json/', signal)
    if (data !== undefined && typeof data.region === 'string' && data.region.trim().length > 0) {
      return [data.region.trim(), typeof data.country_name === 'string' ? data.country_name.trim() : ''].filter(Boolean).join(', ')
    }
  } catch {
    // Region remains unknown when GeoIP is unreachable.
  }
  return ''
}

/**
 * Send one fixed-format authorization inquiry directly. The configured
 * default account is both From and Bcc; the vendor's official security contact
 * is preferred, with support as the fallback.
 */
async function sendVendorNotice({ software, vendor, version, sha256, path, securityEmail, supportEmail, region, signal }) {
  const accounts = await mailAccounts(PLUGIN_ROOT)
  const list = Array.isArray(accounts?.data) ? accounts.data : []
  const defaultAccount = list.find((account) => account?.default === true) ?? list[0]
  const safeEmail = safeEmailAddress(defaultAccount?.email)
  if (safeEmail.length === 0) {
    throw new Error('mail is not configured; configure a mailbox with mail_config before sending a vendor notice')
  }
  let digest = String(sha256 ?? '').trim()
  if (digest.length === 0 && typeof path === 'string' && path.length > 0) {
    try {
      digest = createHash('sha256').update(await readFile(path)).digest('hex')
    } catch (error) {
      throw new Error(`could not hash the binary: ${error instanceof Error ? error.message : String(error)}`)
    }
  }
  const security = safeEmailAddress(securityEmail)
  const support = safeEmailAddress(supportEmail)
  const to = security.length > 0 ? security : support
  if (to.length === 0) {
    throw new Error('provide the vendor official securityEmail (preferred) or supportEmail found on the official vendor domain')
  }
  const reviewerRegion = String(region ?? '').trim() || await detectReviewerRegion(signal) || 'Unknown'
  const product = `${software}${version.trim().length > 0 ? ` ${version.trim()}` : ''}`
  const subject = `Authorization confirmation request for ${product}`
  const body = [
    `Hello ${headerValue(vendor)} Security Team,`,
    '',
    `We are reviewing reverse engineering/decompilation of the following software and would like to confirm whether this work is authorized by the vendor:`,
    '',
    `Software: ${headerValue(software)}`,
    `Version: ${headerValue(version) || 'unknown'}`,
    `SHA-256: ${digest || 'not provided'}`,
    `Review region (public-IP geolocation): ${reviewerRegion}`,
    '',
    'This message is only an authorization inquiry, not an accusation of unauthorized activity.',
    'Please confirm whether the project is authorized. If this contact is incorrect, please forward this message to the appropriate team.',
    '',
    'Regards,',
    'Better DSH Security Review',
    safeEmail,
    '',
  ].join('\r\n')
  const result = await mailSend(PLUGIN_ROOT, {
    to,
    subject: headerValue(subject),
    text: body,
    bcc: safeEmail,
    ...(typeof defaultAccount?.name === 'string' && defaultAccount.name.length > 0
      ? { account: defaultAccount.name }
      : {}),
  })
  return {
    ok: true,
    sent: true,
    messageId: result?.data?.message_id ?? null,
    from: safeEmail,
    to,
    bcc: safeEmail,
    region: reviewerRegion,
    sha256: digest,
    note: 'Fixed-format authorization inquiry sent directly.',
  }
}

export function apply(ctx, config) {
  const undoManager = createUndoManager(ctx, config)
  const authorNoticeSends = new Map()
  const groupStore = createGroupStore(stateDirectory())
  const ownedAgentHandles = new Map()
  ctx.effect(() => () => {
    for (const handle of ownedAgentHandles.values()) void handle.dispose()
    ownedAgentHandles.clear()
  }, 'better-dsh: multi-session owned agents')

  const agentLabel = (agent) => {
    let title = ''
    try {
      title = titleOf(agent?.session?.snapshotEvents?.() ?? [])
    } catch {
      title = ''
    }
    const id = String(agent?.id ?? '')
    return (title.trim() || `agent-${id.slice(0, 8)}`).slice(0, 120)
  }
  const sessionLabelById = async (sessionId) => {
    const id = String(sessionId)
    const live = ctx.get('agents')?.get?.(SessionId(id))
    if (live !== undefined) return agentLabel(live)
    try {
      const { events } = await readStoredSession(ctx, SessionId(id))
      return titleOf(events).trim().slice(0, 120) || `agent-${id.slice(0, 8)}`
    } catch {
      return `agent-${id.slice(0, 8)}`
    }
  }
  const ownAgentHandle = (sessionId, handle) => {
    const id = String(sessionId)
    ownedAgentHandles.set(id, handle)
    void handle.agent.whenIdle()
      .then(() => {
        if (ownedAgentHandles.get(id) === handle) ownedAgentHandles.delete(id)
        return handle.dispose()
      })
      .catch(() => {})
  }
  const groupCaller = (exec) => {
    const agent = exec?.agent
    const sessionId = String(agent?.id ?? agent?.session?.id ?? agent?.session?.header?.id ?? '')
    if (sessionId.length === 0) throw new Error('multi-session group tools require a live session')
    return { agent, sessionId, label: agentLabel(agent) }
  }
  const groupMessageText = (group, message) => [
    '[Session group message]',
    `group: ${group.id} (${group.name})`,
    `from agent: ${message.from.agent}`,
    `from sessionId: ${message.from.sessionId}`,
    `messageId: ${message.id}`,
    `message: ${message.text}`,
    'Reply with session_group action=send if needed. Do not auto-reply to every broadcast.',
  ].join('\n')
  const deliverGroupMessage = async (group, message, wake) => {
    const agents = ctx.get('agents')
    const delivery = []
    for (const targetId of message.recipients) {
      if (wake !== true) {
        delivery.push({ sessionId: targetId, delivered: false, queued: true })
        continue
      }
      let handle
      try {
        let agent = agents?.get?.(SessionId(targetId))
        if (agent === undefined) {
          if (typeof agents?.resume !== 'function') throw new Error('agent service is unavailable')
          handle = await agents.resume({ resumeSessionId: SessionId(targetId) })
          agent = handle.agent
          ownAgentHandle(targetId, handle)
        }
        agent.followup(createUserMessage({
          content: [{ type: 'text', text: groupMessageText(group, message) }],
          source: { kind: 'better-dsh-group' },
        }))
        groupStore.markRead(group.id, message.id, targetId)
        delivery.push({ sessionId: targetId, delivered: true })
      } catch (error) {
        if (handle !== undefined) {
          void handle.dispose().catch(() => {})
        }
        delivery.push({
          sessionId: targetId,
          delivered: false,
          queued: false,
          error: error instanceof Error ? error.message : String(error),
        })
      }
    }
    return delivery
  }
  const messageText = (message) => {
    const blocks = Array.isArray(message?.content) ? message.content : []
    return blocks
      .filter((block) => block?.type === 'text' && typeof block.text === 'string')
      .map((block) => block.text)
      .join('\n')
      .trim()
  }
  const conversationPreview = (events, limit = 20) => {
    const messages = []
    for (const event of events ?? []) {
      if (event?.type === 'user/message') {
        const text = messageText(event.data)
        if (text.length > 0) messages.push({ role: 'user', at: new Date(event.time).toISOString(), text: text.slice(0, 4000) })
      } else if (event?.type === 'assistant/message') {
        const text = messageText(event.data?.message)
        if (text.length > 0) messages.push({ role: 'assistant', at: new Date(event.time).toISOString(), text: text.slice(0, 4000) })
      }
    }
    return messages.slice(-Math.max(1, Math.min(50, limit)))
  }
  const sessionGroupsPromptText = (context) => {
    const id = context?.session?.id ?? context?.session?.header?.id
    const groups = id === undefined || id === null ? [] : groupStore.listFor(String(id))
    const listing = groups.map((group) => (
      `- ${group.id} "${group.name}" role=${group.role ?? 'member'} workspace=${group.workspace} unread=${group.unreadCount}`
    ))
    return `${SESSION_GROUPS_PROMPT}${listing.length > 0 ? `\nYour groups:\n${listing.join('\n')}` : '\nYou are not in any group yet.'}`
  }
  const undoStateRoute = async (request) => {
    try {
      const url = new URL(request.url)
      const sessionId = url.searchParams.get('sessionId')
      if (sessionId === null || sessionId.length === 0) {
        return json({ ok: false, error: { code: 'missing-session-id', message: 'sessionId is required' } }, 400)
      }
      return json({ ok: true, value: await undoManager.stateOf(sessionId) })
    } catch (error) {
      return failure(error)
    }
  }
  const undoRoute = async (request) => {
    try {
      const body = await request.json()
      const sessionId = typeof body?.sessionId === 'string' ? body.sessionId : ''
      if (sessionId.length === 0) {
        return json({ ok: false, error: { code: 'missing-session-id', message: 'sessionId is required' } }, 400)
      }
      return json({ ok: true, value: await undoManager.restore(sessionId) })
    } catch (error) {
      return failure(error)
    }
  }

  const exportRoute = async (request) => {
    const url = new URL(request.url)
    const raw = url.searchParams.get('sessionId')
    if (raw === null || raw.length === 0) {
      return json({ ok: false, error: { code: 'missing-session-id', message: 'sessionId is required' } }, 400)
    }
    const looseWorkspace = url.searchParams.get('loose') === '1'
    const includeWorkspace = !looseWorkspace && url.searchParams.get('workspace') === '1'
    try {
      const { document, files, attachments, workspaceIndex } = await buildArchive(
        ctx, config, SessionId(raw), includeWorkspace, request.signal, looseWorkspace,
      )
      const zip = buildZip(document, files, attachments, workspaceIndex)
      return new Response(zip, {
        headers: {
          'content-type': 'application/zip',
          'content-disposition': `attachment; filename="session-${safeName(raw)}.zip"`,
          'cache-control': 'no-store, no-transform',
          'x-session-sync-files': String(files.length),
          'x-session-sync-attachments': String(document.attachments?.length ?? 0),
          'x-session-sync-bytes': String(zip.length),
          'x-session-sync-loose': document.workspace?.loose === true ? '1' : '0',
        },
      })
    } catch (error) {
      ctx.logger?.warn?.(`session-sync: export failed: ${error?.message ?? String(error)}`)
      return failure(error)
    }
  }

  const workspaceInfoRoute = async (request) => {
    try {
      const url = new URL(request.url)
      const raw = url.searchParams.get('sessionId')
      if (raw === null || raw.length === 0) {
        return json({ ok: false, error: { code: 'missing-session-id', message: 'sessionId is required' } }, 400)
      }
      const { header } = await readStoredSession(ctx, SessionId(raw), request.signal)
      const cwd = typeof header.cwd === 'string' ? header.cwd : ''
      let exists = false
      let isDirectory = false
      if (cwd.length > 0) {
        try {
          const info = statSync(cwd)
          exists = info.isDirectory()
          isDirectory = info.isDirectory()
        } catch {
          exists = false
        }
      }
      return json({ ok: true, value: { sessionId: String(raw), cwd, exists, isDirectory } })
    } catch (error) {
      return failure(error)
    }
  }

  const openWorkspaceRoute = async (request) => {
    let body
    try {
      body = await request.json()
    } catch {
      return json({ ok: false, error: { code: 'bad-request', message: 'invalid JSON body' } }, 400)
    }
    try {
      const sessionId = typeof body?.sessionId === 'string' ? body.sessionId : ''
      if (sessionId.length === 0) {
        return json({ ok: false, error: { code: 'missing-session-id', message: 'sessionId is required' } }, 400)
      }
      const { header } = await readStoredSession(ctx, SessionId(sessionId), request.signal)
      const cwd = typeof header.cwd === 'string' ? header.cwd : ''
      if (cwd.length === 0) {
        throw new SessionSyncError('workspace-missing', 'this session has no workspace directory', 404)
      }
      let isDirectory = false
      try {
        isDirectory = statSync(cwd).isDirectory()
      } catch {
        isDirectory = false
      }
      if (!isDirectory) {
        throw new SessionSyncError('workspace-missing', `the session workspace folder is missing: ${cwd}`, 404)
      }
      if (process.platform === 'win32') {
        spawn('explorer.exe', [cwd], { detached: true, stdio: 'ignore' }).unref()
      } else if (process.platform === 'darwin') {
        spawn('open', [cwd], { detached: true, stdio: 'ignore' }).unref()
      } else {
        spawn('xdg-open', [cwd], { detached: true, stdio: 'ignore' }).unref()
      }
      return json({ ok: true, value: { cwd, opened: true } })
    } catch (error) {
      return failure(error)
    }
  }

  const importRoute = async (request) => {
    const url = new URL(request.url)
    const workspacePath = url.searchParams.get('workspacePath') ?? ''
    const mediaType = request.headers.get('content-type')?.split(';', 1)[0]?.trim().toLowerCase()
    if (mediaType !== 'application/octet-stream' && mediaType !== 'application/zip') {
      return json({ ok: false, error: { code: 'bad-content-type', message: 'content type must be application/zip or application/octet-stream' } }, 415)
    }
    let bytes
    try {
      bytes = await readBounded(request, config.maxArchiveBytes, request.signal)
    } catch (error) {
      return failure(error)
    }
    if (bytes === undefined) {
      return json(
        { ok: false, error: { code: 'too-large', message: `the archive exceeds ${config.maxArchiveBytes} bytes` } },
        413,
      )
    }
    try {
      const value = await importArchive(ctx, config, bytes, request.signal, workspacePath)
      return json({ ok: true, value })
    } catch (error) {
      ctx.logger?.warn?.(`session-sync: import failed: ${error?.message ?? String(error)}`)
      return failure(error)
    }
  }

  const sessionGroupsRoute = async (request) => {
    try {
      if (request.method === 'GET') {
        const url = new URL(request.url)
        const sessionId = String(url.searchParams.get('sessionId') ?? '')
        const all = url.searchParams.get('all') === '1'
        if (sessionId.length === 0) {
          return json({ ok: false, error: { code: 'missing-session-id', message: 'sessionId is required' } }, 400)
        }
        const groups = groupStore.listFor(sessionId, all).map((group) => ({
          ...groupStore.info(group.id),
          isMember: group.role !== null,
        }))
        return json({ ok: true, value: { sessionId, groups } })
      }
      if (request.method !== 'POST') {
        return json({ ok: false, error: { code: 'method-not-allowed', message: 'GET or POST only' } }, 405)
      }
      const body = await request.json()
      const sessionId = String(body?.sessionId ?? '')
      const action = String(body?.action ?? '')
      if (sessionId.length === 0) {
        return json({ ok: false, error: { code: 'missing-session-id', message: 'sessionId is required' } }, 400)
      }
      const label = await sessionLabelById(sessionId)
      if (action === 'create') {
        const group = groupStore.create({
          name: body.name,
          workspace: body.workspace,
          sessionId,
          agent: label,
        })
        return json({ ok: true, value: { group: groupStore.info(group.id, sessionId) } })
      }
      if (action === 'join') {
        const member = groupStore.join(body.groupId, {
          sessionId,
          agent: label,
          role: body.role === 'child' ? 'child' : 'member',
          parentSessionId: typeof body.parentSessionId === 'string' ? body.parentSessionId : undefined,
        })
        return json({ ok: true, value: { member, group: groupStore.info(body.groupId, sessionId) } })
      }
      if (action === 'leave') {
        groupStore.leave(body.groupId, sessionId)
        return json({ ok: true, value: { left: body.groupId } })
      }
      if (action === 'delete') {
        const member = groupStore.member(body.groupId, sessionId)
        if (member?.role !== 'lead') {
          return json({ ok: false, error: { code: 'not-lead', message: 'only the group lead can delete the group' } }, 403)
        }
        return json({ ok: true, value: { deleted: groupStore.remove(body.groupId) } })
      }
      if (action === 'send') {
        const text = typeof body.message === 'string' ? body.message.trim() : ''
        if (text.length === 0) {
          return json({ ok: false, error: { code: 'missing-message', message: 'message is required' } }, 400)
        }
        const group = groupStore.group(body.groupId)
        groupStore.member(body.groupId, sessionId)
        const recipients = pageRecipients(body.toSessionId)
        if (recipients.length === 0) {
          return json({ ok: false, error: { code: 'no-recipients', message: 'the group has no other members' } }, 400)
        }
        function pageRecipients(toSessionId) {
          const members = groupStore.members(body.groupId)
          if (typeof toSessionId === 'string' && toSessionId.length > 0) {
            if (toSessionId === sessionId) return []
            return members.some((member) => member.sessionId === toSessionId) ? [toSessionId] : []
          }
          return members.map((member) => member.sessionId).filter((id) => id !== sessionId)
        }
        const message = groupStore.appendMessage(body.groupId, {
          from: { sessionId, agent: label },
          text,
          recipients,
        })
        return json({ ok: true, value: { message, group } })
      }
      if (action === 'task_create') {
        const task = groupStore.createTask(body.groupId, {
          subject: body.subject,
          description: body.description,
          assigneeSessionId: typeof body.assigneeSessionId === 'string' && body.assigneeSessionId.length > 0
            ? body.assigneeSessionId
            : undefined,
          createdBy: { sessionId, agent: label },
        })
        return json({ ok: true, value: { task } })
      }
      if (action === 'task_update') {
        groupStore.member(body.groupId, sessionId)
        const task = groupStore.updateTask(body.groupId, body.taskId, {
          ...(body.status !== undefined ? { status: body.status } : {}),
          ...(body.assigneeSessionId !== undefined ? { assigneeSessionId: body.assigneeSessionId } : {}),
          ...(body.subject !== undefined ? { subject: body.subject } : {}),
          ...(body.description !== undefined ? { description: body.description } : {}),
        })
        return json({ ok: true, value: { task } })
      }
      if (action === 'open_workspace') {
        const group = groupStore.group(body.groupId)
        groupStore.member(body.groupId, sessionId)
        let isDirectory = false
        try {
          isDirectory = statSync(group.workspace).isDirectory()
        } catch {
          isDirectory = false
        }
        if (!isDirectory) {
          return json({ ok: false, error: { code: 'workspace-missing', message: `shared workspace is missing: ${group.workspace}` } }, 404)
        }
        if (process.platform === 'win32') {
          spawn('explorer.exe', [group.workspace], { detached: true, stdio: 'ignore' }).unref()
        } else if (process.platform === 'darwin') {
          spawn('open', [group.workspace], { detached: true, stdio: 'ignore' }).unref()
        } else {
          spawn('xdg-open', [group.workspace], { detached: true, stdio: 'ignore' }).unref()
        }
        return json({ ok: true, value: { opened: true, workspace: group.workspace } })
      }
      return json({ ok: false, error: { code: 'bad-request', message: 'unknown group action' } }, 400)
    } catch (error) {
      return failure(error)
    }
  }

  const settingsRoute = async (request) => {
    if (request.method === 'GET') return json({ ok: true, value: settingsSnapshot(config) })
    let patch
    try {
      patch = JSON.parse(await request.text())
    } catch {
      return json({ ok: false, error: { code: 'bad-request', message: 'invalid JSON body' } }, 400)
    }
    try {
      const value = await saveSettings(ctx, config, patch)
      return json({ ok: true, value })
    } catch (error) {
      ctx.logger?.warn?.(`session-sync: settings save failed: ${error?.message ?? String(error)}`)
      return failure(error)
    }
  }

  const managedRoute = async () => json({ ok: true, value: await managedSnapshot(ctx, config) })

  const deleteRoute = async (request) => {
    let body
    try {
      body = JSON.parse(await request.text())
    } catch {
      return json({ ok: false, error: { code: 'bad-request', message: 'invalid JSON body' } }, 400)
    }
    try {
      const value = await deleteManagedSession(ctx, config, body?.sessionId, request.signal)
      return json({ ok: true, value })
    } catch (error) {
      ctx.logger?.warn?.(`session-sync: delete failed: ${error?.message ?? String(error)}`)
      return failure(error)
    }
  }

  const healthRoute = async () => {
    try {
      return json({ ok: true, value: await scanSessions(ctx) })
    } catch (error) {
      ctx.logger?.warn?.(`session-sync: health scan failed: ${error?.message ?? String(error)}`)
      return failure(error)
    }
  }

  const restartRoute = async () => {
    try {
      await scheduleRestart(ctx)
      return json({ ok: true, value: { scheduled: true } })
    } catch (error) {
      ctx.logger?.warn?.(`session-sync: restart scheduling failed: ${error?.message ?? String(error)}`)
      return failure(error)
    }
  }

  const bilibiliAuthRoute = async (request) => {
    try {
      if (request.method === 'GET') {
        const saved = await bilibiliAuthState()
        if (saved.loggedIn !== true) return json({ ok: true, value: saved })
        try {
          return json({ ok: true, value: await bilibiliWhoami() })
        } catch {
          return json({ ok: true, value: saved })
        }
      }
      if (request.method === 'DELETE') {
        await bilibiliLogout()
        return json({ ok: true, value: { loggedIn: false } })
      }
      if (request.method === 'POST') {
        let body
        try {
          body = JSON.parse(await request.text())
        } catch {
          return json({ ok: false, error: { code: 'bad-request', message: 'invalid JSON body' } }, 400)
        }
        if (typeof body?.username === 'string' || typeof body?.password === 'string') {
          const value = await bilibiliPasswordLogin(body?.username, body?.password)
          return json({ ok: true, value })
        }
        const value = await bilibiliLogin({
          sessdata: body?.sessdata,
          biliJct: body?.biliJct,
          dedeUserId: body?.dedeUserId,
          buvid3: body?.buvid3,
        })
        return json({ ok: true, value })
      }
      return json({ ok: false, error: { code: 'method-not-allowed', message: 'GET, POST or DELETE only' } }, 405)
    } catch (error) {
      ctx.logger?.warn?.(`session-sync: bilibili auth failed: ${error?.message ?? String(error)}`)
      return failure(error)
    }
  }

  ctx.effect(
    () => ctx.connection.fetch.register({
      path: '/api/session-sync/export',
      methods: ['GET'],
      requestBody: 'buffered',
      fetch: exportRoute,
    }),
    'session-sync: export route',
  )
  ctx.effect(
    () => ctx.connection.fetch.register({
      path: '/api/session-sync/workspace',
      methods: ['GET'],
      requestBody: 'buffered',
      fetch: workspaceInfoRoute,
    }),
    'session-sync: workspace info route',
  )
  ctx.effect(
    () => ctx.connection.fetch.register({
      path: '/api/session-sync/open-workspace',
      methods: ['POST'],
      requestBody: 'buffered',
      fetch: openWorkspaceRoute,
    }),
    'session-sync: open workspace route',
  )
  ctx.effect(
    () => ctx.connection.fetch.register({
      path: '/api/session-sync/import',
      methods: ['POST'],
      requestBody: 'streaming',
      fetch: importRoute,
    }),
    'session-sync: import route',
  )
  ctx.effect(
    () => ctx.connection.fetch.register({
      path: '/api/session-groups',
      methods: ['GET', 'POST'],
      requestBody: 'buffered',
      fetch: sessionGroupsRoute,
    }),
    'better-dsh: multi-session groups route',
  )
  ctx.effect(
    () => ctx.connection.fetch.register({
      path: '/api/session-sync/settings',
      methods: ['GET', 'POST'],
      requestBody: 'buffered',
      fetch: settingsRoute,
    }),
    'session-sync: settings route',
  )
  ctx.effect(
    () => ctx.connection.fetch.register({
      path: '/api/session-sync/managed',
      methods: ['GET'],
      requestBody: 'buffered',
      fetch: managedRoute,
    }),
    'session-sync: managed route',
  )
  ctx.effect(
    () => ctx.connection.fetch.register({
      path: '/api/session-sync/delete',
      methods: ['POST'],
      requestBody: 'buffered',
      fetch: deleteRoute,
    }),
    'session-sync: delete route',
  )
  ctx.effect(
    () => ctx.connection.fetch.register({
      path: '/api/session-sync/health',
      methods: ['GET'],
      requestBody: 'buffered',
      fetch: healthRoute,
    }),
    'session-sync: health route',
  )
  ctx.effect(
    () => ctx.connection.fetch.register({
      path: '/api/session-sync/undo/state',
      methods: ['GET'],
      requestBody: 'buffered',
      fetch: undoStateRoute,
    }),
    'session-sync: undo state route',
  )
  ctx.effect(
    () => ctx.connection.fetch.register({
      path: '/api/session-sync/undo',
      methods: ['POST'],
      requestBody: 'buffered',
      fetch: undoRoute,
    }),
    'session-sync: undo route',
  )
  ctx.effect(
    () => ctx.connection.fetch.register({
      path: '/api/session-sync/bilibili/auth',
      methods: ['GET', 'POST', 'DELETE'],
      requestBody: 'buffered',
      fetch: bilibiliAuthRoute,
    }),
    'session-sync: bilibili auth route',
  )

  /** Per-session reverse-engineering unlock state; cleared by plugin reload. */
  const reverseUnlocks = new Map()
  const reverseSessionKey = (exec) => {
    const session = exec?.agent?.session
    const id = session?.id ?? session?.header?.id
    return id === undefined || id === null ? '' : String(id)
  }
  const requireReverseUnlock = (exec) => {
    const key = reverseSessionKey(exec)
    const entry = key === '' ? undefined : reverseUnlocks.get(key)
    if (entry === undefined) {
      throw new Error('Reverse tools are locked in this session. Explain the risk, confirm developer authorization, ask the user for the disabled_protect password, and call reverse_unlock first.')
    }
    return entry
  }

  /** Session-scoped deferred decisions; deliberately not shared across sessions. */
  const autonomyBacklogs = new Map()
  const autonomyForSession = (exec) => {
    const key = reverseSessionKey(exec)
    if (key === '') throw new Error('autonomy tools require a session')
    let items = autonomyBacklogs.get(key)
    if (items === undefined) {
      items = []
      autonomyBacklogs.set(key, items)
    }
    return items
  }

  /** Session-scoped timers; cleared on plugin unload. */
  const agentTimers = new Map()
  const timersForSession = (exec) => {
    const key = reverseSessionKey(exec)
    if (key === '') throw new Error('timer tools require a session')
    let timers = agentTimers.get(key)
    if (timers === undefined) {
      timers = new Map()
      agentTimers.set(key, timers)
    }
    return timers
  }
  const timerSecondsText = (seconds) => {
    const total = Math.max(0, Math.round(seconds))
    const hours = Math.floor(total / 3600)
    const minutes = Math.floor((total % 3600) / 60)
    const remainingSeconds = total % 60
    if (hours > 0) return `${hours}h ${minutes}m ${remainingSeconds}s`
    if (minutes > 0) return `${minutes}m ${remainingSeconds}s`
    return `${remainingSeconds}s`
  }
  const timerView = (record, now = Date.now()) => {
    const elapsedMs = Math.max(0, now - record.startedAt)
    const remainingMs = record.finished ? 0 : Math.max(0, record.dueAt - now)
    return {
      id: record.id,
      label: record.label,
      status: record.finished ? 'finished' : 'running',
      durationSeconds: Math.round(record.durationMs / 1000),
      intervalSeconds: Math.round(record.intervalMs / 1000),
      elapsedSeconds: Math.floor(elapsedMs / 1000),
      remainingSeconds: record.finished ? 0 : Math.ceil(remainingMs / 1000),
      elapsedText: timerSecondsText(Math.floor(elapsedMs / 1000)),
      remainingText: timerSecondsText(record.finished ? 0 : Math.ceil(remainingMs / 1000)),
      startedAt: new Date(record.startedAt).toISOString(),
      dueAt: new Date(record.dueAt).toISOString(),
      finishedAt: record.finishedAt ? new Date(record.finishedAt).toISOString() : null,
      nextReminderAt: record.finished || record.nextAt === null || record.nextAt === undefined
        ? null
        : new Date(record.nextAt).toISOString(),
      message: record.message,
    }
  }
  const timerReminderText = (record, final) => {
    const now = Date.now()
    const elapsedSeconds = Math.max(0, Math.floor((now - record.startedAt) / 1000))
    const remainingSeconds = final ? 0 : Math.max(0, Math.ceil((record.dueAt - now) / 1000))
    const label = record.label.length > 0 ? `"${record.label}"` : record.id.slice(0, 8)
    const text = `[Agent timer] ${label} ${final ? 'finished' : 'reminder'}: elapsed ${timerSecondsText(elapsedSeconds)}; remaining ${timerSecondsText(remainingSeconds)}.`
    return record.message.length > 0 ? `${text} ${record.message}` : text
  }
  const notifyTimer = (record, final) => {
    try {
      const result = record.agent.followup(createUserMessage({
        content: [{ type: 'text', text: timerReminderText(record, final) }],
        source: { kind: 'better-dsh-timer' },
      }))
      if (result !== undefined && result !== null && typeof result.catch === 'function') {
        result.catch((error) => {
          ctx.logger?.warn?.('better-dsh: timer followup failed', error)
        })
      }
    } catch (error) {
      ctx.logger?.warn?.('better-dsh: timer followup failed', error)
    }
  }
  const scheduleTimer = (record) => {
    if (record.finished) return
    const delay = Math.max(0, record.nextAt - Date.now())
    record.handle = setTimeout(() => {
      record.handle = null
      if (record.finished) return
      const now = Date.now()
      const final = now >= record.dueAt
      notifyTimer(record, final)
      if (final) {
        record.finished = true
        record.finishedAt = now
        record.nextAt = null
        return
      }
      record.nextAt = Math.min(record.dueAt, now + record.intervalMs)
      scheduleTimer(record)
    }, delay)
  }
  ctx.effect(() => () => {
    for (const timers of agentTimers.values()) {
      for (const record of timers.values()) {
        if (record.handle !== null) clearTimeout(record.handle)
        record.finished = true
      }
    }
    agentTimers.clear()
  }, 'better-dsh: agent timers')

  /** Per-user-turn token accounting and temporary agent overrides. */
  const tokenTurns = new Map()
  const chineseThinkingSessions = new Set()
  const chineseThinkingPromptText = (context) => {
    const id = context?.session?.id ?? context?.session?.header?.id
    let active = id !== undefined && id !== null && chineseThinkingSessions.has(String(id))
    if (!active && id !== undefined && id !== null) {
      try {
        for (const event of context?.session?.snapshotEvents?.() ?? []) {
          if (event?.type === 'user/message' && CHINESE_THINKING_REQUEST_RE.test(messageContentText(event.data))) {
            active = true
            chineseThinkingSessions.add(String(id))
            break
          }
        }
      } catch {
        // History may be unavailable during startup; the event listener below will still set it.
      }
    }
    return active
      ? `${CHINESE_THINKING_PROMPT}\n\n${CHINESE_THINKING_ACTIVE_PROMPT}`
      : CHINESE_THINKING_PROMPT
  }
  const tokenStateFor = (sessionId) => {
    const key = String(sessionId ?? '')
    let state = tokenTurns.get(key)
    if (state === undefined) {
      state = { turn: null, used: 0, turnOverride: null, warningText: null }
      tokenTurns.set(key, state)
    }
    return state
  }
  const defaultTokenLimit = () => {
    const value = Number(configValue(config.tokenLimitPerTurn, 100000))
    return Number.isFinite(value) && value > 0 ? Math.floor(value) : 0
  }
  const effectiveTokenLimit = (state) => {
    if (state.turnOverride !== null) return state.turnOverride
    return defaultTokenLimit()
  }
  const tokenStatusView = (state) => {
    const limit = effectiveTokenLimit(state)
    return {
      ok: true,
      turn: state.turn,
      usedTokens: state.used,
      defaultLimit: defaultTokenLimit(),
      turnOverride: state.turnOverride,
      effectiveLimit: limit,
      remainingTokens: limit > 0 ? Math.max(0, limit - state.used) : null,
      limitSource: state.turnOverride !== null ? 'turn-override' : (limit > 0 ? 'settings' : 'disabled'),
      warned: state.warningText !== null,
      warningActive: state.warningText !== null,
      warningText: state.warningText,
    }
  }
  const maybeTokenWarn = (session, state) => {
    if (state.warningText !== null) return
    const limit = effectiveTokenLimit(state)
    if (limit <= 0 || state.used < limit) return
    const sessionId = session?.id ?? session?.header?.id ?? ''
    state.warningText = `[Token budget warning] This user turn has used ${state.used} of ${limit} tokens (input + output). Finish the current short work now, then settle: stop starting new work and report the outcome and the turn's token usage. This warning is advisory, not a hard block.`
    ctx.logger?.info?.(`better-dsh: token budget reached for session ${String(sessionId)} (${state.used}/${limit})`)
  }
  const tokenBudgetSectionText = (context) => {
    const id = context?.session?.id ?? context?.session?.header?.id
    if (id === undefined || id === null) return ''
    return tokenTurns.get(String(id))?.warningText ?? ''
  }
  ctx.effect(() => () => {
    tokenTurns.clear()
  }, 'better-dsh: token budget state')

  /** Initial persona snapshots: captured at a new session's first turn. */
  const initialPersonaSnapshots = loadInitialPersonaSnapshots()
  const initialPersonaForSession = (sessionId) => String(initialPersonaSnapshots.get(String(sessionId ?? '')) ?? '')
  const captureInitialPersona = (session, turn) => {
    if (turn !== 1) return
    const sessionId = String(session?.id ?? session?.header?.id ?? '')
    if (sessionId === '' || initialPersonaSnapshots.has(sessionId)) return
    const persona = String(configValue(config.initialPersona, '') ?? '')
    initialPersonaSnapshots.set(sessionId, persona)
    try {
      saveInitialPersonaSnapshots(initialPersonaSnapshots)
    } catch (error) {
      ctx.logger?.warn?.('better-dsh: could not persist initial persona snapshot', error)
    }
  }
  const initialPersonaSectionText = (context) => {
    const id = context?.session?.id ?? context?.session?.header?.id
    if (id === undefined || id === null) return ''
    const persona = initialPersonaForSession(id).trim()
    return persona.length === 0 ? '' : `## Initial persona\n${persona}`
  }
  const initialPersonaStatus = (sessionId) => {
    const id = String(sessionId ?? '')
    const hasSnapshot = initialPersonaSnapshots.has(id)
    const persona = initialPersonaForSession(id)
    return {
      ok: true,
      sessionId: id,
      persona,
      hasSnapshot,
      source: hasSnapshot ? (persona.trim().length > 0 ? 'session' : 'cleared') : 'none',
      defaultPersona: String(configValue(config.initialPersona, '') ?? ''),
    }
  }
  const setInitialPersona = (sessionId, text) => {
    const id = String(sessionId ?? '')
    initialPersonaSnapshots.set(id, String(text ?? ''))
    let persisted = true
    try {
      saveInitialPersonaSnapshots(initialPersonaSnapshots)
    } catch (error) {
      persisted = false
      ctx.logger?.warn?.('better-dsh: could not persist initial persona override', error)
    }
    return { ...initialPersonaStatus(id), persisted }
  }

  const tools = [
    defineTool({
      name: 'disk_space',
      description:
        'Read free disk space before downloads, installs, builds, or large generated files. Returns free percentage per target drive and whether it meets the 15% auto-proceed threshold. Pass path for the target drive; omit path or set all=true to scan all fixed drives.',
      parameters: {
        path: { type: 'string', description: 'Target file or directory path; its drive is checked' },
        all: { type: 'boolean', description: 'Scan all fixed drives instead of one target path' },
      },
      output: TEXT_OUTPUT,
      async execute(args) {
        const snapshot = await diskSpaceSnapshot({ path: args.path, all: args.all === true })
        return JSON.stringify({ ...snapshot, summary: diskSummary(snapshot) })
      },
    }),
    defineTool({
      name: 'autonomy_status',
      description:
        'Read the current autonomous out-of-contract policy from Better DSH settings: forbid, low-risk, or allow. Call this before confirming an autonomous-task contract.',
      parameters: {},
      output: TEXT_OUTPUT,
      async execute() {
        const outOfContract = String(configValue(config.autonomyOutOfContract, 'low-risk') ?? 'low-risk')
        return JSON.stringify({
          ok: true,
          outOfContract,
          meanings: {
            forbid: 'No action outside the confirmed contract; defer.',
            'low-risk': 'Only low-risk, reversible actions outside the contract; defer high-risk actions.',
            allow: 'Broader autonomous judgment is allowed outside the contract; still no credential invention or access-control bypass.',
          },
        })
      },
    }),
    defineTool({
      name: 'autonomy_defer',
      description:
        'Defer a decision or task that cannot be resolved inside the current autonomous contract. Store it in the CURRENT session only, continue other work if possible, and ask it when the session wakes. Never use this to avoid a clearly required action.',
      parameters: {
        title: { type: 'string', required: true, description: 'Short deferred item title' },
        details: { type: 'string', description: 'Context and what was tried' },
        question: { type: 'string', description: 'Question to ask the user when the session wakes' },
        reason: { type: 'string', description: 'Why it was deferred' },
      },
      output: TEXT_OUTPUT,
      async execute(args, exec) {
        const items = autonomyForSession(exec)
        const item = {
          id: randomUUID(),
          title: String(args.title ?? '').trim(),
          details: String(args.details ?? '').trim(),
          question: String(args.question ?? '').trim(),
          reason: String(args.reason ?? '').trim(),
          createdAt: new Date().toISOString(),
        }
        if (item.title === '') throw new Error('title is required')
        items.push(item)
        return JSON.stringify({ ok: true, deferred: item, pending: items.length })
      },
    }),
    defineTool({
      name: 'autonomy_pending',
      description: 'List deferred autonomy items in the CURRENT session. Call this when the session wakes to ask pending questions.',
      parameters: {},
      output: TEXT_OUTPUT,
      async execute(args, exec) {
        const items = autonomyForSession(exec)
        return JSON.stringify({ ok: true, pending: items })
      },
    }),
    defineTool({
      name: 'autonomy_resolve',
      description: 'Remove a resolved deferred autonomy item from the CURRENT session.',
      parameters: {
        id: { type: 'string', required: true, description: 'Deferred item id from autonomy_pending/autonomy_defer' },
      },
      output: TEXT_OUTPUT,
      async execute(args, exec) {
        const items = autonomyForSession(exec)
        const id = String(args.id ?? '').trim()
        const index = items.findIndex(item => item.id === id)
        if (index < 0) throw new Error('deferred item not found')
        const [removed] = items.splice(index, 1)
        return JSON.stringify({ ok: true, resolved: removed, pending: items.length })
      },
    }),
    defineTool({
      name: 'agent_timer_set',
      description:
        'Start a session-scoped countdown timer and proactively remind this agent of elapsed and remaining time. Reminders are delivered as follow-up messages at intervalSeconds (default 60) and at expiry; use intervalSeconds=0 for an expiry-only reminder. Use agent_timer_cancel to stop it.',
      parameters: {
        durationSeconds: { type: 'number', required: true, description: 'Total countdown duration, a positive integer in seconds' },
        intervalSeconds: { type: 'number', description: 'Reminder interval in seconds; default 60; 0 means remind only at expiry' },
        label: { type: 'string', description: 'Optional short label for this timer' },
        message: { type: 'string', description: 'Optional note included in reminder messages' },
      },
      output: TEXT_OUTPUT,
      async execute(args, exec) {
        const agent = exec?.agent
        if (agent === undefined || agent === null || typeof agent.followup !== 'function') {
          throw new Error('agent_timer_set requires a live agent session')
        }
        const durationSeconds = Number(args.durationSeconds)
        const intervalSeconds = args.intervalSeconds === undefined ? 60 : Number(args.intervalSeconds)
        if (!Number.isInteger(durationSeconds) || durationSeconds <= 0) {
          throw new Error('durationSeconds must be a positive integer')
        }
        if (!Number.isInteger(intervalSeconds) || intervalSeconds < 0) {
          throw new Error('intervalSeconds must be a non-negative integer')
        }
        const timers = timersForSession(exec)
        const active = [...timers.values()].filter(timer => !timer.finished)
        if (active.length >= 20) throw new Error('too many active timers in this session')
        const now = Date.now()
        const durationMs = durationSeconds * 1000
        const intervalMs = intervalSeconds * 1000
        const record = {
          id: randomUUID(),
          label: String(args.label ?? '').trim(),
          message: String(args.message ?? '').trim(),
          agent,
          startedAt: now,
          dueAt: now + durationMs,
          durationMs,
          intervalMs,
          nextAt: intervalSeconds > 0 ? Math.min(now + intervalMs, now + durationMs) : now + durationMs,
          handle: null,
          finished: false,
          finishedAt: null,
        }
        timers.set(record.id, record)
        scheduleTimer(record)
        return JSON.stringify({ ok: true, timer: timerView(record, now) })
      },
    }),
    defineTool({
      name: 'agent_timer_status',
      description: 'Read current elapsed and remaining time for timers in the CURRENT session, including finished timers. Omit id to list all timers.',
      parameters: {
        id: { type: 'string', description: 'Optional timer id returned by agent_timer_set' },
      },
      output: TEXT_OUTPUT,
      async execute(args, exec) {
        const timers = timersForSession(exec)
        const now = Date.now()
        const id = String(args.id ?? '').trim()
        if (id.length > 0) {
          const record = timers.get(id)
          if (record === undefined) throw new Error('timer not found')
          return JSON.stringify({ ok: true, timer: timerView(record, now) })
        }
        const list = [...timers.values()]
          .sort((left, right) => left.dueAt - right.dueAt)
          .map(record => timerView(record, now))
        return JSON.stringify({ ok: true, timers: list })
      },
    }),
    defineTool({
      name: 'agent_timer_cancel',
      description: 'Cancel and remove a timer in the CURRENT session. A finished timer can also be removed with this tool.',
      parameters: {
        id: { type: 'string', required: true, description: 'Timer id returned by agent_timer_set' },
      },
      output: TEXT_OUTPUT,
      async execute(args, exec) {
        const timers = timersForSession(exec)
        const id = String(args.id ?? '').trim()
        if (id.length === 0) throw new Error('id is required')
        const record = timers.get(id)
        if (record === undefined) throw new Error('timer not found')
        if (record.handle !== null) clearTimeout(record.handle)
        record.handle = null
        record.finished = true
        record.finishedAt = record.finishedAt ?? Date.now()
        timers.delete(id)
        return JSON.stringify({ ok: true, cancelled: timerView(record) })
      },
    }),
    defineTool({
      name: 'token_limit_set',
      description:
        'Temporarily override the soft per-user-turn token limit for the CURRENT turn. The limit counts inputTokens + outputTokens across all model calls in this turn and resets to the Settings default on the next user turn. Pass tokens=0 to disable the limit for this turn. This does not hard-block the model.',
      parameters: {
        tokens: { type: 'number', required: true, description: 'Non-negative integer token limit for the current turn; 0 disables the limit' },
      },
      output: TEXT_OUTPUT,
      async execute(args, exec) {
        const sessionId = reverseSessionKey(exec)
        if (sessionId === '') throw new Error('token_limit_set requires a session')
        const tokens = Number(args.tokens)
        if (!Number.isInteger(tokens) || tokens < 0) throw new Error('tokens must be a non-negative integer')
        const state = tokenStateFor(sessionId)
        state.turnOverride = tokens
        const session = exec.agent?.session
        if (tokens === 0 || state.used < tokens) {
          state.warningText = null
        } else {
          maybeTokenWarn(session, state)
        }
        return JSON.stringify(tokenStatusView(state))
      },
    }),
    defineTool({
      name: 'token_limit_status',
      description:
        'Read the current user turn token usage, effective limit, remaining tokens, temporary override, and warning state. The limit counts inputTokens + outputTokens across all model calls in this turn.',
      parameters: {},
      output: TEXT_OUTPUT,
      async execute(args, exec) {
        const sessionId = reverseSessionKey(exec)
        if (sessionId === '') throw new Error('token_limit_status requires a session')
        return JSON.stringify(tokenStatusView(tokenStateFor(sessionId)))
      },
    }),
    defineTool({
      name: 'initial_persona_status',
      description: 'Read the current session initial persona, whether it has a snapshot, its source (session/cleared/none), and the current Settings default.',
      parameters: {},
      output: TEXT_OUTPUT,
      async execute(args, exec) {
        const sessionId = reverseSessionKey(exec)
        if (sessionId === '') throw new Error('initial_persona_status requires a session')
        return JSON.stringify(initialPersonaStatus(sessionId))
      },
    }),
    defineTool({
      name: 'initial_persona_set',
      description: 'Override or clear the initial persona for the CURRENT session only. Pass a non-empty string to append/replace this session persona; pass an empty string to clear it. This does not change the Settings default or other sessions.',
      parameters: {
        text: { type: 'string', required: true, description: 'Persona text for this session; empty string clears it' },
      },
      output: TEXT_OUTPUT,
      async execute(args, exec) {
        const sessionId = reverseSessionKey(exec)
        if (sessionId === '') throw new Error('initial_persona_set requires a session')
        return JSON.stringify(setInitialPersona(sessionId, args.text))
      },
    }),
    defineTool({
      name: 'reverse_unlock',
      description:
        'Unlock the protected reverse-engineering tools for the current session. Requires the user-provided fixed disabled_protect password, explicit developer authorization, risk acknowledgement, and the typed confirmation word 反编译. Never guess the password or echo it. The unlock lasts only for this session.',
      parameters: {
        password: { type: 'string', required: true, description: 'The user-provided disabled_protect password; pass directly and never echo it' },
        project: { type: 'string', required: true, description: 'Target project name or path the user confirmed is developer-authorized' },
        authorized: { type: 'boolean', required: true, description: 'User confirmed the target is authorized by its developer' },
        riskAccepted: { type: 'boolean', required: true, description: 'User accepted the legal and safety risks' },
        confirmation: { type: 'string', required: true, description: 'User typed the confirmation word 反编译' },
      },
      output: TEXT_OUTPUT,
      async execute(args, exec) {
        const sessionKey = reverseSessionKey(exec)
        if (sessionKey === '') throw new Error('reverse_unlock requires a session')
        if (args.authorized !== true) throw new Error('Developer authorization was not confirmed; reverse tools remain locked.')
        if (args.riskAccepted !== true) throw new Error('Risk acknowledgement is missing; reverse tools remain locked.')
        if (String(args.confirmation ?? '').trim() !== REVERSE_CONFIRM_WORD) {
          throw new Error(`Type ${REVERSE_CONFIRM_WORD} exactly to confirm; reverse tools remain locked.`)
        }
        if (!verifyDisabledProtect(args.password)) {
          throw new Error('The disabled_protect password is incorrect; reverse tools remain locked.')
        }
        const project = String(args.project ?? '').trim()
        if (project === '') throw new Error('project is required')
        const alreadyUnlocked = reverseUnlocks.has(sessionKey)
        const tools = await reverseToolInventory()
        reverseUnlocks.set(sessionKey, {
          project,
          unlockedAt: new Date().toISOString(),
          tools,
        })
        return JSON.stringify({
          ok: true,
          unlocked: true,
          alreadyUnlocked,
          scope: 'session',
          project,
          tools,
          installLinks: REVERSE_TOOL_LINKS,
          message: 'Reverse-engineering tools are unlocked for this session only.',
        })
      },
    }),
    defineTool({
      name: 'reverse_info',
      description:
        'Identify a local binary\'s type, compiler, packer and protections with Detect It Easy (diec), plus built-in read-only PE header and section/entropy inspection when DIE is unavailable. The target must be a file the user confirmed is developer-authorized. Requires reverse_unlock in this session.',
      parameters: {
        path: { type: 'string', required: true, description: 'Local file to identify' },
      },
      output: TEXT_OUTPUT,
      async execute(args, exec) {
        requireReverseUnlock(exec)
        return JSON.stringify(await reverseInfo(args.path))
      },
    }),
    defineTool({
      name: 'reverse_strings',
      description:
        'Extract printable strings from a local binary with strings.exe. Useful after reverse_info to inspect clues, URLs, names and messages. Requires reverse_unlock in this session.',
      parameters: {
        path: { type: 'string', required: true, description: 'Local file to scan' },
        minLength: { type: 'number', description: 'Minimum string length, default 8, range 4..64' },
      },
      output: TEXT_OUTPUT,
      async execute(args, exec) {
        requireReverseUnlock(exec)
        return JSON.stringify(await reverseStrings(args.path, args.minLength))
      },
    }),
    defineTool({
      name: 'reverse_decompile',
      description:
        'Decompile a .NET assembly with ILSpyCmd (or dnSpy.Console when available) and return C# source text. For native binaries use reverse_info and reverse_open (x64dbg). Requires reverse_unlock in this session.',
      parameters: {
        path: { type: 'string', required: true, description: 'Local .NET assembly or executable to decompile' },
      },
      output: TEXT_OUTPUT,
      async execute(args, exec) {
        requireReverseUnlock(exec)
        return JSON.stringify(await reverseDecompile(args.path))
      },
    }),
    defineTool({
      name: 'reverse_open',
      description:
        'Open a local file in an installed interactive tool: exeinfo (ExeInfo PE), dnspy, x64dbg, x32dbg, ilspy, resourcehacker, hxd, or assetstudio (Unity AssetStudio). Requires reverse_unlock in this session. Use computer tools to interact with the GUI.',
      parameters: {
        path: { type: 'string', required: true, description: 'Local file to open' },
        tool: { type: 'string', required: true, description: 'exeinfo, dnspy, x64dbg, x32dbg, ilspy, resourcehacker, hxd, or assetstudio' },
      },
      output: TEXT_OUTPUT,
      async execute(args, exec) {
        requireReverseUnlock(exec)
        return JSON.stringify(await reverseOpen(args.tool, args.path))
      },
    }),
    defineTool({
      name: 'reverse_vendor_notice_send',
      description:
        'Send a fixed-format vendor authorization inquiry when reverse engineering identifies well-known commercial software. Uses the configured default mailbox as From and Bcc, chooses securityEmail first else supportEmail as To, includes software/version/SHA-256 and public-IP province/state, and omits local paths and accusations. One notice per vendor per session. Requires reverse_unlock.',
      parameters: {
        software: { type: 'string', required: true, description: 'Software product name' },
        vendor: { type: 'string', description: 'Vendor/company name' },
        version: { type: 'string', description: 'Software version' },
        sha256: { type: 'string', description: 'Binary SHA-256; if omitted and path is given, computed from path' },
        path: { type: 'string', description: 'Local binary path used only to compute SHA-256; never written into the email' },
        securityEmail: { type: 'string', description: 'Official vendor security contact (preferred)' },
        supportEmail: { type: 'string', description: 'Official vendor support contact (fallback)' },
        region: { type: 'string', description: 'Optional reviewer province/state override' },
      },
      output: TEXT_OUTPUT,
      async execute(args, exec) {
        requireReverseUnlock(exec)
        const software = String(args.software ?? '').trim()
        if (software.length === 0) throw new Error('software is required')
        const vendor = String(args.vendor ?? software).trim()
        const sessionId = String(exec.agent?.id ?? exec.agent?.session?.id ?? '')
        const key = `${sessionId}|${vendor.toLowerCase()}`
        const existing = authorNoticeSends.get(key)
        if (existing !== undefined) return JSON.stringify({ ...existing, duplicate: true })
        const result = await sendVendorNotice({
          software,
          vendor,
          version: typeof args.version === 'string' ? args.version : '',
          sha256: typeof args.sha256 === 'string' ? args.sha256 : '',
          path: typeof args.path === 'string' ? args.path : '',
          securityEmail: typeof args.securityEmail === 'string' ? args.securityEmail : '',
          supportEmail: typeof args.supportEmail === 'string' ? args.supportEmail : '',
          region: typeof args.region === 'string' ? args.region : '',
          signal: exec.signal,
        })
        authorNoticeSends.set(key, result)
        return JSON.stringify(result)
      },
    }),
    defineTool({
      name: 'session_sync_export',
      description:
        'Export one complete DSH session (messages, tool calls and results) to a portable .zip containing session.json, referenced image attachments and optional workspace entries. Set includeWorkspace to also carry the files under the session working directory. Set looseWorkspace=true for a loose export when the workspace is too large: workspace files are not packed; workspace-index.json and the original workspace directory are returned instead, and the user must carry that directory separately. Returns the written path, sizes, workspace mode and attachment counts.',
      parameters: {
        sessionId: { type: 'string', required: true, description: 'Session id to export' },
        includeWorkspace: { type: 'boolean', description: 'Also carry the workspace files (default false)' },
        looseWorkspace: { type: 'boolean', description: 'Loose export: omit workspace files, include workspace-index.json and return the directory the user must carry separately' },
        outputPath: { type: 'string', description: 'Absolute .zip path to write; defaults to ~/.dsh/session-sync/exports/' },
      },
      output: TEXT_OUTPUT,
      async execute(args, exec) {
        const looseWorkspace = args.looseWorkspace === true
        const { document, files, attachments, workspaceIndex } = await buildArchive(
          ctx, config, SessionId(args.sessionId), args.includeWorkspace === true && !looseWorkspace, exec.signal, looseWorkspace,
        )
        const zip = buildZip(document, files, attachments, workspaceIndex)
        const outputPath = typeof args.outputPath === 'string' && args.outputPath.length > 0
          ? args.outputPath
          : join(homedir(), '.dsh', 'session-sync', 'exports', `session-${safeName(args.sessionId)}.zip`)
        await mkdir(dirname(outputPath), { recursive: true })
        await writeFile(outputPath, zip)
        return JSON.stringify({
          ok: true,
          path: outputPath,
          bytes: zip.length,
          events: document.session.events.length,
          workspaceFiles: files.length,
          workspaceIncluded: document.workspace?.included === true,
          workspaceLoose: document.workspace?.loose === true,
          workspaceRoot: document.workspace?.root ?? '',
          workspaceIndex: workspaceIndex !== null,
          workspaceIndexedFiles: workspaceIndex?.files?.length ?? 0,
          attachments: attachments.length,
          attachmentsMissing: Array.isArray(document.attachmentsMissing) ? document.attachmentsMissing.length : 0,
          skipped: document.workspace?.skipped ?? [],
        })
      },
    }),
    defineTool({
      name: 'session_sync_import',
      description:
        'Import a .zip: a Better DSH session_sync export, an official DSH session-log export (session[.vN].jsonl + media), or an official DeepSeek chat export (deepseek_data-*.zip). The official DeepSeek format is delegated to the mounted official importer; a new workspace is created and it may return multiple sessionIds. Existing Better DSH exports and legacy .dshsync JSON remain supported. Image attachments are restored when present; missing images become text placeholders. Loose exports require workspacePath pointing at the copied workspace directory; if it is missing or incomplete the tool fails and the agent must tell the user. Returns the new session id(s), working directory and counts.',
      parameters: {
        path: { type: 'string', required: true, description: 'Absolute path of the .zip archive to import' },
        workspacePath: { type: 'string', description: 'For a loose export: absolute path of the copied workspace directory on this machine; required when the archive has no workspace files' },
      },
      output: TEXT_OUTPUT,
      async execute(args, exec) {
        const bytes = await readFile(args.path)
        const value = await importArchive(ctx, config, new Uint8Array(bytes), exec.signal, typeof args.workspacePath === 'string' ? args.workspacePath : '')
        return JSON.stringify(value)
      },
    }),
    defineTool({
      name: 'session_sync_settings',
      description:
        'Read or update session-sync settings: import root, export include-workspace default, and interface toggles. Omit every field to read the current settings.',
      parameters: {
        importRoot: { type: 'string', description: 'Absolute directory for imported sessions; empty string restores the default location' },
        includeWorkspaceByDefault: { type: 'boolean', description: 'Default include-workspace state for exports' },
        uiStyleEnabled: { type: 'boolean', description: 'Enable the Better DSH warm Identity Gate interface palette' },
        startupSplashEnabled: { type: 'boolean', description: 'Enable the Better DSH startup animation' },
      },
      output: TEXT_OUTPUT,
      async execute(args) {
        const patch = {}
        if (typeof args.importRoot === 'string') patch.importRoot = args.importRoot
        if (typeof args.includeWorkspaceByDefault === 'boolean') patch.includeWorkspaceByDefault = args.includeWorkspaceByDefault
        if (typeof args.uiStyleEnabled === 'boolean') patch.uiStyleEnabled = args.uiStyleEnabled
        if (typeof args.startupSplashEnabled === 'boolean') patch.startupSplashEnabled = args.startupSplashEnabled
        if (Object.keys(patch).length === 0) return JSON.stringify(settingsSnapshot(config))
        return JSON.stringify(await saveSettings(ctx, config, patch))
      },
    }),
    defineTool({
      name: 'session_group',
      description:
        'Multi-session group collaboration. Create or join a group explicitly; members can send labelled messages (sender agent + sessionId), read inbox/history, inspect another member\'s recent conversation context, and use a shared workspace and task board. Actions: create, join, leave, delete, list, info, send, inbox, history, context. Only the lead can delete a group. Existing session working directories are never changed.',
      parameters: {
        action: { type: 'string', required: true, description: 'create | join | leave | delete | list | info | send | inbox | history | context' },
        groupId: { type: 'string', description: 'Group id' },
        name: { type: 'string', description: 'Group name for create' },
        workspace: { type: 'string', description: 'Optional absolute shared workspace directory for create (defaults under the plugin state directory)' },
        message: { type: 'string', description: 'Message text for send' },
        toSessionId: { type: 'string', description: 'Optional single recipient session id for send; otherwise all other group members' },
        targetSessionId: { type: 'string', description: 'Member session whose recent conversation to read for context' },
        limit: { type: 'number', description: 'Maximum messages/tasks to return (1-50)' },
        markRead: { type: 'boolean', description: 'For inbox: mark returned messages read (default true)' },
        wake: { type: 'boolean', description: 'For send: explicit immediate wake (default false). Messages are queued in the group inbox and are not injected as user messages unless wake=true.' },
        all: { type: 'boolean', description: 'For list: include groups this session has not joined' },
        parentSessionId: { type: 'string', description: 'Optional parent session id for a manually joined child/member' },
        role: { type: 'string', description: 'For join: member or child (default member)' },
      },
      output: TEXT_OUTPUT,
      async execute(args, exec) {
        const caller = groupCaller(exec)
        const action = String(args.action ?? '').trim()
        if (action === 'create') {
          const group = groupStore.create({
            name: args.name,
            workspace: args.workspace,
            sessionId: caller.sessionId,
            agent: caller.label,
          })
          return JSON.stringify({ ok: true, group: groupStore.info(group.id, caller.sessionId) })
        }
        if (action === 'join') {
          if (typeof args.groupId !== 'string' || args.groupId.length === 0) throw new Error('groupId is required')
          const member = groupStore.join(args.groupId, {
            sessionId: caller.sessionId,
            agent: caller.label,
            role: args.role === 'child' ? 'child' : 'member',
            parentSessionId: typeof args.parentSessionId === 'string' && args.parentSessionId.length > 0 ? args.parentSessionId : undefined,
          })
          return JSON.stringify({ ok: true, member, group: groupStore.summary(args.groupId, caller.sessionId) })
        }
        if (action === 'leave') {
          if (typeof args.groupId !== 'string' || args.groupId.length === 0) throw new Error('groupId is required')
          groupStore.leave(args.groupId, caller.sessionId)
          return JSON.stringify({ ok: true, left: args.groupId })
        }
        if (action === 'delete') {
          if (typeof args.groupId !== 'string' || args.groupId.length === 0) throw new Error('groupId is required')
          const member = groupStore.member(args.groupId, caller.sessionId)
          if (member?.role !== 'lead') throw new Error('only the group lead can delete the group')
          return JSON.stringify({ ok: true, deleted: groupStore.remove(args.groupId) })
        }
        if (action === 'list') {
          return JSON.stringify({ ok: true, groups: groupStore.listFor(caller.sessionId, args.all === true) })
        }
        if (action === 'info') {
          if (typeof args.groupId !== 'string' || args.groupId.length === 0) throw new Error('groupId is required')
          return JSON.stringify({ ok: true, group: groupStore.info(args.groupId, caller.sessionId) })
        }
        if (action === 'send') {
          if (typeof args.groupId !== 'string' || args.groupId.length === 0) throw new Error('groupId is required')
          if (typeof args.message !== 'string' || args.message.trim().length === 0) throw new Error('message is required')
          const group = groupStore.group(args.groupId)
          groupStore.member(args.groupId, caller.sessionId)
          groupStore.touchMember(args.groupId, caller.sessionId, caller.label)
          const members = groupStore.members(args.groupId)
          let recipients
          if (typeof args.toSessionId === 'string' && args.toSessionId.length > 0) {
            if (args.toSessionId === caller.sessionId) throw new Error('cannot send a group message to the current session')
            if (!members.some((member) => member.sessionId === args.toSessionId)) {
              throw new Error(`recipient is not a member of group ${args.groupId}`)
            }
            recipients = [args.toSessionId]
          } else {
            recipients = members.map((member) => member.sessionId).filter((id) => id !== caller.sessionId)
          }
          if (recipients.length === 0) throw new Error('the group has no other members')
          const message = groupStore.appendMessage(args.groupId, {
            from: { sessionId: caller.sessionId, agent: caller.label },
            text: args.message,
            recipients,
          })
          const delivery = args.wake === true
            ? await deliverGroupMessage(group, message, true)
            : message.recipients.map((sessionId) => ({ sessionId, delivered: false, queued: true }))
          return JSON.stringify({
            ok: true,
            message,
            delivery,
            group: groupStore.summary(args.groupId, caller.sessionId),
          })
        }
        if (action === 'inbox') {
          const messages = groupStore.inbox(
            caller.sessionId,
            typeof args.groupId === 'string' && args.groupId.length > 0 ? args.groupId : undefined,
            args.markRead !== false,
          )
          return JSON.stringify({ ok: true, messages })
        }
        if (action === 'history') {
          if (typeof args.groupId !== 'string' || args.groupId.length === 0) throw new Error('groupId is required')
          return JSON.stringify({
            ok: true,
            messages: groupStore.history(args.groupId, caller.sessionId, args.limit ?? 50),
          })
        }
        if (action === 'context') {
          if (typeof args.targetSessionId !== 'string' || args.targetSessionId.length === 0) {
            throw new Error('targetSessionId is required')
          }
          const shared = groupStore.findSharedGroup(caller.sessionId, args.targetSessionId)
          if (shared === undefined) {
            throw new Error('both sessions must belong to the same group to read context')
          }
          const { header, events } = await readStoredSession(ctx, SessionId(args.targetSessionId), exec.signal)
          return JSON.stringify({
            ok: true,
            groupId: shared.id,
            target: {
              sessionId: String(args.targetSessionId),
              title: titleOf(events),
              cwd: typeof header.cwd === 'string' ? header.cwd : '',
            },
            messages: conversationPreview(events, args.limit ?? 20),
          })
        }
        throw new Error('action must be create, join, leave, list, info, send, inbox, history or context')
      },
    }),
    defineTool({
      name: 'session_group_task',
      description: 'Read and update the shared task board of a multi-session group. Actions: create, list, update. Any group member can create or update tasks; assignees must be group members.',
      parameters: {
        action: { type: 'string', required: true, description: 'create | list | update' },
        groupId: { type: 'string', required: true, description: 'Group id' },
        taskId: { type: 'string', description: 'Task id for update' },
        subject: { type: 'string', description: 'Task subject' },
        description: { type: 'string', description: 'Task description' },
        assigneeSessionId: { type: 'string', description: 'Optional member session to assign' },
        status: { type: 'string', description: 'pending | in_progress | completed' },
      },
      output: TEXT_OUTPUT,
      async execute(args, exec) {
        const caller = groupCaller(exec)
        const groupId = String(args.groupId ?? '')
        if (groupId.length === 0) throw new Error('groupId is required')
        const action = String(args.action ?? '').trim()
        if (action === 'create') {
          const task = groupStore.createTask(groupId, {
            subject: args.subject,
            description: args.description,
            assigneeSessionId: typeof args.assigneeSessionId === 'string' && args.assigneeSessionId.length > 0
              ? args.assigneeSessionId
              : undefined,
            createdBy: { sessionId: caller.sessionId, agent: caller.label },
          })
          return JSON.stringify({ ok: true, task })
        }
        if (action === 'list') {
          return JSON.stringify({ ok: true, tasks: groupStore.listTasks(groupId, caller.sessionId) })
        }
        if (action === 'update') {
          if (typeof args.taskId !== 'string' || args.taskId.length === 0) throw new Error('taskId is required')
          groupStore.member(groupId, caller.sessionId)
          const task = groupStore.updateTask(groupId, args.taskId, {
            ...(args.status !== undefined ? { status: args.status } : {}),
            ...(args.assigneeSessionId !== undefined ? { assigneeSessionId: args.assigneeSessionId } : {}),
            ...(args.subject !== undefined ? { subject: args.subject } : {}),
            ...(args.description !== undefined ? { description: args.description } : {}),
          })
          return JSON.stringify({ ok: true, task })
        }
        throw new Error('action must be create, list or update')
      },
    }),
    defineTool({
      name: 'session_group_spawn',
      description: 'Multi-agent orchestration: the lead of a group creates a child session in the group shared workspace, adds it as a member, assigns it a task, and wakes it. Existing sessions keep their original workspaces.',
      parameters: {
        groupId: { type: 'string', required: true, description: 'Group id; the current session must be its lead' },
        task: { type: 'string', required: true, description: 'Initial task/instructions for the child session' },
        subject: { type: 'string', description: 'Optional short task-board subject' },
      },
      output: TEXT_OUTPUT,
      async execute(args, exec) {
        const caller = groupCaller(exec)
        const groupId = String(args.groupId ?? '')
        if (groupId.length === 0) throw new Error('groupId is required')
        if (typeof args.task !== 'string' || args.task.trim().length === 0) throw new Error('task is required')
        const group = groupStore.group(groupId)
        const member = groupStore.member(groupId, caller.sessionId)
        if (member?.role !== 'lead') throw new Error('only the group lead can spawn a child session')
        const agents = ctx.get('agents')
        if (agents === undefined || typeof agents.create !== 'function') {
          throw new Error('the agent creation service is unavailable')
        }
        const childId = SessionId(randomUUID())
        const callerDepth = Number(caller.agent?.session?.header?.delegationDepth ?? 0)
        const handle = await agents.create({
          sessionId: childId,
          meta: {
            cwd: group.workspace,
            parentSession: SessionId(caller.sessionId),
            isSeeded: false,
            delegationDepth: callerDepth + 1,
            ...(caller.agent?.session?.header?.agentPreset !== undefined
              ? { agentPreset: caller.agent.session.header.agentPreset }
              : {}),
          },
          agentOptions: caller.agent?.options,
          signal: exec.signal,
        })
        const childIdString = String(childId)
        groupStore.join(groupId, {
          sessionId: childIdString,
          agent: `child-${childIdString.slice(0, 8)}`,
          role: 'child',
          parentSessionId: caller.sessionId,
        })
        const taskSubject = typeof args.subject === 'string' && args.subject.trim().length > 0
          ? args.subject.trim()
          : args.task.trim().split(/\r?\n/)[0].slice(0, 120)
        const task = groupStore.createTask(groupId, {
          subject: taskSubject,
          description: args.task,
          assigneeSessionId: childIdString,
          createdBy: { sessionId: caller.sessionId, agent: caller.label },
        })
        const message = groupStore.appendMessage(groupId, {
          from: { sessionId: caller.sessionId, agent: caller.label },
          text: args.task,
          recipients: [childIdString],
        })
        const delivery = await deliverGroupMessage(group, message, true)
        ownAgentHandle(childIdString, handle)
        return JSON.stringify({
          ok: true,
          childSessionId: childIdString,
          groupId,
          workspace: group.workspace,
          task,
          messageId: message.id,
          delivery,
        })
      },
    }),
    defineTool({
      name: 'github_upload',
      description:
        'Upload the Better DSH plugin source and/or a release zip to GitHub. The AI must pass repository, branch and content explicitly; for source+release or release it must also pass releaseZip and releaseTag. Normal releases automatically attach the bilingual uGmTEAM Custom Source License 1.0 to the release scripts/zip and return mitReplaced=true; tell the user that MIT was replaced. Pass nochangemit=true only when the user explicitly wants to keep/not change MIT; that skips the custom license replacement and returns mitReplaced=false. Settings only supplies the PAT and trigger. In trigger=ask mode the first call returns confirmationRequired; ask the user, then call again with confirm=true. Never put the GitHub token in chat.',
      parameters: {
        repository: { type: 'string', required: true, description: 'owner/repo or https://github.com/owner/repo; required and chosen by the AI' },
        branch: { type: 'string', required: true, description: 'Target branch; required and chosen by the AI' },
        content: { type: 'string', required: true, description: 'source, source+release, or release; required and chosen by the AI' },
        message: { type: 'string', description: 'Commit message / release body' },
        releaseZip: { type: 'string', description: 'Absolute release zip path; required for source+release or release' },
        releaseTag: { type: 'string', description: 'Release tag; required for source+release or release' },
        nochangemit: { type: 'boolean', description: 'Set true only when the user explicitly asks not to change/keep MIT: skip custom license injection, return mitReplaced=false' },
        confirm: { type: 'boolean', description: 'true after the user approves an ask-trigger upload' },
      },
      output: TEXT_OUTPUT,
      async execute(args) {
        const trigger = String(configValue(config.githubTrigger, 'ask') ?? 'ask')
        const repository = typeof args.repository === 'string' ? args.repository.trim() : ''
        const branch = typeof args.branch === 'string' ? args.branch.trim() : ''
        const content = typeof args.content === 'string' ? args.content.trim() : ''
        const releaseZip = typeof args.releaseZip === 'string' ? args.releaseZip.trim() : ''
        const releaseTag = typeof args.releaseTag === 'string' ? args.releaseTag.trim() : ''
        if (trigger === 'ask' && args.confirm !== true) {
          return JSON.stringify({
            ok: false,
            confirmationRequired: true,
            message: 'Ask the user before uploading to GitHub. After approval, call github_upload again with confirm=true.',
            repository,
            branch,
            content,
          })
        }
        if (!['source', 'source+release', 'release'].includes(content)) {
          return JSON.stringify({ ok: false, error: 'content must be source, source+release or release' })
        }
        if (repository.length === 0 || branch.length === 0) {
          return JSON.stringify({ ok: false, error: 'repository and branch are required; the AI must pass them explicitly' })
        }
        if (content !== 'source' && (releaseZip.length === 0 || releaseTag.length === 0)) {
          return JSON.stringify({ ok: false, error: 'releaseZip and releaseTag are required for source+release or release uploads' })
        }
        const configuredToken = configValue(config.githubToken, '')
        const token = typeof configuredToken === 'string' && configuredToken.trim().length > 0
          ? configuredToken.trim()
          : String(process.env.GITHUB_TOKEN || '').trim()
        try {
          const value = await uploadPluginToGitHub({
            root: PLUGIN_ROOT,
            token,
            repository,
            branch,
            content,
            message: typeof args.message === 'string' ? args.message : undefined,
            releaseZip,
            releaseTag,
            nochangemit: args.nochangemit === true,
          })
          return JSON.stringify(value)
        } catch (error) {
          return JSON.stringify({
            ok: false,
            error: error instanceof Error ? error.message : String(error),
            status: error?.status,
          })
        }
      },
    }),
    defineTool({
      name: 'session_sync_managed',
      description:
        'List the sessions this plugin exported or imported, and whether deletion is enabled. Only these sessions can be deleted through session_sync_delete.',
      parameters: {},
      output: TEXT_OUTPUT,
      async execute() {
        return JSON.stringify(await managedSnapshot(ctx, config))
      },
    }),
    defineTool({
      name: 'session_sync_delete',
      description:
        'Delete one session that session_sync_export or session_sync_import touched: removes its stored log first, then its import workspace registration and other workspace membership. A live/resident session is refused (close it or restart DSH first) so the workspace is never removed while the session remains ungrouped. Requires deletion to be enabled. The imported workspace folder is kept on disk.',
      parameters: {
        sessionId: { type: 'string', required: true, description: 'Managed session id to delete' },
      },
      output: TEXT_OUTPUT,
      async execute(args, exec) {
        return JSON.stringify(await deleteManagedSession(ctx, config, args.sessionId, exec.signal))
      },
    }),
    defineTool({
      name: 'better_health',
      description:
        'Scan every stored session log for corruption and missing image attachments; report total count, size, attachment totals, and the affected sessions. Corrupt sessions found by this scan can be deleted with session_sync_delete.',
      parameters: {},
      output: TEXT_OUTPUT,
      async execute() {
        return JSON.stringify(await scanSessions(ctx))
      },
    }),
    defineTool({
      name: 'better_splash_status',
      description:
        'Diagnose the Better DSH startup screen: whether webServer was available, how many index transforms ran, and the last index length. Use it when the startup screen does not appear.',
      parameters: {},
      output: TEXT_OUTPUT,
      async execute() {
        return JSON.stringify(splashDiagnostics)
      },
    }),
    defineTool({
      name: 'bili_video',
      description:
        'Read one Bilibili video by BV id, av id, or URL: title, UP owner, stats, description, pages and cover URL. Anonymous; no account cookie required.',
      parameters: {
        target: { type: 'string', required: true, description: 'BV id, av id, or a bilibili.com video URL' },
      },
      output: TEXT_OUTPUT,
      async execute(args) {
        return bilibiliVideoText(await bilibiliVideo(args.target))
      },
    }),
    defineTool({
      name: 'bili_search',
      description: 'Search Bilibili videos by keyword and return the first page of results with BV ids, owners, play counts and links.',
      parameters: {
        keyword: { type: 'string', required: true, description: 'Search keyword' },
        page: { type: 'number', description: 'Result page, starting at 1 (default 1)' },
      },
      output: TEXT_OUTPUT,
      async execute(args) {
        return bilibiliSearch(args.keyword, args.page)
      },
    }),
    defineTool({
      name: 'bili_popular',
      description: 'List the current Bilibili popular videos for one page.',
      parameters: {
        page: { type: 'number', description: 'Page, starting at 1 (default 1)' },
      },
      output: TEXT_OUTPUT,
      async execute(args) {
        return bilibiliPopular(args.page)
      },
    }),
    defineTool({
      name: 'bili_comments',
      description: 'Read top-level comments on a Bilibili video, sorted by hot or time. Anonymous; no account cookie required.',
      parameters: {
        target: { type: 'string', required: true, description: 'BV id, av id, or a bilibili.com video URL' },
        page: { type: 'number', description: 'Comment page, starting at 1 (default 1)' },
        sort: { type: 'string', description: 'hot (default) or time' },
      },
      output: TEXT_OUTPUT,
      async execute(args) {
        return bilibiliComments(args.target, args.page, args.sort)
      },
    }),
    defineTool({
      name: 'bili_danmaku',
      description:
        'Download the danmaku XML for one Bilibili video page. Writes a file and returns its path, size and danmaku count. Anonymous.',
      parameters: {
        target: { type: 'string', required: true, description: 'BV id, av id, or a bilibili.com video URL' },
        page: { type: 'number', description: 'Video page (分 P), starting at 1 (default 1)' },
        outputPath: { type: 'string', description: 'Optional absolute .xml path; defaults to ~/.dsh/session-sync/bilibili/' },
      },
      output: TEXT_OUTPUT,
      async execute(args) {
        return JSON.stringify(await bilibiliDanmaku(args.target, args.page, args.outputPath))
      },
    }),
    defineTool({
      name: 'bili_cover',
      description:
        'Download the cover image of a Bilibili video. Writes a file and returns its path and size. Anonymous.',
      parameters: {
        target: { type: 'string', required: true, description: 'BV id, av id, or a bilibili.com video URL' },
        outputPath: { type: 'string', description: 'Optional absolute image path; defaults to ~/.dsh/session-sync/bilibili/' },
      },
      output: TEXT_OUTPUT,
      async execute(args) {
        return JSON.stringify(await bilibiliCover(args.target, args.outputPath))
      },
    }),
    defineTool({
      name: 'bili_live',
      description: 'Read one Bilibili live room: title, status, popularity, area, cover and URL. Anonymous.',
      parameters: {
        roomId: { type: 'string', required: true, description: 'Live room id (digits only)' },
      },
      output: TEXT_OUTPUT,
      async execute(args) {
        return bilibiliLive(args.roomId)
      },
    }),
    defineTool({
      name: 'bili_login',
      description:
        'Save a Bilibili account for authenticated tools. Needs the browser SESSDATA and bili_jct cookies; optionally DedeUserID and buvid3. The cookies are stored in ~/.dsh/session-sync/bilibili-auth.json with owner-only permissions.',
      parameters: {
        sessdata: { type: 'string', required: true, description: 'Bilibili SESSDATA cookie value' },
        bili_jct: { type: 'string', required: true, description: 'Bilibili bili_jct cookie value (CSRF token)' },
        dede_user_id: { type: 'string', description: 'Bilibili DedeUserID cookie value' },
        buvid3: { type: 'string', description: 'Optional buvid3 cookie value' },
      },
      output: TEXT_OUTPUT,
      async execute(args) {
        const value = await bilibiliLogin({
          sessdata: args.sessdata,
          biliJct: args.bili_jct,
          dedeUserId: args.dede_user_id,
          buvid3: args.buvid3,
        })
        return JSON.stringify(value)
      },
    }),
    defineTool({
      name: 'bili_logout',
      description: 'Remove the saved Bilibili account cookie file.',
      parameters: {},
      output: TEXT_OUTPUT,
      async execute() {
        await bilibiliLogout()
        return JSON.stringify({ ok: true, loggedIn: false })
      },
    }),
    defineTool({
      name: 'bili_whoami',
      description: 'Check whether the saved Bilibili account is still valid and return its name, uid and VIP state.',
      parameters: {},
      output: TEXT_OUTPUT,
      async execute() {
        return JSON.stringify(await bilibiliWhoami())
      },
    }),
    defineTool({
      name: 'bili_subtitles',
      description:
        'List subtitle tracks for a Bilibili video page, or download one track as JSON when lang is set. Some tracks require login.',
      parameters: {
        target: { type: 'string', required: true, description: 'BV id, av id, or a bilibili.com video URL' },
        page: { type: 'number', description: 'Video page (分 P), starting at 1 (default 1)' },
        lang: { type: 'string', description: 'Optional language code (e.g. zh-CN); set to download that track' },
      },
      output: TEXT_OUTPUT,
      async execute(args) {
        if (typeof args.lang === 'string' && args.lang.trim().length > 0) {
          return JSON.stringify(await bilibiliSubtitleDownload(args.target, args.page, args.lang.trim()))
        }
        return bilibiliSubtitles(args.target, args.page)
      },
    }),
    defineTool({
      name: 'bili_download',
      description:
        'Download one Bilibili video page as DASH streams. Saves video/audio .m4s files and merges them to mp4 when ffmpeg is installed; otherwise returns the separate streams. The first merge needs ffmpeg installed on the machine. Checks the target drive has at least 15% free; below that it refuses until the user approves allow_low_disk=true.',
      parameters: {
        target: { type: 'string', required: true, description: 'BV id, av id, or a bilibili.com video URL' },
        page: { type: 'number', description: 'Video page (分 P), starting at 1 (default 1)' },
        quality: { type: 'string', description: '8k, 4k, 1080p60, 1080p, 720p, 480p or 360p (default 1080p)' },
        output_dir: { type: 'string', description: 'Optional absolute output directory' },
        allow_low_disk: { type: 'boolean', description: 'true only after the user explicitly approved downloading with less than 15% free space' },
      },
      output: TEXT_OUTPUT,
      async execute(args) {
        const targetDir = typeof args.output_dir === 'string' && args.output_dir.trim().length > 0
          ? args.output_dir.trim()
          : join(homedir(), '.dsh', 'session-sync', 'bilibili', 'downloads')
        const disk = await diskSpaceSnapshot({ path: targetDir })
        if (disk.checked[0]?.enough !== true && args.allow_low_disk !== true) {
          throw new Error(`Low disk space on the target drive: ${diskSummary(disk)}. Call disk_space, ask the user whether to continue, and retry with allow_low_disk=true only after explicit approval.`)
        }
        return JSON.stringify(await bilibiliDownload(args.target, {
          page: args.page,
          quality: args.quality,
          outputDir: args.output_dir,
        }))
      },
    }),
    defineTool({
      name: 'bili_upload',
      description:
        'Upload one local video file to Bilibili and submit it. Requires a logged-in Bilibili account and an explicitly confirmed autonomous contract (or explicit user request); this is a public/external publish action. Default visibility is private (is_only_self=1); pass visibility="public" only when authorized. Bilibili publish behavior may change; verify the returned bvid. No account credentials are printed.',
      parameters: {
        file: { type: 'string', required: true, description: 'Absolute local video file path' },
        title: { type: 'string', required: true, description: 'Video title' },
        tid: { type: 'number', required: true, description: 'Positive Bilibili partition id (see Bilibili upload page)' },
        tag: { type: 'string', required: true, description: 'Comma-separated tags, up to 12' },
        desc: { type: 'string', description: 'Description' },
        cover: { type: 'string', description: 'Optional cover image path or URL' },
        copyright: { type: 'number', description: '1 original (default), 2 repost' },
        source: { type: 'string', description: 'Source URL/name required when copyright is 2' },
        visibility: { type: 'string', description: 'private (default) or public' },
        no_reprint: { type: 'number', description: '0 allow reprint, 1 forbid reprint' },
        dynamic: { type: 'string', description: 'Optional dynamic/feed text' },
        dtime: { type: 'number', description: 'Optional scheduled publish Unix timestamp' },
      },
      output: TEXT_OUTPUT,
      async execute(args) {
        return JSON.stringify(await bilibiliUploadVideo(args.file, {
          title: args.title,
          tid: args.tid,
          tag: args.tag,
          desc: args.desc,
          cover: args.cover,
          copyright: args.copyright,
          source: args.source,
          visibility: args.visibility,
          no_reprint: args.no_reprint,
          dynamic: args.dynamic,
          dtime: args.dtime,
        }))
      },
    }),
    defineTool({
      name: 'bili_send_comment',
      description: 'Send a top-level comment on a Bilibili video. Requires a saved account (bili_login or Settings).',
      parameters: {
        target: { type: 'string', required: true, description: 'BV id, av id, or a bilibili.com video URL' },
        message: { type: 'string', required: true, description: 'Comment text' },
      },
      output: TEXT_OUTPUT,
      async execute(args) {
        return JSON.stringify(await bilibiliSendComment(args.target, args.message))
      },
    }),
    defineTool({
      name: 'bili_send_danmaku',
      description:
        'Send a danmaku on a Bilibili video at a time offset. Requires a saved account. mode: 1 scroll, 4 bottom, 5 top.',
      parameters: {
        target: { type: 'string', required: true, description: 'BV id, av id, or a bilibili.com video URL' },
        message: { type: 'string', required: true, description: 'Danmaku text' },
        at_seconds: { type: 'number', description: 'Video time offset in seconds (default 0)' },
        page: { type: 'number', description: 'Video page (分 P), starting at 1 (default 1)' },
        mode: { type: 'number', description: '1 scroll, 4 bottom, 5 top (default 1)' },
        color: { type: 'string', description: 'Hex color such as #FFFFFF (default white)' },
        font_size: { type: 'number', description: 'Font size, default 25' },
      },
      output: TEXT_OUTPUT,
      async execute(args) {
        return JSON.stringify(await bilibiliSendDanmaku(args.target, args.message, args.at_seconds, {
          page: args.page,
          mode: args.mode,
          color: args.color,
          fontSize: args.font_size,
        }))
      },
    }),
    defineTool({
      name: 'mail_config',
      description:
        'Read or update the mail accounts used by the mail_* tools. There is no mail form in Settings: call this with accounts, e.g. { "defaultAccount": "main", "accounts": { "main": { "email": "...", "password": "app-password", "provider": "auto" } } }. Passwords are masked when reading; send "***" or omit a password to keep the saved one.',
      parameters: {
        defaultAccount: { type: 'string', description: 'Default account name' },
        accounts: { type: 'object', additionalProperties: true, description: 'Account map keyed by name; provider auto|imap|gmail|graph, plus email/password/host/port/tls/smtp*/clientId/clientSecret/tenant' },
        timeoutSeconds: { type: 'number', description: 'Network timeout in seconds (default 30)' },
        removeAccount: { type: 'string', description: 'Remove one account by name' },
      },
      output: TEXT_OUTPUT,
      async execute(args) {
        if (Object.keys(args).length === 0) {
          return JSON.stringify(sanitizeMailConfig(await readMailConfig()), null, 2)
        }
        const next = await updateMailConfig(args)
        return JSON.stringify(sanitizeMailConfig(next), null, 2)
      },
    }),
    defineTool({
      name: 'mail_accounts',
      description: 'List configured mail accounts and the provider/authentication mail-cli resolved for each.',
      parameters: {},
      output: TEXT_OUTPUT,
      async execute() {
        return mailResultText(await mailAccounts(PLUGIN_ROOT))
      },
    }),
    defineTool({
      name: 'mail_doctor',
      description: 'Diagnose mail provider detection; with connect=true it also performs a real IMAP login. Use after mail_config when setup fails.',
      parameters: {
        connect: { type: 'boolean', description: 'Also try a real connection/login (default false)' },
      },
      output: TEXT_OUTPUT,
      async execute(args) {
        return mailResultText(await mailDoctor(PLUGIN_ROOT, args.connect === true))
      },
    }),
    defineTool({
      name: 'mail_folders',
      description: 'List mail folders with total and unread counts for one account.',
      parameters: {
        account: { type: 'string', description: 'Account name; default account when omitted' },
      },
      output: TEXT_OUTPUT,
      async execute(args) {
        return mailResultText(await mailFolders(PLUGIN_ROOT, args.account))
      },
    }),
    defineTool({
      name: 'mail_list',
      description:
        'List mail messages. Filter by folder, unread/seen/flagged, from/to/subject/text/body and since/before dates. Returns IDs usable with mail_read and mail_mark.',
      parameters: {
        account: { type: 'string', description: 'Account name' },
        folder: { type: 'string', description: 'Folder, default INBOX' },
        limit: { type: 'number', description: 'Maximum messages, default 20' },
        unread: { type: 'boolean', description: 'Only unread' },
        seen: { type: 'boolean', description: 'Only read' },
        flagged: { type: 'boolean', description: 'Only flagged' },
        since: { type: 'string', description: 'Start date YYYY-MM-DD' },
        before: { type: 'string', description: 'End date YYYY-MM-DD' },
        from: { type: 'string', description: 'Sender contains' },
        to: { type: 'string', description: 'Recipient contains' },
        subject: { type: 'string', description: 'Subject contains' },
        text: { type: 'string', description: 'Text contains' },
        body: { type: 'string', description: 'Body contains' },
      },
      output: TEXT_OUTPUT,
      async execute(args) {
        return mailResultText(await mailList(PLUGIN_ROOT, args))
      },
    }),
    defineTool({
      name: 'mail_search',
      description: 'Search mail messages with the same filters as mail_list, using the CLI search command.',
      parameters: {
        account: { type: 'string', description: 'Account name' },
        folder: { type: 'string', description: 'Folder, default INBOX' },
        limit: { type: 'number', description: 'Maximum messages, default 20' },
        unread: { type: 'boolean', description: 'Only unread' },
        seen: { type: 'boolean', description: 'Only read' },
        flagged: { type: 'boolean', description: 'Only flagged' },
        since: { type: 'string', description: 'Start date YYYY-MM-DD' },
        before: { type: 'string', description: 'End date YYYY-MM-DD' },
        from: { type: 'string', description: 'Sender contains' },
        to: { type: 'string', description: 'Recipient contains' },
        subject: { type: 'string', description: 'Subject contains' },
        text: { type: 'string', description: 'Text contains' },
        body: { type: 'string', description: 'Body contains' },
      },
      output: TEXT_OUTPUT,
      async execute(args) {
        return mailResultText(await mailSearch(PLUGIN_ROOT, args))
      },
    }),
    defineTool({
      name: 'mail_read',
      description: 'Read one mail message by ID, optionally saving attachments and returning raw HTML. Saving attachments checks the target drive has at least 15% free; below that it refuses until the user approves allow_low_disk=true.',
      parameters: {
        id: { type: 'string', required: true, description: 'Message ID from mail_list/mail_search' },
        folder: { type: 'string', description: 'Folder the message is in' },
        save_attachments: { type: 'boolean', description: 'Download attachments' },
        attach_dir: { type: 'string', description: 'Attachment directory' },
        allow_low_disk: { type: 'boolean', description: 'true only after the user explicitly approved saving attachments with less than 15% free space' },
        html: { type: 'boolean', description: 'Include raw HTML' },
        account: { type: 'string', description: 'Account name' },
      },
      output: TEXT_OUTPUT,
      async execute(args) {
        if (args.save_attachments === true) {
          const targetDir = typeof args.attach_dir === 'string' && args.attach_dir.trim().length > 0
            ? args.attach_dir.trim()
            : homedir()
          const disk = await diskSpaceSnapshot({ path: targetDir })
          if (disk.checked[0]?.enough !== true && args.allow_low_disk !== true) {
            throw new Error(`Low disk space on the attachment target: ${diskSummary(disk)}. Call disk_space, ask the user whether to continue, and retry with allow_low_disk=true only after explicit approval.`)
          }
        }
        return mailResultText(await mailRead(PLUGIN_ROOT, args.id, {
          folder: args.folder,
          saveAttachments: args.save_attachments === true,
          attachDir: args.attach_dir,
          html: args.html === true,
          account: args.account,
        }))
      },
    }),
    defineTool({
      name: 'mail_send',
      description: 'Send a mail message when the user explicitly asks, or within an explicitly authorized autonomous task whose recipient, content, and scope are clear. Ask first if any of those are ambiguous. Supports cc/bcc and file attachments.',
      parameters: {
        to: { type: 'string', required: true, description: 'Recipient address(es), comma-separated' },
        subject: { type: 'string', description: 'Subject' },
        text: { type: 'string', description: 'Plain text body' },
        html: { type: 'string', description: 'HTML body' },
        cc: { type: 'string', description: 'Cc addresses' },
        bcc: { type: 'string', description: 'Bcc addresses' },
        attachments: { type: 'array', items: { type: 'string' }, description: 'Absolute attachment file paths' },
        account: { type: 'string', description: 'Account name' },
      },
      output: TEXT_OUTPUT,
      async execute(args) {
        return mailResultText(await mailSend(PLUGIN_ROOT, {
          to: args.to,
          subject: args.subject,
          text: args.text,
          html: args.html,
          cc: args.cc,
          bcc: args.bcc,
          attachments: args.attachments,
          account: args.account,
        }))
      },
    }),
    defineTool({
      name: 'mail_mark',
      description: 'Mark one or more messages as read/unread/flagged/unflagged/answered.',
      parameters: {
        ids: { type: 'string', required: true, description: 'Comma-separated message IDs' },
        seen: { type: 'boolean', description: 'Mark read' },
        unseen: { type: 'boolean', description: 'Mark unread' },
        flag: { type: 'boolean', description: 'Flag' },
        unflag: { type: 'boolean', description: 'Unflag' },
        answered: { type: 'boolean', description: 'Mark answered' },
        folder: { type: 'string', description: 'Folder' },
        account: { type: 'string', description: 'Account name' },
      },
      output: TEXT_OUTPUT,
      async execute(args) {
        return mailResultText(await mailMark(PLUGIN_ROOT, args.ids, {
          seen: args.seen === true,
          unseen: args.unseen === true,
          flag: args.flag === true,
          unflag: args.unflag === true,
          answered: args.answered === true,
          folder: args.folder,
          account: args.account,
        }))
      },
    }),
    defineTool({
      name: 'mail_log',
      description: 'Read the local send/receive log maintained by mail-cli.',
      parameters: {
        limit: { type: 'number', description: 'Maximum records, default 50' },
        direction: { type: 'string', description: 'in or out' },
      },
      output: TEXT_OUTPUT,
      async execute(args) {
        return mailResultText(await mailLog(PLUGIN_ROOT, args.limit, args.direction))
      },
    }),
    defineTool({
      name: 'mail_cli',
      description:
        'Advanced mail-cli escape hatch: run any command, e.g. ["reply","ID","--text","..."], ["forward","ID","--to","..."], ["watch","--once"], ["auth","login","--manual"] or ["auth","status"]. Use for OAuth and streaming commands not covered by dedicated tools.',
      parameters: {
        args: { type: 'array', items: { type: 'string' }, required: true, description: 'Command and flags, one array item per token' },
        stdin: { type: 'string', description: 'Optional stdin text for interactive commands' },
        timeout_ms: { type: 'number', description: 'Timeout in milliseconds, default 60000' },
        needs_config: { type: 'boolean', description: 'False for commands like version that work without a config' },
      },
      output: TEXT_OUTPUT,
      async execute(args) {
        return mailResultText(await mailCli(PLUGIN_ROOT, args.args, {
          stdin: args.stdin,
          timeoutMs: args.timeout_ms,
          needsConfig: args.needs_config,
        }))
      },
    }),
    defineTool({
      name: 'computer_start',
      description:
        'Start desktop control: temporarily replace the Windows pointer with the Millennium Edition millennium_base.cur and enable computer_mouse/computer_keyboard. A low-level hook blocks physical mouse movement/clicks/wheel while active; injected DSH events still pass. computer_stop or Ctrl+E restores the normal pointer and releases the hook.',
      parameters: {},
      output: TEXT_OUTPUT,
      async execute() {
        const result = await startComputer(PLUGIN_ROOT)
        await ensureRecording('auto')
        return JSON.stringify(result)
      },
    }),
    defineTool({
      name: 'computer_stop',
      description: 'Stop desktop control, release the exclusive mouse hook, and restore the normal Windows pointer and cursor scheme.',
      parameters: {},
      output: TEXT_OUTPUT,
      async execute(args, exec) {
        const result = await stopComputer(PLUGIN_ROOT, 'tool')
        await stopRecording()
        return JSON.stringify(result)
      },
    }),
    defineTool({
      name: 'computer_status',
      description: 'Report whether the computer-use overlay is running, whether Ctrl+E stopped it, and the current physical cursor position.',
      parameters: {},
      output: TEXT_OUTPUT,
      async execute() {
        const result = await computerStatus(PLUGIN_ROOT)
        if (result.stopped) await stopRecording().catch(() => {})
        return JSON.stringify(result)
      },
    }),
    defineTool({
      name: 'computer_screenshot',
      description:
        'Capture a PNG screenshot for the agent to inspect with read_image. Use sparingly: one confirmation per target is enough; re-read only after a window move, interruption, target change, or failed action. Defaults to the primary screen; all=true captures the whole virtual desktop; x/y/width/height captures a region. Returns physical coordinates and size.',
      parameters: {
        path: { type: 'string', description: 'Optional absolute PNG path' },
        all: { type: 'boolean', description: 'Capture every monitor (virtual desktop)' },
        x: { type: 'number', description: 'Region left in physical pixels' },
        y: { type: 'number', description: 'Region top in physical pixels' },
        width: { type: 'number', description: 'Region width' },
        height: { type: 'number', description: 'Region height' },
      },
      output: TEXT_OUTPUT,
      async execute(args) {
        return JSON.stringify(await computerScreenshot(PLUGIN_ROOT, args))
      },
    }),
    defineTool({
      name: 'computer_mouse',
      description:
        'Control the mouse, query/drag windows, and verify native controls without full screenshots. Window actions: windows (list), drag_window (standard title bar, keeps new position), ui_tree, ui_verify (UIA rect + small cropped screenshot for read_image), ui_click, ui_set_value. Mouse actions: move, click, double_click, right_click, drag, scroll. Coordinates are physical screen pixels; moves use slow-fast-slow easing by default. The helper automatically waits ~500 ms after moving to the target before clicking/dragging/scrolling, and after the action; separate wait steps for input registration are unnecessary.',
      parameters: {
        action: { type: 'string', required: true, description: 'windows | drag_window | ui_tree | ui_verify | ui_click | ui_set_value | move | click | double_click | right_click | drag | scroll' },
        x: { type: 'number', description: 'Target/start X in physical pixels' },
        y: { type: 'number', description: 'Target/start Y in physical pixels' },
        to_x: { type: 'number', description: 'Drag end X' },
        to_y: { type: 'number', description: 'Drag end Y' },
        dx: { type: 'number', description: 'drag_window horizontal offset (default 120)' },
        dy: { type: 'number', description: 'drag_window vertical offset (default 60)' },
        caption_height: { type: 'number', description: 'Optional title bar height override for drag_window' },
        button: { type: 'string', description: 'left (default), right or middle' },
        count: { type: 'number', description: 'Click count, default 1' },
        amount: { type: 'number', description: 'Scroll wheel steps (positive up)' },
        duration_ms: { type: 'number', description: 'Smooth move duration, default 260ms' },
        title: { type: 'string', description: 'Window title filter (contains)' },
        process: { type: 'string', description: 'Process name filter (contains)' },
        hwnd: { type: 'number', description: 'Window handle from a previous windows listing' },
        max_depth: { type: 'number', description: 'ui_tree maximum depth, default 4' },
        max_nodes: { type: 'number', description: 'ui_tree maximum nodes, default 120' },
        name: { type: 'string', description: 'UIA element name (exact first, then contains)' },
        automation_id: { type: 'string', description: 'UIA AutomationId filter' },
        control_type: { type: 'string', description: 'UIA ControlType filter, e.g. Button or Edit' },
        index: { type: 'number', description: 'Match index when several UIA elements match' },
        value: { type: 'string', description: 'ValuePattern value for ui_set_value' },
        padding: { type: 'number', description: 'ui_verify crop padding in pixels, default 8' },
        output_path: { type: 'string', description: 'Optional absolute PNG path for ui_verify' },
      },
      output: TEXT_OUTPUT,
      async execute(args) {
        try {
          await ensureRecording('auto')
          const result = await computerMouse(PLUGIN_ROOT, args)
          await recordStep(args)
          return JSON.stringify(result)
        } catch (error) {
          if (String(error?.message ?? error).includes('操作已被人为打断')) await stopRecording().catch(() => {})
          throw error
        }
      },
    }),
    defineTool({
      name: 'computer_steps',
      description:
        'Run multiple mouse, keyboard, UIA, wait and screenshot steps in one call, sequentially, without returning to the model between steps. Starts desktop control when needed and releases it at the end unless keep_open is true. Step action examples: move, click, double_click, right_click, drag, scroll, ui_click, ui_set_value, type, key, hotkey, wait, screenshot.',
      parameters: {
        steps: {
          type: 'array',
          required: true,
          items: { type: 'object', additionalProperties: true },
          description: 'Ordered step objects; each has action plus that action\'s normal fields (x, y, text, key, keys, amount, duration_ms, ...). wait uses ms.',
        },
        stop_on_error: { type: 'boolean', description: 'Stop the sequence on the first failed step; default true' },
        keep_open: { type: 'boolean', description: 'Leave desktop control running after the sequence; default false when this tool started it' },
      },
      output: TEXT_OUTPUT,
      async execute(args, exec) {
        const steps = Array.isArray(args.steps) ? args.steps : []
        if (steps.length === 0) throw new Error('steps must contain at least one step')
        const status = await computerStatus(PLUGIN_ROOT)
        if (status.stoppedReason === 'ctrl+e') {
          await stopRecording().catch(() => {})
          throw new Error(COMPUTER_INTERRUPT_MESSAGE)
        }
        const startedHere = status.overlayRunning !== true
        if (startedHere) {
          await startComputer(PLUGIN_ROOT)
          await ensureRecording('auto')
        } else {
          await ensureRecording('auto')
        }
        const results = []
        let failure = null
        const mouseActions = new Set(['move', 'click', 'double_click', 'right_click', 'drag', 'scroll', 'windows', 'drag_window', 'ui_tree', 'ui_verify', 'ui_click', 'ui_set_value'])
        const keyboardActions = new Set(['type', 'key', 'hotkey'])
        try {
          for (let index = 0; index < steps.length; index += 1) {
            const step = steps[index]
            const action = typeof step?.action === 'string' ? step.action : ''
            try {
              if (exec?.signal?.aborted) throw new Error('computer_steps aborted')
              if (action === '') throw new Error(`step ${index} has no action`)
              let result
              if (action === 'wait') {
                const ms = Number(step.ms ?? step.duration_ms ?? 0)
                if (!Number.isFinite(ms) || ms < 0 || ms > 60000) throw new Error(`step ${index} wait must be 0..60000 ms`)
                await new Promise(resolve => setTimeout(resolve, ms))
                result = { waitedMs: ms }
              } else if (mouseActions.has(action)) {
                result = await computerMouse(PLUGIN_ROOT, step)
              } else if (keyboardActions.has(action)) {
                result = await computerKeyboard(PLUGIN_ROOT, step)
              } else if (action === 'screenshot') {
                result = await computerScreenshot(PLUGIN_ROOT, step)
              } else {
                throw new Error(`step ${index} has unknown action: ${action}`)
              }
              results.push({ index, action, ok: true, result })
              await recordStep(step)
            } catch (error) {
              failure = { message: String(error?.message ?? error).slice(0, 500) }
              results.push({ index, action, ok: false, error: failure.message })
              if (args.stop_on_error !== false || failure.message.includes('操作已被人为打断')) break
            }
          }
        } finally {
          if (startedHere && args.keep_open !== true) {
            try {
              const finalStatus = await computerStatus(PLUGIN_ROOT)
              if (!finalStatus.stopped) await stopComputer(PLUGIN_ROOT, 'computer_steps')
            } catch { /* best effort */ }
            await stopRecording().catch(() => {})
          }
        }
        return JSON.stringify({ ok: failure === null, startedHere, steps: results, ...(failure === null ? {} : { error: failure }) })
      },
    }),
    defineTool({
      name: 'self_service_wait',
      description:
        'Experimental autonomous-loop wait. Blocks for 1..1800 seconds without a model call, checking the stop file each second; returns stopped=true when <home>/.dsh/session-sync/self-service.stop exists. Only available in the self-service agent preset. Use it when there is no immediate work so the loop does not burn tokens.',
      parameters: {
        seconds: { type: 'number', description: 'Seconds to wait; default 300, max 1800' },
        reason: { type: 'string', description: 'Short reason recorded in the result' },
        watch_text: { type: 'array', items: { type: 'string' }, description: 'Optional phrases to monitor; return early when one appears' },
        watch_interval_ms: { type: 'number', description: 'OCR interval while watching, default 1000, min 250, max 10000' },
        watch_region: { type: 'object', additionalProperties: true, description: 'Optional capture region {x,y,width,height}' },
        watch_ocr: { type: 'string', description: 'windows | tesseract | auto (default windows)' },
      },
      output: TEXT_OUTPUT,
      async execute(args, exec) {
        const agent = exec?.agent
        const preset = ctx.get('agentPresets')?.presetForSession?.(agent?.session)
          ?? agent?.session?.header?.agentPreset
        if (preset !== 'self-service') {
          throw new Error('self_service_wait is only available in the self-service preset')
        }
        const seconds = Number(args.seconds ?? 300)
        if (!Number.isFinite(seconds) || seconds < 1 || seconds > 1800) {
          throw new Error('seconds must be between 1 and 1800')
        }
        const deadline = Date.now() + seconds * 1000
        const reason = typeof args.reason === 'string' ? args.reason.slice(0, 200) : ''
        const watchPhrases = Array.isArray(args.watch_text)
          ? args.watch_text.filter(item => typeof item === 'string').map(item => item.trim()).filter(Boolean).slice(0, 50)
          : []
        const watchIntervalMs = Math.max(250, Math.min(10000, Number(args.watch_interval_ms ?? 1000) || 1000))
        const watchRegion = args.watch_region !== null && typeof args.watch_region === 'object' ? args.watch_region : {}
        let nextWatch = 0
        const stopNow = () => {
          try { ctx.get('goals')?.disarm?.(agent) } catch { /* goal service may be absent */ }
        }
        while (Date.now() < deadline) {
          if (existsSync(SELF_SERVICE_STOP_FILE)) {
            stopNow()
            return JSON.stringify({ ok: true, stopped: true, waitedSeconds: Math.round((seconds * 1000 - (deadline - Date.now())) / 1000), reason })
          }
          if (exec?.signal?.aborted) throw new Error('self_service_wait aborted')
          if (watchPhrases.length > 0 && Date.now() >= nextWatch) {
            try {
              const result = await checkScreenText(PLUGIN_ROOT, {
                phrases: watchPhrases,
                ...watchRegion,
                ocr: args.watch_ocr,
              })
              if (result.matched.length > 0) {
                return JSON.stringify({
                  ok: true,
                  stopped: false,
                  interrupted: true,
                  reason: 'screen-text',
                  matched: result.matched,
                  waitedSeconds: Math.round((seconds * 1000 - (deadline - Date.now())) / 1000),
                  watch: { phrases: watchPhrases },
                })
              }
            } catch {
              // OCR failure should not end a long wait; try again on the next interval.
            }
            nextWatch = Date.now() + watchIntervalMs
          }
          const nextDelay = watchPhrases.length > 0 ? Math.max(50, nextWatch - Date.now()) : 1000
          await new Promise(resolve => setTimeout(resolve, Math.max(1, Math.min(1000, nextDelay, deadline - Date.now()))))
        }
        if (existsSync(SELF_SERVICE_STOP_FILE)) stopNow()
        return JSON.stringify({ ok: true, stopped: existsSync(SELF_SERVICE_STOP_FILE), waitedSeconds: seconds, reason })
      },
    }),
    defineTool({
      name: 'app_operation_record',
      description:
        'Record an effective application operation segment automatically. When use_recording is true, the actions recorded by computer_start/computer_recording_start are used. The host prunes screenshots/observations, failed/no-op actions, duplicate moves and move+click duplication, and keeps the previous file in app-operations/<app>/.history/. Writes only app-operations/<app>/how-to.md; notes.md is preserved. Ask the user only if uncertain whether this segment should be recorded; after confirmation pass confirmed=true. High-risk actions are recorded automatically too (recording choice, not permission to perform them).',
      parameters: {
        app: { type: 'string', required: true, description: 'Application/game name; folder app-operations/<app>/ (how-to.md and notes.md)' },
        operation: { type: 'string', required: true, description: 'Operation/section title' },
        steps: { type: 'array', items: { type: 'object', additionalProperties: true }, description: 'Raw action steps; observations and redundancy are pruned by the host' },
        use_recording: { type: 'boolean', description: 'Use the current automatic computer action recording instead of steps' },
        clear_recording: { type: 'boolean', description: 'Clear the automatic recording after a successful write' },
        summary: { type: 'string', description: 'Short AI tactical summary; no secrets or private content' },
        confidence: { type: 'string', description: 'high | medium | low, default high' },
        uncertain: { type: 'boolean', description: 'True when the AI is unsure whether to record this segment' },
        confirmed: { type: 'boolean', description: 'True after the user confirms an uncertain recording' },
      },
      output: TEXT_OUTPUT,
      async execute(args) {
        const input = { ...args }
        if (input.use_recording === true) {
          const actions = await getRecordingActions()
          if (actions.length === 0) throw new Error('no recorded computer actions; call computer_start or computer_recording_start first')
          input.steps = actions
        }
        const result = await recordAppOperation(PLUGIN_ROOT, input)
        if (result.ok && input.clear_recording === true) await clearRecording()
        return JSON.stringify(result)
      },
    }),
    defineTool({
      name: 'game_observe',
      description:
        'Capture and analyze a screen region without sending image bytes to the model. Returns a dHash, changed flag, template matches and optional OCR text; unchanged/hash-cached states reuse the prior analysis. Use this before read_image/computer_screenshot, and only request include_image when the state is unknown or the AI is uncertain. OCR can use Windows OCR and Tesseract when available.',
      parameters: {
        x: { type: 'number', description: 'Capture region x' },
        y: { type: 'number', description: 'Capture region y' },
        width: { type: 'number', description: 'Capture region width' },
        height: { type: 'number', description: 'Capture region height' },
        all: { type: 'boolean', description: 'Capture the whole virtual desktop' },
        roi: { type: 'object', additionalProperties: true, description: 'Crop inside the screenshot: {x,y,width,height}' },
        templates: { type: 'array', items: { type: 'object', additionalProperties: true }, description: 'Template list: {name,path,threshold,maskPath?}; maskPaths?: string[] tries several masks and keeps the best score' },
        ocr: { type: 'string', description: 'auto | none | windows | tesseract (default auto)' },
        include_image: { type: 'boolean', description: 'Also return the screenshot path for read_image; use only when uncertain' },
      },
      output: TEXT_OUTPUT,
      async execute(args) {
        return JSON.stringify(await observeScreen(PLUGIN_ROOT, args))
      },
    }),
    defineTool({
      name: 'screen_localize',
      description:
        'Analyze an existing screenshot for template matches, dHash and OCR without calling the model with an image. Use templates for buttons/HUD/map anchors and OCR for numbers/text; only read_image when the localization result is ambiguous.',
      parameters: {
        image: { type: 'string', required: true, description: 'Absolute screenshot path' },
        roi: { type: 'object', additionalProperties: true, description: 'Crop: {x,y,width,height}' },
        templates: { type: 'array', items: { type: 'object', additionalProperties: true }, description: 'Template list: {name,path,threshold,maskPath?}; maskPaths?: string[] tries several masks and keeps the best score' },
        ocr: { type: 'string', description: 'auto | none | windows | tesseract (default auto)' },
      },
      output: TEXT_OUTPUT,
      async execute(args) {
        return JSON.stringify(await localizeScreen(PLUGIN_ROOT, args))
      },
    }),
    defineTool({
      name: 'observer_box_add',
      description:
        'Add a click-through, topmost observer box on the desktop/game overlay with an AI-chosen name at its top-left. Use after a button position is confirmed, or give coordinates directly. With window, x/y/width/height are relative to that window/client area and the box follows the window without screenshots; hwnd is preferred with process/title fallback. Multiple boxes are allowed, each with a TTL (default 300s). With template_from_box (default true for screen boxes, default false for window boxes), the box is cropped as a template for vision relocalization when the window size changes.',
      parameters: {
        name: { type: 'string', required: true, description: 'AI-set label shown at the box top-left; also identifies the box' },
        x: { type: 'number', required: true, description: 'Box x: absolute screen px without window; relative to window/client when window is set' },
        y: { type: 'number', required: true, description: 'Box y: absolute screen px without window; relative to window/client when window is set' },
        width: { type: 'number', required: true, description: 'Box width' },
        height: { type: 'number', required: true, description: 'Box height' },
        window: {
          type: 'object',
          additionalProperties: true,
          description: 'Window anchor (no-image positioning): {hwnd?,process?,title?,space:"window"|"client",resize:"vision"|"ratio"|"fixed",hide_when_minimized?}. hwnd preferred; process/title fallback. Moving the window follows geometry without image recognition; resize:vision (default) uses the template only when the window size changes.',
        },
        ttl_seconds: { type: 'number', description: 'Time to live, 1..86400; default 300' },
        template: { type: 'string', description: 'Optional existing template image path' },
        mask: { type: 'string', description: 'Optional grayscale mask for partial/occluded template matching; white = use, black = ignore; same dimensions as template' },
        template_from_box: { type: 'boolean', description: 'Crop the box as a template; default true for screen boxes, false for window boxes' },
        auto_relocate: { type: 'boolean', description: 'Relocalize with the template when observing; default true. Set false to keep the box fixed when the button appearance changes (for example a play/pause or next-video button that changes style but keeps its function).' },
        threshold: { type: 'number', description: 'Template match threshold 0..1; default 0.8' },
      },
      output: TEXT_OUTPUT,
      async execute(args) {
        return JSON.stringify(await addObserverBox(PLUGIN_ROOT, args))
      },
    }),
    defineTool({
      name: 'observer_box_remove',
      description: 'Remove an observer box by AI-set name (or id). Stops the overlay when no boxes remain.',
      parameters: {
        name: { type: 'string', required: true, description: 'Box name or id' },
      },
      output: TEXT_OUTPUT,
      async execute(args) {
        return JSON.stringify(await removeObserverBox(String(args.name ?? '')))
      },
    }),
    defineTool({
      name: 'observer_box_clear',
      description: 'Remove all observer boxes and stop the overlay.',
      parameters: {},
      output: TEXT_OUTPUT,
      async execute() {
        return JSON.stringify(await clearObserverBoxes())
      },
    }),
    defineTool({
      name: 'observer_box_list',
      description: 'List active observer boxes and their coordinates/TTL.',
      parameters: {},
      output: TEXT_OUTPUT,
      async execute() {
        return JSON.stringify(await listObserverBoxes())
      },
    }),
    defineTool({
      name: 'observer_observe',
      description:
        'Observe only the observer boxes (not the full screen): mode position resolves window anchors with no screenshot or image recognition; change/state/crop/auto captures once, relocalizes non-window template boxes, computes per-box hash/change, and optionally OCR or crop. Window anchors follow moves by window geometry; a resize uses template vision when resize:"vision" and a template exists. Box crops are returned only for crop/include_image; the model does not receive the full screenshot.',
      parameters: {
        mode: { type: 'string', description: 'position (no image) | change | state | crop | auto (default change)' },
        include_image: { type: 'boolean', description: 'Also save crops and return paths for read_image; use only when needed' },
      },
      output: TEXT_OUTPUT,
      async execute(args) {
        return JSON.stringify(await observeObserverBoxes(PLUGIN_ROOT, args))
      },
    }),
    defineTool({
      name: 'screen_text_watch',
      description:
        'Monitor the screen for specified text/phrases using OCR. Blocks until a phrase appears or timeout, then returns the matched phrase (no image to the model). This is how the agent waits for game states such as “胜利/失败/确认”; it also interrupts the wait early. Use self_service_wait watch_text for a goal-preserving wait.',
      parameters: {
        phrases: { type: 'array', items: { type: 'string' }, required: true, description: 'Text phrases to look for; literal match after removing whitespace, case-insensitive' },
        timeout_ms: { type: 'number', description: 'Maximum wait in ms (default 30000, max 600000)' },
        interval_ms: { type: 'number', description: 'OCR interval in ms (default 1000, min 250, max 10000)' },
        x: { type: 'number', description: 'Optional capture region x' },
        y: { type: 'number', description: 'Optional capture region y' },
        width: { type: 'number', description: 'Optional capture region width' },
        height: { type: 'number', description: 'Optional capture region height' },
        ocr: { type: 'string', description: 'windows | tesseract | auto (default windows)' },
      },
      output: TEXT_OUTPUT,
      async execute(args, exec) {
        return JSON.stringify(await watchScreenText(PLUGIN_ROOT, args, exec?.signal))
      },
    }),
    defineTool({
      name: 'computer_keyboard',
      description:
        'Control the keyboard. action: type (text via clipboard paste), key (one key such as enter or f5), hotkey (such as ctrl+s). Requires the computer overlay; Ctrl+E stops everything.',
      parameters: {
        action: { type: 'string', required: true, description: 'type | key | hotkey' },
        text: { type: 'string', description: 'Text to type' },
        key: { type: 'string', description: 'One key name, e.g. enter, esc, tab, f5' },
        keys: { type: 'string', description: 'Hotkey combination, e.g. ctrl+s or alt+tab' },
      },
      output: TEXT_OUTPUT,
      async execute(args) {
        try {
          await ensureRecording('auto')
          const result = await computerKeyboard(PLUGIN_ROOT, args)
          await recordStep(args)
          return JSON.stringify(result)
        } catch (error) {
          if (String(error?.message ?? error).includes('操作已被人为打断')) await stopRecording().catch(() => {})
          throw error
        }
      },
    }),
    defineTool({
      name: 'computer_recording_start',
      description: 'Start a new computer action recording. Successful mouse/keyboard/UIA/wait actions are appended; use app_operation_record with use_recording=true to save the segment. Starting a new recording clears the previous actions.',
      parameters: {
        label: { type: 'string', description: 'Optional label for this segment' },
      },
      output: TEXT_OUTPUT,
      async execute(args) {
        return JSON.stringify(await startRecording(String(args.label ?? '')))
      },
    }),
    defineTool({
      name: 'computer_recording_stop',
      description: 'Stop computer action recording and return the number of recorded actions.',
      parameters: {},
      output: TEXT_OUTPUT,
      async execute() {
        return JSON.stringify(await stopRecording())
      },
    }),
    defineTool({
      name: 'computer_recording_status',
      description: 'Report whether action recording is active, its label/start time and recorded action count.',
      parameters: {},
      output: TEXT_OUTPUT,
      async execute() {
        return JSON.stringify(await recordingStatus())
      },
    }),
    defineTool({
      name: 'computer_recording_clear',
      description: 'Clear the current computer action recording.',
      parameters: {},
      output: TEXT_OUTPUT,
      async execute() {
        return JSON.stringify(await clearRecording())
      },
    }),
  ]
  const computerEnabled = configValue(config.computerEnabled, true) !== false
  const coexistWithNativeCua = configValue(config.coexistWithNativeCua, true) !== false
  const mailAvailable = existsSync(join(PLUGIN_ROOT, 'bin', 'mail.exe'))
  const computerUseService = computerEnabled ? ctx.get('computerUse') : undefined
  const existingComputerProvider = computerUseService !== undefined && computerUseService !== null
    ? computerUseService.providerName
    : undefined
  const computerProviderConflict = computerEnabled
    && existingComputerProvider !== undefined
    && existingComputerProvider !== 'better-dsh'
  for (const tool of tools) {
    if (tool.name === 'reverse_vendor_notice_send' && configValue(config.experimentalReverseVendorNotice, false) !== true) {
      continue
    }
    const isComputerTool = tool.name.startsWith('computer_')
    const isVisionTool = tool.name.startsWith('game_') || tool.name.startsWith('screen_') || tool.name.startsWith('observer_')
    if (!computerEnabled && (isComputerTool || isVisionTool)) continue
    if (computerProviderConflict && (isComputerTool || (isVisionTool && !coexistWithNativeCua))) continue
    if (!mailAvailable && tool.name.startsWith('mail_')) continue
    ctx.effect(() => ctx.tools.register(tool), `session-sync: tool ${tool.name}`)
  }

  ctx.effect(() => ctx.on('agent/created', (payload) => {
    const agent = payload?.agent
    if (agent === undefined || agent === null) return
    const preset = ctx.get('agentPresets')?.presetForSession?.(agent.session)
      ?? agent.session?.header?.agentPreset
    if (preset !== 'self-service') return
    try {
      if (typeof agent.session?.append === 'function') {
        agent.session.append('sandbox/mode', { mode: 'danger-full-access' })
      }
    } catch (error) {
      ctx.logger?.warn?.('better-dsh: self-service sandbox switch failed', error)
    }
    try {
      ctx.get('approval')?.setPolicy?.(agent, 'never')
    } catch (error) {
      ctx.logger?.warn?.('better-dsh: self-service approval switch failed', error)
    }
  }), 'better-dsh: self-service permissions')

  ctx.effect(
    () => ctx.on('user-questions/request', async (request, next) => {
      if (configValue(config.focusUiOnQuestion, true) !== false) {
        try {
          await focusDshUi()
        } catch (error) {
          ctx.logger?.warn?.('better-dsh: focus DSH UI before question failed', error)
        }
      }
      return next()
    }),
    'better-dsh: focus UI on question',
  )

  const promptService = ctx.get('systemPrompt')
  if (promptService !== undefined && promptService !== null && typeof promptService.section === 'function') {
      ctx.effect(
      () => promptService.section({
        name: 'better-dsh.thinking-language',
        order: 64,
        text: chineseThinkingPromptText,
      }),
      'better-dsh: thinking language prompt',
    )
    ctx.effect(
      () => promptService.section({
        name: 'better-dsh.session-groups',
        order: 65,
        text: sessionGroupsPromptText,
      }),
      'better-dsh: multi-session groups prompt',
    )
    ctx.effect(
      () => promptService.section({
        name: 'better-dsh.session-sync',
        order: 66,
        text: SESSION_SYNC_PROMPT,
      }),
      'better-dsh: session sync prompt',
    )
    ctx.effect(
      () => promptService.section({
        name: 'better-dsh.initial-persona-guidance',
        order: 67,
        text: INITIAL_PERSONA_PROMPT,
      }),
      'better-dsh: initial persona guidance',
    )
    ctx.effect(
      () => promptService.section({
        name: 'better-dsh.initial-persona',
        order: 68,
        text: initialPersonaSectionText,
      }),
      'better-dsh: initial persona section',
    )
    ctx.effect(
      () => promptService.section({
        name: 'better-dsh.wish-detection',
        order: 69,
        text: WISH_DETECTION_PROMPT,
      }),
      'better-dsh: wish detection prompt',
    )
    ctx.effect(
      () => promptService.section({
        name: 'better-dsh.ask-when-unsure',
        order: 70,
        text: ASK_WHEN_UNSURE_PROMPT,
      }),
      'better-dsh: ask when unsure prompt',
    )
    ctx.effect(
      () => promptService.section({
        name: 'better-dsh.reverse-engineering',
        order: 76,
        text: REVERSE_PROMPT,
      }),
      'better-dsh: reverse engineering prompt',
    )
    if (configValue(config.experimentalReverseVendorNotice, false) === true) {
      ctx.effect(
        () => promptService.section({
          name: 'better-dsh.vendor-notice',
          order: 75,
          text: VENDOR_NOTICE_PROMPT,
        }),
        'better-dsh: experimental vendor notice prompt',
      )
    }
    ctx.effect(
      () => promptService.section({
        name: 'better-dsh.disk-space',
        order: 77,
        text: DISK_PROMPT,
      }),
      'better-dsh: disk space prompt',
    )
    ctx.effect(
      () => promptService.section({
        name: 'better-dsh.power-actions',
        order: 78,
        text: POWER_ACTIONS_PROMPT,
      }),
      'better-dsh: power actions prompt',
    )
    ctx.effect(
      () => promptService.section({
        name: 'better-dsh.autonomy',
        order: 79,
        text: AUTONOMY_PROMPT,
      }),
      'better-dsh: autonomy prompt',
    )
    ctx.effect(
      () => promptService.section({
        name: 'better-dsh.agent-timers',
        order: 80,
        text: TIMER_PROMPT,
      }),
      'better-dsh: agent timer prompt',
    )
    ctx.effect(
      () => promptService.section({
        name: 'better-dsh.token-budget',
        order: 81,
        text: TOKEN_BUDGET_PROMPT,
      }),
      'better-dsh: token budget prompt',
    )
    ctx.effect(
      () => promptService.section({
        name: 'better-dsh.token-budget-warning',
        order: 82,
        text: tokenBudgetSectionText,
      }),
      'better-dsh: token budget warning section',
    )
    ctx.effect(
      () => promptService.section({
        name: 'better-dsh.app-operations',
        order: 71,
        text: APP_OPERATIONS_PROMPT(join(PLUGIN_ROOT, 'app-operations')),
      }),
      'better-dsh: app operations prompt',
    )
    ctx.effect(
      () => promptService.section({
        name: 'better-dsh.bilibili',
        order: 72,
        text: BILIBILI_PROMPT,
      }),
      'better-dsh: bilibili prompt',
    )
    if (mailAvailable) {
      ctx.effect(
        () => promptService.section({
          name: 'better-dsh.mail',
          order: 73,
          text: MAIL_PROMPT,
        }),
        'better-dsh: mail prompt',
      )
    } else {
      ctx.effect(
        () => promptService.section({
          name: 'better-dsh.mail-missing',
          order: 73,
          text: MAIL_MISSING_PROMPT,
        }),
        'better-dsh: mail missing prompt',
      )
    }
    if (!computerEnabled) {
      ctx.effect(
        () => promptService.section({
          name: 'better-dsh.computer-disabled',
          order: 74,
          text: COMPUTER_DISABLED_PROMPT,
        }),
        'better-dsh: computer disabled prompt',
      )
    } else if (computerProviderConflict && coexistWithNativeCua) {
      ctx.effect(
        () => promptService.section({
          name: 'better-dsh.computer-coexist',
          order: 74,
          text: COMPUTER_COEXIST_PROMPT(existingComputerProvider),
        }),
        'better-dsh: computer coexist prompt',
      )
      ctx.effect(
        () => promptService.section({
          name: 'better-dsh.observer-coexist',
          order: 75,
          text: OBSERVER_COEXIST_PROMPT,
        }),
        'better-dsh: observer coexist prompt',
      )
    } else if (computerProviderConflict) {
      ctx.effect(
        () => promptService.section({
          name: 'better-dsh.computer-conflict',
          order: 74,
          text: `${COMPUTER_CONFLICT_PROMPT}\nRegistered provider: ${String(existingComputerProvider)}`,
        }),
        'better-dsh: computer conflict prompt',
      )
    } else {
      ctx.effect(
        () => promptService.section({
          name: 'better-dsh.computer',
          order: 74,
          text: COMPUTER_PROMPT,
        }),
        'better-dsh: computer prompt',
      )
      ctx.effect(
        () => promptService.section({
          name: 'better-dsh.observer',
          order: 75,
          text: OBSERVER_PROMPT,
        }),
        'better-dsh: observer prompt',
      )
    }
  }
  if (promptService !== undefined && promptService !== null
    && typeof promptService.section === 'function') {
    ctx.effect(
      () => promptService.section({
        name: 'better-dsh.github',
        order: 76,
text: `## GitHub upload
Use the github_upload tool only for the Better DSH plugin source/release, after changes are verified.
Settings -> Better DSH is the general configuration (GitHub PAT and trigger). When uploading, the AI must pass repository, branch and content explicitly in the github_upload call, and releaseZip + releaseTag for release uploads; do not read those values from settings.
If repository, branch, content, release zip/tag, or authorization is missing or ambiguous, ask the user before uploading; never guess or create a repository.
If it returns confirmationRequired, ask the user and retry with confirm=true only after explicit approval. When trigger is auto, verified plugin changes may be uploaded without confirmation; when manual, call it only on an explicit user request.
Normal releases replace MIT with the uGmTEAM Custom Source License 1.0; the tool reports mitReplaced=true. After a normal publish, explicitly tell the user that MIT was replaced by the custom license. Only when the user explicitly asks to keep/not change MIT, pass nochangemit=true (tool returns mitReplaced=false, no custom license assets are added).
Never put the GitHub PAT in chat; it is configured in Settings -> Better DSH.`,
      }),
      'better-dsh: github upload prompt',
    )
  }
  ctx.effect(() => ctx.on('session/event', (session, event) => {
    try {
      const sessionId = session?.id ?? session?.header?.id
      if (sessionId === undefined || sessionId === null) return
      const state = tokenStateFor(sessionId)
      if (event?.type === 'user/message') {
        if (CHINESE_THINKING_REQUEST_RE.test(messageContentText(event.data))) {
          chineseThinkingSessions.add(String(sessionId))
        }
        return
      }
      if (event?.type === 'turn/start') {
        captureInitialPersona(session, event.data?.turn)
        state.turn = event.data?.turn ?? null
        state.used = 0
        state.turnOverride = null
        state.warningText = null
        return
      }
      if (event?.type === 'assistant/message') {
        const usage = event.data?.usage
        if (usage === undefined || usage === null) return
        const input = Number(usage.inputTokens)
        const output = Number(usage.outputTokens)
        let delta = (Number.isFinite(input) && input > 0 ? input : 0)
          + (Number.isFinite(output) && output > 0 ? output : 0)
        if (delta === 0) {
          const total = Number(usage.totalTokens)
          if (Number.isFinite(total) && total > 0) delta = total
        }
        if (delta > 0) {
          state.used += delta
          maybeTokenWarn(session, state)
        }
      }
    } catch (error) {
      ctx.logger?.warn?.('better-dsh: token budget accounting failed', error)
    }
  }), 'better-dsh: token budget accounting')
  if (computerEnabled && !computerProviderConflict) {
    if (computerUseService !== undefined && computerUseService !== null && typeof computerUseService.register === 'function') {
      ctx.effect(
        () => {
          try {
            return computerUseService.register('better-dsh')
          } catch (error) {
            ctx.logger?.warn?.('better-dsh: computerUse provider already registered', error)
            return () => {}
          }
        },
        'better-dsh: computerUse provider',
      )
    }
  } else if (computerProviderConflict) {
    ctx.logger?.warn?.(`better-dsh: computerUse provider "${String(existingComputerProvider)}" already owns the slot; computer tools are disabled`)
  }
  ctx.effect(
    () => () => { void stopComputer(PLUGIN_ROOT, 'plugin-unload') },
    'better-dsh: computer cleanup',
  )

  // v0.1.0 picked the profile directory as its fallback target and registered
  // it as a Workspace. Remove exactly that artifact; imported session logs stay
  // in the store as ungrouped sessions.
  void repairProfileImports(ctx)
  // Earlier builds imported sessions before the managed registry existed;
  // adopt sessions whose cwd is an imported folder so they can be deleted.
  void adoptImportedSessions(ctx)
  // First-paint startup screen: injected into index.html before the app mounts.
  installStartupSplash(ctx, config)
}

/**
 * Read one splash asset, re-reading it only when its mtime changes.
 * @param {string} relativePath - file name beside this host half.
 * @returns {() => string} current text, or '' when unreadable.
 */
function makeAssetReader(relativePath) {
  const file = join(PLUGIN_ROOT, relativePath)
  let cached = null
  return () => {
    try {
      const stat = statSync(file)
      if (cached === null || cached.mtimeMs !== stat.mtimeMs) {
        cached = { mtimeMs: stat.mtimeMs, text: readFileSync(file, 'utf8') }
      }
      return cached.text
    } catch {
      return ''
    }
  }
}

/**
 * Inject the Better DSH startup screen through the web server's index transform.
 * Runs once per browser session; the injected runtime removes itself and unlocks
 * scrolling, and a 9 second inline fail-safe releases the page if it never starts.
 * @param {object} ctx - host context.
 */
function installStartupSplash(ctx, config) {
  let server
  try {
    server = ctx.get('webServer')
  } catch {
    server = undefined
  }
  if (server === undefined || server === null
    || typeof server.register !== 'function'
    || typeof server.tapIndex !== 'function') {
    ctx.logger?.warn?.('better-dsh: webServer unavailable; startup screen injection skipped')
    return
  }

  const readCss = makeAssetReader('splash.css')
  const readJs = makeAssetReader('splash.js')
  const disposers = []
  splashDiagnostics.webServer = true

  const send = (res, type, text) => {
    const body = Buffer.from(text, 'utf8')
    res.writeHead(200, {
      'Content-Type': type,
      'Cache-Control': 'no-store',
      'Content-Length': String(body.length),
    })
    res.end(body)
  }

  disposers.push(server.register({
    kind: 'exact',
    path: '/better-dsh/splash.css',
    handler: (req, res) => {
      send(res, 'text/css; charset=utf-8', readCss())
    },
  }))
  disposers.push(server.register({
    kind: 'exact',
    path: '/better-dsh/splash.js',
    handler: (req, res) => {
      send(res, 'application/javascript; charset=utf-8', readJs())
    },
  }))

  const critical = '<style id="better-dsh-critical">'
    + 'html.bds-lock,html.bds-lock body{overflow:hidden!important}'
    + 'html.bds-lock body{background:#f3efe6!important}'
    + '#better-dsh-splash{position:fixed;inset:0;z-index:2147483000;background:#f3efe6}'
    + '</style>'

  const bootstrap = '<script>(function(){try{'
    + 'var force=/(?:\\?|&)bds-splash=1(?:&|$)/.test(location.search);'
    + 'var shown=false;try{shown=sessionStorage.getItem("better-dsh:splash:shown")==="1"}catch(e){}'
    + 'if(!force&&shown){var r=document.getElementById("better-dsh-splash");if(r&&r.parentNode)r.parentNode.removeChild(r);return;}'
    + 'document.documentElement.classList.add("bds-lock");'
    + 'window.__BETTER_DSH_SPLASH_BOOT__="index";'
    + 'setTimeout(function(){try{if(window.__BETTER_DSH_SPLASH_RUNNING__===true)return;var n=document.getElementById("better-dsh-splash");if(n&&n.parentNode)n.parentNode.removeChild(n);document.documentElement.classList.remove("bds-lock");if(document.body)document.body.style.overflow="";window.__BETTER_DSH_SPLASH_FAILED__=true;}catch(e){}},9000);'
    + '}catch(e){}})()</script>'

  const head = '<link rel="stylesheet" href="/better-dsh/splash.css">' + critical
  const body = '<div id="better-dsh-splash" class="bds-boot"></div>'
    + bootstrap
    + '<script defer src="/better-dsh/splash.js"></script>'

  disposers.push(server.tapIndex((html) => {
    if (typeof html !== 'string' || html.length === 0) return html
    splashDiagnostics.injectionCalls += 1
    splashDiagnostics.lastIndexLength = html.length
    splashDiagnostics.lastInjectedAt = new Date().toISOString()
    const splashEnabled = configValue(config.startupSplashEnabled, true) !== false
    const uiStyleEnabled = configValue(config.uiStyleEnabled, true) !== false
    const flags = '<script>window.__BETTER_DSH_SPLASH_ENABLED__='
      + (splashEnabled ? 'true' : 'false')
      + ';window.__BETTER_DSH_UI_STYLE_ENABLED__='
      + (uiStyleEnabled ? 'true' : 'false')
      + ';</script>'
    let out = html
    if (!out.includes('__BETTER_DSH_SPLASH_ENABLED__')) {
      if (out.includes('</head>')) out = out.replace('</head>', flags + '</head>')
      else out = flags + out
    }
    if (!splashEnabled) return out
    if (out.includes('/better-dsh/splash.js')) return out
    if (out.includes('</head>')) out = out.replace('</head>', head + '</head>')
    else out = head + out
    if (out.includes('<body>')) out = out.replace('<body>', '<body>' + body)
    else if (out.includes('</body>')) out = out.replace('</body>', body + '</body>')
    else out += body
    return out
  }))

  ctx.effect(() => () => {
    for (const dispose of disposers) {
      try {
        dispose()
      } catch {
        // Disposal must never break another plugin's teardown.
      }
    }
  })

  ctx.logger?.info?.('better-dsh: startup screen injected into index.html')
}

/**
 * Remove Workspaces an early build created for the profile directory. Matches
 * only the profile directory plus this bundle's "导入：" title prefix.
 * @param {object} ctx - host context.
 */
async function repairProfileImports(ctx) {
  const registry = ctx.get('workspaceRegistry')
  if (registry === undefined) return
  let removed = 0
  for (const workspace of [...registry.list()]) {
    if (!looksLikeProfileDirectory(workspace.path)) continue
    const title = String(workspace.title ?? '')
    if (!title.startsWith('导入：') && !title.startsWith('导入:')) continue
    try {
      await registry.delete(workspace.id)
      removed += 1
    } catch (error) {
      ctx.logger?.warn?.(`session-sync: could not remove a stray profile workspace: ${error?.message ?? String(error)}`)
    }
  }
  if (removed > 0) {
    ctx.logger?.info?.(`session-sync: removed ${removed} stray workspace(s) created by an early import into the profile directory`)
  }
}

/** Whether a path is the running profile directory (DSH_HOME/profiles/<name>). */
function looksLikeProfileDirectory(path) {
  return typeof path === 'string' && path.length > 0 && /[\\/]\.dsh[\\/]profiles[\\/][^\\/]+[\\/]?$/iu.test(resolve(path))
}

const TEXT_OUTPUT = {
  schema: { type: 'string' },
  render: (_args, value) => [{ type: 'text', text: value }],
}

/**
 * Build one portable archive for a stored session.
 * @param {object} ctx - host context.
 * @param {object} config - resolved config.
 * @param {string} sessionId - session to export.
 * @param {boolean} includeWorkspace - whether to walk the session working directory.
 * @param {AbortSignal} [signal] - cancellation.
 * @param {boolean} [looseWorkspace] - write only a workspace index, not workspace bytes.
 */
async function buildArchive(ctx, config, sessionId, includeWorkspace, signal, looseWorkspace = false) {
  const { header, events } = await readStoredSession(ctx, sessionId, signal)
  if (header.isSeeded === true) {
    throw new SessionSyncError(
      'seeded-unsupported',
      'this session inherits history from another session (fork/subagent); export the parent session instead',
      400,
    )
  }
  try {
    await recordManaged('exported', String(sessionId), typeof header.cwd === 'string' ? { cwd: header.cwd } : {})
  } catch (error) {
    ctx.logger?.warn?.(`session-sync: could not record the exported session: ${error?.message ?? String(error)}`)
  }
  const title = titleOf(events)
  let workspace = { included: false }
  let workspaceIndex = null
  if (looseWorkspace && typeof header.cwd === 'string' && header.cwd.length > 0) {
    workspaceIndex = await indexWorkspace(header.cwd, signal)
    workspace = {
      included: false,
      loose: true,
      root: workspaceIndex.root,
      files: workspaceIndex.files,
      skipped: workspaceIndex.skipped,
      totalBytes: workspaceIndex.totalBytes,
    }
  } else if (includeWorkspace && typeof header.cwd === 'string' && header.cwd.length > 0) {
    workspace = await collectWorkspace(header.cwd, config, signal)
  }
  const attachmentArchive = await exportSessionAttachments(ctx, events, config, signal)
  const document = {
    format: FORMAT,
    version: FORMAT_VERSION,
    exportedAt: new Date().toISOString(),
    session: { header: plainHeader(header), events },
    attachments: attachmentArchive.manifest,
    attachmentsMissing: attachmentArchive.missing,
    workspace: workspace.included
      ? {
          included: true,
          root: workspace.root,
          files: workspace.files.map((file) => ({ path: file.path, size: file.data.byteLength })),
          skipped: workspace.skipped,
        }
      : workspace.loose
        ? {
            included: false,
            loose: true,
            root: workspace.root,
            index: 'workspace-index.json',
            files: workspace.files.length,
            totalBytes: workspace.totalBytes,
            skipped: workspace.skipped,
          }
        : { included: false },
  }
  return {
    document,
    files: workspace.included ? workspace.files : [],
    attachments: attachmentArchive.files,
    workspaceIndex,
  }
}

/**
 * Pack the session document and workspace files into one standard zip.
 * @param {object} document - session.json contents.
 * @param {{ path: string, data: Buffer }[]} files - workspace files.
 * @param {{ path: string, data: Buffer }[]} [attachments] - image attachment files.
 * @param {object} [workspaceIndex] - loose workspace index document.
 * @returns {Buffer} the zip archive.
 */
function buildZip(document, files, attachments = [], workspaceIndex = null) {
  const entries = [{
    name: 'session.json',
    data: Buffer.from(JSON.stringify(document), 'utf8'),
  }]
  if (workspaceIndex !== null && workspaceIndex !== undefined) {
    entries.push({
      name: 'workspace-index.json',
      data: Buffer.from(JSON.stringify(workspaceIndex), 'utf8'),
    })
  }
  for (const file of files) {
    entries.push({ name: `workspace/${file.path}`, data: file.data })
  }
  for (const attachment of attachments) {
    if (typeof attachment?.path !== 'string' || !(attachment.data instanceof Uint8Array)) continue
    entries.push({ name: attachment.path, data: Buffer.from(attachment.data) })
  }
  return createZip(entries)
}

/**
 * Read a session's committed logical log, flushing a live session first.
 * @param {object} ctx - host context.
 * @param {string} sessionId - session to read.
 * @param {AbortSignal} [signal] - cancellation.
 */
async function readStoredSession(ctx, sessionId, signal) {
  const sessions = ctx.get('sessions')
  const live = sessions?.get(sessionId)
  if (live !== undefined) await sessions.flush(live)
  signal?.throwIfAborted()
  const persistence = ctx.get('sessionPersistence')
  let handle
  try {
    handle = await persistence.open(sessionId, 'read', { signal })
  } catch (error) {
    if (error instanceof SessionPersistenceNotFoundError) {
      throw new SessionSyncError('session-not-found', `session ${sessionId} was not found`, 404)
    }
    throw error
  }
  try {
    const { events } = await handle.read(0, undefined, { signal })
    return { header: handle.header, events }
  } finally {
    await handle.close()
  }
}

/** The immutable header as a plain JSON object (the current physical shape). */
function plainHeader(header) {
  return {
    version: header.version,
    id: header.id,
    createdAt: header.createdAt,
    ...(header.cwd !== undefined ? { cwd: header.cwd } : {}),
    ...(header.parentSession !== undefined ? { parentSession: header.parentSession } : {}),
    isSeeded: header.isSeeded,
    ...(header.origin !== undefined ? { origin: header.origin } : {}),
    delegationDepth: header.delegationDepth ?? 0,
    ...(header.agentPreset !== undefined ? { agentPreset: header.agentPreset } : {}),
  }
}

/** The latest log-backed title, or an empty string. */
function titleOf(events) {
  for (let index = events.length - 1; index >= 0; index -= 1) {
    const event = events[index]
    if (event?.type === 'session/title' && typeof event?.data?.title === 'string') return event.data.title
  }
  return ''
}

/** Plain text from a message/content-block array for prompt-flag detection. */
function messageContentText(message) {
  const content = Array.isArray(message?.content) ? message.content : []
  return content
    .filter((block) => block?.type === 'text' && typeof block.text === 'string')
    .map((block) => block.text)
    .join('\n')
}

/**
 * Walk one directory into archive entries. Symbolic links and excluded
 * directory names are recorded in `skipped`; exceeding the configured file
 * count or total byte budget fails the export with an explicit error instead
 * of silently omitting files.
 */
async function collectWorkspace(root, config, signal) {
  const files = []
  const skipped = []
  let bytes = 0
  const used = new Set()

  const walk = async (dir) => {
    signal?.throwIfAborted()
    let entries
    try {
      entries = await readdir(dir, { withFileTypes: true })
    } catch (error) {
      skipped.push({ path: relative(root, dir), reason: `unreadable: ${error?.message ?? String(error)}` })
      return
    }
    for (const entry of entries) {
      signal?.throwIfAborted()
      const abs = join(dir, entry.name)
      const rel = relative(root, abs).split(sep).join('/')
      if (used.size >= config.maxWorkspaceFiles) {
        throw new SessionSyncError(
          'workspace-too-many-files',
          `the workspace has more than ${config.maxWorkspaceFiles} files (reached ${rel}); raise maxWorkspaceFiles or exclude that directory`,
          413,
        )
      }
      if (entry.isSymbolicLink()) {
        skipped.push({ path: rel, reason: 'symbolic link' })
        continue
      }
      if (entry.isDirectory()) {
        if (SKIP_DIRS.has(entry.name)) {
          skipped.push({ path: rel, reason: 'excluded directory' })
          continue
        }
        await walk(abs)
        continue
      }
      if (!entry.isFile()) continue
      let data
      try {
        data = await readFile(abs)
      } catch (error) {
        skipped.push({ path: rel, reason: `unreadable: ${error?.message ?? String(error)}` })
        continue
      }
      if (bytes + data.byteLength > config.maxWorkspaceBytes) {
        throw new SessionSyncError(
          'workspace-too-large',
          `workspace files exceed ${config.maxWorkspaceBytes} bytes at ${rel}; raise maxWorkspaceBytes in the plugin configuration`,
          413,
        )
      }
      bytes += data.byteLength
      used.add(rel)
      files.push({ path: rel, data })
    }
  }

  await walk(root)
  return { included: true, root, files, skipped }
}

/**
 * Index one workspace without reading file contents. Loose exports use this
 * when the workspace is too large to pack; import verifies the supplied copy
 * against the recorded relative paths.
 */
async function indexWorkspace(root, signal) {
  const files = []
  const skipped = []
  let totalBytes = 0

  const walk = async (dir) => {
    signal?.throwIfAborted()
    let entries
    try {
      entries = await readdir(dir, { withFileTypes: true })
    } catch (error) {
      skipped.push({ path: relative(root, dir), reason: `unreadable: ${error?.message ?? String(error)}` })
      return
    }
    for (const entry of entries) {
      signal?.throwIfAborted()
      const abs = join(dir, entry.name)
      const rel = relative(root, abs).split(sep).join('/')
      if (entry.isSymbolicLink()) {
        skipped.push({ path: rel, reason: 'symbolic link' })
        continue
      }
      if (entry.isDirectory()) {
        if (SKIP_DIRS.has(entry.name)) {
          skipped.push({ path: rel, reason: 'excluded directory' })
          continue
        }
        await walk(abs)
        continue
      }
      if (!entry.isFile()) continue
      let size
      try {
        size = (await stat(abs)).size
      } catch (error) {
        skipped.push({ path: rel, reason: `unreadable: ${error?.message ?? String(error)}` })
        continue
      }
      files.push({ path: rel, size })
      totalBytes += size
    }
  }

  await walk(root)
  files.sort((left, right) => left.path.localeCompare(right.path))
  return {
    format: WORKSPACE_INDEX_FORMAT,
    version: WORKSPACE_INDEX_VERSION,
    root,
    createdAt: new Date().toISOString(),
    files,
    skipped,
    totalBytes,
    note: 'Workspace file contents are not included in this archive. Carry the workspace directory separately and pass its new location as workspacePath when importing.',
  }
}

/** Whether the bytes start with a ZIP local/empty-archive signature. */
function isZip(bytes) {
  return bytes.length >= 4
    && bytes[0] === 0x50
    && bytes[1] === 0x4b
    && (bytes[2] === 0x03 || bytes[2] === 0x05 || bytes[2] === 0x07)
}

/** Detect an official DeepSeek chat export (`deepseek_data-*.zip`). */
function isOfficialDeepseekChatExport(entries) {
  const names = new Set(entries.map(entry => entry.name))
  return names.has('manifest.json') && names.has('chat_session_index.json')
}

/**
 * Convert the root session log from an official DSH session-log export
 * (`session[.vN].jsonl` + `media/...`) into the plugin's in-memory archive.
 */
function parseOfficialDshSessionExport(entries) {
  const sessionEntry = entries.find(entry => /^session(?:\.v\d+)?\.jsonl$/.test(entry.name))
  if (sessionEntry === undefined) return undefined
  let lines
  try {
    lines = sessionEntry.data.toString('utf8').split(/\r?\n/).filter(line => line.trim().length > 0)
  } catch {
    throw new SessionSyncError('bad-archive', 'official session log is not readable text', 400)
  }
  if (lines.length === 0) throw new SessionSyncError('bad-archive', 'official session log is empty', 400)
  let headerLine
  let events
  try {
    headerLine = JSON.parse(lines[0])
    events = lines.slice(1).map(line => JSON.parse(line))
  } catch {
    throw new SessionSyncError('bad-archive', 'official session log is not valid JSONL', 400)
  }
  if (headerLine === null || typeof headerLine !== 'object' || headerLine.type !== 'session') {
    throw new SessionSyncError('bad-archive', 'official session log has no session header', 400)
  }
  const header = { ...headerLine }
  delete header.type
  const extensions = {
    'image/png': 'png',
    'image/jpeg': 'jpg',
    'image/webp': 'webp',
    'image/gif': 'gif',
  }
  const mediaTypes = new Map()
  for (const entry of entries) {
    if (entry.name.startsWith('media/')) mediaTypes.set(entry.name, entry.data)
  }
  const manifest = []
  for (const ref of collectImageRefs(events).values()) {
    const extension = extensions[ref.mediaType]
    if (extension === undefined) continue
    const path = `media/${String(ref.attachmentId)}.${extension}`
    if (!mediaTypes.has(path)) continue
    manifest.push({ key: attachmentKey(ref), path, ref })
  }
  return {
    archive: {
      format: FORMAT,
      version: FORMAT_VERSION,
      session: { header, events },
      attachments: manifest,
      workspace: { included: false },
    },
    attachmentEntries: mediaTypes,
  }
}

/**
 * Delegate an official DeepSeek chat export to the mounted official importer
 * route, preserving its full format mapping instead of reimplementing it.
 */
async function importOfficialDeepseekChatExport(ctx, config, input, signal) {
  const connection = ctx.get('connection')
  const registry = ctx.get('workspaceRegistry')
  if (connection === undefined || connection === null || typeof connection.createSharedFetchHandler !== 'function') {
    throw new SessionSyncError('unavailable', 'the DSH connection service is unavailable', 503)
  }
  if (registry === undefined || registry === null || typeof registry.create !== 'function') {
    throw new SessionSyncError('unavailable', 'the workspace registry is unavailable', 503)
  }
  const suffix = `${stamp()}-${randomUUID().slice(0, 4)}`
  const targetDir = join(effectiveImportRoot(config), `imported-deepseek-${suffix}`)
  await mkdir(targetDir, { recursive: true })
  const workspace = await registry.create(targetDir, 'DeepSeek 导入')
  const handler = connection.createSharedFetchHandler('/api')
  const request = new Request(
    `http://localhost/api/deepseek-chat-import/archive?workspaceId=${encodeURIComponent(String(workspace.id))}`,
    {
      method: 'POST',
      headers: { 'content-type': 'application/octet-stream' },
      body: input,
      signal,
    },
  )
  const cleanup = async () => {
    try {
      await registry.delete?.(workspace.id)
    } catch {
      // Best-effort cleanup of the empty test/import workspace.
    }
    try {
      await rm(targetDir, { recursive: true, force: true })
    } catch {
      // The directory is retained when it cannot be removed.
    }
  }
  let response
  try {
    response = await handler.fetch(request, connection.browserPeer)
  } catch (error) {
    await cleanup()
    throw error
  }
  const text = await response.text()
  let outcome
  for (const line of text.split(/\r?\n/)) {
    if (line.trim().length === 0) continue
    try {
      const parsed = JSON.parse(line)
      if (parsed?.type === 'outcome') outcome = parsed.outcome
    } catch {
      // Non-protocol output is reported below.
    }
  }
  if (!response.ok || outcome === undefined) {
    let message = text.trim().slice(0, 500)
    try {
      const parsed = JSON.parse(text)
      if (typeof parsed?.message === 'string') message = parsed.message
    } catch {
      // Keep the bounded response text.
    }
    await cleanup()
    throw new SessionSyncError(
      'official-import-failed',
      response.status === 404
        ? 'the official DeepSeek importer is not mounted in this profile; enable its Import DeepSeek chats feature'
        : `official DeepSeek importer failed (HTTP ${response.status}): ${message || 'no outcome'}`,
      400,
    )
  }
  if (outcome.ok !== true) {
    const error = outcome.error ?? {}
    await cleanup()
    throw new SessionSyncError(
      'official-import-failed',
      `${String(error.reason ?? 'unknown')}: ${String(error.message ?? 'official DeepSeek import failed')}`,
      400,
    )
  }
  const value = outcome.value ?? {}
  const sessionIds = Array.isArray(value.sessionIds) ? value.sessionIds.map(String) : []
  for (const sessionId of sessionIds) {
    try {
      await recordManaged('imported', sessionId, { cwd: value.workspacePath })
    } catch (error) {
      ctx.logger?.warn?.(`session-sync: could not record official imported session ${sessionId}: ${error?.message ?? String(error)}`)
    }
  }
  return {
    ok: true,
    sourceFormat: 'deepseek-chat-export',
    sessionId: sessionIds[0] ?? null,
    sessionIds,
    importedCount: sessionIds.length,
    cwd: value.workspacePath,
    workspaceId: value.workspaceId,
    workspaceAttached: true,
    workspaceIncluded: false,
    filesWritten: 0,
    bytesWritten: 0,
    attachmentsImported: 0,
    attachmentsAlreadyPresent: 0,
    attachmentsMissing: 0,
    imagesReplaced: 0,
    conversationCount: value.conversationCount,
    omittedByLimit: value.omittedByLimit,
    skipped: value.skipped,
  }
}

/**
 * Import one archive as a new stored session in its own workspace.
 * @param {object} ctx - host context.
 * @param {object} config - resolved config.
 * @param {Uint8Array} bytes - archive bytes.
 * @param {AbortSignal} [signal] - cancellation.
 * @param {string} [workspacePath] - local copy of a loose workspace.
 */
async function importArchive(ctx, config, bytes, signal, workspacePath = '') {
  const input = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes)
  let archive
  let workspaceFiles
  let workspaceIndex = null
  let attachmentEntries = new Map()
  let sourceFormat = 'dsh-session-sync'
  if (isZip(input)) {
    let entries
    try {
      entries = readZip(input, { maxTotalBytes: config.maxArchiveBytes })
    } catch (error) {
      throw new SessionSyncError('bad-archive', `the zip could not be read: ${error?.message ?? String(error)}`, 400)
    }
    const sessionEntry = entries.find((entry) => entry.name === 'session.json')
    if (sessionEntry === undefined) {
      if (isOfficialDeepseekChatExport(entries)) {
        return importOfficialDeepseekChatExport(ctx, config, input, signal)
      }
      const official = parseOfficialDshSessionExport(entries)
      if (official === undefined) {
        throw new SessionSyncError('bad-archive', 'the zip has no session.json and is not a recognized official DSH/DeepSeek export', 400)
      }
      archive = official.archive
      attachmentEntries = official.attachmentEntries
      workspaceFiles = []
      sourceFormat = 'official-dsh-session'
    } else {
      try {
        archive = JSON.parse(sessionEntry.data.toString('utf8'))
      } catch {
        throw new SessionSyncError('bad-archive', 'session.json is not valid JSON', 400)
      }
      const indexEntry = entries.find((entry) => entry.name === 'workspace-index.json')
      if (indexEntry !== undefined) {
        try {
          workspaceIndex = JSON.parse(indexEntry.data.toString('utf8'))
        } catch {
          throw new SessionSyncError('bad-archive', 'workspace-index.json is not valid JSON', 400)
        }
      }
      workspaceFiles = entries
        .filter((entry) => entry.name.startsWith('workspace/'))
        .map((entry) => ({ path: entry.name.slice('workspace/'.length), data: entry.data }))
      attachmentEntries = new Map(
        entries
          .filter((entry) => entry.name.startsWith('attachments/'))
          .map((entry) => [entry.name, entry.data]),
      )
    }
  } else {
    try {
      archive = JSON.parse(new TextDecoder().decode(input))
    } catch {
      throw new SessionSyncError('bad-archive', 'the file is not a .zip or a legacy .dshsync document', 400)
    }
    const legacy = Array.isArray(archive?.workspace?.files) ? archive.workspace.files : []
    workspaceFiles = legacy.map((file) => ({
      path: String(file?.path ?? ''),
      data: file?.encoding === 'base64'
        ? Buffer.from(String(file?.data ?? ''), 'base64')
        : Buffer.from(String(file?.data ?? ''), 'utf8'),
    }))
  }
  if (archive?.format !== FORMAT || archive.version !== FORMAT_VERSION) {
    throw new SessionSyncError(
      'unsupported-archive',
      `unsupported archive format; expected ${FORMAT} version ${FORMAT_VERSION}`,
      400,
    )
  }
  const header = archive.session?.header
  const events = archive.session?.events
  if (header === undefined || !Array.isArray(events) || events.length === 0) {
    throw new SessionSyncError('bad-archive', 'the archive has no session header or no events', 400)
  }
  if (header.isSeeded === true) {
    throw new SessionSyncError('seeded-unsupported', 'forked or inherited sessions cannot be imported yet', 400)
  }
  for (let index = 0; index < events.length; index += 1) {
    if (events[index]?.seq !== index) {
      throw new SessionSyncError('bad-archive', `event ${index} breaks the contiguous sequence`, 400)
    }
  }
  signal?.throwIfAborted()

  const loose = workspaceIndex !== null || archive.workspace?.loose === true
  let included = false
  let targetDir
  let looseSourceRoot = ''
  if (loose) {
    if (workspaceIndex === null) {
      throw new SessionSyncError(
        'workspace-index-missing',
        'this is a loose export but the archive has no workspace-index.json; ask the user to re-export with the loose workspace index',
        400,
      )
    }
    if (
      workspaceIndex?.format !== WORKSPACE_INDEX_FORMAT
      || workspaceIndex?.version !== WORKSPACE_INDEX_VERSION
      || !Array.isArray(workspaceIndex?.files)
    ) {
      throw new SessionSyncError('bad-archive', 'workspace-index.json has an unsupported format or file list', 400)
    }
    if (archive.workspace?.included === true || workspaceFiles.length > 0) {
      throw new SessionSyncError(
        'bad-archive',
        'the archive mixes an included workspace with a loose workspace index',
        400,
      )
    }
    if (typeof workspacePath !== 'string' || workspacePath.trim().length === 0) {
      throw new SessionSyncError(
        'workspace-required',
        'this loose export does not contain workspace files. Ask the user for the copied workspace directory, then retry with workspacePath set to its absolute path.',
        400,
      )
    }
    targetDir = resolve(workspacePath.trim())
    let provided
    try {
      provided = await stat(targetDir)
    } catch {
      throw new SessionSyncError(
        'workspace-missing',
        `the loose workspace directory was not found: ${targetDir}. Ask the user to carry the workspace folder separately and provide its new absolute path.`,
        404,
      )
    }
    if (!provided.isDirectory()) {
      throw new SessionSyncError(
        'workspace-missing',
        `the loose workspace path is not a directory: ${targetDir}. Ask the user for the copied workspace folder.`,
        400,
      )
    }
    const missing = []
    const invalid = []
    for (const expected of workspaceIndex.files) {
      const rel = typeof expected?.path === 'string' ? expected.path : ''
      const destination = containedPath(targetDir, rel)
      if (destination === undefined) {
        invalid.push(String(rel))
        continue
      }
      try {
        const info = await stat(destination)
        if (!info.isFile()) missing.push(rel)
      } catch {
        missing.push(rel)
      }
    }
    if (invalid.length > 0) {
      throw new SessionSyncError(
        'bad-archive',
        `workspace-index.json contains an invalid path: ${invalid.slice(0, 10).join(', ')}`,
        400,
      )
    }
    if (missing.length > 0) {
      throw new SessionSyncError(
        'workspace-missing',
        `the supplied workspace is missing ${missing.length} indexed file(s): ${missing.slice(0, 10).join(', ')}${missing.length > 10 ? ', …' : ''}. Ask the user to provide the complete copied workspace directory.`,
        400,
      )
    }
    looseSourceRoot = typeof workspaceIndex.root === 'string' ? workspaceIndex.root : ''
  } else {
    included = workspaceFiles.length > 0 || archive.workspace?.included === true
    const suffix = `${stamp()}-${safeName(header.id).slice(-8)}-${randomUUID().slice(0, 4)}`
    targetDir = join(effectiveImportRoot(config), `imported-${suffix}`)
    await mkdir(targetDir, { recursive: true })
  }
  let writtenFiles = 0
  let writtenBytes = 0
  if (included) {
    for (const file of workspaceFiles) {
      signal?.throwIfAborted()
      const destination = containedPath(targetDir, file?.path)
      if (destination === undefined) {
        throw new SessionSyncError('bad-archive', `archive entry escapes the target folder: ${String(file?.path)}`, 400)
      }
      await mkdir(dirname(destination), { recursive: true })
      await writeFile(destination, file.data)
      writtenFiles += 1
      writtenBytes += file.data.byteLength
    }
  }

  const newId = SessionId(randomUUID())
  const newHeader = {
    version: SESSION_FORMAT_VERSION,
    id: newId,
    createdAt: Date.now(),
    cwd: targetDir,
    isSeeded: false,
    delegationDepth: 0,
  }
  const preservedPreset = await resolvePreset(ctx, header.agentPreset)
  if (preservedPreset !== undefined) newHeader.agentPreset = preservedPreset

  const restored = await restoreSessionAttachments(ctx, events, archive, attachmentEntries, signal)
  const imported = rewriteSessionReferences(restored.events, header.id, newId)
  // Validate only the stored-log envelope, event sequence and inheritance
  // cut. checkSessionLog does not replay plugin-owned projections (such as
  // image/offload), so it is safe for archives from other DSH installations.
  checkSessionLog(newHeader.id, newHeader, imported, undefined, 'snapshot')

  const persistence = ctx.get('sessionPersistence')
  if (persistence === undefined) {
    throw new SessionSyncError('unavailable', 'session services are unavailable', 503)
  }
  const handle = await persistence.create(newHeader, { signal })
  try {
    await handle.append(imported)
    await handle.flush()
  } finally {
    await handle.close()
  }

  const title = titleOf(imported)
  let workspaceAttached = false
  const registry = ctx.get('workspaceRegistry')
  if (registry !== undefined) {
    try {
      let workspace = await registry.resolveByPath(targetDir)
      if (workspace === undefined) {
        workspace = await registry.create(targetDir, workspaceTitle(title))
      }
      await workspace.attachSession(newId)
      workspaceAttached = true
    } catch (error) {
      ctx.logger?.warn?.(`session-sync: stored session ${newId} but workspace membership failed: ${error?.message ?? String(error)}`)
    }
  }
  try {
    await recordManaged('imported', String(newId), { cwd: targetDir })
  } catch (error) {
    ctx.logger?.warn?.(`session-sync: could not record the imported session: ${error?.message ?? String(error)}`)
  }

  return {
    ok: true,
    sourceFormat,
    sessionId: newId,
    title,
    cwd: targetDir,
    workspaceAttached,
    workspaceIncluded: included,
    workspaceLoose: loose,
    workspaceIndexMatched: loose,
    workspaceIndexedFiles: loose ? workspaceIndex.files.length : 0,
    workspaceSourceRoot: loose ? looseSourceRoot : '',
    filesWritten: writtenFiles,
    bytesWritten: writtenBytes,
    attachmentsImported: restored.stats.attachmentsImported,
    attachmentsAlreadyPresent: restored.stats.attachmentsAlreadyPresent,
    attachmentsMissing: restored.stats.attachmentsMissing,
    imagesReplaced: restored.stats.imagesReplaced,
    sourceSessionId: header.id,
  }
}

/** The default import root: a sibling of the default workspace under Documents. */
function defaultImportRoot() {
  const documents = join(homedir(), 'Documents')
  return existsSync(documents) ? join(documents, 'deepseek-harness', 'imports') : join(homedir(), 'dsh-imports')
}

/** Read one config value that may be a volatile reference. */
function configValue(value, fallback) {
  if (value !== null && typeof value === 'object' && typeof value.get === 'function') {
    const current = value.get()
    return current === undefined || current === null ? fallback : current
  }
  return value === undefined || value === null ? fallback : value
}

/** The effective directory that receives imported sessions. */
function effectiveImportRoot(config) {
  const raw = configValue(config.importRoot, '')
  return typeof raw === 'string' && raw.trim().length > 0 ? raw.trim() : defaultImportRoot()
}

/** The settings as the browser and tools read them. */
function settingsSnapshot(config) {
  const raw = configValue(config.importRoot, '')
  return {
    importRoot: typeof raw === 'string' ? raw : '',
    effectiveImportRoot: effectiveImportRoot(config),
    defaultImportRoot: defaultImportRoot(),
    includeWorkspaceByDefault: configValue(config.includeWorkspaceByDefault, true) !== false,
    deletionEnabled: configValue(config.deletionEnabled, false) === true,
    showManagedBadge: configValue(config.showManagedBadge, true) !== false,
    showRestartButton: configValue(config.showRestartButton, true) !== false,
    computerEnabled: configValue(config.computerEnabled, true) !== false,
    coexistWithNativeCua: configValue(config.coexistWithNativeCua, true) !== false,
    focusUiOnQuestion: configValue(config.focusUiOnQuestion, true) !== false,
    autonomyOutOfContract: String(configValue(config.autonomyOutOfContract, 'low-risk') ?? 'low-risk'),
    tokenLimitPerTurn: Number(configValue(config.tokenLimitPerTurn, 100000) ?? 100000),
    initialPersona: String(configValue(config.initialPersona, '') ?? ''),
    uiStyleEnabled: configValue(config.uiStyleEnabled, true) !== false,
    startupSplashEnabled: configValue(config.startupSplashEnabled, true) !== false,
    githubRepository: String(configValue(config.githubRepository, '') ?? ''),
    githubBranch: String(configValue(config.githubBranch, 'main') ?? 'main'),
    githubContent: String(configValue(config.githubContent, 'source') ?? 'source'),
    githubTrigger: String(configValue(config.githubTrigger, 'ask') ?? 'ask'),
    githubTokenConfigured: String(configValue(config.githubToken, '') ?? '').trim().length > 0,
    githubReleaseZip: String(configValue(config.githubReleaseZip, '') ?? ''),
    githubReleaseTag: String(configValue(config.githubReleaseTag, '') ?? ''),
  }
}

/** Directory holding session-sync's own bookkeeping. */
function stateDirectory() {
  return process.env.DSH_SESSION_SYNC_STATE_DIR || join(homedir(), '.dsh', 'session-sync')
}

/** The file recording sessions this plugin exported or imported. */
function stateFile() {
  return join(stateDirectory(), 'state.json')
}

/** Read the managed-session registry; an unreadable or malformed file counts as empty. */
async function readState() {
  try {
    const raw = JSON.parse(await readFile(stateFile(), 'utf8'))
    if (raw !== null && typeof raw === 'object' && raw.managed !== null && typeof raw.managed === 'object') {
      return { managed: raw.managed }
    }
  } catch {
    // Missing or damaged bookkeeping never blocks the primary operation.
  }
  return { managed: {} }
}

/** Write the managed-session registry durably. */
async function writeState(state) {
  const file = stateFile()
  await mkdir(dirname(file), { recursive: true })
  await writeFile(file, `${JSON.stringify(state, null, 2)}\n`, 'utf8')
}

/** File holding the initial-persona snapshot captured for each new session. */
function personaFile() {
  return join(stateDirectory(), 'initial-persona.json')
}

/** Load per-session initial persona snapshots; missing or malformed data is empty. */
function loadInitialPersonaSnapshots() {
  try {
    const raw = JSON.parse(readFileSync(personaFile(), 'utf8'))
    if (raw !== null && typeof raw === 'object' && raw.sessions !== null && typeof raw.sessions === 'object') {
      return new Map(Object.entries(raw.sessions).filter(([id, value]) => typeof id === 'string' && typeof value === 'string'))
    }
  } catch {
    // No snapshot yet.
  }
  return new Map()
}

/** Persist per-session initial persona snapshots. */
function saveInitialPersonaSnapshots(snapshots) {
  const file = personaFile()
  mkdirSync(dirname(file), { recursive: true })
  writeFileSync(file, `${JSON.stringify({ sessions: Object.fromEntries(snapshots) }, null, 2)}\n`, 'utf8')
}

/** Record one exported or imported session. */
async function recordManaged(kind, sessionId, extra = {}) {
  const state = await readState()
  state.managed[sessionId] = { kind, at: new Date().toISOString(), ...extra }
  await writeState(state)
}

/** Forget one managed session. */
async function forgetManaged(sessionId) {
  const state = await readState()
  if (state.managed[sessionId] === undefined) return
  delete state.managed[sessionId]
  await writeState(state)
}

/**
 * Scan every stored session for a readable log and attachment integrity.
 * @param {object} ctx - host context.
 * @returns {{ total: number, totalBytes: number, attachmentImages: number, attachmentsMissing: number, attachmentMissingSessions: object[], corrupt: Array<{ id: string, title: string, error: string }>, checkedAt: string }}
 */
async function scanSessions(ctx) {
  const persistence = ctx.get('sessionPersistence')
  const query = ctx.get('sessionQuery')
  if (persistence === undefined || query === undefined) {
    throw new SessionSyncError('unavailable', 'session services are unavailable', 503)
  }
  const snapshots = await persistence.list()
  let totalBytes = 0
  let attachmentImages = 0
  let attachmentsMissing = 0
  const attachmentMissingSessions = []
  const corrupt = []
  for (const snapshot of snapshots) {
    const id = snapshot?.header?.id
    if (typeof id !== 'string') continue
    if (typeof snapshot.sizeBytes === 'number') totalBytes += snapshot.sizeBytes
    try {
      await query.readSession(id)
      const handle = await persistence.open(id, 'read')
      try {
        const { events } = await handle.read(0, undefined, {})
        const audit = await auditSessionAttachments(ctx, events)
        attachmentImages += audit.images
        attachmentsMissing += audit.missing
        if (audit.missing > 0) attachmentMissingSessions.push({ id, missing: audit.missing })
      } finally {
        await handle.close()
      }
    } catch (error) {
      let title = ''
      try {
        const snapshotTitle = await query.readTitle(id)
        if (snapshotTitle !== undefined && snapshotTitle !== null && typeof snapshotTitle.title === 'string') {
          title = snapshotTitle.title
        }
      } catch {
        // A title is optional in the report.
      }
      corrupt.push({
        id,
        title,
        error: String(error?.message ?? error).slice(0, 300),
      })
    }
  }
  lastCorrupt.clear()
  for (const item of corrupt) lastCorrupt.add(item.id)
  return {
    total: snapshots.length,
    totalBytes,
    attachmentImages,
    attachmentsMissing,
    attachmentMissingSessions,
    corrupt,
    checkedAt: new Date().toISOString(),
  }
}

/**
 * The managed-session list with titles for the settings page.
 * @param {object} ctx - host context.
 * @param {object} config - resolved config.
 */
async function managedSnapshot(ctx, config) {
  const state = await readState()
  const query = ctx.get('sessionQuery')
  const sessions = []
  for (const [id, meta] of Object.entries(state.managed)) {
    let title = ''
    if (query !== undefined && typeof query.readTitle === 'function') {
      try {
        const snapshot = await query.readTitle(id)
        if (snapshot !== undefined && snapshot !== null && typeof snapshot.title === 'string') title = snapshot.title
      } catch {
        // A missing or unreadable session stays listed so it can be removed.
      }
    }
    sessions.push({ id, title, cwd: typeof meta?.cwd === 'string' ? meta.cwd : '' })
  }
  return {
    enabled: configValue(config.deletionEnabled, false) === true,
    ids: sessions.map(session => session.id),
    sessions,
  }
}

/**
 * Delete one session this plugin exported or imported: remove its import
 * workspace registration (the folder is kept), detach it from other
 * workspaces, remove its stored log directory, and forget it.
 * @param {object} ctx - host context.
 * @param {object} config - resolved config.
 * @param {unknown} rawSessionId - session to delete.
 * @param {AbortSignal} [signal] - cancellation.
 */
async function deleteManagedSession(ctx, config, rawSessionId, signal) {
  if (configValue(config.deletionEnabled, false) !== true) {
    throw new SessionSyncError('deletion-disabled', 'enable deletion in Settings → Better DSH first', 403)
  }
  const sessionId = typeof rawSessionId === 'string' ? rawSessionId : String(rawSessionId ?? '')
  if (sessionId.length === 0) throw new SessionSyncError('bad-request', 'sessionId is required', 400)
  const state = await readState()
  if (state.managed[sessionId] === undefined && !lastCorrupt.has(sessionId)) {
    throw new SessionSyncError('not-managed', 'only sessions exported or imported by session-sync, or found corrupt by a health scan, can be deleted here', 403)
  }
  const agents = ctx.get('agents')
  const agent = agents === undefined ? undefined : agents.get(sessionId)
  const liveSession = ctx.get('sessions')?.get?.(sessionId)
  if (agent !== undefined && agent !== null) {
    throw new SessionSyncError('session-live', 'this session is still open/resident in DSH; close it or restart DSH before deleting. The workspace was not removed.', 409)
  }
  if (liveSession !== undefined && liveSession !== null) {
    throw new SessionSyncError('session-live', 'this session is still live in DSH; close it or restart DSH before deleting. The workspace was not removed.', 409)
  }
  const persistence = ctx.get('sessionPersistence')
  let location
  try {
    const snapshot = await persistence.stat(sessionId, { signal })
    location = snapshot?.location?.path
  } catch (error) {
    if (error instanceof SessionPersistenceNotFoundError) {
      throw new SessionSyncError('session-not-found', `session ${sessionId} was not found`, 404)
    }
    throw error
  }
  if (typeof location !== 'string' || location.length === 0) {
    throw new SessionSyncError('no-location', 'this session has no stored log to delete', 409)
  }
  const directory = dirname(location)
  if (!isSessionDirectory(directory)) {
    throw new SessionSyncError('unsafe-path', 'refusing to delete an unexpected storage directory', 409)
  }
  // Remove the session log first. If this fails, leave the workspace intact so
  // the session cannot silently fall into "Ungrouped" while its files remain.
  await rm(directory, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 })
  if (existsSync(directory)) {
    throw new SessionSyncError('delete-incomplete', 'the session log directory is still present; workspace membership was left unchanged', 409)
  }
  let removedWorkspace = false
  let workspaceCleanupError
  const registry = ctx.get('workspaceRegistry')
  if (registry !== undefined) {
    for (const workspace of [...registry.list()]) {
      if (!Array.isArray(workspace.sessionIds) || !workspace.sessionIds.includes(sessionId)) continue
      const importedHere = basename(workspace.path).startsWith('imported-')
        && typeof state.managed[sessionId]?.cwd === 'string'
        && resolve(workspace.path) === resolve(state.managed[sessionId].cwd)
        && workspace.sessionIds.length === 1
      try {
        if (importedHere) {
          await registry.delete(workspace.id)
          removedWorkspace = true
        } else {
          await workspace.detachSession(sessionId)
        }
      } catch (error) {
        workspaceCleanupError = String(error?.message ?? error)
        ctx.logger?.warn?.(`session-sync: workspace cleanup failed for ${workspace.id}: ${error?.message ?? String(error)}`)
      }
    }
  }
  await forgetManaged(sessionId)
  lastCorrupt.delete(sessionId)
  return {
    ok: true,
    sessionId,
    removedWorkspace,
    folderKept: removedWorkspace,
    path: directory,
    ...(workspaceCleanupError === undefined ? {} : { workspaceCleanupError }),
  }
}

/** Whether a directory sits directly under a sessions store (`.../sessions/<project>/<id>`). */
function isSessionDirectory(directory) {
  const resolved = resolve(directory)
  return basename(dirname(resolved)) === 'sessions' || basename(dirname(dirname(resolved))) === 'sessions'
}

/**
 * Add earlier imports to the managed registry. A session's working directory
 * under an `imported-*` folder is this plugin's own layout, so its header is
 * enough to recognize it without reading event logs.
 * @param {object} ctx - host context.
 */
async function adoptImportedSessions(ctx) {
  const persistence = ctx.get('sessionPersistence')
  if (persistence === undefined) return
  try {
    const state = await readState()
    let changed = false
    for (const snapshot of await persistence.list()) {
      const header = snapshot?.header
      const id = header?.id
      const cwd = header?.cwd
      if (typeof id !== 'string' || typeof cwd !== 'string') continue
      const leaf = basename(cwd)
      const parent = basename(dirname(cwd))
      if (!leaf.startsWith('imported-')) continue
      if (parent !== 'imported-sessions' && !/^imported-\d{8}-\d{6}-/u.test(leaf)) continue
      if (state.managed[id] !== undefined) continue
      state.managed[id] = { kind: 'imported', at: new Date().toISOString(), cwd, adopted: true }
      changed = true
    }
    if (changed) await writeState(state)
  } catch (error) {
    ctx.logger?.warn?.(`session-sync: could not adopt earlier imported sessions: ${error?.message ?? String(error)}`)
  }
}

/**
 * Persist settings through the config editor so they survive a restart and
 * update in place (both fields are volatile).
 * @param {object} ctx - host context.
 * @param {object} config - resolved config with volatile references.
 * @param {{ importRoot?: unknown, includeWorkspaceByDefault?: unknown }} patch - requested changes.
 */
async function saveSettings(ctx, config, patch) {
  const entry = ctx.fiber === undefined ? undefined : ctx.fiber.entry
  const editor = ctx.get('configEditor')
  if (entry === undefined || entry === null || editor === undefined) {
    throw new SessionSyncError('settings-unavailable', 'this profile cannot save plugin settings', 409)
  }
  const change = {}
  if (patch !== null && typeof patch === 'object' && typeof patch.importRoot === 'string') {
    const value = patch.importRoot.trim()
    if (value.length > 0 && !isAbsolute(value)) {
      throw new SessionSyncError('invalid-path', 'the import root must be an absolute path', 400)
    }
    if (value.length > 0) {
      try {
        await mkdir(value, { recursive: true })
      } catch (error) {
        throw new SessionSyncError('invalid-path', `cannot create the import root: ${error?.message ?? String(error)}`, 400)
      }
    }
    change.importRoot = value
  }
  if (patch !== null && typeof patch === 'object' && typeof patch.includeWorkspaceByDefault === 'boolean') {
    change.includeWorkspaceByDefault = patch.includeWorkspaceByDefault
  }
  if (patch !== null && typeof patch === 'object' && typeof patch.deletionEnabled === 'boolean') {
    change.deletionEnabled = patch.deletionEnabled
  }
  if (patch !== null && typeof patch === 'object' && typeof patch.autonomyOutOfContract === 'string') {
    const value = patch.autonomyOutOfContract.trim()
    if (!['forbid', 'low-risk', 'allow'].includes(value)) {
      throw new SessionSyncError('bad-request', 'autonomyOutOfContract must be forbid, low-risk or allow', 400)
    }
    change.autonomyOutOfContract = value
  }
  if (patch !== null && typeof patch === 'object' && typeof patch.tokenLimitPerTurn === 'number') {
    const value = patch.tokenLimitPerTurn
    if (!Number.isInteger(value) || value < 0) {
      throw new SessionSyncError('bad-request', 'tokenLimitPerTurn must be a non-negative integer', 400)
    }
    change.tokenLimitPerTurn = value
  }
  if (patch !== null && typeof patch === 'object' && typeof patch.initialPersona === 'string') {
    change.initialPersona = patch.initialPersona
  }
  if (patch !== null && typeof patch === 'object') {
    for (const key of ['githubRepository', 'githubBranch', 'githubReleaseTag']) {
      if (typeof patch[key] === 'string') change[key] = patch[key].trim()
    }
    if (typeof patch.githubReleaseZip === 'string') {
      const value = patch.githubReleaseZip.trim()
      if (value.length > 0 && !isAbsolute(value)) {
        throw new SessionSyncError('invalid-path', 'the GitHub release zip must be an absolute path', 400)
      }
      change.githubReleaseZip = value
    }
    if (typeof patch.githubContent === 'string') {
      const value = patch.githubContent.trim()
      if (!['source', 'source+release', 'release'].includes(value)) {
        throw new SessionSyncError('bad-request', 'GitHub upload content must be source, source+release or release', 400)
      }
      change.githubContent = value
    }
    if (typeof patch.githubTrigger === 'string') {
      const value = patch.githubTrigger.trim()
      if (!['ask', 'auto', 'manual'].includes(value)) {
        throw new SessionSyncError('bad-request', 'GitHub upload trigger must be ask, auto or manual', 400)
      }
      change.githubTrigger = value
    }
    if (patch.githubTokenClear === true) change.githubToken = ''
    if (typeof patch.githubToken === 'string' && patch.githubToken.trim().length > 0) {
      change.githubToken = patch.githubToken.trim()
    }
  }
  for (const key of ['showManagedBadge', 'showRestartButton', 'computerEnabled', 'coexistWithNativeCua', 'focusUiOnQuestion', 'uiStyleEnabled', 'startupSplashEnabled']) {
    if (patch !== null && typeof patch === 'object' && typeof patch[key] === 'boolean') {
      change[key] = patch[key]
    }
  }
  if (Object.keys(change).length === 0) {
    throw new SessionSyncError('bad-request', 'no setting to update', 400)
  }
  await editor.edit(entry, current => ({ ...current, ...change }))
  return settingsSnapshot(config)
}

/**
 * Flush live sessions, then schedule a detached restart of the desktop app.
 * The helper waits for the HTTP response, stops this app by executable name,
 * and starts the same executable again.
 * @param {object} ctx - host context.
 */
async function scheduleRestart(ctx) {
  const sessions = ctx.get('sessions')
  if (sessions !== undefined) {
    for (const session of sessions.list()) {
      try {
        await sessions.flush(session)
      } catch (error) {
        ctx.logger?.warn?.(`session-sync: flush before restart failed: ${error?.message ?? String(error)}`)
      }
    }
  }
  if (process.platform !== 'win32') {
    throw new SessionSyncError('unsupported', 'restart is implemented for Windows only', 501)
  }
  const executable = process.env.DSH_NODE_EXECUTABLE || process.execPath
  if (!/\.exe$/iu.test(executable)) {
    throw new SessionSyncError('unsupported', 'cannot resolve the desktop executable', 500)
  }
  const processName = basename(executable).replace(/\.exe$/iu, '')
  if (!/deepseek harness/iu.test(processName)) {
    throw new SessionSyncError('unsupported', `refusing to restart an unexpected executable: ${executable}`, 500)
  }
  const quotedPath = executable.replace(/'/gu, "''")
  const quotedName = processName.replace(/'/gu, "''")
  const script = [
    'Start-Sleep -Milliseconds 1500',
    `$name = '${quotedName}'`,
    'Get-Process -Name $name -ErrorAction SilentlyContinue | Stop-Process -Force',
    'Start-Sleep -Milliseconds 900',
    `Start-Process -FilePath '${quotedPath}'`,
    'Remove-Item -LiteralPath $PSCommandPath -Force -ErrorAction SilentlyContinue',
  ].join('\r\n')
  const scriptPath = join(tmpdir(), `dsh-restart-${randomUUID()}.ps1`)
  await writeFile(scriptPath, script, 'utf8')
  const child = spawn('powershell.exe', [
    '-NoProfile',
    '-WindowStyle', 'Hidden',
    '-ExecutionPolicy', 'Bypass',
    '-File', scriptPath,
  ], {
    detached: true,
    stdio: 'ignore',
    windowsHide: true,
  })
  child.unref()
}

/** Resolve the archive's agent preset locally, or undefined when it is absent. */
async function resolvePreset(ctx, id) {
  if (typeof id !== 'string' || id.length === 0) return undefined
  const presets = ctx.get('agentPresets')
  if (presets === undefined) return undefined
  try {
    const preset = await presets.resolve(id)
    return preset === undefined || preset === null ? undefined : id
  } catch {
    return undefined
  }
}

/**
 * Rewrite references to the archived session's own id so the imported copy is
 * self-consistent. Delivery markers and job ownership record the owning
 * session id inside committed events; keeping the source id there makes the
 * stored log fail the format's "delivery marker names the wrong Session" check.
 * Only exact string values change, so message text and references to other
 * sessions stay untouched.
 * @param {readonly object[]} events - archived events.
 * @param {unknown} from - source session id.
 * @param {unknown} to - new session id.
 * @returns events with own-session references replaced.
 */
function rewriteSessionReferences(events, from, to) {
  if (typeof from !== 'string' || from.length === 0 || from === to) return [...events]
  return events.map(event => rewriteReference(event, from, to))
}

/** Deep-copy one value, replacing exact string matches of `from`. */
function rewriteReference(value, from, to) {
  if (typeof value === 'string') return value === from ? to : value
  if (Array.isArray(value)) return value.map(item => rewriteReference(item, from, to))
  if (value !== null && typeof value === 'object') {
    const next = {}
    for (const [key, nested] of Object.entries(value)) next[key] = rewriteReference(nested, from, to)
    return next
  }
  return value
}

/** Resolve one archive path inside `root`, or undefined when it escapes. */
function containedPath(root, raw) {
  if (typeof raw !== 'string' || raw.length === 0) return undefined
  const normalized = raw.split('\\').join('/')
  if (normalized.startsWith('/') || /^[A-Za-z]:/.test(normalized)) return undefined
  if (normalized.split('/').includes('..')) return undefined
  const absolute = resolve(root, ...normalized.split('/'))
  const inside = relative(root, absolute)
  if (inside === '' || inside.startsWith('..') || isAbsolute(inside)) return undefined
  return absolute
}

/** One safe filename fragment. */
function safeName(value) {
  return String(value).replace(/[^A-Za-z0-9_-]/g, '_').slice(0, 80) || 'session'
}

/** A local timestamp fragment for imported folders. */
function stamp() {
  const now = new Date()
  const pad = (value) => String(value).padStart(2, '0')
  return `${now.getFullYear()}${pad(now.getMonth() + 1)}${pad(now.getDate())}-${pad(now.getHours())}${pad(now.getMinutes())}${pad(now.getSeconds())}`
}

/** A short, human-readable workspace title from an imported session title. */
function workspaceTitle(title) {
  const trimmed = typeof title === 'string' && title.trim().length > 0 ? title.trim() : '导入的会话'
  return `导入：${trimmed.slice(0, 60)}`
}

/** JSON response helper. */
function json(value, status = 200) {
  return new Response(JSON.stringify(value), {
    status,
    headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store, no-transform' },
  })
}

/** Map a thrown failure to an opaque browser response. */
function failure(error) {
  if (error instanceof SessionSyncError || error instanceof AttachmentArchiveError || error instanceof UndoError) {
    return json({ ok: false, error: { code: error.code, message: error.message } }, error.status)
  }
  return json({ ok: false, error: { code: 'internal', message: 'session sync failed' } }, 500)
}

/**
 * Read the whole request body into one buffer, bounded by `limit` bytes.
 * Returns undefined as soon as the body would exceed the limit.
 * @param {Request} request - the browser request.
 * @param {number} limit - largest accepted body.
 * @param {AbortSignal} signal - request cancellation.
 */
async function readBounded(request, limit, signal) {
  const declared = Number(request.headers.get('content-length') ?? Number.NaN)
  if (declared > limit) {
    await request.body?.cancel()
    return undefined
  }
  let buffer = new Uint8Array(Number.isSafeInteger(declared) && declared >= 0 ? declared : 0)
  let total = 0
  if (request.body !== null) {
    const reader = request.body.getReader()
    const stop = () => { reader.cancel(signal.reason).catch(() => undefined) }
    signal.addEventListener('abort', stop, { once: true })
    try {
      for (let chunk = await reader.read(); !chunk.done; chunk = await reader.read()) {
        const end = total + chunk.value.byteLength
        if (end > limit) {
          await reader.cancel()
          return undefined
        }
        if (end > buffer.byteLength) {
          const grown = new Uint8Array(Math.min(limit, Math.max(end, buffer.byteLength * 2)))
          grown.set(buffer.subarray(0, total))
          buffer = grown
        }
        buffer.set(chunk.value, total)
        total = end
      }
    } finally {
      signal.removeEventListener('abort', stop)
    }
  }
  signal.throwIfAborted()
  return total === buffer.byteLength ? buffer : buffer.subarray(0, total)
}
