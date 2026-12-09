/** 1:1 compliance: one member is excused, so the due base is team size minus one. */
export function oneOnOneCompliance(members: Array<{ oneOnOneMetThisMonth: boolean }>) {
  const due = Math.max(1, members.length - 1);
  const metFlagged = members.filter((m) => m.oneOnOneMetThisMonth).length;
  const met = Math.min(due, metFlagged);
  return { due, met, pct: (met / due) * 100 };
}
