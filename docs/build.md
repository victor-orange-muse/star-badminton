# 构建、分发与验证

## 日常开发

安装 Node.js 24，或使用 22.18 以上的 Node.js 22。进入有 `package.json` 的仓库目录运行 `npm start`。首次启动按 `package-lock.json` 安装依赖，开发服务仅绑定本机地址。修改依赖或切换分支后用 `npm ci` 重新安装。

修改 `src/` 下的代码和界面。编辑 `src/page.html` 中的片段时，文件名相对于 `src/`。训练和动作检查还依赖 `lab/`。用 `npm run typecheck` 单独运行 TypeScript 检查。用 `npm run build` 生成可双击的单文件网页，网页不依赖 CDN。重新构建网页会保留已有的桌面和安卓包，修改游戏后要单独重建要分发的客户端。

## 通过 GitHub 手动打包

[打包配置](../.github/workflows/package.yml)只接受手动运行。该文件进入默认分支并启用 Actions 后，有写入权限的协作者可以在 Actions 中选 **Star Badminton · 手动打包**，点击 **Run workflow**，选择分支。可勾选在 Linux 上额外运行两套联机服务的回归测试。详见 [GitHub 手动运行说明](https://docs.github.com/en/actions/managing-workflow-runs-and-deployments/managing-workflow-runs/manually-running-a-workflow)。

下载该次运行的 Artifacts。三个任务独立打包，某个平台失败时仍可下载成功平台的产物。勾选测试时请同时确认测试结果，产物在测试前上传。云端构建只生成临时签名的安卓预览包，不读取团队证书，也不会发布 Release。

| 产物 | 解压后如何使用 |
| --- | --- |
| StarBadminton-Android-Web | 浏览器双击 `index.html`，或者安装 `StarBadminton-Preview.apk` |
| StarBadminton-Windows | 完整解压里面的便携 ZIP，再运行 `StarBadminton/StarBadminton.exe` |
| StarBadminton-macOS | 打开 DMG，将 `StarBadminton.app` 拖入「应用程序」 |

## 本地桌面构建

在仓库根目录运行 `npm ci` 后，选用所需命令。首次打包会在 `platforms/desktop/` 安装独立工具，并下载目标系统的 Electron 运行时。桌面包随附浏览器运行时，因此体积大于离线网页。网页和安卓应用都不包含 Electron。

| 命令 | 用途 |
| --- | --- |
| `npm run desktop` | 构建并启动桌面窗口，适合验证房主操作 |
| `npm run build:desktop` | 在 Windows 生成 x64 ZIP，在 Mac 生成当前架构 DMG |
| `npm run build:desktop -- --platform=win32 --arch=x64` | 明确指定 Windows x64，可在 Mac 上交叉打包 |
| `npm run build:desktop -- --platform=darwin --arch=arm64` | 在 Mac 上生成 Apple 芯片版，Intel 版用 `--arch=x64` |
| `npm run test:desktop` | 使用已打包的本机程序做窗口和回环联机测试 |

成品在 `dist/`，未压缩应用在 `dist/desktop/`。Mac 使用本地临时签名，未经 Apple 公证。Windows 版没有发布者签名。面向公众分发前需使用团队签名流程。大厅和比赛画面均可点击全屏按钮，独立窗口支持 F11 或 Alt + Enter。

离线打包可将与 `platforms/desktop/package.json` 中版本匹配的原版 Electron ZIP 放在 `ELECTRON_ZIP_DIR` 指向的目录，保留原始文件名。请先按官方校验文件核验下载。图标源为 `android/res/drawable/star_open.xml`，修改图标后运行 `node platforms/desktop/icons.mjs` 重建桌面图标。

## 本地安卓构建

`npm run build:android` 使用 JDK 17 和 Android SDK 的 Platform 36、Build Tools 36.0.0。无需 Gradle。临时预览包使用独立包名，可以和原联机版共存。预览包每次重新生成签名，更新时可能需要卸载旧预览包，卸载会移除该预览版数据。原 Windows 脚本和团队证书用法见 [Android 构建说明](../android/README.md)。

## 回归与排查

首次运行浏览器测试前执行 `npx playwright install chromium`，让浏览器和锁定的 Playwright 版本匹配。macOS 测试默认使用 Playwright 的无头浏览器。Windows 和 Linux 如未安装对应版本，会尝试本机常用的 Chrome 或 Edge 路径。可设置 `EDGE_PATH` 显式指定兼容 Chromium 的浏览器。Linux CI 使用 `npx playwright install --with-deps chromium`。多进程占用过高时将 `TEST_CONCURRENCY` 设为 `1`，默认最多同时跑三份测试文件。

| 命令 | 验证内容 |
| --- | --- |
| `npm test` | 构建、玩法、物理、AI、输入、裁判、录像、赛事、浏览器布局和桌面房间服务 |
| `npm run test:lan` | 只测桌面房间服务、消息、二维码和双浏览器七分局 |
| `npm run test:android` | 在本机 JVM 中运行与 APK 相同的房间服务，用模拟 WebView 接口连接两份页面。需要 PATH 中有 `java` 和 `javac` |
| `npm run test:all` | 合并运行 `npm test` 与安卓服务测试，不含独立窗口测试 |
| `npm run test:desktop` | 在临时用户目录中打开实际应用，验证全屏、键盘开局、浏览器加入、计分和关房 |

两套联机测试只监听 `127.0.0.1`，截图在 `test-results/`。手机热点、客户端隔离、网络授权、系统回收和切换网络仍需要按[实机检查表](LAN-TEST.md)验证。
