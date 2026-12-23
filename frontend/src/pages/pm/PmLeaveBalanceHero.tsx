import type { PmLeaveBalance } from "@/services/pmWorkspaceService";

/**
 * Annual leave balance hero for the PM leave drawer.
 *
 * `remaining` comes from `get_effective_available_days`, which already nets
 * out pending days (entitlement - used - pending), so it is the projected
 * balance if every pending request is approved. Pending is shown as its own
 * bar segment and called out in text, never subtracted a second time.
 */
export function PmLeaveBalanceHero({ balance }: { balance: PmLeaveBalance | null }) {
  if (!balance) {
    return (
      <section aria-label="Annual leave balance" className="space-y-2">
        <h3 className="text-foreground text-xs font-semibold">Annual leave balance</h3>
        <p className="text-muted-foreground text-xs">Balance unavailable</p>
      </section>
    );
  }

  const total = balance.allowance + balance.carry_over;
  const usedFraction = total > 0 ? Math.min(1, balance.used / total) : 0;
  const pendingFraction = total > 0 ? Math.min(1 - usedFraction, balance.pending / total) : 0;
  const usedPct = Math.round(usedFraction * 100);
  const usedWidth = usedFraction * 100;
  const pendingWidth = pendingFraction * 100;

  return (
    <section aria-label="Annual leave balance" className="space-y-3">
      <div className="flex flex-wrap items-baseline justify-between gap-3">
        <div>
          <p className="text-muted-foreground text-xs font-medium">
            Remaining annual balance · {balance.year}
          </p>
          <p className="mt-1 flex items-baseline gap-2">
            <span className="text-foreground font-mono text-3xl font-bold tracking-tight tabular-nums">
              {balance.remaining}
            </span>
            <span className="text-muted-foreground text-xs">
              day{balance.remaining === 1 ? "" : "s"} remaining
            </span>
          </p>
        </div>
        <div className="text-right">
          <p className="text-foreground font-mono text-xs font-semibold tabular-nums">
            {usedPct}% used
          </p>
          <p className="text-muted-foreground font-mono text-xs tabular-nums">
            {balance.used} / {total}d
          </p>
        </div>
      </div>

      <div
        role="img"
        aria-label={`${balance.used} of ${total} annual leave days used (${usedPct}%)${
          balance.pending > 0 ? `, plus ${balance.pending} days pending approval` : ""
        }`}
        className="bg-muted flex h-2 w-full overflow-hidden rounded-full"
      >
        <span
          data-segment="used"
          className="bg-primary h-full"
          style={{ width: `${usedWidth}%` }}
        />
        {pendingWidth > 0 && (
          <span
            data-segment="pending"
            className="bg-primary/30 h-full"
            style={{ width: `${pendingWidth}%` }}
          />
        )}
      </div>

      {balance.pending > 0 && (
        <p className="text-muted-foreground text-xs">
          {balance.pending}d pending · already deducted from the remaining balance
        </p>
      )}

      <dl className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <div>
          <dt className="text-muted-foreground text-xs">{balance.year} allowance</dt>
          <dd className="text-foreground mt-0.5 font-mono text-sm font-semibold tabular-nums">
            {balance.allowance} days
          </dd>
        </div>
        <div>
          <dt className="text-muted-foreground text-xs">{balance.year - 1} carry-over</dt>
          <dd className="text-foreground mt-0.5 font-mono text-sm font-semibold tabular-nums">
            +{balance.carry_over} days
          </dd>
        </div>
        <div>
          <dt className="text-muted-foreground text-xs">Used ({balance.year})</dt>
          <dd className="text-foreground mt-0.5 font-mono text-sm font-semibold tabular-nums">
            {balance.used} days
          </dd>
        </div>
        <div>
          <dt className="text-muted-foreground text-xs">Remaining</dt>
          <dd className="text-primary mt-0.5 font-mono text-sm font-semibold tabular-nums">
            {balance.remaining} days
          </dd>
        </div>
      </dl>
    </section>
  );
}
