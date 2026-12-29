window.__ModuleLoader__.load({
  id: 'dsh-session-sync',
  factory(require) {
    const React = require('react')
    const h = React.createElement
    const { useEffect, useRef, useState, useSyncExternalStore } = React

    /** Reuse the harness's own glyphs; fall back to simple paths if unavailable. */
    let IconTrash = undefined
    let IconRightUp = undefined
    try {
      const primitives = require('@deepseek-ai/dsh-client-ui-primitives')
      IconTrash = primitives.IconTrashOutlineRegular
      IconRightUp = primitives.IconRightUpOutlineRegular
    } catch {
      IconTrash = undefined
      IconRightUp = undefined
    }

    const NS = 'session-sync'
    const GROUP_TAB_ID = 'better-dsh/groups'
    const GROUP_TAB_KIND = 'betterDshGroups'

    const ZH = {
      'export.menu': '导出会话…',
      'export.title': '导出会话',
      'export.description': '把完整会话记录（消息、工具调用与结果）打包成一个 .zip：内含 session.json 和 workspace/ 工作区文件，可带到另一台设备导入。',
      'export.includeWorkspace': '同时打包工作区文件',
      'export.loose': '散装导出（不打包工作区，仅生成索引；适合工作区过大）',
      'export.looseHint': '散装导出不会把工作区文件放进 zip，而会附带 workspace-index.json。导出后会显示工作区目录；请完整携带该目录，并在导入时填写它的新位置。',
      'export.looseDone': '已开始下载散装归档（含工作区索引，不含工作区文件）。',
      'export.workspaceDir': '需要携带的工作区目录：{path}',
      'export.looseCarry': '请把这个目录完整复制到另一台设备。导入时填写它的新位置；目录缺失或文件不全将无法导入。',
      'export.openDir': '打开工作区目录',
      'export.run': '开始导出',
      'export.busy': '正在打包…',
      'export.done': '已导出 {size}，共 {files} 个工作区文件。',
      'export.download': '浏览器已开始下载。带上此文件到另一台已安装“更好的dsh”的机器，用“导入会话”打开即可续聊。',
      'import.open': '导入会话',
      'import.title': '导入会话',
      'import.description': '选择另一台设备导出的 .zip 压缩包。导入后会作为新会话出现在会话列表中。',
      'import.workspacePath': '工作区目录（散装导出必填）',
      'import.workspacePathHint': '导入散装归档时，填写你已复制到本机的工作区目录；导入会按工作区索引校验文件。普通归档留空即可。',
      'import.looseResult': '已按索引绑定工作区：{path}（已校验 {files} 个文件）。',
      'import.pick': '选择目录',
      'import.choose': '选择文件',
      'import.change': '更换文件',
      'import.hint': '若压缩包不含工作区文件，导入的会话工作区为空；之后可把需要的文件拷进该目录再继续。',
      'import.run': '导入',
      'import.busy': '正在导入…',
      'import.done': '已导入会话 {id}。',
      'import.doneMany': '已通过官方导入器导入 {count} 个会话。',
      'import.files': '已还原 {files} 个工作区文件。',
      'import.workspace': '独立工作区：{path}',
      'import.refresh': '会话列表已刷新；如未出现，请刷新页面。',
      'groups.title': '多会话群组',
      'groups.tabTitle': '群组',
      'groups.rowAction': '打开多会话群组面板',
      'groups.empty': '还没有群组。可在上方创建，或输入群组 ID 加入。',
      'groups.create': '创建群组',
      'groups.name': '群组名称',
      'groups.joinId': '群组 ID',
      'groups.join': '加入',
      'groups.leave': '退出群组',
      'groups.delete': '删除群组',
      'groups.openWorkspace': '打开共享工作区',
      'groups.workspace': '共享工作区：{path}',
      'groups.members': '成员',
      'groups.tasks': '任务板',
      'groups.messages': '最近消息',
      'groups.messagePlaceholder': '发消息到群组（进入收件箱，不直接作为用户消息）',
      'groups.send': '发送',
      'groups.taskPlaceholder': '新任务标题',
      'groups.addTask': '添加任务',
      'groups.pending': '待处理',
      'groups.inProgress': '进行中',
      'groups.completed': '已完成',
      'groups.refresh': '刷新',
      'groups.loading': '正在读取群组…',
      'groups.failed': '群组操作失败：{message}',
      'groups.queued': '消息已进入群组收件箱',
      'groups.nonMember': '未加入',
      'groups.lead': '负责人',
      'groups.member': '成员',
      'groups.child': '子会话',
      'settings.title': '更好的dsh',
      'settings.heading': '更好的dsh',
      'settings.description': '会话同步、维护工具与界面增强的统一设置。',
      'settings.categories': '设置分类',
      'settings.tabInterface': '界面与工具',
      'settings.tabGithub': 'GitHub',
      'settings.tabSessions': '会话',
      'settings.tabAccount': '账号',
      'settings.importRoot': '导入位置',
      'settings.importRootHint': '每次导入会在此目录下新建 imported-<时间>-<ID> 工作区。当前生效位置：{path}',
      'settings.pick': '选择目录',
      'settings.reset': '恢复默认',
      'settings.includeDefault': '导出时默认勾选“包含工作区文件”',
      'settings.save': '保存',
      'settings.saving': '保存中…',
      'settings.saved': '已保存',
      'settings.failed': '保存失败：{message}',
      'settings.loading': '正在读取设置…',
      'delete.action': '永久删除会话',
      'delete.title': '永久删除会话',
      'delete.description': '仅允许删除由“更好的dsh”导出或导入的会话。',
      'delete.warning': '将永久删除该会话的日志与工作区归属，无法恢复。若它在导入工作区中，工作区注册会被移除，但磁盘上的文件夹会保留。若会话仍在打开/驻留状态，请先关闭或重启 DSH 再删除。',
      'delete.confirmCheck': '我确认要永久删除此会话，且不可恢复',
      'delete.confirm': '永久删除',
      'delete.deleting': '正在删除…',
      'delete.failed': '删除失败：{message}',
      'settings.deletion': '允许删除被同步的会话',
      'settings.deletionHint': '开启后，导出或导入过的会话行会出现删除按钮；每次删除仍需确认。默认关闭。',
      'settings.on': '已开启',
      'settings.off': '已关闭',
      'settings.enableTitle': '启用删除功能',
      'settings.enableDesc': '此功能会永久删除会话日志，无法恢复。',
      'settings.enableWarning': '请确认你理解：删除后会话历史无法找回。',
      'settings.enableCheck': '我明白删除不可恢复',
      'settings.enableType': '输入“{word}”以确认',
      'settings.enableWord': '删除',
      'settings.enable': '启用删除功能',
      'settings.managed': '受管会话',
      'settings.managedHint': '这些是导出或导入过的会话。即使没有工作区、侧边栏看不到，也可以在这里删除。',
      'settings.managedEmpty': '暂无受管会话。',
      'settings.deleteOne': '删除',
      'settings.health': '会话体检',
      'settings.healthHint': '扫描所有已存储会话，找出损坏或无法读取的日志，并可直接删除。',
      'settings.scan': '开始检查',
      'settings.scanning': '检查中…',
      'settings.healthSummary': '共 {total} 个会话 · {size} · 异常 {count} 个',
      'settings.healthOk': '未发现异常。',
      'settings.healthFailed': '检查失败：{message}',
      'settings.cardIo': '导入与导出',
      'settings.cardIoHint': '导入落点与导出默认选项。',
      'settings.cardDeletion': '删除与受管会话',
      'settings.cardDeletionHint': '损坏或不再需要的受管会话可以在这里清理。',
      'settings.cardHealth': '会话体检',
      'settings.cardHealthHint': '扫描所有已存储会话的日志，发现损坏项并清理。',
      'settings.managedCount': '受管会话（{count}）',
      'settings.expand': '展开',
      'settings.collapse': '收起',
      'settings.healthIdle': '尚未检查。点击“开始检查”扫描全部会话。',
      'settings.healthSessions': '会话',
      'settings.healthSize': '占用',
      'settings.healthIssues': '异常',
      'settings.cardFeatures': '界面增强',
      'settings.cardFeaturesHint': '更好的dsh 的界面开关；界面配色即时生效，启动动画在下次加载生效。',
      'settings.featureBadge': '会话行“已同步”徽标',
      'settings.featureBadgeHint': '在受管会话行尾显示同步图标。',
      'settings.featureComputer': '计算机控制工具',
      'settings.featureComputerHint': '启用 computer_* 工具并占用 computerUse 提供者槽位；关闭后不再注册这些工具，可留给其他提供者。',
      'settings.featureCoexist': '与原生 CUA 并存',
      'settings.featureCoexistHint': '当其他提供者占用 computerUse 时，仍保留 Better DSH 的识图/观察工具（game_observe、screen_*、observer_*）；关闭后连这些也禁用。',
      'settings.featureFocus': '提问时强制显示 DSH 窗口',
      'settings.featureFocusHint': '当 AI 调用提问工具时，把 DeepSeek Harness 窗口切到前台；关闭后保持当前焦点。',
      'settings.autonomyOutOfContract': '自主任务越界能力',
      'settings.autonomyOutOfContractHint': '合同未覆盖时的处理方式：低风险越界默认允许可逆动作；完全允许越界允许更多自主判断；禁止越界则只暂停/挂起。',
      'settings.autonomyOutOfContractLow': '低风险允许越界',
      'settings.autonomyOutOfContractAllow': '完全允许越界',
      'settings.autonomyOutOfContractForbid': '禁止越界',
      'settings.tokenLimitPerTurn': '单回合 token 警告阈值',
      'settings.tokenLimitPerTurnHint': '单个用户回合内所有模型调用的 input+output tokens 合计；达到后警告 agent 收尾并结算。0 = 关闭。',
      'settings.initialPersona': '初始人格',
      'settings.initialPersonaHint': '留空则不添加。新会话第一次开始时读取此文本并追加到系统提示；已有会话不追溯；agent 可用 initial_persona_set 覆盖当前会话。',
      'settings.featureUiStyle': '暖色界面风格',
      'settings.featureUiStyleHint': '应用 Better DSH 的暖黄色 Identity Gate 主题；关闭后恢复 DSH 默认配色。',
      'settings.featureSplash': '启动动画',
      'settings.featureSplashHint': '每次浏览器会话首次加载时播放启动动画；关闭后直接进入主界面。',
      'settings.featureRestart': '侧边栏重启按钮',
      'settings.featureRestartHint': '在设置按钮旁显示重启 DeepSeek Harness 的按钮。',
      'settings.cardBilibili': 'B 站账号与工具',
      'settings.cardBilibiliHint': '匿名查询开箱即用；用 B 站账号密码登录后可下载字幕/视频流、发评论和弹幕。视频合流需要系统安装 ffmpeg。',
      'settings.bilibiliUnknown': 'B 站账号',
      'settings.bilibiliVip': '大会员',
      'settings.bilibiliNormal': '普通账号',
      'settings.bilibiliPasswordHint': '使用 B 站账号密码登录；若登录失败，请让 agent 用 SESSDATA + bili_jct 操作。',
      'settings.bilibiliUsername': 'B 站账号',
      'settings.bilibiliPassword': '密码',
      'settings.bilibiliLoginFailed': '登录失败',
      'settings.bilibiliLoginFailedHint': '请让 agent 操作：把 SESSDATA 和 bili_jct 发给 agent，执行 bili_login。',
      'settings.bilibiliLogin': '登录',
      'settings.bilibiliLogout': '退出登录',
      'settings.bilibiliLoggingIn': '验证中…',
      'settings.splashPreview': '预览启动动画',
      'settings.splashPreviewHint': '每次会话播放一次；预览会重新加载页面。',
      'settings.splashPreviewAction': '预览',
      'settings.cardGithub': 'GitHub 通用配置',
      'settings.cardGithubHint': '这里只保存通用配置（PAT 和触发方式）。上传时由 AI 在 github_upload 调用中填写仓库、分支、内容和 Release 参数。',
      'settings.githubRepository': '仓库',
      'settings.githubRepositoryHint': 'owner/repo 或 https://github.com/owner/repo；github_upload 参数也可以覆盖。',
      'settings.githubBranch': '分支',
      'settings.githubContent': '上传内容',
      'settings.githubContentSource': '仅源码',
      'settings.githubContentSourceRelease': '源码 + Release 压缩包',
      'settings.githubContentRelease': '仅 Release 压缩包',
      'settings.githubContentHint': '默认仅上传插件源码；Release 上传还需要填写压缩包绝对路径。',
      'settings.githubTrigger': '触发方式',
      'settings.githubTriggerAsk': '自动上传前询问',
      'settings.githubTriggerAuto': '自动上传',
      'settings.githubTriggerManual': '仅手动',
      'settings.githubTriggerHint': 'ask：改完插件后 AI 调用上传工具，但先询问你；auto：自动上传；manual：只在明确要求时上传。',
      'settings.githubReleaseZip': 'Release 压缩包路径',
      'settings.githubReleaseZipHint': '可选；选择 Release 相关上传时必填绝对路径。',
      'settings.githubReleaseTag': 'Release 标签',
      'settings.githubToken': 'GitHub PAT',
      'settings.githubTokenPlaceholder': 'github_pat_...',
      'settings.githubTokenPlaceholderSet': '已配置；留空保持不变',
      'settings.githubTokenHint': '细粒度 PAT 需要 Contents 和 Releases 写权限；只存本地，不会回显。',
      'settings.githubClearToken': '清除 PAT',
      'settings.githubSave': '保存 GitHub 设置',
      'settings.githubSaving': '保存中…',
      'settings.githubSaved': '已保存',
      'badge.managed': '已同步',
      'restart.action': '重启 DeepSeek Harness',
      'restart.short': '重启',
      'restart.title': '重启 DeepSeek Harness',
      'restart.desc': '先保存当前会话日志，然后退出并重新启动应用。',
      'restart.warning': '当前窗口会关闭，运行中的任务会中断。',
      'restart.scheduled': '正在重启 DeepSeek Harness…',
      'restart.confirm': '立即重启',
      'restart.busy': '正在重启…',
      'restart.failed': '重启失败：{message}',
      'dialog.cancel': '取消',
      'dialog.close': '关闭',
      'dialog.done': '完成',
      'dialog.failed': '失败：{message}',
      'common.none': '（无）',
      'common.unknown': '未知错误',
    }

    const EN = {
      'export.menu': 'Export session…',
      'export.title': 'Export session',
      'export.description': 'Pack the complete session (messages, tool calls and results) into one .zip containing session.json and the workspace/ files, ready to import on another machine.',
      'export.includeWorkspace': 'Also pack the workspace files',
      'export.loose': 'Loose export (do not pack workspace; include index only; for large workspaces)',
      'export.looseHint': 'A loose export omits workspace files and adds workspace-index.json. After export, the workspace directory is shown; carry that directory separately and provide its new location when importing.',
      'export.looseDone': 'The loose archive download started (workspace index included; no workspace files).',
      'export.workspaceDir': 'Workspace directory to carry: {path}',
      'export.looseCarry': 'Copy this directory in full to the other machine. Enter its new location at import; import fails if the directory or indexed files are missing.',
      'export.openDir': 'Open workspace directory',
      'export.run': 'Export',
      'export.busy': 'Packing…',
      'export.done': 'Exported {size} with {files} workspace files.',
      'export.download': 'The browser started the download. Carry this file to the other machine and open it with “Import session”.',
      'import.open': 'Import session',
      'import.title': 'Import session',
      'import.description': 'Choose a .zip archive exported from another machine. The session is imported as a new session in the list.',
      'import.workspacePath': 'Workspace directory (required for loose exports)',
      'import.workspacePathHint': 'For a loose archive, enter the workspace copy on this machine; import verifies it against the workspace index. Leave empty for a normal archive.',
      'import.looseResult': 'Bound workspace by index: {path} ({files} files verified).',
      'import.pick': 'Choose directory',
      'import.choose': 'Choose file',
      'import.change': 'Change file',
      'import.hint': 'When the archive has no workspace files, the imported workspace starts empty; copy the needed files in later.',
      'import.run': 'Import',
      'import.busy': 'Importing…',
      'import.done': 'Imported as session {id}.',
      'import.doneMany': 'Imported {count} sessions through the official importer.',
      'import.files': 'Restored {files} workspace files.',
      'import.workspace': 'Own workspace: {path}',
      'import.refresh': 'The session list was refreshed; reload the page if it does not appear.',
      'groups.title': 'Multi-session groups',
      'groups.tabTitle': 'Groups',
      'groups.rowAction': 'Open multi-session groups panel',
      'groups.empty': 'No groups yet. Create one above or join with a group ID.',
      'groups.create': 'Create group',
      'groups.name': 'Group name',
      'groups.joinId': 'Group ID',
      'groups.join': 'Join',
      'groups.leave': 'Leave group',
      'groups.delete': 'Delete group',
      'groups.openWorkspace': 'Open shared workspace',
      'groups.workspace': 'Shared workspace: {path}',
      'groups.members': 'Members',
      'groups.tasks': 'Task board',
      'groups.messages': 'Recent messages',
      'groups.messagePlaceholder': 'Message the group (queued in inbox; not a user message)',
      'groups.send': 'Send',
      'groups.taskPlaceholder': 'New task subject',
      'groups.addTask': 'Add task',
      'groups.pending': 'Pending',
      'groups.inProgress': 'In progress',
      'groups.completed': 'Completed',
      'groups.refresh': 'Refresh',
      'groups.loading': 'Loading groups…',
      'groups.failed': 'Group operation failed: {message}',
      'groups.queued': 'Message queued in the group inbox',
      'groups.nonMember': 'Not joined',
      'groups.lead': 'Lead',
      'groups.member': 'Member',
      'groups.child': 'Child',
      'settings.title': 'Better DSH',
      'settings.heading': 'Better DSH',
      'settings.description': 'Session sync, maintenance tools, and interface enhancements in one place.',
      'settings.categories': 'Settings categories',
      'settings.tabInterface': 'Interface & tools',
      'settings.tabGithub': 'GitHub',
      'settings.tabSessions': 'Sessions',
      'settings.tabAccount': 'Accounts',
      'settings.importRoot': 'Import location',
      'settings.importRootHint': 'Each import creates an imported-<time>-<ID> workspace under this directory. Effective location: {path}',
      'settings.pick': 'Choose directory',
      'settings.reset': 'Reset to default',
      'settings.includeDefault': 'Check "include workspace files" by default when exporting',
      'settings.save': 'Save',
      'settings.saving': 'Saving…',
      'settings.saved': 'Saved',
      'settings.failed': 'Save failed: {message}',
      'settings.loading': 'Loading settings…',
      'delete.action': 'Delete session permanently',
      'delete.title': 'Delete session permanently',
      'delete.description': 'Only sessions exported or imported by Better DSH can be deleted here.',
      'delete.warning': 'This permanently removes the session log and workspace membership; it cannot be undone. Inside an import workspace, the workspace registration is removed but the folder stays on disk. If the session is still open/resident, close it or restart DSH before deleting.',
      'delete.confirmCheck': 'I confirm this session is deleted permanently and cannot be recovered',
      'delete.confirm': 'Delete permanently',
      'delete.deleting': 'Deleting…',
      'delete.failed': 'Delete failed: {message}',
      'settings.deletion': 'Allow deleting synced sessions',
      'settings.deletionHint': 'When on, exported or imported sessions get a delete button in their row; every delete still asks for confirmation. Off by default.',
      'settings.on': 'On',
      'settings.off': 'Off',
      'settings.enableTitle': 'Enable deletion',
      'settings.enableDesc': 'This feature permanently deletes session logs and cannot be undone.',
      'settings.enableWarning': 'Make sure you understand that deleted session history cannot be recovered.',
      'settings.enableCheck': 'I understand deletion cannot be undone',
      'settings.enableType': 'Type "{word}" to confirm',
      'settings.enableWord': 'DELETE',
      'settings.enable': 'Enable deletion',
      'settings.managed': 'Managed sessions',
      'settings.managedHint': 'Sessions exported or imported by this plugin. Even without a workspace (so the sidebar hides them), they can be deleted here.',
      'settings.managedEmpty': 'No managed sessions yet.',
      'settings.deleteOne': 'Delete',
      'settings.health': 'Session health',
      'settings.healthHint': 'Scan every stored session for corrupt or unreadable logs and delete them here.',
      'settings.scan': 'Scan now',
      'settings.scanning': 'Scanning…',
      'settings.healthSummary': '{total} sessions · {size} · {count} issue(s)',
      'settings.healthOk': 'No issues found.',
      'settings.healthFailed': 'Scan failed: {message}',
      'settings.cardIo': 'Import & export',
      'settings.cardIoHint': 'Where imports land and what exports include by default.',
      'settings.cardDeletion': 'Deletion & managed sessions',
      'settings.cardDeletionHint': 'Clean up broken or unwanted managed sessions here.',
      'settings.cardHealth': 'Session health',
      'settings.cardHealthHint': 'Scan stored session logs for corruption and clean up the issues.',
      'settings.managedCount': 'Managed sessions ({count})',
      'settings.expand': 'Expand',
      'settings.collapse': 'Collapse',
      'settings.healthIdle': 'Not scanned yet. Choose “Scan now” to check every session.',
      'settings.healthSessions': 'Sessions',
      'settings.healthSize': 'Size',
      'settings.healthIssues': 'Issues',
      'settings.cardFeatures': 'Interface',
      'settings.cardFeaturesHint': 'Better DSH interface switches; the palette applies immediately and the startup animation applies on the next load.',
      'settings.featureBadge': 'Synced badge on session rows',
      'settings.featureBadgeHint': 'Show a sync icon after managed sessions in the sidebar.',
      'settings.featureComputer': 'Computer-use tools',
      'settings.featureComputerHint': 'Register the computer_* tools and claim the computerUse provider slot. Turn off to leave the slot to another provider.',
      'settings.featureCoexist': 'Coexist with native CUA',
      'settings.featureCoexistHint': 'When another provider owns computerUse, keep Better DSH vision/observation tools (game_observe, screen_*, observer_*). Turn off to disable those too.',
      'settings.featureFocus': 'Show DSH window when asking',
      'settings.featureFocusHint': 'Bring the DeepSeek Harness window to the foreground when the agent asks a question. Turn off to keep the current focus.',
      'settings.autonomyOutOfContract': 'Autonomous out-of-contract policy',
      'settings.autonomyOutOfContractHint': 'How autonomous tasks handle actions outside the confirmed contract: low-risk allows reversible actions; allow permits broader judgment; forbid only defers/blocks.',
      'settings.autonomyOutOfContractLow': 'Low-risk allowed',
      'settings.autonomyOutOfContractAllow': 'Allow out of contract',
      'settings.autonomyOutOfContractForbid': 'Forbid out of contract',
      'settings.tokenLimitPerTurn': 'Per-turn token warning threshold',
      'settings.tokenLimitPerTurnHint': 'Soft limit for input + output tokens across all model calls in one user turn; when reached, the agent is warned to finish and settle. 0 disables.',
      'settings.initialPersona': 'Initial persona',
      'settings.initialPersonaHint': 'Leave empty to disable. Captured and appended to the system prompt when a new session starts; existing sessions are unchanged. Agents can override the current session with initial_persona_set.',
      'settings.featureUiStyle': 'Warm interface palette',
      'settings.featureUiStyleHint': 'Apply the Better DSH warm Identity Gate theme; turn off to use the default DSH colors.',
      'settings.featureSplash': 'Startup animation',
      'settings.featureSplashHint': 'Play the startup animation once per browser session; turn off to go straight to the app.',
      'settings.featureRestart': 'Sidebar restart button',
      'settings.featureRestartHint': 'Show the restart button beside Settings.',
      'settings.cardBilibili': 'Bilibili account & tools',
      'settings.cardBilibiliHint': 'Anonymous lookups work out of the box; sign in with a Bilibili account and password for subtitles, stream downloads, comments and danmaku. Merging video streams requires ffmpeg installed.',
      'settings.bilibiliUnknown': 'Bilibili account',
      'settings.bilibiliVip': 'VIP',
      'settings.bilibiliNormal': 'Standard account',
      'settings.bilibiliPasswordHint': 'Sign in with your Bilibili account and password; if sign-in fails, ask the agent to use SESSDATA + bili_jct.',
      'settings.bilibiliUsername': 'Bilibili account',
      'settings.bilibiliPassword': 'Password',
      'settings.bilibiliLoginFailed': 'Sign-in failed',
      'settings.bilibiliLoginFailedHint': 'Ask the agent to sign in with cookies: send SESSDATA and bili_jct and run bili_login.',
      'settings.bilibiliLogin': 'Sign in',
      'settings.bilibiliLogout': 'Sign out',
      'settings.bilibiliLoggingIn': 'Verifying…',
      'settings.splashPreview': 'Preview startup animation',
      'settings.splashPreviewHint': 'Plays once per browser session; preview reloads the page.',
      'settings.splashPreviewAction': 'Preview',
      'settings.cardGithub': 'GitHub general settings',
      'settings.cardGithubHint': 'Only general settings are stored here (PAT and trigger). The AI supplies repository, branch, content and release arguments explicitly in each github_upload call.',
      'settings.githubRepository': 'Repository',
      'settings.githubRepositoryHint': 'owner/repo or https://github.com/owner/repo; github_upload arguments can override it.',
      'settings.githubBranch': 'Branch',
      'settings.githubContent': 'Upload content',
      'settings.githubContentSource': 'Source only',
      'settings.githubContentSourceRelease': 'Source + release zip',
      'settings.githubContentRelease': 'Release zip only',
      'settings.githubContentHint': 'Defaults to plugin source; release uploads also need the absolute zip path.',
      'settings.githubTrigger': 'Trigger',
      'settings.githubTriggerAsk': 'Ask before auto upload',
      'settings.githubTriggerAuto': 'Auto upload',
      'settings.githubTriggerManual': 'Manual only',
      'settings.githubTriggerHint': 'ask: after plugin changes the agent calls the uploader but asks you first; auto: upload without asking; manual: only on request.',
      'settings.githubReleaseZip': 'Release zip path',
      'settings.githubReleaseZipHint': 'Optional; required for release uploads. Use an absolute path.',
      'settings.githubReleaseTag': 'Release tag',
      'settings.githubToken': 'GitHub PAT',
      'settings.githubTokenPlaceholder': 'github_pat_...',
      'settings.githubTokenPlaceholderSet': 'Configured; leave empty to keep',
      'settings.githubTokenHint': 'A fine-grained PAT needs Contents and Releases write access; stored locally and never echoed.',
      'settings.githubClearToken': 'Clear PAT',
      'settings.githubSave': 'Save GitHub settings',
      'settings.githubSaving': 'Saving…',
      'settings.githubSaved': 'Saved',
      'badge.managed': 'Synced',
      'restart.action': 'Restart DeepSeek Harness',
      'restart.short': 'Restart',
      'restart.title': 'Restart DeepSeek Harness',
      'restart.desc': 'Save current session logs, then quit and start the application again.',
      'restart.warning': 'The window will close and running work will be interrupted.',
      'restart.scheduled': 'Restarting DeepSeek Harness…',
      'restart.confirm': 'Restart now',
      'restart.busy': 'Restarting…',
      'restart.failed': 'Restart failed: {message}',
      'dialog.cancel': 'Cancel',
      'dialog.close': 'Close',
      'dialog.done': 'Done',
      'dialog.failed': 'Failed: {message}',
      'common.none': '(none)',
      'common.unknown': 'unknown error',
    }

    const DICTS = { zh: ZH, en: EN }

    /** Locale fallback that does not depend on the client locale service. */
    function fallbackTranslate(key, params) {
      const language = (typeof navigator === 'object' && typeof navigator.language === 'string' ? navigator.language : 'en')
        .toLowerCase()
        .startsWith('zh') ? 'zh' : 'en'
      const table = DICTS[language]
      let text = (table && table[key]) || EN[key] || key
      if (params !== undefined && params !== null) {
        text = text.replace(/\{(\w+)\}/g, (match, name) => (params[name] === undefined ? match : String(params[name])))
      }
      return text
    }

    const backdropStyle = {
      position: 'fixed',
      inset: 0,
      zIndex: 1200,
      display: 'flex',
      alignItems: 'center',
      justifyContent: 'center',
      padding: '16px',
      background: 'rgba(0, 0, 0, 0.35)',
    }

    const settingsCardStyle = {
      width: 'min(540px, 100%)',
      maxHeight: 'min(82vh, 760px)',
      overflow: 'auto',
      boxSizing: 'border-box',
      padding: '20px 22px',
      borderRadius: '14px',
      border: '1px solid var(--dsw-alias-border-l1, rgba(0, 0, 0, 0.12))',
      background: 'var(--dsw-alias-bg-overlay, #ffffff)',
      color: 'var(--dsw-alias-label-primary, #1b1b1b)',
      boxShadow: '0 18px 50px rgba(0, 0, 0, 0.28)',
      outline: 'none',
      fontFamily: 'inherit',
      fontSize: '13px',
      lineHeight: 1.55,
    }

    const headerStyle = {
      display: 'flex',
      alignItems: 'flex-start',
      justifyContent: 'space-between',
      gap: '8px',
      marginBottom: '10px',
    }

    const titleStyle = { fontSize: '15px', fontWeight: 600, margin: 0 }

    const descStyle = { margin: '4px 0 0', color: 'var(--dsw-alias-label-secondary, #666666)', fontSize: '12.5px' }

    const bodyStyle = { display: 'flex', flexDirection: 'column', gap: '12px', margin: '12px 0' }

    const footerStyle = { display: 'flex', justifyContent: 'flex-end', gap: '8px', marginTop: '14px' }

    const secondaryButton = {
      appearance: 'none',
      border: '1px solid var(--dsw-alias-border-l2, rgba(0, 0, 0, 0.2))',
      background: 'transparent',
      color: 'var(--dsw-alias-label-primary, #1b1b1b)',
      borderRadius: '8px',
      padding: '6px 14px',
      fontSize: '13px',
      cursor: 'pointer',
      fontFamily: 'inherit',
    }

    const primaryButton = {
      appearance: 'none',
      border: '1px solid transparent',
      background: 'var(--dsw-alias-brand-primary, #2f6fbf)',
      color: '#ffffff',
      borderRadius: '8px',
      padding: '6px 14px',
      fontSize: '13px',
      fontWeight: 500,
      cursor: 'pointer',
      fontFamily: 'inherit',
    }

    const closeButton = {
      appearance: 'none',
      border: 'none',
      background: 'transparent',
      color: 'var(--dsw-alias-label-secondary, #666666)',
      fontSize: '20px',
      lineHeight: 1,
      padding: '2px 6px',
      margin: '-2px -6px 0 0',
      cursor: 'pointer',
      borderRadius: '6px',
      fontFamily: 'inherit',
    }

    const dangerButton = {
      ...primaryButton,
      background: 'var(--dsw-alias-state-error-primary, #c62828)',
    }

    const fieldRowStyle = { display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }

    const hintStyle = { margin: 0, color: 'var(--dsw-alias-label-secondary, #666666)', fontSize: '12px' }

    const errorStyle = { margin: 0, color: 'var(--dsw-alias-state-error-primary, #c62828)', fontSize: '12.5px' }

    const resultBoxStyle = {
      padding: '10px 12px',
      borderRadius: '8px',
      border: '1px solid var(--dsw-alias-border-l1, rgba(0, 0, 0, 0.12))',
      background: 'var(--dsw-alias-bg-layer-1, rgba(0, 0, 0, 0.02))',
      fontSize: '12.5px',
    }

    const pageStyle = {
      display: 'flex',
      flexDirection: 'column',
      gap: '16px',
      maxWidth: '680px',
      padding: '8px 0 24px',
      fontSize: '13px',
    }

    const fieldBlockStyle = { display: 'flex', flexDirection: 'column', gap: '6px' }

    const labelStyle = { fontSize: '12.5px', fontWeight: 500 }

    const cardStyle = {
      display: 'flex',
      flexDirection: 'column',
      gap: '12px',
      padding: '14px 16px',
      borderRadius: '12px',
      border: '1px solid var(--dsw-alias-border-l1, rgba(0, 0, 0, 0.1))',
      background: 'var(--dsw-alias-bg-layer-1, rgba(0, 0, 0, 0.02))',
    }

    const settingsCardTitleStyle = { fontSize: '13px', fontWeight: 600 }

    const settingsCardDescStyle = {
      margin: '4px 0 0',
      color: 'var(--dsw-alias-label-secondary, #666666)',
      fontSize: '12px',
    }

    const chipStyle = {
      display: 'inline-flex',
      alignItems: 'center',
      gap: '6px',
      padding: '4px 10px',
      borderRadius: '999px',
      background: 'var(--dsw-alias-bg-layer-2, rgba(0, 0, 0, 0.05))',
      fontSize: '12px',
    }

    const chipLabelStyle = { color: 'var(--dsw-alias-label-secondary, #666666)' }

    const chipValueStyle = { fontWeight: 600 }

    const inputStyle = {
      flex: '0 0 auto',
      width: '100%',
      maxWidth: '360px',
      minWidth: '0',
      boxSizing: 'border-box',
      height: '30px',
      minHeight: '30px',
      padding: '0 8px',
      lineHeight: '28px',
      borderRadius: '6px',
      border: '1px solid var(--dsw-alias-border-l2, rgba(0, 0, 0, 0.2))',
      background: 'var(--dsw-alias-bg-layer-1, rgba(0, 0, 0, 0.02))',
      color: 'var(--dsw-alias-label-primary, #1b1b1b)',
      fontSize: '12.5px',
      fontFamily: 'inherit',
      outline: 'none',
    }

    const wideInputStyle = { ...inputStyle, maxWidth: '560px' }

    /** Human-readable byte size. */
    function sizeText(bytes) {
      if (!Number.isFinite(bytes) || bytes < 0) return '0 B'
      if (bytes < 1024) return `${bytes} B`
      const units = ['KB', 'MB', 'GB']
      let value = bytes
      let unit = -1
      do {
        value /= 1024
        unit += 1
      } while (value >= 1024 && unit < units.length - 1)
      return `${value.toFixed(value >= 10 ? 0 : 1)} ${units[unit]}`
    }

    function safeFilename(value) {
      return String(value || 'session')
        .replace(/[\\/:*?"<>|\u0000-\u001f]/g, '_')
        .replace(/\s+/g, ' ')
        .trim()
        .slice(0, 60) || 'session'
    }

    function createStore() {
      let state = null
      const listeners = new Set()
      const notify = () => {
        for (const listener of [...listeners]) listener()
      }
      return {
        snapshot: () => state,
        subscribe: (listener) => {
          listeners.add(listener)
          return () => { listeners.delete(listener) }
        },
        openExport: (target) => {
          state = { kind: 'export', sessionId: target.sessionId, title: target.title ?? '' }
          notify()
        },
        openImport: () => {
          state = { kind: 'import' }
          notify()
        },
        openDelete: (target) => {
          state = {
            kind: 'delete',
            sessionId: target.sessionId,
            title: target.title ?? '',
            onDeleted: typeof target.onDeleted === 'function' ? target.onDeleted : undefined,
          }
          notify()
        },
        openRestart: () => {
          state = { kind: 'restart' }
          notify()
        },
        close: () => {
          state = null
          notify()
        },
      }
    }

    /**
     * Managed-session registry: sessions this plugin exported or imported, and
     * whether deletion is currently allowed. Row delete actions subscribe here.
     */
    function createManagedStore() {
      let state = { enabled: false, ids: new Set(), sessions: [] }
      const listeners = new Set()
      return {
        snapshot: () => state,
        getSnapshot: () => state,
        subscribe: (listener) => {
          listeners.add(listener)
          return () => { listeners.delete(listener) }
        },
        set: (next) => {
          state = {
            enabled: next !== null && next !== undefined && next.enabled === true,
            ids: new Set(Array.isArray(next?.ids) ? next.ids.map(id => String(id)) : []),
            sessions: Array.isArray(next?.sessions) ? next.sessions : [],
          }
          for (const listener of [...listeners]) listener()
        },
      }
    }

    /** Theme-matching transition effect for new-session and session-switch clicks. */
    const sessionFx = {
      seq: 0,
      listeners: new Set(),
      emit(kind, detail = {}) {
        const event = { id: ++this.seq, kind, ...detail }
        for (const listener of [...this.listeners]) listener(event)
      },
      subscribe(listener) {
        this.listeners.add(listener)
        return () => { this.listeners.delete(listener) }
      },
    }

    /** Broad particle burst emitted from a sidebar action toward the main area. */
    const areaFx = {
      seq: 0,
      listeners: new Set(),
      emit(detail) {
        const event = { id: ++this.seq, ...detail }
        for (const listener of [...this.listeners]) listener(event)
      },
      subscribe(listener) {
        this.listeners.add(listener)
        return () => { this.listeners.delete(listener) }
      },
    }

    const SESSION_FX_STYLE_ID = 'better-dsh-session-fx-style'
    const SESSION_FX_CSS = `
.bds-session-fx { position: fixed; inset: 0; z-index: 2147483000; pointer-events: none; overflow: hidden; }
.bds-fx-ring { position: absolute; width: 28px; height: 28px; border: 1.25px solid currentColor; border-radius: 50%; transform: translate(-50%, -50%); opacity: 0; animation: bdsFxRing 520ms cubic-bezier(.2,.7,.2,1) forwards; }
.bds-fx-star { position: absolute; width: 8px; height: 8px; background: currentColor; transform: translate(-50%, -50%); opacity: 0; clip-path: polygon(50% 0%, 59% 41%, 100% 50%, 59% 59%, 50% 100%, 41% 59%, 0% 50%, 41% 41%); animation: bdsFxStar 480ms ease-out forwards; }
.bds-fx-flash { position: absolute; width: 240px; height: 240px; border-radius: 50%; background: radial-gradient(circle, var(--dsw-alias-brand-primary, #ff7500), transparent 66%); transform: translate(-50%, -50%); opacity: 0; animation: bdsFxFlash 460ms ease-out forwards; }
@keyframes bdsFxRing { 0% { transform: translate(-50%,-50%) scale(.22); opacity: 0; } 18% { opacity: .32; } 100% { transform: translate(-50%,-50%) scale(4.6); opacity: 0; } }
@keyframes bdsFxStar { 0% { transform: translate(-50%,-50%) scale(.2); opacity: 0; } 18% { opacity: .42; } 100% { transform: translate(calc(-50% + var(--bds-dx)), calc(-50% + var(--bds-dy))) scale(.15); opacity: 0; } }
@keyframes bdsFxFlash { 0% { transform: translate(-50%,-50%) scale(.3); opacity: .12; } 100% { transform: translate(-50%,-50%) scale(1.5); opacity: 0; } }
@media (prefers-reduced-motion: reduce) { .bds-session-fx * { animation-duration: .01ms !important; } }
`

    function installSessionFxStyle() {
      if (typeof document === 'undefined') return
      if (document.getElementById(SESSION_FX_STYLE_ID)) return
      const style = document.createElement('style')
      style.id = SESSION_FX_STYLE_ID
      style.dataset.betterDsh = 'session-fx'
      style.textContent = SESSION_FX_CSS
      ;(document.head || document.documentElement).appendChild(style)
    }

    function SessionFxOverlay() {
      const [fx, setFx] = useState(null)
      const lastClick = useRef(0)
      useEffect(() => {
        installSessionFxStyle()
        const unsubscribe = sessionFx.subscribe(event => setFx(event))
        const onClick = (event) => {
          if (event.button !== 0) return
          const now = performance.now()
          if (now - lastClick.current < 80) return
          lastClick.current = now
          sessionFx.emit('click', { x: event.clientX, y: event.clientY })
        }
        document.addEventListener('click', onClick, true)
        return () => {
          document.removeEventListener('click', onClick, true)
          unsubscribe()
        }
      }, [])
      useEffect(() => {
        if (fx === null) return undefined
        const timer = window.setTimeout(() => setFx(null), 620)
        return () => window.clearTimeout(timer)
      }, [fx])
      if (fx === null) return null

      const centerX = typeof window === 'undefined' ? 0 : window.innerWidth / 2
      const centerY = typeof window === 'undefined' ? 0 : window.innerHeight / 2
      const x = Number.isFinite(Number(fx.x)) ? Number(fx.x) : centerX
      const y = Number.isFinite(Number(fx.y)) ? Number(fx.y) : centerY
      const colors = [
        'var(--dsw-alias-brand-primary, #ff7500)',
        'var(--dsw-alias-label-primary, #171717)',
        '#5f7d8c',
      ]
      const rings = Array.from({ length: 2 }, (_, index) => h('span', {
        key: 'ring-' + index,
        className: 'bds-fx-ring',
        style: {
          left: x + 'px',
          top: y + 'px',
          color: colors[index % colors.length],
          animationDelay: (index * 45) + 'ms',
        },
      }))
      const stars = Array.from({ length: 7 }, (_, index) => {
        const angle = (index / 7) * Math.PI * 2 + 0.35
        const distance = 38 + (index % 3) * 16
        return h('span', {
          key: 'star-' + index,
          className: 'bds-fx-star',
          style: {
            left: x + 'px',
            top: y + 'px',
            color: colors[(index + 1) % colors.length],
            '--bds-dx': (Math.cos(angle) * distance).toFixed(1) + 'px',
            '--bds-dy': (Math.sin(angle) * distance).toFixed(1) + 'px',
            animationDelay: (index * 14) + 'ms',
          },
        })
      })
      return h('div', { key: fx.id, className: 'bds-session-fx', 'aria-hidden': true },
        h('span', { className: 'bds-fx-flash', style: { left: x + 'px', top: y + 'px' } }),
        ...rings,
        ...stars,
      )
    }

    const undoSession = {
      counts: new Map(),
      current: null,
      listeners: new Set(),
      retain(id) {
        const next = (this.counts.get(id) ?? 0) + 1
        this.counts.set(id, next)
        this.current = id
        this.emit()
      },
      release(id) {
        const next = (this.counts.get(id) ?? 0) - 1
        if (next <= 0) this.counts.delete(id)
        else this.counts.set(id, next)
        if (this.current === id && next <= 0) {
          this.current = [...this.counts.keys()].at(-1) ?? null
        }
        this.emit()
      },
      emit() {
        for (const listener of [...this.listeners]) listener(this.current)
      },
      subscribe(listener) {
        this.listeners.add(listener)
        return () => { this.listeners.delete(listener) }
      },
    }

    function UndoSessionAnchor({ sessionId }) {
      useEffect(() => {
        if (sessionId === undefined || sessionId === null) return undefined
        const id = String(sessionId)
        undoSession.retain(id)
        return () => { undoSession.release(id) }
      }, [sessionId])
      return null
    }

    function UndoButtonInjector({ ctx }) {
      const [sessionId, setSessionId] = useState(undoSession.current)
      useEffect(() => undoSession.subscribe(setSessionId), [])
      useEffect(() => {
        if (sessionId === null || sessionId === undefined) return undefined
        let disposed = false
        let timer = null
        let button = null
        let lastState = null
        let stateAt = 0
        const removeButton = () => {
          if (button !== null) button.remove()
          button = null
        }
        const findAnchor = () => {
          const bubbles = document.querySelectorAll('[data-message-bubble]')
          const bubble = bubbles[bubbles.length - 1]
          if (bubble === undefined) return undefined
          const row = bubble.closest('[class*="userRow"]')
          if (row === null) return undefined
          const buttons = [...row.querySelectorAll('button')].filter(candidate => {
            return candidate.dataset.bdsUndo === undefined && candidate.querySelector('svg') !== null
          })
          const copy = buttons[0]
          if (copy === undefined || copy.parentElement === null) return undefined
          const before = copy.parentElement
          const container = before.parentElement ?? row
          return { copy, container, before }
        }
        const fetchState = async () => {
          const now = Date.now()
          if (lastState !== null && now - stateAt < 900) return lastState
          stateAt = now
          try {
            const response = await fetch('api/session-sync/undo/state?sessionId=' + encodeURIComponent(sessionId))
            const body = await response.json()
            lastState = body?.ok === true ? body.value : null
          } catch {
            lastState = null
          }
          return lastState
        }
        const sync = async () => {
          if (disposed) return
          const anchor = findAnchor()
          if (anchor === undefined) {
            removeButton()
            return
          }
          const state = await fetchState()
          if (disposed) return
          if (state === null || state.available !== true) {
            removeButton()
            return
          }
          if (button !== null && button.parentElement === anchor.container) return
          removeButton()
          button = document.createElement('button')
          button.type = 'button'
          button.dataset.bdsUndo = '1'
          button.className = anchor.copy.className
          button.setAttribute('aria-label', '撤回本轮')
          button.title = '撤回本轮并恢复本轮开始前的工作区文件'
          button.innerHTML = '<svg width="16" height="16" viewBox="0 0 16 16" fill="none" aria-hidden="true"><path d="M3.2 7.2a5 5 0 1 1 1.4 4.9" stroke="currentColor" stroke-width="1.4" stroke-linecap="round"/><path d="M3 3.6v4h4" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"/></svg>'
          button.addEventListener('click', async (event) => {
            event.preventDefault()
            event.stopPropagation()
            if (button.disabled) return
            const confirmed = window.confirm('撤回本轮？\\n\\n将恢复本轮开始前的工作区文件，并创建一个回滚后的新会话；原会话保留。外部工具已经造成的影响无法撤销。')
            if (!confirmed) return
            button.disabled = true
            button.style.opacity = '0.5'
            try {
              const response = await fetch('api/session-sync/undo', {
                method: 'POST',
                headers: { 'content-type': 'application/json' },
                body: JSON.stringify({ sessionId }),
              })
              const body = await response.json()
              if (body?.ok !== true) throw new Error(body?.error?.message ?? '撤回失败')
              const atSeq = body.value?.atSeq
              if (!Number.isSafeInteger(atSeq)) throw new Error('撤回点无效')
              const sessions = ctx.sessions
              if (sessions === undefined || typeof sessions.fork !== 'function') throw new Error('会话服务不可用')
              const newSessionId = await sessions.fork({ sessionId, atSeq, increaseTitle: true })
              const uiWorkspace = ctx.get('uiWorkspace')
              if (uiWorkspace !== undefined && typeof uiWorkspace.openSession === 'function') {
                uiWorkspace.openSession(newSessionId)
              }
              removeButton()
            } catch (error) {
              button.disabled = false
              button.style.opacity = ''
              window.alert('撤回失败：' + String(error?.message ?? error))
            }
          })
          anchor.container.insertBefore(button, anchor.before)
        }
        let scheduled = null
        const schedule = () => {
          if (scheduled !== null) return
          scheduled = window.setTimeout(() => {
            scheduled = null
            void sync()
          }, 70)
        }
        const observer = new MutationObserver(schedule)
        observer.observe(document.body, { childList: true, subtree: true })
        const poll = window.setInterval(schedule, 1200)
        schedule()
        return () => {
          disposed = true
          observer.disconnect()
          if (scheduled !== null) window.clearTimeout(scheduled)
          window.clearInterval(poll)
          if (timer !== null) window.clearTimeout(timer)
          removeButton()
        }
      }, [sessionId, ctx])
      return null
    }

    /** Canvas stardust + thin-line burst that fills the conversation area. */
    function LegacyAreaParticleFx() {
      const canvasRef = useRef(null)
      useEffect(() => {
        const canvas = canvasRef.current
        if (canvas === null) return undefined
        const context = canvas.getContext('2d')
        if (context === null) return undefined
        let frame = 0
        let started = 0
        let last = 0
        let cover = null
        let particles = []
        let reduced = false
        try {
          reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches
        } catch {
          reduced = false
        }
        const resize = () => {
          const dpr = Math.min(window.devicePixelRatio || 1, 2)
          const width = window.innerWidth
          const height = window.innerHeight
          canvas.width = Math.max(1, Math.floor(width * dpr))
          canvas.height = Math.max(1, Math.floor(height * dpr))
          canvas.style.width = width + 'px'
          canvas.style.height = height + 'px'
          context.setTransform(dpr, 0, 0, dpr, 0, 0)
        }
        const colorOf = (name, fallback) => {
          const value = getComputedStyle(document.documentElement).getPropertyValue(name).trim()
          return value.length > 0 ? value : fallback
        }
        const spawn = (x, y, fromEmitter, colors) => {
          const angle = (Math.random() - 0.5) * 0.9
          const speed = fromEmitter ? 2.4 + Math.random() * 4.6 : 0.2 + Math.random() * 0.8
          const star = Math.random() > 0.24
          return {
            x,
            y,
            vx: Math.cos(angle) * speed,
            vy: Math.sin(angle) * speed,
            age: 0,
            life: 650 + Math.random() * 950,
            size: 0.7 + Math.random() * 2.1,
            star,
            color: colors[Math.floor(Math.random() * colors.length)],
            alpha: 0.18 + Math.random() * 0.35,
          }
        }
        const begin = (event) => {
          resize()
          const main = document.querySelector('[data-conversation-scroll]')
          const mainRect = main === null ? null : main.getBoundingClientRect()
          const left = mainRect !== null && mainRect.width > 0
            ? mainRect.left
            : Math.max(260, window.innerWidth * 0.28)
          cover = { left, top: 0, right: window.innerWidth, bottom: window.innerHeight }
          const colors = [
            colorOf('--dsw-alias-brand-primary', '#ff7500'),
            colorOf('--dsw-alias-label-primary', '#171717'),
            '#5f7d8c',
          ]
          const emitter = event.rect !== undefined && event.rect.width > 0
            ? { x: Math.min(window.innerWidth, event.rect.left + event.rect.width), y: event.rect.top + event.rect.height / 2 }
            : { x: left, y: window.innerHeight * 0.45 }
          started = performance.now()
          last = started
          particles = []
          if (frame !== 0) {
            window.cancelAnimationFrame(frame)
            frame = 0
          }
          const initial = reduced ? 0 : 70
          for (let index = 0; index < initial; index += 1) {
            particles.push(spawn(
              cover.left + Math.random() * Math.max(1, cover.right - cover.left),
              cover.top + Math.random() * Math.max(1, cover.bottom - cover.top),
              false,
              colors,
            ))
          }
          if (reduced) {
            window.setTimeout(() => {
              if (context !== null) context.clearRect(0, 0, window.innerWidth, window.innerHeight)
            }, 220)
            return
          }
          const step = (now) => {
            const dt = Math.min(34, now - last) / 16.67
            last = now
            context.clearRect(0, 0, window.innerWidth, window.innerHeight)
            if (cover === null) return
            if (now - started < 900) {
              for (let index = 0; index < 9 && particles.length < 1200; index += 1) {
                particles.push(spawn(emitter.x, emitter.y + (Math.random() - 0.5) * 22, true, colors))
              }
            }
            const fade = now - started < 1350 ? 1 : Math.max(0, 1 - (now - started - 1350) / 550)
            for (const particle of particles) {
              particle.age += (now - (particle.born ?? now))
              particle.born = now
              particle.x += particle.vx * dt
              particle.y += particle.vy * dt
              const alpha = Math.max(0, 1 - particle.age / particle.life) * particle.alpha * fade
              if (alpha <= 0.01) continue
              context.globalAlpha = alpha
              if (particle.star) {
                const size = particle.size
                context.fillStyle = particle.color
                context.beginPath()
                context.moveTo(particle.x, particle.y - size)
                context.lineTo(particle.x + size * 0.28, particle.y - size * 0.28)
                context.lineTo(particle.x + size, particle.y)
                context.lineTo(particle.x + size * 0.28, particle.y + size * 0.28)
                context.lineTo(particle.x, particle.y + size)
                context.lineTo(particle.x - size * 0.28, particle.y + size * 0.28)
                context.lineTo(particle.x - size, particle.y)
                context.lineTo(particle.x - size * 0.28, particle.y - size * 0.28)
                context.closePath()
                context.fill()
              } else {
                context.strokeStyle = particle.color
                context.lineWidth = 0.7
                context.beginPath()
                context.moveTo(particle.x, particle.y)
                context.lineTo(particle.x - particle.vx * 4.5, particle.y - particle.vy * 4.5)
                context.stroke()
              }
            }
            context.globalAlpha = 1
            particles = particles.filter(particle => particle.age < particle.life)
            if (now - started < 2000 || particles.length > 0) frame = window.requestAnimationFrame(step)
            else {
              context.clearRect(0, 0, window.innerWidth, window.innerHeight)
              frame = 0
            }
          }
          if (frame !== 0) window.cancelAnimationFrame(frame)
          frame = window.requestAnimationFrame(step)
        }
        const unsubscribe = areaFx.subscribe(begin)
        window.addEventListener('resize', resize)
        return () => {
          unsubscribe()
          window.removeEventListener('resize', resize)
          if (frame !== 0) window.cancelAnimationFrame(frame)
          context.clearRect(0, 0, window.innerWidth, window.innerHeight)
        }
      }, [])
      return h('canvas', {
        ref: canvasRef,
        'aria-hidden': true,
        style: {
          position: 'fixed',
          inset: 0,
          width: '100%',
          height: '100%',
          pointerEvents: 'none',
          zIndex: 2147482990,
        },
      })
    }

    /** Particles converge into the target page's skeleton, hold, then hand off. */
    function AreaParticleFx() {
      const canvasRef = useRef(null)
      useEffect(() => {
        const canvas = canvasRef.current
        if (canvas === null) return undefined
        const context = canvas.getContext('2d')
        if (context === null) return undefined
        let frame = 0
        let run = 0
        let reduced = false
        try {
          reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches
        } catch {
          reduced = false
        }
        const delay = ms => new Promise(resolve => window.setTimeout(resolve, ms))
        const colorOf = (name, fallback) => {
          const value = getComputedStyle(document.documentElement).getPropertyValue(name).trim()
          return value.length > 0 ? value : fallback
        }
        const resize = () => {
          const dpr = Math.min(window.devicePixelRatio || 1, 2)
          canvas.width = Math.max(1, Math.floor(window.innerWidth * dpr))
          canvas.height = Math.max(1, Math.floor(window.innerHeight * dpr))
          canvas.style.width = window.innerWidth + 'px'
          canvas.style.height = window.innerHeight + 'px'
          context.setTransform(dpr, 0, 0, dpr, 0, 0)
        }
        const collectSkeleton = () => {
          const main = document.querySelector('[data-conversation-scroll]')
          const mainRect = main !== null ? main.getBoundingClientRect() : null
          const leftEdge = mainRect !== null && mainRect.width > 0 ? mainRect.left : Math.max(260, window.innerWidth * 0.27)
          const asideNodes = [...document.querySelectorAll('aside,[data-sidebar-right],[data-rightbar]')]
          const asides = asideNodes.filter(node => {
            const rect = node.getBoundingClientRect()
            return rect.width > 40 && rect.height > 40 && rect.left > leftEdge + (mainRect?.width ?? 0) * 0.45
          })
          const blocks = []
          const seen = new Set()
          const add = (rect, kind, extra = {}) => {
            if (rect === null || rect.width < 5 || rect.height < 5) return
            const x = Math.max(0, rect.left)
            const y = Math.max(0, rect.top)
            const w = Math.min(window.innerWidth - x, rect.width)
            const h = Math.min(window.innerHeight - y, rect.height)
            if (w < 5 || h < 5) return
            const key = [Math.round(x), Math.round(y), Math.round(w), Math.round(h)].join(':')
            if (seen.has(key)) return
            seen.add(key)
            blocks.push({ x, y, w, h, kind, ...extra })
          }
          if (mainRect !== null && mainRect.width > 0) add(mainRect, 'panel')
          for (const aside of asides) add(aside.getBoundingClientRect(), 'panel')
          if (main !== null) {
            for (const node of main.querySelectorAll('[data-message-bubble],[data-turn-tail],[data-attachment],[role="article"]')) {
              const rect = node.getBoundingClientRect()
              add({ left: rect.left - 6, top: rect.top - 4, width: rect.width + 12, height: rect.height + 8 }, 'card')
              if (blocks.length > 42) break
            }
            for (const node of main.querySelectorAll('textarea,[contenteditable="true"],[role="textbox"]')) {
              const rect = node.getBoundingClientRect()
              add({ left: rect.left - 20, top: rect.top - 24, width: rect.width + 40, height: rect.height + 48 }, 'input')
            }
          }
          const scopes = [main, ...asides].filter(node => node !== null)
          for (const node of document.querySelectorAll('textarea,[contenteditable="true"],[role="textbox"]')) {
            const rect = node.getBoundingClientRect()
            if (rect.left < leftEdge || rect.width < 20) continue
            add({ left: rect.left - 20, top: rect.top - 24, width: rect.width + 40, height: rect.height + 48 }, 'input')
          }
          for (const scope of scopes) {
            for (const button of scope.querySelectorAll('button')) {
              if (blocks.length > 56) break
              const rect = button.getBoundingClientRect()
              add(rect, 'button')
            }
          }
          const textNodes = []
          for (const scope of scopes) {
            for (const node of scope.querySelectorAll('h1,h2,h3,[role="heading"],button')) {
              const text = (node.textContent ?? '').trim().replace(/\s+/g, ' ')
              if (text.length === 0 || text.length > 32) continue
              if (textNodes.length >= 6) break
              const rect = node.getBoundingClientRect()
              if (rect.width < 10 || rect.height < 8) continue
              const style = getComputedStyle(node)
              if (style.visibility === 'hidden' || style.display === 'none') continue
              textNodes.push({
                x: Math.max(0, rect.left),
                y: Math.max(0, rect.top),
                w: rect.width,
                h: rect.height,
                kind: 'text',
                text,
                font: `${style.fontStyle} ${style.fontWeight} ${style.fontSize} ${style.fontFamily}`,
                color: style.color,
              })
            }
          }
          blocks.push(...textNodes)
          if (main !== null) {
            for (const bubble of [...main.querySelectorAll('[data-message-bubble]')].slice(0, 2)) {
              const text = (bubble.textContent ?? '').trim().replace(/\s+/g, ' ').slice(0, 36)
              if (text.length === 0) continue
              const rect = bubble.getBoundingClientRect()
              const style = getComputedStyle(bubble)
              blocks.push({
                x: Math.max(0, rect.left),
                y: Math.max(0, rect.top),
                w: rect.width,
                h: rect.height,
                kind: 'text',
                text,
                font: `${style.fontStyle} ${style.fontWeight} ${style.fontSize} ${style.fontFamily}`,
                color: style.color,
              })
            }
          }
          if (blocks.length === 0) {
            add({ left: leftEdge, top: 0, width: window.innerWidth - leftEdge, height: window.innerHeight }, 'panel')
          }
          return { blocks, leftEdge }
        }
        const waitForPage = async (token) => {
          const started = performance.now()
          let lastMutation = performance.now()
          const observer = new MutationObserver(() => { lastMutation = performance.now() })
          observer.observe(document.body, { childList: true, subtree: true, attributes: true, characterData: true })
          try {
            while (performance.now() - started < 2400) {
              await delay(55)
              if (token !== run) return false
              const main = document.querySelector('[data-conversation-scroll]')
              if (main !== null && performance.now() - lastMutation > 170) return true
            }
            return true
          } finally {
            observer.disconnect()
          }
        }
        const drawRounded = (x, y, w, h, radius) => {
          const r = Math.min(radius, w / 2, h / 2)
          context.beginPath()
          context.moveTo(x + r, y)
          context.lineTo(x + w - r, y)
          context.quadraticCurveTo(x + w, y, x + w, y + r)
          context.lineTo(x + w, y + h - r)
          context.quadraticCurveTo(x + w, y + h, x + w - r, y + h)
          context.lineTo(x + r, y + h)
          context.quadraticCurveTo(x, y + h, x, y + h - r)
          context.lineTo(x, y + r)
          context.quadraticCurveTo(x, y, x + r, y)
          context.closePath()
        }
        const begin = async (event) => {
          const token = ++run
          if (frame !== 0) {
            window.cancelAnimationFrame(frame)
            frame = 0
          }
          if (reduced) return
          const ready = await waitForPage(token)
          if (!ready || token !== run) return
          const skeleton = collectSkeleton()
          if (skeleton.blocks.length === 0) return
          resize()
          const base = colorOf('--dsw-alias-bg-base', '#f3efe6')
          const layer = colorOf('--dsw-alias-bg-layer-1', '#fbf7ef')
          const border = colorOf('--dsw-alias-border-l1', '#d8cbb4')
          const brand = colorOf('--dsw-alias-brand-primary', '#ff7500')
          const colors = [brand, colorOf('--dsw-alias-label-primary', '#171717'), '#5f7d8c']
          const sourceRect = event.rect !== undefined && event.rect.width > 0 ? event.rect : null
          const sourceX = sourceRect === null ? skeleton.leftEdge : Math.min(window.innerWidth, sourceRect.left + sourceRect.width)
          const sourceY = sourceRect === null ? window.innerHeight * 0.45 : sourceRect.top + sourceRect.height / 2
          const targets = []
          for (const block of skeleton.blocks) {
            if (block.kind === 'text') continue
            const count = block.kind === 'panel' ? 110 : block.kind === 'card' ? 28 : block.kind === 'input' ? 34 : 9
            for (let index = 0; index < count; index += 1) {
              const edge = index % 2 === 0
              const tx = edge
                ? (index % 4 === 0 ? block.x : block.x + block.w)
                : block.x + Math.random() * block.w
              const ty = edge
                ? block.y + Math.random() * block.h
                : block.y + Math.random() * block.h
              targets.push({
                tx: Math.max(0, Math.min(window.innerWidth, tx)),
                ty: Math.max(0, Math.min(window.innerHeight, ty)),
                delay: Math.random() * 700 + (block.kind === 'panel' ? 0 : 120),
                duration: 1200 + Math.random() * 1000,
                size: 0.6 + Math.random() * 1.7,
                star: Math.random() > 0.32,
                color: colors[Math.floor(Math.random() * colors.length)],
              })
            }
          }
          const particles = targets.map(target => ({
            ...target,
            sx: sourceX + (Math.random() - 0.5) * 10,
            sy: sourceY + (Math.random() - 0.5) * 16,
            phase: Math.random() * Math.PI * 2,
          }))
          const started = performance.now()
          canvas.style.pointerEvents = 'auto'
          canvas.style.opacity = '1'
          const step = (now) => {
            const elapsed = now - started
            const reveal = Math.min(1, elapsed / 2800)
            context.clearRect(0, 0, window.innerWidth, window.innerHeight)
            context.fillStyle = base
            context.fillRect(0, 0, window.innerWidth, window.innerHeight)
            for (const block of skeleton.blocks) {
              if (block.kind === 'text') continue
              context.globalAlpha = 0.16 + reveal * 0.5
              drawRounded(block.x, block.y, block.w, block.h, block.kind === 'panel' ? 10 : 7)
              if (block.kind === 'input' || block.kind === 'card') {
                context.fillStyle = layer
                context.fill()
              } else if (block.kind === 'button') {
                context.fillStyle = brand
                context.fill()
              }
              context.globalAlpha = 0.2 + reveal * 0.45
              context.strokeStyle = block.kind === 'input' ? brand : border
              context.lineWidth = block.kind === 'input' ? 1.3 : 1
              context.stroke()
            }
            context.globalAlpha = 1
            for (const particle of particles) {
              const local = (elapsed - particle.delay) / particle.duration
              if (local <= 0) continue
              const progress = Math.min(1, local)
              const eased = 1 - Math.pow(1 - progress, 3)
              const x = particle.sx + (particle.tx - particle.sx) * eased
              const y = particle.sy + (particle.ty - particle.sy) * eased
              const alpha = (0.18 + Math.min(0.55, progress * 0.6)) * (0.75 + 0.25 * Math.sin(elapsed / 260 + particle.phase))
              context.globalAlpha = Math.max(0, Math.min(0.8, alpha))
              if (particle.star) {
                const size = particle.size
                context.fillStyle = particle.color
                context.beginPath()
                context.moveTo(x, y - size)
                context.lineTo(x + size * 0.3, y - size * 0.3)
                context.lineTo(x + size, y)
                context.lineTo(x + size * 0.3, y + size * 0.3)
                context.lineTo(x, y + size)
                context.lineTo(x - size * 0.3, y + size * 0.3)
                context.lineTo(x - size, y)
                context.lineTo(x - size * 0.3, y - size * 0.3)
                context.closePath()
                context.fill()
              } else {
                context.strokeStyle = particle.color
                context.lineWidth = 0.65
                context.beginPath()
                context.moveTo(x, y)
                context.lineTo(x - (particle.tx - particle.sx) * 0.012, y - (particle.ty - particle.sy) * 0.012)
                context.stroke()
              }
            }
            context.globalAlpha = 1
            if (elapsed > 2100) {
              for (const block of skeleton.blocks) {
                if (block.kind !== 'text') continue
                context.globalAlpha = Math.min(1, (elapsed - 2100) / 700) * 0.82
                context.fillStyle = block.color
                context.font = block.font
                context.textBaseline = 'top'
                context.fillText(block.text, block.x, block.y + 2)
              }
              context.globalAlpha = 1
            }
            if (elapsed > 3800) {
              canvas.style.opacity = String(Math.max(0, 1 - (elapsed - 3800) / 1000))
            }
            if (elapsed < 4800) {
              frame = window.requestAnimationFrame(step)
            } else {
              context.clearRect(0, 0, window.innerWidth, window.innerHeight)
              canvas.style.opacity = '1'
              canvas.style.pointerEvents = 'none'
              frame = 0
            }
          }
          frame = window.requestAnimationFrame(step)
        }
        const unsubscribe = areaFx.subscribe(begin)
        window.addEventListener('resize', resize)
        return () => {
          unsubscribe()
          window.removeEventListener('resize', resize)
          if (frame !== 0) window.cancelAnimationFrame(frame)
          context.clearRect(0, 0, window.innerWidth, window.innerHeight)
          canvas.style.pointerEvents = 'none'
        }
      }, [])
      return h('canvas', {
        ref: canvasRef,
        'aria-hidden': true,
        'data-bds-area-emitter': '1',
        style: {
          position: 'fixed',
          inset: 0,
          width: '100%',
          height: '100%',
          pointerEvents: 'none',
          zIndex: 2147482990,
        },
      })
    }

    function SessionRowEmitter({ sessionId }) {
      const nodeRef = useRef(null)
      useEffect(() => {
        const node = nodeRef.current
        if (node === null) return undefined
        const row = node.closest('button,a,[role="button"],[data-session-id]')
        if (row === null) return undefined
        row.dataset.bdsAreaEmitter = '1'
        const onClick = (event) => {
          if (event.button !== 0) return
          const button = event.target?.closest?.('button')
          if (button !== null && button !== undefined && button !== row && row.contains(button)) return
          const rect = row.getBoundingClientRect()
          areaFx.emit({
            rect: { left: rect.left, top: rect.top, width: rect.width, height: rect.height },
            x: event.clientX,
            y: event.clientY,
            sessionId: String(sessionId ?? ''),
          })
        }
        row.addEventListener('click', onClick, true)
        return () => {
          row.removeEventListener('click', onClick, true)
          if (row.dataset.bdsAreaEmitter === '1') delete row.dataset.bdsAreaEmitter
        }
      }, [sessionId])
      return h('span', { ref: nodeRef, 'aria-hidden': true, style: { display: 'none' } })
    }

    /** Feature switch for the managed-session badge. */
    function createFeatureStore() {
      let state = {
        showManagedBadge: true,
        showRestartButton: true,
        computerEnabled: true,
        coexistWithNativeCua: true,
        focusUiOnQuestion: true,
        uiStyleEnabled: true,
        startupSplashEnabled: true,
        githubTokenConfigured: false,
      }
      const listeners = new Set()
      return {
        snapshot: () => state,
        getSnapshot: () => state,
        subscribe: (listener) => {
          listeners.add(listener)
          return () => { listeners.delete(listener) }
        },
        set: (next) => {
          if (next === null || next === undefined) return
          state = {
            showManagedBadge: next.showManagedBadge !== false,
            showRestartButton: next.showRestartButton !== false,
            computerEnabled: next.computerEnabled !== false,
            coexistWithNativeCua: next.coexistWithNativeCua !== false,
            focusUiOnQuestion: next.focusUiOnQuestion !== false,
            uiStyleEnabled: next.uiStyleEnabled !== false,
            startupSplashEnabled: next.startupSplashEnabled !== false,
            githubTokenConfigured: next.githubTokenConfigured === true,
          }
          for (const listener of [...listeners]) listener()
        },
      }
    }

    /**
     * Shared dialog frame: backdrop, title, body and footer, with Escape and
     * backdrop dismissal blocked while a request runs.
     */
    function Dialog({ title, description, busy, closeLabel, onClose, children, footer }) {
      const cardRef = useRef(null)
      useEffect(() => {
        if (cardRef.current !== null) cardRef.current.focus()
      }, [])
      useEffect(() => {
        const onKey = (event) => {
          if (event.key === 'Escape' && !busy) onClose()
        }
        document.addEventListener('keydown', onKey)
        return () => { document.removeEventListener('keydown', onKey) }
      }, [busy, onClose])
      return h(
        'div',
        {
          style: backdropStyle,
          onMouseDown: (event) => { if (event.target === event.currentTarget && !busy) onClose() },
        },
        h(
          'div',
          {
            ref: cardRef,
            role: 'dialog',
            'aria-modal': 'true',
            'aria-label': title,
            tabIndex: -1,
            style: settingsCardStyle,
            onMouseDown: (event) => { event.stopPropagation() },
          },
          h(
            'div',
            { style: headerStyle },
            h('div', { style: { flex: 1 } },
              h('div', { style: titleStyle }, title),
              description !== undefined && description !== null
                ? h('div', { style: descStyle }, description)
                : null,
            ),
            h('button', {
              type: 'button',
              'aria-label': closeLabel,
              style: closeButton,
              onClick: () => { if (!busy) onClose() },
            }, '\u00d7'),
          ),
          children,
          footer !== undefined && footer !== null ? h('div', { style: footerStyle }, footer) : null,
        ),
      )
    }

    /** Keep a rendering failure inside the settings card instead of blanking the panel. */
    class SectionBoundary extends React.Component {
      constructor(props) {
        super(props)
        this.state = { error: null }
      }

      static getDerivedStateFromError(error) {
        return { error }
      }

      componentDidCatch(error) {
        console.error('better-dsh: settings render failed', error)
      }

      render() {
        if (this.state.error !== null) {
          return h('div', { style: pageStyle },
            h('p', { style: errorStyle, role: 'alert' }, String(this.state.error && this.state.error.message ? this.state.error.message : this.state.error)),
          )
        }
        return this.props.children
      }
    }

    /** Bilibili account card: shows the saved login and accepts cookies. */
    function BilibiliAccountCard({ t }) {
      const [status, setStatus] = useState(null)
      const [phase, setPhase] = useState('loading')
      const [error, setError] = useState(null)
      const [loginFailed, setLoginFailed] = useState(false)
      const [username, setUsername] = useState('')
      const [password, setPassword] = useState('')

      useEffect(() => {
        let alive = true
        fetch('api/session-sync/bilibili/auth')
          .then(response => response.json())
          .then((body) => {
            if (!alive) return
            if (body !== null && body.ok === true) setStatus(body.value)
            else setError((body && body.error && body.error.message) || 'HTTP error')
          })
          .catch((failure) => {
            if (alive) setError(failure instanceof Error ? failure.message : String(failure))
          })
          .finally(() => { if (alive) setPhase('idle') })
        return () => { alive = false }
      }, [])

      const login = async () => {
        setPhase('saving')
        setError(null)
        setLoginFailed(false)
        try {
          const response = await fetch('api/session-sync/bilibili/auth', {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify({ username, password }),
          })
          const body = await response.json().catch(() => null)
          if (body === null || body.ok !== true) {
            throw new Error((body && body.error && body.error.message) || `HTTP ${response.status}`)
          }
          setStatus(body.value)
          setUsername('')
          setPassword('')
        } catch (failure) {
          setLoginFailed(true)
          setError(failure instanceof Error ? failure.message : String(failure))
        } finally {
          setPhase('idle')
        }
      }

      const logout = async () => {
        setPhase('saving')
        setError(null)
        try {
          await fetch('api/session-sync/bilibili/auth', { method: 'DELETE' })
          setStatus({ loggedIn: false })
          setLoginFailed(false)
          setError(null)
        } catch (failure) {
          setError(failure instanceof Error ? failure.message : String(failure))
        } finally {
          setPhase('idle')
        }
      }

      const busy = phase !== 'idle'
      const loggedIn = status !== null && status.loggedIn === true
      const compactInputStyle = {
        boxSizing: 'border-box',
        width: '100%',
        height: '26px',
        minHeight: '26px',
        padding: '0 8px',
        lineHeight: '24px',
        borderRadius: '6px',
        border: '1px solid var(--dsw-alias-border-l2, rgba(0, 0, 0, 0.2))',
        background: 'var(--dsw-alias-bg-layer-1, rgba(0, 0, 0, 0.02))',
        color: 'var(--dsw-alias-label-primary, #1b1b1b)',
        fontSize: '12px',
        fontFamily: 'inherit',
        outline: 'none',
      }

      return h(Card, {
        title: t('settings.cardBilibili'),
        description: t('settings.cardBilibiliHint'),
      },
      phase === 'loading'
        ? h('p', { style: hintStyle }, t('settings.loading'))
        : null,
      loggedIn
        ? h('div', { style: { display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', gap: '12px' } },
          h('div', null,
            h('div', { style: labelStyle }, `${status.uname || t('settings.bilibiliUnknown')}${status.mid ? ` · uid ${status.mid}` : ''}`),
            h('p', { style: { ...hintStyle, marginTop: '4px' } }, status.vip ? t('settings.bilibiliVip') : t('settings.bilibiliNormal')),
          ),
          h('button', { type: 'button', style: secondaryButton, disabled: busy, onClick: () => { void logout() } }, t('settings.bilibiliLogout')),
        )
        : h('div', { style: { display: 'flex', flexDirection: 'column', gap: '10px', maxWidth: '380px' } },
          h('p', { style: hintStyle }, t('settings.bilibiliPasswordHint')),
          h('div', {
            style: {
              display: 'grid',
              gridTemplateColumns: 'repeat(2, minmax(0, 1fr))',
              gap: '8px',
            },
          },
          h('label', { style: fieldBlockStyle },
            h('div', { style: labelStyle }, t('settings.bilibiliUsername')),
            h('input', {
              type: 'text',
              value: username,
              autoComplete: 'username',
              spellCheck: false,
              style: compactInputStyle,
              onChange: (event) => { setUsername(event.target.value) },
            }),
          ),
          h('label', { style: fieldBlockStyle },
            h('div', { style: labelStyle }, t('settings.bilibiliPassword')),
            h('input', {
              type: 'password',
              value: password,
              autoComplete: 'current-password',
              spellCheck: false,
              style: compactInputStyle,
              onChange: (event) => { setPassword(event.target.value) },
            }),
          ),
          ),
          h('div', { style: { display: 'flex', justifyContent: 'flex-end' } },
            h('button', {
              type: 'button',
              style: busy || username.trim().length === 0 || password.length === 0
                ? { ...primaryButton, opacity: 0.65, cursor: 'default' }
                : primaryButton,
              disabled: busy || username.trim().length === 0 || password.length === 0,
              onClick: () => { void login() },
            }, busy ? t('settings.bilibiliLoggingIn') : t('settings.bilibiliLogin')),
          ),
        ),
      loginFailed
        ? h('div', {
          style: {
            display: 'flex',
            flexDirection: 'column',
            gap: '6px',
            padding: '10px 12px',
            border: '1px solid var(--dsw-alias-state-error-primary, #c62828)',
            borderRadius: '6px',
          },
        },
        h('div', { style: { fontWeight: 600, color: 'var(--dsw-alias-state-error-primary, #c62828)' } }, t('settings.bilibiliLoginFailed')),
        h('p', { style: hintStyle }, t('settings.bilibiliLoginFailedHint')),
        error !== null ? h('p', { style: { ...hintStyle, opacity: 0.75 } }, error) : null,
        )
        : error !== null
          ? h('p', { style: errorStyle, role: 'alert' }, t('settings.failed', { message: error }))
          : null,
      )
    }

    /** A settings card: title, optional description and header action, then body. */
    function Card({ title, description, action, children }) {
      return h('section', { style: cardStyle },
        title !== undefined || description !== undefined || action !== undefined
          ? h('div', { style: { display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', gap: '12px' } },
            h('div', null,
              title !== undefined ? h('div', { style: settingsCardTitleStyle }, title) : null,
              description !== undefined ? h('p', { style: settingsCardDescStyle }, description) : null,
            ),
            action !== undefined ? action : null,
          )
          : null,
        h('div', { style: { display: 'flex', flexDirection: 'column', gap: '12px' } }, children),
      )
    }

    /** Export dialog: choose workspace packing, then download the archive. */
    function ExportDialog({ target, t, onClose, onManagedChanged }) {
      const [includeWorkspace, setIncludeWorkspace] = useState(true)
      const [looseWorkspace, setLooseWorkspace] = useState(false)
      const [workspaceRoot, setWorkspaceRoot] = useState('')
      const [phase, setPhase] = useState('idle')
      const [error, setError] = useState(null)
      const touched = useRef(false)
      useEffect(() => {
        let alive = true
        fetch('api/session-sync/settings')
          .then(response => response.json())
          .then((body) => {
            if (!alive || touched.current) return
            if (body !== null && body.ok === true && body.value !== undefined) {
              setIncludeWorkspace(body.value.includeWorkspaceByDefault !== false)
            }
          })
          .catch(() => {})
        fetch(`api/session-sync/workspace?sessionId=${encodeURIComponent(target.sessionId)}`)
          .then(response => response.json())
          .then((body) => {
            if (!alive) return
            if (body !== null && body.ok === true && body.value !== undefined) {
              setWorkspaceRoot(typeof body.value.cwd === 'string' ? body.value.cwd : '')
            }
          })
          .catch(() => {})
        return () => { alive = false }
      }, [])
      const busy = phase === 'running'
      const close = () => onClose()
      const start = () => {
        setPhase('running')
        setError(null)
        // Let the browser download the response natively instead of reading a
        // potentially huge zip into a Blob through fetch(). Large sessions can
        // be hundreds of MB and fail with "Failed to fetch" in that path.
        const query = `sessionId=${encodeURIComponent(target.sessionId)}&workspace=${includeWorkspace && !looseWorkspace ? '1' : '0'}&loose=${looseWorkspace ? '1' : '0'}`
        const anchor = document.createElement('a')
        anchor.href = `api/session-sync/export?${query}`
        anchor.download = `${safeFilename(target.title)}-${String(target.sessionId).slice(-8)}.zip`
        document.body.appendChild(anchor)
        anchor.click()
        anchor.remove()
        if (looseWorkspace) {
          void fetch('api/session-sync/open-workspace', {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify({ sessionId: target.sessionId }),
          }).catch(() => {})
        }
        setPhase('done')
        onManagedChanged?.()
      }
      const openWorkspace = () => {
        void fetch('api/session-sync/open-workspace', {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ sessionId: target.sessionId }),
        }).catch(() => {})
      }
      const footer = phase === 'done'
        ? h('button', { type: 'button', style: primaryButton, onClick: close }, t('dialog.done'))
        : [
          h('button', { key: 'cancel', type: 'button', style: secondaryButton, disabled: busy, onClick: close }, t('dialog.cancel')),
          h('button', {
            key: 'run',
            type: 'button',
            style: busy ? { ...primaryButton, opacity: 0.65, cursor: 'default' } : primaryButton,
            disabled: busy,
            onClick: start,
          }, busy ? t('export.busy') : t('export.run')),
        ]
      return h(Dialog, {
        title: t('export.title'),
        description: t('export.description'),
        busy,
        closeLabel: t('dialog.close'),
        onClose: close,
        footer,
      }, phase === 'done'
        ? h('div', { style: bodyStyle },
          h('div', { style: resultBoxStyle },
            h('div', null, looseWorkspace ? t('export.looseDone') : t('export.download')),
            looseWorkspace && workspaceRoot.length > 0
              ? h('div', { style: { marginTop: 8, wordBreak: 'break-all' } }, t('export.workspaceDir', { path: workspaceRoot }))
              : null,
            looseWorkspace
              ? h('div', { style: { marginTop: 8 } }, t('export.looseCarry'))
              : null,
            looseWorkspace && workspaceRoot.length > 0
              ? h('button', { type: 'button', style: { ...secondaryButton, marginTop: 8 }, onClick: openWorkspace }, t('export.openDir'))
              : null,
          ),
        )
        : h('div', { style: bodyStyle },
          h('label', { style: fieldRowStyle },
            h('input', {
              type: 'checkbox',
              checked: includeWorkspace && !looseWorkspace,
              disabled: busy || looseWorkspace,
              onChange: (event) => { touched.current = true; setIncludeWorkspace(event.target.checked) },
            }),
            h('span', null, t('export.includeWorkspace')),
          ),
          h('label', { style: fieldRowStyle },
            h('input', {
              type: 'checkbox',
              checked: looseWorkspace,
              disabled: busy,
              onChange: (event) => { setLooseWorkspace(event.target.checked) },
            }),
            h('span', null, t('export.loose')),
          ),
          looseWorkspace ? h('p', { style: hintStyle }, t('export.looseHint')) : null,
          looseWorkspace && workspaceRoot.length > 0
            ? h('div', { style: { ...hintStyle, wordBreak: 'break-all' } }, t('export.workspaceDir', { path: workspaceRoot }))
            : null,
          error !== null ? h('p', { style: errorStyle, role: 'alert' }, t('dialog.failed', { message: error })) : null,
        ))
    }

    /** Import dialog: pick one archive, upload it, report the new session. */
    function ImportDialog({ t, onClose, refresh, onManagedChanged, pickDirectory }) {
      const [file, setFile] = useState(null)
      const [workspacePath, setWorkspacePath] = useState('')
      const [phase, setPhase] = useState('idle')
      const [error, setError] = useState(null)
      const [result, setResult] = useState(null)
      const input = useRef(null)
      const request = useRef(null)
      useEffect(() => () => { request.current?.abort() }, [])
      const busy = phase === 'running'
      const close = () => {
        request.current?.abort()
        onClose()
      }
      const start = async () => {
        if (file === null) return
        const controller = new AbortController()
        request.current = controller
        setPhase('running')
        setError(null)
        try {
          const bytes = await file.arrayBuffer()
          const workspaceQuery = workspacePath.trim().length > 0
            ? `?workspacePath=${encodeURIComponent(workspacePath.trim())}`
            : ''
          const response = await fetch(`api/session-sync/import${workspaceQuery}`, {
            method: 'POST',
            headers: { 'content-type': 'application/octet-stream' },
            body: bytes,
            signal: controller.signal,
          })
          const body = await response.json().catch(() => null)
          if (!response.ok || body === null || body.ok !== true) {
            throw new Error((body && body.error && body.error.message) || `HTTP ${response.status}`)
          }
          setResult(body.value)
          setPhase('done')
          await refresh()
          onManagedChanged?.()
        } catch (failure) {
          if (failure && failure.name === 'AbortError') return
          setError(failure instanceof Error ? failure.message : String(failure))
          setPhase('idle')
        } finally {
          request.current = null
        }
      }
      const pickWorkspace = async () => {
        if (typeof pickDirectory !== 'function') return
        try {
          const chosen = await pickDirectory()
          if (typeof chosen === 'string' && chosen.length > 0) setWorkspacePath(chosen)
        } catch {
          // User cancelled or the picker is unavailable.
        }
      }
      const footer = phase === 'done'
        ? h('button', { type: 'button', style: primaryButton, onClick: close }, t('dialog.done'))
        : [
          h('button', { key: 'cancel', type: 'button', style: secondaryButton, disabled: busy, onClick: close }, t('dialog.cancel')),
          h('button', {
            key: 'run',
            type: 'button',
            style: busy || file === null ? { ...primaryButton, opacity: 0.65, cursor: 'default' } : primaryButton,
            disabled: busy || file === null,
            onClick: start,
          }, busy ? t('import.busy') : t('import.run')),
        ]
      return h(Dialog, {
        title: t('import.title'),
        description: t('import.description'),
        busy,
        closeLabel: t('dialog.close'),
        onClose: close,
        footer,
      }, phase === 'done' && result !== null
        ? h('div', { style: bodyStyle },
          h('div', { style: resultBoxStyle },
            h('div', null, result.sourceFormat === 'deepseek-chat-export' && (result.importedCount ?? 0) > 1
              ? t('import.doneMany', { count: String(result.importedCount) })
              : t('import.done', { id: result.sessionId })),
            result.filesWritten > 0
              ? h('div', { style: { marginTop: 6 } }, t('import.files', { files: String(result.filesWritten) }))
              : null,
            typeof result.cwd === 'string' && result.cwd.length > 0
              ? h('div', { style: { marginTop: 6, wordBreak: 'break-all' } }, t('import.workspace', { path: result.cwd }))
              : null,
            result.workspaceIndexMatched === true
              ? h('div', { style: { marginTop: 6, wordBreak: 'break-all' } }, t('import.looseResult', {
                path: result.cwd,
                files: String(result.workspaceIndexedFiles ?? 0),
              }))
              : null,
            h('div', { style: { marginTop: 6, color: 'var(--dsw-alias-label-secondary, #666666)' } }, t('import.refresh')),
          ),
        )
        : h('div', { style: bodyStyle },
          h('div', { style: fieldRowStyle },
            h('span', { style: { color: 'var(--dsw-alias-label-secondary, #666666)' } }, file === null ? t('common.none') : `${file.name} (${sizeText(file.size)})`),
            h('button', {
              type: 'button',
              style: secondaryButton,
              disabled: busy,
              onClick: () => { input.current?.click() },
            }, file === null ? t('import.choose') : t('import.change')),
            h('input', {
              ref: input,
              type: 'file',
              accept: '.zip,application/zip,application/json',
              style: { display: 'none' },
              onChange: (event) => {
                const chosen = event.target.files && event.target.files[0]
                if (chosen) {
                  setFile(chosen)
                  setError(null)
                }
                event.target.value = ''
              },
            }),
          ),
          h('div', { style: { display: 'flex', flexDirection: 'column', gap: '6px' } },
            h('span', { style: { color: 'var(--dsw-alias-label-secondary, #666666)' } }, t('import.workspacePath')),
            h('div', { style: { display: 'flex', gap: '8px' } },
              h('input', {
                type: 'text',
                value: workspacePath,
                disabled: busy,
                placeholder: t('import.workspacePathHint'),
                style: { ...inputStyle, flex: 1, minWidth: 0 },
                onChange: (event) => { setWorkspacePath(event.target.value) },
              }),
              typeof pickDirectory === 'function'
                ? h('button', { type: 'button', style: secondaryButton, disabled: busy, onClick: pickWorkspace }, t('import.pick'))
                : null,
            ),
          ),
          h('p', { style: hintStyle }, t('import.hint')),
          error !== null ? h('p', { style: errorStyle, role: 'alert' }, t('dialog.failed', { message: error })) : null,
        ))
    }

    /** One group card inside the right-side groups panel. */
    function GroupCard({ group, sessionId, t, post }) {
      const [message, setMessage] = useState('')
      const [taskSubject, setTaskSubject] = useState('')
      const [busy, setBusy] = useState(false)
      const [notice, setNotice] = useState(null)
      const [error, setError] = useState(null)
      const cardStyle = {
        border: '1px solid var(--dsw-alias-border-primary, #e5e0d5)',
        borderRadius: '10px',
        padding: '12px',
        display: 'flex',
        flexDirection: 'column',
        gap: '8px',
      }
      const run = async (action, payload) => {
        setBusy(true)
        setError(null)
        setNotice(null)
        try {
          await post(action, { groupId: group.id, ...payload })
          setMessage('')
          setTaskSubject('')
          if (action === 'send') setNotice(t('groups.queued'))
        } catch (failure) {
          setError(failure instanceof Error ? failure.message : String(failure))
        } finally {
          setBusy(false)
        }
      }
      const statusLabel = (status) => t(`groups.${status === 'in_progress' ? 'inProgress' : status}`)
      const roleLabel = (role) => role === 'lead' ? t('groups.lead') : role === 'child' ? t('groups.child') : t('groups.member')
      return h('div', { style: cardStyle },
        h('div', { style: { display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px' } },
          h('strong', { style: { wordBreak: 'break-all' } }, `${group.name} · ${group.id}`),
          h('span', { style: { fontSize: '12px', color: 'var(--dsw-alias-label-secondary, #666666)' } },
            group.isMember ? roleLabel(group.role) : t('groups.nonMember')),
        ),
        h('div', { style: { fontSize: '12px', color: 'var(--dsw-alias-label-secondary, #666666)', wordBreak: 'break-all' } },
          t('groups.workspace', { path: group.workspace })),
        !group.isMember
          ? h('button', { type: 'button', style: primaryButton, disabled: busy, onClick: () => run('join', {}) }, t('groups.join'))
          : h(React.Fragment, null,
            h('div', { style: { fontSize: '12px', fontWeight: 600 } }, t('groups.members')),
            ...group.members.map((member) => h('div', { key: member.sessionId, style: { fontSize: '12px', wordBreak: 'break-all' } },
              `${member.agent} · ${roleLabel(member.role)} · ${member.sessionId}`)),
            h('div', { style: { fontSize: '12px', fontWeight: 600, marginTop: '4px' } }, t('groups.tasks')),
            ...group.tasks.map((task) => h('div', { key: task.id, style: { fontSize: '12px', display: 'flex', alignItems: 'center', gap: '6px', flexWrap: 'wrap' } },
              h('span', { style: { flex: 1, minWidth: '120px' } }, `${task.subject} [${statusLabel(task.status)}]`),
              task.status !== 'in_progress' && task.status !== 'completed'
                ? h('button', { type: 'button', style: secondaryButton, disabled: busy, onClick: () => run('task_update', { taskId: task.id, status: 'in_progress' }) }, t('groups.inProgress'))
                : null,
              task.status !== 'completed'
                ? h('button', { type: 'button', style: secondaryButton, disabled: busy, onClick: () => run('task_update', { taskId: task.id, status: 'completed' }) }, t('groups.completed'))
                : null,
              task.status !== 'pending'
                ? h('button', { type: 'button', style: secondaryButton, disabled: busy, onClick: () => run('task_update', { taskId: task.id, status: 'pending' }) }, t('groups.pending'))
                : null,
            )),
            h('div', { style: { display: 'flex', gap: '6px' } },
              h('input', {
                type: 'text',
                value: taskSubject,
                disabled: busy,
                placeholder: t('groups.taskPlaceholder'),
                style: { ...inputStyle, flex: 1, minWidth: 0 },
                onChange: (event) => { setTaskSubject(event.target.value) },
              }),
              h('button', {
                type: 'button',
                style: secondaryButton,
                disabled: busy || taskSubject.trim().length === 0,
                onClick: () => run('task_create', { subject: taskSubject, description: taskSubject }),
              }, t('groups.addTask')),
            ),
            h('div', { style: { fontSize: '12px', fontWeight: 600, marginTop: '4px' } }, t('groups.messages')),
            ...group.recentMessages.slice(-8).map((item) => h('div', { key: item.id, style: { fontSize: '12px', wordBreak: 'break-word' } },
              h('span', { style: { color: 'var(--dsw-alias-label-secondary, #666666)' } }, `${item.from.agent} (${item.from.sessionId}): `),
              item.text)),
            h('div', { style: { display: 'flex', gap: '6px' } },
              h('input', {
                type: 'text',
                value: message,
                disabled: busy,
                placeholder: t('groups.messagePlaceholder'),
                style: { ...inputStyle, flex: 1, minWidth: 0 },
                onChange: (event) => { setMessage(event.target.value) },
              }),
              h('button', {
                type: 'button',
                style: primaryButton,
                disabled: busy || message.trim().length === 0,
                onClick: () => run('send', { message }),
              }, t('groups.send')),
            ),
            h('div', { style: { display: 'flex', gap: '6px', flexWrap: 'wrap', marginTop: '4px' } },
              h('button', { type: 'button', style: secondaryButton, disabled: busy, onClick: () => run('open_workspace', {}) }, t('groups.openWorkspace')),
              h('button', { type: 'button', style: secondaryButton, disabled: busy, onClick: () => run('leave', {}) }, t('groups.leave')),
              group.role === 'lead'
                ? h('button', {
                    type: 'button',
                    style: secondaryButton,
                    disabled: busy,
                    onClick: () => {
                      if (window.confirm(`${t('groups.delete')} ${group.id}?`)) void run('delete', {})
                    },
                  }, t('groups.delete'))
                : null,
            ),
          ),
        notice !== null ? h('div', { style: { fontSize: '12px', color: 'var(--dsw-alias-label-secondary, #666666)' } }, notice) : null,
        error !== null ? h('p', { style: errorStyle, role: 'alert' }, t('groups.failed', { message: error })) : null,
      )
    }

    /** Right-sidebar panel listing groups and their management controls. */
    function GroupPanelTab({ sessionId, t }) {
      const [groups, setGroups] = useState([])
      const [loading, setLoading] = useState(true)
      const [busy, setBusy] = useState(false)
      const [name, setName] = useState('')
      const [joinId, setJoinId] = useState('')
      const [error, setError] = useState(null)
      const load = async () => {
        if (typeof sessionId !== 'string' || sessionId.length === 0) return
        try {
          const response = await fetch(`api/session-groups?sessionId=${encodeURIComponent(sessionId)}&all=1`)
          const body = await response.json().catch(() => null)
          if (!response.ok || body === null || body.ok !== true) {
            throw new Error((body && body.error && body.error.message) || `HTTP ${response.status}`)
          }
          setGroups(Array.isArray(body.value?.groups) ? body.value.groups : [])
          setError(null)
        } catch (failure) {
          setError(failure instanceof Error ? failure.message : String(failure))
        } finally {
          setLoading(false)
        }
      }
      useEffect(() => { void load() }, [sessionId])
      const post = async (action, payload) => {
        const response = await fetch('api/session-groups', {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ sessionId, action, ...payload }),
        })
        const body = await response.json().catch(() => null)
        if (!response.ok || body === null || body.ok !== true) {
          throw new Error((body && body.error && body.error.message) || `HTTP ${response.status}`)
        }
        await load()
        return body.value
      }
      const create = async () => {
        if (name.trim().length === 0) return
        setBusy(true)
        setError(null)
        try {
          await post('create', { name })
          setName('')
        } catch (failure) {
          setError(failure instanceof Error ? failure.message : String(failure))
        } finally {
          setBusy(false)
        }
      }
      const join = async () => {
        if (joinId.trim().length === 0) return
        setBusy(true)
        setError(null)
        try {
          await post('join', { groupId: joinId.trim() })
          setJoinId('')
        } catch (failure) {
          setError(failure instanceof Error ? failure.message : String(failure))
        } finally {
          setBusy(false)
        }
      }
      return h('div', { style: { display: 'flex', flexDirection: 'column', gap: '10px', padding: '12px', overflowY: 'auto', height: '100%', boxSizing: 'border-box' } },
        h('div', { style: { display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px' } },
          h('strong', null, t('groups.title')),
          h('button', { type: 'button', style: secondaryButton, disabled: loading || busy, onClick: () => { void load() } }, t('groups.refresh')),
        ),
        h('div', { style: { display: 'flex', gap: '6px' } },
          h('input', {
            type: 'text',
            value: name,
            disabled: busy,
            placeholder: t('groups.name'),
            style: { ...inputStyle, flex: 1, minWidth: 0 },
            onChange: (event) => { setName(event.target.value) },
          }),
          h('button', { type: 'button', style: primaryButton, disabled: busy || name.trim().length === 0, onClick: () => { void create() } }, t('groups.create')),
        ),
        h('div', { style: { display: 'flex', gap: '6px' } },
          h('input', {
            type: 'text',
            value: joinId,
            disabled: busy,
            placeholder: t('groups.joinId'),
            style: { ...inputStyle, flex: 1, minWidth: 0 },
            onChange: (event) => { setJoinId(event.target.value) },
          }),
          h('button', { type: 'button', style: secondaryButton, disabled: busy || joinId.trim().length === 0, onClick: () => { void join() } }, t('groups.join')),
        ),
        error !== null ? h('p', { style: errorStyle, role: 'alert' }, t('groups.failed', { message: error })) : null,
        loading ? h('p', { style: hintStyle }, t('groups.loading')) : null,
        !loading && groups.length === 0 ? h('p', { style: hintStyle }, t('groups.empty')) : null,
        ...groups.map((group) => h(GroupCard, { key: group.id, group, sessionId, t, post })),
      )
    }

    /** Confirmation for restarting the desktop app through the detached helper. */
    function RestartDialog({ t, onClose }) {
      const [phase, setPhase] = useState('idle')
      const [error, setError] = useState(null)
      const busy = phase === 'running'
      const restart = async () => {
        setPhase('running')
        setError(null)
        try {
          const response = await fetch('api/session-sync/restart', { method: 'POST' })
          const body = await response.json().catch(() => null)
          if (body === null || body.ok !== true) {
            throw new Error((body && body.error && body.error.message) || `HTTP ${response.status}`)
          }
        } catch (failure) {
          setError(failure instanceof Error ? failure.message : String(failure))
          setPhase('idle')
        }
      }
      return h(Dialog, {
        title: t('restart.title'),
        description: t('restart.desc'),
        busy,
        closeLabel: t('dialog.close'),
        onClose,
        footer: [
          h('button', { key: 'cancel', type: 'button', style: secondaryButton, disabled: busy, onClick: onClose }, t('dialog.cancel')),
          h('button', {
            key: 'restart',
            type: 'button',
            disabled: busy,
            style: busy ? { ...dangerButton, opacity: 0.65 } : dangerButton,
            onClick: restart,
          }, busy ? t('restart.busy') : t('restart.confirm')),
        ],
      }, h('div', { style: bodyStyle },
        h('p', { style: hintStyle }, t('restart.warning')),
        busy ? h('p', { style: hintStyle }, t('restart.scheduled')) : null,
        error !== null ? h('p', { style: errorStyle, role: 'alert' }, t('restart.failed', { message: error })) : null,
      ))
    }

    /** Second confirmation for permanently deleting one managed session. */    function DeleteDialog({ target, t, onClose, onDeleted }) {
      const [ack, setAck] = useState(false)
      const [phase, setPhase] = useState('idle')
      const [error, setError] = useState(null)
      const busy = phase === 'running'
      const remove = async () => {
        setPhase('running')
        setError(null)
        try {
          const response = await fetch('api/session-sync/delete', {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify({ sessionId: target.sessionId }),
          })
          const body = await response.json().catch(() => null)
          if (body === null || body.ok !== true) {
            throw new Error((body && body.error && body.error.message) || `HTTP ${response.status}`)
          }
          onDeleted(body.value)
          onClose()
        } catch (failure) {
          setError(failure instanceof Error ? failure.message : String(failure))
          setPhase('idle')
        }
      }
      const footer = [
        h('button', { key: 'cancel', type: 'button', style: secondaryButton, disabled: busy, onClick: onClose }, t('dialog.cancel')),
        h('button', {
          key: 'delete',
          type: 'button',
          disabled: busy || !ack,
          style: busy || !ack ? { ...dangerButton, opacity: 0.55, cursor: 'default' } : dangerButton,
          onClick: remove,
        }, busy ? t('delete.deleting') : t('delete.confirm')),
      ]
      return h(Dialog, {
        title: t('delete.title'),
        description: t('delete.description'),
        busy,
        closeLabel: t('dialog.close'),
        onClose,
        footer,
      }, h('div', { style: bodyStyle },
        h('div', { style: resultBoxStyle },
          h('div', { style: { fontWeight: 600, wordBreak: 'break-word' } }, target.title || t('common.none')),
          h('div', { style: { marginTop: 4, color: 'var(--dsw-alias-label-secondary, #666666)', wordBreak: 'break-all' } }, target.sessionId),
        ),
        h('p', { style: hintStyle }, t('delete.warning')),
        h('label', { style: fieldRowStyle },
          h('input', {
            type: 'checkbox',
            checked: ack,
            disabled: busy,
            onChange: (event) => { setAck(event.target.checked) },
          }),
          h('span', null, t('delete.confirmCheck')),
        ),
        error !== null ? h('p', { style: errorStyle, role: 'alert' }, t('delete.failed', { message: error })) : null,
      ))
    }

    /** The single overlay that renders whichever dialog the store opened. */
    function Overlay({ store, t, refresh, refreshManaged, pickDirectory }) {
      const view = useSyncExternalStore(store.subscribe, store.snapshot, store.snapshot)
      if (view === null) return null
      if (view.kind === 'export') {
        return h(ExportDialog, { target: view, t, onClose: store.close, onManagedChanged: refreshManaged })
      }
      if (view.kind === 'restart') {
        return h(RestartDialog, { t, onClose: store.close })
      }
      if (view.kind === 'delete') {
        return h(DeleteDialog, {
          target: view,
          t,
          onClose: store.close,
          onDeleted: () => {
            void refresh()
            void refreshManaged()
            if (typeof view.onDeleted === 'function') view.onDeleted()
          },
        })
      }
      return h(ImportDialog, { t, onClose: store.close, refresh, onManagedChanged: refreshManaged, pickDirectory })
    }

    /** Settings page: import root and the export include-workspace default. */
    function SettingsSection({ t, pickDirectory, refreshManaged, managed, features, openDelete }) {
      const [loading, setLoading] = useState(true)
      const [importRoot, setImportRoot] = useState('')
      const [tokenLimit, setTokenLimit] = useState('100000')
      const [initialPersona, setInitialPersona] = useState('')
      const [defaultRoot, setDefaultRoot] = useState('')
      const [effective, setEffective] = useState('')
      const [includeDefault, setIncludeDefault] = useState(true)
      const [deletionEnabled, setDeletionEnabledState] = useState(false)
      const [phase, setPhase] = useState('idle')
      const [message, setMessage] = useState(null)
      const [deletionError, setDeletionError] = useState(null)
      const [managedOpen, setManagedOpen] = useState(false)
      const [enableOpen, setEnableOpen] = useState(false)
      const [enableAck, setEnableAck] = useState(false)
      const [enableWord, setEnableWord] = useState('')
      const [enableError, setEnableError] = useState(null)
      const [featureError, setFeatureError] = useState(null)
      const [health, setHealth] = useState(null)
      const [healthPhase, setHealthPhase] = useState('idle')
      const [healthError, setHealthError] = useState(null)
      const [githubRepository, setGithubRepository] = useState('')
      const [githubBranch, setGithubBranch] = useState('main')
      const [githubContent, setGithubContent] = useState('source')
      const [githubTrigger, setGithubTrigger] = useState('ask')
      const [githubReleaseZip, setGithubReleaseZip] = useState('')
      const [githubReleaseTag, setGithubReleaseTag] = useState('')
      const [githubToken, setGithubToken] = useState('')
      const [githubPhase, setGithubPhase] = useState('idle')
      const [githubError, setGithubError] = useState(null)
      const [activeSettingsTab, setActiveSettingsTab] = useState('interface')
      const managedSnapshot = useSyncExternalStore(managed.subscribe, managed.snapshot, managed.snapshot)
      const featureSnapshot = useSyncExternalStore(features.subscribe, features.snapshot, features.snapshot)

      const applySnapshot = (value) => {
        if (value === undefined || value === null) return
        setImportRoot(typeof value.importRoot === 'string' ? value.importRoot : '')
        setTokenLimit(String(Number.isFinite(value.tokenLimitPerTurn) ? value.tokenLimitPerTurn : 100000))
        setInitialPersona(typeof value.initialPersona === 'string' ? value.initialPersona : '')
        setDefaultRoot(typeof value.defaultImportRoot === 'string' ? value.defaultImportRoot : '')
        setEffective(typeof value.effectiveImportRoot === 'string' ? value.effectiveImportRoot : '')
        setIncludeDefault(value.includeWorkspaceByDefault !== false)
        setDeletionEnabledState(value.deletionEnabled === true)
        setGithubRepository(typeof value.githubRepository === 'string' ? value.githubRepository : '')
        setGithubBranch(typeof value.githubBranch === 'string' ? value.githubBranch : 'main')
        setGithubContent(['source', 'source+release', 'release'].includes(value.githubContent) ? value.githubContent : 'source')
        setGithubTrigger(['ask', 'auto', 'manual'].includes(value.githubTrigger) ? value.githubTrigger : 'ask')
        setGithubReleaseZip(typeof value.githubReleaseZip === 'string' ? value.githubReleaseZip : '')
        setGithubReleaseTag(typeof value.githubReleaseTag === 'string' ? value.githubReleaseTag : '')
        try {
          window.localStorage.setItem('better-dsh:splash-enabled', value.startupSplashEnabled === false ? '0' : '1')
          window.localStorage.setItem('better-dsh:ui-style-enabled', value.uiStyleEnabled === false ? '0' : '1')
        } catch {
          // Storage may be unavailable in private mode.
        }
        if (features !== undefined) features.set(value)
      }

      useEffect(() => {
        let alive = true
        fetch('api/session-sync/settings')
          .then(response => response.json())
          .then((body) => {
            if (!alive) return
            if (body === null || body.ok !== true) {
              throw new Error((body && body.error && body.error.message) || 'settings unavailable')
            }
            applySnapshot(body.value)
            setLoading(false)
          })
          .catch((error) => {
            if (!alive) return
            setLoading(false)
            setPhase('error')
            setMessage(error instanceof Error ? error.message : String(error))
          })
        return () => { alive = false }
      }, [])

      const requestSettings = async (patch) => {
        const response = await fetch('api/session-sync/settings', {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify(patch),
        })
        const body = await response.json().catch(() => null)
        if (body === null || body.ok !== true) {
          throw new Error((body && body.error && body.error.message) || `HTTP ${response.status}`)
        }
        applySnapshot(body.value)
        if (refreshManaged !== undefined) void refreshManaged()
        return body.value
      }

      const save = async () => {
        setPhase('saving')
        setMessage(null)
        try {
          await requestSettings({ importRoot, includeWorkspaceByDefault: includeDefault })
          setPhase('saved')
        } catch (error) {
          setPhase('error')
          setMessage(error instanceof Error ? error.message : String(error))
        }
      }

      const saveGithub = async () => {
        setGithubPhase('saving')
        setGithubError(null)
        try {
          const patch = { githubTrigger }
          if (githubToken.trim().length > 0) patch.githubToken = githubToken
          await requestSettings(patch)
          setGithubToken('')
          setGithubPhase('saved')
        } catch (error) {
          setGithubError(error instanceof Error ? error.message : String(error))
          setGithubPhase('error')
        }
      }

      const clearGithubToken = async () => {
        setGithubError(null)
        try {
          await requestSettings({ githubTokenClear: true })
          setGithubToken('')
        } catch (error) {
          setGithubError(error instanceof Error ? error.message : String(error))
          setGithubPhase('error')
        }
      }

      const toggleDeletion = async () => {
        if (!deletionEnabled) {
          setEnableAck(false)
          setEnableWord('')
          setEnableError(null)
          setEnableOpen(true)
          return
        }
        setDeletionError(null)
        try {
          await requestSettings({ deletionEnabled: false })
        } catch (error) {
          setDeletionError(error instanceof Error ? error.message : String(error))
        }
      }

      const confirmEnable = async () => {
        setEnableError(null)
        try {
          await requestSettings({ deletionEnabled: true })
          setEnableOpen(false)
        } catch (error) {
          setEnableError(error instanceof Error ? error.message : String(error))
        }
      }

      const runScan = async () => {
        setHealthPhase('running')
        setHealthError(null)
        try {
          const response = await fetch('api/session-sync/health')
          const body = await response.json().catch(() => null)
          if (body === null || body.ok !== true) {
            throw new Error((body && body.error && body.error.message) || `HTTP ${response.status}`)
          }
          setHealth(body.value)
          setHealthPhase('done')
        } catch (error) {
          setHealthPhase('error')
          setHealthError(error instanceof Error ? error.message : String(error))
        }
      }

      const pick = async () => {
        try {
          const path = await pickDirectory()
          if (path) {
            setImportRoot(path)
            setPhase('idle')
          }
        } catch {
          // The chooser is optional; a refusal leaves the typed value in place.
        }
      }

      if (loading) {
        return h('div', { style: pageStyle }, t('settings.loading'))
      }

      const enableReady = enableAck && enableWord.trim() === t('settings.enableWord')

      const toggleFeature = async (key, value) => {
        setFeatureError(null)
        try {
          await requestSettings({ [key]: value })
          if (key === 'uiStyleEnabled' && typeof window !== 'undefined') {
            window.dispatchEvent(new CustomEvent('better-dsh:ui-style', { detail: value }))
          }
        } catch (error) {
          setFeatureError(error instanceof Error ? error.message : String(error))
        }
      }

      const featureRows = [
        { key: 'showManagedBadge', label: t('settings.featureBadge'), hint: t('settings.featureBadgeHint'), value: featureSnapshot.showManagedBadge },
        { key: 'uiStyleEnabled', label: t('settings.featureUiStyle'), hint: t('settings.featureUiStyleHint'), value: featureSnapshot.uiStyleEnabled },
        { key: 'startupSplashEnabled', label: t('settings.featureSplash'), hint: t('settings.featureSplashHint'), value: featureSnapshot.startupSplashEnabled },
        { key: 'computerEnabled', label: t('settings.featureComputer'), hint: t('settings.featureComputerHint'), value: featureSnapshot.computerEnabled },
        { key: 'coexistWithNativeCua', label: t('settings.featureCoexist'), hint: t('settings.featureCoexistHint'), value: featureSnapshot.coexistWithNativeCua },
        { key: 'focusUiOnQuestion', label: t('settings.featureFocus'), hint: t('settings.featureFocusHint'), value: featureSnapshot.focusUiOnQuestion },
      ]

      const featuresCard = h(Card, {
        title: t('settings.cardFeatures'),
        description: t('settings.cardFeaturesHint'),
      },
      ...featureRows.map(row => h('div', {
        key: row.key,
        style: { display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', gap: '12px' },
      },
      h('div', null,
        h('div', { style: labelStyle }, row.label),
        h('p', { style: { ...hintStyle, marginTop: '4px' } }, row.hint),
      ),
      h('button', {
        type: 'button',
        role: 'switch',
        'aria-checked': row.value ? 'true' : 'false',
        style: row.value
          ? { ...secondaryButton, color: 'var(--dsw-alias-brand-primary, #2f6fbf)' }
          : secondaryButton,
        onClick: () => { void toggleFeature(row.key, !row.value) },
      }, row.value ? t('settings.on') : t('settings.off')),
      )),
      h('div', {
        key: 'autonomy-out-of-contract',
        style: { display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', gap: '12px' },
      },
      h('div', null,
        h('div', { style: labelStyle }, t('settings.autonomyOutOfContract')),
        h('p', { style: { ...hintStyle, marginTop: '4px' } }, t('settings.autonomyOutOfContractHint')),
      ),
      h('select', {
        value: featureSnapshot.autonomyOutOfContract === 'allow' || featureSnapshot.autonomyOutOfContract === 'forbid'
          ? featureSnapshot.autonomyOutOfContract
          : 'low-risk',
        style: inputStyle,
        onChange: (event) => { void toggleFeature('autonomyOutOfContract', event.target.value) },
      },
      h('option', { value: 'forbid' }, t('settings.autonomyOutOfContractForbid')),
      h('option', { value: 'low-risk' }, t('settings.autonomyOutOfContractLow')),
      h('option', { value: 'allow' }, t('settings.autonomyOutOfContractAllow')),
      ),
      ),
      h('div', {
        key: 'token-limit-per-turn',
        style: { display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', gap: '12px' },
      },
      h('div', null,
        h('div', { style: labelStyle }, t('settings.tokenLimitPerTurn')),
        h('p', { style: { ...hintStyle, marginTop: '4px' } }, t('settings.tokenLimitPerTurnHint')),
      ),
      h('input', {
        type: 'number',
        min: 0,
        step: 1000,
        value: tokenLimit,
        style: { ...inputStyle, width: '140px' },
        onChange: (event) => { setTokenLimit(event.target.value) },
        onBlur: (event) => {
          const value = Math.floor(Number(event.target.value))
          if (Number.isFinite(value) && value >= 0) {
            void toggleFeature('tokenLimitPerTurn', value)
          } else {
            setTokenLimit(String(featureSnapshot.tokenLimitPerTurn ?? 100000))
          }
        },
        onKeyDown: (event) => {
          if (event.key === 'Enter') event.currentTarget.blur()
        },
      })),
      h('div', {
        key: 'initial-persona-setting',
        style: { display: 'flex', flexDirection: 'column', gap: '8px' },
      },
      h('div', null,
        h('div', { style: labelStyle }, t('settings.initialPersona')),
        h('p', { style: { ...hintStyle, marginTop: '4px' } }, t('settings.initialPersonaHint')),
      ),
      h('textarea', {
        rows: 6,
        value: initialPersona,
        spellCheck: false,
        style: { ...inputStyle, width: '100%', minHeight: '132px', resize: 'vertical', fontFamily: 'inherit', lineHeight: 1.5 },
        onChange: (event) => { setInitialPersona(event.target.value) },
        onBlur: (event) => { void toggleFeature('initialPersona', event.target.value) },
      })),
      h('div', {
        key: 'splash-preview',
        style: { display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', gap: '12px' },
      },
      h('div', null,
        h('div', { style: labelStyle }, t('settings.splashPreview')),
        h('p', { style: { ...hintStyle, marginTop: '4px' } }, t('settings.splashPreviewHint')),
      ),
      h('button', {
        type: 'button',
        style: secondaryButton,
        onClick: () => {
          try {
            sessionStorage.removeItem('better-dsh:splash:shown')
          } catch {
            // Storage may be unavailable in private mode.
          }
          location.reload()
        },
      }, t('settings.splashPreviewAction')),
      ),
      featureError !== null
        ? h('p', { style: errorStyle, role: 'alert' }, t('settings.failed', { message: featureError }))
        : null)

      const githubCard = h(Card, {
        title: t('settings.cardGithub'),
        description: t('settings.cardGithubHint'),
      },
      h('div', { style: fieldBlockStyle },
        h('div', { style: labelStyle }, t('settings.githubTrigger')),
        h('select', {
          value: githubTrigger,
          style: inputStyle,
          onChange: (event) => { setGithubTrigger(event.target.value) },
        },
        h('option', { value: 'ask' }, t('settings.githubTriggerAsk')),
        h('option', { value: 'auto' }, t('settings.githubTriggerAuto')),
        h('option', { value: 'manual' }, t('settings.githubTriggerManual')),
        ),
        h('p', { style: hintStyle }, t('settings.githubTriggerHint')),
      ),
      h('div', { style: fieldBlockStyle },
        h('div', { style: labelStyle }, t('settings.githubToken')),
        h('div', { style: { display: 'flex', gap: '8px', flexWrap: 'wrap', alignItems: 'center' } },
          h('input', {
            type: 'password',
            value: githubToken,
            placeholder: featureSnapshot.githubTokenConfigured
              ? t('settings.githubTokenPlaceholderSet')
              : t('settings.githubTokenPlaceholder'),
            autoComplete: 'off',
            spellCheck: false,
            style: inputStyle,
            onChange: (event) => { setGithubToken(event.target.value) },
          }),
          featureSnapshot.githubTokenConfigured
            ? h('button', { type: 'button', style: secondaryButton, onClick: () => { void clearGithubToken() } }, t('settings.githubClearToken'))
            : null,
        ),
        h('p', { style: hintStyle }, t('settings.githubTokenHint')),
      ),
      h('div', { style: { display: 'flex', gap: '10px', alignItems: 'center', flexWrap: 'wrap' } },
        h('button', {
          type: 'button',
          disabled: githubPhase === 'saving',
          style: githubPhase === 'saving' ? { ...primaryButton, opacity: 0.65 } : primaryButton,
          onClick: () => { void saveGithub() },
        }, githubPhase === 'saving' ? t('settings.githubSaving') : t('settings.githubSave')),
        githubPhase === 'saved'
          ? h('span', { style: { color: 'var(--dsw-alias-state-success-primary, #2e7d32)', fontSize: '12.5px' } }, t('settings.githubSaved'))
          : null,
        githubError !== null
          ? h('span', { style: errorStyle, role: 'alert' }, t('settings.failed', { message: githubError }))
          : null,
      ))

      const importCard = h(Card, {
        title: t('settings.cardIo'),
        description: t('settings.cardIoHint'),
      },
      h('div', { style: fieldBlockStyle },
        h('div', { style: labelStyle }, t('settings.importRoot')),
        h('div', { style: { display: 'flex', gap: '8px', flexWrap: 'wrap', alignItems: 'center' } },
          h('input', {
            type: 'text',
          value: importRoot,
          placeholder: defaultRoot,
          spellCheck: false,
          style: wideInputStyle,
            onChange: (event) => { setImportRoot(event.target.value); setPhase('idle') },
          }),
          pickDirectory !== undefined
            ? h('button', { type: 'button', style: secondaryButton, onClick: pick }, t('settings.pick'))
            : null,
          h('button', {
            type: 'button',
            style: secondaryButton,
            onClick: () => { setImportRoot(''); setPhase('idle') },
          }, t('settings.reset')),
        ),
        h('p', { style: hintStyle }, t('settings.importRootHint', { path: effective || defaultRoot })),
      ),
      h('label', { style: { display: 'flex', gap: '8px', alignItems: 'center' } },
        h('input', {
          type: 'checkbox',
          checked: includeDefault,
          onChange: (event) => { setIncludeDefault(event.target.checked); setPhase('idle') },
        }),
        h('span', null, t('settings.includeDefault')),
      ),
      h('div', { style: { display: 'flex', gap: '10px', alignItems: 'center', flexWrap: 'wrap' } },
        h('button', {
          type: 'button',
          disabled: phase === 'saving',
          style: phase === 'saving' ? { ...primaryButton, opacity: 0.65 } : primaryButton,
          onClick: save,
        }, phase === 'saving' ? t('settings.saving') : t('settings.save')),
        phase === 'saved' ? h('span', { style: { color: 'var(--dsw-alias-state-success-primary, #2e7d32)', fontSize: '12.5px' } }, t('settings.saved')) : null,
        phase === 'error' ? h('span', { style: errorStyle, role: 'alert' }, t('settings.failed', { message: message || t('common.unknown') })) : null,
      ))

      const managedRows = managedSnapshot.sessions.map(session => h('div', {
        key: session.id,
        style: {
          display: 'flex',
          alignItems: 'center',
          gap: '8px',
          padding: '6px 8px',
          border: '1px solid var(--dsw-alias-border-l1, rgba(0, 0, 0, 0.12))',
          borderRadius: '8px',
          background: 'var(--dsw-alias-bg-base, transparent)',
        },
      },
      h('div', { style: { flex: 1, minWidth: 0 } },
        h('div', {
          style: {
            fontSize: '12.5px',
            whiteSpace: 'nowrap',
            overflow: 'hidden',
            textOverflow: 'ellipsis',
          },
        }, session.title || session.id),
        h('div', {
          style: {
            fontSize: '11.5px',
            color: 'var(--dsw-alias-label-secondary, #666666)',
            wordBreak: 'break-all',
          },
        }, session.cwd || session.id),
      ),
      h('button', {
        type: 'button',
        disabled: !managedSnapshot.enabled,
        style: managedSnapshot.enabled
          ? { ...secondaryButton, color: 'var(--dsw-alias-state-error-primary, #c62828)' }
          : { ...secondaryButton, opacity: 0.5 },
        onClick: () => { openDelete({ sessionId: session.id, title: session.title }) },
      }, t('settings.deleteOne')),
      ))

      const deletionCard = h(Card, {
        title: t('settings.cardDeletion'),
        description: t('settings.cardDeletionHint'),
      },
      h('div', { style: { display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', gap: '12px' } },
        h('div', null,
          h('div', { style: labelStyle }, t('settings.deletion')),
          h('p', { style: { ...hintStyle, marginTop: '4px' } }, t('settings.deletionHint')),
        ),
        h('button', {
          type: 'button',
          role: 'switch',
          'aria-checked': deletionEnabled ? 'true' : 'false',
          style: deletionEnabled
            ? { ...secondaryButton, color: 'var(--dsw-alias-state-error-primary, #c62828)' }
            : secondaryButton,
          onClick: toggleDeletion,
        }, deletionEnabled ? t('settings.on') : t('settings.off')),
      ),
      deletionError !== null ? h('p', { style: errorStyle, role: 'alert' }, t('settings.failed', { message: deletionError })) : null,
      h('div', { style: { display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px' } },
        h('div', { style: labelStyle }, t('settings.managedCount', { count: String(managedSnapshot.sessions.length) })),
        managedSnapshot.sessions.length > 0
          ? h('button', {
            type: 'button',
            style: secondaryButton,
            onClick: () => { setManagedOpen(value => !value) },
          }, managedOpen ? t('settings.collapse') : t('settings.expand'))
          : null,
      ),
      managedSnapshot.sessions.length === 0
        ? h('p', { style: hintStyle }, t('settings.managedEmpty'))
        : managedOpen
          ? h('div', { style: { display: 'flex', flexDirection: 'column', gap: '6px' } }, ...managedRows)
          : null)

      const healthCard = h(Card, {
        title: t('settings.cardHealth'),
        description: t('settings.cardHealthHint'),
        action: h('button', {
          type: 'button',
          style: secondaryButton,
          disabled: healthPhase === 'running',
          onClick: runScan,
        }, healthPhase === 'running' ? t('settings.scanning') : t('settings.scan')),
      },
      healthError !== null
        ? h('p', { style: errorStyle, role: 'alert' }, t('settings.healthFailed', { message: healthError }))
        : null,
      health === null
        ? h('p', { style: hintStyle }, t('settings.healthIdle'))
        : h('div', { style: { display: 'flex', flexDirection: 'column', gap: '10px' } },
          h('div', { style: { display: 'flex', gap: '8px', flexWrap: 'wrap' } },
            h('span', { style: chipStyle }, h('span', { style: chipLabelStyle }, t('settings.healthSessions')), h('span', { style: chipValueStyle }, String(health.total))),
            h('span', { style: chipStyle }, h('span', { style: chipLabelStyle }, t('settings.healthSize')), h('span', { style: chipValueStyle }, sizeText(health.totalBytes))),
            h('span', { style: { ...chipStyle, ...(health.corrupt.length > 0 ? { background: 'color-mix(in srgb, var(--dsw-alias-state-error-primary, #c62828) 12%, transparent)' } : {}) } },
              h('span', { style: chipLabelStyle }, t('settings.healthIssues')),
              h('span', { style: { ...chipValueStyle, color: health.corrupt.length > 0 ? 'var(--dsw-alias-state-error-primary, #c62828)' : 'var(--dsw-alias-state-success-primary, #2e7d32)' } }, String(health.corrupt.length))),
          ),
          health.corrupt.length === 0
            ? h('p', { style: hintStyle }, t('settings.healthOk'))
            : h('div', { style: { display: 'flex', flexDirection: 'column', gap: '6px' } },
              ...health.corrupt.map(item => h('div', {
                key: item.id,
                style: {
                  display: 'flex',
                  alignItems: 'center',
                  gap: '8px',
                  padding: '6px 8px',
                  border: '1px solid var(--dsw-alias-border-l1, rgba(0, 0, 0, 0.12))',
                  borderRadius: '8px',
                  background: 'var(--dsw-alias-bg-base, transparent)',
                },
              },
              h('div', { style: { flex: 1, minWidth: 0 } },
                h('div', {
                  style: {
                    fontSize: '12.5px',
                    whiteSpace: 'nowrap',
                    overflow: 'hidden',
                    textOverflow: 'ellipsis',
                  },
                }, item.title || item.id),
                h('div', {
                  style: {
                    fontSize: '11.5px',
                    color: 'var(--dsw-alias-label-secondary, #666666)',
                    wordBreak: 'break-all',
                  },
                }, item.error),
              ),
              h('button', {
                type: 'button',
                disabled: !managedSnapshot.enabled,
                style: managedSnapshot.enabled
                  ? { ...secondaryButton, color: 'var(--dsw-alias-state-error-primary, #c62828)' }
                  : { ...secondaryButton, opacity: 0.5 },
                onClick: () => { openDelete({ sessionId: item.id, title: item.title, onDeleted: runScan }) },
              }, t('settings.deleteOne')),
              )),
            ),
        ))

      const bilibiliCard = h(BilibiliAccountCard, { t })
      const settingsTabs = [
        { id: 'interface', label: t('settings.tabInterface') },
        { id: 'github', label: t('settings.tabGithub') },
        { id: 'sessions', label: t('settings.tabSessions') },
        { id: 'account', label: t('settings.tabAccount') },
      ]
      const tabButtonStyle = (active) => ({
        appearance: 'none',
        border: 'none',
        borderRadius: '6px',
        padding: '6px 10px',
        fontSize: '12.5px',
        fontFamily: 'inherit',
        cursor: 'pointer',
        fontWeight: active ? 600 : 500,
        background: active ? 'var(--dsw-alias-bg-layer-2, rgba(0, 0, 0, 0.06))' : 'transparent',
        color: active ? 'var(--dsw-alias-brand-primary, #2f6fbf)' : 'var(--dsw-alias-label-secondary, #666666)',
      })

      return h('div', { style: pageStyle },
        h('div', null,
          h('h2', { style: { margin: 0, fontSize: '16px', fontWeight: 600 } }, t('settings.heading')),
          h('p', { style: { ...hintStyle, marginTop: '6px' } }, t('settings.description')),
        ),
        h('div', {
          role: 'tablist',
          'aria-label': t('settings.categories'),
          style: {
            display: 'flex',
            gap: '4px',
            flexWrap: 'wrap',
            paddingBottom: '6px',
            borderBottom: '1px solid var(--dsw-alias-border-l1, rgba(0, 0, 0, 0.1))',
          },
        }, ...settingsTabs.map(tab => h('button', {
          key: tab.id,
          type: 'button',
          role: 'tab',
          'aria-selected': activeSettingsTab === tab.id ? 'true' : 'false',
          style: tabButtonStyle(activeSettingsTab === tab.id),
          onClick: () => { setActiveSettingsTab(tab.id) },
        }, tab.label))),
        activeSettingsTab === 'interface' ? featuresCard : null,
        activeSettingsTab === 'github' ? githubCard : null,
        activeSettingsTab === 'sessions'
          ? h(React.Fragment, null, importCard, deletionCard, healthCard)
          : null,
        activeSettingsTab === 'account' ? bilibiliCard : null,
        enableOpen ? h(Dialog, {
          title: t('settings.enableTitle'),
          description: t('settings.enableDesc'),
          busy: false,
          closeLabel: t('dialog.close'),
          onClose: () => setEnableOpen(false),
          footer: [
            h('button', { key: 'cancel', type: 'button', style: secondaryButton, onClick: () => setEnableOpen(false) }, t('dialog.cancel')),
            h('button', {
              key: 'enable',
              type: 'button',
              disabled: !enableReady,
              style: enableReady ? dangerButton : { ...dangerButton, opacity: 0.55, cursor: 'default' },
              onClick: confirmEnable,
            }, t('settings.enable')),
          ],
        }, h('div', { style: bodyStyle },
          h('p', { style: hintStyle }, t('settings.enableWarning')),
          h('label', { style: fieldRowStyle },
            h('input', {
              type: 'checkbox',
              checked: enableAck,
              onChange: (event) => { setEnableAck(event.target.checked) },
            }),
            h('span', null, t('settings.enableCheck')),
          ),
          h('div', { style: fieldBlockStyle },
            h('div', { style: labelStyle }, t('settings.enableType', { word: t('settings.enableWord') })),
            h('input', {
              type: 'text',
              value: enableWord,
              spellCheck: false,
              style: inputStyle,
              onChange: (event) => { setEnableWord(event.target.value) },
            }),
          ),
          enableError !== null
            ? h('p', { style: errorStyle, role: 'alert' }, t('settings.failed', { message: enableError }))
            : null,
        )) : null,
      )
    }

    /**
     * Fallback boot for carriers that do not run the host index transform
     * (Electron may serve the app without tapIndex). Creates the same root and
     * loads the same CSS/JS, so the startup screen appears either way.
     */
    function bootStartupSplash() {
      try {
        if (typeof window === 'undefined' || typeof document === 'undefined') return
        if (!document.body) return
        if (window.__BETTER_DSH_SPLASH_BOOT__) return
        if (document.getElementById('better-dsh-splash')) return
        if (window.__BETTER_DSH_SPLASH_FAILED__ === true) return
        let force = false
        try {
          force = /(?:\?|&)bds-splash=1(?:&|$)/.test(window.location.search)
        } catch {
          force = false
        }
        if (!force) {
          let disabled = window.__BETTER_DSH_SPLASH_ENABLED__ === false
          if (window.__BETTER_DSH_SPLASH_ENABLED__ === undefined) {
            try {
              disabled = window.localStorage.getItem('better-dsh:splash-enabled') === '0'
            } catch {
              disabled = false
            }
          }
          if (disabled) {
            window.__BETTER_DSH_SPLASH_BOOT__ = 'disabled'
            return
          }
        }
        let shown = false
        try {
          shown = window.sessionStorage.getItem('better-dsh:splash:shown') === '1'
        } catch {
          shown = false
        }
        if (shown && !force) {
          window.__BETTER_DSH_SPLASH_BOOT__ = 'client-skip'
          return
        }
        window.__BETTER_DSH_SPLASH_BOOT__ = 'client'
        const root = document.createElement('div')
        root.id = 'better-dsh-splash'
        root.className = 'bds-boot'
        root.style.position = 'fixed'
        root.style.inset = '0'
        root.style.zIndex = '2147483000'
        root.style.background = '#f3efe6'
        document.body.appendChild(root)
        document.documentElement.classList.add('bds-lock')
        document.documentElement.style.overflow = 'hidden'
        document.body.style.overflow = 'hidden'
        let failed = false
        const fail = () => {
          if (failed) return
          failed = true
          try { if (root.parentNode) root.parentNode.removeChild(root) } catch { /* noop */ }
          try { document.documentElement.classList.remove('bds-lock') } catch { /* noop */ }
          try { document.body.style.overflow = '' } catch { /* noop */ }
          window.__BETTER_DSH_SPLASH_FAILED__ = true
        }
        const link = document.createElement('link')
        link.rel = 'stylesheet'
        link.href = '/better-dsh/splash.css'
        link.addEventListener('error', fail)
        ;(document.head || document.documentElement).appendChild(link)
        const script = document.createElement('script')
        script.src = '/better-dsh/splash.js?t=' + Date.now()
        script.async = false
        script.addEventListener('error', fail)
        ;(document.head || document.documentElement).appendChild(script)
        window.setTimeout(() => {
          if (window.__BETTER_DSH_SPLASH_RUNNING__ !== true) fail()
        }, 9000)
      } catch {
        // The fallback must never break the rest of the client half.
      }
    }

    let identityGateCleanup = null

    /** Apply the warm "identity gate" palette to the whole Harness shell. */
    function applyStartupPalette(ctx, enabled = true) {
      if (identityGateCleanup !== null) {
        try { identityGateCleanup() } catch { /* noop */ }
        identityGateCleanup = null
      }
      if (enabled === false) return
      const light = {
        '--dsw-alias-bg-base': '#f3efe6',
        '--dsw-alias-bg-layer-1': '#fbf7ef',
        '--dsw-alias-bg-layer-2': '#ece3d2',
        '--dsw-alias-bg-overlay': '#fffdf8',
        '--dsw-alias-border-l1': '#d8cbb4',
        '--dsw-alias-border-l2': '#bfae92',
        '--dsw-alias-brand-primary': '#ff7500',
        '--dsw-alias-label-primary': '#171717',
        '--dsw-alias-label-secondary': '#6f6457',
        '--dsw-alias-state-error-primary': '#b23a32',
        '--dsw-alias-state-idle-primary': '#8a7f70',
        '--dsw-alias-state-success-primary': '#5f7d5a',
        '--dsw-alias-state-warn-primary': '#b07300',
        '--dsw-specific-sidebar-fill': '#e9dfcd',
      }
      const dark = {
        '--dsw-alias-bg-base': '#17120a',
        '--dsw-alias-bg-layer-1': '#21190e',
        '--dsw-alias-bg-layer-2': '#2b2113',
        '--dsw-alias-bg-overlay': '#251c10',
        '--dsw-alias-border-l1': '#3d3120',
        '--dsw-alias-border-l2': '#57452c',
        '--dsw-alias-brand-primary': '#ffb000',
        '--dsw-alias-label-primary': '#f6e7c8',
        '--dsw-alias-label-secondary': '#b8a480',
        '--dsw-alias-state-error-primary': '#ff6b5e',
        '--dsw-alias-state-idle-primary': '#a08a6a',
        '--dsw-alias-state-success-primary': '#8fce7a',
        '--dsw-alias-state-warn-primary': '#ffc857',
        '--dsw-specific-sidebar-fill': '#1c150c',
      }
      const tokens = {}
      for (const name of Object.keys(light)) tokens[name] = { light: light[name], dark: dark[name] }

      let tokenCleanup = null
      try {
        const theme = typeof ctx.get === 'function' ? ctx.get('theme') : undefined
        if (theme !== undefined && theme !== null && typeof theme.overrideTokens === 'function') {
          const result = theme.overrideTokens('better-dsh.identity-gate', tokens)
          if (typeof result === 'function') tokenCleanup = result
          else if (result && typeof result.dispose === 'function') tokenCleanup = () => result.dispose()
        }
      } catch (error) {
        ctx.logger?.warn?.('session-sync: theme token override failed', error)
      }

      let style = null
      try {
        if (typeof document === 'undefined') return
        const id = 'better-dsh-identity-gate-style'
        document.getElementById(id)?.remove()
        style = document.createElement('style')
        style.id = id
        style.dataset.betterDsh = 'identity-gate'
        style.textContent = [
          'html, body { background-color: var(--dsw-alias-bg-base) !important; color: var(--dsw-alias-label-primary) !important; }',
          '::selection { background: rgba(255, 117, 0, 0.28); color: #171717; }',
        ].join('\n')
        ;(document.head || document.documentElement).appendChild(style)
      } catch (error) {
        ctx.logger?.warn?.('session-sync: theme css failed', error)
      }
      identityGateCleanup = () => {
        try { if (typeof tokenCleanup === 'function') tokenCleanup() } catch { /* noop */ }
        try { if (style !== null) style.remove() } catch { /* noop */ }
      }
    }

    return {
      inject: ['slots', 'locale', 'sessions', 'contextMenus'],

      apply(ctx) {
        bootStartupSplash()
        let styleEnabled = true
        if (typeof window !== 'undefined') {
          if (window.__BETTER_DSH_UI_STYLE_ENABLED__ === false) {
            styleEnabled = false
          } else if (window.__BETTER_DSH_UI_STYLE_ENABLED__ === undefined) {
            try {
              styleEnabled = window.localStorage.getItem('better-dsh:ui-style-enabled') !== '0'
            } catch {
              styleEnabled = true
            }
          }
        }
        applyStartupPalette(ctx, styleEnabled)
        if (typeof window !== 'undefined') {
          const onIdentityGate = (event) => {
            applyStartupPalette(ctx, event !== null && event !== undefined ? event.detail !== false : false)
          }
          window.addEventListener('better-dsh:ui-style', onIdentityGate)
          ctx.effect(() => () => {
            window.removeEventListener('better-dsh:ui-style', onIdentityGate)
            if (identityGateCleanup !== null) {
              try { identityGateCleanup() } catch { /* noop */ }
              identityGateCleanup = null
            }
          }, 'better-dsh: identity gate cleanup')
        } else {
          ctx.effect(() => () => {
            if (identityGateCleanup !== null) {
              try { identityGateCleanup() } catch { /* noop */ }
              identityGateCleanup = null
            }
          }, 'better-dsh: identity gate cleanup')
        }
        let t = fallbackTranslate
        try {
          if (typeof ctx.locale.register === 'function') {
            ctx.effect(() => ctx.locale.register(NS, DICTS), 'session-sync: dictionaries')
          }
          if (typeof ctx.locale.bind === 'function') {
            t = ctx.locale.bind(NS)
          }
        } catch (error) {
          ctx.logger?.warn?.('session-sync: locale registration failed', error)
        }

        const store = createStore()
        const refresh = () => {
          const sessions = ctx.sessions
          if (sessions === undefined || sessions === null || typeof sessions.refresh !== 'function') {
            return Promise.resolve()
          }
          return Promise.resolve(sessions.refresh()).catch((error) => {
            ctx.logger?.warn?.('session-sync: session list refresh failed', error)
          })
        }

        const managed = createManagedStore()
        const features = createFeatureStore()
        const refreshFeatures = async () => {
          try {
            const response = await fetch('api/session-sync/settings')
            const body = await response.json()
            if (body !== null && body.ok === true) {
              features.set(body.value)
              try {
                window.localStorage.setItem('better-dsh:splash-enabled', body.value.startupSplashEnabled === false ? '0' : '1')
                window.localStorage.setItem('better-dsh:ui-style-enabled', body.value.uiStyleEnabled === false ? '0' : '1')
              } catch {
                // Storage may be unavailable in private mode.
              }
              if (typeof window !== 'undefined' && body.value !== null && typeof body.value.uiStyleEnabled === 'boolean') {
                window.dispatchEvent(new CustomEvent('better-dsh:ui-style', { detail: body.value.uiStyleEnabled }))
              }
            }
          } catch (error) {
            ctx.logger?.warn?.('session-sync: feature settings read failed', error)
          }
        }
        void refreshFeatures()
        const refreshManaged = async () => {
          try {
            const response = await fetch('api/session-sync/managed')
            const body = await response.json()
            if (body !== null && body.ok === true) managed.set(body.value)
          } catch (error) {
            ctx.logger?.warn?.('session-sync: managed sessions read failed', error)
          }
        }
        void refreshManaged()

        ctx.slots.inject('contextMenu.icon', function* () {
          if (IconRightUp !== undefined) {
            yield ctx.slots.register({ name: 'contextMenu.icon', key: 'session-sync.export' }, IconRightUp)
          }
          if (IconTrash !== undefined) {
            yield ctx.slots.register({ name: 'contextMenu.icon', key: 'session-sync.delete' }, IconTrash)
          }
        })

        ctx.effect(() => ctx.contextMenus.register({
          id: 'session-sync.actions',
          target: 'session',
          order: 500,
          observe: () => [managed, ctx.locale],
          resolve: ({ sessionId, displayTitle }) => {
            const actions = [{
              id: 'session-sync.export',
              label: t('export.menu'),
              ...(IconRightUp !== undefined ? { icon: { key: 'session-sync.export' } } : {}),
              run: () => { store.openExport({ sessionId, title: displayTitle }) },
            }]
            const snapshot = managed.getSnapshot()
            if (snapshot.enabled && snapshot.ids.has(String(sessionId))) {
              actions.push({
                id: 'session-sync.delete',
                label: t('delete.action'),
                ...(IconTrash !== undefined ? { icon: { key: 'session-sync.delete' } } : {}),
                danger: true,
                run: () => { store.openDelete({ sessionId: String(sessionId), title: displayTitle }) },
              })
            }
            return actions
          },
        }), 'session-sync: session menu actions')

        const ImportAction = (props) => {
          const { children } = props
          const icon = h('svg', {
            width: 14,
            height: 14,
            viewBox: '0 0 16 16',
            fill: 'none',
            'aria-hidden': 'true',
            style: { flex: '0 0 auto' },
          },
          h('path', { d: 'M8 2v7', stroke: 'currentColor', strokeWidth: 1.6, strokeLinecap: 'round' }),
          h('path', { d: 'M5 6.5 8 9.5l3-3', stroke: 'currentColor', strokeWidth: 1.6, strokeLinecap: 'round', strokeLinejoin: 'round' }),
          h('path', { d: 'M3 13h10', stroke: 'currentColor', strokeWidth: 1.6, strokeLinecap: 'round' }))
          return h(React.Fragment, null,
            children,
            h('button', {
              type: 'button',
              title: t('import.open'),
              'aria-label': t('import.open'),
              onClick: () => { store.openImport() },
              onMouseDown: (event) => { event.preventDefault() },
              style: {
                display: 'inline-flex',
                alignItems: 'center',
                justifyContent: 'center',
                width: '24px',
                height: '24px',
                padding: 0,
                marginLeft: '4px',
                border: 'none',
                background: 'transparent',
                color: 'var(--dsw-alias-label-secondary, #555555)',
                fontFamily: 'inherit',
                cursor: 'pointer',
                flex: '0 0 auto',
              },
            }, icon),
          )
        }

        ctx.slots.inject('sidebar.session.action', () => ctx.slots.register({
          name: 'sidebar.session.action',
          id: 'session-sync.import',
        }, ImportAction))

        const managedIcon = h('svg', {
          width: 12,
          height: 12,
          viewBox: '0 0 16 16',
          fill: 'none',
          'aria-hidden': 'true',
          style: { flex: '0 0 auto' },
        },
        h('path', { d: 'M3.5 8a4.5 4.5 0 0 1 7.7-3.2', stroke: 'currentColor', strokeWidth: 1.4, strokeLinecap: 'round' }),
        h('path', { d: 'M12.5 8a4.5 4.5 0 0 1-7.7 3.2', stroke: 'currentColor', strokeWidth: 1.4, strokeLinecap: 'round' }),
        h('path', { d: 'M11.5 2.8v2.5H9', stroke: 'currentColor', strokeWidth: 1.4, strokeLinecap: 'round', strokeLinejoin: 'round' }),
        h('path', { d: 'M4.5 13.2v-2.5H7', stroke: 'currentColor', strokeWidth: 1.4, strokeLinecap: 'round', strokeLinejoin: 'round' }))

        const ManagedBadge = (props) => {
          const { sessionId } = props
          const flags = useSyncExternalStore(features.subscribe, features.snapshot, features.snapshot)
          const snapshot = useSyncExternalStore(managed.subscribe, managed.snapshot, managed.snapshot)
          if (!flags.showManagedBadge || !snapshot.ids.has(String(sessionId))) return null
          return h('span', {
            title: t('badge.managed'),
            'aria-label': t('badge.managed'),
            style: { display: 'inline-flex', alignItems: 'center', color: 'var(--dsw-alias-label-secondary, #777777)' },
          }, managedIcon)
        }

        ctx.slots.inject('sidebar.session.row.trailing', () => ctx.slots.register({
          name: 'sidebar.session.row.trailing',
          id: 'better-dsh.managed',
          order: 300,
        }, ManagedBadge))

        const sidebarRightTabs = typeof ctx.get === 'function' ? ctx.get('sidebarRightTabs') : undefined
        if (sidebarRightTabs !== undefined && typeof sidebarRightTabs.register === 'function') {
          try {
            ctx.effect(() => sidebarRightTabs.register({
              id: GROUP_TAB_ID,
              kind: GROUP_TAB_KIND,
              priority: 'builtin',
              title: () => t('groups.tabTitle'),
            }), 'better-dsh: multi-session groups tab type')
          } catch (error) {
            ctx.logger?.warn?.('better-dsh: group tab type registration failed', error)
          }
        }
        const safeGroupInject = (name, factory) => {
          try {
            ctx.slots.inject(name, factory)
          } catch (error) {
            ctx.logger?.warn?.(`better-dsh: group slot ${name} registration failed`, error)
          }
        }
        safeGroupInject('sidebar.right.pane.tab', () => ctx.slots.register({
          name: 'sidebar.right.pane.tab',
          key: GROUP_TAB_ID,
          locale: NS,
        }, (props) => h(GroupPanelTab, { sessionId: props.sessionId, t })))
        safeGroupInject('sidebar.right.pane.tab.title', () => ctx.slots.register({
          name: 'sidebar.right.pane.tab.title',
          key: GROUP_TAB_ID,
          locale: NS,
        }, () => h('span', null, t('groups.tabTitle'))))

        const GroupRowAction = (props) => {
          const { sessionId } = props
          return h('button', {
            type: 'button',
            title: t('groups.rowAction'),
            'aria-label': t('groups.rowAction'),
            onClick: () => {
              const sidebarRight = typeof ctx.get === 'function' ? ctx.get('sidebarRight') : undefined
              if (sidebarRight !== undefined && typeof sidebarRight.openTab === 'function') {
                sidebarRight.openTab(GROUP_TAB_KIND, { params: { sessionId } })
              }
            },
            style: {
              display: 'inline-flex',
              alignItems: 'center',
              justifyContent: 'center',
              width: '24px',
              height: '24px',
              padding: 0,
              border: 'none',
              background: 'transparent',
              color: 'var(--dsw-alias-label-secondary, #777777)',
              cursor: 'pointer',
              flex: '0 0 auto',
            },
          }, h('svg', {
            width: 14,
            height: 14,
            viewBox: '0 0 16 16',
            fill: 'none',
            'aria-hidden': 'true',
          },
          h('circle', { cx: 5, cy: 5, r: 2, stroke: 'currentColor', strokeWidth: 1.3 }),
          h('circle', { cx: 11, cy: 5, r: 2, stroke: 'currentColor', strokeWidth: 1.3 }),
          h('path', { d: 'M2 13c0-2 1.4-3.3 3-3.3S8 11 8 13M8 13c0-2 1.4-3.3 3-3.3s3 1.3 3 3.3', stroke: 'currentColor', strokeWidth: 1.3, strokeLinecap: 'round' })))
        }
        safeGroupInject('sidebar.workspaces.session.row.action', () => ctx.slots.register({
          name: 'sidebar.workspaces.session.row.action',
          id: 'better-dsh.groups',
          order: 40,
        }, GroupRowAction))

        ctx.slots.inject('shell.overlay', () => ctx.slots.register({
          name: 'shell.overlay',
          id: 'session-sync.overlay',
        }, () => {
          const uiWorkspace = ctx.get('uiWorkspace')
          const pickDirectory = uiWorkspace !== undefined && uiWorkspace !== null
            && typeof uiWorkspace.pickDirectory === 'function'
            ? () => uiWorkspace.pickDirectory()
            : undefined
          return h(Overlay, { store, t, refresh, refreshManaged, pickDirectory })
        }))

        ctx.slots.inject('shell.overlay', () => ctx.slots.register({
          name: 'shell.overlay',
          id: 'better-dsh.session-fx',
          order: 320,
        }, SessionFxOverlay))

        ctx.slots.inject('conversation.chat.turnTail', () => ctx.slots.register({
          name: 'conversation.chat.turnTail',
          id: 'better-dsh.undo-anchor',
          order: 10000,
          inject: sessionId => ({ sessionId }),
        }, UndoSessionAnchor))

        ctx.slots.inject('shell.overlay', () => ctx.slots.register({
          name: 'shell.overlay',
          id: 'better-dsh.undo-button',
          order: 330,
        }, () => h(UndoButtonInjector, { ctx })))

        const uiWorkspace = ctx.get('uiWorkspace')
        const pickDirectory = uiWorkspace !== undefined && uiWorkspace !== null
          && typeof uiWorkspace.pickDirectory === 'function'
          ? () => uiWorkspace.pickDirectory()
          : undefined
        ctx.slots.inject('settings.section', () => ctx.slots.register({
          name: 'settings.section',
          id: 'better-dsh',
          order: 30,
          label: () => t('settings.title'),
        }, () => h(SectionBoundary, null, h(SettingsSection, {
          t,
          pickDirectory,
          refreshManaged,
          managed,
          features,
          openDelete: (target) => { store.openDelete(target) },
        }))))
      },
    }
  },
})
