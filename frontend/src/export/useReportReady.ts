import { createContext, useEffect, useRef, useState } from "react";

declare global {
  interface Window {
    __REPORT_READY__?: boolean;
    __REPORT_ERROR__?: string;
  }
}

type ReportReady = { register: () => void; done: () => void };

export const ReportReadyContext = createContext<ReportReady | null>(null);

export class ReportRenderError extends Error {}

export function failReport(message: string): never {
  window.__REPORT_READY__ = false;
  window.__REPORT_ERROR__ = message;
  throw new ReportRenderError(message);
}

const FONT_CHECKS = ["12px 'Plus Jakarta Sans Variable'", "12px 'JetBrains Mono'"];
const REPORT_TIMEOUT = 30_000;

async function checkReportFonts() {
  // Explicitly load both faces even when the report contains no figures.
  // FontFaceSet.check alone can return true for a font that was never declared.
  const faces = await Promise.all(FONT_CHECKS.map((font) => document.fonts.load(font)));
  await document.fonts.ready;
  return FONT_CHECKS.every((font, index) => faces[index].length > 0 && document.fonts.check(font));
}

export function useReportReady(ready: boolean): ReportReady {
  const charts = useRef({ pending: 0, revision: 0 });
  const [error, setError] = useState<string | null>(null);
  const [context] = useState<ReportReady>(() => ({
    register() {
      charts.current.pending++;
      charts.current.revision++;
    },
    done() {
      charts.current.pending--;
      charts.current.revision++;
    },
  }));

  useEffect(() => {
    window.__REPORT_READY__ = false;
    delete window.__REPORT_ERROR__;
    const watchdog = window.setTimeout(() => {
      if (!window.__REPORT_READY__) setError("Report rendering timed out.");
    }, REPORT_TIMEOUT);
    return () => {
      window.clearTimeout(watchdog);
      window.__REPORT_READY__ = false;
    };
  }, []);

  useEffect(() => {
    if (!ready) return;
    let cancelled = false;
    let frameId = 0;
    let settledRevision: number | undefined;

    function checkFrame() {
      const { pending, revision } = charts.current;
      if (pending === 0 && revision === settledRevision) {
        window.__REPORT_READY__ = true;
        return;
      }
      settledRevision = pending === 0 ? revision : undefined;
      frameId = requestAnimationFrame(checkFrame);
    }

    void checkReportFonts().then(
      (loaded) => {
        if (cancelled) return;
        if (loaded) frameId = requestAnimationFrame(checkFrame);
        else setError("Required report fonts did not load.");
      },
      () => {
        if (!cancelled) setError("Required report fonts did not load.");
      }
    );

    return () => {
      cancelled = true;
      cancelAnimationFrame(frameId);
    };
  }, [ready]);

  if (error) failReport(error);
  return context;
}
