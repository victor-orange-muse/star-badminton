# 星星羽毛球 · Android

系统 WebView 加载 APK 内的 `assets/index.html`。需要 Android 8.0 或更高版本、较新的 Android System WebView，以及支持 WebGL 2 的设备。WebView 的联网与外部导航受限。原生局域网套接字使用 INTERNET 权限，仅在「好友对战 → 创建房间」后监听，关闭房间或销毁 Activity 时释放。详见[联机测试步骤](../docs/LAN-TEST.md)。

横屏打开后可直接进入比赛或训练。系统返回键在好友房间内直接退出房间，在单机场上打开暂停菜单，在弹窗中关闭当前弹窗，在结算页返回大厅，在大厅退出应用。

## 本地打包

浏览器开发直接用 `npm start`。只想拿预览 APK 时可以使用[手动云端打包](../docs/build.md)，本地不需要安卓工具链。

本地生成 APK 适用于 macOS、Windows 和 Linux。准备 Node.js 24、JDK 17、Android SDK Platform 36 和 Build Tools 36.0.0。设置 `JAVA_HOME` 或将 JDK 的 bin 加入 PATH。如果 SDK 不在系统常用位置，设置 `ANDROID_HOME`。已安装 SDK 命令行工具时可用 `sdkmanager "platforms;android-36" "build-tools;36.0.0"` 安装所需组件。

```sh
npm ci
npm run build:android
```

脚本先构建离线游戏，再直接用 SDK 工具编译、对齐、签名、验签，并逐字节检查 APK 中的网页。无需 Gradle。安装包与桌面产物可以同时保存在 `dist/`。

## 签名与存档

| 情况 | 输出 | 包名后缀 |
| --- | --- | --- |
| 未提供证书或运行手动云端打包 | `dist/StarBadminton-Preview.apk` | `.lan.preview` |
| 提供既有证书 | `dist/StarBadminton-Android.apk` | `.lan` |
| 原 Windows 脚本 | 另存为 `dist/StarBadminton-StarOpen.apk` | `.lan` |

临时签名每次重建都不同。预览包可与原联机版并存，数据各自独立。重装新的临时预览包可能需要先卸载旧预览包，卸载会清除该预览版存档。请确认应用名为「星星羽毛球·预览」。

覆盖升级原联机版需要相同证书。为打包进程提供 `STAR_ANDROID_KEYSTORE`（密钥库路径）、`STAR_APK_SECRET`（库和密钥使用同一密码）和可选的 `STAR_ANDROID_ALIAS`（默认 `preview`），再运行 `npm run build:android`。不要把密钥库或密码提交进仓库。发布新版时同步更新清单中的 `versionCode`、`versionName` 和项目版本。

## 继续使用原 Windows 预览签名

```powershell
npm ci
pwsh -NoProfile -File .\android\build.ps1
```

这个入口沿用 `%LOCALAPPDATA%\StarBadminton\signing` 中的 `preview.p12` 和由当前用户保护的 `preview.dpapi`。两者都不存在时才生成新身份。首次生成需要在 PATH 中找到 `keytool`。另一台电脑独立构建默认使用不同签名。
