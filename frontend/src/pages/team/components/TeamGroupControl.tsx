import { useRef } from "react";
import { Layers } from "lucide-react";
import { cn } from "@/lib/utils";

interface TeamGroupControlProps<V extends string> {
  options: { value: V; label: string }[];
  selected: V;
  onChange: (value: V) => void;
}

/**
 * Mockup segmented grouping control: muted Layers + "Group" label on the left,
 * options inside a light bordered container; the selected option uses a
 * primary-tinted active state (mockup blue-50/blue-200/blue-700).
 */
export function TeamGroupControl<V extends string>({
  options,
  selected,
  onChange,
}: TeamGroupControlProps<V>) {
  const buttonRefs = useRef<(HTMLButtonElement | null)[]>([]);

  const handleKeyDown = (index: number, e: React.KeyboardEvent<HTMLButtonElement>) => {
    let nextIndex: number | null = null;
    if (e.key === "ArrowRight") nextIndex = (index + 1) % options.length;
    else if (e.key === "ArrowLeft") nextIndex = (index - 1 + options.length) % options.length;
    else if (e.key === "Home") nextIndex = 0;
    else if (e.key === "End") nextIndex = options.length - 1;

    if (nextIndex !== null) {
      e.preventDefault();
      buttonRefs.current[nextIndex]?.focus();
    }
  };

  return (
    <div
      role="group"
      aria-label="Row grouping"
      className="border-line-subtle bg-secondary/60 inline-flex h-9 max-w-full items-center overflow-x-auto rounded-md border p-0.5 pointer-coarse:h-auto"
    >
      <span className="text-muted-foreground hidden shrink-0 items-center gap-1 px-2 text-xs font-medium lg:inline-flex">
        <Layers className="h-3 w-3" aria-hidden="true" />
        Group
      </span>
      {options.map((option, index) => {
        const isActive = option.value === selected;
        return (
          <button
            key={option.value}
            ref={(el) => {
              buttonRefs.current[index] = el;
            }}
            type="button"
            aria-pressed={isActive}
            onClick={() => onChange(option.value)}
            onKeyDown={(e) => handleKeyDown(index, e)}
            className={cn(
              "focus-visible:border-ring focus-visible:ring-ring/20 h-7 shrink-0 cursor-pointer rounded-sm border px-2 text-xs font-medium whitespace-nowrap transition-colors duration-150 focus-visible:ring-2 focus-visible:outline-hidden motion-reduce:transition-none sm:px-2.5 pointer-coarse:h-11",
              isActive
                ? "border-primary/30 bg-primary/10 text-primary shadow-2xs"
                : "text-muted-foreground hover:text-foreground border-transparent"
            )}
          >
            {option.label}
          </button>
        );
      })}
    </div>
  );
}
