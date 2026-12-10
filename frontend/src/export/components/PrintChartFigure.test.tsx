import { act, render } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { ReportReadyContext } from "../useReportReady";
import { PrintChartFigure } from "./PrintChartFigure";

afterEach(() => vi.unstubAllGlobals());

it("stays pending until the chart surface mounts inside its own figure", () => {
  let frame: FrameRequestCallback;
  vi.stubGlobal("requestAnimationFrame", (callback: FrameRequestCallback) => {
    frame = callback;
    return 1;
  });
  vi.stubGlobal("cancelAnimationFrame", vi.fn());
  const report = { register: vi.fn(), done: vi.fn() };
  const tree = (surface: boolean) => (
    <ReportReadyContext.Provider value={report}>
      <svg className="recharts-surface" />
      <PrintChartFigure title="Chart">
        {surface && <svg className="recharts-surface" />}
      </PrintChartFigure>
    </ReportReadyContext.Provider>
  );
  const { rerender, unmount } = render(tree(false));
  expect(report.register).toHaveBeenCalledOnce();
  act(() => frame(performance.now()));
  expect(report.done).not.toHaveBeenCalled();

  rerender(tree(true));
  act(() => frame(performance.now()));
  expect(report.done).toHaveBeenCalledOnce();
  unmount();
  expect(report.done).toHaveBeenCalledOnce();
});

it("releases the registration after a short fallback for empty charts", () => {
  let frame: FrameRequestCallback;
  vi.stubGlobal("requestAnimationFrame", (callback: FrameRequestCallback) => {
    frame = callback;
    return 1;
  });
  vi.stubGlobal("cancelAnimationFrame", vi.fn());
  const report = { register: vi.fn(), done: vi.fn() };
  render(
    <ReportReadyContext.Provider value={report}>
      <PrintChartFigure title="Chart">{null}</PrintChartFigure>
    </ReportReadyContext.Provider>
  );
  act(() => frame(performance.now() + 501));
  expect(report.done).toHaveBeenCalledOnce();
});
