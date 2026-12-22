# 末日决战 · Aeon's End — Preview 15

非官方桌游网页版，基于 [gcwoody/aeons-end-project](https://github.com/gcwoody/aeons-end-project/tree/friend-preview) 的本地改造。游戏及美术权利归各自权利人所有。

[GitHub Pages 试玩入口](https://ckxwzs.github.io/aeons-end/)（启用 Pages 后生效）。`main` 为源码快照，`gh-pages` 为独立静态构建。网页提供单机、同屏、教学和图鉴，存档保存在当前浏览器，建议定期导出。

## 私网联机（P2P）

静态站（GitHub Pages 或自托管静态构建）默认不发起任何联机连接，只加载同源静态资源。访客在联机面板粘贴房主邀请地址（仅接受精确 `*.ts.net` 主机或私网 IPv4/IPv6 的 HTTPS 根路径，至多带一个 `room=<6 位房间码>`），点击“检查目标”核对主机、房间与 `wss://<主机>/ws`，再手动点击“确认连接”后才会建立 WebSocket；确认前零连接。座位凭据按确认的主机隔离保存在当前标签页的 `sessionStorage`。

房主从源码或发布包启动私网入口，并手动运行 Tailscale Serve 反向代理（仅同一 tailnet 成员可访问，**不要启用 Funnel**）：

```sh
# 房主本机（Tailscale 模式；访客来自静态 Pages 时需额外指定精确页面 Origin）
node launcher/launch.cjs --tailscale-host my-pc.tail1234.ts.net --pages-origin https://ckxwzs.github.io --tailscale-serve
# 按启动器打印的命令在另一窗口手动执行，例如：
tailscale serve --bg http://127.0.0.1:5198
```

- `--pages-origin` 只接受单个精确的 `https://<user>.github.io` Origin（不带路径、端口或末尾 `/`），必须与 `--tailscale-host` 同时使用。
- 反向代理必须保留原始 `Host` 头，否则 `/ws` 升级会被拒绝。
- 构建版本与联机版本握手为 `preview-15`；非回环连接缺少或不匹配 `clientVersion` 会返回 `VERSION_MISMATCH`。客户端与服务器版本不一致时，请将所有设备一起更新到同一版本包后再连接；已打开的旧页面需刷新到 `Preview 15`。
- 局域网私网入口使用 `--lan-host <私网地址>`；上述私网入口仅完成回环模拟测试，真实局域网、Tailscale 与真机跨机尚未验证。
- 本机单机/同屏无需上述参数，直接运行 `node launcher/launch.cjs` 即可。参数与限制详见 [启动器说明](launcher/README.md)。

## 从源码运行

需要 Node.js 22、npm、Python 3 和 Pillow。在仓库根目录执行：

```sh
npm --prefix aeons-end-engine ci
npm --prefix aeons-end-server ci
npm --prefix aeons-end-ui ci
npm --prefix aeons-end-engine run build
npm --prefix aeons-end-ui run build
node launcher/launch.cjs
```

本机和私网使用方式见 [启动器说明](launcher/README.md)。根目录旧 Demo 更新器针对上游版本，不用于本版。公开快照不含私人记录、原始规则书 PDF、旧备份或本地存档。

## 测试与发布

```sh
npm --prefix aeons-end-engine test
npm --prefix aeons-end-server test
node --test launcher/launcher.test.cjs
npm --prefix aeons-end-ui run generate:images
npm --prefix aeons-end-ui run build:static
npm --prefix aeons-end-ui run verify:static
npm --prefix aeons-end-ui run build:pages
npm --prefix aeons-end-ui run verify:pages
```

将 `aeons-end-ui/dist-pages/` 的内容（包括 `.nojekyll`）发布到 `gh-pages` 根目录。图片及缩略图随此快照提供；素材工具和开发约定见 [开发指南](dev-guide.md) 与 [静态发布说明](documents/static-release.md)。

第三方依赖许可声明（Vue 与 ws 的 MIT 许可原文）位于 `aeons-end-ui/public/THIRD-PARTY-NOTICES.txt` 与 `aeons-end-ui/public/licenses/`，Vite 构建时会自动复制到 `dist/`、`dist-static/`、`dist-pages/` 根目录并随三套发布包、静态 ZIP 与 Pages 分发；房主包同时保留 `aeons-end-server/node_modules/ws/LICENSE`。
