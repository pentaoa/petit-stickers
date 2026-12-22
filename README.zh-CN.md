# petit-stickers

<p><img src="svg/hello.svg" width="200" alt="你好"> <img src="svg/garden.svg" width="180" alt="花园"> <img src="svg/wip.svg" width="220" alt="施工中"></p>

[English](README.md)

像果冻一样的模切贴纸。每个字、每个小图案都是独立的软体：会落下、晃动、被拖动，也会带动旁边的字。白色纸边不画在图里，而是围着图案实时计算，所以会拉伸、黏连，再断开。

基于 WebGL，压缩后约 6.5 KB，无依赖，支持原生 JavaScript 和 React。

> **状态：** 开发中，还没有发布到 npm。

## 用法

```js
import { mount } from "petit-stickers";
import { hello } from "petit-stickers/stickers/hello";

const live = mount(document.querySelector("#hello"), hello);
live.play();                 // 重新入场
live.tune({ damping: 5 });   // 多晃一会儿
live.destroy();
```

```jsx
import { PetitSticker } from "petit-stickers/react";
import { hello } from "petit-stickers/stickers/hello";

<PetitSticker sticker={hello} style={{ width: 240 }} />
```

贴纸会撑满所在元素的宽度，大小由你决定。

## 贴纸

<!-- stickers -->
<table>
<tr><td align="center"><img src="svg/hello.svg" width="150" alt="你好"><br><code>hello</code></td><td align="center"><img src="svg/garden.svg" width="150" alt="花园"><br><code>garden</code></td><td align="center"><img src="svg/port.svg" width="150" alt="港口"><br><code>port</code></td><td align="center"><img src="svg/read.svg" width="150" alt="读完啦"><br><code>read</code></td></tr>
<tr><td align="center"><img src="svg/lost.svg" width="150" alt="404 走丢了"><br><code>lost</code></td><td align="center"><img src="svg/fresh.svg" width="150" alt="新"><br><code>fresh</code></td><td align="center"><img src="svg/wip.svg" width="150" alt="施工中"><br><code>wip</code></td></tr>
</table>
<!-- /stickers -->

可以像上面那样单独引入，也可以从 `petit-stickers/stickers` 一起引入。只要静态图的话，直接用成品文件：`petit-stickers/svg/hello.svg`。

## 选项

| 选项 | 默认值 | 说明 |
|---|---|---|
| `interactive` | `true` | 悬停、点击和拖动。放在链接或按钮里时建议关掉 |
| `ready` | 无 | 推迟入场：`mount` 传 Promise，React 传布尔值 |
| `tuning.spring` | `0.5` | 弹性，越大回位越有力 |
| `tuning.damping` | `8` | 阻尼，越大停得越快 |
| `tuning.paper` | `0.075` | 白边宽度，相对最高的字 |
| `tuning.goo` | `1` | 黏稠度，越大越容易连在一起 |

React 里的 `handle` 是一个 ref，拿到的就是 `mount` 返回的对象。

## 做自己的贴纸

数据格式见[英文说明](README.md#your-own-stickers)。每个部件单独一张图，不要画白边和阴影。推荐 SVG，并写明 `width`、`height` 和 `viewBox`；位图请准备显示尺寸的 2–3 倍。

## 注意

- 屏幕阅读器读到的是完整的静态图。不支持 WebGL，或访客开启了「减少动态效果」时，会一直显示静态图。
- 可互动的贴纸会接管触摸，手指按在上面时不会滚动页面。
- 浏览器每页大约只能保留 16 个 WebGL 画布，每张会动的贴纸占一个。

## 授权

代码采用 [MIT](LICENSE)，贴纸图案采用[单独的许可](LICENSE-STICKERS)：可以免费使用，包括商业项目；不能转卖，也不能做成素材合集再分发。
