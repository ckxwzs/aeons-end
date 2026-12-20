# 固定网址静态试玩版：发布校验与同址回滚工作流

适用于 `aeons-end-ui` 的 `static` 模式。静态版只发布运行所需资源：Vue 前端、引擎、卡图与缩略图打包产物；不包含游戏服务器、WebSocket、校对后台、调试面板、Gallery 开发工具、源映射或机器路径。默认版本为 `preview-13`，可用 `VITE_GAME_VERSION` 覆盖。

## 1. 构建与产物

```bash
cd aeons-end-ui
npm run build:static
```

- 脚本：`vite build --mode static --outDir dist-static --emptyOutDir`。
- 版本：`import.meta.env.VITE_GAME_VERSION || 'preview-13'`；构建同时写入根目录 `/version.json`，字段为 `version`、`mode: "static"`、`builtAt`，可选 `notes` / `notesZh` 供版本面板展示更新说明。
- 根路径：`base: '/'`，所有资源引用 `/assets/...`，可直接挂在固定 HTTPS 域名的站点根。
- 资源：`generated-image-imports.ts` 与 `card-thumbs/` 中的卡图、面板、token、背景随构建打入 `dist-static/assets/`，运行时不读取 `/image-database/`。
- 静态模式裁剪：`DebugPanel`、`OnlineRoom`、`UiGallery` 在构建期解析为空组件；`debug-panel.css` 不进入样式包；`App.vue` 的 Ctrl+D、Gallery、背景调试路由在静态模式关闭。
- 缓存文件：构建额外产出 `_headers`（Netlify / Cloudflare Pages 格式）与 `vercel.json` 的 `headers` 配置；其他静态托管按同等规则配置。

## 2. 缓存配置

| 路径 | Cache-Control | 说明 |
| --- | --- | --- |
| `/`、`/index.html` | `no-cache` | 每次打开重新验证，确保拿到最新入口 |
| `/version.json` | `no-cache, no-store, must-revalidate` | 版本检查使用 `fetch('/version.json?t=…', { cache: 'no-store' })` |
| `/favicon.svg` | `no-cache` | 固定文件名，重新验证 |
| `/assets/*` | `public, max-age=31536000, immutable` | 文件名带内容指纹，可长期缓存 |

`version.json` 与前端代码只发同源 GET 请求；不访问 `localhost`、`127.0.0.1`、WebSocket 或任何 `/api` 后台。

## 3. 发布前校验清单

1. 确认源码基线、工作区与版本号，先构建：
   ```bash
   cd aeons-end-ui
   npm run build:static
   ```
   需要发布新版本时在命令前设置 `VITE_GAME_VERSION=preview-14`（或对应版本），并确认 `dist-static/version.json` 的 `version` 与之一致。
2. 运行静态产物校验（检查版本、根路径、缓存配置、必需资源、禁止项）：
   ```bash
   cd aeons-end-ui
   npm run verify:static
   ```
   必须通过：`dist-static/version.json` 版本一致；`index.html` 使用 `/assets/` 根路径且引用文件存在；`_headers` 与 `vercel.json` 包含缓存规则；无 `.map`；无 `DebugPanel` / `OnlineRoom` / `OnlineBoard` / `UiGallery` / `SubBoardLayoutEditor` 代码块；所有文本产物不含 `ws://`、`wss://`、`localhost`、`127.0.0.1`、`sourceMappingURL`、`card_review`、`D:/UserData`、`C:/Users` 等禁止字符串。
3. 运行隔离回环端口（默认 5363）的生产静态版实测：
   ```bash
   cd ..
   node scripts/verify-static-runtime.mjs
   ```
   覆盖：主菜单与版本信息 `preview-13`；版本面板检查更新；静态联机入口提示“私网联机需房主邀请”且不发起连接；图鉴与大图加载；引导教学；开局并自动保存；Ctrl+D 无调试面板；对局中不检查更新也不强刷；回主菜单出现新版本通知；确认弹窗可取消、确认后带 `?v=` 重载；更新后存档保留；存档导出、清空后导入恢复；模拟同址回滚（低版本也提示）与确认；390×844 手机视口图鉴与开局；全部请求同源只读静态资源，无后台/本机/WebSocket 请求，无页面或控制台错误。实测 19/19 通过。
