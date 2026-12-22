[下载 Windows 和 macOS 完整游戏](https://github.com/2972149323szy-boop/Schow-Fire/releases/latest)

# Schow Fire 1.7.10

苏州水乡第一人称射击游戏。支持好友 1v1、单人练习和靶场。每个平台只需要下载一个文件，游戏资源和运行环境已包含在内。

## 安装

- **Windows x64** 下载 `Schow-Fire-1.7.10-Windows-x64-Setup.exe`，运行安装程序并选择安装位置。程序未使用发行证书签名。
- **macOS Apple Silicon（M 系列）** 下载 `Schow-Fire-1.7.10-macOS-arm64.zip`，解压后将 Schow Fire 拖进「应用程序」。此版本只有本地签名，未经 Apple 公证，系统可能阻止打开。若遇到提示，请先核对文件来源与校验值。此包不适用于 Intel Mac。

## 开始对战

双方都安装 1.7.10。房主填写昵称，点击「创建房间」，把 5 位房间码发给好友。好友输入房间码后点击「加入」。连接失败时，打开「网络检测与直连」。在同一局域网内，房主选择「我来开房（直连）」，好友输入房主提供的局域网地址并点击「直连」。

也可以直接进入「练习模式」或「靶场」。点击游戏画面开始操作，按 Esc 暂停。大厅「帮助」中有操作说明。

## 从源码运行和修改

推荐使用 Node.js 24 LTS（本机验证版本为 24.24.0）。本机使用 Node 26 安装 Electron 时遇到 path.txt 缺失，切换到 Node 24 后重新执行 npm ci 即可。在 Windows 的命令提示符或 macOS 终端中进入含 package.json 的项目根目录，依次执行以下命令。

```sh
npm ci
npm test
npm start
```

首次安装需要联网下载 Electron。修改文件后退出游戏，重新运行 `npm start`。在 Windows 上运行 `npm run dist:win` 生成 x64 安装包，在 M 系列 Mac 上运行 `npm run dist:mac` 打包。产物位于 dist 目录。

- `main.js` 和 `preload.js` 管理桌面窗口和通信接口。
- 从 `game/index.html` 和 `game/game.js` 开始查看界面和对战逻辑。游戏资源在 game 目录内。第三方素材沿用各自许可和署名要求。
- `relay.js` 和 `upnp.js` 包含联机相关逻辑。修改通信协议后请用相同版本的两个客户端测试。

## 提交改动

在 GitHub 点击 Fork，克隆自己的副本，执行 `git switch -c gameplay-fix` 创建分支。修改后运行测试并试玩，提交改动并执行 `git push -u origin gameplay-fix`。在 GitHub 发起 Pull Request，目标选原仓库的 main 分支，写明改动、测试平台和复现步骤。

直接下载可编辑工程请用 [main 分支 ZIP](https://github.com/2972149323szy-boop/Schow-Fire/archive/refs/heads/main.zip)。早期 v1.7.10 发布页自动生成的源码归档仅含当时的说明文件。
