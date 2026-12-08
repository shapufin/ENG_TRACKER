export function formatBusinessDuration(seconds: number | null | undefined): string {
  if (seconds == null) return "—";
  const hours = Math.floor(seconds / 3600);
  const minutes = Math.floor((seconds % 3600) / 60);
  const remainder = seconds % 60;
  return [
    hours ? hours + "h" : "",
    minutes ? minutes + "m" : "",
    remainder || seconds === 0 ? remainder + "s" : "",
  ]
    .filter(Boolean)
    .join(" ");
}
