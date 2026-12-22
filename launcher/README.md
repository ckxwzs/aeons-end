# 本地启动器与私网联机说明

本目录提供正式本地启动器 `Play.bat` 与 `launch.cjs`，默认保持**仅本机回环**，并支持显式选择的普通局域网（LAN）地址以及可选的 Tailscale Serve 反向代理到回环。启动器不会自动修改防火墙、路由器、网络接口或任何系统网络设置。

> 源码仓库中的命令示例使用仓库根目录下的 `launcher/` 路径（如 `node launcher/launch.cjs`）。发布包根目录已经包含 `Play.bat` 与 `launch.cjs`，请在包根直接运行 `Play.bat` 或 `node launch.cjs`，不要加 `launcher/` 前缀；包内玩家说明见包根 `README.md`。

## 前置构建

在 `aeons-end-ui` 目录执行正常生产构建：

```powershell
npm --prefix aeons-end-ui run build
```

产物默认在 `aeons-end-ui/dist/`（若放到发布包的 `site/`，启动器也会自动识别）。从源码运行时还需先构建引擎：

```powershell
npm --prefix aeons-end-engine run build
```

客户端构建版本固定来自构建期的 `import.meta.env.VITE_GAME_VERSION || 'preview-15'`（玩家界面显示 `Preview 15`），不读取运行时配置，界面标记版本来源为 `build`。启动服务端/启动器时若需要改版本号，请使用同一个 `VITE_GAME_VERSION` 环境变量；非回环代理连接缺少或使用不匹配的版本会在建房前被拒绝，旧纯回环客户端仍兼容缺省版本。版本不一致时客户端会收到 `VERSION_MISMATCH` 并显示双语错误提示（提示所有设备更新到同一版本包），不会进入房间。

Preview 15 的构建版本、`version.json` 与联机版本握手为 `preview-15`：打包前不要设置 `VITE_GAME_VERSION`，启动器 `DEFAULT_VERSION` 为 `preview-15`。`preview-14` 及其之前的发布包内部为 `preview-13`，与 `preview-15` 内容池和握手不同，不能混用；旧发布包不能直接推送或替代当前构建。

## 默认：仅本机回环

双击 `launcher/Play.bat`，或执行：

```powershell
node launcher/launch.cjs
```

- 页面：`http://127.0.0.1:5198/?main-menu=1&lang=zh`
- 内部权威 WebSocket：`ws://127.0.0.1:5197`（仅监听回环）
- 页面与 WebSocket 同源：页面运行时注入同源配置与可信 `publicOrigin`（LAN/Tailscale 模式分别为选定私网地址或 `https://<name>.ts.net`，自动打开与邀请链接都使用该地址），浏览器连接 `ws://127.0.0.1:5198/ws`，由启动器校验 Host/Origin 后代理到本机权威服务。
- 常规前端构建未注入运行时配置时，仍兼容默认 `ws://127.0.0.1:5197` 与回环 `?onlineWs=` 测试参数；`onlineWs` 只接受回环主机，不能用于任意地址覆盖。
- 静态站模式（`vite build --mode static` 与 `--mode pages` 两种构建）：默认不发起任何联机连接；打开联机对话框时才按需加载 `OnlineRoom` 分块，显示“私网联机需房主邀请”与“私网房主连接”面板，默认零 WebSocket。访客粘贴房主邀请的 HTTPS 地址，点“检查目标”核对主机/房间/`wss://<主机>/ws` 后再点“确认连接”，才会连接；确认前不发任何连接。仅接受精确 `*.ts.net` 主机或私网 IPv4/IPv6（RFC1918、`100.64.0.0/10`、`169.254.0.0/16`、`fc00::/7`、`fe80::/10`），须 HTTPS、标准 443 端口、根路径 `/`，查询参数最多一个 `room=<6位房间码>`；拒绝 `http://`、用户信息、显式端口、子路径、额外参数、公网域名、`localhost`/`127.0.0.1`。座位令牌按确认目标保存在 `sessionStorage['aeons-end-online-seat:v2:<httpsOrigin>']`，切换目标互不复用；邀请链接只含房间码、不含令牌。

常用参数：`--no-open`（不自动打开浏览器）、`--web-port <端口>`、`--game-port <端口>`（默认 5197；`0` 表示内部随机端口）。

## 普通 LAN：显式绑定选定私网地址

先手动确认本机私网网卡地址（例如 `ipconfig` 查看 `192.168.x.x`），再显式传入：

```powershell
launcher\Play.bat --lan-host 192.168.1.20
```

