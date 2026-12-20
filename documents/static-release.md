# 固定网址静态试玩版：发布校验与同址回滚工作流

适用于 `aeons-end-ui` 的 `static` 与 `pages` 两种静态构建模式。静态版只发布运行所需资源：Vue 前端、引擎、卡图与缩略图打包产物；不包含游戏服务器、WebSocket 服务端、校对后台、调试面板、Gallery 开发工具、源映射或机器路径。`static` 与 `pages` 都保留按需加载的联机客户端分块，用于访客**手动确认**后连接私网房主，但默认不发起任何联机连接。默认版本为 `preview-13`，可用 `VITE_GAME_VERSION` 覆盖。

## 1. 构建与产物

```bash
cd aeons-end-ui
npm run build:static   # 根路径固定域名：dist-static
npm run build:pages    # GitHub Pages 子路径：dist-pages
```

- `static`：`vite build --mode static --outDir dist-static --emptyOutDir`；`base: '/'`，资源引用 `/assets/...`，产出 `index.html`、`assets/`、`favicon.svg`、`version.json`、`_headers`、`vercel.json`。
- `pages`：`vite build --mode pages --outDir dist-pages --emptyOutDir`；`base: './'`，入口引用 `./assets/...` 以便挂在 `https://<user>.github.io/<repo>/` 子路径；产出 `index.html`、`assets/`、`favicon.svg`、`version.json`、`.nojekyll`，不产出 `_headers` / `vercel.json`（GitHub Pages 不读取这两份平台缓存配置）。
- 版本：`import.meta.env.VITE_GAME_VERSION || 'preview-13'`；构建写入 `version.json`，字段为 `version`、`mode: "static"`、`builtAt`，可选 `notes` / `notesZh` 供版本面板展示更新说明。静态模式在 `import.meta.env.BASE_URL` 下请求 `version.json`：`static` 为 `/version.json`，`pages` 为页面所在子路径的相对 `version.json`。
- 资源：`generated-image-imports.ts` 与 `card-thumbs/` 中的卡图、面板、token、背景随构建打入 `assets/`，运行时不读取 `/image-database/`。
- 静态模式裁剪：`DebugPanel`、`UiGallery` 在构建期解析为 `StaticEmpty.vue`；`online-loopback.ts` 替换为静态桩（`resolveLegacyOnlineUrl()` 返回 `null`，不兼容 `?onlineWs=` 覆盖）；`debug-panel.css` 不进入样式包；`App.vue` 的 Ctrl+D、Gallery、背景调试路由在静态模式关闭。`OnlineRoom`、`OnlineBoard` 保留为懒加载分块，不出现在 `index.html` 预加载中，只在打开联机对话框或进入房间时请求（旧文档“OnlineRoom 解析为空组件/不加载”的说法已过期）。

## 2. 缓存配置

| 路径 | Cache-Control | 说明 |
| --- | --- | --- |
| `/`、`/index.html` | `no-cache` | 每次打开重新验证，确保拿到最新入口 |
| `/version.json` | `no-cache, no-store, must-revalidate` | 版本检查使用 `fetch(version.json?t=…, { cache: 'no-store' })` |
| `/favicon.svg` | `no-cache` | 固定文件名，重新验证 |
| `/assets/*` | `public, max-age=31536000, immutable` | 文件名带内容指纹，可长期缓存 |

`_headers` 与 `vercel.json` 只为 `static` 构建生成；`pages` 构建依赖 GitHub Pages 默认缓存行为，若需严格控制缓存头须在托管侧另行确认。默认情况下，页面只发同源 GET 请求（静态资源、`version.json`）；只有访客在联机面板粘贴邀请地址、检查并**手动确认目标**后，才会打开 `wss://<确认的主机>/ws`。静态版不访问 `/api` 后台，也不访问 `localhost`、`127.0.0.1` 或本机游戏服务。

## 3. 发布前校验清单

1. 确认源码基线、工作区与版本号，先构建需要的模式：
   ```bash
   cd aeons-end-ui
   npm run build:static
   npm run build:pages
   ```
   需要新的构建版本号时才设置 `VITE_GAME_VERSION`。下一轮新包计划名为 `preview-13-p2p`，但构建版本、`version.json` 与联机版本握手仍保持 `preview-13`：打包前不要设置 `VITE_GAME_VERSION`，并确认 `dist-static/version.json` 与 `dist-pages/version.json` 的 `version` 均为 `preview-13`。
