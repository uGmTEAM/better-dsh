# QQ 操作逻辑

只记录“怎么操作”，不记录账号、密码、Cookie 或聊天内容。

## 先询问

发送消息、加好友、退群、删除等有外部副作用的操作，只有在用户明确给出**目标对象**和**内容/动作**时才执行；目标或内容不明确时先询问。发送前核对当前聊天标题。

询问用户前先调用 `computer_stop`，释放鼠标/输入占用，再提问；不要捕获着鼠标等用户回答。

## 定位群/会话

1. 激活 QQ 窗口；确认当前前台是 QQ，而不是浏览器地址栏。
2. 优先在左侧最近会话列表直接找目标群/联系人，点击整行。
3. 找不到时用顶部搜索框：
   - 只输入目标名称中的 **ASCII 前缀**（如 `uGmTEAM`），不要直接键入中文/日文；当前环境中文输入到 QQ 搜索框可能乱码。
   - 在搜索结果中核对完整名称后再点击。
4. 打开后核对聊天头部标题和成员数，不要凭头像/预览直接发送。

## 发送群文本

1. 点击输入区：工具栏下方的文本区域，不要点工具栏里的附件、图片、语音等按钮。
2. 输入纯文本；发送前检查输入框内容。
3. 按 Enter 发送。
4. 验证：消息出现在右侧气泡，左侧会话预览同步更新，输入框清空。
5. 有效片段由 `app_operation_record` 自动记录到本文件，旧版本保存在 `.history/`；只有 AI 不确定是否该记录时才询问，不需要常规确认。

优先路径：目标群已在最近会话时，直接点行并从第 1 步开始，不搜索、不重复截图；需要询问用户时先 `computer_stop` 释放鼠标。

## 已知坑

- 点击输入区时偏上会打开“请选择文件”对话框；关闭后再点工具栏下方。
- 搜索框输入中日文可能乱码；用 ASCII 前缀或最近会话行。
- 脚本化时先 `AppActivate('QQ')` / `SetForegroundWindow`，避免把文字打进浏览器。

<!-- app-operation: _______ -->
## 发送按钮观察框
- recorded: 2026-12-19T07:53:22.509Z
- confidence: high
- summary: QQ 群聊输入区右下角发送按钮；窗口锚点模式：x/y 相对窗口 DWM 外框，移动窗口不需要识图，mode=position 更新绝对坐标；窗口大小变化时用模板识图重定位。
- steps:
```json
[
  {
    "action": "observer_box_add",
    "name": "发送",
    "x": 800,
    "y": 787,
    "width": 90,
    "height": 37,
    "template": "C:\\Users\\Administrator\\Documents\\deepseek-harness\\imports\\imported-20261212-102258-ec85cd91-6060\\session-sync\\app-operations\\templates\\qq-send-button.png",
    "window": {
      "hwnd": 66602,
      "process": "QQ",
      "space": "window",
      "resize": "vision",
      "hide_when_minimized": true
    },
    "auto_relocate": true,
    "threshold": 0.85
  }
]
```
