// Light or dark appearance. "auto" follows the device's own setting, which is how the page
// behaved before there was a choice. The choice is remembered on this browser only.
const KEY = 'projecttree.theme';
export const THEMES = [
  { id: 'auto', label: 'Match my device' },
  { id: 'light', label: 'Light' },
  { id: 'dark', label: 'Dark' },
];
export function currentTheme() {
  try { const v = localStorage.getItem(KEY); if (v === 'light' || v === 'dark') return v; } catch {}
  return 'auto';
}
export function applyTheme(value) {
  const root = document.documentElement;
  if (value === 'light' || value === 'dark') root.dataset.theme = value; else delete root.dataset.theme;
}
export function setTheme(value) {
  try { if (value === 'light' || value === 'dark') localStorage.setItem(KEY, value); else localStorage.removeItem(KEY); } catch {}
  applyTheme(value);
}
