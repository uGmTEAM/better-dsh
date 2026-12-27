# 更好的dsh（dsh-session-sync）

DeepSeek Harness 的会话迁移与桌面增强 bundle。

## 功能

### 会话迁移

- 导出完整会话（消息、工具调用与结果）为单个标准 `.zip`：`session.json` + 可选 `workspace/` + 可选 `attachments/`（图片附件字节）；
- 支持散装导出（工作区过大时）：zip 只保留 `session.json` 和 `workspace-index.json`，不打包工作区；导出后显示并打开原工作区目录，提醒用户单独携带。导入散装归档时必须提供复制后的工作区目录 `workspacePath`，插件按索引逐文件校验；目录缺失或不完整会明确报错，agent 必须告知用户，不会静默创建空工作区；
- 多会话互联：通过 `session_group` 手动创建/加入群组；成员间可双向发送带发送 agent 与 sessionId 标记的消息，支持收件箱、历史、读取其他成员最近上下文；每组有共享任务板（`session_group_task`）和共享工作区，**原有会话工作区不变**；lead 可用 `session_group_spawn` 创建加入共享工作区的子会话并分配任务。
- 群消息默认进入独立后台收件箱，不再以普通用户消息注入目标会话；目标下一次工作时从系统提示的未读数发现并用 `session_group action=inbox` 读取。仅显式 `wake=true` 才触发目标会话。
- 右侧边栏新增“群组”面板：从会话行打开，可查看群组、成员、共享工作区、任务板和最近消息，并执行创建/加入/退出/删除、发消息、更新任务和打开共享工作区。客户端更新后需要刷新页面。
- 导入后作为独立会话和独立工作区出现，可直接续聊；图片附件会恢复到本地附件库；缺失时会明确降级为 `[image unavailable: ...]` 文本，不会留下悬空引用。
- 支持设置导入根目录、默认打包工作区、受管会话删除和会话体检；
- 旧 `.dshsync` 文件仍可导入。
- 兼容官方 DSH 会话日志导出：读取 `session[.vN].jsonl` 和 `media/`；导入根会话到新工作区，子代理日志不展开，工作区文件为空；
- 兼容官方 DeepSeek 聊天导出：检测 `deepseek_data-*.zip`（`manifest.json` + `chat_session_index.json`）后，调用当前 profile 已挂载的官方导入路由；在新工作区创建会话，支持多会话结果。若官方导入器未挂载会明确报错；
- 插件导入仍受 `maxArchiveBytes` 限制；官方 DeepSeek 5 GiB 导出如果超过该限制，需要调大设置或直接使用官方导入入口。

### 本轮撤回

- 每次发送用户消息前自动快照工作区（排除 `.git`、`node_modules`、`.dsh`，受 `maxUndoFiles` / `maxUndoBytes` 限制）；
- 最近一条用户消息的复制键旁出现“撤回本轮”：确认后恢复本轮开始前的工作区文件，并在该消息之前 fork 一个回滚会话；原会话保留；
- 只保留最近一轮快照；外部工具已经造成的影响（已发邮件、已发评论等）无法撤销。

### 全局点击特效

- 任意左键点击在鼠标位置播放全圆环 + 四角星 + 暖光，低透明度；
- 圆环更小、无 3/4 缺口；尊重 `prefers-reduced-motion`；不拦截点击。

### 应用操作逻辑

- 每个应用一个文件夹：`app-operations/<应用>/`；`how-to.md` 保存操作步骤/短路径，`notes.md` 保存规则、说明和注意事项；
- AI 自动记录有效片段；常规不确认；只有不确定是否该记录时才询问；
- `app_operation_record` 只写入 `<应用>/how-to.md`，自动去重、去无效动作、合并鼠标移动、移除截图/识图步骤，并保留 `app-operations/<应用>/.history/` 版本；不会覆盖 `notes.md`；
- 高风险动作的记录也自动进行（这只影响是否记录，不代表可以绕过执行安全规则）；
- 只记录怎么操作（步骤、前置条件、总结、坑），不记录账号、密码、Token、聊天内容、隐私数据或原始截图；
- host 通过 `better-dsh.app-operations` 提示词段告知规则；发行包会带上 `app-operations/`。

### Agent 预设：许愿模式（默认）

