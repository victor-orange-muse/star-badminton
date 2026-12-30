# 星星羽毛球官网

官网是纯静态页面。「立即开打」进入游戏大厅，「实机演示」播放本地录制的比赛短片，「下载离线版」保存可独立运行的 HTML 游戏。首页和游戏不依赖第三方在线资源。官网不提供跨网匹配。游戏原有的客户端局域网对战保留。

## 预览和打包

已经拿到 `StarBadminton-Site.zip` 的玩家解压后打开顶层 `index.html` 即可。请保持 `assets/` 和 `play/` 的相对位置不变。

开发时使用 Node.js 24，在仓库根目录运行 `npm ci` 后即可使用下列命令。

| 命令 | 作用 |
| --- | --- |
| `npm run site` | 先构建，再在 [127.0.0.1:4173](http://127.0.0.1:4173/) 预览。按 Ctrl+C 关闭。 |
| `npm run build:site` | 生成 `dist/site/` 和 `dist/StarBadminton-Site.zip`。Windows 使用系统 tar，macOS 和 Linux 使用 zip。 |
| `npm run test:site` | 构建后运行浏览器测试，覆盖项目子目录和本地文件。 |

维护入口是 `website/index.html`、`website/site.css` 和 `website/site.js`。根目录 `index.html` 是自动生成的游戏文件。构建时将其复制到 `play/index.html`，再把官网的试玩、下载链接指向这一份文件。修改页面后重新构建并刷新即可。

## GitHub Pages

`main` 保存项目源码，根目录的 `index.html` 仍是单文件游戏。独立的 [gh-pages 分支](https://github.com/victor-orange-muse/star-badminton/tree/gh-pages) 在根目录展示官网，游戏位于 `play/index.html`。可以直接[下载这个分支](https://github.com/victor-orange-muse/star-badminton/archive/refs/heads/gh-pages.zip)。

首次启用站点时，仓库管理员在 [Settings → Pages](https://github.com/victor-orange-muse/star-badminton/settings/pages) 选择 `Deploy from a branch`，指定 `gh-pages` 和 `/ (root)` 后保存。发布状态和站点地址以该页面为准。

更新时先运行 `npm run test:site`，把生成的 `dist/site/` 内容同步到 `gh-pages` 分支根目录，包含 `.nojekyll`。只发布此目录，整个 `dist/` 还有其他平台的打包文件。构建脚本不会推送或修改远程设置。

## 画面与动效

主视觉基于项目游戏大厅的星星吉祥物，使用内置 ImageGen 生成，见[美术说明](website-art.md)。标题采用本地 Noto Sans SC 900 中文字形子集，附 [SIL OFL 许可](../website/assets/OFL.txt)。英文标识和导航图形为本项目 SVG。

参考 [OpenMotion 导演动作脚本](https://github.com/nexu-io/openmotion/blob/main/skills/openmotion-director/references/action-script.md) 的镜头组织方法。首屏包含标题推进、弧线划入和亮点响应。用户开启减少动态效果的设置时直接展示静态画面。实机视频为本地游戏运行画面，经切换机位和慢放剪辑，时长 11.5 秒，1280 × 720，30 fps，无声。影片由玩家主动播放，不参与首屏下载。
