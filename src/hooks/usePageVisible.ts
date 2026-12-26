import { useEffect, useState } from "react";

/** Tracks document visibility so canvases can stop drawing while hidden. */
export function usePageVisible(): boolean {
  const [visible, setVisible] = useState(() => typeof document === "undefined" || !document.hidden);

  useEffect(() => {
    const update = (): void => { setVisible(!document.hidden); };
    document.addEventListener("visibilitychange", update);
    return () => { document.removeEventListener("visibilitychange", update); };
  }, []);

  return visible;
}
