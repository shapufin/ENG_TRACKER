/**
 * One CSV cell. Text that starts with a formula character (= + - @ tab CR) is
 * prefixed with an apostrophe so spreadsheets show it as text instead of running it.
 * Numbers are never prefixed. Quoting runs after the guard.
 */
export function csvCell(value: string | number | null | undefined): string {
  let s = value === null || value === undefined ? '' : String(value);
  if (typeof value === 'string' && /^[=+\-@\t\r]/.test(s)) {
    s = `'${s}`;
  }
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}
