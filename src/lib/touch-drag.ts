import { useEffect, useRef } from "react";

/**
 * Press and hold, then drag: moving tasks on touch screens, where the browser's own drag
 * and drop doesn't run. Items carry data-drag-task="<id>", places to drop data-drop-date.
 * A quick swipe still scrolls; only a press held still picks a task up.
 */
export function useTouchDrag(
  drop: (id: string, place: HTMLElement, y: number, grab: number, from: HTMLElement) => void,
) {
  const latest = useRef(drop);
  latest.current = drop;
  useEffect(() => {
    let item: HTMLElement | null = null;
    let ghost: HTMLElement | null = null;
    let lit: HTMLElement | null = null;
    let timer = 0;
    let raf = 0;
    let x0 = 0;
    let y0 = 0;
    let x = 0;
    let y = 0;
    let grab = 0;
    const under = () =>
      document.elementFromPoint(x, y)?.closest<HTMLElement>("[data-drop-date]") ?? null;
    const light = (el: HTMLElement | null) => {
      if (lit === el) return;
      lit?.removeAttribute("data-drop-over");
      el?.setAttribute("data-drop-over", "");
      lit = el;
    };
    // held near the top or bottom, the page scrolls, so any day can be reached
    const edge = () => {
      if (!item) return;
      const dy = y < 90 ? -10 : y > innerHeight - 120 ? 10 : 0;
      if (dy) {
        scrollBy(0, dy);
        light(under());
      }
      raf = requestAnimationFrame(edge);
    };
    const end = () => {
      clearTimeout(timer);
      cancelAnimationFrame(raf);
      timer = 0;
      ghost?.remove();
      item?.removeAttribute("data-dragging");
      ghost = item = null;
      light(null);
    };
    const start = (e: TouchEvent) => {
      end();
      const el = (e.target as Element).closest?.<HTMLElement>("[data-drag-task]");
      const t = e.touches[0];
      if (!el || !t || e.touches.length > 1) return;
      x0 = x = t.clientX;
      y0 = y = t.clientY;
      const box = el.getBoundingClientRect();
      grab = y - box.top;
      timer = window.setTimeout(() => {
        timer = 0;
        item = el;
        el.setAttribute("data-dragging", "");
        ghost = el.cloneNode(true) as HTMLElement;
        ghost.removeAttribute("data-dragging");
        Object.assign(ghost.style, {
          position: "fixed",
          left: `${box.left}px`,
          top: `${box.top}px`,
          width: `${box.width}px`,
          height: `${box.height}px`,
          margin: "0",
          pointerEvents: "none",
          zIndex: "60",
          opacity: "0.92",
          boxShadow: "0 8px 24px rgb(0 0 0 / 0.18)",
        });
        document.body.append(ghost);
        navigator.vibrate?.(12);
        raf = requestAnimationFrame(edge);
      }, 350);
    };
    const move = (e: TouchEvent) => {
      const t = e.touches[0];
      if (!t) return;
      x = t.clientX;
      y = t.clientY;
      if (!item) {
        if (Math.hypot(x - x0, y - y0) > 6) clearTimeout(timer);
        return;
      }
      // the page started scrolling first: let it
      if (!e.cancelable) return end();
      e.preventDefault();
      ghost!.style.translate = `${x - x0}px ${y - y0}px`;
      light(under());
    };
    const up = (e: TouchEvent) => {
      if (!item) return end();
      // the lift isn't also a tap on what's under the finger
      if (e.cancelable) e.preventDefault();
      const place = under();
      const from = item;
      end();
      if (place) latest.current(from.dataset["dragTask"]!, place, y, grab, from);
    };
    const menu = (e: Event) => {
      if (item || timer) e.preventDefault();
    };
    document.addEventListener("touchstart", start, { passive: true });
    document.addEventListener("touchmove", move, { passive: false });
    document.addEventListener("touchend", up, { passive: false });
    document.addEventListener("touchcancel", end);
    document.addEventListener("contextmenu", menu);
    return () => {
      document.removeEventListener("touchstart", start);
      document.removeEventListener("touchmove", move);
      document.removeEventListener("touchend", up);
      document.removeEventListener("touchcancel", end);
      document.removeEventListener("contextmenu", menu);
      end();
    };
  }, []);
}

/** The first fixed commitment, and the first other task, that start..end would overlap. */
export function clashes<T extends { start: number; end: number; title: string; key: string }>(
  items: (T & { kind: string })[],
  start: number,
  end: number,
  self: string,
) {
  const hit = items.filter((i) => i.key !== self && start < i.end && i.start < end);
  return {
    fixed: hit.find((i) => i.kind !== "task"),
    task: hit.find((i) => i.kind === "task"),
  };
}
