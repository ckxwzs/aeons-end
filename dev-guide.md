# 开发者指南

这是规则与数据开发的主要入口。先读 [README.md](README.md) 了解项目范围，再读 [重要规则与裁定](game-rulings.md) 确认易错规则；改动前按工作内容再读本指南或 [UI 开发指南](ui/ui-guide.md)。项目当前所处阶段、待办缺口与验证闸门见 [项目总流程与路线图](PROJECT_ROADMAP.md)。

更新时间：2026-12-18

## 先记住这些

1. `aeons-end-engine/` 是共享的纯 TypeScript 规则引擎；它原地修改一个 `GameState`。
2. `aeons-end-ui/` 通过 `@engine` 使用引擎。Vue 组件只显示状态、收集输入和调用引擎，不复制游戏规则。
3. 卡牌与角色用类型化数据描述效果；遇到玩家选择时由引擎创建可保存、可恢复的决策状态。
4. 优先组合已有规则、决策和 UI 组件。确有新规则时，添加可复用的通用类型，不要在公共流程里按单张卡牌 ID 写特例。

## 项目结构

```text
aeons-end-engine/src/data/wave*/  按 Wave 和内容类型组织的 Mage、卡牌与牌堆资料
aeons-end-engine/src/engine/      按职责拆分的共享规则模块
aeons-end-engine/src/nemesis/     Nemesis 专属 setup、触发和回合规则
aeons-end-engine/src/engine.ts    引擎对外入口和玩家/阶段操作 API
aeons-end-ui/src/game/            响应式状态、阶段协调、存档和撤销
aeons-end-ui/src/i18n/           中英文消息表、语言切换与显示文案
aeons-end-ui/src/game/card-motion-*.ts  卡牌动效规则、展示暂存、排队和等待
aeons-end-ui/src/game/card-zone-motion.ts  按引擎移动事实安排牌区转移
aeons-end-ui/src/components/      Vue 展示与交互组件
aeons-end-ui/src/styles/          按职责拆分的 CSS
aeons-end-ui/tests/               Playwright 浏览器测试
scripts/generate-image-imports.mjs 根据已注册数据生成图片导入映射
```

Wave 数据由各自的 `index.ts` 汇总，再通过引擎数据注册表提供给游戏。新增或重命名图片后运行 `cd aeons-end-ui; npm run generate:images`；不要手动编辑生成的 `src/generated-image-imports.ts`。

### 按改动找文件

| 工作 | 主要位置 |
| --- | --- |
| 卡牌、Mage、Nemesis 数据 | `src/data/wave*/cards/`、`mages/`、`nemeses/` |
| Wave 专属牌堆 | `src/data/wave*/special-decks/` |
| Wave 注册和重复 ID 检查 | `src/data/wave*/index.ts`、`src/data/catalog.ts`、`src/data.ts` |
| 效果与决策类型 | `src/types.ts` |
| 牌库、弃牌和 Reveal 补牌 | `src/engine/decks.ts` |
| Breach 方向与费用 | `src/engine/breaches.ts` |
| 目标、伤害和状态 | `src/engine/targets.ts`、`combat.ts`、`player-state.ts` |
| 对局初始化与 Nemesis 回合 | `src/engine/game-setup.ts`、`nemesis-turn.ts`、`src/nemesis/` |
| 卡牌实体及揭示记忆 | `src/engine/card-instances.ts`、`src/engine/decks.ts` |
| 通用生命与 Charge 反馈事件 | `src/engine/health-feedback.ts`、`charge-feedback.ts` |
| 效果运行与决策恢复 | `src/engine/effect-resolution.ts`、`decision-resolution.ts` |
| 前端阶段与操作协调 | `aeons-end-ui/src/game/useGame.ts` |
| 前端存档和撤销辅助逻辑 | `aeons-end-ui/src/game/game-persistence.ts`、`aeons-end-engine/src/engine/save-migrations.ts` |
| 中英文与语言切换 | `aeons-end-ui/src/i18n/`、`messages/en.ts`、`messages/zh.ts` |
| 引擎决策与日志显示文案 | `i18n/engine.ts`、`i18n/log.ts`、`messages/engine-*.ts`、`messages/logs-*.ts` |
| 语言与动效偏好 | `aeons-end-ui/src/game/useUiPreferences.ts`、`motion-timing.ts` |
| UI 组件、CSS 与 Gallery | `aeons-end-ui/src/components/`、`src/styles/`、`UiGallery.vue` |
| 规则和浏览器回归 | `aeons-end-engine/src/tests/`、`aeons-end-ui/tests/` |

### 卡牌动效代码入口

卡牌去向由引擎决定。引擎会记录本次移动的是哪一张实体卡、从哪里移到哪里；这些记录只供本次界面更新使用，不是另一套游戏规则。前端不再通过动作前后的牌区数量变化来猜测移动。

`useGame.ts` 仍然负责连接玩家操作、引擎和界面动效。飞行、翻面、牌堆暂存等具体工作已经按职责拆到独立模块中：

| 需要修改的内容 | 代码入口 |
| --- | --- |
| 从引擎移动记录整理出手牌或棋盘牌区的移动 | `card-motion-projection.ts`、`card-zone-motion.ts` |
| 找到卡牌当前显示位置和目标牌区 | `card-motion-regions.ts`、`useGame.ts` |
| 决定飞行速度、缓动、落地显示方式和是否翻面 | `card-motion-policy.ts`、`card-images.ts` |
| 执行一次飞行、翻面或牌列收拢 | `card-motion-flight.ts`、`card-flight.ts` |
| 逐项播放卡牌移动，并等待相关动画结束 | `card-motion-queue.ts`、`card-motion-wait.ts`、`breach-motion.ts` |
| 暂存牌堆顶牌、手牌、Swap 区和飞行中的卡面 | `card-motion-display.ts`、`card-motion-board-display.ts`、`card-motion-hand-display.ts`、`card-motion-visibility.ts` |

新增移动路线时，应按起点和终点补充通用处理，并检查同名卡牌副本、牌背方向、落地时机和连续操作；不要按单张卡牌 ID 增加通用动效特例。完整行为约定和 Gallery 示例见 [UI 开发指南](ui/ui-guide.md) 的“卡牌动效结构”部分。`useGame.ts` 仍是较大的游戏操作协调文件；涉及已有动效职责时，先检查上表对应模块，避免把基础动画规则继续塞回协调入口。

