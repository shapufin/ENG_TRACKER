import * as React from "react";
import * as LabelPrimitive from "@radix-ui/react-label";
import { cva, type VariantProps } from "class-variance-authority";

import { cn } from "@/lib/utils";

const labelVariants = cva(
  "leading-none peer-disabled:cursor-not-allowed peer-disabled:opacity-70",
  {
    variants: {
      // Pages pick a variant; they never put a size class on a label (RAW-LABEL audit).
      variant: {
        default: "text-xs font-medium",
        /** A label that is also the title of its section. */
        heading: "text-sm font-bold",
      },
    },
    defaultVariants: { variant: "default" },
  }
);

/** The one required-field marker. Hidden from the accessible name: the input carries `required`. */
export const RequiredMark = () => (
  <span aria-hidden="true" className="text-tone-danger-text ml-0.5">
    *
  </span>
);

const Label = React.forwardRef<
  React.ElementRef<typeof LabelPrimitive.Root>,
  React.ComponentPropsWithoutRef<typeof LabelPrimitive.Root> &
    VariantProps<typeof labelVariants> & { required?: boolean }
>(({ className, variant, required = false, children, ...props }, ref) => (
  <LabelPrimitive.Root ref={ref} className={cn(labelVariants({ variant }), className)} {...props}>
    {children}
    {required && <RequiredMark />}
  </LabelPrimitive.Root>
));
Label.displayName = LabelPrimitive.Root.displayName;

export { Label };
