import type { ReactNode } from "react";

export function PrintNote({ title, children }: { title?: string; children: ReactNode }) {
  return (
    <aside className="print-note print-card">
      {title && <h2>{title}</h2>}
      {children}
    </aside>
  );
}
