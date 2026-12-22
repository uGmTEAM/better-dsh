# KARDS 操作方法

> 规则、卡牌和卡组说明见 [notes.md](notes.md)。

<!-- ai-ops:v1 -->
```json
{
  "game": "KARDS",
  "read_this_first": true,
  "window": {
    "reference_size": [
      1282,
      752
    ],
    "coordinates": "window-relative",
    "window_origin_changes": true,
    "use_templates_for_buttons": true
  },
  "input": {
    "auto_move_settle_ms": 500,
    "auto_action_settle_ms": 500,
    "do_not_add_wait_for_input": true
  },
  "board": {
    "lines": [
      "enemy_support",
      "frontline",
      "own_support"
    ],
    "max_target_positions_per_line": 9,
    "unit_positions_dynamic": true,
    "position_rule": "Units shift whenever units are added/removed. Never reuse a unit's coordinates from an earlier turn. Re-locate every turn from the current screenshot/HQ and target only a currently visible unit or HQ."
  },
  "position_model": {
    "targets_per_line": 9,
    "layout": "centered compact group; odd/even centered slots",
    "occupied_slots_by_count": {
      "1": [
        5
      ],
      "2": [
        4,
        6
      ],
      "3": [
        3,
        5,
        7
      ],
      "4": [
        2,
        4,
        6,
        8
      ],
      "5": [
        1,
        3,
        5,
        7,
        9
      ]
    },
    "slot_spacing": "equidistant; x_i = line_center + (i-5) * step; calibrate center and step per line",
    "on_death": "survivors squeeze toward the center and re-form the pattern for the new count; remaining units usually shift 1-3 target positions",
    "new_deploy": "a newly deployed unit may be placed at any target position",
    "summon": {
      "enemy": "leftmost target position",
      "friendly": "rightmost target position"
    },
    "special": "card text/effects may override the default placement and shift rules",
    "simulation": "keep an ordered unit list per line; on death recompute centered positions; on friendly deploy set the chosen position; on summon use the left/right rule; one screenshot per turn to verify, not per action",
    "calibration": {
      "window": "1282x752",
      "center_x": 714.5,
      "step": 71.5,
      "slot_x": [
        428.5,
        500,
        571.5,
        643,
        714.5,
        786,
        857.5,
        929,
        1000.5
      ],
      "line_y": {
        "own_support": 560,
        "front": null,
        "enemy_support": null
      },
      "status": "own support x validated; death recenter observed; front/enemy line y still to calibrate"
    }
  },
  "tracker": {
    "type": "game-internal history/log",
    "use": "Optional auxiliary only; not required for now."
  },
  "turn_detection": {
    "phrase": "友方回合",
    "region": "screen center",
    "tool": "screen_text_watch",
    "policy": "After ending a turn, watch the center for the '友方回合' banner with screen_text_watch; if it is not seen, re-check periodically. Do not use a full screenshot solely to detect the turn."
  },
  "hand": {
    "limit": 9,
    "overdraw_burns": true,
    "avoid_full_hand": true,
    "prefer_playing_more_cards": true,
    "spend_kredits": true,
    "hand_positions_dynamic": true
  },
  "unit_rules": {
    "actions_per_turn": "one action per unit; moving consumes that action",
    "tank": "tanks may move and attack in the same turn",
    "infantry": "infantry cannot move and attack in the same turn",
    "ground_attack": "a ground unit must be in the own front line to attack enemy HQ; from support it can attack the enemy front line"
  },
  "turn_loop": [
    "read_state_once",
    "hover_unknown_cards",
    "plan_with_explicit_targets",
    "execute_in_one_batch",
    "verify_once",
    "end_turn"
  ],
  "image_policy": {
    "prefer_single_screenshot_per_turn": true,
    "do_not_screenshot_after_every_action": true,
    "hover_unknown_cards": true,
    "use_current_target_positions": true,
    "no_extra_screenshot_for_summons": true,
    "extra_screenshot_only_when_enemy_deploys_unknown_position": true,
    "check_enemy_orders_with_tracker": false
  },
  "procedures": {
    "deploy_unit": "Drag the hand card to the own support line lower area; dropping too high returns it.",
    "deploy_targeted_unit": "Drag the unit to own support first; after landing, immediately drag to the target unit. Do not wait for an arrow: it is only a hint that targeting is required. Then wait for resolution.",
    "attack": "Drag the own unit to the current enemy unit/HQ; positions may shift between turns; the attack resolves immediately.",
    "targeted_order": "Play the order or choose its branch, then immediately drag to the target unit; do not wait for an arrow and do not click targets for now. Red-dawn's '来自人民' branch needs no target.",
    "end_turn": "Click the end-turn button once (the helper waits 500 ms before and after the click), wait 100 ms, then click it once again; do not wait for visual verification."
  },
  "deck": {
    "name": "实验",
    "major": "soviet",
    "ally": "japan",
    "hq": "斯大林格勒"
  },
  "pitfalls": [
    "Do not use yesterday's unit coordinates; units move when the line composition changes.",
    "There may be up to 9 target positions per line; target the current card center.",
    "Do not hold cards: a full hand (9) burns draws.",
    "Do not waste Kredits: play more units/orders when safe and use leftover Kredits.",
    "Do not guess hand positions: hover the exact card before dragging.",
    "Do not stop at the end of a turn; continue until the match ends unless Ctrl+E stops the session."
  ],
  "card_face_reading": {
    "required": true,
    "applies_to_all_cards": true,
    "scope": "All KARDS cards, including opponent, generated, summoned and unknown cards; the 14 cards below are only the current baseline.",
    "rules": [
      "Read the full card text, cost, type, attack/defense and keywords; do not infer from name, art, position or memory.",
      "Resolve controller and owner: friendly = the controller side, enemy = the opponent side; friendly HQ = own HQ, enemy HQ = opponent HQ.",
      "Never swap friendly-HQ damage with enemy-HQ damage. Preserve whether the text says friendly HQ, enemy HQ, a unit, or the owner.",
      "Identify the target and timing: no target, one unit, all, random, adjacent, deployed, deathrattle, turn start, damaged, targeted by an enemy effect, choice.",
      "Identify costs and results: deployment cost, operation cost, attack, defense, damage, destruction, suppression, conversion, summon, draw.",
      "Preserve exact numbers and comparisons: greater than 10 is not the same as not greater than 10; +1/+1 is not +attack only.",
      "For unknown or opponent cards: hover/enlarge, read the full text; use OCR/template if needed; if still unreadable or ambiguous, mark it and ask the user instead of guessing.",
      "Before using a card, decide: can I pay, is there a valid target, is now the right timing, what are the side effects, and does it combo with my board?"
    ],
    "existing_deck_summary": "Within the current 14-card deck there is no effect that directly damages the enemy HQ; every HQ-damage effect targets the FRIENDLY HQ. Damage to the enemy HQ comes only from unit attacks."
  },
  "targeting": {
    "arrow_is_only_a_hint": true,
    "do_not_wait_for_arrow": true,
    "methods": ["drag to the target unit and release"],
    "click_target": "Do not use direct click for now; wait for future deck-building training. Deployment-target and double-target are the only cases that keep an arrow after releasing the mouse.",
    "persistent_arrow_without_mouse": ["deployment-target", "double-target"],
    "deploy_then_target": ["infantry-52"],
    "order_targets": ["bloody-sickle", "red-dawn (damage branch only)", "victory-banner"],
    "triggered_when_targeted": ["infantry-75"],
    "no_play_target": ["abcd-enclosure", "engineer-329", "t-80", "asahi-regiment", "infantry-456", "su-76m", "guard-216", "su-85", "guard-34"],
    "victory_banner": "If the chosen target is an enemy unit, all enemy units convert into that unit; if friendly, all friendly units convert into that unit. Owner/range is still tentative.",
    "rule": "The arrow/highlight is only a hint that a target is required; do not wait for it. After deploying/playing a card, immediately drag to the target and continue the batch. Do not click targets for now. If the target-selection state is still pending, finish it before other actions or ending the turn."
  }
}
```

