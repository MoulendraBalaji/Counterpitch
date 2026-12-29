import {
  Component,
  lazy,
  Suspense,
  useEffect,
  useRef,
  useState,
  type ReactElement,
  type ReactNode,
  type RefObject,
} from "react";
import { usePageVisible } from "../hooks/usePageVisible";
import { useReducedMotion } from "../hooks/useReducedMotion";
import type { OrbState } from "./OrbScene";

export type { OrbState };

const LazyOrbScene = lazy(() => import("./OrbScene"));

interface NetworkInfo {
  saveData?: boolean;
}

function isSaveDataEnabled(): boolean {
  if (typeof navigator === "undefined") return false;
  const conn = (navigator as Navigator & { connection?: NetworkInfo }).connection;
  return conn?.saveData === true;
}

function hasWebGL(): boolean {
  if (typeof window === "undefined") return false;
  if (isSaveDataEnabled()) return false;
  try {
    const canvas = document.createElement("canvas");
    return Boolean(canvas.getContext("webgl2") ?? canvas.getContext("webgl"));
  } catch {
    return false;
  }
}

class OrbErrorBoundary extends Component<{ fallback: ReactNode; children: ReactNode }, { hasError: boolean }> {
  state = { hasError: false };
  static getDerivedStateFromError(): { hasError: boolean } {
    return { hasError: true };
  }
  render(): ReactNode {
    return this.state.hasError ? this.props.fallback : this.props.children;
  }
}

export interface OrbCanvasProps {
  /** Backward-compatible active flag (maps to "thinking" when explicit state is omitted). */
  active: boolean;
  /** Four explicit states: idle, listening (--mic-level), thinking, speaking (rebuttal audio envelope). */
  state?: OrbState;
  /** Optional ref updated with current speaking volume envelope (0..1). */
  speakingLevelRef?: RefObject<number>;
  /** When true, keep the CSS sphere on first paint and load three.js once the browser is idle. */
  deferUntilIdle?: boolean;
}

export function OrbCanvas({ active, state, speakingLevelRef, deferUntilIdle = false }: OrbCanvasProps): ReactElement {
  const reducedMotion = useReducedMotion();
  const visible = usePageVisible();
  const wrapRef = useRef<HTMLDivElement | null>(null);
  const [inView, setInView] = useState(true);
  const [webglOk, setWebglOk] = useState<boolean>(() => hasWebGL());
  const [idleReady, setIdleReady] = useState<boolean>(() => !deferUntilIdle);

  useEffect(() => {
    if (!deferUntilIdle || idleReady || !webglOk) return;
    type IdleWindow = Window & {
      requestIdleCallback?: (cb: () => void, opts?: { timeout: number }) => number;
      cancelIdleCallback?: (id: number) => void;
    };
    const w = window as IdleWindow;
    if (typeof w.requestIdleCallback === "function") {
      const id = w.requestIdleCallback(() => { setIdleReady(true); }, { timeout: 2500 });
      return () => {
        if (typeof w.cancelIdleCallback === "function") {
          w.cancelIdleCallback(id);
        }
      };
    }
    const timer = window.setTimeout(() => { setIdleReady(true); }, 1200);
    return () => { window.clearTimeout(timer); };
  }, [deferUntilIdle, idleReady, webglOk]);

  useEffect(() => {
    const el = wrapRef.current;
    if (!el) return;
    const io = new IntersectionObserver((entries) => {
      setInView(entries[0]?.isIntersecting ?? true);
    });
    io.observe(el);
    return () => { io.disconnect(); };
  }, []);

  const orbState: OrbState = state ?? (active ? "thinking" : "idle");
  const animate = visible && inView && !reducedMotion;

  const fallback = (
    <div className={`orb-fallback orb-fallback--${orbState}`} aria-hidden="true">
      <span className="orb-fallback-core" />
    </div>
  );

  return (
    <div
      ref={wrapRef}
      className="orb-canvas-wrap"
      data-animating={animate ? "true" : "false"}
      data-orb-state={orbState}
    >
      {webglOk && idleReady ? (
        <OrbErrorBoundary fallback={fallback}>
          <Suspense fallback={fallback}>
            <LazyOrbScene
              orbState={orbState}
              animate={animate}
              speakingLevelRef={speakingLevelRef}
              onContextLost={() => { setWebglOk(false); }}
            />
          </Suspense>
        </OrbErrorBoundary>
      ) : (
        fallback
      )}
    </div>
  );
}
