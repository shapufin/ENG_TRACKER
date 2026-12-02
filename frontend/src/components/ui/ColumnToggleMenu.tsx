import { useState } from "react";
import { Settings2, type LucideIcon } from "lucide-react";
import { cn } from "@/lib/utils";
import { Button } from "./button";
import { Checkbox } from "./checkbox";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogTrigger } from "./dialog";
import { Label } from "./label";

interface ColumnToggleItem {
  id: string;
  label: string;
}

interface ColumnToggleMenuProps {
  columns: ColumnToggleItem[];
  visibility: Record<string, boolean>;
  onVisibilityChange: (visibility: Record<string, boolean>) => void;
  /** Replaces the default "every column visible" reset (DataTable: back to auto-fit). */
  onReset?: () => void;
  /** Opt-in trigger styling; defaults keep the original `control` size + Settings2 icon. */
  size?: "control" | "control-sm";
  className?: string;
  icon?: LucideIcon;
}

export function ColumnToggleMenu({
  columns,
  visibility,
  onVisibilityChange,
  onReset,
  size = "control",
  className,
  icon: Icon = Settings2,
}: ColumnToggleMenuProps) {
  const [open, setOpen] = useState(false);

  const handleToggle = (columnId: string, checked: boolean) => {
    onVisibilityChange({ ...visibility, [columnId]: checked });
  };

  const handleReset = () => {
    if (onReset) return onReset();
    onVisibilityChange(Object.fromEntries(columns.map(({ id }) => [id, true])));
  };

  const visibleCount = columns.filter(({ id }) => visibility[id] ?? true).length;
  const totalCount = columns.length;

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button variant="outline" size={size} className={cn("gap-2", className)}>
          <Icon className="h-4 w-4" />
          <span className="hidden sm:inline">
            Columns ({visibleCount}/{totalCount})
          </span>
          <span className="sm:hidden">Columns</span>
        </Button>
      </DialogTrigger>
      <DialogContent size="sm">
        <DialogHeader>
          <DialogTitle>Toggle Columns</DialogTitle>
        </DialogHeader>
        <div className="space-y-3 py-4">
          <div className="no-scrollbar max-h-[300px] space-y-2 overflow-y-auto">
            {columns.map(({ id, label }) => (
              <div key={id} className="flex items-center space-x-2">
                <Checkbox
                  id={`col-${id}`}
                  checked={visibility[id] ?? true}
                  onCheckedChange={(checked) => handleToggle(id, checked as boolean)}
                />
                <Label
                  htmlFor={`col-${id}`}
                  className="cursor-pointer truncate text-sm"
                  title={label}
                >
                  {label}
                </Label>
              </div>
            ))}
          </div>
          <Button
            variant="ghost"
            size="control-sm"
            className="w-full text-xs"
            onClick={handleReset}
          >
            Reset to Defaults
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
