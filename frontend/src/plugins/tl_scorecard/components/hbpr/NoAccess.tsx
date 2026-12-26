import React from "react";
import { Lock } from "lucide-react";
import { EmptyState } from "@/components/ui/EmptyState";

export const NoAccess: React.FC<{ description?: string }> = ({
  description = "Ask an administrator to grant you the HBPR role.",
}) => (
  <EmptyState
    icon={Lock}
    title="You do not have access to this"
    description={description}
    className="py-8"
  />
);
