export type PrintAmount = number | bigint | `${number}`;

const decimals = {
  useGrouping: true,
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
} as const;

export const formatPrintAmount = (amount: PrintAmount) =>
  new Intl.NumberFormat("sq-AL", decimals).format(amount);

export function formatPrintMoney(amount: PrintAmount, currency: string) {
  return new Intl.NumberFormat("sq-AL", {
    style: "currency",
    currency,
    currencyDisplay: "code",
    ...decimals,
  }).format(amount);
}
