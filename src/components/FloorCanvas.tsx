import { useEffect, useRef, type ReactElement } from "react";
import { usePageVisible } from "../hooks/usePageVisible";
import { useReducedMotion } from "../hooks/useReducedMotion";

function readColor(name: string, fallback: string): string {
  const value = getComputedStyle(document.documentElement).getPropertyValue(name).trim();
  return value || fallback;
}

/**
 * Full-page perspective dot floor. Ripples with --mic-level and shifts smoothly with the pointer.
 * Demand-driven: stops rAF completely when idle (0% CPU) and wakes on pointer/mic/resize/theme changes.
 * Caps pixel ratio at 1.5, pauses while hidden/offscreen, and draws one static frame for reduced motion.
 */
export function FloorCanvas(): ReactElement {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const pointerTarget = useRef({ x: 0.5, y: 0.5 });
  const pointerCurrent = useRef({ x: 0.5, y: 0.5 });
  const micLevelRef = useRef(0);
  const reducedMotion = useReducedMotion();
  const visible = usePageVisible();

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || !visible) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    let raf = 0;
    let running = false;
    let width = 0;
    let height = 0;
    let last = performance.now();
    let fps = 60;
    let inView = true;
    const pointerFine = window.matchMedia("(pointer: fine)").matches && !reducedMotion;
    const colors = {
      dot: readColor("--floor-dot", "rgba(37, 99, 201, 0.2)"),
      glow: readColor("--mint", "#0a7c65"),
    };

    const draw = (now: number): void => {
      const parX = pointerFine ? pointerCurrent.current.x - 0.5 : 0;
      const parY = pointerFine ? pointerCurrent.current.y - 0.5 : 0;
      const level = reducedMotion ? 0 : micLevelRef.current;
      const t = now * 0.0016;

      ctx.clearRect(0, 0, width, height);
      const horizon = height * 0.26;
      const vanishX = width * (0.5 + parX * 0.08);
      const spacing = fps < 30 ? 44 : 32;
      const cols = Math.ceil(width / (spacing * 0.72));
      ctx.fillStyle = colors.dot;

      for (let z = 0; z < 26; z += 1) {
        const p = z / 25;
        const yBase = horizon + p * p * (height - horizon);
        const scale = 0.12 + p * 1.3;
        const yWave = level > 0.01 ? Math.sin(t * 2 + z * 0.55) * level * 12 * p : 0;
        const radius = Math.max(0.8, 1.1 + p * 2.2 + level * p * 1.4);

        ctx.globalAlpha = Math.min(0.8, 0.08 + p * 0.34 + level * 0.12 * p);
        ctx.beginPath();
        for (let i = -cols; i <= cols; i += 1) {
          const xNorm = i / cols;
          const x = vanishX + xNorm * width * 0.95 * scale + parX * 18 * p;
          if (x < -12 || x > width + 12) continue;
          const ripple = level > 0.01
            ? Math.sin(xNorm * 8 + t * 2.4) * Math.cos(p * 6 - t * 1.8) * level * 10 * p
            : 0;
          const y = yBase + yWave + ripple + parY * 12 * p;
          if (y < horizon - 8 || y > height + 8) continue;
          ctx.moveTo(x + radius, y);
          ctx.arc(x, y, radius, 0, Math.PI * 2);
        }
        ctx.fill();
      }

      if (level > 0.02) {
        const cx = width * (0.5 + parX * 0.12);
        const cy = height * 0.74;
        const glow = ctx.createRadialGradient(cx, cy, 10, cx, cy, width * 0.35);
        glow.addColorStop(0, colors.glow);
        glow.addColorStop(1, "transparent");
        ctx.globalAlpha = Math.min(0.18, level * 0.2);
        ctx.fillStyle = glow;
        ctx.fillRect(0, horizon, width, height - horizon);
      }
      ctx.globalAlpha = 1;
    };

    const stop = (): void => {
      running = false;
      cancelAnimationFrame(raf);
    };

    const isDirty = (): boolean => {
      if (micLevelRef.current > 0.01) return true;
      const dx = Math.abs(pointerTarget.current.x - pointerCurrent.current.x);
      const dy = Math.abs(pointerTarget.current.y - pointerCurrent.current.y);
      return dx > 0.001 || dy > 0.001;
    };

    const loop = (now: number): void => {
      if (!running || reducedMotion || !inView) return;
      const dt = now - last;
      if (dt >= 16) {
        fps = fps * 0.9 + (1000 / Math.max(1, dt)) * 0.1;
        last = now;
        const ease = Math.min(1, dt * 0.012);
        pointerCurrent.current.x += (pointerTarget.current.x - pointerCurrent.current.x) * ease;
        pointerCurrent.current.y += (pointerTarget.current.y - pointerCurrent.current.y) * ease;
        draw(now);
      }
      if (isDirty()) {
        raf = requestAnimationFrame(loop);
      } else {
        pointerCurrent.current.x = pointerTarget.current.x;
        pointerCurrent.current.y = pointerTarget.current.y;
        running = false;
      }
    };

    const wake = (): void => {
      if (!inView || width === 0 || height === 0) return;
      if (reducedMotion) {
        draw(0);
        return;
      }
      if (running) return;
      running = true;
      last = performance.now();
      raf = requestAnimationFrame(loop);
    };

    const resize = (): void => {
      const dpr = Math.min(window.devicePixelRatio || 1, 1.5);
      width = canvas.clientWidth;
      height = canvas.clientHeight;
      canvas.width = Math.max(1, Math.floor(width * dpr));
      canvas.height = Math.max(1, Math.floor(height * dpr));
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      draw(performance.now());
      if (isDirty()) wake();
    };

    const readTheme = (): void => {
      colors.dot = readColor("--floor-dot", "rgba(37, 99, 201, 0.2)");
      colors.glow = readColor("--mint", "#0a7c65");
      draw(performance.now());
    };

    const syncMicLevel = (): void => {
      const next = Number(document.documentElement.style.getPropertyValue("--mic-level")) || 0;
      if (Math.abs(next - micLevelRef.current) < 0.004) return;
      micLevelRef.current = next;
      if (next > 0.01 || !running) wake();
    };

    const onPointer = (ev: PointerEvent): void => {
      pointerTarget.current.x = ev.clientX / Math.max(1, window.innerWidth);
      pointerTarget.current.y = ev.clientY / Math.max(1, window.innerHeight);
      wake();
    };

    const observer = new ResizeObserver(resize);
    observer.observe(canvas);
    const themeObserver = new MutationObserver(readTheme);
    themeObserver.observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme"] });
    const micObserver = new MutationObserver(syncMicLevel);
    micObserver.observe(document.documentElement, { attributes: true, attributeFilter: ["style"] });
    const io = new IntersectionObserver((entries) => {
      inView = entries[0]?.isIntersecting ?? true;
      if (inView) {
        draw(performance.now());
        if (isDirty()) wake();
      } else {
        stop();
      }
    });
    io.observe(canvas);
    if (pointerFine) window.addEventListener("pointermove", onPointer, { passive: true });

    micLevelRef.current = Number(document.documentElement.style.getPropertyValue("--mic-level")) || 0;
    resize();

    return () => {
      stop();
      observer.disconnect();
      themeObserver.disconnect();
      micObserver.disconnect();
      io.disconnect();
      if (pointerFine) window.removeEventListener("pointermove", onPointer);
    };
  }, [reducedMotion, visible]);

  return <canvas ref={canvasRef} className="floor-canvas" aria-hidden="true" />;
}