摧毁动效复用通用 `destroy` 实体记录和 `card-destroy-motion.ts`，不在每张卡的数据里添加飞行路线。决策窗口中的副本不能当作来源；摧毁选择在确认后从真实牌区飞入垃圾桶。明确的弃牌洗入和摧毁顶牌效果各自通过 `await_card_motions` 保留后续步骤；无实际移动时不创建等待。Nemesis 卡牌的 `placedAt` 用于稳定身份，换行顺序另用 `displayOrder` 记录；UI 与 Main Phase 通过 `nemesis-card-order.ts` 使用同一排序。

## 效果来源与卡牌归属

执行卡牌效果时，必须分清“谁在执行效果”和“卡牌属于谁”。**持有卡牌的 Mage 不会自动成为效果来源。** 这决定 `you/your` 与 `ally` 的含义，也决定目标是谁；卡牌归属则决定实体卡从哪里移动、最后进入谁的牌区。

| 概念 | 字段/依据 | 作用 |
| --- | --- | --- |
| 效果行动者 | `sourcePlayerId` | 卡面中的 `you/your` 和 `ally` 的参照；`ally` 排除此玩家。由触发或发起效果的 Mage 决定，不从 UI 视角推导。 |
| 来源卡持有者 | `sourceCardOwnerId` | 找到、移动来源卡或访问其专属牌区；不决定 `you` 或 `ally`。 |
| 当前效果目标 | `effectPlayerId` | 已选定的玩家目标或当前处理对象。改变它不能改写效果行动者。 |
| 法术所有者与施法者 | `PendingSpellCast.playerId` / `casterPlayerId` | 法术效果按施法者结算；法术离开 Breach 后按所有者放回相应牌区。 |

常见情况：

- A 施放 B Breach 上的法术：法术的伤害、抽牌和 `ally` 选择以 A 为准；法术离开 Breach 后属于 B，并进入 B 的弃牌堆。
- A 触发 B 弃牌堆中卡牌的 Recall：Recall 效果以 A 为准，Recall 卡仍属于 B。
- 法术触发其 Breach 上附着 Relic：Relic 的 `any ally` 相对施法者计算；附着物仍归该 Breach 管理。
- 嵌套的 `On Play`、`On Gain` 或其他卡牌触发块，必须明确保存触发者、来源卡和持有者；子效果结束后恢复外层上下文。
- 只有数据明确声明 `effectPlayerScope: 'owner'` 时，才由来源卡持有者执行该效果块。
- Nemesis 效果指向 `source_minion` 时，必须指向正在结算的那张实体随从；同名卡可能同时在场，不能只按卡牌 ID 选目标。等待玩家决策期间也要保留该实例身份；来源随从离场后，不得转而影响另一张同名随从。

新增或续接嵌套卡牌触发时，使用引擎的上下文封装流程，不要把子块效果裸追加到外层队列。选中 ally 后可以把 `effectPlayerId` 指向该目标以处理其牌区，但仍以稳定的 `sourcePlayerId` 判断后续的 `ally`。改动后重点测试效果目标、来源卡归属、决策暂停/恢复以及最终卡牌所在区域。

## 可组合的规则

卡牌效果块描述触发时机、条件和效果顺序；共享效果解释器负责执行。需要选择、确认或暂停时，状态保存在 `pendingDecision` / `pendingEffect`，由 `resolvePendingDecision()` 校验选择并续接执行。

常见的可复用规则包括资源与生命、抽牌/弃牌/摧毁/获得卡牌、施法、Breach focus/open、Recall、Develop、Attach、Turn Order 操作、Nemesis unleash 和敌方单位伤害。新增卡牌前先检查 `CardEffect`、trigger、condition 和 decision 类型；不能表达时才扩展通用模型。

- **施法生命周期：** 执行法术的 Cast 效果后，法术通常进入弃牌堆；只有效果明确要求保留或转移时才改变去向。卡面注明 “without discarding” 就是明确例外。
- **Nemesis Power 的 To Discard：** 除非卡面明确允许其他玩家支付，费用和代价由启动该行动的 Mage 承担。费用校验不能用其他玩家的牌或资源满足。
- 可选效果的可行性检查和实际结算必须使用相同目标。效果先让一名 ally 承受代价、再让其选择手牌时，后续选牌效果要明确写 `target: 'ally'`，不能让检查默认查看来源 Mage 的手牌。
- To Discard 代价上的后续抽牌（如 `drawAfter`）必须在同一轮引擎结算中完成，再把状态交给 UI 检查 Main Phase 是否可自动结束。
- **Additional damage：** 额外伤害应作为原伤害实例的修正处理，不能误算成第二次独立伤害。
- **伤害与治疗反馈：** 通用伤害/治疗结算函数按每次实际效果写入 `GameState.healthChangeEvents`，前端 `DamageFeedbackLayer` 按目标和数值显示气泡。新增效果必须复用这些结算函数；不要按卡牌 ID、触发来源或调用入口单独补气泡。
- **动画与流程：** 卡牌转移动效使用独立模块和共享串行队列；动作要推进阶段、继续翻开 Nemesis 卡牌或接受下一次操作前，必须等所需的卡牌移动、牌列整理和 Breach 动画结束。引擎先决定规则结果，UI 只延后展示或后续操作，不改变卡牌去向。详见本指南的“卡牌动效代码入口”和 [UI 开发指南](ui/ui-guide.md)。

### Reveal 牌库的通用规则

Reveal 玩家牌库顶前 N 张时，先调用 `aeons-end-engine/src/engine/decks.ts` 的共享补牌逻辑。牌库不够时，把整个弃牌堆翻过来、不洗牌，接在剩余牌库之后并清空弃牌堆，再继续 Reveal；合计仍不足 N 张时就展示所有现有牌。

Reveal Turn Order deck 时也使用共享补牌逻辑，但先洗混 Turn Order discard，再放回牌库；牌库循环时同步推进新一轮。不要在单张卡牌中另写补牌规则，也不要在补牌前直接读取牌库顶。

### 卡牌实例与已知状态

- 卡牌定义只保存固定资料。运行时“玩家见过这张牌”的记忆保存在 `GameState.cardInstanceStates`，以稳定的实体实例 ID 索引；不要把它写到共享的 `CardDef` 上，也不要只记录牌堆槽位。
- 牌离开已追踪牌堆、进入公开区域或返回其他牌堆时，使用 `engine/card-instances.ts` 的实例移动函数保留同一个 `instanceId`。Mage 抽牌堆、Nemesis deck/discard、Crooked Mask Corruption deck、Trinket deck 和 Mage-specific deck 的查看都使用这套状态。
- 每张物理卡牌副本独立记录已揭示状态。同名副本不能因为另一份副本被看见而一起翻开。移动卡牌时保留该实例的 ID 和记忆；洗牌只清除被洗牌实例的已知位置，使用 `resetCardInstancesAfterShuffle()`，不要只重排卡牌 ID 而漏掉实例状态。玩家的弃牌堆并入抽牌堆时也会洗混整个抽牌堆，因此原抽牌堆和弃牌堆中的牌都变成未知；之后抽出的牌离开抽牌堆，剩余牌的位置继续保持未知。普通抽牌循环只是把弃牌堆反转接到牌库底，不会清除这些已知信息。
- 旧存档没有实例 ID 时，引擎会在访问对应牌区时补建。旧存档无法恢复保存前已经看过的顺序信息，因此迁移时按未知状态处理隐藏牌堆；公开区域仍按公开状态处理。

