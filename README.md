# jelly-stickers

[中文](README.zh-CN.md)

Die-cut stickers that behave like jelly. Each character or doodle is its own soft body: it drops in, wobbles, can be dragged, and nudges its neighbours. The white paper rim is not part of the artwork. It is computed live around the ink, so it stretches, sticks and lets go as pieces move.

WebGL, about 6.5 KB gzipped, no dependencies. Plain JavaScript and React.

> **Status:** in development, not on npm yet. A set of SVG stickers will ship with the package.

## Use

```js
import { mount } from "jelly-stickers";

const live = mount(document.querySelector("#hello"), sticker);
live.play();                 // drop in again
live.tune({ damping: 5 });   // wobble for longer
live.destroy();
```

```jsx
import { JellySticker } from "jelly-stickers/react";

<JellySticker sticker={sticker} style={{ width: 240 }} />
```

The sticker fills the width of its element; pick whatever size suits the page.

### Options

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

Code: [MIT](LICENSE). The bundled stickers will have their own licence.
