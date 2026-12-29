import { useEffect, useRef, useState, type ReactElement } from "react";
import type { LanguageCode, ScenarioKind } from "../schemas/api";
import { useReducedMotion } from "../hooks/useReducedMotion";
import { OrbCanvas } from "./OrbCanvas";
import { OpponentPicker } from "./OpponentPicker";
import { Button, Eyebrow } from "./ui";

const INTRO_KEY = "cp-intro-done";

const HOW_IT_WORKS: ReadonlyArray<{ num: string; title: string; detail: string }> = [
  {
    num: "01",
    title: "Answer",
    detail: "Speak up to 28 seconds in any of 11 languages, or type what you would say.",
  },
  {
    num: "02",
    title: "Judged",
    detail: "Your answer is scored 0–5 across clarity, evidence, empathy, and brevity — no invented scores.",
  },
  {
    num: "03",
    title: "Push-back",
    detail: "Hear a sharp, spoken rebuttal ending with your next follow-up question.",
  },
  {
    num: "04",
    title: "Retry",
    detail: "Compare word-by-word changes between turns and tighten your argument.",
  },
];

const TRUE_STATS: ReadonlyArray<{ value: string; label: string }> = [
  { value: "3", label: "Opponents" },
  { value: "11", label: "Languages" },
  { value: "3", label: "Pressure levels" },
  { value: "28 s", label: "Answers" },
];

const HERO_WORDS = ["Who", "will", "push", "back?"] as const;

export interface LandingPageProps {
  scenario: ScenarioKind;
  onScenario: (value: ScenarioKind) => void;
  languageCode: LanguageCode;
  onLanguage: (value: LanguageCode) => void;
  theme: "light" | "dark";
  toggleTheme: () => void;
  onStart: () => void;
  onReplayGuide: () => void;
  onClearSession: () => void;
}

function shouldShowIntro(reducedMotion: boolean): boolean {
  if (reducedMotion || typeof window === "undefined") return false;
  try {
    return window.sessionStorage.getItem(INTRO_KEY) !== "1";
  } catch {
    return false;
  }
}

