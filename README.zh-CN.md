# jelly-stickers

[English](README.md)

像果冻一样的模切贴纸。每个字、每个小图案都是独立的软体：会落下、晃动、被拖动，也会带动旁边的字。白色纸边不画在图里，而是围着图案实时计算，所以会拉伸、黏连，再断开。

基于 WebGL，压缩后约 6.5 KB，无依赖，支持原生 JavaScript 和 React。

> **状态：** 开发中，还没有发布到 npm。正式版会附带一套 SVG 贴纸。

## 用法

```js
import { mount } from "jelly-stickers";

const live = mount(document.querySelector("#hello"), sticker);
live.play();                 // 重新入场
live.tune({ damping: 5 });   // 多晃一会儿
live.destroy();
```

```jsx
import { JellySticker } from "jelly-stickers/react";

<JellySticker sticker={sticker} style={{ width: 240 }} />
```

贴纸会撑满所在元素的宽度，大小由你决定。

### 选项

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

代码采用 [MIT](LICENSE)，附带的贴纸会使用单独的许可。
