import React from "react";
import { Button } from "@/components/ui/button";

interface ControlRoomAccessBulkBarProps {
  selectedCount: number;
  onClear: () => void;
  onOpen: () => void;
}

export const ControlRoomAccessBulkBar: React.FC<ControlRoomAccessBulkBarProps> = ({
  selectedCount,
  onClear,
  onOpen,
}) => {
  if (selectedCount === 0) return null;

  return (
    <div
      className="border-primary/50 bg-primary/5 flex flex-col gap-3 rounded-lg border px-4 py-3 sm:flex-row sm:items-center sm:justify-between"
      role="status"
      aria-live="polite"
    >
      <div className="flex items-center gap-3">
        <div
          className="bg-primary text-primary-foreground flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-sm font-bold"
          aria-label={`${selectedCount} access records selected`}
        >
          {selectedCount}
        </div>
        <span className="text-sm font-medium">
          {selectedCount} access record{selectedCount === 1 ? "" : "s"} selected
        </span>
      </div>
      <div className="grid grid-cols-2 gap-2 sm:flex">
        <Button
          variant="outline"
          size="sm"
          onClick={onClear}
          className="w-full sm:w-auto pointer-coarse:min-h-11"
        >
          Clear selection
        </Button>
        <Button size="sm" onClick={onOpen} className="w-full sm:w-auto pointer-coarse:min-h-11">
          Bulk update
        </Button>
      </div>
    </div>
  );
};
