import { PrintCover } from "@/export/components/PrintCover";
import { PrintNote } from "@/export/components/PrintNote";
import type { PrintBodyProps } from "@/export/printBodies";
import "./organigramaPrint.css";

type PrintNode = { name: string; role: string; detail: string; children: PrintNode[] };

type OrganigramaPayload = {
  title: string;
  subject: string;
  source: "live" | "published" | "draft";
  viewer: string;
  generated_at: string;
  total_nodes: number;
  roots: PrintNode[];
};

const SOURCE_NOTE = {
  live: "Live chart, as of generation.",
  published: "Published revision.",
  draft: "Saved draft: may differ from the published chart.",
} as const;

function Branch({ node, depth }: { node: PrintNode; depth: number }) {
  return (
    <li className={depth === 0 ? "org-branch org-root" : "org-branch"}>
      <div className="org-card print-card">
        <strong>{node.name}</strong>
        {node.role && <span>{node.role}</span>}
        {node.detail && <small>{node.detail}</small>}
      </div>
      {node.children.length > 0 && (
        <ul className={depth === 0 ? "org-row" : "org-stack"}>
          {node.children.map((child, index) => (
            <Branch key={`${child.name}|${index}`} node={child} depth={depth + 1} />
          ))}
        </ul>
      )}
    </li>
  );
}

export default function OrganigramaPrint({ payload }: PrintBodyProps) {
  const data = payload as OrganigramaPayload;
  return (
    <>
      <PrintCover
        title={data.title}
        subject={data.subject}
        period={`${data.total_nodes} ${data.total_nodes === 1 ? "node" : "nodes"}`}
        viewer={data.viewer}
        generatedAt={data.generated_at}
        confidentiality={SOURCE_NOTE[data.source]}
      />
      {data.roots.length === 0 ? (
        <PrintNote>
          <p>No people or nodes are visible in this chart.</p>
        </PrintNote>
      ) : (
        <ul className="org-tree" aria-label="Organization chart">
          {data.roots.map((root, index) => (
            <li key={`${root.name}|${index}`} className={index > 0 ? "print-section" : undefined}>
              <ul>
                <Branch node={root} depth={0} />
              </ul>
            </li>
          ))}
        </ul>
      )}
    </>
  );
}
