import { useContext, useEffect, useId, useRef, type ReactNode } from "react";
import { PrintChartContext } from "@/components/charts/printMode";
import { ReportReadyContext } from "../useReportReady";

export function PrintChartFigure({
  title,
  subtitle,
  children,
  width = 640,
  height = 260,
}: {
  title: string;
  subtitle?: string;
  children: ReactNode;
  width?: number;
  height?: number;
}) {
  const report = useContext(ReportReadyContext);
  const captionId = useId();
  const figureRef = useRef<HTMLElement>(null);

  useEffect(() => {
    if (!report) return;
    report.register();
    const markDone = report.done;
    let completed = false;
    const deadline = performance.now() + 500;
    let id = requestAnimationFrame(checkSurface);
    function checkSurface(now: number) {
      if (!figureRef.current?.querySelector(".recharts-surface") && now < deadline) {
        id = requestAnimationFrame(checkSurface);
        return;
      }
      completed = true;
      markDone();
    }
    return () => {
      cancelAnimationFrame(id);
      if (!completed) markDone();
    };
  }, [report, width, height]);

  return (
    <figure ref={figureRef} className="print-figure" aria-labelledby={captionId}>
      <figcaption id={captionId}>
        <h2>{title}</h2>
        {subtitle && <p>{subtitle}</p>}
      </figcaption>
      <PrintChartContext.Provider
        value={{ isPrintMode: true, width, height, isAnimationActive: false }}
      >
        {children}
      </PrintChartContext.Provider>
    </figure>
  );
}
