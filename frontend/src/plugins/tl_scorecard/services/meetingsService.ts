import api, { getErrorStatus } from "@/lib/api";
import type { PaginatedResponse } from "@/types";
import type { SquadMeetingRow } from "../types/tlScorecard";
import type {
  ActionItem,
  ConfidentialBlock,
  CreateActionItemPayload,
  DiscardPreview,
  LiveMeeting,
  MeetingOverview,
  MeetingTemplateVersion,
  PublishTemplatePayload,
  SaveConfidentialPayload,
  SaveMeetingPayload,
  SharedMinutesAnswer,
  StartMeetingOptions,
  StartMeetingPayload,
  UnfinishedTasks,
  UpdateActionItemPayload,
  ReviewOutcome,
} from "../types/meetings";
import { listAllPages } from "./tlScorecardService";

const LIVE = "/plugins/tl_scorecard/live-meetings/";
const SQUADS = "/plugins/tl_scorecard/squad-meetings/";
const ITEMS = "/plugins/tl_scorecard/action-items/";
const TEMPLATES = "/plugins/tl_scorecard/meeting-templates/";

/** The row as it is now, from the 409 of a stale save. Null for any other error, a 409 with only a reason included. */
export function staleRow<T>(error: unknown): T | null {
  if (getErrorStatus(error) !== 409) return null;
  return (error as { response: { data?: { current?: T } } }).response.data?.current ?? null;
}

export const meetingsService = {
  /** Opens the meeting already started with the same people that day, if there is one. */
  start: (payload: StartMeetingPayload) =>
    api.post<LiveMeeting>(`${LIVE}start/`, payload).then((r) => r.data),
  startOptions: () => api.get<StartMeetingOptions>(`${LIVE}start-options/`).then((r) => r.data),
  overview: () => api.get<MeetingOverview>(`${LIVE}overview/`).then((r) => r.data),
  /** Shared, earlier and skipped squad meetings, newest first. */
  squadMeetings: (params: { leader: number | null; year: number; page: number }) =>
    api
      .get<PaginatedResponse<SquadMeetingRow>>(SQUADS, { params })
      .then((response) => response.data),
  get: (id: number) => api.get<LiveMeeting>(`${LIVE}${id}/`).then((r) => r.data),
  save: (id: number, payload: SaveMeetingPayload) =>
    api.patch<LiveMeeting>(`${LIVE}${id}/`, payload).then((r) => r.data),
  /** What this meeting found about a carried task. `revision` is the task's. */
  reviewItem: (
    meeting: number,
    item: number,
    payload: { revision: number; outcome: ReviewOutcome; reason: string }
  ) => api.patch<LiveMeeting>(`${LIVE}${meeting}/reviews/${item}/`, payload).then((r) => r.data),
  /** `projectManager` is who the confirmation named: null for nobody, undefined while unknown. */
  share: (id: number, revision: number, projectManager?: number | null) =>
    api
      .post<LiveMeeting>(`${LIVE}${id}/share/`, { revision, expected_reader_id: projectManager })
      .then((r) => r.data),
  sharedMinutes: (id: number) =>
    api.get<SharedMinutesAnswer>(`${LIVE}${id}/minutes/`).then((r) => r.data),
  discardPreview: (id: number) =>
    api.get<DiscardPreview>(`${LIVE}${id}/discard-preview/`).then((r) => r.data),
  discard: async (id: number): Promise<void> => {
    await api.delete(`${LIVE}${id}/`);
  },

  getConfidential: (id: number) =>
    api.get<ConfidentialBlock>(`${LIVE}${id}/confidential/`).then((r) => r.data),
  saveConfidential: (id: number, payload: SaveConfidentialPayload) =>
    api.patch<ConfidentialBlock>(`${LIVE}${id}/confidential/`, payload).then((r) => r.data),

  /** Admins only. */
  listTemplates: () => api.get<MeetingTemplateVersion[]>(TEMPLATES).then((r) => r.data),
  publishTemplate: (payload: PublishTemplatePayload) =>
    api.post<MeetingTemplateVersion>(TEMPLATES, payload).then((r) => r.data),

  /** Every item of the caller, also those whose person or squad is gone. */
  listItems: () => listAllPages<ActionItem>(ITEMS),
  /** `on` is the date of a past meeting; today when left out. */
  unfinishedTasks: (on?: string) =>
    api.get<UnfinishedTasks>(`${ITEMS}unfinished/`, { params: { on } }).then((r) => r.data),
  createItem: (payload: CreateActionItemPayload) =>
    api.post<ActionItem>(ITEMS, payload).then((r) => r.data),
  updateItem: (id: number, payload: UpdateActionItemPayload) =>
    api.patch<ActionItem>(`${ITEMS}${id}/`, payload).then((r) => r.data),
  /** `meeting` is null only when no meeting with this person or squad can be named any more. */
  closeItem: (id: number, revision: number, meeting: number | null) =>
    api.post<ActionItem>(`${ITEMS}${id}/close/`, { revision, meeting }).then((r) => r.data),
  reopenItem: (id: number, revision: number) =>
    api.post<ActionItem>(`${ITEMS}${id}/reopen/`, { revision }).then((r) => r.data),
  /** For a typing mistake; 409 with the reason once a meeting that lists it was shared. */
  deleteItem: async (id: number): Promise<void> => {
    await api.delete(`${ITEMS}${id}/`);
  },
};
