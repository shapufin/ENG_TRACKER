import type {
  PerformanceDocument,
  PerformanceMember,
  TicketPriority,
  TicketRecord,
  TicketStatus,
} from '@/src/types/performance';

const STANDARD_DISCOVERED_FIELDS = [
  'Ticket ID',
  'Title',
  'Status',
  'Priority',
  'Category',
  'Assignee',
  'Requester',
  'Created',
  'Resolved',
  'Resolution (h)',
  'SLA',
];

/** Exact 8 team members shown in the Team Performance screenshot */
export const INITIAL_PERFORMANCE_MEMBERS: PerformanceMember[] = [
  {
    id: 'mem-aldair',
    name: 'Aldair Xhelili',
    initials: 'AX',
    handle: '@aldair.xhelili',
    team: 'INFRA_SIAE',
    role: 'Infrastructure Engineer',
    discoveredFields: STANDARD_DISCOVERED_FIELDS,
  },
  {
    id: 'mem-dejan',
    name: 'Dejan Bitri',
    initials: 'DB',
    handle: '@dejan.bitri',
    team: 'INFRA_SIAE',
    role: 'Systems Engineer',
    discoveredFields: STANDARD_DISCOVERED_FIELDS,
  },
  {
    id: 'mem-elton',
    name: 'Elton Ngresi',
    initials: 'EN',
    handle: '@elton.ngresi',
    team: 'BACKUP_TEAM',
    role: 'Backup Specialist',
    discoveredFields: STANDARD_DISCOVERED_FIELDS,
  },
  {
    id: 'mem-enri',
    name: 'Enri Demnushi',
    initials: 'ED',
    handle: '@enri.demnushi',
    team: 'INFRA_MSC',
    role: 'Senior SRE',
    discoveredFields: STANDARD_DISCOVERED_FIELDS,
  },
  {
    id: 'mem-era',
    name: 'Era Saraci',
    initials: 'ES',
    handle: '@era.saraci',
    team: 'ONETEAM',
    role: 'Operations Analyst',
    discoveredFields: STANDARD_DISCOVERED_FIELDS,
  },
  {
    id: 'mem-erland',
    name: 'Erland Abazi',
    initials: 'EA',
    handle: '@erland.abazi',
    team: 'INFRA_PIAGGIO',
    role: 'Platform Engineer',
    discoveredFields: STANDARD_DISCOVERED_FIELDS,
  },
  {
    id: 'mem-gerald',
    name: 'Gerald Mamushi',
    initials: 'GM',
    handle: '@gerald.mamushi',
    team: 'ENGDHUB',
    role: 'Cloud Engineer',
    discoveredFields: STANDARD_DISCOVERED_FIELDS,
  },
  {
    id: 'mem-xhuliana',
    name: 'Xhuliana Sinani',
    initials: 'XS',
    handle: '@xhuliana.sinani',
    team: 'ONETEAM',
    role: 'Service Desk Lead',
    discoveredFields: STANDARD_DISCOVERED_FIELDS,
  },
];

const CATEGORIES = [
  'Infrastructure',
  'Database & Backup',
  'Network & VPN',
  'Access & IAM',
  'Deployment & CI',
];

const REQUESTERS = [
  'Marco Bellini',
  'Giulia Conti',
  'Luca Ferretti',
  'Elena Rossi',
  'Matteo Galli',
  'Sofia Moretti',
  'SIAE NOC',
  'MSC Service Desk',
];