- 新增内置 preset `wish`（显示名“许愿模式”），并把 profile 的 `agent-preset-registry.default` / `selectedDefault` 设为 `wish`；新会话默认使用它；
- 许愿模式在 `persona.suffix` 里携带完整的许愿处理规则：先复述愿望，再问 1–3 个阻塞问题，给选项和推荐默认值，不做技术细节审查，先做最小可逆步骤；
- 其他模式下不会自动按许愿标准执行：`better-dsh.wish-detection` 只负责识别“只有一个模糊愿望”的请求，并询问“切换许愿模式，还是留在当前模式按许愿标准处理？”；
- 许愿模式沿用 Standard 的完整工具集；当前已经打开的旧会话不会被强制切换，新建会话才应用默认值。

### 反编译工具（默认保护）

- 反编译工具是独立安装的本地工具，默认处于保护状态；不会随插件发行包分发；
- 一个会话首次调用 `reverse_info` / `reverse_strings` / `reverse_decompile` / `reverse_open` 前，必须先调用 `reverse_unlock`：
  - 说明法律/许可与安全风险；
  - 确认目标项目**已获得开发者授权**；
  - 输入固定 `disabled_protect` 口令（代码里只保存它的 SHA-256 摘要，不保存明文，不在提示词/工具输出中回显）；
  - 明确接受风险，并输入确认词 `反编译`；
  - 解锁只对当前会话有效，新会话或插件重载后需要重新验证；
- `reverse_info`：Detect It Easy（`diec.exe`；未安装时回退到只读 PE 头/节/熵检查）；
- `reverse_strings`：GNU/Sysinternals `strings.exe`；
- `reverse_decompile`：ILSpyCmd（`dotnet tool install -g ilspycmd`），或 dnSpy.Console；
- `reverse_open`：打开 ExeInfo PE、dnSpy、x64dbg/x32dbg、ILSpy、Resource Hacker、HxD、AssetStudio 的 GUI（AssetStudio 用于 Unity 资源提取）；
- 工具安装位置可用 `DSH_REVERSE_TOOLS` 覆盖，默认 `~/.dsh/tools/reverse`；`reverse_unlock` 会返回当前工具路径和官方安装链接；
- 推荐基础包：ExeInfo PE、dnSpyEx（dnSpy 维护分支）、ILSpyCmd、Detect It Easy、x64dbg、Resource Hacker、HxD、strings、7-Zip、AssetStudio；可选 Ghidra、jadx/apktool、Frida 等；AssetStudio 目前只加入工具清单和 `reverse_open` 入口，不会自动下载；
- 插件级 gate 只覆盖 `reverse_*` 工具；不要把逆向工具直接塞进 shell 命令来绕过保护。

### 磁盘空间保护

- 新增 `disk_space` 工具，返回目标盘剩余百分比；阈值固定为 **15%**；
- Agent 在下载、安装、构建或生成大文件前必须先检查目标盘；低于 15% 时不自动执行，而是报告磁盘状态并询问用户；
- `bili_download` 和 `mail_read{save_attachments:true}` 会在低于 15% 时拒绝执行，只有用户明确同意后重试并传 `allow_low_disk=true` 才继续；
- 逆向工具不会自动预装，插件启动/加载时不会下载任何逆向工具；只在实际任务需要时按需安装；
- `better-dsh.disk-space` 提示词段负责约束 Agent 自身的下载/构建行为。

### 窗口可见性与电源动作

- 首次对窗口做坐标操作、启动/恢复窗口或窗口位置变化后，先用 `computer_mouse action=windows` 读取 DWM rect，并与物理屏幕边界比较；任何一边在屏幕外时先移回或调整大小，再点击/输入；
- 电源动作不得自行改词：Windows `-h` / `/h` 是休眠，`/s` 是关机，`/r` 重启，`/l` 注销；`shutdown -h` 已明确指定休眠，不是歧义，不能问成关机/休眠二选一，也不能改执行 `/s`；
- 只有请求本身没有指定动作、指令相互冲突或对象不明确时才算歧义；不能因为存在其他解释就重新询问已明确的动作；
- “完成后自动……”只授权用户点名的那个动作，不允许把休眠替换成关机；执行前要说明确切命令和延迟；
- `better-dsh.power-actions` 和 `better-dsh.computer` 提示词段分别约束电源动作与窗口坐标检查。

### 自主任务合同与待办

