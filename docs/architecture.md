# V37.4 模块化与回归测试

基线为 main 的 48c38c2。这个分支保留原版视觉、控制、物理参数和训练工具。主要目标是让球路、界面、人体动作可以分别维护。

## 入口与职责

- src/main.js 初始化输入、面板、渲染和主循环。src/page.html 决定各 HTML 片段顺序，src/ui/styles 管理样式。
- src/game/state.js 保存单局共享状态。match.js 主持发球、计分和局末，update.js 推进时间，actions.js 处理击球与缓冲，movement.js 处理移动、支撑和跳跃。
- src/game/contact.js 判断接触与身位，shots.js 选择球种和出球参数，launch.js 把结果应用到对局。
- src/game/physics/ 中 drag.js 做阻力积分，solver.js 管理预计算网格、求解和缓存，targets.js 给出速度和过网目标，trajectory.js 生成与采样轨迹，net.js 处理触网和滚网。球场坐标和高度以米计，时间以秒计。
- src/game/ai/ 分开防守、选球、战术、训练和风格配置。src/game/config/ 中的参数改动应与物理测试一同评审。
- src/render/ 管理 Three.js 场地、相机、人物与特效。src/ui/ 管理开场、对战、复盘、设置和结算。src/input/ 处理键盘、摇杆与击球面板。src/audio/ 管理合成音效。
- src/platform/ 包含浏览器复制、下载和时钟。src/dev/ 保留调试场景、统计、审计接口和可下载的 Python 脚本。src/vendor/ 保留从原版提取的 Three.js 包。assets/ 预留给后续外部资源。

轨迹、触网、移动、击球及 AI 计算模块可以在 Node 中加载。比赛流程仍共享状态，部分函数直接调用 HUD、练习和音效。下一阶段可逐步将这些调用改成局内事件，避免一次性改动判分时序。

## 球馆与场地

`src/render/scene.js` 管理 Three.js 场景、相机和渲染循环，调用 `buildLighting()` 设置灯光，再通过 `court.js` 的 `buildCourt3()` 创建场地。场地按地面、场线和球网、看台与场边设施、比赛提示的顺序组装。场线和发球区继续使用 `COURT` 中的比赛尺寸。

`src/render/arena.js` 是球馆入口，提供地面、灯光和计分牌接口，并在 `buildArena(g)` 中批量绘制重复物件。环境模块均在 `src/render/environment/` 下。

| 文件 | 职责 |
| --- | --- |
| `stands.js` | 三面看台的布局、座位与通道，负责将局部位置转换到场馆坐标 |
| `crowd.js` | 根据座位生成观众的外形、颜色和空座分布 |
| `lighting.js` | 半球光、主光、补光、阴影参数及看台灯架 |
| `equipment.js` | 裁判椅、裁判、场边设备和接触阴影 |
| `signage.js` | 横幅、地面标识、场号牌和动态计分牌 |
| `floor.js` | 馆内地面、场垫和渐变光照贴图 |

修改球馆时保留 `view3.arena` 的七个引用。主题通过 `floor`、`mat`、`matInner`、`crowdMesh` 和 `standMesh` 调整材质。观众头部挂在观众网格下，灯带挂在看台下，场边设施归入 `signs`，使它们能随父对象一起隐藏。慢放在克隆场景内隐藏 `chair` 和 `signs`，按主题与机位单独控制观众和看台。相关回归检查见 `tests/arena.test.js`。

## 构建与协作

开发用 npm ci 和 npm run dev。Vite 直接加载 src/main.js。npm run build 将源码打包，组合页面、样式、Three.js 与 Python 脚本，同时写入 index.html 及 dist/index.html。保留根目录成品使下载者能直接离线试玩。

多人协作先合并 src/，再重新构建生成 index.html。不要手工合并生成文件。若主分支还有直接编辑旧 HTML 的新提交，需要先将对应改动迁入源码，避免被构建覆盖。

## 检查命令

- npm test 会先构建，再测试高远轨迹、触网、浏览器布局、发球、五个场景、结算和重开。设置环境变量 BASELINE_HTML 指向原版 HTML 可增加三方对比。
- npm run check:motion 检查双击跳、接发及支撑期的脚部位移。npm run audit:motion 输出详细运动数据到 audit374-result.json。两项保留原审计脚本的观测方式，需人工解读数值。
- 浏览器测试在 Windows 使用 Edge 或 Chrome。运动脚本默认使用 Edge，其他环境设置 EDGE_PATH 指向兼容 Chromium 的可执行文件。

## 复测记录

原版、离线构建与开发服务在 390 × 844 浏览器模拟中，布局采样、五个场景的初始球种与轨迹数据、七分对局的发球和强制局末重开流程一致。原版和重构版各完成双方 32 次短发接球，结果均为 32/32。弓步和鱼跃在原检查时间窗中的脚部漂移均为 0。完整运动审计未报告页面异常。

支撑结束后的滑脚、后退架拍偏晚、部分高点击球的拍头与球位置偏差仍可复现。详见仓库原有的 V37.4 独立审计报告。本阶段没有修改碰撞或动作参数。未覆盖手机真机、小游戏容器和长时间训练。
