const generatedDate = new Intl.DateTimeFormat("en-GB", {
  dateStyle: "medium",
  timeStyle: "short",
  timeZone: "Europe/Tirane",
});

export function PrintCover({
  title,
  subject,
  period,
  generatedAt,
  viewer,
  generatedBy,
  confidentiality,
  wordmark = "Engineering Tracker",
}: {
  title: string;
  subject?: string;
  period?: string;
  generatedAt: string;
  viewer?: string;
  generatedBy?: string;
  confidentiality?: string;
  wordmark?: string;
}) {
  return (
    <header className="print-cover">
      <p className="print-wordmark">{wordmark}</p>
      <h1>{title}</h1>
      {subject && <p>{subject}</p>}
      {period && <p>{period}</p>}
      <p className="print-cover-meta">
        Generated <time dateTime={generatedAt}>{generatedDate.format(new Date(generatedAt))}</time>
        {viewer && ` for ${viewer}`}
        {generatedBy && ` by ${generatedBy}`}
      </p>
      {confidentiality && <p className="print-cover-meta">{confidentiality}</p>}
    </header>
  );
}