- 只绑定该选定地址与回环地址上的页面/同源 `/ws` 网关，不绑定 `0.0.0.0`、`::` 或任意地址。
- `--lan-host` 只接受私网/虚拟地址：RFC1918（`10.0.0.0/8`、`172.16.0.0/12`、`192.168.0.0/16`）、`100.64.0.0/10`（含 Tailscale 地址）、`169.254.0.0/16`、IPv6 ULA `fc00::/7`、IPv6 链路本地 `fe80::/10`。公网地址、回环地址、主机名、通配地址会被拒绝；启动器也没有 `--host` 等任意地址覆盖参数。
- Host 与 Origin 采用精确同源校验：允许列表内且二者必须指向同一主机与端口；缺失、伪造、前后缀伪装、不同域名/端口的 Upgrade 一律 403。
- 其他玩家在同一信任局域网内打开 `http://192.168.1.20:5198/?main-menu=1&lang=zh`，或使用房主复制的邀请链接。
- 邀请链接格式为 `http://<地址>:<端口>/?room=<6位房间码>`，**只包含房间码，不含座位令牌**；令牌仅保存在各自浏览器 `sessionStorage`。打开邀请链接后，联机对话框会自动填入房间码，点击“加入房间”即可。
- 启动器不修改 Windows 防火墙或路由器。跨机使用前需要用户自行在专用网络放行入站 TCP 端口（默认 5198）。明文 HTTP/WS 且无房间密码，仅适用于可信家庭/朋友局域网。

## 可选：Tailscale Serve 反向代理到回环

网关保持在回环，只允许精确的 Tailscale MagicDNS 主机名与 `https://` 来源：

```powershell
launcher\Play.bat --tailscale-host my-pc.tail1234.ts.net --tailscale-serve
```

启动器会打印但**不会自动执行** Tailscale 命令。请按启动器提示，在另一窗口手动运行类似命令（按实际安装的 tailscale 版本为准）：

```powershell
tailscale serve --bg http://127.0.0.1:5198
```

- 先加入同一 Tailscale 网络的成员，再打开 `https://my-pc.tail1234.ts.net/?main-menu=1&lang=zh`；页面通过同源 `wss://my-pc.tail1234.ts.net/ws` 连接，由 Tailscale Serve 反代回本机回环网关。
- `--tailscale-host` 必须是精确的 `*.ts.net` 主机名，不接受任意外部域名、路径、端口或 URL。
- 只允许 Tailscale 私网成员访问，**不要启用 Funnel**。启动器不会读取、保存或索取任何 Tailscale 凭据，也不会执行 `tailscale` 命令。

### 静态 GitHub Pages 连接房主（显式 `--pages-origin`）

固定网址静态站（GitHub Pages）需要从页面 Origin 跨源连接房主的 Tailscale Serve `wss://<name>.ts.net/ws` 时，房主在 `--tailscale-host` 基础上显式增加一个精确的 HTTPS 页面 Origin：

```powershell
launcher\Play.bat --tailscale-host my-pc.tail1234.ts.net --pages-origin https://ckxwzs.github.io --tailscale-serve
```

- `--pages-origin` 必须写成 **Origin（协议 + 域名）**，例如 `https://ckxwzs.github.io`；**不要带路径、仓库子路径、查询参数、端口或末尾 `/`**（不是 `https://ckxwzs.github.io/repo/`）。
- 仅接受单个 `*.github.io` 主机的精确 `https://` Origin，不接受通配符、其他域名或 `http://`。
- 必须与 `--tailscale-host`（精确 `*.ts.net` 主机名）同时使用；不能单独使用，也不能与 `--lan-host` 组合。
- 只对该精确 Origin 与精确 Tailscale Host（含 `:443`）这一对组合开放 `/ws` 的 WSS 升级；其他 Origin、其他 Host、其他路径/带查询字符串的请求一律 403/404。页面 HTTP 服务仍只按 Host 允许列表提供，默认同源、回环与旧 LAN 行为保持不变。
- 反向代理必须**保留原始 `Host` 头**（Tailscale Serve 转发到回环网关时应保持 `Host: my-pc.tail1234.ts.net`，不要改写成 `127.0.0.1`）；否则 Host 校验会返回 403。
- 该跨源组合仍执行非回环版本校验：建房/加入/恢复缺少或携带不匹配 `clientVersion` 会被拒绝（`VERSION_MISMATCH`）。

## 客户端联机行为