export function LandingPage({
  scenario,
  onScenario,
  languageCode,
  onLanguage,
  theme,
  toggleTheme,
  onStart,
  onReplayGuide,
  onClearSession,
}: LandingPageProps): ReactElement {
  const reducedMotion = useReducedMotion();
  const [menuOpen, setMenuOpen] = useState(false);
  const [showIntro, setShowIntro] = useState<boolean>(() => shouldShowIntro(reducedMotion));
  const menuTriggerRef = useRef<HTMLButtonElement | null>(null);
  const overlayRef = useRef<HTMLDivElement | null>(null);
  const pageRef = useRef<HTMLDivElement | null>(null);

  // Intro curtain: once per session, <= 720ms, never blocks pointer events, off for reduced motion.
  useEffect(() => {
    if (!showIntro) return;
    try {
      window.sessionStorage.setItem(INTRO_KEY, "1");
    } catch {
      // Storage may be blocked.
    }
    const timer = window.setTimeout(() => { setShowIntro(false); }, 720);
    return () => { window.clearTimeout(timer); };
  }, [showIntro]);

  // Reveal-once sections using IntersectionObserver.
  useEffect(() => {
    const root = pageRef.current;
    if (!root) return;
    const targets = Array.from(root.querySelectorAll<HTMLElement>("[data-reveal]"));
    if (reducedMotion) {
      targets.forEach((el) => { el.dataset.revealed = "true"; });
      return;
    }
    const io = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (entry.isIntersecting) {
            (entry.target as HTMLElement).dataset.revealed = "true";
            io.unobserve(entry.target);
          }
        }
      },
      { threshold: 0.12 },
    );
    targets.forEach((el) => { io.observe(el); });
    return () => { io.disconnect(); };
  }, [reducedMotion]);

  // Focus trap + Escape close for full-screen menu overlay.
  useEffect(() => {
    if (!menuOpen) return;
    const overlay = overlayRef.current;
    const focusables = overlay
      ? Array.from(overlay.querySelectorAll<HTMLElement>("a[href], button:not(:disabled)"))
      : [];
    focusables[0]?.focus();

    const onKey = (ev: KeyboardEvent): void => {
      if (ev.key === "Escape") {
        ev.preventDefault();
        setMenuOpen(false);
        menuTriggerRef.current?.focus();
        return;
      }
      if (ev.key === "Tab" && focusables.length > 0) {
        const first = focusables[0];
        const last = focusables[focusables.length - 1];
        if (ev.shiftKey && document.activeElement === first) {
          ev.preventDefault();
          last?.focus();
        } else if (!ev.shiftKey && document.activeElement === last) {
          ev.preventDefault();
          first?.focus();
        }
      }
    };
    document.addEventListener("keydown", onKey);
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.removeEventListener("keydown", onKey);
      document.body.style.overflow = prevOverflow;
    };
  }, [menuOpen]);

  const closeMenu = (): void => {
    setMenuOpen(false);
    menuTriggerRef.current?.focus();
  };

  return (
    <div className="landing" ref={pageRef}>
      {showIntro ? (
        <div className="intro-curtain" aria-hidden="true">
          <span className="intro-curtain-brand">CounterPitch</span>
        </div>
      ) : null}

      <header className="landing-header">
        <a className="brand" href="/" aria-label="CounterPitch home">
          <span className="brand-mark" aria-hidden="true" />
          <span className="brand-name">CounterPitch</span>
        </a>
        <nav className="landing-nav" aria-label="Primary">
          <a className="landing-nav-link" href="#how-it-works">How it works</a>
          <Button label="Start sparring" arrow onClick={onStart} />
          <button
            ref={menuTriggerRef}
            type="button"
            className="icon-btn landing-menu-trigger"
            aria-label="Open menu"
            aria-expanded={menuOpen}
            aria-haspopup="dialog"
            onClick={() => { setMenuOpen(true); }}
          >
            <span aria-hidden="true">☰</span>
          </button>
        </nav>
      </header>

      {menuOpen ? (
        <div
          ref={overlayRef}
          className="menu-overlay"
          role="dialog"
          aria-modal="true"
          aria-label="Site navigation"
        >
          <div className="menu-overlay-head">
            <span className="brand" aria-hidden="true">
              <span className="brand-mark" />
              CounterPitch
            </span>
            <button
              type="button"
              className="icon-btn menu-overlay-close"
              aria-label="Close menu"
              onClick={closeMenu}
            >
              Close
            </button>
          </div>
          <nav className="menu-overlay-links" aria-label="Overlay menu">
            <a href="#pick-opponent" onClick={closeMenu}>Pick your opponent</a>
            <a href="#how-it-works" onClick={closeMenu}>How it works</a>
            <button
              type="button"
              onClick={() => {
                closeMenu();
                onReplayGuide();
              }}
            >
              Replay 3-step guide
            </button>
            <button
              type="button"
              aria-label={`Switch to ${theme === "light" ? "dark" : "light"} mode`}
              onClick={() => {
                toggleTheme();
                closeMenu();
              }}
            >
              {theme === "light" ? "Dark mode" : "Light mode"}
            </button>
            <button
              type="button"
              className="menu-overlay-danger"
              onClick={() => {
                closeMenu();
                onClearSession();
              }}
            >
              Clear session
            </button>
            <a
              href="https://github.com/MoulendraBalaji/Counterpitch"
              target="_blank"
              rel="noreferrer"
              onClick={closeMenu}
            >
              GitHub repository
            </a>
          </nav>
        </div>
      ) : null}

      <section className="landing-hero" aria-labelledby="opponent-heading">
        <div className="landing-hero-copy">
          <Eyebrow tone="stage" label="Voice sparring · Sarvam AI" />
          <h1 id="opponent-heading" className="landing-hero-title">
            {HERO_WORDS.map((word, idx) => (
              <span className="hero-word-mask" key={`${word}-${String(idx)}`}>
                <span
                  className="hero-word-inner stacked-line-inner"
                  style={{ "--line-delay": `${String(idx * 85)}ms` } as React.CSSProperties}
                >
                  {word}
                </span>
              </span>
            ))}
          </h1>
          <p className="landing-hero-sub">
            Practice interviews, salary talks, and pitches out loud. Say your answer, hear a sharp rebuttal, and get an honest score.
          </p>
        </div>
        <div className="landing-hero-orb">
          <OrbCanvas active={false} state="idle" deferUntilIdle />
        </div>
      </section>

      <section id="pick-opponent" className="landing-picker-section" data-reveal>
        <OpponentPicker
          hideHeader
          scenario={scenario}
          onScenario={onScenario}
          languageCode={languageCode}
          onLanguage={onLanguage}
        />
        <div className="landing-guide-row">
          <Button label="Replay 3-step guide" variant="ghost" onClick={onReplayGuide} />
        </div>
      </section>

      <section id="how-it-works" className="landing-how" aria-labelledby="how-heading" data-reveal>
        <Eyebrow label="How a round works" />
        <h2 id="how-heading" className="landing-section-title">Four tight beats. Zero fluff.</h2>
        <ol className="how-list">
          {HOW_IT_WORKS.map((step) => (
            <li className="how-row" key={step.num}>
              <span className="how-num" aria-hidden="true">{step.num}</span>
              <div className="how-body">
                <h3>{step.title}</h3>
                <p>{step.detail}</p>
              </div>
            </li>
          ))}
        </ol>
      </section>

      <section className="landing-stats" aria-label="CounterPitch facts" data-reveal>
        {TRUE_STATS.map((stat) => (
          <div className="stat-item" key={stat.label}>
            <span className="stat-value">{stat.value}</span>
            <span className="stat-label">{stat.label}</span>
          </div>
        ))}
      </section>

      <footer className="landing-footer">
        <p>
          <strong>Privacy:</strong> Sessions expire automatically after 1 hour and are stored privately in Supabase.
        </p>
        <p className="landing-footer-links">
          <a href="https://github.com/MoulendraBalaji/Counterpitch" target="_blank" rel="noreferrer">
            GitHub
          </a>
          <span aria-hidden="true">·</span>
          <span>Practice only — feedback is not a guarantee of outcome.</span>
        </p>
      </footer>
    </div>
  );
}
