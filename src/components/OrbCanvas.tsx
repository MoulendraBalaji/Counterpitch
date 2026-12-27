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

function hasWebGL(): boolean {
  if (typeof window === "undefined") return false;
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
}

export function OrbCanvas({ active, state, speakingLevelRef }: OrbCanvasProps): ReactElement {
  const reducedMotion = useReducedMotion();
  const visible = usePageVisible();
  const wrapRef = useRef<HTMLDivElement | null>(null);
  const [inView, setInView] = useState(true);
  const [webglOk, setWebglOk] = useState<boolean>(() => hasWebGL());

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
      {webglOk ? (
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
