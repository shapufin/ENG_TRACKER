type ClipboardLike = { writeText: (text: string) => Promise<void> };

/** Copies text and reports whether it worked, so callers can toast the real outcome. */
export async function copyText(
  text: string,
  clipboard: ClipboardLike | undefined = typeof navigator === 'undefined' ? undefined : navigator.clipboard
): Promise<boolean> {
  if (!clipboard?.writeText) return false;
  try {
    await clipboard.writeText(text);
    return true;
  } catch {
    return false;
  }
}
