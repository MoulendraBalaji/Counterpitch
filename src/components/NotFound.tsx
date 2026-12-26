import type { ReactElement } from "react";
import { TopBar } from "./TopBar";
import { useTheme } from "../hooks/useTheme";

export function NotFound(): ReactElement {
  const { theme, toggleTheme } = useTheme();

  return (
    <>
      <a className="skip-link" href="#main">Skip to main content</a>
      <div className="shell">
        <TopBar theme={theme} toggleTheme={toggleTheme} />
        <main id="main">
          <section className="panel" style={{ marginTop: 36, textAlign: "center", padding: "44px 20px" }}>
            <p className="ui-label">404 · Not found</p>
            <h1 style={{ fontSize: "clamp(2rem, 6vw, 3rem)" }}>That page went off-script.</h1>
            <p className="coaching" style={{ marginInline: "auto", maxWidth: "46ch" }}>
              The link may be stale or the address mistyped. Head back to practice your answer.
            </p>
            <div className="actions" style={{ justifyContent: "center", marginTop: 20 }}>
              <a className="ui-btn ui-btn--primary" href="/">Back to CounterPitch</a>
              <a className="ui-btn ui-btn--ghost" href="/components">Component preview</a>
            </div>
          </section>
        </main>
      </div>
    </>
  );
}
