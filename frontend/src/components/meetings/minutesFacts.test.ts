import { describe, expect, it } from "vitest";
import { headerRows } from "./minutesFacts";

const client = (clients: string[]) => headerRows({ clients }).find((row) => row.label === "Client");

describe("headerRows clients", () => {
  it("names up to three in full", () => {
    expect(client(["A", "B", "C"])?.value).toBe("A, B, C");
  });

  it("counts the rest", () => {
    expect(client(["A", "B", "C", "D", "E"])?.value).toBe("A, B, C +2 more");
  });

  it("is left out without clients", () => {
    expect(client([])).toBeUndefined();
  });
});