- 只有用户明确要求自主操作/全自动或存在活跃目标时才进入自主模式；开始前先形成合同（目标、对象/账号、允许/禁止动作、触发与频率、预算、停止条件、汇报、越界策略），并让用户确认“这是一个自主任务”；
- 合同确认后按级别 4 自动执行，不再逐封/逐步询问；规则缺失时先用最保守可逆默认并报告，完全无法决定时调用 `autonomy_defer` 挂起，继续其他工作，等会话被用户唤起时用 `autonomy_pending` 取回并询问；
- 设置页 `autonomyOutOfContract`：`low-risk`（默认，允许低风险可逆越界）/`allow`（完全允许越界）/`forbid`（禁止越界）；`autonomy_status` 在任务开始前读取；
- 手动、定时、轮询、事件四种触发都需要独立要求和合同，不能凭一句话创建无限后台循环；
- 待办队列是**会话内**的（不跨会话），QQ 红点自动回复先作为待办，不立即执行。

### Agent 计时器

- `agent_timer_set`：agent 设置倒计时；返回 timer id、开始/到期时间和提醒间隔。默认每 60 秒提醒一次，并在到期时提醒；`intervalSeconds=0` 只到期提醒；
- 提醒通过 `agent.followup()` 主动唤醒 agent，内容包含已过去时间和剩余时间；
- `agent_timer_status`：读取当前会话的计时器状态，支持按 id 查询；`agent_timer_cancel`：取消并移除；
- 计时器绑定当前 agent/会话，插件重载或重启后清除；不授予任何操作权限，只提供时间上下文。

### 单回合 token 用量警告

- 设置页 `tokenLimitPerTurn` 配置默认阈值（默认 100000，0 = 关闭）；计数口径是当前用户回合内所有模型调用的 `inputTokens + outputTokens` 之和，不重复累加缓存命中字段；
- 每回合从 `turn/start` 重新计数；达到阈值后通过 `better-dsh.token-budget-warning` 系统提示段警告 agent，要求完成当前短工作后结算、停止新工作并汇报用量；这是软警告，不硬中断；
- `token_limit_set` 可临时覆盖当前回合阈值（`tokens=0` 关闭本回合警告），下一用户回合恢复设置默认值；`token_limit_status` 读取已用/剩余/有效阈值和警告状态；
- 只统计当前会话的模型调用；子代理会话不在当前回合汇总内。

### 初始人格

- 设置页 `initialPersona` 为可编辑多行文本，默认空；新会话第一次 `turn/start` 时捕获并追加到该会话系统提示；已有会话不追溯，之后修改设置只影响更新 session；
- 人格文本是追加段，不覆盖 DSH 的安全、工具和工作区规则；
- `initial_persona_set` 可覆盖或清空当前会话人格，`initial_persona_status` 读取当前状态；覆盖写入本地 session-sync 状态文件，跨插件重载保留。

### 游戏感知与定位

- `game_observe`：截图后本地算 dHash、模板匹配、OCR，不把图片发给模型；同 hash/同一区域复用上次分析；只有 `include_image` 或不确定时才把图交给 VLM；
- `screen_localize`：对已有截图做模板/OCR/哈希定位；
- 支持 Windows OCR 与 Tesseract（缺哪个会在 `errors` 里说明）；OpenCV 用于模板匹配；
- 当前依赖状态：Windows OCR、Tesseract 5.4、OpenCV 5.1 均已安装可用；模板匹配已实测（同图裁剪模板 score 1.0）。

### 观察框

- `observer_box_add` 在桌面/游戏上画置顶、点击穿透的观察框；左上角显示 AI 设置的按钮名；
- 多框、TTL、模板重定位；`window` 锚点支持 `space:"window"` 或 `"client"`，用 hwnd 优先、process/title 回退；窗口移动时只用 Win32 几何跟随，不需要截图/识图；
- `observer_observe{mode:"position"}` 不截图，只返回窗口锚点的最新绝对坐标；`resize:"vision"` 仅在窗口大小变化时用模板识图重定位，`ratio` 按比例缩放，`fixed` 固定像素；模板缺失时标记 `stale`；
- 窗口最小化/消失时隐藏框；`auto_relocate: false` 保持按钮外观变化时不重新定位（如播放/暂停、切换视频）；
- `observer_observe` 的 change/state/crop 只读框内；截图时会临时隐藏观察框，避免框和标签污染画面；
- 卡牌游戏：每个手牌/场上槽位一个窗口锚点框；识别顺序为“点数/花色/费用/牌框 → 卡图模板 → 名字 OCR → 槽位/牌库上下文”。卡牌无名字或卡图被遮挡时，用 `mask`/`maskPath` 做局部模板匹配（白=使用、黑=忽略），再结合露出的角标/花色/费用；候选仍不唯一就问用户，不凭槽位猜牌；模板按游戏存到 `app-operations/<game>/templates/`。
- 框对用户可见，LLM 可以只取框内状态/裁剪，减少整屏识图。

