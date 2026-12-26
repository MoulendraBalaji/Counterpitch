import type { ReactElement, ReactNode } from "react";

export interface TopBarProps {
  theme: "light" | "dark";
  toggleTheme: () => void;
  extra?: ReactNode;
}

export function TopBar({ theme, toggleTheme, extra }: TopBarProps): ReactElement {
  return (
    <header className="topbar">
      <a className="brand" href="/" aria-label="CounterPitch home">
        <span className="brand-mark" aria-hidden="true" />
        CounterPitch
      </a>
      <div className="topbar-actions">
        {extra}
        <button
          type="button"
          className="icon-btn"
          onClick={toggleTheme}
          aria-label={`Switch to ${theme === "light" ? "dark" : "light"} mode`}
        >
          {theme === "light" ? "Dark mode" : "Light mode"}
        </button>
      </div>
    </header>
  );
}
