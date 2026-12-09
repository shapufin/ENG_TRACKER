import { createContext, useContext } from "react";

type PrintChartMode =
  | { isPrintMode: false; isAnimationActive: undefined }
  | { isPrintMode: true; width: number; height: number; isAnimationActive: false };

export const PrintChartContext = createContext<PrintChartMode>({
  isPrintMode: false,
  isAnimationActive: undefined,
});

export function usePrintChart() {
  return useContext(PrintChartContext);
}
