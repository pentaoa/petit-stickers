"use client";

import { useEffect, useRef, type HTMLAttributes, type Ref } from "react";
import { mount, type Mounted, type Sticker, type Tuning } from "./index.js";

export type JellyStickerProps = Omit<HTMLAttributes<HTMLSpanElement>, "children"> & {
  sticker: Sticker;
  /** False: it only plays its entrance, for stickers inside links and buttons. */
  interactive?: boolean;
  tuning?: Partial<Tuning>;
  /** Hold the entrance until this is true, e.g. while a splash screen covers the page. */
  ready?: boolean;
  /** The mounted sticker, for calling play() yourself. */
  handle?: Ref<Mounted>;
};

export function JellySticker({ sticker, interactive = true, tuning, ready = true, handle, style, ...rest }: JellyStickerProps) {
  const host = useRef<HTMLSpanElement>(null);
  const mounted = useRef<Mounted>(null);
  const gate = useRef<{ promise: Promise<void>; open: () => void }>(null);
  const { spring, damping, paper, goo } = tuning ?? {};

  useEffect(() => {
    let open = () => {};
    const promise = new Promise<void>((resolve) => (open = resolve));
    gate.current = { promise, open };
    const made = mount(host.current!, sticker, { interactive, ready: promise });
    mounted.current = made;
    if (typeof handle === "function") handle(made);
    else if (handle) handle.current = made;
    return () => {
      made.destroy();
      mounted.current = null;
      if (typeof handle === "function") handle(null);
      else if (handle) handle.current = null;
    };
  }, [sticker, interactive, handle]);

  useEffect(() => {
    if (ready) gate.current?.open();
  }, [ready, sticker, interactive, handle]);

  useEffect(() => {
    const next = Object.fromEntries(Object.entries({ spring, damping, paper, goo }).filter(([, v]) => v !== undefined));
    if (Object.keys(next).length) mounted.current?.tune(next);
  }, [spring, damping, paper, goo, sticker, interactive, handle]);

  return (
    <span ref={host} {...rest} style={{ position: "relative", display: "inline-block", lineHeight: 0, userSelect: "none", ...style }}>
      <img
        src={sticker.src}
        alt={sticker.alt}
        width={sticker.width}
        height={sticker.height}
        draggable={false}
        decoding="async"
        style={{ display: "block", width: "100%", height: "auto" }}
      />
    </span>
  );
}
