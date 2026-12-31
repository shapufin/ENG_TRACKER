import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router-dom";
import { toast } from "sonner";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { meetingsService } from "../services/meetingsService";
import type { MeetingTemplateVersion, PublishTemplatePayload } from "../types/meetings";
import { MeetingTemplatesPage } from "./MeetingTemplatesPage";

vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
vi.mock("@/hooks/useAuth", () => ({ useAuth: () => ({ user: { id: 1 } }) }));

const ORIGINAL = {
  sections: [
    { key: "workload", heading: "Workload", hint: "Hint one" },
    { key: "growth", heading: "Growth", hint: "Hint two" },
  ],
  guide: { core: ["Core one?", "Core two?"], odd: ["Odd?"], even: ["Even?"] },
};
const SQUAD = {
  sections: [
    { key: "priorities", heading: "Priorities", hint: "Now" },
    { key: "topic_knowledge", heading: "Rotating Topic", hint: "Share" },
  ],
  guide: null,
};
let rows: MeetingTemplateVersion[];
const publish = () => vi.mocked(meetingsService.publishTemplate);

const open = async () => {
  render(
    <QueryClientProvider
      client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}
    >
      <MemoryRouter>
        <MeetingTemplatesPage />
      </MemoryRouter>
    </QueryClientProvider>
  );
  await screen.findAllByLabelText("Heading");
};
const heading = (at = 0) => screen.getAllByLabelText("Heading")[at];
const type = (element: HTMLElement, value: string) =>
  fireEvent.change(element, { target: { value } });
const button = (name: string | RegExp) => screen.getByRole("button", { name });
const confirm = async () => {
  fireEvent.click(button("Publish"));
  const dialog = await screen.findByRole("dialog");
  await act(
    async () => void fireEvent.click(within(dialog).getByRole("button", { name: "Publish" }))
  );
  return dialog;
};

beforeEach(() => {
  vi.restoreAllMocks();
  const never = { version: 0, published_at: null, published_by: null };
  rows = [
    { meeting_type: "one_on_one", ...never, texts: ORIGINAL, original: ORIGINAL },
    { meeting_type: "team_meeting", ...never, texts: SQUAD, original: SQUAD },
  ];
  vi.spyOn(meetingsService, "listTemplates").mockImplementation(async () => rows);
  vi.spyOn(meetingsService, "publishTemplate").mockImplementation(
    async ({ meeting_type, version, ...texts }: PublishTemplatePayload) => {
      const next = {
        ...rows.find((row) => row.meeting_type === meeting_type)!,
        version: version + 1,
        published_at: "2026-12-25T10:00:00Z",
        published_by: "Ada Admin",
        texts,
      };
      rows = rows.map((row) => (row.meeting_type === meeting_type ? next : row));
      return next;
    }
  );
});

