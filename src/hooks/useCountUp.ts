import { useEffect, useState } from "react";
import { useReducedMotion } from "./useReducedMotion";

/** Counts up to `value` in ~220ms; instant when reduced motion is preferred. */
export function useCountUp(value: number, duration = 220): number {
  const reducedMotion = useReducedMotion();
  const [display, setDisplay] = useState(reducedMotion ? value : 0);

  useEffect(() => {
    if (reducedMotion || duration <= 0) {
      setDisplay(value);
      return;
    }
    let frame = 0;
    const start = performance.now();
    const tick = (now: number): void => {
      const progress = Math.min(1, (now - start) / duration);
      const eased = 1 - Math.pow(1 - progress, 3);
      setDisplay(Math.round(value * eased));
      if (progress < 1) frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => { cancelAnimationFrame(frame); };
  }, [value, duration, reducedMotion]);

  return display;
}
