# 局域网真人对战开发交接 · V40.2 历史记录

V41.0 已支持安卓与电脑建房。当前文件路径、打包命令和测试流程见[架构](architecture.md)、[构建指南](build.md)和[实机检查表](LAN-TEST.md)。下文记录 V40.2 的原始交接信息和当时的安装包。

更新于 2026-12-30。分支 `feature/lan-multiplayer`，基于 Preview 15 / Studio V40.2 的本地 `2862afe`。安装和验收见 [手机测试步骤](LAN-TEST.md)。

## 版本与协作

- 原仓库 `D:\StarBadminton\star-badminton` 保持在 `feature/preview15-broadcast-stories`。检查时只有未跟踪的 `docs/HANDOFF.md`，保留在原目录。独立工作树为 `D:\my_own_game\.lan\star-badminton`。两处共享 Git 历史，修改和构建产物分开。
- 远端主线 `ca69c13` 已包含动作分支 `motion/backhand-rally-402` 的 `d1426ae` 和 `integration/preview15-motion401` 的 `17f791d`。本地额外保留 `36f6938`、`e404753`、`2862afe` 的分间氛围、运镜、关键分特写和慢放。联机成果单独同步到 GitHub 的 feature/lan-multiplayer 分支，未合并主线。
- 后续协作先检查 `git worktree list`、`git status -sb` 和双方提交。涉及动作时优先核对 `actions.js`、`movement.js`、`update.js` 和 `launch.js`，保留对方的骨架和步伐更新。根目录 `index.html` 由构建生成，整合源码后重建。不要直接合并两个生成文件。

## LAN 01–09 进度

| 阶段 | 已实现 | 本轮验证与缺口 |
| --- | --- | --- |
| 01–02 / P0 | 安卓原生 HTTP 与 WebSocket、地址选择、离线二维码、手输网址、独立 APK | Java 服务在 Windows 回环加载同一单文件，测试直接从二维码像素解码。安卓网卡枚举、原生桥、iOS 相机与 Safari 待真机 |
| 03 / P1 | 单席位、双方准备、三秒倒数、连接状态和双端 RTT | 两个 Edge 页面连通，第二客机被拒。前后台、系统网络权限及热点可达性待测 |
| 04–05 / P2 | 双人移动、画面与发球区旋转、自方比分在前 | 触屏模拟、键盘、两侧坐标、球路和落点检查通过。真实多指与刘海屏待测 |
| 06–07 / P3–P4 | 长短发、后场、前场、进攻、同规则移动与触球，原轨迹与判分引擎 | 实际发球、双方回球、逐分核对至 7 分。特殊滚网、边线和极限救球仍需双机专项覆盖 |
| 08 | 客机移动预测、平滑校正、球路时间采样、有限回看和时钟偏差估计 | 桌面有读数。未验证手机 60 FPS、稳定 30 Hz 和 Wi-Fi RTT 低于 20 ms |
| 09 | 断线暂停、原席位重连和飞行恢复、退出关闭 | 实测刷新客机和飞行中主动断开 WebSocket，恢复同一拍。热切网、系统回收、长时间丢包待测 |

## 源码与数据流

1. `android/src/GameActivity.java` 的 `StarRoom` 暴露 addresses、create、poll、send、stop。只从允许的 Wi-Fi、热点、网桥或以太网接口列出私网 IPv4，创建时传地址索引。保留 `setBlockNetworkLoads(true)`、禁文件和内容访问、限制导航、禁明文 WebView 请求。INTERNET 权限用于原生套接字。Java 仅调用固定的待收包通知，数据走队列，不执行网络字符串。安卓返回、离房和 Activity 销毁会清理服务。
2. `android/src/LanServer.java` 绑定选定地址的动态端口。仅响应含 96 位随机码的指定 GET 路径，读取 APK 的 `assets/index.html`。只接受私网来源，桌面测试另允许回环绑定时的回环来源。WebSocket 校验 Host、Origin、版本、Key、路径，第一位客机以 128 位随机会话值占座。并发套接字上限 4，比赛席位 1，单个客机文本帧上限 512 字节，每秒最多 120 帧，收发队列有界。该实现支持浏览器短消息，不提供通用 WebSocket 分片。HTTP/WS 明文，房间地址等同邀请凭证，只适合可信局域网。
3. `src/lan/room.js` 负责二维码和连接状态机。二维码库在构建时打入单文件，无 CDN。浏览器由房间路径识别身份。客机约每 400 ms 发送心跳，房主返回本端时刻，客机估算偏移并回执，双方显示应用层 RTT。输入停滞约 300 ms 后停止远端移动，约 600 ms 无消息时暂停，约 4.5 秒无消息进入断线处理。正常关闭套接字会更早触发。每 800 ms 尝试重连，预留约 20 秒。席位保存在同一标签页的 sessionStorage 中，换标签页或房主进程退出无法恢复。
4. `src/lan/protocol.js` 白名单只允许准备、心跳及回执、退出、二维方向和一个按键。检查字段、递增序号、有限值及范围。击球另校验 turn、球权、比赛阶段和时间戳。客机不能提交人物位置、轨迹、比分和胜者。重连后新连接重置输入序号，房主继续维护比分和单调状态序号。
5. `src/main.js` 只在联机比赛中切换到 `src/lan/court.js`。房主用每步不超过 1/60 秒的子步更新，调用共用的 advanceActors、moveActor、launchServe、tryPlayerHit、finishLanding 和 endPoint。联机绕开 AI 发球、拦截、出拍、战术和单机战报事件。球过网、滚网、下网、界内外与首次落地点沿用原引擎，地面滚动只影响显示。判分检查仍在 rally 且存在当前球，一旦计分立即离开 rally。先到 WIN_SCORE 即结束。
6. `src/lan/controls.js` 复用原摇杆响应函数，联机键位独立。双方统一右手、对等身高速度、手动跑位、三键点按与 1.05 秒缓冲。每次触球重新判断当前接触条件。客机发击球指令时附本地时钟修正后的时间，房主最多回看该拍 80 ms，另受实测 RTT 与帧余量约束。只回看羽毛球，已判分的球不会回滚。未实现整场历史回滚、跳跃、长按蓄力和单机全控制方案。
7. `src/lan/view.js` 将双方交换，水平两个轴和速度同时取反，高度保持，映射击球点、落点、方向、发球区与比分。双方都使用原来的比赛机位和角色动画。状态目标 30 Hz，发球、回球、判分及新分在模拟帧结束立即发。每拍首次和重连时重发压缩球路采样，后续帧同步进度和权威位置。客机预测只影响显示，无判分入口。退出恢复之前的镜头和左右手设置。