### 操作录制 / 打断提示 / 提问聚焦

- `computer_start` 会自动开始操作录制；鼠标、键盘、UIA、等待动作会进入录制。`computer_recording_start/stop/status/clear` 可管理片段；`app_operation_record{use_recording:true}` 直接保存当前录制，`clear_recording:true` 写入后清空；
- 用户按 Ctrl+E 后，下一次 computer 工具会返回“操作已被人为打断”，AI 应报告并停止，不会自动重新启用；
- 设置 `focusUiOnQuestion`（默认开启）：AI 提问时把 DeepSeek Harness 窗口切到前台，避免游戏遮住提问；
- 录制只应保存操作步骤，不应包含密码、token、私聊内容等隐私数据。

### 屏幕文字监测

- `screen_text_watch{phrases, timeout_ms, interval_ms}`：本地 OCR 轮询屏幕/区域，出现指定字样立刻返回 `found:true` 和匹配文本；不会把图片发给模型；
- `self_service_wait{watch_text:[...]}`：长等待时同步监测，命中后提前返回 `interrupted:true`、`reason:"screen-text"` 和匹配词组；
- 适合等待“胜利/失败/确认/继续”等游戏状态；OCR 使用 Windows OCR（可切 Tesseract/auto）。
- 游戏操作文件同样落在 `app-operations/<game>/how-to.md`，规则/说明落在同目录 `notes.md`；适合回合/慢节奏，实时动作优先宏/计时/模板。

### 实验性全自助 preset

- 独立 bundle：`@local/dsh-self-service-preset`，新会话手动选 **Self-service (experimental)**；
- **首次启动、中断、恢复或 fork 后不会自动开始**：必须等用户发送新的直接要求；`update_goal resume` 只能由真人授权；
- 自动设 full access + approval never；高风险操作由模型自行 `ask_user_question`；
- goal 使用极大轮次上限，空闲时用 `self_service_wait` 阻塞等待（默认 300 秒，最大 1800 秒），不消耗模型调用；
- 停止文件出现时 `self_service_wait` 会 disarm goal，避免下一轮自动继续；
- `~/.dsh/session-sync/self-service.stop` 或会话停止按钮终止；
- 高风险询问是提示词级，不是硬性 host guard；实验性、风险自负。

### 启动画面

- 黑白灰、密集四角星背景、彩色 3/4 圆环、`Hello World!` 打字与加载点；
- 点击“新会话”或任意位置时，在鼠标位置播放低透明度圆环/星尘/暖光；切换会话不再使用整屏光带；
- 全界面使用与启动页一致的暖黄 token；尊重 `prefers-reduced-motion`；
- 可在设置里预览；不写入会话。

### Bilibili 工具

- `bili_video`、`bili_search`、`bili_popular`、`bili_comments`、`bili_danmaku`、`bili_cover`、`bili_live`；
- 账号：`bili_login` / `bili_logout` / `bili_whoami`，也可在设置里用账号密码登录；
- 字幕、DASH 下载（需要 ffmpeg 合并时提示）、发送评论/弹幕；
- `bili_upload`：上传并提交单个本地视频（需要已登录的 B 站账号、已确认的自主合同/明确请求及标题、分区、标签）；默认 `visibility=private`，公开上传需合同授权；返回值核验 bvid。上传依赖 npm 包 `@re3lab/bili-api`（GPL，见 `THIRD_PARTY_NOTICES.md`）。

### 邮件工具

内置的邮件桥接使用 Go 构建的 `bin/mail.exe`，通过 agent 工具使用，设置页不提供邮件表单。公开发行包默认不包含该二进制（上游未声明再分发许可）；本地构建或自行编译后放入 `bin/mail.exe` 即可启用：

