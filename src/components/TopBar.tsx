import { useEffect, useRef, useState, type ReactElement, type ReactNode } from "react";

export interface TopBarProps {
  theme: "light" | "dark";
  toggleTheme: () => void;
  /** Compact metadata placed beside the brand (e.g. persona badge). */
  lead?: ReactNode;
  /** Compact status controls placed left of the menu button (e.g. expiry pill). */
  extra?: ReactNode;
  /** Optional session menu items placed above the theme toggle. */
  onSummary?: () => void;
  onShortcuts?: () => void;
  onPickOpponent?: () => void;
  onClearSession?: () => void;
  clearDisabled?: boolean;
  compact?: boolean;
}

export function TopBar({
  theme,
  toggleTheme,
  lead,
  extra,
  onSummary,
  onShortcuts,
  onPickOpponent,
  onClearSession,
  clearDisabled = false,
  compact = false,
}: TopBarProps): ReactElement {
  const [menuOpen, setMenuOpen] = useState(false);
  const menuWrapRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!menuOpen) return;
    const onKey = (ev: KeyboardEvent): void => {
      if (ev.key === "Escape") setMenuOpen(false);
    };
    const onPointerDown = (ev: MouseEvent): void => {
      if (menuWrapRef.current && !menuWrapRef.current.contains(ev.target as Node)) {
        setMenuOpen(false);
      }
    };
    document.addEventListener("keydown", onKey);
    document.addEventListener("mousedown", onPointerDown);
    return () => {
      document.removeEventListener("keydown", onKey);
      document.removeEventListener("mousedown", onPointerDown);
    };
  }, [menuOpen]);

  const hasMenu = Boolean(onSummary || onPickOpponent || onClearSession || compact);

  return (
    <header className={compact ? "topbar topbar--compact" : "topbar"}>
      <div className="topbar-lead">
        <a className="brand" href="/" aria-label="CounterPitch home">
          <span className="brand-mark" aria-hidden="true" />
          <span className="brand-name">CounterPitch</span>
        </a>
        {lead}
      </div>

      <div className="topbar-actions">
        {extra}
        {hasMenu ? (
          <div className="topbar-menu-wrap" ref={menuWrapRef}>
            <button
              type="button"
              className="icon-btn topbar-menu-trigger"
              aria-label="Open menu"
              aria-expanded={menuOpen}
              aria-haspopup="menu"
              onClick={() => { setMenuOpen((prev) => !prev); }}
            >
              <span aria-hidden="true" className="menu-bars">☰</span>
              <span className="menu-label">Menu</span>
            </button>
            {menuOpen ? (
              <div className="topbar-menu" role="menu" aria-label="Session menu">
                {onSummary ? (
                  <button
                    type="button"
                    className="topbar-menu-item"
                    role="menuitem"
                    onClick={() => {
                      setMenuOpen(false);
                      onSummary();
                    }}
                  >
                    Summary
                  </button>
                ) : null}
                {onShortcuts ? (
                  <button
                    type="button"
                    className="topbar-menu-item"
                    role="menuitem"
                    onClick={() => {
                      setMenuOpen(false);
                      onShortcuts();
                    }}
                  >
                    Shortcuts
                  </button>
                ) : null}
                {onPickOpponent ? (
                  <button
                    type="button"
                    className="topbar-menu-item"
                    role="menuitem"
                    onClick={() => {
                      setMenuOpen(false);
                      onPickOpponent();
                    }}
                  >
                    Pick opponent
                  </button>
                ) : null}
                {onClearSession ? (
                  <button
                    type="button"
                    className="topbar-menu-item topbar-menu-item--danger"
                    role="menuitem"
                    disabled={clearDisabled}
                    onClick={() => {
                      setMenuOpen(false);
                      onClearSession();
                    }}
                  >
                    Clear session
                  </button>
                ) : null}
                <button
                  type="button"
                  className="topbar-menu-item"
                  role="menuitem"
                  aria-label={`Switch to ${theme === "light" ? "dark" : "light"} mode`}
                  onClick={() => {
                    toggleTheme();
                    setMenuOpen(false);
                  }}
                >
                  {theme === "light" ? "Dark mode" : "Light mode"}
                </button>
              </div>
            ) : null}
          </div>
        ) : (
          <button
            type="button"
            className="icon-btn"
            onClick={toggleTheme}
            aria-label={`Switch to ${theme === "light" ? "dark" : "light"} mode`}
          >
            {theme === "light" ? "Dark mode" : "Light mode"}
          </button>
        )}
      </div>
    </header>
  );
}
