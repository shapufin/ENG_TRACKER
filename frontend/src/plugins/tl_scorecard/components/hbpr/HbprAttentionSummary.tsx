import { surface } from "@/components/ui/surface";
import { cn } from "@/lib/utils";
import React from "react";
import {
  AlertTriangle,
  CalendarClock,
  CheckCircle2,
  FileClock,
  FilePlus2,
  History,
  type LucideIcon,
} from "lucide-react";
import { AttentionCard } from "@/components/ui/AttentionCard";
import { InfoCallout } from "@/components/ui/InfoCallout";
import type { Tone } from "@/components/ui/tone";
import type { HbprNeedsAttention } from "../../types/tlScorecard";
import { plural } from "@/lib/plural";

interface Card {
  key: string;
  icon: LucideIcon;
  tone: Tone;
  count: number;
  category: string;
  title: string;
  action: string;
  to: string;
}

/**
 * The HBPR's attention surface: cadence and EPR governance evidence only.
 * Employee one-on-ones and HR approval/decision counts are deliberately absent —
 * the HBPR cannot action either.
 */
const buildCards = (n: HbprNeedsAttention, year: number): Card[] => {
  const cards: Card[] = [
    {
      key: "cadence_overdue",
      icon: AlertTriangle,
      tone: "danger",
      count: n.cadence_overdue,
      category: "Overdue",
      title: "Squad Meetings overdue",
      action: `Review ${plural(n.cadence_overdue, "Line Manager", "Line Managers")}`,
      to: `/hbpr?view=leaders&year=${year}&gap=cadence_overdue`,
    },
    {
      key: "cadence_due",
      icon: CalendarClock,
      tone: "warning",
      count: n.cadence_due,
      category: "Meetings",
      title: "Squad Meetings due now",
      action: `Review ${plural(n.cadence_due, "Line Manager", "Line Managers")}`,
      to: `/hbpr?view=leaders&year=${year}&gap=cadence_due`,
    },
    {
      key: "cadence_missing",
      icon: CalendarClock,
      tone: "warning",
      count: n.cadence_missing,
      category: "Meetings",
      title: "Cadence not set",
      action: `Review ${plural(n.cadence_missing, "Line Manager", "Line Managers")}`,
      to: `/hbpr?view=leaders&year=${year}&gap=cadence_missing`,
    },
    {
      key: "missing_mid_year",
      icon: FileClock,
      tone: "info",
      count: n.missing_mid_year_evidence,
      category: "EPR",
      title: "Mid-year EPR not logged",
      action: `Review ${plural(n.missing_mid_year_evidence, "Line Manager", "Line Managers")}`,
      to: `/hbpr?view=leaders&year=${year}&gap=epr_mid_year`,
    },
    {
      key: "missing_year_end",
      icon: FilePlus2,
      tone: "info",
      count: n.missing_year_end_evidence,
      category: "EPR",
      title: "Year-end EPR not logged",
      action: `Review ${plural(n.missing_year_end_evidence, "Line Manager", "Line Managers")}`,
      to: `/hbpr?view=leaders&year=${year}&gap=epr_year_end`,
    },
    {
      key: "recent_evidence",
      icon: History,
      tone: "accent",
      count: n.recent_evidence,
      category: "Squad Meeting",
      title: "New governance updates",
      action: "Review timeline",
      to: `/hbpr?view=evidence&year=${year}`,
    },
  ];
  return cards.filter((card) => card.count > 0);
};

interface HbprAttentionSummaryProps {
  attention: HbprNeedsAttention;
  recentDays: number;
  year: number;
}

export const HbprAttentionSummary: React.FC<HbprAttentionSummaryProps> = ({
  attention,
  recentDays,
  year,
}) => {
  const cards = buildCards(attention, year);
  return (
    <section
      aria-labelledby="hbpr-attention"
      className={cn(surface.card, surface.cardRaised, "space-y-3 p-4")}
    >
      <h2 id="hbpr-attention" className="text-foreground text-sm font-semibold">
        Needs your attention
      </h2>
      {cards.length === 0 ? (
        <InfoCallout
          tone="success"
          icon={<CheckCircle2 className="h-4 w-4" aria-hidden="true" />}
          label="Nothing needs your attention"
          value="Squad Meetings and EPR logs are up to date for your assigned Line Managers."
        />
      ) : (
        <ul className="bg-line-subtle border-line-subtle flex flex-wrap gap-px overflow-hidden rounded-lg border">
          {cards.map(({ key, action, ...card }) => (
            <li key={key} className="min-w-0 flex-1 basis-56">
              <AttentionCard
                {...card}
                hint={key === "recent_evidence" ? `Last ${recentDays} days · ${action}` : action}
              />
            </li>
          ))}
        </ul>
      )}
    </section>
  );
};
