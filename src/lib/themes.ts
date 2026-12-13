// Color themes a subscriber can pick for their workspace. Each sets the CSS
// variables the stylesheet uses.

export type Theme = {
  id: string;
  label: string;
  vars: Record<string, string>;
};

const base = (v: Partial<Record<string, string>>): Record<string, string> => ({
  "--ink": "#1b2230", "--muted": "#5d6675", "--line": "#dde1e7", "--bg": "#f4f5f7", "--card": "#ffffff",
  "--brand": "#1f5fbf", "--brand-ink": "#ffffff", "--brand-soft": "#e7eefa",
  "--head-bg": "#16325f", "--head-ink": "#ffffff", "--head-muted": "rgba(255,255,255,.72)", "--accent": "#f2b134",
  "--soft": "#f3f5f9", "--changed": "#fff6dc", "--danger": "#b42318", "--danger-soft": "#fde8e7", "--ok": "#157347", "--ok-soft": "#e5f4ec",
  "--banner": "#fff6dd", "--banner-line": "#f0d78a", "--shadow": "0 1px 2px rgba(16,24,40,.06), 0 1px 3px rgba(16,24,40,.08)",
  ...v,
}) as Record<string, string>;

export const THEMES: Theme[] = [
  { id: "classic", label: "Blueprint", vars: base({}) },
  { id: "forest", label: "Timber", vars: base({ "--brand": "#2f6b3a", "--brand-soft": "#e5f0e6", "--head-bg": "#1f3b25", "--accent": "#d9a441", "--bg": "#f3f5f1" }) },
  { id: "brick", label: "Brick", vars: base({ "--brand": "#a2392b", "--brand-soft": "#f7e6e3", "--head-bg": "#5a2019", "--accent": "#e8b04a", "--bg": "#f7f4f2" }) },
  { id: "steel", label: "Steel", vars: base({ "--brand": "#3d5a73", "--brand-soft": "#e6edf2", "--head-bg": "#26323d", "--accent": "#7fb3d5", "--bg": "#f2f4f6" }) },
  { id: "safety", label: "Safety Orange", vars: base({ "--brand": "#c4561a", "--brand-soft": "#fbeadf", "--head-bg": "#2b2b2b", "--accent": "#f08a24", "--bg": "#f6f5f3" }) },
  {
    id: "night", label: "Night Shift",
    vars: base({
      "--ink": "#e6e9ef", "--muted": "#9aa3b2", "--line": "#2c3442", "--bg": "#12161d", "--card": "#1a2029",
      "--brand": "#5b9bff", "--brand-ink": "#0b1220", "--brand-soft": "#1f2b3d", "--head-bg": "#0b0e13", "--accent": "#f2b134",
      "--soft": "#202833", "--changed": "#3a3320", "--danger": "#ff8a80", "--danger-soft": "#3b1f1f", "--ok": "#7ad19b", "--ok-soft": "#1d3326",
      "--banner": "#3a3320", "--banner-line": "#6b5a2a", "--shadow": "0 1px 3px rgba(0,0,0,.5)",
    }),
  },
];

export const DEFAULT_THEME = "classic";

export function themeById(id: string | null | undefined): Theme {
  return THEMES.find((t) => t.id === id) ?? THEMES[0];
}

export function themeStyle(id: string | null | undefined): React.CSSProperties {
  const t = themeById(id);
  return { ...t.vars, colorScheme: t.id === "night" ? "dark" : "light" } as React.CSSProperties;
}