## 添加新内容

先记住通用规则：新增卡牌和角色用类型化数据描述效果，优先组合已有的效果块、触发器和决策；真正缺少表达能力时才扩展通用模型，不要在公共流程里按单张卡牌 ID 写特例。玩家可见文字必须同时提供英文和简体中文。

### 基线与自检：`scripts/check-content.mjs`

新增内容前、改完后都可以运行只读校验脚本。它不写入任何文件，以 `aeons-end-engine/src/data/**/*.ts`、`aeons-end-ui/src/generated-image-imports.ts`、`aeons-end-ui/src/i18n/display.ts` 和 `image-database/cards/` 为数据源，输出三类报告：

```powershell
node scripts/check-content.mjs
node scripts/check-content.mjs --allow-missing
```

- `[1] 已注册但缺卡图`：检查已注册卡牌、法师、天罚案板在 `generated-image-imports.ts` 中的映射及对应图片文件是否存在。
- `[2] 缺中文名的卡牌`：检查每张已注册卡牌在 `display.ts` 的 `cardNamesZh` 中是否有非空中文名。
- `[3] 卡图存在但没有注册的数据文件`：列出 `image-database/cards/` 下未被数据引用的卡图/法师立绘/天罚案板（未来扩展包素材会较多，仅作提示）。
- 不加 `--allow-missing` 时，`[1]` 或 `[2]` 有缺漏就返回退出码 1；`--allow-missing` 仍打印完整报告但返回 0，用于基线对比。脚本自身错误返回 2。

主菜单“图鉴”（`aeons-end-ui/src/components/CodexContent.vue`，数据整理在 `src/game/codex.ts`）会自动收录引擎数据中已有的全部天罚、法师与卡牌，无需额外维护清单；新增内容时补好中英文名（`src/i18n/display.ts`）即可在图鉴中正确显示。

图鉴的赛季/扩展总览与主菜单“敬请期待”共用 `aeons-end-ui/src/game/content-roadmap.ts`（由 Aeon's End Wiki 整理的 30 个盒/扩展、104 法师、73 天罚静态表；`mageId`/`nemesisId` 指向已实现条目）。新增已实现内容后更新该表的映射即可让图鉴赛季页出现可点击预览并刷新收录统计。

开局市场扩展过滤由 `MarketSetupConfig.sets`（引擎 `types.ts` / `data.ts` 的 `MARKET_EXPANSION_SETS`、`validateMarketSetup`、`resolveMarketCardIds`）驱动：`setup` 界面按市场牌 `set` 自动生成扩展开关，停用后模板随机、手动替换选择器和场景校验都只接受已启用扩展；新增带新 `set` 的市场牌会自动出现开关，可在 `SetupScreen.vue` 的 `expansionLabelKeys` 补显示名。新市场牌的 `set` 若不是 `waveN`，还需检查市场选择器的波次分组逻辑。

图片导入由 `scripts/generate-image-imports.mjs` 生成。新增或重命名任何卡图、法师立绘、天罚案板后，先在 `aeons-end-ui/` 运行 `npm run generate:images`（会重新生成 `src/generated-image-imports.ts` 并更新缩略图），不要手动编辑生成文件。生成脚本在已注册内容缺图时会直接报错。

卡牌图片文件名到运行时 ID 的规则在 `scripts/generate-image-imports.mjs:28-38`：去掉扩展名、去掉末尾 ` Front`/` Back`、去掉末尾 ` (Aeon's End)`、去掉英文撇号，其余非字母数字字符变成下划线并转小写。例如 `image-database/cards/wave9/gems/Atomized Ash.jpg` → `atomized_ash`，`image-database/cards/wave1/relics/Mage's Talisman.jpg` → `mages_talisman`，`image-database/cards/wave9/spells/Eternity's Echo.jpg` → `eternitys_echo`。打印名含 `(Beyond the Breach)` 的文件会生成 `_beyond_the_breach` slug，并额外提供 `_btb` 别名（`generate-image-imports.mjs:117-124`）；`waveN/` 目录还会生成 `waveN_<slug>` 变体别名（`:126-136`）。`First Edition` 目录会被忽略（`:107`）。

**替换/汉化卡图**：单卡图可用 `scripts/replace-card-images.mjs`（按卡牌 ID 或英文卡名匹配）；TTS 汉化图包这类整张精灵图用 `scripts/import-tts-patch.py` 按 `scripts/tts-patch-mapping.json`（卡牌 ID → 图集 + 网格 + 格点）裁切替换。两个脚本都会先备份到 `image-database/.backup/<时间戳>/`，替换后都要运行 `cd aeons-end-ui; npm run generate:images`。目前映射覆盖 wave1 全部 83 张卡，wave9 暂无中文图集。

### 通用赛季素材导入：`scripts/import_season_pack.py`

面向未来盒/扩展的可复用清单驱动导入工具，覆盖原图与汉化图集裁切（`cards`）、面板案板（`panels`）、轨道/token 等配件（`accessories`），不写死本机路径，默认不修改图库或生成文件。清单放在 `scripts/` 或临时目录，源目录相对清单文件或用命令行参数覆盖。

清单示例（`sources` 相对清单文件目录；`target` 相对 `image-database/`；`original`/`localized` 可为 `{sheet,grid,col,row}` 裁切或文件路径）：

```json
{
  "schemaVersion": 1,
  "season": "s2",
  "title": "第二季素材对照",
  "sources": { "original": "sources/original", "localized": "sources/localized" },
  "defaults": { "width": 1000, "jpegQuality": 95, "fallbackToOriginal": false },
  "cards": [
    {
      "id": "example_card",
      "name": "Example Card",
      "target": "cards/wave2/gems/Example Card.jpg",
      "original": { "sheet": "sheet-a.jpg", "grid": "10x7", "col": 4, "row": 6 },
      "localized": { "sheet": "sheet-a.jpg", "grid": "10x7", "col": 4, "row": 6 },
      "notes": "可选备注"
    }
  ],
  "panels": [
    { "id": "example_front", "target": "cards/wave2/mages/Example Front.jpg", "original": "front.jpg", "localized": "front-zh.jpg" }
  ],
  "accessories": [
    { "id": "example_token", "target": "common images/s2-accessories/Token.png", "original": "token.png" }
  ]
}
```