2. 运行静态产物校验（按模式检查）：
   ```bash
   cd aeons-end-ui
   npm run verify:static   # 检查 dist-static
   npm run verify:pages    # 检查 dist-pages（--pages）
   ```
   必须通过：`version.json` 版本一致且 `mode: "static"`；`static` 的 `index.html` 使用 `/assets/` 绝对根路径，`pages` 使用 `./assets/` 相对路径；必需文件齐全（`static` 含 `_headers` 与 `vercel.json`，`pages` 含 `.nojekyll` 且不含这两份文件）；`_headers` / `vercel.json` 含缓存规则；无 `.map`；无 `DebugPanel` / `UiGallery` / `SubBoardLayoutEditor` 等开发模块；`OnlineRoom` 与 `OnlineBoard` 懒加载分块存在且未被 `index.html` 预加载；所有文本产物不含 `ws://`、`wss://`、`localhost`、`127.0.0.1`、回环 IP、`sourceMappingURL`、`card_review`、`D:/UserData`、`C:/Users` 等禁止字符串。
3. 运行隔离回环端口的静态版实测（默认 5363，服务 `dist-static`）：
   ```bash
   cd ..
   node scripts/verify-static-runtime.mjs
   ```
   当前脚本共 22 个检查项，覆盖：主菜单与版本信息 `preview-13`；版本面板检查更新；静态联机入口说明“私网联机需房主邀请”且打开对话框、点击检查/展示目标、取消前均零 WebSocket；拒绝 http、用户信息、非 443 端口、非 `*.ts.net`/公网域名、子路径、额外查询参数、非法房间码；图鉴与大图加载；引导教学；开局并自动保存；Ctrl+D 无调试面板；对局中不检查更新也不强刷；回主菜单出现新版本通知；确认弹窗可取消、确认后带 `?v=` 重载；更新后存档保留；存档导出、清空后导入恢复；模拟同址回滚（低版本也提示）与确认；390×844 手机视口图鉴与开局；只发同源只读请求且无页面或控制台错误；以及回环模拟的私网房主流程——检查 `https://node.tailnet.ts.net/?room=…`、确认前零连接、确认后仅连 `wss://node.tailnet.ts.net/ws` 并应用按目标隔离的座位令牌。**现有已保存日志** `D:/UserData/AeonsEnd/verify/platform13/final/` 为 p2p 改造前旧脚本的 19/19；`verify/pages-gh-20261220/` 为 18:08 的 7/7（亦早于 20:12 改造）；20:23 的 `aeons-end-ui/test-results/.last-run.json` 仅记录 Playwright `passed`，无对应完整日志。打包 `preview-13-p2p` 前必须重跑上述校验并保存日志。
4. 人工复核产物目录：`static` 只含 `index.html`、`assets/`、`favicon.svg`、`version.json`、`_headers`、`vercel.json`；`pages` 只含 `index.html`、`assets/`、`favicon.svg`、`version.json`、`.nojekyll`。不得出现 `scripts/`、`card_review/`、`aeons-end-server/`、`aeons-end-desktop/`、`image-database/`、校对草稿、日志或机器路径。
5. 真实托管（HTTPS）上线前确认：首页与 `version.json` 响应头和缓存规则生效；`/assets/*` 返回长缓存头；强刷或新开标签首屏可加载；断网后已加载页面可继续单机游玩；`pages` 的子路径资源与 `version.json` 均能相对解析。GitHub Pages 尚未上线，真实平台缓存头待实测。

## 4. 更新与发布步骤

1. 用新的 `VITE_GAME_VERSION` 构建（`preview-13-p2p` 计划不升版本号，保持 `preview-13`）并完成第 3 节校验；保留上一版完整产物目录及版本清单（建议至少保留上一版全部指纹资源与入口）。
2. **先上传新版本新增或变化的 `/assets/*` 与 `/favicon.svg`**，保留旧版本所有指纹文件，不在发布窗口删除旧资源；这样旧标签页仍能加载其引用的旧 JS/卡图，不会因缺文件中断。
3. 最后原子替换同一网址的 `/index.html` 与 `/version.json`（`static` 可同时更新 `_headers` / `vercel.json`）；固定网址始终指向最近一次通过验收的整包。
4. 客户端行为：主菜单挂载时才请求同源 `version.json`；版本与当前 `GAME_VERSION` 不同即显示可用版本通知，绝不自动刷新。对局进行中不轮询、不弹更新、不刷新；返回主菜单后提示，点击“更新到 …”弹出确认框，确认后写入 `?v=<version>` 并重载页面。浏览器存档 `aeons-end-saves-v3` 位于同源 localStorage，重载后保留。

