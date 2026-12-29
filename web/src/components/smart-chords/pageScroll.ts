// The reader scrolls with the page, never inside a box of its own: one place that reads and moves that scroll.
export function pageTop(): number {
  return window.scrollY || document.documentElement.scrollTop || 0;
}
/** How far the page can go: the document's height minus the visible area (no scrollbar, no collapsing browser bar). */
export function pageMax(): number {
  return Math.max(0, document.documentElement.scrollHeight - (document.documentElement.clientHeight || window.innerHeight));
}
export function pageTo(top: number): void {
  try { window.scrollTo({ top, left: 0, behavior: 'instant' as ScrollBehavior }); } catch { /* jsdom has no scrollTo */ }
}
