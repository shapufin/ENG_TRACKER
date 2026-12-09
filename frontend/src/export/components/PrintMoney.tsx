import { formatPrintMoney, type PrintAmount } from "./printMoneyFormat";

export function PrintMoney({ amount, currency }: { amount: PrintAmount; currency: string }) {
  return <span className="font-mono tabular-nums">{formatPrintMoney(amount, currency)}</span>;
}