### 新包计划 `preview-13-p2p` 与旧快照

- 计划名 `preview-13-p2p`；按现有工具后缀，在线包为 `releases/preview-13-p2p`、根路径静态站为 `releases/preview-13-p2p-static`（含 ZIP），Pages 包为 `releases/preview-13-p2p-pages`（含 ZIP）。构建版本、`version.json` 与联机版本握手仍为 `preview-13`（不设置 `VITE_GAME_VERSION`，启动器 `DEFAULT_VERSION` 仍为 `preview-13`；非回环连接缺少或不匹配 `clientVersion` 会收到 `VERSION_MISMATCH`）。
- 打包工具：在线/静态 `python D:/UserData/AeonsEnd/tools/package_platform.py preview-13-p2p`（含当前 `launcher/`、`aeons-end-server/net-policy.cjs` 与最新 `dist` / `dist-static`）；Pages `python D:/UserData/AeonsEnd/tools/package_pages.py preview-13-p2p`（取 `dist-pages`）。均须依次 `--dry-run` / `--create` / `--verify`，保留旧 `preview-13*` 不覆盖。
- 该计划尚未执行；需先停写源码、重跑全量校验并保存日志，再由用户确认授权后打包/上传。
- 旧产物 `D:/UserData/AeonsEnd/releases/preview-13-pages/`（803 文件，18:07 构建）早于当前手动选房主改造，仍含旧文案“独立静态站不提供联机”，**不能直接推送或当作 p2p 成品**。本地旧快照 `D:/UserData/AeonsEnd/publish13/main`（提交 `3d14d91`）与 `publish13/gh-pages`（提交 `f98f1a0`）同样是改造前快照，**不能直接推送**；需在当前源码冻结、校验、打包后重建快照。

## 5. 同址回滚工作流

1. 回滚前确认上一版通过验收的发布目录/资源清单仍在；同址只替换入口，不更换 URL，避免浏览器存档因 origin 改变而不可见。
2. 将同一网址的 `/index.html` 与 `/version.json` 指回上一版（版本号更低时同样会触发 `version !== GAME_VERSION` 提示）；旧版未改动的 `/assets/*` 若已保留可继续使用，建议回滚时补传上一版全部指纹资源，确保新旧标签页都能加载。
3. 已经打开新版的玩家下次回到主菜单会看到回滚版本通知，确认后重载到旧版；仍停留在旧版或新版标签页的玩家不会被强制刷新，旧资源保留使其当前对局不中断。
4. 回滚后验证：旧存档可读取、回放可打开、图鉴与卡图正常、版本面板显示回滚后的版本；如发现存储格式迁移或数据丢失风险，停止继续发布，保留现场并记录。

## 6. 存档导入导出核实

- 入口：主菜单 → 读取存档 → 静态版顶部工具栏“导出存档 / 导入存档”，仅在 `static` / `pages` 模式显示。
- 导出文件为 JSON 信封：`{ format: "aeons-end-saves-export", version: 1, exportedAt, saves: [...] }`；`saves` 为当前 localStorage 中经 `readGameSaves` 迁移校验后的存档。导出不发送网络请求。
- 导入接受上述信封或原始存档数组，经 `readGameSaves` 校验/迁移后按 `id` 合并（同 id 以导入内容覆盖），保留无法识别条目的原数据，写回 `localStorage['aeons-end-saves-v3']` 并刷新页面。空文件、无效 JSON、无可用存档或写入失败会提示错误且不覆盖。
- 同网址更新、回滚不改 origin，存档自动保留；更换网址前必须由玩家导出并在新网址导入，不提供云同步。
- 已实测：导出的文件名与内容格式正确；清空 localStorage 后导入同一文件，存档数量与内容恢复；更新与回滚重载后存档仍可读取。

## 7. 静态版联机入口与受信任目标

