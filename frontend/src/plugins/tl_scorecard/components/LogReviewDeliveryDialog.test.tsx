import { render, screen, fireEvent } from "@testing-library/react";
import { describe, it, expect, vi, afterEach } from "vitest";
import { LogReviewDeliveryDialog } from "./LogReviewDeliveryDialog";

describe("LogReviewDeliveryDialog", () => {
  afterEach(() => vi.useRealTimers());

  it("defaults the period and date to the Tirane day, not UTC", () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    // 23:30 UTC on Oct 31 is already Nov 1 in Tirane (UTC+1).
    vi.setSystemTime(new Date("2026-10-31T23:30:00Z"));
    render(<LogReviewDeliveryDialog open onOpenChange={() => {}} onCreate={vi.fn()} />);
    expect(screen.getByLabelText(/^Period/)).toHaveValue("2026-11");
    expect(screen.getByLabelText(/^Delivered on/)).toHaveValue("2026-11-01");
  });

  it("says what a management review delivery counts toward", () => {
    render(<LogReviewDeliveryDialog open onOpenChange={() => {}} onCreate={vi.fn()} />);
    expect(screen.getByText(/12-per-year target/)).toBeInTheDocument();
  });

  it("disables submit until a recipient is entered", () => {
    render(<LogReviewDeliveryDialog open onOpenChange={() => {}} onCreate={vi.fn()} />);
    expect(screen.getByRole("button", { name: /log delivery/i })).toBeDisabled();

    fireEvent.change(screen.getByLabelText(/^Recipient/), { target: { value: "Ops" } });
    expect(screen.getByRole("button", { name: /log delivery/i })).not.toBeDisabled();
  });

  it("rejects a malformed period and keeps submit disabled", () => {
    render(<LogReviewDeliveryDialog open onOpenChange={() => {}} onCreate={vi.fn()} />);
    fireEvent.change(screen.getByLabelText(/^Recipient/), { target: { value: "Ops" } });
    fireEvent.change(screen.getByLabelText(/^Period/), { target: { value: "not-a-period" } });
    expect(screen.getByRole("button", { name: /log delivery/i })).toBeDisabled();
  });

  it("submits period, recipient, delivered_on and the notes/reference the TL captured", () => {
    const onCreate = vi.fn().mockResolvedValue(undefined);
    render(<LogReviewDeliveryDialog open onOpenChange={() => {}} onCreate={onCreate} />);

    fireEvent.change(screen.getByLabelText(/^Period/), { target: { value: "2026-09" } });
    fireEvent.change(screen.getByLabelText(/^Recipient/), { target: { value: "Ops" } });
    fireEvent.change(screen.getByLabelText(/^Delivered on/), { target: { value: "2026-09-15" } });
    fireEvent.change(screen.getByLabelText("Notes (private)"), {
      target: { value: "Deck reviewed" },
    });
    fireEvent.change(screen.getByLabelText("Reference link"), {
      target: { value: "https://example.com/deck" },
    });
    fireEvent.click(screen.getByRole("button", { name: /log delivery/i }));

    expect(onCreate).toHaveBeenCalledWith({
      period: "2026-09",
      recipient: "Ops",
      delivered_on: "2026-09-15",
      notes: "Deck reviewed",
      reference_url: "https://example.com/deck",
    });
  });
});