const TITLE_TEMPLATES: Record<string, string[]> = {
  Infrastructure: [
    'Cluster node memory pressure alert on prod-eu-02',
    'Linux kernel security patch & rolling reboot',
    'Disk capacity expansion on analytics volume',
    'Hypervisor host failover verification',
  ],
  'Database & Backup': [
    'Nightly snapshot replication lag on primary DB',
    'PostgreSQL connection pool saturation investigation',
    'Restore drill verification for SIAE archive',
    'Backup retention policy adjustment',
  ],
  'Network & VPN': [
    'Site-to-site IPsec VPN tunnel drop on Milan gateway',
    'TLS certificate renewal for external ingress',
    'Firewall rule provisioning for partner API',
    'DNS latency spike across branch resolvers',
  ],
  'Access & IAM': [
    'Service account key rotation for batch runner',
    'SSO role mapping update for engineering squad',
    'Privileged SSH bastion access request',
    'MFA token reset and audit review',
  ],
  'Deployment & CI': [
    'Container registry image cleanup & GC run',
    'Production Helm release rollback verification',
    'Pipeline runner stuck in pending queue',
    'Staging environment secret sync failure',
  ],
};

// Deterministic pseudo-random helper so data is 100% stable across reloads
function seededNumber(seed: number): number {
  const x = Math.sin(seed * 9301 + 49297) * 233280;
  return x - Math.floor(x);
}

interface MemberProfile {
  baseMonthlyCount: number;
  avgHoursBase: number;
  slaBias: number; // higher = better SLA compliance
  hasDecData: boolean;
}

const MEMBER_PROFILES: Record<string, MemberProfile> = {
  'mem-aldair': { baseMonthlyCount: 22, avgHoursBase: 2.7, slaBias: 0.96, hasDecData: true },
  'mem-dejan': { baseMonthlyCount: 19, avgHoursBase: 3.3, slaBias: 0.93, hasDecData: true },
  'mem-elton': { baseMonthlyCount: 16, avgHoursBase: 3.9, slaBias: 0.91, hasDecData: true },
  'mem-enri': { baseMonthlyCount: 25, avgHoursBase: 2.4, slaBias: 0.97, hasDecData: true },
  'mem-era': { baseMonthlyCount: 18, avgHoursBase: 3.1, slaBias: 0.94, hasDecData: true },
  'mem-erland': { baseMonthlyCount: 15, avgHoursBase: 4.5, slaBias: 0.84, hasDecData: false },
  'mem-gerald': { baseMonthlyCount: 17, avgHoursBase: 3.6, slaBias: 0.89, hasDecData: true },
  'mem-xhuliana': { baseMonthlyCount: 20, avgHoursBase: 2.9, slaBias: 0.95, hasDecData: false },
};

