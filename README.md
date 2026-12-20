# 末日决战 · Aeon's End — Preview 13

非官方桌游网页版，基于 [gcwoody/aeons-end-project](https://github.com/gcwoody/aeons-end-project/tree/friend-preview) 的本地改造。游戏及美术权利归各自权利人所有。

[GitHub Pages 试玩入口](https://ckxwzs.github.io/aeons-end/)（启用 Pages 后生效）。`main` 为源码快照，`gh-pages` 为独立静态构建。网页提供单机、同屏、教学和图鉴，存档保存在当前浏览器，建议定期导出。GitHub Pages 不托管多人房间。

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
npm --prefix aeons-end-ui run generate:images
npm --prefix aeons-end-ui run build:pages
```

将 `aeons-end-ui/dist-pages/` 的内容（包括 `.nojekyll`）发布到 `gh-pages` 根目录。图片及缩略图随此快照提供；素材工具和开发约定见 [开发指南](dev-guide.md)。