- 校验规则：ID 仅限小写字母/数字/`_`/`-` 且全局唯一；`target` 与源文件路径必须为正向斜杠相对路径，禁止绝对路径、`..`、反斜杠、`.backup` 目录及不支持的扩展名；同一类型源图集格点不可重复使用，同一 `target` 不可重复；`grid` 必须为 `COLSxROWS` 且 `col`/`row` 为从 0 开始整数（越界报错）。`validate` 只做结构校验；`--require-targets` 时可用 `--card-imports`（默认 `aeons-end-ui/src/generated-image-imports.ts`）按卡牌 ID 解析缺失的 `target`。兼容旧映射的 `web_id`/`web_name`/顶层 `sheet`+`grid`+`col`+`row` 写法（顶层格点同时作为汉化格点，除非显式写 `localized`）。
- 裁切与尺寸：格点按 `round(col*W/cols)` 计算边界；目标已存在时保持其像素尺寸（本地化替换不改变布局），否则按 `width`（源格点或 `defaults.width`）等比缩放。面板/配件按文件读取并保留 PNG 透明通道；`role=both` 先原图后汉化；`fallbackToOriginal`（或 `--fallback-original`）在缺汉化源时回退原图，否则跳过并记入清单。
- 常用命令（先预检、再显式 `--apply` 备份导入；默认 `--image-database` 为项目 `image-database/`）：

```powershell
python -X utf8 scripts/import_season_pack.py validate scripts/s1-patch-mapping.json
python -X utf8 scripts/import_season_pack.py validate scripts/s1-patch-mapping.json --require-targets
python -X utf8 scripts/import_season_pack.py preflight <manifest.json> --role both --original-dir <原图目录> --localized-dir <汉化目录>
python -X utf8 scripts/import_season_pack.py review <manifest.json> --output <独立对照输出目录>
python -X utf8 scripts/import_season_pack.py import <manifest.json> --role both --original-dir <原图目录> --localized-dir <汉化目录> --apply
```

- `preflight`、`review` 与不带 `--apply` 的 `import` 都不会改动 `image-database/`（`import` 直接以退出码 2 拒绝）；`review` 生成 `review.html`、`crops/` 与 `pairs/` 并校验图片可解码。`import --apply` 在写入前将替换目标备份到 `image-database/.backup/<时间戳>/`（可用 `--backup-dir` 指定空目录），同时写入备份 `manifest.json` 与导入清单 `import-manifest.json`（含动作 create/replace/identical、前后 SHA-256、尺寸、来源、回退与跳过项）；重复导入内容相同的目标记为 `identical` 不重复备份。真实导入后执行 `cd aeons-end-ui && npm run generate:images`，不要手改生成文件。
- 隔离测试：`python -X utf8 scripts/test_import_season_pack.py`（全部用临时目录夹具，并只读校验已知 59 张 `scripts/s1-patch-mapping.json` 清单；不修改真实素材或生成文件）。

### 添加市场牌（Gem / Relic / Spell）

1. **写卡牌定义。** 在对应 Wave 的 `cards/` 文件里添加 `CardDef`；字段定义见 `aeons-end-engine/src/types.ts:1374-1400`（`id`、`name`、`type`、`cost`、`set`、`effects`，以及可选的 `mechanics`、`developCost` 等）。可照抄的现有条目：
   - Wave 9 宝石：`aeons-end-engine/src/data/wave9/cards/gems.ts:42-53`（`atomized_ash`，用工厂 `makeGem` 定义于 `:3-13`），导出表在 `:165-175`；带 Develop 的完整写法见 `:16-40`（`chromia_sphere`，`developCost` + `mechanics: ['develop']`）。
   - Wave 1 宝石：`aeons-end-engine/src/data/wave1/cards/gems.ts:204-207`（`jade`），导出表 `:241-249`。
   - 遗物：`aeons-end-engine/src/data/wave1/cards/relics.ts:3-33`（`flexing_dagger`）与 `:111-118`（`MARKET_RELIC_CARDS`）；Wave 9 示例 `wave9/cards/relics.ts:3-11`（`chronoid`）与 `:119-130`。
   - 法术：`aeons-end-engine/src/data/wave1/cards/spells.ts:37-50`（`lava_tendril`）与 `:262-277`（`MARKET_SPELL_CARDS`）；Wave 9 示例 `wave9/cards/spells.ts:24`（`deadly_accord`，工厂 `makeSpell` 在 `:12-22`）与 `:312-329`（`WAVE9_SPELL_CARDS`）。
   - `id` 使用小写蛇形英文，必须与卡图 slug 一致且全局唯一（重复 ID 会被 `data/catalog.ts:2-15` 的 `mergeCatalogs` 拒绝）。`name` 写印刷英文名。`set` 建议写 `'wave1'` / `'wave9'`，因为 Setup 的“按 Wave 筛选”用 `/^wave(\d+)$/` 从 `set` 解析 Wave（`aeons-end-ui/src/components/SetupScreen.vue:89-92`），不是 `waveN` 格式会默认归到 Wave 1。效果里有 `promptKey` / `labelKey` 时，同步在 `aeons-end-ui/src/i18n/messages/wave1-en.ts` / `wave1-zh.ts` 或 `wave9-en.ts` / `wave9-zh.ts` 补中英文（`wave9-zh.ts:4` 以 `wave9En` 的键为类型约束；这些表在 `messages/engine-en.ts:65-66`、`engine-zh.ts:74-75` 汇总）。
   - 如果效果使用 Swap 区域，在 `mechanics` 中声明 `'swap'`；Development 用 `mechanics: ['develop']` 与 `developCost` 声明；Pulse / Recall / Trinket 等设置与 UI 也由 `mechanics`（如 `'pulse_token'`、`'recall'`、`'trinket'`）启用。现成提示文案例子见 `wave9/cards/gems.ts:59-63` 与 `messages/wave9-zh.ts:5-10`。
   - 只由某个天罚在 setup 时加入供给堆、不能作为普通市场槽位选择的牌，设置 `setupOnlyNemesisSupplyFor: '<nemesis_type>'`（示例 `wave9/nemeses/oracle-of-filth.ts:150-152` 的 `abyssal_vial`）；它会进入市场目录但仍被 Setup 选择器和模板一排除（`SetupScreen.vue:61-63`、`data.ts:123-125`）。
