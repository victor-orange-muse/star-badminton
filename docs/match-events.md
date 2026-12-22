# 七分对局事件

当前适用于 src/ 构建的游戏。Star376.html 和 Muse04 动作库保持独立。

在界面初始化时调用一次 onMatchEvent，销毁界面时调用返回的函数取消监听。事件是同步、只读的简单数据，不携带角色或轨迹对象。新界面不需要读取人体动作变量。

~~~js
import { onMatchEvent } from "../../game/events.js";
const unsubscribe = onMatchEvent("shot", ({ hitter, type, name, kmh }) => {
  // 可在这里更新球速或播放提示音
});
~~~

| 事件 | 触发时机 | 数据 |
| --- | --- | --- |
| match:start | 七分对局开始或重开，首次发球前 | 空对象 |
| shot | 发球或击球，完成轨迹求解后 | hitter 为 you 或 cpu，type、name、kmh 为球种、名称和初速 |
| point | 正式对局完成判分后 | winner、reason、fault 和双方比分 you、cpu |
| match:end | 最后一分横幅结束时 | you、cpu |

练习不计入战报。总拍数和最长回合含发球，杀球只统计 smash。下网、出界按失分方合计，不统计未接到球。回放沿用原版，只保存最后一分。战报只在内存中保存本局。

若以后移植 V37.6.1，保留上述四个事件的时机即可复用战报。人物起跳、架拍、预挥和随挥不应额外触发 shot。