function generateInitialTickets(): TicketRecord[] {
  const all: TicketRecord[] = [];
  let globalSeq = 114200;

  for (let monthNum = 1; monthNum <= 12; monthNum++) {
    const monthKey = `2026-${String(monthNum).padStart(2, '0')}`;
    const isDec = monthNum === 12;

    for (let mIdx = 0; mIdx < INITIAL_PERFORMANCE_MEMBERS.length; mIdx++) {
      const member = INITIAL_PERFORMANCE_MEMBERS[mIdx];
      const profile = MEMBER_PROFILES[member.id];

      // In December 2026 (early month), 6/8 members have imported data; 2 await import
      if (isDec && !profile.hasDecData) continue;

      const seedBase = monthNum * 100 + mIdx * 17;
      const seasonalWave = Math.round(Math.sin(monthNum * 0.7 + mIdx) * 3);
      const count = isDec
        ? Math.max(4, Math.round(profile.baseMonthlyCount * 0.35))
        : Math.max(8, profile.baseMonthlyCount + seasonalWave);

      for (let i = 0; i < count; i++) {
        globalSeq += 1;
        const r1 = seededNumber(seedBase + i * 3 + 1);
        const r2 = seededNumber(seedBase + i * 3 + 2);
        const r3 = seededNumber(seedBase + i * 3 + 3);
        const r4 = seededNumber(seedBase + i * 3 + 4);

        const category = CATEGORIES[Math.floor(r1 * CATEGORIES.length)];
        const titles = TITLE_TEMPLATES[category];
        const title = titles[Math.floor(r2 * titles.length)];

        let priority: TicketPriority = 'medium';
        if (r2 < 0.11) priority = 'critical';
        else if (r2 < 0.36) priority = 'high';
        else if (r2 > 0.78) priority = 'low';

        let status: TicketStatus = 'closed';
        if (isDec && r3 < 0.24) status = 'open';
        else if (!isDec && r3 < 0.05) status = 'open';
        else if (r3 > 0.94) status = 'cancelled';
        else if (r3 > 0.91 && r3 <= 0.94) status = 'other';

        const slaTargetHours =
          priority === 'critical' ? 2 : priority === 'high' ? 4 : priority === 'medium' ? 8 : 16;

        const maxDay = isDec ? 6 : 27;
        const day = 1 + Math.floor(r4 * maxDay);
        const hour = 8 + Math.floor(r1 * 11);
        const minute = Math.floor(r2 * 6) * 10;

        const createdDate = new Date(Date.UTC(2026, monthNum - 1, day, hour, minute));
        const createdAt = `${createdDate.getUTCFullYear()}-${String(
          createdDate.getUTCMonth() + 1
        ).padStart(2, '0')}-${String(createdDate.getUTCDate()).padStart(2, '0')} ${String(
          createdDate.getUTCHours()
        ).padStart(2, '0')}:${String(createdDate.getUTCMinutes()).padStart(2, '0')}`;

        let resolutionHours: number | null = null;
        let resolvedAt: string | null = null;
        let sla: TicketRecord['sla'] = 'pending';

        if (status === 'closed') {
          const isBreach = r3 > profile.slaBias;
          const rawHours = isBreach
            ? slaTargetHours * (1.15 + r1 * 0.9)
            : Math.max(0.4, profile.avgHoursBase * (0.35 + r4 * 1.45));
          const capped = isBreach ? rawHours : Math.min(rawHours, slaTargetHours * 0.95);
          resolutionHours = Math.round(capped * 10) / 10;
          sla = resolutionHours <= slaTargetHours ? 'met' : 'breached';

          const resolvedDate = new Date(createdDate.getTime() + resolutionHours * 3600 * 1000);
          resolvedAt = `${resolvedDate.getUTCFullYear()}-${String(
            resolvedDate.getUTCMonth() + 1
          ).padStart(2, '0')}-${String(resolvedDate.getUTCDate()).padStart(2, '0')} ${String(
            resolvedDate.getUTCHours()
          ).padStart(2, '0')}:${String(resolvedDate.getUTCMinutes()).padStart(2, '0')}`;
        } else if (status === 'cancelled') {
          sla = 'met';
        }

        const requester = REQUESTERS[Math.floor((r1 + r3) * 0.5 * REQUESTERS.length)];

        all.push({
          id: `tkt-${globalSeq}`,
          ticketId: `INC0${globalSeq}`,
          memberId: member.id,
          monthKey,
          title,
          status,
          priority,
          category,
          assignee: member.name,
          requester,
          createdAt,
          resolvedAt,
          resolutionHours,
          slaTargetHours,
          sla,
        });
      }
    }
  }

  return all.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

export const INITIAL_TICKET_RECORDS: TicketRecord[] = generateInitialTickets();

export const INITIAL_PERFORMANCE_DOCUMENTS: PerformanceDocument[] = [
  {
    id: 'doc-nov-team',
    memberId: null,
    monthKey: '2026-11',
    fileName: 'team-performance-2026-11-summary.csv',
    fileType: 'csv',
    sizeLabel: '148 KB',
    rowCount: 152,
    uploadedBy: 'Andrea Negro',
    uploadedAt: '01/12/2026 09:12',
  },
  {
    id: 'doc-nov-sla',
    memberId: null,
    monthKey: '2026-11',
    fileName: 'sla-compliance-audit-nov-2026.pdf',
    fileType: 'pdf',
    sizeLabel: '412 KB',
    rowCount: 8,
    uploadedBy: 'Andrea Negro',
    uploadedAt: '01/12/2026 09:40',
  },
  {
    id: 'doc-nov-aldair',
    memberId: 'mem-aldair',
    monthKey: '2026-11',
    fileName: 'servicenow-export-aldair-2026-11.csv',
    fileType: 'csv',
    sizeLabel: '24 KB',
    rowCount: 24,
    uploadedBy: 'Andrea Negro',
    uploadedAt: '01/12/2026 08:50',
  },
  {
    id: 'doc-dec-aldair',
    memberId: 'mem-aldair',
    monthKey: '2026-12',
    fileName: 'servicenow-export-aldair-2026-12-w1.csv',
    fileType: 'csv',
    sizeLabel: '11 KB',
    rowCount: 8,
    uploadedBy: 'Aldair Xhelili',
    uploadedAt: '06/12/2026 16:05',
  },
  {
    id: 'doc-nov-enri',
    memberId: 'mem-enri',
    monthKey: '2026-11',
    fileName: 'servicenow-export-enri-2026-11.csv',
    fileType: 'csv',
    sizeLabel: '29 KB',
    rowCount: 27,
    uploadedBy: 'Andrea Negro',
    uploadedAt: '01/12/2026 08:52',
  },
  {
    id: 'doc-oct-team',
    memberId: null,
    monthKey: '2026-10',
    fileName: 'team-performance-2026-10-summary.csv',
    fileType: 'csv',
    sizeLabel: '141 KB',
    rowCount: 146,
    uploadedBy: 'Andrea Negro',
    uploadedAt: '02/11/2026 10:15',
  },
];

/** Helper to synthesize an imported batch when clicking "Import for member" */
export function buildSampleImportBatch(
  member: PerformanceMember,
  monthKey: string,
  batchSize = 6
): { tickets: TicketRecord[]; doc: PerformanceDocument } {
  const tickets: TicketRecord[] = [];
  const baseSeq = Math.floor(125000 + Math.random() * 40000);
  const [yearStr, monStr] = monthKey.split('-');

  for (let i = 0; i < batchSize; i++) {
    const category = CATEGORIES[i % CATEGORIES.length];
    const titles = TITLE_TEMPLATES[category];
    const priority: TicketPriority =
      i === 0 ? 'critical' : i < 3 ? 'high' : i < 5 ? 'medium' : 'low';
    const status: TicketStatus = i === batchSize - 1 ? 'open' : 'closed';
    const slaTargetHours =
      priority === 'critical' ? 2 : priority === 'high' ? 4 : priority === 'medium' ? 8 : 16;
    const resolutionHours =
      status === 'closed'
        ? Math.round((0.8 + (i % 4) * 0.85) * 10) / 10
        : null;
    const day = String(Math.min(26, 2 + i * 2)).padStart(2, '0');
    const createdAt = `${yearStr}-${monStr}-${day} 09:30`;
    const resolvedAt =
      status === 'closed' ? `${yearStr}-${monStr}-${day} ${String(10 + i).padStart(2, '0')}:45` : null;

    tickets.push({
      id: `tkt-imp-${baseSeq + i}`,
      ticketId: `INC0${baseSeq + i}`,
      memberId: member.id,
      monthKey,
      title: titles[i % titles.length],
      status,
      priority,
      category,
      assignee: member.name,
      requester: REQUESTERS[i % REQUESTERS.length],
      createdAt,
      resolvedAt,
      resolutionHours,
      slaTargetHours,
      sla:
        status === 'closed' && resolutionHours !== null
          ? resolutionHours <= slaTargetHours
            ? 'met'
            : 'breached'
          : 'pending',
    });
  }

  const doc: PerformanceDocument = {
    id: `doc-imp-${Date.now()}`,
    memberId: member.id,
    monthKey,
    fileName: `imported-${member.handle.replace('@', '')}-${monthKey}.csv`,
    fileType: 'csv',
    sizeLabel: `${Math.max(8, batchSize * 2)} KB`,
    rowCount: batchSize,
    uploadedBy: 'You (Team Lead)',
    uploadedAt: '07/12/2026 09:15',
  };

  return { tickets, doc };
}
