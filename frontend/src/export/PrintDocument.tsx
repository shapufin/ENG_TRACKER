import { MotionConfig } from "framer-motion";
import { useLayoutEffect, type ReactNode } from "react";
import { ReportReadyContext, useReportReady } from "./useReportReady";

export function PrintDocument({
  children,
  ready = true,
  landscape = false,
}: {
  children: ReactNode;
  ready?: boolean;
  landscape?: boolean;
}) {
  const reportReady = useReportReady(ready);

  useLayoutEffect(() => {
    const { classList } = document.documentElement;
    const wasDark = classList.contains("dark");
    classList.remove("dark");
    return () => {
      if (wasDark) classList.add("dark");
    };
  }, []);

  return (
    <MotionConfig reducedMotion="always" transition={{ duration: 0 }}>
      <ReportReadyContext.Provider value={reportReady}>
        <main className={landscape ? "print-doc print-landscape font-sans" : "print-doc font-sans"}>
          {children}
        </main>
      </ReportReadyContext.Provider>
    </MotionConfig>
  );
}
