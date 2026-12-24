import React from "react";
import { TrendingUp, TrendingDown, Minus } from "lucide-react";

interface TrendIndicatorProps {
  trend?: "increasing" | "decreasing" | "stable";
  percentChange?: number;
}

export const TrendIndicator: React.FC<TrendIndicatorProps> = ({ trend, percentChange }) => {
  const icon =
    trend === "increasing" ? (
      <TrendingUp className="text-primary h-5 w-5" />
    ) : trend === "decreasing" ? (
      <TrendingDown className="text-primary h-5 w-5" />
    ) : (
      <Minus className="text-primary h-5 w-5" />
    );
  const label =
    trend === "increasing"
      ? "Higher than last month"
      : trend === "decreasing"
        ? "Lower than last month"
        : "Stable vs last month";

  return (
    <div className="border-primary/10 bg-primary/[0.06] rounded-xl border p-4">
      <div className="flex items-center gap-3">
        {icon}
        <span className="text-foreground text-3xl font-bold">{percentChange ?? 0}%</span>
      </div>
      <p className="text-foreground/70 mt-1 text-sm">{label}</p>
    </div>
  );
};
