import { afterEach, describe, expect, it } from "vitest";
import { cleanup, render } from "@testing-library/react";
import { Card } from "@/components/ui/card";
import { CardFooterBand, CardHeaderBand } from "@/components/ui/CardBands";
import { GlassCard } from "@/components/ui/GlassCard";
import { surface } from "@/components/ui/surface";

afterEach(cleanup);

const classesOf = (ui: React.ReactElement) =>
  (render(ui).container.firstElementChild as HTMLElement).className.split(" ");

describe("surface recipes", () => {
  it("name the classes the app draws today", () => {
    expect(surface).toEqual({
      card: "bg-card rounded-xl border",
      cardRaised: "border-border shadow-card",
      cardFlat: "border-line-subtle",
      band: "border-line-subtle bg-muted/50",
      well: "bg-surface-sunken rounded-lg",
      divider: "border-line-subtle",
    });
  });

  it("leave Card and GlassCard with the same classes", () => {
    const sorted = (list: string[]) => [...list].sort().join(" ");
    expect(sorted(classesOf(<Card />))).toBe(
      "bg-card border rounded-xl shadow-card text-card-foreground"
    );
    const base =
      "before:absolute before:bg-transparent before:content-[''] before:h-px before:inset-x-0 before:top-0 bg-card border";
    expect(sorted(classesOf(<GlassCard />))).toBe(
      `${base} border-border overflow-hidden relative rounded-xl shadow-card`
    );
    expect(sorted(classesOf(<GlassCard variant="flat" />))).toBe(
      `${base} border-line-subtle overflow-hidden relative rounded-xl`
    );
  });

  it("give both card bands the band recipe", () => {
    for (const ui of [<CardHeaderBand title="t" />, <CardFooterBand>f</CardFooterBand>]) {
      expect(classesOf(ui)).toEqual(expect.arrayContaining(surface.band.split(" ")));
    }
  });
});
