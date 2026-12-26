import { useEffect } from "react";
import { useReducedMotion } from "./useReducedMotion";

interface RippleState {
  count: number;
  restoreStatic: boolean;
}

const activeRipples = new WeakMap<HTMLElement, RippleState>();

function isInteractive(target: EventTarget | null): HTMLElement | null {
  if (!(target instanceof HTMLElement)) return null;
  const el = target.closest<HTMLElement>(
    "button, a, [role='button'], .lang-tile, .opponent-card",
  );
  if (!el) return null;
  if (el instanceof HTMLButtonElement && el.disabled) return null;
  if (el.getAttribute("aria-disabled") === "true") return null;
  return el;
}

function spawnRipple(el: HTMLElement, clientX: number, clientY: number): void {
  const rect = el.getBoundingClientRect();
  const size = Math.max(rect.width, rect.height) * 1.5;
  const existing = activeRipples.get(el);
  const state: RippleState = existing ?? {
    count: 0,
    restoreStatic: getComputedStyle(el).position === "static",
  };
  if (!existing && state.restoreStatic) el.style.position = "relative";
  state.count += 1;
  activeRipples.set(el, state);

  const layer = document.createElement("span");
  layer.className = "press-ripple-layer";
  layer.setAttribute("aria-hidden", "true");
  const dot = document.createElement("span");
  dot.className = "press-ripple";
  dot.style.width = `${String(size)}px`;
  dot.style.height = `${String(size)}px`;
  dot.style.left = `${String(clientX - rect.left - size / 2)}px`;
  dot.style.top = `${String(clientY - rect.top - size / 2)}px`;
  layer.appendChild(dot);
  el.appendChild(layer);

  dot.addEventListener("animationend", () => {
    layer.remove();
    const current = activeRipples.get(el);
    if (!current) return;
    current.count -= 1;
    if (current.count <= 0) {
      if (current.restoreStatic) el.style.position = "";
      activeRipples.delete(el);
    }
  }, { once: true });
}

/** Adds a 220ms clipped ripple to every pointer or keyboard press, without clipping outer mic rings. */
export function usePressRipple(): void {
  const reducedMotion = useReducedMotion();

  useEffect(() => {
    if (reducedMotion) return;
    const onDown = (ev: PointerEvent): void => {
      const el = isInteractive(ev.target);
      if (!el) return;
      spawnRipple(el, ev.clientX, ev.clientY);
    };
    const onClick = (ev: MouseEvent): void => {
      if (ev.detail !== 0) return;
      const el = isInteractive(ev.target);
      if (!el) return;
      const rect = el.getBoundingClientRect();
      spawnRipple(el, rect.left + rect.width / 2, rect.top + rect.height / 2);
    };
    document.addEventListener("pointerdown", onDown);
    document.addEventListener("click", onClick);
    return () => {
      document.removeEventListener("pointerdown", onDown);
      document.removeEventListener("click", onClick);
    };
  }, [reducedMotion]);
}
