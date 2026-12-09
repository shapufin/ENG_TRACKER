import { act, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useReportReady } from "./useReportReady";

let frames: Map<number, FrameRequestCallback>;
let requestId: number;
let check: ReturnType<typeof vi.fn>;

function frame() {
  const callbacks = [...frames.values()];
  frames.clear();
  callbacks.forEach((callback) => callback(0));
}

beforeEach(() => {
  frames = new Map();
  requestId = 0;
  check = vi.fn(() => true);
  delete window.__REPORT_READY__;
  delete window.__REPORT_ERROR__;
  vi.stubGlobal("requestAnimationFrame", (callback: FrameRequestCallback) => {
    frames.set(++requestId, callback);
    return requestId;
  });
  vi.stubGlobal("cancelAnimationFrame", (id: number) => frames.delete(id));
  Object.defineProperty(document, "fonts", {
    configurable: true,
    value: { ready: Promise.resolve(), load: vi.fn().mockResolvedValue([{}]), check },
  });
});

afterEach(() => {
  Reflect.deleteProperty(document, "fonts");
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe("useReportReady", () => {
  it("waits for fonts, registered charts and two paint frames", async () => {
    const { result, rerender } = renderHook(({ ready }) => useReportReady(ready), {
      initialProps: { ready: false },
    });
    result.current.register();
    rerender({ ready: true });
    await act(async () => {});
    expect(check).toHaveBeenCalledWith("12px 'Plus Jakarta Sans Variable'");
    expect(check).toHaveBeenCalledWith("12px 'JetBrains Mono'");
    frame();
    frame();
    expect(window.__REPORT_READY__).toBe(false);
    result.current.done();
    frame();
    expect(window.__REPORT_READY__).toBe(false);
    frame();
    expect(window.__REPORT_READY__).toBe(true);
  });

  it("keeps waiting while the browser font set is pending", async () => {
    let resolveFonts!: () => void;
    Object.defineProperty(document.fonts, "ready", {
      value: new Promise<void>((resolve) => {
        resolveFonts = resolve;
      }),
    });
    renderHook(() => useReportReady(true));
    await act(async () => {});
    expect(frames.size).toBe(0);
    await act(async () => resolveFonts());
    frame();
    frame();
    expect(window.__REPORT_READY__).toBe(true);
  });

  it("sets the renderer error and throws if a required font is missing", async () => {
    check.mockReturnValue(false);
    const reactError = vi.spyOn(console, "error").mockImplementation(() => {});
    try {
      await expect(async () => {
        await act(async () => {
          renderHook(() => useReportReady(true));
        });
      }).rejects.toThrow("Required report fonts did not load.");
      expect(window.__REPORT_ERROR__).toBe("Required report fonts did not load.");
      expect(window.__REPORT_READY__).toBe(false);
    } finally {
      reactError.mockRestore();
    }
  });

  it("sets the renderer error and throws after 30 seconds", () => {
    vi.useFakeTimers();
    renderHook(() => useReportReady(false));
    expect(() => act(() => vi.advanceTimersByTime(30_000))).toThrow("Report rendering timed out.");
    expect(window.__REPORT_ERROR__).toBe("Report rendering timed out.");
    expect(window.__REPORT_READY__).toBe(false);
  });
});
