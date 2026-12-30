import React, { useMemo, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { SearchField } from "@/components/ui/SearchField";
import { Popover, PopoverAnchor, PopoverContent } from "@/components/ui/popover";
import type { NavItem } from "./hooks/useVisibleNavItems";

interface HeaderSearchProps {
  items: NavItem[];
}

export const HeaderSearch: React.FC<HeaderSearchProps> = ({ items }) => {
  const [query, setQuery] = useState("");
  const [open, setOpen] = useState(false);
  const navigate = useNavigate();
  const fieldRef = useRef<HTMLDivElement>(null);

  const results = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return [];
    return items.filter((item) => item.label.toLowerCase().includes(q)).slice(0, 8);
  }, [items, query]);

  const goTo = (path: string) => {
    navigate(path);
    setQuery("");
    setOpen(false);
  };

  return (
    <Popover open={open && query.trim().length > 0} onOpenChange={setOpen}>
      <PopoverAnchor asChild>
        <div ref={fieldRef} className="w-full max-w-sm" onFocus={() => setOpen(true)}>
          <SearchField
            aria-label="Search pages"
            placeholder="Search pages..."
            value={query}
            onChange={(next) => {
              setQuery(next);
              setOpen(true);
            }}
            onKeyDown={(e) => {
              if (e.key === "Enter" && results[0]) {
                e.preventDefault();
                goTo(results[0].path);
              } else if (e.key === "Escape") {
                setQuery("");
                setOpen(false);
              }
            }}
          />
        </div>
      </PopoverAnchor>
      <PopoverContent
        className="w-(--radix-popover-trigger-width) p-1"
        align="start"
        aria-label="Page search results"
        onOpenAutoFocus={(e) => e.preventDefault()}
        onInteractOutside={(e) => {
          // The field is only the anchor, so Radix counts a press on it as outside.
          if (fieldRef.current?.contains(e.target as Node)) e.preventDefault();
        }}
      >
        {results.length === 0 ? (
          <p className="text-muted-foreground px-2 py-2 text-sm">
            No pages found for &ldquo;{query.trim()}&rdquo;.
          </p>
        ) : (
          results.map((item) => (
            <button
              key={item.path}
              type="button"
              onClick={() => goTo(item.path)}
              className="hover:bg-accent flex w-full items-center gap-2 rounded-md px-2 py-2 text-left text-sm"
            >
              <item.icon className="text-muted-foreground h-4 w-4" />
              {item.label}
            </button>
          ))
        )}
      </PopoverContent>
    </Popover>
  );
};
