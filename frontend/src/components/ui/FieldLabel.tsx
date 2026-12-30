import * as React from "react";
import { cn } from "@/lib/utils";
import { Label, RequiredMark } from "./label";

interface FieldLabelProps extends React.LabelHTMLAttributes<HTMLLabelElement> {
  required?: boolean;
  /** Trailing hint, right-aligned when the label fills its row. */
  hint?: React.ReactNode;
}

/**
 * Sentence-case micro-label. The standard label for form fields, metric
 * captions and section captions. Renders a `<label>` so `htmlFor` keeps the
 * accessible-name association intact.
 */
export const FieldLabel = ({
  className,
  children,
  required = false,
  hint,
  ...props
}: FieldLabelProps) => (
  <Label
    className={cn("text-muted-foreground flex items-center gap-1.5 font-semibold", className)}
    {...props}
  >
    <span>{children}</span>
    {required && <RequiredMark />}
    {hint && <span className="ml-auto font-normal">{hint}</span>}
  </Label>
);