- `mail_config` / `mail_accounts` / `mail_doctor`；
- `mail_folders` / `mail_list` / `mail_search` / `mail_read` / `mail_send` / `mail_mark` / `mail_log`；
- `mail_cli` 透传 reply/forward/watch/auth 等高级命令；
- 支持 IMAP/SMTP 自动识别、Gmail API、Microsoft Graph；OAuth 需要浏览器或手动回调。
- `mail_accounts` 或成功的 `mail_doctor` 确认邮箱可用后，在用户明确授权的自主任务/目标内，Agent 可以自主读取、搜索、整理、标记并按任务需要回复/发送邮件，不要求每封邮件重新确认；
- 普通非自主请求只在明确范围内发送；收件人、正文、账号或范围不明确时先问，不能编造地址、凭据或意图；自主任务中优先查询/只读，发送前核对并如实报告；
- 通用自主规则由 `better-dsh.autonomy` 提示词段提供：只在明确授权时连续执行，越界、权限/隐私边界或目标不明确时询问。

### 计算机控制（Windows）

- `computer_start` / `computer_stop`：临时把系统光标替换为本项目内置的 Millennium Edition `millennium_base.cur`，停止后恢复原光标方案；Ctrl+E 紧急停止；
- 独占鼠标：控制期间低级鼠标钩子吞掉物理移动/点击/滚轮，仅放行 DSH 注入事件；询问前先 `computer_stop` 释放，Ctrl+E 仍可停；
- `computer_screenshot`：主屏/全桌面/区域截图；
- `computer_mouse`：平滑 **慢→快→慢** 移动、点击/双击/右键/拖拽/滚轮；
- 无图窗口操作：`windows`（窗口列表、DWM 真实矩形、DPI、showCmd）、`drag_window`（标准标题栏，保留新位置）；
- UIA：`ui_tree`、`ui_verify`（UIA 矩形 + 小块裁剪截图）、`ui_click`、`ui_set_value`；
- `computer_steps`：一次调用顺序执行多步鼠标/键盘/UIA/等待/截图；需要时自动开始控制，结束时自动释放，返回每步结果；
  示例：`{"steps":[{"action":"move","x":800,"y":600},{"action":"click"},{"action":"type","text":"hi"},{"action":"key","key":"enter"}],"keep_open":false}`；
- 读图节流：确认一次后按 UIA/窗口几何继续，只有窗口移动、焦点中断、目标变化或动作失败时再读图。

设置页“计算机控制工具”可单独关闭：关闭后不注册相关工具，并释放 `computerUse` 提供者槽位。

当前版本与新 DSH 的原生 CUA 可以并存：默认设置 `coexistWithNativeCua=true`，另一个提供者占用 `computerUse` 时，Better DSH 不注册 `computer_*`，但仍保留 `game_observe`、`screen_localize`、`screen_text_watch`、`observer_box_*` 等不识图的工具；关闭该选项后，这些工具也会一并禁用。原生 CUA 负责输入，Better DSH 只负责本地识图/观察。

## 缺失能力提示（给 AI）

当某个能力不可用时，host 会通过 `systemPrompt.section` 给 AI 注入对应的提示段，而不是让 AI 猜测工具是否存在：

- `better-dsh.mail-missing`：`bin/mail.exe` 不存在时注入；告诉 AI 不要声称能收发邮件，并给出 Go 构建步骤；
- `better-dsh.computer-disabled`：设置里关闭 `computerEnabled` 时注入；告诉 AI 不要尝试桌面控制，并提示去设置开启；
- `better-dsh.computer-conflict`：已有其他 `computerUse` provider 且 `coexistWithNativeCua=false` 时注入；告诉 AI 不要混用两套控制工具，先关闭另一套。
- `better-dsh.computer-coexist`：另一个 provider 占用 `computerUse` 且 `coexistWithNativeCua=true` 时注入；告诉 AI 用原生 CUA 输入，Better DSH 只保留识图/观察工具。

这些提示不是用户在设置里填写的，而是由 `index.js` 里的 `MAIL_MISSING_PROMPT` / `COMPUTER_DISABLED_PROMPT` / `COMPUTER_CONFLICT_PROMPT` / `COMPUTER_COEXIST_PROMPT` 常量控制。要补充内容，编辑对应常量并重新安装插件即可；不要用普通聊天消息去“教会”AI 这些能力边界。

## 安装

在 Plugin Manager 中安装本目录，或：

```bash
dsh plugin install /path/to/session-sync
```

客户端插件需要刷新一次页面。

## 配置

