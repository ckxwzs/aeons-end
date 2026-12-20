# 项目总流程与路线图｜Preview 13 候选后（2026-12-20）

**两条线同步交付。** 分享线优先固定网址与朋友异地私网，之后逐区统一棋盘、完善房间。游戏线从现在起复核已有角色和卡牌、补第九季缺口、按盒制作第二至第八季；不等公网服务器，不等整套棋盘重写。阻断对局、丢档、泄露暗牌的问题优先于加内容。下列编号是工作包，不是已完成项或日期承诺。历史 P0–P4 及 Preview 12 及以前的路线状态仅作历史；当前候选状态以本页「现状与资料入口」和 [HANDOFF.md](HANDOFF.md) 为准。开发与验收通则见 [HANDOFF.md](HANDOFF.md)。

## 交付顺序（建议，每行可拆为多个试玩版）

| 批次 | 分享与平台 | 玩家实际能玩的新增内容 | 交付证据 |
|---|---|---|---|
| 下一批 | A1 静态候选已完成（preview-13，未上传）；A2 待授权；B 真实跨机实测（当前仅回环模拟）；C 决策/动效仍分模式收敛 | E1 先修高风险法师、E2 第一季互动缺陷；G1 首批已确认汉化 | Preview 13 静态 36 项/运行 19/19、在线 38 项、邀请 9/9（`D/verify/platform13/final/`）；跨机记录、角色勾检表、汉化差异 |
| 第二批 | B1/B2 私网邀请真实局域网与 Tailscale 跨机；C1 共享渲染已落地（`BattleBoard.vue` + 双适配器） | 完成 E1 全 22 人核对、E3 第九季首个新增天罚；同步盘点第二季 | 两端同局记录、天罚实际触发录像、第二季差异表 |
| 第三批 | C2 市场与裂隙、D2 分盒清单 | E3 另一名天罚、F2《永恒之战》可玩样例、G2 专属教学 | 独立盒与混搭双端开局、一次完整挑战回放 |
| 第四批 | C2 其余区域、C3 动效收敛、D1 等待大厅 | F2 主盒收尾与两个小扩，G3 本地自定义挑战 | 逐盒对账、异常恢复、跨盒通关和失败样例 |
| 长期 | 维持固定地址、私网与离线包 | F3–F9 普通对战和独立战役，G4 体验打磨 | 每盒分开公布覆盖率和未验项，按 H 发布 |

若托管、异地设备或印刷资料暂缺，只暂停对应验收；可继续已具备条件的内容包。每批至少给出一项用户能亲自验证的玩法变化，不能只交架构或卡图。

## 现状与资料入口

正本 `D:/UserData/AeonsEnd/project`；下文 D 为 `D:/UserData/AeonsEnd`。最新候选为 `D/releases/preview-13/Play.bat` 与静态站 `D/releases/preview-13-static/`、`D/releases/preview-13-static.zip`（未上传）；上一版 `D/releases/preview-12/Play.bat` 与旧包保留供回滚/历史对照。尚无本项目已验证的公开网址、跨机或公网对战。Git HEAD 为 `733237e`（Preview 12 源码快照）；Preview 13 平台线改动仍在工作区未提交，旧基线 `f06149e` 仅作历史，不能拿上游分支直接发布 Preview 13。

| 已核对项 | 现状与证据 |
|---|---|
| 玩法 | 单机/同屏 1–4 人；联机 2–4 座，含第一季和第九季已有内容；默认仍为本机回环，LAN/Tailscale 启动器入口仅回环模拟、未跨机实测。创建即开局，法师随座位绑定，房间在内存中。`D/research/ascension/preview12.md` |
| 注册 | 335 个卡 ID、22 法师、11 个可见天罚（12 个内部定义，含兼容假面）。常规市场 77 种：基础 27、地底深处 8、不可名状 7、第九季 35；另 2 种天罚专属供给。图鉴占位不算可玩。 |
| 汉化 | 本次 `check-content.mjs` 与校对目录复核：缺游戏图片 0；缺中文图 193、缺名 85，重叠 46，去重 232。`Card Review.bat` 仅供本机使用。59 张已确认不重复送审；不代拟待定名称。 |
| 平台候选 | Preview 13 双包由 `D/tools/package_platform.py preview-13` 经 `--dry-run`/`--create`/`--verify` 生成并校验：在线包 922 文件（engine 85、launcher 3、server 9、site 806、ws 19，含 `net-policy.cjs`）、静态站 804 文件 + ZIP（195,313,276 字节）及两份清单（`releases/preview-13.platform.manifest.json`、`releases/preview-13-static.manifest.json`）。最终包回环实测：静态 36 项（0 WS，`127.0.0.1:5396` 纯静态）、在线 38 项（`5411/5412` 仅回环）、邀请流程 9/9；日志 `D/verify/platform13/final/`。未上传、未部署，需素材分发/托管授权。 |
| 回归 | Preview 13 最终证据（源码冻结，Git HEAD `733237e`）：引擎测试（含 526 步回放摘要 `82e82d302d6e395a`）、服务端 89/89、启动器 7/7、vue-tsc、普通/static 构建、`verify:static`（804 文件）、静态运行 19/19、Chromium 383/383（端口 5394）全部通过；最终包静态 36 项、在线 38 项、邀请 9/9。日志 `D/verify/platform13/final/`。Preview 12 证据（服务端 78/78、365/365、胜局 526 步、生产冒烟 16 项）见 `D/verify/nemesis12/final/` 与 `D/verify/preview-12/`，仅作历史。 |
| 规则 | `D/research/nemesis-mechanics-audit.md` 是天罚实战复核；`D/research/audit/AUDIT_REPORT.md` 是早期第一季差异。Warper 分伤和 Slag Horror 玉去向仍看 `game-rulings.md` 待裁定项。 |
| 内容 | `D/research/wiki-content-inventory.md`、`D/research/tts-content-inventory.md` 用于查盒、素材和版本；统计有时间差，以运行时注册表、原卡和规则书为准。 |

