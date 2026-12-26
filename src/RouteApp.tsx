import { useEffect, useState, type ReactElement } from "react";
import { App } from "./App";
import { ComponentPreview } from "./components/ComponentPreview";
import { NotFound } from "./components/NotFound";
import { FloorCanvas } from "./components/FloorCanvas";
import { usePressRipple } from "./hooks/usePressRipple";

export function RouteApp(): ReactElement {
  const [pathname, setPathname] = useState(() => window.location.pathname);
  usePressRipple();

  useEffect(() => {
    const onPop = (): void => { setPathname(window.location.pathname); };
    window.addEventListener("popstate", onPop);
    return () => { window.removeEventListener("popstate", onPop); };
  }, []);

  const path = pathname.replace(/\/+$/, "") || "/";
  return (
    <>
      <FloorCanvas />
      {path === "/components" ? <ComponentPreview />
        : path === "/" || path === "/index.html" ? <App />
          : <NotFound />}
    </>
  );
}
