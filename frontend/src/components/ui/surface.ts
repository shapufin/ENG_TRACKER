/**
 * The class strings of a surface: card shell, header and footer band, sunken well, divider.
 * Primitives compose these; pages do not restate them.
 */
export const surface = {
  /** Fill, radius and edge width; add `cardRaised` or `cardFlat` for the edge colour. */
  card: "bg-card rounded-xl border",
  cardRaised: "border-border shadow-card",
  cardFlat: "border-line-subtle",
  /** Add `border-b` (header) or `border-t` (footer). */
  band: "border-line-subtle bg-muted/50",
  well: "bg-surface-sunken rounded-lg",
  divider: "border-line-subtle",
} as const;
