import type { CSSProperties } from "react";
import { Toaster as Sonner } from "sonner";
import { useTheme } from "@/hooks/useTheme";

// Clears the mobile bottom nav and the floating bulk bar, both published as CSS variables.
const clearance = {
  bottom: "calc(var(--toast-nav-h, var(--bottom-nav-h, var(--safe-area-bottom))) + var(--bulk-bar-h, 0px) + 1rem)",
};

const surface = {
  "--normal-bg": "hsl(var(--popover))",
  "--normal-text": "hsl(var(--popover-foreground))",
  "--normal-border": "hsl(var(--border))",
} as CSSProperties;

export function Toaster() {
  const { resolved } = useTheme();
  return (
    <Sonner
      position="bottom-right"
      closeButton
      theme={resolved}
      offset={clearance}
      mobileOffset={clearance}
      style={surface}
      toastOptions={{
        classNames: {
          toast: "shadow-lg!",
          description: "text-muted-foreground!",
          success: "[&_[data-icon]]:text-tone-success-text",
          error: "[&_[data-icon]]:text-tone-danger-text",
          warning: "[&_[data-icon]]:text-tone-warning-text",
          info: "[&_[data-icon]]:text-tone-info-text",
          // 20px circle, 44px hit area.
          closeButton: "pointer-coarse:after:absolute pointer-coarse:after:-inset-3",
        },
      }}
    />
  );
}