2. **注册到 Wave 目录。** 把新卡加入对应卡牌文件的导出表，并加入 `aeons-end-engine/src/data/wave9/index.ts:82-87` 的 `WAVE9_MARKET_CARDS`（或 `wave1/index.ts:19-21` 的 `WAVE1_MARKET_CARDS`）。`data.ts:90-93` 的 `ALL_MARKET_CARDS` 会自动合并，`getCard()`（`data.ts:175`）与所有市场相关 UI 自动可见。初始化牌（法师专属起始牌等）走 `WAVE*_INITIAL_CARDS`（`wave9/index.ts:76-80`），不要和市场牌 ID 重复（`data.ts:291-296` 会在启动时抛错）。
3. **放卡图。** 放到 `image-database/cards/waveN/<类别目录>/<英文印刷名>.<jpg|png|webp|avif>`，文件名按上面 slug 规则对应 `id`。现成位置示例：`image-database/cards/wave9/gems/Atomized Ash.jpg`、`image-database/cards/wave9/relics/Rift Ring.jpg`、`image-database/cards/wave9/spells/Worldshift.jpg`、`image-database/cards/wave1/relics/Mage's Talisman.jpg`。生成脚本会递归扫描所有目录，不要求类别目录严格命名；但 `First Edition` 目录会被跳过，保留的 ` Front` / ` Back` 文件在 `mages/` 下会被当成法师立绘、在 `nemesis/` 下会被当成天罚案板（`generate-image-imports.mjs:104-114`）。放好图后运行 `cd aeons-end-ui; npm run generate:images`。
4. **补中文名。** 在 `aeons-end-ui/src/i18n/display.ts:62-253` 的 `cardNamesZh` 增加 `card_id: '中文名'`（示例 `:70` 的 `atomized_ash: '雾化余烬'`）。没有条目时 `displayCardName` 会回退英文名（`:283-286`）。运行 `node scripts/check-content.mjs` 会列出所有仍缺中文名的卡牌；当前仓库基线有 66 个（多为天罚牌），新增市场牌时把自己的条目补上即可。
5. **市场槽位如何选牌。** 不需要为每张牌改 Setup 代码；只要进入 `ALL_MARKET_CARDS` 且在 `type/cost` 上落入模板规则就会自动出现在候选里：
   - `aeons-end-engine/src/data.ts:96-100` 的 `DEFAULT_MARKET_SLOTS` 是旧存档兼容的默认九格预设，只有希望改变默认开局市场时才改它。
   - `aeons-end-engine/src/data.ts:102-104` 的 `MARKET_SLOT_TYPES` 固定九格类型顺序：3 宝石、2 遗物、4 法术。
   - `validateMarketSetup`（`data.ts:114-130`）校验九格不重复、卡牌类型与槽位匹配，并拒绝 `setupOnlyNemesisSupplyFor` 的牌。
   - `resolveMarketCardIds`（`data.ts:145-173`）处理两种模式：`manual` 直接使用传入的 `slots`；`template1`（空 `slots` 时）按费用段随机抽牌：宝石 `<=3` / `4` / `>=5` 各 1，遗物 `<=3` / `>=4` 各 1，法术费用 `3` / `4` / `5` / `>=6` 各 1。新牌若费用不在这些分段内，或新类型不是 gem/relic/spell，就不会被模板一抽到（但手动替换仍可见）。
   - `aeons-end-ui/src/components/SetupScreen.vue:61-63` 从 `ALL_MARKET_CARDS` 生成市场候选，`:86-88` 按槽位类型过滤，`:89-102` 按 `set` 的 Wave 分组，`:117-121` 校验当前九格，`:680-720` 是替换卡牌弹窗；`startSelectedGame`（`:328-335`）以 `{ mode: 'template1', slots: [...state.marketSlots] }` 开局。刷新模板由 `useGame.ts:1803-1808` 的 `rerollMarketTemplate` → `seededMarket`（`engine/game-setup.ts:49-51`）→ `resolveMarketCardIds` 完成。换槽位类型或模板费用分段才需要改这些表/组件。
6. **补测试并验证。** 按 `aeons-end-engine/src/tests/wave9-gems.test.ts:49-65`（注册、费用、mechanics 列表）和 `:68-95`（效果/Recall 结算）的格式补测试；法术/遗物同类例子在 `wave9-spells.test.ts:68-86`、`wave9-relics.test.ts`。如果新建测试文件，要在 `aeons-end-engine/scripts/run-stage7-test.cjs:38-63` 里 `require` 它。新增市场牌会改变 `ALL_MARKET_CARDS` 数量，记得同步更新硬编码数量断言：`aeons-end-engine/src/tests/stage7.test.ts:74` 和 `stage8.test.ts:29` 的 `64`；效果需要暂停/选择时补合法目标、跳过、上限、取消与恢复用例。最后运行：
   ```powershell
   cd aeons-end-ui
   npm run generate:images
   cd ..\aeons-end-engine
   npm test
   cd ..\aeons-end-ui
   npx vue-tsc --noEmit
   npm run build
   node scripts/check-content.mjs
   ```

### 添加法师

1. **写角色定义。** 参考 `aeons-end-engine/src/data/wave1/mages/index.ts:3-42` 的 `MageDef` 接口，字段包括 `wave`、`type`、`abilityName`、`abilityTrigger`、`abilityEffects`、`hp`、`chargeThreshold`、`startHand`、`startDeck`、`breaches`，以及按需使用的 `swapZone` / `hasSwapZone`、`hasDevelopZone`、`hasSpecificDeck`、`specificDeckName`、`specificDeck`、`specificDeckShuffled`、`specificDeckBack`、`specificDeckDisplay`、`setupEffects`、`initialFormSide`、`tracksKnowledge`、`tracksDoom`、`abilityReturnView`。可照抄的例子：
   - 最简 Wave 1 法师：`wave1/mages/index.ts:61-82`（`jian`：能力、起始手牌、起始牌库、四个 Breach）；`createMages` 的返回对象在 `:218`，专属起始牌 ID 列表在 `:49-58`。
   - 最简 Wave 9 法师：`wave9/mages/indira.ts:9-29`（`INDIRA_CARDS`）、`:31`（`INDIRA_UNIQUE_CARDS`）、`:33-52`（能力选项）、`:54-68`（`createIndira`，含 `startHand` / `startDeck` / `breaches`）。
   - 带 Swap 区：`wave9/mages/nook.ts:94-122`（`hasSwapZone`、`swapZone`），专属牌定义 `:11-90`。
   - 带专属牌库：`wave9/mages/dezmodia.ts:221-259`（`hasSpecificDeck` + `specificDeckName` + `specificDeck` + `specificDeckShuffled` + `specificDeckBack`）；`specificDeckDisplay` / `setupEffects` 见 `tressa.ts:111-153`；正面展示型专属牌库见 `qu.ts:60-115`；带知识轨道与裂隙升级牌库见 `stake.ts:163-190`；带 Doom 轨道见 `wolf.ts:93-110`。
   - 法师的起始牌、专属牌也是普通 `CardDef`，写在同文件并用 `<MAGE>_UNIQUE_CARDS` 列出；它们会通过 `WAVE9_MAGE_CARDS` 进入 `WAVE9_INITIAL_CARDS`（`wave9/index.ts:47-58,76-80`）。`data.ts:298-312` 会校验 `startHand` / `startDeck` / `swapZone` / `specificDeck` 中引用的卡牌 ID 都已注册。
