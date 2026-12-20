import api from "@/lib/api";

/** One side of a pairing as the API returns it. */
export interface PmPerson {
  id: number;
  username: string;
  full_name: string;
}

/** A dated Project Manager ↔ Line Manager pairing (spec 2026-11-23 §3.8). */
export interface PmAssignment {
  id: number;
  line_manager: PmPerson;
  project_manager: PmPerson;
  effective_from: string;
  /** Last day in effect; null = open-ended. */
  effective_to: string | null;
  assigned_by_name: string | null;
  ended_by_name: string | null;
  created_at: string;
}

export interface PmAssignmentPayload {
  line_manager_id: number;
  project_manager_id: number;
  effective_from: string;
}

const BASE = "/users/pm-assignments";

export const pmAssignmentService = {
  async list(): Promise<PmAssignment[]> {
    const { data } = await api.get<PmAssignment[]>(`${BASE}/`);
    return data;
  },

  /** Pair a Line Manager with a Project Manager; an open pairing ends the day before. */
  async create(payload: PmAssignmentPayload): Promise<PmAssignment> {
    const { data } = await api.post<PmAssignment>(`${BASE}/`, payload);
    return data;
  },

  /** Remove a pairing entered by mistake; only one starting today or later. */
  async cancel(id: number): Promise<void> {
    await api.post(`${BASE}/${id}/cancel/`);
  },

  /** Close a pairing on its last day; the row stays as history. */
  async end(id: number, effectiveTo: string): Promise<PmAssignment> {
    const { data } = await api.post<PmAssignment>(`${BASE}/${id}/end/`, {
      effective_to: effectiveTo,
    });
    return data;
  },
};
