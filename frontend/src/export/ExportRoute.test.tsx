import { StrictMode } from "react";
import { act, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { afterEach, expect, it, vi } from "vitest";
import { ExportRoute } from "./ExportRoute";
import { ReportErrorBoundary } from "./ReportErrorBoundary";

vi.mock("./printBodies", () => ({
  corePrintBodies: {
    summary: { Body: ({ payload }: { payload: { title: string } }) => <h1>{payload.title}</h1> },
  },
  pluginPrintBodies: { team: { plugin: "engagement", component: "TeamPrint", landscape: true } },
}));
vi.mock("@/plugins", () => ({
  getPluginComponent: (plugin: string, component: string) =>
    plugin === "engagement" && component === "TeamPrint" ? () => <h1>Plugin report</h1> : null,
}));

afterEach(() => {
  vi.unstubAllGlobals();
  Reflect.deleteProperty(document, "fonts");
});

function renderRoute(route: string) {
  return render(
    <StrictMode>
      <MemoryRouter initialEntries={[route]}>
        <Routes>
          <Route
            path="/export/:route"
            element={
              <ReportErrorBoundary>
                <ExportRoute />
              </ReportErrorBoundary>
            }
          />
        </Routes>
      </MemoryRouter>
    </StrictMode>,
    { onCaughtError: () => {} }
  );
}

function mockFonts() {
  Object.defineProperty(document, "fonts", {
    configurable: true,
    value: { ready: Promise.resolve(), load: vi.fn().mockResolvedValue([{}]), check: () => true },
  });
}

it("spends a ticket only once in StrictMode and renders the core payload", async () => {
  mockFonts();
  let respond!: (response: Response) => void;
  const fetchData = vi.fn(
    () =>
      new Promise<Response>((resolve) => {
        respond = resolve;
      })
  );
  vi.stubGlobal("fetch", fetchData);
  renderRoute("/export/summary?token=one%2Btwo");

  expect(fetchData).toHaveBeenCalledTimes(1);
  expect(fetchData).toHaveBeenCalledWith(
    "/api/exports/data/?token=one%2Btwo",
    expect.objectContaining({
      credentials: "omit",
      cache: "no-store",
      referrerPolicy: "no-referrer",
    })
  );
  await act(async () => respond(Response.json({ title: "Core report" })));
  expect(await screen.findByRole("heading", { name: "Core report" })).toBeVisible();
  await waitFor(() => expect(window.__REPORT_READY__).toBe(true));
  expect(fetchData).toHaveBeenCalledTimes(1);
});

it("resolves a plugin report through the static plugin component registry", async () => {
  mockFonts();
  vi.stubGlobal("fetch", vi.fn().mockResolvedValue(Response.json({})));
  renderRoute("/export/team?token=plugin");
  expect(await screen.findByRole("heading", { name: "Plugin report" })).toBeVisible();
  expect(screen.getByRole("main")).toHaveClass("print-landscape");
});

it("signals a failed data request without retrying the ticket", async () => {
  const fetchData = vi.fn().mockResolvedValue(Response.json({}, { status: 503 }));
  vi.stubGlobal("fetch", fetchData);
  const { container } = renderRoute("/export/summary?token=unavailable");
  await waitFor(() => expect(window.__REPORT_ERROR__).toBe("Report data could not be loaded."));

  expect(fetchData).toHaveBeenCalledTimes(1);
  expect(container).toBeEmptyDOMElement();
  expect(window.__REPORT_READY__).toBe(false);
});

it("signals an invalid route without making a ticket request", () => {
  const fetchData = vi.fn();
  vi.stubGlobal("fetch", fetchData);
  const { container } = renderRoute("/export/unknown?token=unspent");
  expect(container).toBeEmptyDOMElement();
  expect(fetchData).not.toHaveBeenCalled();
  expect(window.__REPORT_ERROR__).toBe("Report type is unavailable.");
});
