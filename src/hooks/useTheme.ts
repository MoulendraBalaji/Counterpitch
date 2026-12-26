import { useEffect, useState } from "react";

export type Theme = "light" | "dark";

function readInitialTheme(): Theme {
  const saved = window.localStorage.getItem("cp-theme");
  if (saved === "light" || saved === "dark") return saved;
  return window.matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light";
}

export function useTheme(): { theme: Theme; toggleTheme: () => void } {
  const [theme, setTheme] = useState<Theme>(readInitialTheme);

  useEffect(() => {
    document.documentElement.setAttribute("data-theme", theme);
    window.localStorage.setItem("cp-theme", theme);
  }, [theme]);

  return {
    theme,
    toggleTheme: () => { setTheme((t) => (t === "light" ? "dark" : "light")); },
  };
}