| 字段 | 默认 | 说明 |
|---|---|---|
| `maxArchiveBytes` | 512 MiB | 单次导入请求大小上限 |
| `maxWorkspaceBytes` | 256 MiB | 单次导出工作区总大小上限 |
| `maxWorkspaceFiles` | 5000 | 单次导出工作区文件数上限 |
| `maxAttachmentBytes` | 256 MiB | 单次导出图片附件总字节上限；缺失的附件会记录并降级为占位，不阻断整个导出 |
| `undoEnabled` | true | 发送用户消息前自动快照工作区，并提供本轮回滚 |
| `maxUndoFiles` | 50000 | 单次撤回快照的最大文件数；超过则不提供该轮撤回 |
| `maxUndoBytes` | 512 MiB | 单次撤回快照的最大字节数；超过则不提供该轮撤回 |
| `importRoot` | 空 | 导入根目录；空则用默认位置 |
| `includeWorkspaceByDefault` | true | 导出对话框默认勾选工作区 |
| `deletionEnabled` | false | 允许删除受管会话 |
| `showManagedBadge` | true | 侧边栏显示已同步徽标 |
| `showRestartButton` | true | 侧边栏显示重启按钮 |
| `uiStyleEnabled` | true | 应用 Better DSH 的暖黄色 Identity Gate 界面配色 |
| `startupSplashEnabled` | true | 每个浏览器会话首次加载时播放启动动画 |
| `githubTrigger` | ask | 上传触发：`ask`、`auto` 或 `manual` |
| `githubToken` | 空 | 细粒度 GitHub PAT；只存本地，不在设置快照中回显 |
| `computerEnabled` | true | 注册计算机控制工具并占用 `computerUse` 槽位 |
| `coexistWithNativeCua` | true | 其他 provider 占用 `computerUse` 时，保留 Better DSH 的识图/观察工具，仅禁用 `computer_*` |

## GitHub 上传

设置页的 GitHub 卡片是通用配置：只保存 GitHub PAT 和触发方式。仓库、分支、上传内容、Release 压缩包路径和标签都必须由 AI 在 `github_upload` 调用中显式填写，工具不再从设置页读取这些上传参数。上传核心使用 GitHub REST API，不依赖本机安装 git：

- `content=source`：把 `package.json` 的 `files` 白名单中的插件源码同步到分支；
- `content=source+release`：同步源码并创建/更新 Release，上传 `githubReleaseZip`；
- `content=release`：只上传 Release 压缩包；
- `trigger=ask`（默认）：AI 在插件改动验证后调用上传工具，但工具会先返回 `confirmationRequired`，确认后才用 `confirm=true` 真正上传；
- `trigger=auto`：验证后直接上传；`trigger=manual`：只在用户明确要求时上传。

`github_upload` 的 `repository`、`branch`、`content` 必须由 AI 显式传入；`source+release` / `release` 还必须传 `releaseZip` 和 `releaseTag`。源码上传会更新/新增文件，并清理 `app-operations/` 下本地已不存在的旧文件；`app-operations/KARDS/templates/` 属于本地资源，不上传到公开仓库。PAT 只从设置或 `GITHUB_TOKEN` 环境变量读取，不会出现在工具结果里。

## 安全

- 计算机控制会真实移动鼠标、点击和输入；只在用户明确要求时使用；
- Ctrl+E 会停止并恢复光标，工具在重新 `computer_start` 前拒绝执行；
- `ui_click` / `ui_set_value` 只对可访问的原生控件生效；Electron/Chromium 网页内容通常不暴露 UIA；
- 不要把密码、cookie 或邮件授权码写入普通会话消息。

## 许可与版权

本项目代码及文档版权归 uGmTEAM 所有，**保留所有权利（All rights reserved）**。允许查看源码并使用官方未修改的发布包；未经书面许可，不得修改、复制、再分发、转售或创建衍生作品。需要修改或修复，请先到 [GitHub Issues](https://github.com/uGmTEAM/better-dsh/issues) 反馈，不要直接改动内容；详见 `LICENSE`、`NOTICE` 和 `CONTRIBUTING.md`。

v1.2.7 及之前已发布的版本继续适用其发布时的 MIT 许可，本许可自包含此文件的版本起生效。随附的第三方光标、邮件 CLI 和依赖见 `THIRD_PARTY_NOTICES.md`；其中 `bili_upload` 使用的 `@re3lab/bili-api` 为 GPL 许可，分发前请评估其义务。
