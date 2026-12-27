import { useEffect, useRef, type ReactElement } from "react";
import { usePageVisible } from "../hooks/usePageVisible";
import { useReducedMotion } from "../hooks/useReducedMotion";

export interface WaveformVisualizerProps {
  active: boolean;
  /** Optional override (0..1) for preview/testing; omits to follow live --mic-level. */
  level?: number;
  label?: string;
}

const BAR_COUNT = 32;

/** Symmetric gradient capsule voice visualizer. Caps DPR at 1.5, pauses while hidden/inactive, static under reduced motion. */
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

    const readColors = (): { brand: string; lightBlue: string; mint: string; coral: string; ghost: string } => {
      const s = getComputedStyle(document.documentElement);
      return {
        brand: s.getPropertyValue("--brand").trim() || "#2563c9",
        lightBlue: s.getPropertyValue("--navy-light").trim() || "#5790e6",
        mint: s.getPropertyValue("--mint").trim() || "#0a7c65",
        coral: s.getPropertyValue("--coral").trim() || "#c83214",
        ghost: s.getPropertyValue("--ghost").trim() || "#d7dae1",
      };
    };

    const draw = (now: number): void => {
      const colors = readColors();
      const rawLevel = level !== undefined
        ? level
        : Number(document.documentElement.style.getPropertyValue("--mic-level")) || 0;
      const amp = reducedMotion ? (active ? 0.42 : 0.14) : Math.max(0.08, Math.min(1, rawLevel));
      const t = now * 0.0065;
      const midY = height / 2;

      ctx.clearRect(0, 0, width, height);

      // Subtle center hairline axis anchoring the voiceprint.
      ctx.save();
      ctx.strokeStyle = active ? colors.lightBlue : colors.ghost;
      ctx.globalAlpha = active ? 0.4 : 0.55;
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(0, midY);
      ctx.lineTo(width, midY);
      ctx.stroke();
      ctx.restore();

      // Horizontal gradient matching CounterPitch navy/blue/mint palette (coral on peak).
      const grad = ctx.createLinearGradient(0, 0, width, 0);
      if (active && amp > 0.72) {
        grad.addColorStop(0, colors.brand);
        grad.addColorStop(0.5, colors.coral);
        grad.addColorStop(1, colors.brand);
      } else if (active) {
        grad.addColorStop(0, colors.brand);
        grad.addColorStop(0.5, colors.lightBlue);
        grad.addColorStop(1, colors.mint);
      } else {
        grad.addColorStop(0, colors.ghost);
        grad.addColorStop(0.5, colors.lightBlue);
        grad.addColorStop(1, colors.ghost);
      }

      const gap = Math.max(2, width < 180 ? 2.5 : 4);
      const barW = Math.max(2, Math.min(4.5, (width - gap * (BAR_COUNT - 1)) / BAR_COUNT));
      const totalW = BAR_COUNT * barW + (BAR_COUNT - 1) * gap;
      const startX = (width - totalW) / 2;

      ctx.fillStyle = grad;
      for (let i = 0; i < BAR_COUNT; i += 1) {
        const norm = (i / (BAR_COUNT - 1)) * 2 - 1; // -1..1
        // Smooth bell envelope tallest in the center, tapering gracefully to the edges.
        const envelope = Math.exp(-(norm * norm) * 2.2);
        const harmonic = !active || reducedMotion
          ? 0.55 + Math.abs(Math.sin(i * 0.75)) * 0.35
          : 0.38 + Math.abs(Math.sin(t + i * 0.42)) * 0.42 + Math.abs(Math.cos(t * 1.6 - i * 0.27)) * 0.28;
        const maxH = height - 6;
        const idleFloor = 3.5;
        const rawH = active ? amp * envelope * harmonic * maxH : envelope * harmonic * (height * 0.38);
        const barH = Math.max(idleFloor, Math.min(maxH, rawH));

        ctx.globalAlpha = active ? 0.58 + envelope * 0.42 : 0.38 + envelope * 0.34;
        const x = startX + i * (barW + gap);
        const y = midY - barH / 2;
        ctx.beginPath();
        ctx.roundRect(x, y, barW, barH, barW / 2);
        ctx.fill();
      }
      ctx.globalAlpha = 1;
    };

    const resize = (): void => {
      const dpr = Math.min(window.devicePixelRatio || 1, 1.5);
      width = canvas.clientWidth || 240;
      height = canvas.clientHeight || 36;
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
    <div
      className="waveform-wrap"
      data-active={active ? "true" : "false"}
      role="img"
      aria-label={active ? `${label}: listening` : `${label}: idle`}
    >
      <canvas ref={canvasRef} className="waveform-canvas" aria-hidden="true" />
    </div>
  );
}
