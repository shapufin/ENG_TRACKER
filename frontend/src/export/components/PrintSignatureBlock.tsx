export function PrintSignatureBlock({
  signatories,
}: {
  signatories: readonly { role: string; name?: string }[];
}) {
  return (
    <dl className="print-signatures print-card">
      {signatories.map(({ role, name }) => (
        <div key={role}>
          <dt>{role}</dt>
          <dd className="print-signature-line">{name}</dd>
        </div>
      ))}
    </dl>
  );
}
