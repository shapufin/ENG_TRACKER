import { render, screen } from "@testing-library/react";
import { afterEach, expect, it } from "vitest";
import { PrintDocument } from "./PrintDocument";

afterEach(() => {
  document.documentElement.className = "";
  localStorage.removeItem("theme");
});

it("isolates the print document from the stored dark theme", () => {
  localStorage.setItem("theme", "dark");
  document.documentElement.classList.add("dark");
  const { unmount } = render(<PrintDocument ready={false}>Report content</PrintDocument>);

  expect(screen.getByRole("main")).toHaveClass("print-doc");
  expect(screen.getByText("Report content")).toBeVisible();
  expect(document.documentElement).not.toHaveClass("dark");
  expect(localStorage.getItem("theme")).toBe("dark");

  unmount();
  expect(document.documentElement).toHaveClass("dark");
});