2. **注册到 Wave 与 `data.ts`。** 以 Wave 9 为例，新建 `wave9/mages/<type>.ts` 后，需要在 `aeons-end-engine/src/data/wave9/index.ts` 做五处登记：文件顶部的 `import * as X from './mages/x'`（`:9-18`）、`export * from './mages/x'`（`:30-39`）、把 `X.X_CARDS` 放进 `WAVE9_MAGE_CARDS`（`:47-58`）、把 `x: X.X_UNIQUE_CARDS` 放进 `WAVE9_MAGE_UNIQUE_CARDS`（`:89-100`）、把 `x: X.createX(makeBreach)` 放进 `createWave9Mages`（`:102-115`）。然后在 `aeons-end-engine/src/data.ts:270-288` 导出该法师（`export const x = wave9Mages.x!`），`:289` 的 `MAGES` 会自动并入，Setup 的法师选择器（`SetupScreen.vue:42-45`、`:55-58`）按 `MAGES` 和 `wave` 自动列出。Wave 1 法师则在 `wave1/mages/index.ts:49-58` 增补 `MAGE_UNIQUE_CARDS`，在 `createMages`（`:60-218`）中定义并返回，再在 `data.ts:277-283` 导出。`MAGE_UNIQUE_CARDS` 总表由 `data.ts:14-17` 合并。
3. **放法师图和裂隙图。** 法师立绘必须是成对的 `Front` / `Back` 文件，放在 `image-database/cards/waveN/mages/<目录>/<印刷名> Front.jpg` 和 `... Back.jpg`。`generate-image-imports.mjs:140-158` 解析规则：文件名第一段 slug 后去掉 `_(beyond_the_breach|the_surface|the_returned)` 后缀来匹配 `type`；示例 `image-database/cards/wave9/mages/nook/Nook (Beyond the Breach) Front.jpg` 与 `... Back.jpg` → `nook`，`stake/Stake Front.jpg` / `Stake Back.jpg` → `stake`。缺任一面或同面重复都会让生成脚本报错（`:151-153`、`:221-226`）。
   - 法师专属牌图沿用普通卡图规则，通常放在同一目录，例如 `image-database/cards/wave9/mages/nook/Superior Crystal.jpg` → `superior_crystal`、`Dim Spark.jpg` → `dim_spark`。
   - 特殊裂隙（`makeBreach(..., special)` 的 `transfer` / `prototype` / `rift` / `intoned`）用直接 import，不走卡图生成：在 `aeons-end-ui/src/breach-images.ts:3-14` 引入闭/开两张图，并在 `:44-53` 的 `breachArtwork()` 中按 `breach.special`（和 `breach.index`）分支返回。现有例子：`image-database/cards/wave9/mages/indira/Transfer Breach.jpg` 与 `Opened Transfer Breach.jpg`，以及 Remnant 的 `Rift Breach III/IV`、Stake 的 `Prototype Breach`、Yan Magda 的 `Intoned Breach III/IV`。如果还有专属 token 或特殊牌背等非卡图素材，在 `aeons-end-ui/src/card-images.ts:6-17` 直接 import 并加辅助函数（对比 `quFormTakerImage` / `terrorInBrassToken`）。
   - 图片放好后运行 `cd aeons-end-ui; npm run generate:images`。
4. **补中文名、技能名和提示。** 在 `aeons-end-ui/src/i18n/display.ts`：
   - 法师中文名 `mageNamesZh`（`:5-24`，例 `:14` `nook: '努克'`），通过 `displayLocalizedMageName`（`:273-275`）显示；
   - 技能名 `abilityNamesZh`（`:26-45`，例 `:35` `nook: '撕裂时间'`），通过 `displayAbilityName`（`:47-50`）显示；
   - 专属牌库中文名 `mageSpecificDeckNamesZh`（`:255-261`，例 `:256` `dezmodia: '德兹莫迪娅的藏匿牌'`），通过 `displayMageSpecificDeckName`（`:288-292`）显示；
   - 能力的选项标签 / 提示键放进 `aeons-end-ui/src/i18n/messages/wave9-en.ts` 与 `wave9-zh.ts`（能力示例键 `engine.wave9.mage.dezmodia.*` 在 `wave9-zh.ts` 内，键集合与 `wave9-en.ts` 一一对应）。
5. **补测试并验证。** 参照 `aeons-end-engine/src/tests/wave9-nook.test.ts:49-65`（检查 `MAGES.nook.abilityName`、起始手牌/牌库、Swap 区）和同文件 `testRuptureTime...`（能力结算、决策提交、返回手牌/牌库的区域结果）；各 Wave 9 法师都有对应测试文件。新建法师测试文件时，在 `aeons-end-engine/scripts/run-stage7-test.cjs:46-52` 增加 `require`。最后运行 `npm run generate:images`、`cd aeons-end-engine; npm test`、`cd aeons-end-ui; npx vue-tsc --noEmit; npm run build`，并运行 `node scripts/check-content.mjs` 确认新法师和专属牌都有图且有卡牌中文名。

### 添加天罚

