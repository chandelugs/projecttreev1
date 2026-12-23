// Screen routing. On a normal site the route lives in the URL hash so a reload
// keeps your place; inside Apps Script (a sandboxed frame) it is held in memory.
const framed = typeof google !== 'undefined' && !!(google.script && google.script.run);
let current = '';
const listeners = [];
if (!framed) window.addEventListener('hashchange', () => listeners.forEach(fn => fn()));
export const nav = {
  get route() { return framed ? current : location.hash.slice(1); },
  go(route) { if (framed) { current = route; listeners.forEach(fn => fn()); } else location.hash = route; },
  onChange(fn) { listeners.push(fn); },
  // Remembers that the next project page is being opened from the calendar, so it can offer the way back.
  viaCalendar: '',
};
