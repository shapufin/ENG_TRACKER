import { pmScorecardService } from "@/services/pmScorecardService";

export async function loadLatestSharedNote(managerId: number, type: "meeting" | "pip") {
  let page = 1;
  for (;;) {
    const result = await pmScorecardService.getRecords({
      line_manager_id: managerId,
      type,
      page,
      page_size: 100,
    });
    const note = result.results.find(
      (record) => record.shared_summary?.trim() || record.pm_note?.trim()
    );
    if (note) return note;
    if (!result.results.length || page * result.page_size >= result.count) return null;
    page += 1;
  }
}