## 0. AI 快速执行清单

1. 每个己方回合开始时看一次当前画面，读 HQ、指挥点、手牌、三个阵线。
2. 悬停未知牌和不确定的手牌；**每次拖动前先悬停确认牌名**，不要按上一回合的位置。
3. 单位增减会改变位置：每条阵线按最多 9 个目标位处理，目标必须来自当前画面。
4. 牌满 9 张会爆牌；优先多出牌、尽量把费用打满，不要囤牌。
5. 每回合先定计划，再批量执行；只在回合边界和关键结算后看一次图。
6. 指向操作：单位先部署，部署后直接用拖拽指向目标；不要等待箭头出现（箭头只是提示需要指向）。指令出牌或选择分支后同样用拖拽；攻击是把己方单位拖到当前敌方目标。
7. 回合结束不等于对局结束；除非用户按 Ctrl+E，否则继续打到结算画面。

## 0.3 指向操作与箭头状态（如何做）

- **箭头只是“需要指向”的提示，不是等待条件**。不要等箭头出现后才行动，也不要为了看箭头而停顿；部署/出牌后直接连续拖拽到目标。
- **当前所有目标选择统一只用拖拽**：把指针或当前牌拖到合法目标单位后松开；**不要使用直接点击目标**。直接点击的操作等用户以后组好卡组再教。
- 观察到的区别：只有**部署指向**和**双指向**（未来需要连续选择两个目标的牌）在松开鼠标后仍会保留箭头；其余目标选择只会考虑拖拽。当前 14 张中没有双指向牌。
- **部署时指向（例子：步兵第 52 团）**：
  1. 从手牌把 52 团拖到己方支援线底部，让它先落位；
  2. **不需要等箭头**，直接拖拽到目标单位，完成部署效果的指向；
  3. 结算“目标单位与己方 HQ 各受 2 点伤害”。
  - 只把 52 团放下而不完成第二次目标选择，部署效果不会完整结算；如果游戏仍停在目标选择状态，说明目标尚未选完。
