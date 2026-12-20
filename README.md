# Aeon's End Digital Demo

## 中文

这是《Aeon's End》的非官方网页试玩版。目前由一名玩家控制两位 Mage，共同对抗 Nemesis。

当前开发工作副本提供简体中文/英文界面切换、核心操作引导教学、动画速度与减少动态效果设置，以及可迁移的 v4 本地存档。卡面图片仍为英文；引擎生成的部分卡牌专属提示和日志仍在逐步结构化翻译。

在线游玩：[打开试玩页面](https://aeons-end-demo.xiaoas.xyz/)。

### Windows 本地游玩

1. [下载最新 friend-preview 项目压缩包](https://github.com/gcwoody/aeons-end-project/archive/refs/heads/friend-preview.zip)，并解压全部文件。
2. 双击项目根目录中的 `Play Aeon's End Demo.cmd`。
3. 首次启动会检查并下载缺少或有变化的游戏文件。之后每次启动都会检查更新，只下载有变化的文件；如果暂时无法联网，会尝试启动本地已有版本。
4. 游戏会自动在浏览器中打开。游玩时请保留弹出的命令窗口；关闭窗口即可停止游戏。

启动游戏不需要安装 Node.js 或 npm。卡牌图片从本地文件读取，以加快加载速度。存档保存在当前浏览器中。

已经下载过旧版本的玩家无需重新下载图片包：请分别下载最新的 [CMD 启动器](https://raw.githubusercontent.com/gcwoody/aeons-end-project/friend-preview/Play%20Aeon%27s%20End%20Demo.cmd) 和 [更新脚本](https://raw.githubusercontent.com/gcwoody/aeons-end-project/friend-preview/update-local-demo.ps1)，将它们放进已有项目根目录（替换旧 CMD），再运行启动器。后续启动会跟随 `friend-preview` 分支更新。

### 替换卡图

可以用自己汉化好的卡图替换网页版中的卡牌图片，不需要修改代码。

1. 把汉化好的卡图放进任意一个文件夹，例如项目根目录下的 `localized-cards/`（不必放进 `image-database/`）。
2. 文件名使用以下任一种写法：
   - 卡牌 ID，例如 `crystal.jpg`、`searing_ruby.png`。英文卡名重复时请用卡牌 ID 区分，例如 `crystal` 与 `wave9_crystal`、`spark` 与 `wave9_spark`。
   - 英文卡名，与 `image-database/cards/` 中的原图文件名对应，可省略 `(Aeon's End)`，例如 `Crystal (Aeon's End) Front.jpg`、`Searing Ruby.png`。原图文件名带 `Front`/`Back` 时，文件名也必须带 `Front`（卡牌只替换正面，`Back` 文件会被跳过）。
   - 支持 `.png`、`.jpg`、`.jpeg`、`.webp`、`.avif`；建议扩展名与原图一致。原图扩展名和目录结构不会改变，图片也不会被缩放。
3. 先预览（不改动任何文件）：
   ```powershell
   node scripts/replace-card-images.mjs localized-cards --dry-run
   ```
4. 正式替换：
   ```powershell
   node scripts/replace-card-images.mjs localized-cards
   ```
   替换前会先把涉及的原图按原目录结构备份到 `image-database/.backup/<时间戳>/`，并在该目录写入 `manifest.json`（记录每张卡替换前后的 SHA-256），备份成功后才覆盖原图。匹配不到、同名歧义、同一张卡有多个输入文件、目标不存在，或图片宽高比与原图相差超过 10% 的文件都会列出并跳过。
5. 重建缩略图和图片导入映射（替换后必须运行）：
   ```powershell
   cd aeons-end-ui
   npm run generate:images
   ```
6. 确认生效：重新打开或强制刷新页面，卡牌市场、手牌和牌库查看中的卡面应显示为新图；缩略图在 `aeons-end-ui/src/card-thumbs/<卡牌ID>.webp`。如果使用 `Play Aeon's End Demo.cmd` 的本地试玩包，还需在 `aeons-end-ui` 运行 `npm run build:local-demo` 重新生成 `local-demo-site/`。
7. 撤销替换：把对应时间戳备份目录里的 `cards/` 拷回 `image-database/`，再运行一次 `cd aeons-end-ui; npm run generate:images`：
   ```powershell
   Copy-Item -Recurse -Force "image-database\.backup\<时间戳>\cards\*" "image-database\cards\"
   ```

`image-database/` 和 `aeons-end-ui/src/card-thumbs/` 都在 `.gitignore` 中，替换卡图不会产生需要提交的改动。

### 用 TTS 汉化图包批量导入（图集裁切）

TTS 汉化补丁是整张精灵图（多张卡排成网格），不能直接当单卡图使用。仓库自带裁切导入器：`scripts/import-tts-patch.py`，映射表在 `scripts/tts-patch-mapping.json`（卡牌 ID → 图集文件 + 网格规格 + 格点坐标）。

```powershell
# 先预览（不修改文件）
python scripts/import-tts-patch.py "C:\path\to\末日汉化补丁" --dry-run
# 正式导入（原图先备份到 image-database/.backup/<时间戳>/，裁切格点缩放到原图尺寸后覆盖）
python scripts/import-tts-patch.py "C:\path\to\末日汉化补丁"
cd aeons-end-ui; npm run generate:images
```

当前映射覆盖基础版（wave1）全部 83 张卡；Beyond the Breach（wave9）没有对应的中文图集，保留英文原图。裁切公式：`x=[round(col*W/gw), round((col+1)*W/gw)]`，`y` 同理（`W×H` 为图集尺寸，`gw×gh` 为网格列数×行数）。新增已汉化图集时，在映射表里追加条目并重跑即可。注意 `Crystal`/`Spark` 等重印卡有多个同名格点，需按插画确认格点；天罚牌可按右下角阶段数字和卡面插画区分。

## English

This is an unofficial browser demo of *Aeon's End*. One player controls both Mages as they work together to defeat a Nemesis.

The current development workspace includes Simplified Chinese and English UI switching, a guided core-action tutorial, animation-speed and reduced-motion settings, and migratable v4 local saves. Card artwork remains English; some card-specific engine prompts and log messages are still being converted to structured translations.

Play online: [Open the demo](https://aeons-end-demo.xiaoas.xyz/).

### Play locally on Windows

1. [Download the latest friend-preview project ZIP](https://github.com/gcwoody/aeons-end-project/archive/refs/heads/friend-preview.zip) and extract all files.
2. Double-click `Play Aeon's End Demo.cmd` in the project folder.
3. On first launch, the updater checks for missing or changed game files. Later launches download only changed files. If the network is unavailable, it tries to start the installed version.
4. The game opens in your browser. Keep the command window open while you play; close it to stop the game.

You do not need to install Node.js or npm. Card images load from local files for faster access. Saves are stored in your browser.

Players with an older local copy do not need to download the image package again. Download the latest [CMD launcher](https://raw.githubusercontent.com/gcwoody/aeons-end-project/friend-preview/Play%20Aeon%27s%20End%20Demo.cmd) and [updater script](https://raw.githubusercontent.com/gcwoody/aeons-end-project/friend-preview/update-local-demo.ps1), put them in the existing project folder (replace the old CMD), and run the launcher. Future launches follow the `friend-preview` branch.
