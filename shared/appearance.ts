export const THEMES = ["pulse", "frost", "flare"] as const;
export type ArenaTheme = typeof THEMES[number];
export function isArenaTheme(value: unknown): value is ArenaTheme {
  return THEMES.some(theme => theme === value);
}