1. **写天罚卡牌、分层和定义。** 以 Wave 9 为例，新建 `aeons-end-engine/src/data/wave9/nemeses/<type>.ts`：
   - 卡牌工厂和卡牌表：`the-terror-in-brass.ts:11-20`（`makeCard`，字段含 `id`、`name`、`type`：`attack|minion|power`、`tier`、`life`/`power`），`THE_TERROR_IN_BRASS_NEMESIS_CARDS` 在 `:36-149`；每层 3 张的唯一牌 ID 表在 `:151-155`。更简单的例子见 `oracle-of-filth.ts:1-175`（其 `ORACLE_OF_FILTH_NEMESIS_CARDS` 定义各层牌，`ORACLE_OF_FILTH_MARKET_CARDS` 在 `:149-175` 是 setup 专属供给）。
   - `NemesisDef` 字段见 `aeons-end-engine/src/types.ts:1543-1581`。最简完整定义可照 `oracle-of-filth.ts:177-199` 或 `the-terror-in-brass.ts:157-174`：`type`、`name`、`wave`、`hp`、`difficultyLevel`、`uniqueCardIdsByTier`（1/2/3）、`basicCardsPerTier`、`strikeCardIds`、`startingCounters`、`standardRules`、`increasedDifficultyRules`、`rulesModuleId`、`deckBuilder`，以及按需的 `specificDeck*` / `corruptionDeckBuilder` 字段。`deckBuilder` 通常直接用共享的 `buildTieredNemesisDeck`（定义于 `wave1/nemeses/cards.ts:378-391`）。
   - 基础牌分层（共享基础牌池）在 `aeons-end-engine/src/data/wave9/nemeses/basic-cards.ts:15-38`（22 张卡表）与 `:40-44`（`WAVE9_BASIC_NEMESIS_CARDS_BY_TIER`，当前 Tier 1/2/3 为 8/7/7 张）；Wave 1 基础牌表在 `wave1/nemeses/cards.ts:53-162` 与分层 `:220-224`。全局共享池在 `wave1/nemeses/cards.ts:228-234`：`BASIC_NEMESIS_CARDS = mergeCatalogs(wave1BasicPool, WAVE9_BASIC_NEMESIS_CARDS)`，`BASIC_NEMESIS_CARDS_BY_TIER` 按层合并并去掉被 `obliterate_btb` 取代的旧版 `obliterate`。`buildTieredNemesisDeck`（`:378-391`）按玩家人数从每层基础池抽固定数量（1 人 1/3/7、2 人用该天罚的 `basicCardsPerTier`、3 人 5/6/7、4 人 8/7/7），再与 `uniqueCardIdsByTier[tier]` 混洗。新增基础牌时同时更新基础牌表、对应 `*_BY_TIER`、图片和 `stage1.test.ts:34-35` 的数量断言（43 / 22）；只给某个天罚加专属牌时更新它的卡牌表、`uniqueCardIdsByTier` 和测试，不要往共享基础池里塞。
   - 专属牌库类型按机制选择字段：
     - 普通构筑牌库：`deckBuilder: ... => buildTieredNemesisDeck(...)`；
     - Strike 牌库：`strikeCardIds: Object.keys(RAGEBORNE_STRIKE_CARDS)` + `specificDeckBuilder: buildRageborneStrikeDeck`（`wave1/nemeses/cards.ts:325-339`，Strike 卡用 `makeStrikeCard` 定义于 `:211-218`）；
     - 腐化牌库：`corruptionDeckBuilder`（`crooked-mask.ts:64-78`，腐化卡是 `type: 'corruption'` 的 `CardDef`，见 `:40-52`）；
     - 展示型/隐藏型专属牌堆：`specificDeckVisibility`、`specificDeckTopAlwaysRevealed`、`specificDeckName`、`specificPileKind`、`specificDiscardBuilder`（The Timeless 放逐牌堆与终局弃牌堆 `the-timeless.ts:148-171`，Twice-Dead Prophet 预言牌堆 `twice-dead-prophet.ts:173-194`，Oracle 漩涡牌堆 `oracle-of-filth.ts:177-199`，Terror 再生牌库 `the-terror-in-brass.ts:157-174`）；
     - Devoured 牌堆：`specificPileKind: 'devoured'`（`wave1/nemeses/cards.ts:342-355`，Prince of Gluttons）。
   - 新规则优先复用 `CardEffect` / Nemesis effect block；确实无法表达的 Unleash、setup、回合处理或伤害修正放到 `aeons-end-engine/src/nemesis/<type>.ts`，实现 `NemesisRuleModule`（接口见 `aeons-end-engine/src/nemesis/types.ts:11-47`，示例 `nemesis/the-terror-in-brass.ts`、`nemesis/crooked-mask.ts`），并在 `aeons-end-engine/src/nemesis/registry.ts:10-18` 注册模块；`NemesisDef.rulesModuleId` 必须与模块 `id` 一致。带子棋盘的 Nemesis 参考 `the-terror-in-brass.ts:157-174` 与 `nemesis/the-terror-in-brass.ts`：规则状态存 `GameState.nemesis.subBoardTokens`，`NemesisRuleModule.subBoard` 提供放置、路线和格子效果，坐标放在 `aeons-end-ui/src/game/sub-board-layouts/<type>/*.json`（结构见 `aeons-end-ui/src/components/sub-board-layout.ts:1-33`，示例 `the-terror-in-brass/normal.json` / `increased-difficulty.json`），在 `aeons-end-ui/src/game/nemesis-presentation.ts:34-88` 的 `nemesisPresentations` 中增加该天罚条目并在 `:4-7` 直接 import 案板图/布局；不要把坐标或合法性判断写进 Vue 组件。
2. **注册到 Wave 索引。** 在 `aeons-end-engine/src/data/wave9/index.ts`：导入新文件（`:19-23`）、`export *`（`:40-45`）、把卡牌表加入 `WAVE9_NEMESIS_CARDS`（`:60-67`）、把定义对象加入 `WAVE9_NEMESES`（`:68-74`）。`data.ts:19-20` 会自动合并 `NEMESES` / `ALL_NEMESIS_CARDS`，`validateContentReferences`（`:314-323`）会检查 `uniqueCardIdsByTier` 和 `strikeCardIds` 引用的卡都在 `ALL_NEMESIS_CARDS` 中。Setup 的 Nemesis 选择器用 `NEMESES` 和 `wave` 字段自动生成 Wave 标签（`SetupScreen.vue:55-59`），无需逐项改 UI。若新增专属牌堆或子棋盘，记得在 `aeons-end-ui/src/game/nemesis-presentation.ts:34-88` 补 `nemesisPresentations` 条目，否则 UI 回退为没有专属牌堆/子棋盘的默认表现。
3. **放天罚卡图和案板图。**
   - 案板：`image-database/cards/waveN/nemesis/<天罚名>/<天罚名> Front.jpg` 与 `... Back.jpg`，必须成对；生成器 `generate-image-imports.mjs:169-200` 要求目录 slug 与文件名第一段 slug 一致（会去掉 `(Beyond the Breach)/(The Surface)/(The Returned)`），重复面会报错、跨 Wave 重印取较新 Wave 的案板（`:188-197`）。示例：`image-database/cards/wave9/nemesis/The Terror in Brass/The Terror in Brass Front.jpg` / `... Back.jpg`。`Front`/`Back` 案板图不会进入 `CARD_IMAGE_IMPORTS`。
   - 天罚专属牌、腐化牌、基础天罚牌都用普通卡图规则：文件名 slug 对应卡牌 `id`。示例：`The Terror in Brass/Adjudicate.jpg` → `adjudicate`、`The Terror in Brass/Cruel Majesty.jpg` → `cruel_majesty`、`wave9/nemesis/basic nemesis cards/Tier 1/Dark Conclusion.jpg` → `dark_conclusion`；带 `(Beyond the Breach)` 的文件通过 `_btb` 别名匹配（如 `wave9/nemesis/Crooked Mask/corruption deck/Blind Abandon (Beyond the Breach).jpg` → `blind_abandon_btb`）。基础牌/重印牌若用 Wave 专属图且数据 ID 写成 `waveN_<card>`，生成器会按 `waveN/` 目录提供变体别名（`:126-136`），如 `wave9/nemesis/basic...` 对应 `wave9_crystal` / `wave9_spark` 的用法在建牌数据 `wave9/cards/basic.ts`。
   - 子棋盘背景图、token 等非卡图素材用直接 import（例如 `nemesis-presentation.ts:6-7` 的 `Worldsplitter Track Normal.png` / `Worldsplitter Track ID.png`、`card-images.ts:15` 的 `The Terror in Brass Token.jpg`），不走卡图自动生成。
   - 放好图后运行 `cd aeons-end-ui; npm run generate:images`。
