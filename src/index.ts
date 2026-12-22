import { start, type Engine, type EngineOptions, type Sticker, type Tuning } from "./engine.js";

export { defaults, type Piece, type Sticker, type Tuning } from "./engine.js";

export type MountOptions = EngineOptions;
export type Mounted = {
  /** Resolves to true once the sticker is live, false if it stays a plain image. */
  live: Promise<boolean>;
  /** Drop the pieces in again. */
  play: () => void;
  tune: (next: Partial<Tuning>) => void;
  destroy: () => void;
};

/**
 * Puts a sticker inside `host` and brings it to life. An `<img>` already in
 * `host` is used as the flat image; otherwise one is added. Without WebGL, or
 * when the visitor prefers reduced motion, the flat image simply stays.
 */
export function mount(host: HTMLElement, sticker: Sticker, options: MountOptions = {}): Mounted {
  let engine: Engine | null = null;
  let gone = false;
  let pending: Partial<Tuning> = {};

  const { position, display, lineHeight, userSelect } = host.style;
  const css = getComputedStyle(host);
  if (css.position === "static") host.style.position = "relative";
  if (css.display === "inline") host.style.display = "inline-block";
  host.style.lineHeight = "0";
  host.style.userSelect = "none";

  const found = host.querySelector("img");
  const img = found ?? new Image(sticker.width, sticker.height);
  if (!found) {
    img.src = sticker.src;
    img.alt = sticker.alt;
    img.draggable = false;
    Object.assign(img.style, { display: "block", width: "100%", height: "auto" });
    host.append(img);
  }

  const still = matchMedia("(prefers-reduced-motion: reduce)").matches;
  const live = still
    ? Promise.resolve(false)
    : img
        .decode()
        .then(() => (gone ? null : start(host, img, sticker, options)))
        .then((made) => {
          if (gone) made?.destroy();
          else engine = made;
          engine?.tune(pending);
          return !!engine;
        })
        .catch(() => false);

  return {
    live,
    play: () => engine?.play(),
    tune(next) {
      if (engine) engine.tune(next);
      else pending = { ...pending, ...next };
    },
    destroy() {
      if (gone) return;
      gone = true;
      engine?.destroy();
      engine = null;
      if (!found) img.remove();
      Object.assign(host.style, { position, display, lineHeight, userSelect });
    },
  };
}