- **指令指向**：`血红镰刀`、`赤色黎明`（伤害分支）、`胜利旗帜` 出牌/选择分支后，直接拖拽到目标；`赤色黎明` 选择生成“来自人民”的分支时不需要目标。
- **触发式指向**：`步兵第 75 团` 的“被敌方效果指向时”不是自己出牌时选目标，而是敌方选择它作为目标时触发。
- **攻击**：把己方场上单位拖到当前敌方单位/HQ；攻击立即结算，不需要再点一次确认。
- **无出牌目标**：`ABCD 包围网`、`工兵第 329 营`、`T-80`、`旭兵团`、`步兵第 456 团`、`SU-76M`、`近卫步兵第 216 团`、`SU-85`、`近卫步兵第 34 团` 不需要选目标。
- 如果游戏仍显示箭头/目标高亮/卡牌悬空等待，表示当前指向还没完成；先拖拽完成/取消它，再进行其他操作或结束回合。

## 12. AI 识别与操作要点（供插件使用）

- 每回合先读：HQ、指挥点/上限、手牌、己方支援线、前线、敌方支援线。
- 卡牌无名字或卡图被遮挡时：用点数/花色/费用/边框 → 卡图模板 → 名字 OCR → 槽位/牌库上下文；候选不唯一就询问，不猜牌。
- 每个手牌/场上槽位可用窗口锚点观察框；窗口移动不需要识别。
- 等待胜利/失败/确认等画面文字时用 `screen_text_watch` 或 `self_service_wait{watch_text}`。
- 不要把卡图、账号信息或聊天内容写入公开仓库/release。
- 当场上/手上卡牌费用图标为黄色时，意味着你的费用足够使用此卡牌。
- 一回合只有 60 秒（特殊模式 30 秒），请确保单次能尽量多地执行步骤。
- 将鼠标放在卡牌位置可查看卡牌细节（包括描述、词条等）。
- 操作卡牌的方式均为拖动：
  - 反制/指令：向上拖动一段距离然后松手（指令如果有指向则需要拖动到想要指向的目标处）；
  - 单位：拖动到想要放置的位置，且只能放在友方支援阵线目标相邻处；
  - 场上单位：指向单位到未被占领的前线会花费行动花费并移至前线；若指向敌方目标则会花费行动花费并攻击该目标。

## 15. 操作要求（通用）

- 主菜单选择训练模式；确认用户指定的卡组（实验或日法压制），点击右下“开始”；加载后不换牌就点底部“确认”。
- 悬停未知单位/手牌约 0.8–1 秒读取卡牌详情；手牌位置会随抽牌/悬停变化，拖动前先确认牌名。
- 单位卡部署到己方支援线底部；落点太高会弹回手牌。单位增减后必须按当前画面重新定位。
- 带部署指向效果的单位：先让单位落到支援线；落位后直接拖拽到目标单位完成指向，不需要等箭头，也不要直接点击目标。指令出牌/选择分支后同样拖拽到目标。
- 攻击：把己方当前单位拖到当前敌方目标；该操作立即结算。
- 结束回合：按钮为橙色时，点一次 → 等 100ms → 再点一次；输入助手已有 500ms 落点等待，不需要再为点击成功做额外验证。
- 手牌 9 张会爆牌；尽量每回合出牌并把指挥点打到接近 0。
- 屏幕中央出现“友方回合”时表示己方回合；没检测到就隔一段时间再检测。

## 16. 日法压制关键操作

- D4Y 回收循环：3K 部署 D4Y 触发压制 → 0K `出动` 把己方 D4Y 撤退回手 → 再花 3K 部署；或 1K `穿云破雾` 击杀己方 1 防 D4Y → 获得 1/1 复制（费用至多3）→ 再部署，重复触发压制。
- `逼迫投降` 最好接在已有多名被压制敌人之后，延长整片压制。
- 压制持续到所有者下一个回合结束；若在自己回合被压制，会缺当前和下一个回合；若在对手回合被压制，只缺下一个回合。
- `海军行动`/`枪林弹雨`/`巡洋舰侦察机` 等指令按卡面用拖拽指向目标；不用等箭头，不点击目标。
- `妥协`：低血/对快攻选抽1+己方 HQ+3；需要资源且能承受对手抽牌时选双方各抽2。
- `最后一搏` 会失去 6 个槽，之后 9K/10K/12K 牌可能无法使用；如还需要 `至死方休`/高级研发，先打那些。
- `帝国研发`：短路线先拿 `气球炸弹`；中期可转 `氧气鱼雷`；`7075铝`、`皇国二号兵器` 属超后期。
- 预报：先选蓝天/薄雾/狂风，再选天气牌；下回合入手。天气牌有 9 个名称、每个 3 形态，共 27 形态；目前只有每个名称 1 形态的资料。
