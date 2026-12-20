# E2E 回归基线

## 当前基线（2026-12-18）

Chromium、2 workers 完整运行 **319/319 通过**（基础版 Crooked Mask 原版合入后 8.5 分钟；该轮未新增浏览器用例，引擎测试新增核心版腐化牌库与专家难度弃牌断言）。新增 `upcoming-content.spec.ts` 的 Wiki 数据一致性用例（104 法师/73 天罚/30 盒/10 赛季，未收录名单与旧占位表逐项一致）、赛季分组的“敬请期待”概览用例（30 盒、177 条目、已收录/敬请期待标记、中英文切换）以及 `codex.spec.ts` 的“赛季”页用例（30 盒、点击已收录天罚打开预览、赛季内搜索与无名单盒提示）。此前基线为 317/317（市场扩展开关与 1–4 号位法师选择统一）。覆盖旧双人 v4 读档续玩、回放跳转与跨会话摘要、五类双语帮助、1366×768 与 1440×900 布局、手机模拟和双浏览器联机。历史移除的 17 项未恢复，不计入分母。

## 历史基线（2026-12-15）

当时完整 Playwright 基线为 **209 项**。`p1-product.spec.ts` 的 7 项覆盖中文教学、偏好设置、未来版本存档保护、即时动效、历史日志语言切换、翡翠碎片决策语言切换，以及 Wave 1 和 Wave 9 消息表与缺键回退。

相较上一版 203 项，`decision-localization.spec.ts` 新增 4 项，验证脉冲伤害预览、旧存档英文回退及必选和可选摧毁数量；`action-log.spec.ts` 新增 2 项，验证购买、充能和裂隙操作的历史日志切换语言，以及操作失败时不会误报成功。

本地 Chromium 使用 2 workers 连续执行两轮完整测试。

| 轮次 | 结果 | 用时 |
| --- | ---: | ---: |
| 第一轮 | 209 / 209 通过 | 5.8 分钟 |
| 第二轮 | 209 / 209 通过 | 5.8 分钟 |

Inco 用例固定使用 Rageborne，避免额外随从引入施法目标选择。遮罩用例使用需要明确确认的专属牌库翻牌，普通天罚翻牌的点击继续行为由回合过渡用例覆盖。

引擎完整测试、`vue-tsc --noEmit`、素材生成与生产构建均通过。素材生成映射为 256 张卡牌、18 位 Mage、7 套 Nemesis mat 和 7 套 Breach。

2026-10-13 记录中曾被移除的 17 项历史失败用例仍未恢复。

## 运行方式

准备本地 `image-database/`、Node.js 22、Python 3.12 和带 WebP 支持的 Pillow。首次运行先在 `aeons-end-engine`、`aeons-end-server`、`aeons-end-ui` 分别安装锁文件依赖，在引擎目录执行 `npm run build`。联机用例自行启动回环服务，需保证 5197 端口未被试玩版占用。然后在 `aeons-end-ui` 目录运行：

```powershell
npm run test:e2e -- --workers=2
```

测试脚本会先执行 `generate:images`。webServer 固定 `VITE_DEFAULT_LOCALE=en`，并通过 `VITE_E2E_SETUP_ENTRY=true` 保留既有用例的 Setup 直进入口；正常玩家构建仍先进入主菜单。主菜单测试使用 `/?main-menu=1`，中文路径使用 `?lang=zh`。

未安装 Chrome 的环境可使用 Chromium：

```powershell
$env:PLAYWRIGHT_CHANNEL = 'chromium'
npm run test:e2e -- --workers=2
```

需要显式浏览器路径时可设置 `PLAYWRIGHT_EXECUTABLE_PATH`。端口被占用时设置 `PLAYWRIGHT_BASE_URL`，例如 `http://127.0.0.1:5175`。

## 维护约定

失败时先检查具体步骤、截图和当前规则/交互契约，区分产品回归、随机夹具不稳定与预期行为变化。不得为了让测试变绿删除用例、降低断言或只增加超时。涉及随机 Mage、Nemesis、首回合或主题的测试应使用固定夹具；涉及拖动、动画和卡牌移动的断言要保留实际几何与状态检查。

## preview-10 第一季

Chromium 2 workers 共 332 例，首轮 301 通过，31 失败。图鉴 Jade 搜索新增 Tainted Jade；补齐四名法师与技能的面板译名。新端口 5295 复跑 --last-failed，31/31 通过。未做第二次完整运行。回归期间避免修改源码，防止 Vite 热更新后测试动态导入不同实例。
