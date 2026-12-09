/**
 * Index to focus after a key in a horizontal or vertical list of tabs/items.
 * Arrow keys wrap; Home and End jump to the ends. Returns null for keys that do not move focus.
 */
export function nextIndex(current: number, key: string, count: number): number | null {
  if (count <= 0) return null;
  switch (key) {
    case 'ArrowRight':
    case 'ArrowDown':
      return (current + 1) % count;
    case 'ArrowLeft':
    case 'ArrowUp':
      return (current - 1 + count) % count;
    case 'Home':
      return 0;
    case 'End':
      return count - 1;
    default:
      return null;
  }
}

/** Enter or Space activates a clickable row or control that is not a native button. */
export function isActivationKey(key: string): boolean {
  return key === 'Enter' || key === ' ';
}
