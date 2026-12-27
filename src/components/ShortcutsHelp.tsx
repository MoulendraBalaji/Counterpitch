import { useEffect, useRef, type ReactElement } from "react";
import { Button } from "./ui";
import type { ComponentState } from "./ui/types";

export interface ShortcutsHelpProps {
  open: boolean;
  inline?: boolean;
  state?: ComponentState;
  onClose?: () => void;
}

const SHORTCUTS: ReadonlyArray<{ keys: string; desc: string }> = [
  { keys: "R", desc: "Start or stop recording (ignored while typing)" },
  { keys: "Ctrl + Enter", desc: "Send your answer (Cmd + Enter on macOS)" },
  { keys: "Esc", desc: "Close open dialogs and menus" },
];

/** Keyboard shortcuts dialog styled with the existing Dialog and Button primitives. */
export function ShortcutsHelp({
  open,
  inline = false,
  state = "default",
  onClose,
}: ShortcutsHelpProps): ReactElement | null {
  const closeRef = useRef<HTMLButtonElement | null>(null);
  const openerRef = useRef<HTMLElement | null>(null);

  useEffect(() => {
    if (!open || inline) return undefined;
    openerRef.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    closeRef.current?.focus();

    const onKey = (ev: KeyboardEvent): void => {
      if (ev.key === "Escape") onClose?.();
    };
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("keydown", onKey);
      openerRef.current?.focus();
    };
  }, [open, inline, onClose]);

  if (!open) return null;

  const dialog = (
    <div
      className="dialog shortcuts-dialog"
      role="dialog"
      aria-modal={inline ? undefined : "true"}
      aria-labelledby={inline ? undefined : "shortcuts-title"}
      aria-label={inline ? "Keyboard shortcuts" : undefined}
      data-state={state}
    >
      <div className="summary-modal-head">
        <h2 id={inline ? undefined : "shortcuts-title"}>Keyboard shortcuts</h2>
        {!inline ? (
          <Button ref={closeRef} label="Close" variant="ghost" onClick={onClose} />
        ) : null}
      </div>
      <ul className="shortcuts-list">
        {SHORTCUTS.map((s) => (
          <li className="shortcuts-row" key={s.keys}>
            <kbd className="shortcut-kbd">{s.keys}</kbd>
            <span>{s.desc}</span>
          </li>
        ))}
      </ul>
      <p className="ui-note">Single-key shortcuts like R are automatically paused while typing in an input or text box.</p>
    </div>
  );

  if (inline) return dialog;

  return (
    <div
      className="dialog-backdrop"
      onClick={(ev) => {
        if (ev.target === ev.currentTarget) onClose?.();
      }}
    >
      {dialog}
    </div>
  );
}