- 连接状态：未连接 / 连接中 / 已连接 / 正在重连 / 连接已关闭 / 联机不可用。
- 心跳：服务端每 15 秒发送 WebSocket ping/pong，无响应连接会被终止并将该座位标记离线；客户端每 15 秒发送应用层 `ping`，10 秒内未收到 `pong`（或任何消息）会主动断开并进入重连。页面隐藏时客户端跳过定时心跳，避免后台节流误判。
- 重连：已成功入座后断线自动重连最多 5 次（250/500/1000/2000/4000 ms），沿用原座位令牌恢复原座位；刷新后可手动“恢复房间”。
- 版本：客户端在 `create`/`join`/`reconnect` 请求中携带版本号，服务端校验后返回 `joined.version`；不一致拒绝连接。

## 自动化测试

以下隔离测试只监听 `127.0.0.1`，不开启任何对外监听：

```powershell
node --test aeons-end-server/server.test.cjs
node --test launcher/launcher.test.cjs
npm --prefix aeons-end-ui exec vue-tsc --noEmit
npm --prefix aeons-end-ui run verify:static
npm --prefix aeons-end-ui run verify:pages
node scripts/verify-static-runtime.mjs
```

`launcher/launcher.test.cjs` 覆盖 `--pages-origin` 精确 Origin/Host 配对与版本握手。

第三方许可声明：源码树位于 `aeons-end-ui/public/THIRD-PARTY-NOTICES.txt` 与 `aeons-end-ui/public/licenses/`（Vue、ws 的 MIT 许可原文），构建时会复制到 `dist*` 根目录并随发布包分发；房主包同时保留 `aeons-end-server/node_modules/ws/LICENSE`。

UI 定向回归（需本机 Chromium）：

```powershell
cd aeons-end-ui
$env:PLAYWRIGHT_BASE_URL='http://127.0.0.1:5282'
$env:PLAYWRIGHT_CHANNEL='chromium'
$env:PLAYWRIGHT_EXECUTABLE_PATH="$env:LOCALAPPDATA\ms-playwright\chromium-1234\chrome-win64\chrome.exe"
npx playwright test tests/online-invite.spec.ts tests/online-room.spec.ts tests/online-room-content.spec.ts tests/online-board.spec.ts --workers=1
```

启动器自动化测试用 `127.0.0.1:5372` 模拟 LAN 主机（内部权威端口为随机 `--game-port 0`），验证同源 `/ws` 代理、注入运行时配置、精确 Host/Origin、私网/Tailscale 参数校验、`--pages-origin` 仅与精确 `*.ts.net` Host 配对（含反向代理保留 Host 的本机模拟与版本校验）及拒绝任意地址。

## 未验证边界

- 未实际绑定或开启任何对外/局域网监听，未修改 Windows 防火墙、路由器、网卡或系统网络设置。
- 未在真实局域网跨机、真实手机或第二台设备上验证；LAN 模式仅在 `127.0.0.1:5372` 上模拟私网主机校验与代理流程。
- 未实际运行 Tailscale 或 Tailscale Serve，未验证真实 `tailscale serve` 的 Host 转发细节、证书、TLS/`wss://` 链路或 Funnel 行为；仅验证网关的精确主机名校验与启动器打印的配置命令。`--pages-origin` 跨源路径同样只在回环端口用保留 `Host`/`Origin` 头模拟，未在真实 GitHub Pages HTTPS 页面与异地 Tailscale 房主间跨机实测。
- GitHub Pages 尚未上传或上线；`static` / `pages` 的手动选房主流程只在本机回环以模拟 `wss://*.ts.net` 目标验证（`static-pages-online.spec.ts` 与 `verify-static-runtime.mjs`），未在真实 Pages HTTPS 页面、真实异地 Tailscale 房主或第二台设备上实测。Pages 托管缓存头与 `pages` 子路径部署后的 `version.json` 行为待真实上线确认。
- 旧构建产物早于当前手动选房主流程并含过期文案，发布前需重新构建并重跑校验。
- 未测试真实休眠/Wi-Fi 半开连接、切后台长时间恢复、弱网与真实断网；心跳与重连分别由服务端单测（不回应 pong 的客户端被终止）和浏览器测试（代理强制断开后重连同一座位）模拟。
- 未在真实移动设备非安全上下文（局域网 `http://`）验证剪贴板权限；已提供 `navigator.clipboard` 不可用时的旧式复制降级，失败时自动选中邀请链接并提示手动复制，并用移动视口模拟覆盖两条降级路径。
- 未验证 IPv6 链路本地绑定（可能需要网卡作用域 ID）、多个启动器实例同时启动时的端口冲突处理、以及中文路径下 `Play.bat` 的实际双击行为。