## A｜固定网址，先交付不用装游戏的版本

**A1 本地先做（preview-13 候选已完成，未上传）**：以 `aeons-end-ui` 的 `build:static` 产物 `dist-static/` 作为独立静态站点根，不依赖本地 `/image-database/` 的 `local-demo`。静态模式可玩单机、同屏、教学、图鉴、导入导出；联机入口说明需私网房主邀请，不向访客的 `127.0.0.1` 发起连接。发布只包含运行所需资源；`verify:static` 检查调试入口、源映射、校对数据、机器路径和服务端文件均不外发。当前候选 `releases/preview-13-static/`（804 文件）与 `preview-13-static.zip` 已通过 `verify:static`、静态运行 19/19 与最终包静态 36 项（回环 5396）；尚未上传或部署。

**A2 授权后发布**：固定 HTTPS 生产地址始终指向最新通过验收的整包，不是每次都换链接，也不是发布未验证工作区。候选 [Cloudflare Pages](https://developers.cloudflare.com/pages/platform/limits/) 或已有静态托管；本次静态 804 个文件、约 186.3 MiB，ZIP 195,313,276 字节。先确认素材分发权、公开或受限范围、托管账号和实际访问速度，再按平台限制选上传方式；真实 HTTPS 托管缓存头、访问速度与跨设备访问尚未验证。无需先买游戏服务器。未获授权不上传。

**验收**：全新浏览器与手机用同一链接能完成开局、操作、存读、放大卡图；房主电脑关闭后仍可单机。首页和版本描述及时重新验证，指纹资源长缓存；对局中不强刷，回菜单提示更新。演练同址升级与回滚，验证旧存档及回放；旧标签不能因丢失旧资源而中断。存档按浏览器和来源隔离，换网址前提供导出导入，不承诺云同步。

## B｜P2P 远程局域网，房主电脑主持

**现状（2026-12-20，仅回环模拟）**：`launcher/launch.cjs` 已实现默认回环、显式 `--lan-host` 私网地址（仅绑定选定私网地址与回环、精确 Host/Origin）和 `--tailscale-host` / `--tailscale-serve` 精确 `*.ts.net` 主机名入口（网关保持回环，不执行 `tailscale` 命令、不启用 Funnel）；`launcher/launcher.test.cjs` 7/7 通过，但 LAN 仅在 `127.0.0.1:5372` 模拟，Tailscale 仅验证回环下的主机名/Origin 校验，未真实运行 Tailscale Serve、未真实局域网/Tailscale/真机跨机实测。最终包在线验证（5411/5412）也为回环。未修改防火墙/路由器/网络绑定。

**B1 私网原型**：优先选择玩家已有的组网工具。默认候选 [Tailscale Serve](https://tailscale.com/docs/features/tailscale-serve)，不是公开 Funnel。房主运行本地 Node 权威引擎；玩家先加入获准私网，再打开房主分享的私网 HTTPS 邀请。底层尽可能 [P2P 直连，必要时中继](https://tailscale.com/docs/reference/connection-types)，不是浏览器 WebRTC，也不保证每次直连。无需自购公网游戏服务器，但需要组网服务和在线房主。不要向玩家索取账号凭据。

保留默认回环模式。另设明确开启/停止的私网入口：本机网关同时提供与 A 相同版本的页面和同源 `/ws` 升级，代理到本机权威服务；先实测代理对 WebSocket、Host、Origin 的行为。修改发布启动器来源、`aeons-end-server/server.cjs`、`aeons-end-ui/src/game/useOnlineRoom.ts` 的回环限制时按模式校验精确来源，不全局放宽。不要从公开 HTTPS 页面直连 `ws://` 私网地址，不开放开发服务器、磁盘目录或校对服务。邀请不含座位令牌。默认不改防火墙、路由器或网络绑定。

**B2 验收**：两台设备分别处于不同网络，实测建房、加入、出牌、跨天罚选择、切后台恢复、断网重连、拒绝越权、重复操作去重；记录直连或中继及延迟，另测 3–4 座。非成员不可访问；房主退出时明确告知房间失效。只能同机验证时标为待跨机。公开试玩链接和私网邀请是两个用途；如要求完全免安装同一公开链接开房，另评估信令和中继，非本阶段承诺。

## C｜一个战斗棋盘，两种状态来源

**现状（2026-12-20）**：共享渲染已落地：`App.vue`（单机/同屏，`game/battle-board/local-adapter.ts`）与 `OnlineRoom.vue` → `OnlineBoard.vue`（联机，`game/battle-board/online-adapter.ts`）共同挂载 `components/battle-board/BattleBoard.vue`，共享 Nemesis/市场/玩家/裂隙/预览等子组件；旧 `components/online-board/OnlineBoard*.vue` 已移除。决策仍分模式适配：本地 `CardDecisionModal.vue` 读取 `useGame()` 的 `pendingDecision`，联机 `BattleDecisionPanel.vue` 读取服务端投影；两者复用 `DecisionSharedActions.vue`、`decision-shared.ts` 等共享部件。动效仍分模式适配：本地 `useGame.ts` 使用引擎 `CardMoveEvent` 队列，联机 `OnlineBoardMotion.vue` 消费 `projection.cjs` 按座位脱敏的 `cardEvents`（序去重/缺序重同步）；飞行原语共享。相关回归 `battle-board-parity.spec.ts`、`battle-board-fixes.spec.ts`、`decision-shared.spec.ts`、`nemesis-shared-board.spec.ts` 通过。

以下 C1–C3 为历史路线基线（Preview 13 前），当前进度以本段与代码为准。A/B 不等整页重写。A 期间先定兼容测试，B 稳定后逐块替换。保留 WebSocket 与共享 TS 引擎，不为模仿参考站改传输。

```mermaid
flowchart LR
  Board[共享棋盘] -->|行动意图| Adapter{模式适配器}
  Adapter --> Local[单机 useGame 与本地引擎]
  Adapter --> Remote[联机 useOnlineRoom 与权威服务]
  Local --> View[可见状态、合法行动、决策和事件]
  Remote -->|按座位过滤| View
  View --> Board
```

- **C1 最小试点（历史基线）**：以 `App.vue` 与 `OnlineRoom.vue` 两条入口为起点，先共用手牌展示与出牌操作。固定同一牌局，打出水晶再打出带选择的宝石，比较合法行动、可见资源、一次决策、结果及重连。适配器分别调用现有 `useGame.ts` 和联机 `snapshot/act`（现为 `OnlineBoard.vue` 内部的 `online-adapter.ts`）；不要让浏览器加载 Node 权威模块或给联机伪造完整 GameState。
- **C2 分区迁移**：手牌 → 市场和购买 → 裂隙、施法与目标 → 天罚、轨道和专属牌堆 → 复杂决策。先复用 CardSurface、BreachArtwork、NemesisSubBoard。每区同时验证单机、同屏、双客户端和触屏，再移除旧渲染。房间管理、单机撤销与存档权限留在各自模式。
- **C3 动效**：本机沿用 CardMoveEvent；联机在 `match.cjs`、`projection.cjs`、`decision-view.cjs` 增加按座位脱敏的事件，按房间、行动序号和事件序号去重。拒绝旧快照，缺序时重同步；重连不补播整局。测试暗牌不通过事件、DOM、预览或日志泄露，慢动画不阻塞权威进度。以幼虫分摊、漩涡暗牌、双裂隙、腐化为跨区验收。

## D｜房间体验与开局配置

- **D1** 建房与开局分离：房主选盒，玩家自选座位与法师，准备后开局；配置变更取消准备。覆盖重复选人、断线占座、房主离开、版本不兼容。优先让固定朋友可玩，不要求账号或公共大厅。
- **D2** 将 `online-content.ts` 和 `room-content.cjs` 的分盒信息收敛为同一份可校验清单，服务端独立复验。支持按盒快速选择及分项配置法师、天罚、市场、基础天罚池；显示数量与不足原因，存储版本化预设。 当前第九季 35 种市场牌共用 wave9；先核对主盒和两扩展 21/7/7 归属。验证关闭某一小扩后手选、随机和补位都不混入该盒，旧配置仍可读。

## 现行内容开发路线（2026-12-20 起）

上一节 A–D 解决“怎么分享、怎么联机、怎么共用棋盘”。本节补充“接下来具体完善哪些游戏内容”。两条线并行：分享/联机不阻塞内容补全；内容补全不等待公网服务器。

### E｜已有内容先做完整

#### E1 法师专项

按风险分批复核现有 22 名法师。每位都要核对：起手、牌库顺序、裂隙朝向、生命、充能、能力窗口、专属牌/牌库、合法目标、多人平局、单人盟友、力竭、存档恢复、联机投影和可见操作入口。

优先顺序：

1. `jian`、`mist`、`kadir`、`adelheim`、`phaedraxa`、`malastar`、`zhana`：重复施法、盟友目标、非本人回合响应、双裂隙准备。
2. `nook`、`indira`、`dezmodia`、`remnant`、`stake`、`wolf`、`inco`、`qu`、`tressa`、`yan_magda`：交换区、特殊裂隙、知识、厄运、形态、专属牌库、宝藏和升级。
3. `brama`、`xaxos`、`lash`、`nym`、`reeve`：治疗、回合顺序、弃天罚顶牌、不同仆从目标和多人选择。

每位法师至少需要一条正常发动测试和一条被阻止/中断/恢复测试。引擎能执行但玩家找不到入口，仍算未完成。

#### E2 现有卡牌与天罚

按 65 张初始/特殊卡、79 种市场目录、191 张天罚牌逐项对账。分别记录规则、实体数量、素材、中文名、图鉴、单机、同屏、联机、回放状态。

重点复验：

- 甲壳女王连续集群、幼虫分摊伤害、受伤触发和五档边界。
- 部落女巫穴居人分类、混合体和强制目标。
- 破灭之王污染轨迹跨格推进与污染玉耗尽。
- 任性之物对齐、错位伤害、强制攻击与双裂隙。
- 两版扭曲假面腐化牌时点、隐藏信息、空堆和增强差异。
- 狂怒之裔猛袭顺序、暴食王子吞噬与买回。
- 污秽神谕、永恒者、两度亡者先知、黄铜恐魔的专属牌堆、轨道和终局。

每个缺陷都要有：最短复现状态、卡面/规则来源、预期行为、实际行为、引擎测试、浏览器操作测试和联机测试。Warper 分伤及 Slag Horror 的玉去向在 `game-rulings.md` 标为待裁定，未有可靠依据前不擅自改口径。

#### E3 第九季补缺

第九季已接入的内容先完成质量核对，再补未接入条目：

- Beyond the Breach：核对 `Wayward Reflection`、Friends、Foes、Banner。
- The Surface：核对已映射的 Timeless 及相关内容。
- The Returned：补 `Rampaging Vin` 前先确认与既有天罚的版本关系。

同名角色必须按印次、面板、起手和规则区分；重印版不得被当成新角色重复计数。只有完成正式注册、素材、图鉴、规则、单机、联机和回放，才算接入。

### F｜后续赛季按“完整样板盒”推进

不按“先把所有卡登记进去”推进，而按一盒一个完整纵向样板。

| 阶段 | 内容 | 最小交付 |
|---|---|---|
| F2 | War Eternal | 1 名法师、1 个天罚、一套合法九堆市场（若借用其他盒，标明混搭试点）、一个完整对局、一个固定种子回放 |
| F2.1 | War Eternal 收尾 | 8 法师、4 天罚、27 供给组及基础牌池，纯本盒和第一季混搭 |
| F2.2 | The Void | 2 法师、2 天罚、8 供给组，扩展开关、专属机制和联机选择 |
| F2.3 | The Outer Dark | 2 法师、2 天罚、11 供给组，版本差异与多人规则 |
| F3 | Legacy / Buried Secrets | 剧情限定内容、成长、解锁、章节存档与分支隔离 |
| F4 | The New Age / Shattered Dreams / The Ancients / Into The Wild | 远征、宝藏、升级基础天罚、战后奖励 |
| F5 | Outcasts 及两个扩展 | 特殊防守目标、替代胜负、专属牌区 |
| F6 | Legacy of Gravehold / The Ruins | 跨章节角色与规则迁移 |
| F7 | Past and Future / Origins / Evolution | 多扩展依赖、宝藏、升级和远征组合 |
| F8 | The Descent / The Caverns / The Abyss / Tales of Old Gravehold | Friends、Foes、Banner 及多人控制权 |
| F9 | Beyond the Breach / The Surface / The Returned 回补、Digital / Promo | 先核版本和授权，再接入数字版差异及促销内容 |

第二季目标为 12 个法师条目、8 个天罚条目、46 个供给组，不等于净新增数。先核对 Dezmodia、Indira、Remnant、Yan Magda 与第九季重印差异，另核 Mist、Xaxos 的不同版本。规则一致时共享定义并保留盒别；规则不同用独立版本 ID，保留旧回放。建议先以 Garu、Gate Witch 做完整样例，再补其余内容。

第二季不是一次性大批量迁移。建议先交付 `War Eternal` 一个完整可玩样板，确认数据、规则、素材、图鉴、市场过滤、联机和回放都只需维护一份，再复制到后续盒。

### 模式与战役里程碑（非已实现）

- G2 专属教学：甲壳女王集群、双裂隙强制施放各做一局可跳过的实操练习；有错误提示，退出不污染正式存档。
- G3 自定义挑战：先用配置码分享版本、盒、难度、法师、天罚、市场和种子，导入显示缺包原因；同版本复现相同开局，不携带私人存档或座位令牌。再做本地每日挑战、战绩、复盘与重试，无需公共排行。
- F4 远征：先用新纪元串起两场战斗，验证战后奖励、宝藏和升级基础天罚只结算一次；重启后从选敌或奖励环节继续。
- F3/F6 传承：先盘点可独立对战的内容，完整剧情单独排期。分支、成长、失败续局、重开及章节迁移各有测试；未解锁剧情不进入普通随机池或图鉴。建议第二季后先做 F4 远征，再做 F5/F7/F8；不强制按季号串行。

### G｜汉化与体验并行

- G1 先从 39 张已有中文图缺名的牌开始，再处理 46 张图名都缺、147 张仅缺图；使用 `Card Review.bat` 和 `scripts/card_review/apply.py` 先预览已确认项；中文名没有可靠来源时保留英文，不能自行编造。
- 优先级：高频基础牌 → 法师专属初始牌 → 天罚规则牌 → 市场牌 → 低频扩展牌。
- 新盒素材使用 `scripts/import_season_pack.py` 的 `validate → preflight → review → import --apply`；人工确认页与实际回填分离。
- 教学补充“为什么不能结束阶段”“强制与可选准备效果”“天罚特色机制练习”。
- 图鉴按盒、费用、类型、机制和收录状态筛选；折叠长列表，旧版重印只显示首选入口但保留存档兼容。
- G4 每批记录首屏传输、开局耗时、解码重试和长局动效积压；验证 1366×768、390×844、真实触屏条件和减少动态效果；卡图采用缩略图按需大图，不把全扩展原图打进首屏。

### H｜内容完成闸门

一盒或一组内容必须同时满足：

1. 规则来源已记录，版本/重印关系已确认。
2. 所有数据 ID 唯一，初始/市场/天罚专属牌区分正确。
3. 卡图、面板、配件、中文名和缺口清单可追溯。
4. 开局能选，随机和扩展过滤不混入关闭内容。
5. 卡牌效果能通过真实玩家操作触发，非法选择被拒绝。
6. 单机、同屏、触屏和联机路径均有专项测试；不适用模式写明原因。
7. 存档、撤销、旧回放、种子和多人数量边界通过。
8. 图鉴、帮助、日志、公开投影和隐藏信息同步。
9. 引擎测试、服务端测试、类型检查、生产构建和相关浏览器测试通过。
10. 新内容进入独立试玩包并通过 SHA-256、冷启动和最小实战。

未通过上述闸门的内容可以保留为“资料已收集”或“开发中”，不能标成已收录可玩。

### I｜与分享和联机的关系

固定网址 A1 已交付 Preview 13 静态候选（未上传），A2 等授权后发布；P2P B1/B2 以 Preview 13 候选内容为基线，当前仅回环模拟，需真实局域网/Tailscale 与真机跨机实测。统一棋盘共享渲染已落地（`BattleBoard.vue` + 双适配器），决策与动效仍分模式适配，后续继续收敛；旧路线状态仅作历史。内容开发 E/F 与 A/B/C 并行，但每次新增内容必须接入统一状态视图、合法行动、决策和动效事件，不能只添加单机页面或只添加静态图鉴。

自建公网权威服务器、账号、云存档、公共匹配和排行仍暂缓，等待服务器和明确授权。

## 参考资料如何使用

`D/research/ascension/`：`index.md` 和 `desktop/`、`mobile/` 为游客实测与 39 张截图，`transport-study.md` 为公开客户端长轮询设计，`frontend-study.md` 为五项静态研究。两者都不是登录后实测。借鉴规则与展示按 ID 分离、组盒数量校验、类型效果复用、动作驱动动效、缩略图与按需解码；不复制外站源码、美术、数据，也不据此推断后台实现。先测首屏请求、解码与内存，再决定是否拆分牌包。

---

<details>
<summary>历史方案（2026-12-18，以下统计、阶段状态和路径均已过期，仅供追溯）</summary>

更新时间：2026-12-18

这份文件说明项目现在处于什么位置、每个阶段怎么推进、以及改动如何验证。规则与代码约定仍以
[`AGENTS.md`](AGENTS.md)、[`dev-guide.md`](dev-guide.md)、[`game-rulings.md`](game-rulings.md)
和 [`ui/ui-guide.md`](ui/ui-guide.md) 为准，本文件不重复它们的细则。

## 1. 现状快照

以下数字来自当前工作副本的实跑与源码统计，不是估算。

| 项目 | 现状 |
| --- | --- |
| 卡牌 | 256 张（玩家牌 125 + 天罚牌 131） |
| Mage | 18 位（Wave 1 八位 + Wave 9 十位） |
| Nemesis | 7 个（Wave 1 两个 + Wave 9 五个） |
| Breach | 美术 7 套；共 71 个裂隙槽（17 位 Mage 各 4 个，Stake 3 个） |
| 可选 Wave | 2 个（Wave 1、Wave 9） |
| 人数 | 引擎与界面均支持 1–4 人：1/2/3/4 人开局、同屏交接（hotseat）与视角切换、单人特殊规则（盟友、力竭）、按人数推导回合顺序 |
| 市场 | 固定 9 张（3 Gem / 2 Relic / 4 Spell） |
| 界面语言 | 中英双语，类型安全 i18n，en/zh 键集合由类型检查和浏览器测试校验 |
| 存档 | v4，浏览器键仍为 `aeons-end-saves-v3`，读取统一经 `game-persistence.ts` + `engine/save-migrations.ts` |
| 教学 | 10 步引导，由真实操作推进 |
| 偏好 | 语言、动效速度（正常/快速/即时）、减少动态效果、主题、音效 |
| 回放 | 引擎原子命令记录 + 逐步摘要校验；只读回放棋盘、播放控制、JSON 导出/导入 |
| 联机 | 本机回环 WebSocket（`127.0.0.1:5197`），2–4 座，仅 Wave 1 Mage/Nemesis，内存房间、按座位投影与重连；未开放跨机或公网服务 |
| 移动端 | 触屏交互与手机窄屏布局已做 Chromium 模拟专项，未做真机验收 |
| 音效 | 游戏事件音效与偏好开关 |
| 缩略图 | 256 张 288px WebP 缩略图按需加载，放大时再取原图 |
| 引擎测试 | 26 个测试文件，`npm test` 全通过 |
| 服务端测试 | `npm test` 51/51 通过，含四人集体选牌隔离、胜局重放 |
| E2E | 73 个 spec；四档难度与 TTS 中文卡图导入后完整回归 319/319 通过 |
| 源码规模 | 引擎约 3.1 万行，UI 约 3.3 万行，服务端约 0.5 万行 |
| 素材 | 663 张原图（611 JPG、52 PNG），共 347,386,873 字节；256 张 WebP 缩略图另占 5,938,388 字节。素材目录其余 8 个文件不是图片 |
| CI | `.github/workflows/ci.yml`：引擎测试 + 素材映射校验 + 类型检查 + 构建 + Playwright |

未具备的能力：跨机 / 公网联机与线上部署、Wave 9 联机、真机移动端验收、卡面图片中文化。

## 2. 总流程

任何功能或内容改动都走同一条流水线。流程图描述的是阶段与闸门，不是时间承诺。

```mermaid
flowchart TD
    A[需求或缺陷] --> B[读 AGENTS.md / dev-guide.md / game-rulings.md / ui-guide.md]
    B --> C[现状调研：记录文件与行号]
    C --> D{是否改规则或数据}
    D -- 是 --> E[在 documents/ 查卡面原文与勘误]
    D -- 否 --> F[直接定位代码]
    E --> F
    F --> G[建立回滚点：快照或备份]
    G --> H[最小改动实现]
    H --> I[本地验证闸门]
    I --> J{全部通过}
    J -- 否 --> K[按失败症状定位根因] --> H
    J -- 是 --> L[更新基线与文档]
    L --> M[交付：说明改动、验证结果与剩余限制]
```

验证闸门是固定顺序，前一步失败不进入下一步：

```mermaid
flowchart LR
    V1[引擎 npm test] --> V2[vue-tsc --noEmit]
    V2 --> V3[npm run build]
    V3 --> V4[Playwright 完整回归]
    V4 --> V5[桌面浏览器人工观感检查]
```

改动类型与必须跑到的闸门：

| 改动类型 | 引擎测试 | 类型检查 | 构建 | 完整 E2E |
| --- | --- | --- | --- | --- |
| 引擎规则 / 卡牌数据 | 必跑 | 必跑 | 必跑 | 必跑 |
| UI 组件 / 交互 | — | 必跑 | 必跑 | 必跑 |
| 仅 i18n 文案 | — | 必跑 | 必跑 | 必跑 |
| 仅文档 | — | — | — | — |

## 3. 阶段路线图

阶段按「先让已有内容完整，再扩能力」排序。P0、P1 已完成，P2 起为待办。

```mermaid
flowchart LR
    P0[P0 工程基线<br/>已完成] --> P1[P1 产品化<br/>已完成]
    P1 --> P2[P2 中文化收尾<br/>进行中]
    P2 --> P3[P3 体验对齐 BoardOL]
    P3 --> P4[P4 能力扩展]
```

### P0 工程基线（已完成）

目标：让改动可验证、可回滚。

- 引擎测试、CI 工作流、素材映射校验（生成结果必须与仓库一致）。
- 结构化决策与结构化日志，替代按英文整句匹配。

验收：`npm test`、`vue-tsc --noEmit`、`npm run build`、完整 Playwright 全部通过。

### P1 产品化（已完成）

目标：补齐一个可交付试玩版应有的产品能力。

- 中英双语界面与语言切换。
- v3→v4 存档迁移，损坏或未来版本条目保留原数据并结构化报告。
- 动效速度与减少动态效果设置。
- 引导教学。

验收：209 项 E2E 全通过；`E2E_BASELINE.md` 记录连续两轮结果。

### P2 中文化收尾（进行中）

目标：消除中文界面下仍会露出的英文。缺口按面积排序：

| 缺口 | 规模 | 说明 |
| --- | --- | --- |
| 引擎动态决策提示 | 已接入描述符或详情键 | 内部动画等待不向玩家展示，旧档可回退英文 |
| 引擎日志 | B4 收尾新增 180 个双语键 | 186 处调用；以原始英文为兼容回退 |
| 卡牌中文名 | 256 张中缺 66 张（译名表 0/66） | 天罚牌 61 张（131 张中 70 张已有中文）+ Tressa 态势 5 张；用户已确认可后补 |
| Mage 技能名 | 18 个已映射 | 新的技能确认与结束回合提示按法师 ID 翻译；旧提示保留原文兜底，纯文本日志另计 |
| 主阶段操作提示 | 15 个分支使用 14 个双语键 | 两个激活卡牌分支共用一个键；同一提示可切换语言 |
| UI 硬编码英文 | A1 已接入四个组件和子棋盘 | 主题专名保留英文；开发入口不在本批范围 |

用户提供的补丁仅用作参考，不视为官方译名表。66 个缺译卡名已确认由用户后补（当前 0/66），其余术语以项目内部一致为准。

验收：中文界面下不出现英文提示与日志；`p1-product.spec.ts` 的双语键对齐用例继续通过。

### P3 体验对齐 BoardOL

BoardOL 的能力基线是：免下载免注册、规则自动结算、单人 / 同屏 / 联机、电脑 / 平板 / 手机三端。
当前项目在前两项已达标；多端、多人、音效、回放和本机联机已补，剩余差距集中在跨机部署与真机验收。

| 能力 | BoardOL | 本项目 | 差距性质 |
| --- | --- | --- | --- |
| 规则自动结算 | 有 | 有 | — |
| 浏览器即玩 | 有 | 有 | — |
| 教学引导 | 视频 + 规则动画 | 10 步文字引导 | 可补图文与动效 |
| 触屏 / 平板 / 手机 | 有 | 触屏与手机布局已有 Chromium 模拟专项 | 未做真机验收 |
| 同屏多人 | 有 | 1–4 人同屏交接与视角切换 | — |
| 回放 | 有 | 命令记录、逐步摘要校验与只读回放查看器 | — |
| 联机 | 有 | 本机回环 WebSocket 2–4 座（Wave 1）、按座投影与重连 | 需跨机 / 公网部署与 Wave 9 联机 |
| 音效 | 有 | 事件音效与音效开关 | 音乐未做 |
| 创意工坊 | 有 | 无 | 远超单机试玩范围 |

已完成顺序：音效 → 触屏与手机适配 → 1/3/4 人流程与同屏视角切换 → 本机联机。多人流程已在规则层
把 `ScenarioConfig.playerCount` 扩为 1–4，`buildScenarioTurnOrder` 按人数推导回合顺序牌组。
联机目前只有本机回环服务端（内存房间、仅 Wave 1），跨机或公网部署需要另行授权与运维方案。

### P4 能力扩展

- 卡面图片中文化（素材 357 MB，需外部汉化流程，见 `cardcn/` 工作流）。
- Wave 9 未接入内容：Friends、Foes、Banner cards（见 `design/wave9-plan.md`）。
- Windows 桌面客户端（已有 `aeons-end-desktop/` 与 `design/electron-desktop-client-plan.md`）。

## 4. 与上游、线上版的核对结论

核对日期 2026-12-16，方法见第 7 节。

**上游 `friend-preview` 分支：内容无缺失。**

- 上游自 2026-12-14 快照以来零改动。
- 上游相对本地没有任何「仅上游有」的文件；本地是上游的超集。
- 卡牌、Mage、Nemesis、Breach 的 id 集合两侧完全一致。
- 引擎类型定义只增不减，文档无章节被删。

唯一一处规则差异是 Omen Loop：上游要求「有脉冲标记 **且** 友方有未开启裂隙」才能发动可选效果，
本地只保留脉冲标记条件。卡面原文（`documents/wave9/relics/relics.md`）写的是
「You may lose 1 pulse token. If you do, any ally draws a card.」，没有裂隙条件，因此本地实现
与卡面一致，上游多出的条件偏离卡面。这是本地有意修正，不需要回退。

**线上试玩 `https://aeons-end-demo.xiaoas.xyz/`：落后于本地一个阶段。**

线上为 v0.1.0 PREVIEW，全英文。实测内容与本地一致（18 Mage、7 Nemesis、256 张卡、2 个 Wave、
固定 9 张市场卡、固定 2 人），346 个图片资源全部可访问，无控制台报错、无破图。

线上缺失、已在本地完成的：中文界面与语言切换、v4 存档与迁移、动效设置、引导教学。

线上缺陷：空存档提示引用了不存在的「Save & Exit」按钮；`<html lang="zh-CN">` 与全英文界面不符
（本地已由 `applyDocumentLocale` 按实际语言同步）；慢网下开场天罚揭示遮罩长时间无法关闭。

## 5. 本轮改动

| 文件 | 改动 | 原因 |
| --- | --- | --- |
| `aeons-end-ui/src/i18n/messages/en.ts`、`zh.ts` | 空存档提示改为说明自动存档 | 原文引导玩家点击界面上不存在的按钮 |
| `aeons-end-ui/src/components/CardDecisionModal.vue` | 即时选牌分支改用 `displayCardName` | 该分支直接显示英文卡名，中文界面下露出英文 |
| `aeons-end-ui/src/components/CenteredDecisionPrompt.vue` | 预览卡名改用 `displayCardName` | 同上 |

验证：引擎 `npm test` 通过；`vue-tsc --noEmit` 通过；`npm run build` 通过；完整 Playwright
209 / 209 通过（5.8 分钟）。

## 6. 已知残留

- 卡面图片仍为英文，中文界面下卡图文字不翻译。
- 部分动态决策、纯文本日志及其技能名仍为英文。66 个缺译卡名（61 张天罚牌 + 5 张 Tressa 态势）译名表 0/66，待用户后补。
- 联机限本机回环与 Wave 1，房间数据在内存中，未提供跨机 / 公网联机或部署。
- 标准玩家胜局与天罚胜局均通过重放验证。种子 27 的中文胜局可导入 `D:/UserData/_tmp_aeons_demo/victory-27.json`。
- 调试面板、UI 画廊、子棋盘布局编辑器等开发入口未本地化，正常玩家流程不经过。
- 线上试玩版尚未部署本轮及此前所有改动。
- 本地 Git 基线为 `baseline-209`。素材库未纳入版本控制，恢复或在 CI 构建时需另行准备 `image-database/`。
- 2026-10-13 记录中被移除的 17 项历史失败 E2E 用例仍未恢复。

## 7. 核对与验证方法

上游与本地比对：

```bash
diff -qr <上游目录> <本地目录>          # 文件级差异
grep '^Only in <上游目录>' <差异文件>    # 仅上游有的文件
```

卡牌 id 用引擎实际导出统计，不靠正则扫描源码。正则会把效果选项 id（如 `gain_aether`、
`destroy`）误当成卡牌 id，也会漏掉 `id`/`name` 不在同一行的定义，实测两种写法都得出过错误数字。

```bash
cd aeons-end-engine
npx tsc <临时脚本>.ts --outDir <输出目录> --module commonjs --target es2020 \
  --moduleResolution node --esModuleInterop --skipLibCheck
node <输出目录>/<临时脚本>.js
```

在 Windows 上用 Git Bash 时注意：脚本里写 `/tmp/x.json`，Node 会解析成当前盘符根目录
（`D:\tmp\x.json`），而 bash 看到的是 `D:\Git\tmp\x.json`，两边路径不一致。临时文件统一用
显式绝对路径。

本地运行试玩版：

- 新版：`D:/UserData/_tmp_aeons_demo/preview-09/Play.bat`（已验收）。
- 第一版：`D:/UserData/_tmp_aeons_demo/试玩版-01`（已验收）。
- 开发运行：`aeons-end-ui` 下 `npm run dev`；联机房间需另起服务端，`aeons-end-server` 下 `npm start`（先构建引擎，再启动 `127.0.0.1:5197` 回环 WebSocket）。

标准验证命令：

```powershell
cd aeons-end-engine
npm test

cd ..\aeons-end-server
npm test

cd ..\aeons-end-ui
npx vue-tsc --noEmit
npm run build
npm run test:e2e -- --workers=2
```

E2E 基线与已知复跑差异见 [`aeons-end-ui/tests/E2E_BASELINE.md`](aeons-end-ui/tests/E2E_BASELINE.md)。

</details>