describe("MeetingTemplatesPage", () => {
  it("previews what is typed and publishes every text of the template", async () => {
    await open();
    expect(screen.getByText(/original wording/i)).toBeInTheDocument();
    expect(button("Publish")).toBeDisabled();
    type(heading(), "Load and calls");
    type(screen.getByLabelText("Every month"), "- New question?\n\nSecond?");
    const preview = screen.getByRole("region", { name: "Preview" });
    expect(within(preview).getByText("Load and calls")).toBeInTheDocument();
    expect(within(preview).getByText("New question?")).toBeInTheDocument();
    await confirm();
    expect(publish()).toHaveBeenCalledWith({
      meeting_type: "one_on_one",
      version: 0,
      sections: [{ ...ORIGINAL.sections[0], heading: "Load and calls" }, ORIGINAL.sections[1]],
      guide: { ...ORIGINAL.guide, core: ["New question?", "Second?"] },
    });
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    expect(toast.success).toHaveBeenCalled();
    expect(await screen.findByText(/version 1.*Ada Admin/i)).toBeInTheDocument();
    expect(button("Publish")).toBeDisabled();
  });

  it("restores the original as one more version", async () => {
    rows[0] = {
      ...rows[0],
      version: 4,
      published_at: "2026-12-20T10:00:00Z",
      texts: {
        ...ORIGINAL,
        sections: [{ ...ORIGINAL.sections[0], heading: "Mine" }, ORIGINAL.sections[1]],
      },
    };
    await open();
    expect(heading()).toHaveValue("Mine");
    fireEvent.click(button("Restore the original"));
    expect(heading()).toHaveValue("Workload");
    expect(button("Restore the original")).toBeDisabled();
    await confirm();
    expect(publish()).toHaveBeenCalledWith({ meeting_type: "one_on_one", version: 4, ...ORIGINAL });
  });

  it("says what does not fit and does not publish it", async () => {
    await open();
    type(heading(), "  ");
    expect(heading()).toBeInvalid();
    expect(screen.getByRole("alert")).toHaveTextContent("needs a heading");
    expect(button("Publish")).toBeDisabled();
    type(heading(), "x".repeat(81));
    expect(screen.getByRole("alert")).toHaveTextContent("80");
    type(heading(), "Fine");
    type(screen.getAllByLabelText("Hint")[0], "x".repeat(201));
    expect(screen.getByRole("alert")).toHaveTextContent("200");
    type(screen.getAllByLabelText("Hint")[0], "");
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    type(screen.getByLabelText("Odd months"), Array(9).fill("Why?").join("\n"));
    expect(screen.getByRole("alert")).toHaveTextContent("8");
    type(screen.getByLabelText("Odd months"), "x".repeat(301));
    expect(screen.getByRole("alert")).toHaveTextContent("300");
    expect(button("Publish")).toBeDisabled();
  });

  it("keeps the words and the dialog when somebody else published meanwhile", async () => {
    await open();
    type(heading(), "Mine");
    const theirs = {
      ...rows[0],
      version: 1,
      texts: {
        ...ORIGINAL,
        sections: [{ ...ORIGINAL.sections[0], heading: "Theirs" }, ORIGINAL.sections[1]],
      },
    };
    publish().mockRejectedValueOnce({
      response: {
        status: 409,
        data: { detail: "Somebody else published new wording meanwhile.", current: theirs },
      },
    });
    const dialog = await confirm();
    expect(await within(dialog).findByRole("alert")).toHaveTextContent("Somebody else published");
    fireEvent.click(within(dialog).getByRole("button", { name: "Cancel" }));
    expect(heading()).toHaveValue("Mine");
    fireEvent.click(button("Discard changes"));
    expect(heading()).toHaveValue("Theirs");
  });

  it("shows a failure in the dialog, which stays open", async () => {
    await open();
    type(heading(), "Mine");
    publish().mockRejectedValueOnce(new Error("offline"));
    const dialog = await confirm();
    expect(await within(dialog).findByRole("alert")).toBeInTheDocument();
    expect(toast.success).not.toHaveBeenCalled();
  });

  it("keeps the draft of one template while the other is open", async () => {
    await open();
    type(heading(), "Half done");
    fireEvent.click(button("Squad meeting"));
    expect(heading()).toHaveValue("Priorities");
    // Retired from the form, so there is nothing to word; it is still sent with a publish.
    expect(screen.queryByDisplayValue("Rotating Topic")).toBeNull();
    expect(screen.queryByLabelText("Every month")).not.toBeInTheDocument();
    fireEvent.click(button("1-on-1"));
    expect(heading()).toHaveValue("Half done");
  });

  it("offers a retry when the wording cannot be loaded", async () => {
    vi.mocked(meetingsService.listTemplates).mockRejectedValueOnce(new Error("no"));
    render(
      <QueryClientProvider
        client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}
      >
        <MemoryRouter>
          <MeetingTemplatesPage />
        </MemoryRouter>
      </QueryClientProvider>
    );
    fireEvent.click(await screen.findByRole("button", { name: /try again|retry/i }));
    expect(await screen.findAllByLabelText("Heading")).toHaveLength(2);
  });
});
