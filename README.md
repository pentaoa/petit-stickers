# petit-stickers

<p><img src="svg/hello.svg" width="200" alt="你好"> <img src="svg/garden.svg" width="180" alt="花园"> <img src="svg/wip.svg" width="220" alt="施工中"></p>

[中文](README.zh-CN.md)

Die-cut stickers that behave like jelly. Each character or doodle is its own soft body: it drops in, wobbles, can be dragged, and nudges its neighbours. The white paper rim is not part of the artwork. It is computed live around the ink, so it stretches, sticks and lets go as pieces move.

WebGL, about 6.5 KB gzipped, no dependencies. Plain JavaScript and React.

> **Status:** in development, not on npm yet.

## Use

```js
import { mount } from "petit-stickers";
import { hello } from "petit-stickers/stickers/hello";

const live = mount(document.querySelector("#hello"), hello);
live.play();                 // drop in again
live.tune({ damping: 5 });   // wobble for longer
live.destroy();
```

```jsx
import { PetitSticker } from "petit-stickers/react";
import { hello } from "petit-stickers/stickers/hello";

<PetitSticker sticker={hello} style={{ width: 240 }} />
```

The sticker fills the width of its element; pick whatever size suits the page.

## Stickers

<!-- stickers -->
<table>
<tr><td align="center"><img src="svg/hello.svg" width="150" alt="你好"><br><code>hello</code></td><td align="center"><img src="svg/garden.svg" width="150" alt="花园"><br><code>garden</code></td><td align="center"><img src="svg/port.svg" width="150" alt="港口"><br><code>port</code></td><td align="center"><img src="svg/read.svg" width="150" alt="读完啦"><br><code>read</code></td></tr>
<tr><td align="center"><img src="svg/lost.svg" width="150" alt="404 走丢了"><br><code>lost</code></td><td align="center"><img src="svg/fresh.svg" width="150" alt="新"><br><code>fresh</code></td><td align="center"><img src="svg/wip.svg" width="150" alt="施工中"><br><code>wip</code></td></tr>
</table>
<!-- /stickers -->

Import them one by one, as above, or together from `petit-stickers/stickers`. For a still image, use the finished file: `petit-stickers/svg/hello.svg`.

## Options

| Option | Default | |
|---|---|---|
| `interactive` | `true` | Hover, click and drag. Turn off for stickers inside links and buttons. |
| `ready` | – | Holds the entrance: a promise in `mount`, a boolean in React. |
| `tuning.spring` | `0.5` | How hard pieces are pulled home |
| `tuning.damping` | `8` | How quickly the wobble dies down |
| `tuning.paper` | `0.075` | Rim width, as a share of the tallest glyph |
| `tuning.goo` | `1` | How readily neighbouring rims merge |

In React, `handle` is a ref to the object `mount` returns.

## Your own stickers

```js
const sticker = {
  alt: "Hello",
  width: 1792,               // the drawing's own units
  height: 900,
  src: "/hello.svg",         // the finished sticker as one flat image
  pieces: [
    { id: "h", src: "/h.svg", x: 369, y: 233, w: 595, h: 531 },
    { id: "wave", src: "/wave.svg", x: 153, y: 501, w: 236, h: 232, kind: "doodle", attach: "h" },
  ],
};
```

Draw the pieces without a rim or shadow. Use SVG with `width`, `height` and `viewBox` set, or bitmaps at two to three times their display size. Images from another origin need CORS headers.

## Good to know

- The flat image is what screen readers get. It stays in place without WebGL and for visitors who prefer reduced motion.
- An interactive sticker captures touches, so a finger on it does not scroll the page.
- Browsers keep roughly 16 WebGL canvases alive per page, and each live sticker uses one.

## Licence

Code: [MIT](LICENSE). Sticker artwork: [free to use, including commercially, but not to resell or repackage as a collection](LICENSE-STICKERS).
