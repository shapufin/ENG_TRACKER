import React from "react";
import { motion, useReducedMotion } from "framer-motion";
import { CheckCircle2, Clock, XCircle, AlertCircle } from "lucide-react";
import { Button } from "@/components/ui/button";
import { GlassCard } from "@/components/ui/GlassCard";
import { formatDateTime } from "@/lib/date-format-utils";
import { cn } from "@/lib/utils";

interface ActivityItem {
  id: string;
  user: string;
  action: string;
  target: string;
  timestamp: string;
  status: "approved" | "pending" | "rejected" | "cancelled";
}

const statusConfig = {
  approved: { icon: CheckCircle2, color: "text-tone-success-text bg-tone-success-surface" },
  pending: { icon: Clock, color: "text-tone-warning-text bg-tone-warning-surface" },
  rejected: { icon: XCircle, color: "text-tone-danger-text bg-tone-danger-surface" },
  cancelled: { icon: AlertCircle, color: "text-muted-foreground bg-muted" },
};

interface ActivityTimelineProps {
  items: ActivityItem[];
  delay?: number;
}

const PHONE_VISIBLE = 5;

export const ActivityTimeline: React.FC<ActivityTimelineProps> = ({ items, delay = 0 }) => {
  const [expanded, setExpanded] = React.useState(false);
  const reduceMotion = useReducedMotion();
  const collapsible = items.length > PHONE_VISIBLE;
  return (
    <GlassCard delay={delay} className="flex flex-col overflow-hidden">
      <div className="border-border/60 border-b p-4">
        <h3 className="text-sm font-semibold">Recent Activity</h3>
      </div>
      <div className="flex-1 overflow-auto p-4">
        <div className="relative space-y-4 pl-2">
          <div className="bg-border/60 absolute top-2 bottom-2 left-[19px] w-px" />
          {items.map((item, i) => {
            const { icon: Icon, color } = statusConfig[item.status];
            return (
              <motion.div
                key={item.id}
                initial={reduceMotion ? false : { opacity: 0, x: -8 }}
                animate={{ opacity: 1, x: 0 }}
                transition={{ delay: delay + i * 0.06, duration: 0.3 }}
                className={cn(
                  "relative flex items-start gap-3",
                  !expanded && i >= PHONE_VISIBLE && "max-md:hidden"
                )}
              >
                <div
                  className={cn(
                    "border-background z-10 flex h-5 w-5 shrink-0 items-center justify-center rounded-full border",
                    color
                  )}
                >
                  <Icon className="h-3 w-3" />
                </div>
                <div className="min-w-0 flex-1">
                  <p className="text-sm leading-snug">
                    <span className="font-medium">{item.user}</span>{" "}
                    <span className="text-muted-foreground">{item.action}</span>{" "}
                    <span className="font-medium">{item.target}</span>
                  </p>
                  <p className="text-muted-foreground/70 mt-0.5 text-xs">
                    {formatDateTime(item.timestamp) || item.timestamp}
                  </p>
                </div>
              </motion.div>
            );
          })}
        </div>
        {collapsible && (
          <Button
            type="button"
            variant="ghost"
            size="control-sm"
            className="mt-3 w-full md:hidden"
            aria-expanded={expanded}
            onClick={() => setExpanded((v) => !v)}
          >
            {expanded ? "Show less" : `Show all ${items.length}`}
          </Button>
        )}
      </div>
    </GlassCard>
  );
};
