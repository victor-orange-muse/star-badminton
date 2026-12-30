# 星星羽毛球 · Android 试玩版

应用通过系统 WebView 加载 APK 内的 `assets/index.html`。游戏可离线运行。联机测试包使用独立包名 `io.github.victororangemuse.starbadminton.lan`，声明 INTERNET 供原生局域网套接字使用，WebView 仍禁止联网。仅在「好友对战 → 创建房间」后监听，关闭房间或销毁 Activity 时释放。详见[联机测试步骤](../docs/LAN-TEST.md)和[开发交接](../docs/LAN-HANDOFF.md)。需要 Android 8.0 或更高版本、较新的 Android System WebView，以及支持 WebGL 2 的设备。

横屏打开后可直接进入比赛或训练。系统返回键在好友房间内直接退出房间，在单机场上打开暂停菜单，在弹窗中关闭当前弹窗，在结算页返回大厅，在大厅退出应用。

## Windows 本地打包

项目使用 Node.js、npm、JDK 17、Android SDK Platform 36 和 Build-Tools 36.0.0。将 JDK 的 bin 加入 PATH。若 SDK 不在常用位置，设置 `ANDROID_HOME`。在仓库根目录用 PowerShell 运行以下命令。

```powershell
npm ci
pwsh -NoProfile -File .\android\build.ps1
```

脚本先通过 Vite 重建离线游戏，再用 SDK 工具编译、对齐、签名并验证 APK。安装包位于 `dist\StarBadminton-StarOpen.apk`。下一次运行 Vite 构建会清空 dist 目录，需保留的成品请另存。

## 预览版签名

首次构建在 `%LOCALAPPDATA%\StarBadminton\signing` 中生成本机预览签名。私钥及凭据均留在仓库外。凭据由 Windows 当前用户保护。后续覆盖安装需要相同的签名，请妥善保管。其他电脑独立构建默认使用不同签名。发布新版时递增 `AndroidManifest.xml` 中的 `versionCode` 并更新 `versionName`。
