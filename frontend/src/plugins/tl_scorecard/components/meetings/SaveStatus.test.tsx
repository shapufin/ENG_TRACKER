import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { SaveStatus } from "./SaveStatus";

type Props = React.ComponentProps<typeof SaveStatus>;
const props = (status: Props["status"], extra: Partial<Props> = {}): Props => ({
  status,
  savedAt: new Date("2026-12-08T09:30:00Z"),
  error: null,
  refused: {},
  onRetry: vi.fn(),
  ...extra,
});

describe("SaveStatus", () => {
  it("announces a problem and its end, and nothing else", () => {
    const { rerender } = render(<SaveStatus {...props("unsaved")} />);
    const region = screen.getByRole("status");
    const step = (status: Props["status"]) => rerender(<SaveStatus {...props(status)} />);
    // Always the same live region: one that appears together with its text may stay unread.
    expect(region).toHaveAttribute("aria-live", "polite");
    expect(region).toBeEmptyDOMElement();
    expect(screen.getByText("Typing…")).toBeInTheDocument();
    step("saving");
    step("saved");
    expect(region).toBeEmptyDOMElement();
    expect(screen.getByText("Saved 10:30")).toBeInTheDocument();
    step("offline");
    expect(region).toHaveTextContent("Offline, will retry");
    step("saving");
    expect(region).toBeEmptyDOMElement();
    step("saved");
    expect(region).toHaveTextContent("Saved 10:30");
    step("unsaved");
    expect(region).toBeEmptyDOMElement();
    step("saved");
    expect(region).toBeEmptyDOMElement();
    expect(screen.getByRole("status")).toBe(region);
  });

  it("names the refused fields", () => {
    const failure = { response: { status: 400, data: { detail: "Too long." } } };
    render(
      <SaveStatus
        {...props("failed", { error: failure, refused: { topic: failure } })}
        labelOf={() => "Next topic"}
      />
    );
    expect(screen.getByRole("status")).toHaveTextContent("Not saved: Next topic. Too long.");
  });
});
