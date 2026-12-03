import React from "react";
import { PageShell } from "@/components/layout/PageShell";
import { PersonalYearExport } from "./dashboard/components/PersonalYearExport";

export const PersonalYearExportPage: React.FC = () => (
  <PageShell
    title="My annual records"
    subtitle="Choose a reporting year and download your personal records and metrics."
  >
    <div className="mx-auto w-full max-w-5xl">
      <PersonalYearExport />
    </div>
  </PageShell>
);