## 构建与复测

Windows 依赖 Node.js、npm、JDK 17、Edge、Android SDK 36 与 build-tools 36.0.0。PowerShell 在独立工作树执行以下命令。

```powershell
npm ci
npm run build
$env:EDGE_PATH = 'C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe'
node --test tests/lan.test.js
node --test --test-concurrency=2 tests/*.test.js
pwsh -NoProfile -File .\android\build.ps1
```

- `tests/lan/ServerHarness.java` 只为测试提供 127.0.0.1 和标准输入输出。测试在 Edge 房主页面模拟 StarRoom 接口，客机通过真实 HTTP / WebSocket 使用生产 Java 服务。没有手机、模拟器或 Safari 参与。测试会保存房间、双方视角、终局截图到 `test-results/lan`。
- 本次更新原大厅测试中「必须有一个禁用入口」的旧预期，改为验证玩法入口都已启用，并单独检查好友对战。一次并行回归中该用例在首次加载离线 HTML 时超过 6 秒，同一用例单独重跑通过。仅将此用例的首次导航超时调整为 15 秒，操作超时仍为 6 秒。其它原测试保持原样。
- 打包脚本重新生成单文件、编译两个 Java 源文件并沿用已有预览签名。包名 `io.github.victororangemuse.starbadminton.lan`，versionCode 16，版本 `1.0.0-preview.15-lan.1`。默认输出 `dist/StarBadminton-StarOpen.apk`，下一次构建会清空 dist，保留的 APK 请另存。不要复制签名私钥或凭据。

## 本轮证据与下一阶段

- 最终整套回归 106 项通过，失败 0 项，跳过 0 项，耗时约 202 秒。随包 regression.log 记录该轮并行测试。该轮房主 7∶1，约 57.3 FPS、29.5 Hz，客机七个分间延迟读数依次为 9、10、16、9、10、27、11 ms。room.png、host.png、guest.png、final.png 分别为房间、房主、客机、终场截图，图中回环二维码已失效。
- 双 Edge 独立联测一次房主 7∶1，客机 1∶7。逐分核对及终场再次输入未见重复得分或比分偏差。房主页面计得约 60 FPS，活跃状态流约 30.3 Hz，客机分间七个延迟样本 8–11 ms。频率统计跳过超过 500 ms 的掉线区间，含即时事件。首次未优化联测延迟样本为 22–26 ms。另一次并行回归中测得 52.6 FPS、29.4 Hz、分间延迟样本 9–47 ms。负载会改变读数，不能据此承诺手机表现。
- 交付 APK 的 SHA-256 为 `1594CF8B9AD119C05A8D2E588B88C5C66C0507EF373C4310966B032DED50C4B8`。后续自行重建时签名及打包时间可能变化。
- APK 已通过对齐和 v2/v3 签名验证。已检查包名、入口、DEX 中的服务和桥接类，包内 HTML 与构建文件 SHA-256 相同。构建时 ADB 两次扫描均无连接设备。
- 2026-12-30，玩家反馈首次线下联机测试成功。尚未记录两端机型、浏览器、联网方式、终局比分或延迟，暂不标记具体场景通过。
- 下一步优先完成 [实机表](LAN-TEST.md)。若热点不通，先核对网卡名称、地址与热点客户端隔离，再判断服务是否成功绑定。记录 WebView 与 Safari 版本、帧耗、连续十局丢包和来回延迟分布。随后增加高速接杀、滚网、边线、恢复超时和锁屏场景，按真机结果调整时钟估计与预测。
