// The limits of `meeting_template.py`; the server refuses what is over them.
const MAX_BULLETS = 12;
const MAX_BULLET_LENGTH = 500;

/** One bullet per line. A pasted list mark goes, but the minus of "-5" stays. */
export const textToBullets = (text: string): string[] =>
  text
    .split(/\r?\n/)
    .map((line) => line.replace(/^\s*(?:•|-(?!\d))/, "").trim())
    .filter(Boolean);

export const bulletsToText = (bullets: string[]): string => bullets.join("\n");

/** What stops this text from being saved, or null. Nothing is ever cut. */
export function bulletError(text: string): string | null {
  const bullets = textToBullets(text);
  if (bullets.length > MAX_BULLETS) {
    return `Use at most ${MAX_BULLETS} points. You have ${bullets.length}.`;
  }
  // Spread counts characters as the server does; `length` counts an emoji twice.
  const lengths = bullets.map((bullet) => [...bullet].length);
  const long = lengths.findIndex((length) => length > MAX_BULLET_LENGTH);
  return long === -1
    ? null
    : `Point ${long + 1} has ${lengths[long]} characters. The limit is ${MAX_BULLET_LENGTH}.`;
}
