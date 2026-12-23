import { describe, it, expect, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { HoursLogBulkActionBar, RejectConfirmDialog } from "./HoursLogDialogs";

describe("RejectConfirmDialog", () => {
  it("exposes the reason field to assistive tech by name, not just placeholder", () => {
    render(
      <RejectConfirmDialog
        open
        onOpenChange={vi.fn()}
        rejectReason=""
        onRejectReasonChange={vi.fn()}
        onConfirm={vi.fn()}
        isConfirming={false}
      />
    );
    expect(screen.getByRole("textbox", { name: "Rejection reason" })).toBeInTheDocument();
  });
});

describe("HoursLogBulkActionBar", () => {
  it("omits Export CSV when onExportSelected is not provided", () => {
    render(
      <HoursLogBulkActionBar
        selectedCount={2}
        onClear={vi.fn()}
        onDelete={vi.fn()}
        isPending={false}
      />
    );
    expect(screen.queryByRole("button", { name: "Export CSV" })).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Delete Selected" })).toBeInTheDocument();
  });

  it("renders Export CSV and calls onExportSelected when clicked", () => {
    const onExportSelected = vi.fn();
    render(
      <HoursLogBulkActionBar
        selectedCount={2}
        onClear={vi.fn()}
        onDelete={vi.fn()}
        onExportSelected={onExportSelected}
        isPending={false}
      />
    );
    fireEvent.click(screen.getByRole("button", { name: "Export CSV" }));
    expect(onExportSelected).toHaveBeenCalledTimes(1);
  });

  it("disables Export CSV while isExporting is true", () => {
    render(
      <HoursLogBulkActionBar
        selectedCount={2}
        onClear={vi.fn()}
        onDelete={vi.fn()}
        onExportSelected={vi.fn()}
        isExporting
        isPending={false}
      />
    );
    expect(screen.getByRole("button", { name: "Export CSV" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Delete Selected" })).not.toBeDisabled();
  });
});
