import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { PickList } from "./PickList";

describe("PickList", () => {
  it("passes a swipe at its end on to the dialog body", () => {
    render(<PickList>items</PickList>);
    expect(screen.getByText("items")).toHaveClass("overflow-y-auto");
    expect(screen.getByText("items")).not.toHaveClass("overscroll-contain");
  });
});
