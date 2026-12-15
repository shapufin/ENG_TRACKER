const TEXT_TARGETS = new Set(["INPUT", "TEXTAREA", "SELECT"]);
const WIDGET_ROLES =
  '[role="combobox"],[role="listbox"],[role="option"],[role="menu"],[role="menuitem"]';

/**
 * True when a global navigation key (arrows) belongs to something else: a
 * handler that already consumed it, a modified press (Ctrl/Alt/Meta), a form
 * control or editable region, or a combobox/listbox/menu that moves its own
 * selection. Global `keydown` listeners call this first (item 38(b)).
 */
export function shouldIgnoreNavigationKey(e: KeyboardEvent): boolean {
  if (e.defaultPrevented || e.altKey || e.ctrlKey || e.metaKey) return true;
  const target = e.target;
  if (!(target instanceof HTMLElement)) return false;
  return (
    TEXT_TARGETS.has(target.tagName) ||
    target.isContentEditable ||
    target.closest(WIDGET_ROLES) !== null
  );
}