4. 人工复核产物目录只包含 `index.html`、`assets/`、`favicon.svg`、`version.json`、`_headers`、`vercel.json`；不得出现 `scripts/`、`card_review/`、`aeons-end-server/`、`aeons-end-desktop/`、`image-database/`、校对草稿、日志或机器路径。
5. 在拟发布宿主（HTTPS）上确认：首页与 `version.json` 响应头和缓存规则生效；`/assets/*` 返回长缓存头；强刷或新开标签首屏可加载；断网后已加载页面可继续单机游玩。

## 4. 更新与发布步骤

1. 用新的 `VITE_GAME_VERSION` 构建并完成第 3 节校验；保留上一版完整 `dist-static` 目录及版本清单（建议至少保留上一版全部指纹资源与入口）。
2. **先上传新版本新增或变化的 `/assets/*` 与 `/favicon.svg`**，保留旧版本所有指纹文件，不在发布窗口删除旧资源；这样旧标签页仍能加载其引用的旧 JS/卡图，不会因缺文件中断。
3. 最后原子替换同一网址的 `/index.html` 与 `/version.json`（可同时更新 `_headers` / `vercel.json`）；固定网址始终指向最近一次通过验收的整包。
4. 客户端行为：主菜单挂载时才请求 `version.json`；版本与当前 `GAME_VERSION` 不同即显示可用版本通知，绝不自动刷新。对局进行中不轮询、不弹更新、不刷新；返回主菜单后提示，点击“更新到 …”弹出确认框，确认后写入 `?v=<version>` 并重载页面。浏览器存档 `aeons-end-saves-v3` 位于同源 localStorage，重载后保留。

## 5. 同址回滚工作流

1. 回滚前确认上一版通过验收的发布目录/资源清单仍在；同址只替换入口，不更换 URL，避免浏览器存档因 origin 改变而不可见。
2. 将同一网址的 `/index.html` 与 `/version.json` 指回上一版（版本号更低时同样会触发 `version !== GAME_VERSION` 提示）；旧版未改动的 `/assets/*` 若已保留可继续使用，建议回滚时补传上一版全部指纹资源，确保新旧标签页都能加载。
3. 已经打开新版的玩家下次回到主菜单会看到回滚版本通知，确认后重载到旧版；仍停留在旧版或新版标签页的玩家不会被强制刷新，旧资源保留使其当前对局不中断。
4. 回滚后验证：旧存档可读取、回放可打开、图鉴与卡图正常、版本面板显示回滚后的版本；如发现存储格式迁移或数据丢失风险，停止继续发布，保留现场并记录。

## 6. 存档导入导出核实

- 入口：主菜单 → 读取存档 → 静态版顶部工具栏“导出存档 / 导入存档”，仅在 `static` 模式显示。
- 导出文件为 JSON 信封：`{ format: "aeons-end-saves-export", version: 1, exportedAt, saves: [...] }`；`saves` 为当前 localStorage 中经 `readGameSaves` 迁移校验后的存档。导出不发送网络请求。
- 导入接受上述信封或原始存档数组，经 `readGameSaves` 校验/迁移后按 `id` 合并（同 id 以导入内容覆盖），保留无法识别条目的原数据，写回 `localStorage['aeons-end-saves-v3']` 并刷新页面。空文件、无效 JSON、无可用存档或写入失败会提示错误且不覆盖。
- 同网址更新、回滚不改 origin，存档自动保留；更换网址前必须由玩家导出并在新网址导入，不提供云同步。
- 已实测：导出的文件名与内容格式正确；清空 localStorage 后导入同一文件，存档数量与内容恢复；更新与回滚重载后存档仍可读取。

## 7. 静态版入口与限制

- 联机入口在静态模式显示“私网联机需房主邀请”并打开说明弹窗：本固定网址试玩版仅提供单人与同屏模式，不连接本地或远程房间服务；私网联机需由房主启动房间并发送邀请。
- 静态版不含 WebSocket/联机房间代码，不向访客的 `127.0.0.1` 发起连接；私网代理与邀请属于另一工作包，不在本产物内。
- 版本检查只读取同源 `/version.json`，不需要游戏服务器；托管平台若拦截 `version.json` 会导致检查失败，需在发布校验时确认。
- 未验项：真实 HTTPS 托管的访问速度与 CDN 行为、不同浏览器/真机矩阵、跨设备联机、实际域名上的平台缓存头实现（本轮未上传或部署）。
