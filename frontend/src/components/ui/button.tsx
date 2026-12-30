import * as React from "react";
import { Slot } from "@radix-ui/react-slot";
import { cva, type VariantProps } from "class-variance-authority";
import { cn } from "@/lib/utils";

const buttonVariants = cva(
  "inline-flex items-center justify-center whitespace-nowrap rounded-[var(--control-radius)] text-sm font-medium ring-offset-background transition-[color,background-color,border-color,box-shadow,transform,opacity] duration-150 cursor-pointer touch-manipulation focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-1 active:scale-[0.98] motion-reduce:transition-none motion-reduce:active:scale-100 disabled:pointer-events-none disabled:opacity-50 aria-disabled:cursor-not-allowed aria-disabled:opacity-50 aria-disabled:active:scale-100",
  {
    variants: {
      variant: {
        default: "bg-primary text-primary-foreground shadow-xs hover:bg-primary-hover",
        destructive: "bg-destructive text-destructive-foreground shadow-xs hover:bg-destructive/90",
        outline:
          "border border-control-edge bg-card text-foreground shadow-2xs hover:bg-accent/80 hover:border-control-edge-hover hover:text-accent-foreground",
        secondary:
          "border border-border bg-secondary/70 text-secondary-foreground shadow-2xs hover:bg-secondary hover:border-border-focus",
        ghost: "hover:bg-accent/70 hover:text-foreground",
        link: "text-primary underline-offset-4 hover:text-primary-hover hover:underline",
        /** Tinted inline approval/rejection actions backed by semantic tone tokens. */
        approve:
          "border border-tone-success-border bg-tone-success-surface text-tone-success-text shadow-2xs hover:bg-tone-success-border",
        reject:
          "border border-tone-danger-border bg-tone-danger-surface text-tone-danger-text shadow-2xs hover:bg-tone-danger-border/60",
        /** Opt-in hero CTA. Use once per surface — page header or modal submit. */
        gradient:
          "bg-linear-to-r from-primary to-primary-hover text-primary-foreground shadow-lg shadow-primary/25 hover:brightness-110",
      },
      size: {
        default: "h-9 px-3.5 py-2",
        sm: "h-8 rounded-[var(--control-radius)] px-3 text-xs",
        xs: "h-7 gap-1 rounded-[var(--control-radius)] px-2.5 text-xs",
        lg: "h-10 rounded-[var(--control-radius)] px-6",
        icon: "h-8 w-8",
        // Token-backed heights so a toolbar's buttons align with its fields (controlSurface.ts).
        "control-sm": "h-[var(--control-h-sm)] rounded-[var(--control-radius)] px-3 text-xs",
        control: "h-[var(--control-h)] rounded-[var(--control-radius)] px-4 text-xs",
        "control-lg": "h-[var(--control-h-lg)] rounded-[var(--control-radius)] px-5 text-xs",
        "control-icon-sm":
          "h-[var(--control-h-sm)] w-[var(--control-h-sm)] rounded-[var(--control-radius)] p-0",
        "control-xs":
          "h-[var(--control-h-xs)] gap-1 rounded-[var(--control-radius)] px-2.5 text-xs",
        "control-icon-xs":
          "h-[var(--control-h-xs)] w-[var(--control-h-xs)] rounded-[var(--control-radius)] p-0",
      },
    },
    defaultVariants: {
      variant: "default",
      size: "default",
    },
  }
);

interface ButtonProps
  extends React.ButtonHTMLAttributes<HTMLButtonElement>, VariantProps<typeof buttonVariants> {
  asChild?: boolean;
}

const Button = React.forwardRef<HTMLButtonElement, ButtonProps>(
  ({ className, variant, size, asChild = false, ...props }, ref) => {
    const Comp = asChild ? Slot : "button";
    return (
      <Comp className={cn(buttonVariants({ variant, size, className }))} ref={ref} {...props} />
    );
  }
);
Button.displayName = "Button";

export { Button };