- 默认零连接：主菜单与联机对话框打开、甚至点击“检查目标”时都不会创建 WebSocket；只有核对目标并点击“确认连接”后才连接。联机对话框提示“私网联机需房主邀请”，面板标题“私网房主连接”，输入框接受房主邀请地址，按钮为“检查目标”/“确认连接”/“取消”。
- 确认前展示“待确认目标”：主机、房间（无 `room` 参数时显示“无（确认后输入房间码）”）、连接地址 `wss://<host>/ws`。确认后有 `room` 则自动加入该房间，否则由玩家确认目标后输入房间码。邀请链接只含房间码、不含座位令牌。
- 客户端受信任目标限制（`aeons-end-ui/src/game/online-target.ts`）：仅允许 `https:`；禁止用户名/密码；仅标准 HTTPS 端口（显式端口一律拒绝）；仅根路径 `/`；查询参数只允许至多一个 `room`，值须匹配 `^[A-Z2-9]{6}$`；主机必须是精确 `*.ts.net` 主机名或私网 IPv4/IPv6（RFC1918 `10/8`、`172.16/12`、`192.168/16`，`100.64/10` 含 Tailscale 地址，`169.254/16`，IPv6 ULA `fc00::/7`，IPv6 链路本地 `fe80::/10`）。`http://`、`localhost`、`127.0.0.1`、公网域名、子路径、额外参数、非法房间码均被拒绝并显示双语错误。
- 座位隔离：静态模式的座位凭据只保存在 `sessionStorage['aeons-end-online-seat:v2:<httpsOrigin>']`，不使用旧版无作用域键；切换房主目标会切换作用域，旧令牌不会发送到新主机。已入座断线自动重连沿用该主机作用域的座位令牌；邀请链接为 `https://<确认主机>/?room=<房间码>`。
- 版本握手：`create` / `join` / `reconnect` 携带构建版本 `clientVersion`（当前 `preview-13`）；非回环连接（LAN、Tailscale Serve、Pages 跨源）缺少或版本不匹配会在建房/加入前返回 `VERSION_MISMATCH`，仅直连回环客户端兼容缺省版本。

### 房主侧：Pages 跨源接入的 Tailscale 要求

- 固定网址 Pages 页面（`https://<user>.github.io`）要连接房主的 Tailscale Serve `wss://<name>.ts.net/ws`，房主需以：
  ```powershell
  launcher\Play.bat --tailscale-host my-pc.tail1234.ts.net --pages-origin https://ckxwzs.github.io --tailscale-serve
  ```
  启动，并**手动**在另一窗口运行 `tailscale serve --bg http://127.0.0.1:5198`（启动器只打印命令，不执行、不读取 Tailscale 凭据）。
- `--pages-origin` 只能与 `--tailscale-host` 同时使用，不能与 `--lan-host` 组合；只接受单个精确 `https://<name>.github.io` Origin（无路径、端口、查询、末尾 `/`）；仅对“该精确 Origin + 精确 `*.ts.net` Host（含 `:443`）”这一对开放 `/ws`，其他 Origin/Host/路径/带查询字符串请求 403/404。
- 反向代理必须保留原始 `Host` 头（转发到回环网关时仍为 `my-pc.tail1234.ts.net`，不要改写为 `127.0.0.1`），否则 Host 校验 403。仅同一 Tailscale 私网成员可访问，**不要启用 Funnel**；页面 HTTP 服务仍按 Host 允许列表提供，同源/回环与旧 LAN 行为不变。仅房主在有 Tailscale 的机器上运行启动器；访客设备需加入同一 Tailscale 网络才能解析并访问房主的 `*.ts.net` Serve 地址。
- 上述跨源组合仍执行版本握手：Pages 端构建版本须与房主启动器版本一致（当前均为 `preview-13`）。

## 8. 已核对限制与旧文案

- GitHub Pages 未上传、未部署，当前没有上线地址；`ckxwzs.github.io` 仅作为参数校验/本机模拟示例。未在真实 GitHub Pages HTTPS 页面与异地 Tailscale 房主之间跨机实测；未真实运行 `tailscale serve`，未验证真实证书/TLS/`wss://` 链路、Host 转发细节、Funnel 行为或平台缓存头。
- `static` / `pages` 的私网连接仅在回环端口用保留 `Host`/`Origin` 与本机模拟目标测试；LAN/Tailscale 仅在回环模拟，未做真实局域网、Tailscale、真机跨机测试。发布/上传、素材分发授权与跨机验收仍需用户确认。
- 旧文案清理：文档中“静态版不含联机代码/OnlineRoom 为空组件”“不发起联机连接”“独立静态站不提供联机”“私有代理与邀请属于另一工作包，不在本产物内”等均已过期，不再作为现状依据。源码消息表 `zh.ts`/`en.ts` 中仍保留未被界面引用的旧键 `menu.static.onlineNoticeTitle` / `menu.static.onlineNoticeBody`（内容仍写“仅提供单人与同屏模式，不连接本地或远程房间服务”），当前界面不渲染这两个键；待允许改源码时清理，避免后续误用。旧构建产物（`releases/preview-13-pages`、`preview-13-static`、`preview-13`、`publish13/`）仍含旧文案/旧行为，不能作为新包直接推送。
