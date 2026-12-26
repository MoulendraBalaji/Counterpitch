import { useEffect, useRef, type ReactElement } from "react";
import { usePageVisible } from "../hooks/usePageVisible";
import { useReducedMotion } from "../hooks/useReducedMotion";

export interface WaveformVisualizerProps {
  active: boolean;
  /** Optional override (0..1) for preview/testing; omits to follow live --mic-level. */
  level?: number;
  label?: string;
}

const BAR_COUNT = 24;

/** Live voice waveform canvas. Caps DPR at 1.5, pauses while hidden/inactive, static when reduced-motion. */
export function WaveformVisualizer({
  active,
  level,
  label = "Voice waveform",
}: WaveformVisualizerProps): ReactElement {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const visible = usePageVisible();
  const reducedMotion = useReducedMotion();

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    let raf = 0;
    let width = 0;
    let height = 0;
    let last = performance.now();

    const readColors = (): { bar: string; idle: string; hot: string } => {
      const s = getComputedStyle(document.documentElement);
      return {
        bar: s.getPropertyValue("--orb").trim() || "#5468ff",
        idle: s.getPropertyValue("--line").trim() || "rgba(27, 36, 100, 0.2)",
        hot: s.getPropertyValue("--coral").trim() || "#e8431f",
      };
    };

    const draw = (now: number): void => {
      const colors = readColors();
      const rawLevel = level !== undefined
        ? level
        : Number(document.documentElement.style.getPropertyValue("--mic-level")) || 0;
      const amp = reducedMotion ? (active ? 0.35 : 0.08) : Math.max(0.05, Math.min(1, rawLevel));
      const t = now * 0.008;

      ctx.clearRect(0, 0, width, height);
      const gap = 4;
      const barW = Math.max(2, (width - gap * (BAR_COUNT - 1)) / BAR_COUNT);
      const midY = height / 2;

      ctx.fillStyle = active ? (amp > 0.65 ? colors.hot : colors.bar) : colors.idle;
      for (let i = 0; i < BAR_COUNT; i += 1) {
        const edge = 1 - Math.abs((i - (BAR_COUNT - 1) / 2) / ((BAR_COUNT - 1) / 2)) * 0.55;
        const wave = reducedMotion || !active
          ? 0.65
          : 0.45 + Math.abs(Math.sin(t + i * 0.55)) * 0.55;
        const barH = Math.max(4, Math.round(amp * edge * wave * (height - 8)));
        const x = i * (barW + gap);
        const y = midY - barH / 2;
        ctx.beginPath();
        ctx.roundRect(x, y, barW, barH, Math.min(4, barW / 2));
        ctx.fill();
      }
    };

    const resize = (): void => {
      const dpr = Math.min(window.devicePixelRatio || 1, 1.5);
      width = canvas.clientWidth || 240;
      height = canvas.clientHeight || 44;
      canvas.width = Math.max(1, Math.floor(width * dpr));
      canvas.height = Math.max(1, Math.floor(height * dpr));
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      draw(performance.now());
    };

    const loop = (now: number): void => {
      if (!active || !visible || reducedMotion) return;
      raf = requestAnimationFrame(loop);
      if (now - last < 33) return;
      last = now;
      draw(now);
    };

    const observer = new ResizeObserver(resize);
    observer.observe(canvas);
    resize();

    if (active && visible && !reducedMotion) {
      raf = requestAnimationFrame(loop);
    }

    return () => {
      cancelAnimationFrame(raf);
      observer.disconnect();
    };
  }, [active, level, visible, reducedMotion]);

  return (
    <div className="waveform-wrap" data-active={active ? "true" : "false"} role="img" aria-label={active ? `${label}: listening` : `${label}: idle`}>
      <canvas ref={canvasRef} className="waveform-canvas" aria-hidden="true" />
    </div>
  );
}
