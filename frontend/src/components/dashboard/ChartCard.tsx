import React from "react";
import { GlassCard } from "@/components/ui/GlassCard";
import { cn } from "@/lib/utils";
import { CardHeaderBand } from "@/components/ui/CardBands";

interface ChartCardProps {
  title: string;
  description?: string;
  delay?: number;
  className?: string;
  action?: React.ReactNode;
  /** Marks this card as a section for PDF export (`captureChartsToPdf`). */
  sectionId?: string;
  children: React.ReactNode;
}

export const ChartCard: React.FC<ChartCardProps> = ({
  title,
  description,
  delay = 0,
  className,
  action,
  sectionId,
  children,
}) => {
  return (
    <GlassCard
      delay={delay}
      data-chart-section={sectionId}
      className={cn("flex flex-col overflow-hidden", className)}
    >
      <CardHeaderBand as="h3" title={title} description={description} actions={action} />
      <div className="min-h-0 flex-1 overflow-y-auto p-4">{children}</div>
    </GlassCard>
  );
};