4. **补中文名、牌库标签和提示。** 在 `aeons-end-ui/src/i18n/display.ts`：
   - 天罚中文名 `nemesisNamesZh`（`:52-60`，角色示例 `:59` `the_terror_in_brass: '黄铜恐魔'`），由 `displayNemesisName`（`:277-281`）显示；
   - 天罚专属牌库/弃牌堆中文标签 `nemesisDeckLabelsZh`（`:263-271`，例 `:270`），由 `displayNemesisSpecificDeckLabel` / `displayNemesisSpecificDiscardLabel`（`:294-301`）显示；不填会回退“天罚专属牌库/弃牌堆”；
   - 每张天罚牌的卡牌中文名加到 `cardNamesZh`（`:62-253`）；效果提示和选项文案加到 `messages/wave9-en.ts` 与 `wave9-zh.ts`（键必须两边对应，见 `wave9-zh.ts:4`）；如果有新的通用 UI 文案，按 `messages/en.ts` / `zh.ts` 或对应 `*-en.ts` / `*-zh.ts` 双语添加。
5. **补测试并验证。** 天罚测试示例：`aeons-end-engine/src/tests/wave9-crooked-mask.test.ts`、`wave9-oracle-of-filth.test.ts`；基础牌与天罚牌库数量/分层断言在 `aeons-end-engine/src/tests/stage1.test.ts:34-64`（如 43 张基础牌、22 张 Wave 9 基础牌、Crooked Mask 11 张腐化/24 张牌库、Rageborne 24 张牌库/6 张 Strike，新增内容改变这些数量时同步更新）。新建测试文件要在 `aeons-end-engine/scripts/run-stage7-test.cjs:38-63` 增加 `require`。最后运行：
   ```powershell
   cd aeons-end-ui
   npm run generate:images
   cd ..\aeons-end-engine
   npm test
   cd ..\aeons-end-ui
   npx vue-tsc --noEmit
   npm run build
   node scripts/check-content.mjs
   ```
   视觉或交互（子棋盘、专属牌堆操作、新决策类型）同时补受影响的 Playwright 用例并更新 `ui/ui-guide.md` 的 Gallery 说明。运行 `node scripts/check-content.mjs` 会确认已注册天罚/卡牌都有可用图片和卡牌中文名；`--allow-missing` 可用于只记录基线。

## 当前规则范围

产品当前实现固定两名不同 Mage 对抗一名 Nemesis 的场景。Turn Order 一轮六个位置（每位 Mage 两个、Nemesis 两个）；1、3、4 人流程暂未实现。Wave 9 的 22 张 Basic Nemesis Cards 已加入共享基础牌池；Crooked Mask、Oracle of Filth、The Timeless、Twice-Dead Prophet 和 The Terror in Brass 已接入。其他未接入内容见 [design/wave9-plan.md](design/wave9-plan.md)。

稳定玩家 ID、重复选择校验和当前 v4 本地存档格式都由引擎/前端数据类型管理；不要在新功能中写死 `p1/p2` 或绕过现有创建入口。为兼容旧数据，浏览器存储键仍为 `aeons-end-saves-v3`，读取与恢复必须统一经过 `game-persistence.ts` 和 `engine/save-migrations.ts`。损坏或未来版本条目要保留原数据并报告结构化问题，不得静默删除；存储配额或权限失败不能中断内存中的对局。

## 验证命令

```powershell
cd aeons-end-engine
npm test

cd ..\aeons-end-ui
npx vue-tsc --noEmit
npm run build
npm run test:e2e -- --workers=2
```

`npm run build` 会先生成图片导入映射。Playwright 适合验证交互、决策、几何位置与动画状态；最终观感仍需在桌面浏览器中检查。当前 E2E 回归基线及已知复跑差异见 [E2E 基线记录](aeons-end-ui/tests/E2E_BASELINE.md)。E2E 开发服务器固定英文并保留旧用例的 Setup 直进入口；主菜单测试使用 `/?main-menu=1`，中文路径使用 `?lang=zh`。不要仅为迎合窄屏而增加布局分支；目标窗口见 [UI 开发指南](ui/ui-guide.md)。

牌库数组 `[0]` 是顶牌：抽牌用 `shift()`，放到弃牌堆顶用 `unshift()`。用户可见文字通过 `src/i18n/` 提供中英文，代码标识符和注释用英文，内部说明文档可用中文。

## 本地试玩更新包

发布 `friend-preview` 的本地试玩版本前，在 `aeons-end-ui/` 运行 `npm run build:local-demo`，并提交生成的 `local-demo-site/` 与根目录 `local-update-manifest.tsv`。更新清单由 `scripts/generate-local-update-manifest.mjs` 生成，列出本地网页、图片和启动服务脚本的相对路径、大小与 SHA-256；不要手工编辑。玩家的启动器从 GitHub `friend-preview` 分支读取清单，只下载发生变化的文件。

`Play Aeon's End Demo.cmd` 与 `update-local-demo.ps1` 是自动更新器的启动引导文件，不包含在增量清单中，以免更新进程替换自身或正在执行的 CMD。修改这两个引导文件后，玩家需要重新获取最新启动文件；应用界面和图片仍可通过自动更新增量下载。
