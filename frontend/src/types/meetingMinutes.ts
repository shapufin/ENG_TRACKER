/** Shared minutes in words, as the server gives them to one kind of reader (`shared_view`). */
export interface SharedMinutes {
  meeting_type: "one_on_one" | "team_meeting";
  date: string;
  /** An employee's copy of a 1-on-1: its tasks and nothing else. */
  tasks_only?: boolean;
  /** Names as they were when the meeting started. */
  header: {
    employee?: string | null;
    team?: string | null;
    clients?: string[];
    manager?: string | null;
    line_manager?: string | null;
    hbpr?: string | null;
    project_manager?: string | null;
  };
  summary: { label: string; value: string }[];
  attendance: { name: string | null; role: string | null; status: string | null }[];
  sections: { key: string; heading: string; bullets: string[] }[];
  action_items: {
    text: string;
    owner: string | null;
    due_date: string | null;
    status: string;
    /** Only in the version for the Project Manager and the HBPR. */
    escalate?: boolean;
    /** Why it was not done, for the readers the server gives it to. */
    reason?: string;
  }[];
}
