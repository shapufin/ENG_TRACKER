import * as React from "react";
import * as DialogPrimitive from "@radix-ui/react-dialog";
import { cva, type VariantProps } from "class-variance-authority";
import { X } from "lucide-react";

import { cn } from "@/lib/utils";

const Dialog = DialogPrimitive.Root;

const DialogTrigger = DialogPrimitive.Trigger;

const DialogPortal = DialogPrimitive.Portal;

const DialogClose = DialogPrimitive.Close;

const DialogOverlay = React.forwardRef<
  React.ElementRef<typeof DialogPrimitive.Overlay>,
  React.ComponentPropsWithoutRef<typeof DialogPrimitive.Overlay>
>(({ className, ...props }, ref) => (
  <DialogPrimitive.Overlay
    ref={ref}
    className={cn(
      "bg-overlay data-[state=open]:animate-in data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=open]:fade-in-0 fixed inset-0 z-50 motion-safe:supports-[backdrop-filter]:backdrop-blur-[1px]",
      className
    )}
    {...props}
  />
));
DialogOverlay.displayName = DialogPrimitive.Overlay.displayName;

/**
 * Width scale. Emitted UNPREFIXED on purpose: `cn` is tailwind-merge, and a
 * variant-prefixed class (`sm:max-w-md`) is a different merge group from an
 * unprefixed one, so a prefixed default would not be overridable by callsites.
 * Never pass `max-w-*` to DialogContent — use `size`.
 */
const dialogSizeVariants = cva("", {
  variants: {
    size: {
      sm: "max-w-md", // 448px — confirmations, quick prompts
      md: "max-w-lg", // 512px — standard forms
      lg: "max-w-2xl", // 672px — audits, metric breakdowns, wide forms
      xl: "max-w-4xl", // 896px — multi-step wizards, tabular forms
      full: "max-w-[min(1100px,95vw)]", // command drawers
      panel: "max-w-[min(480px,100vw)]", // record detail side panel (side="right")
      "panel-md": "max-w-[min(540px,100vw)]", // wide record/employee drawer (side="right")
      "panel-lg": "max-w-[min(580px,100vw)]", // ledger/history drawer (side="right")
    },
  },
  defaultVariants: { size: "md" },
});

export type DialogSize = NonNullable<VariantProps<typeof dialogSizeVariants>["size"]>;

/**
 * Placement. "center" (default) is the modal. "right" pins the content to the
 * viewport edge as a full-height side panel (record detail). Both keep the
 * same scroll, padding and close contracts; only position, motion and frame
 * differ, so the two never share an animation class.
 */
const SHARED_MOTION =
  "data-[state=open]:animate-in data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=open]:fade-in-0 duration-200";
const CENTER_FRAME =
  "data-[state=closed]:zoom-out-95 data-[state=open]:zoom-in-95 data-[state=closed]:slide-out-to-left-1/2 data-[state=closed]:slide-out-to-top-[48%] data-[state=open]:slide-in-from-left-1/2 data-[state=open]:slide-in-from-top-[48%] fixed top-[50%] left-[50%] z-50 translate-x-[-50%] translate-y-[-50%] max-h-[calc(100dvh-var(--safe-area-top)-var(--safe-area-bottom)-1rem)] w-[calc(100%-1rem)] sm:max-h-[90vh] sm:w-full rounded-xl border shadow-xl";
const RIGHT_FRAME =
  "data-[state=closed]:slide-out-to-right data-[state=open]:slide-in-from-right fixed inset-y-0 right-0 left-auto top-0 z-50 h-dvh max-h-dvh w-full translate-x-0 translate-y-0 rounded-none border-y-0 border-r-0 border-l shadow-2xl";

/**
 * "bottom": a sheet pinned to the bottom edge below md (thumb reach), the same
 * centred modal as CENTER_FRAME from md up. The `max-md:` utilities are
 * variant-prefixed, so they are separate merge groups and win by media-query
 * order; the enter/exit animation is switched to a slide-up in the same way.
 */
const BOTTOM_FRAME = `${CENTER_FRAME} max-md:inset-x-0 max-md:top-auto max-md:bottom-0 max-md:left-0 max-md:w-full max-md:max-w-none max-md:translate-x-0 max-md:translate-y-0 max-md:rounded-b-none max-md:rounded-t-3xl max-md:border-x-0 max-md:border-b-0 max-md:max-h-[92dvh] max-md:data-[state=open]:slide-in-from-bottom max-md:data-[state=open]:slide-in-from-left-0 max-md:data-[state=open]:zoom-in-100 max-md:data-[state=closed]:slide-out-to-bottom max-md:data-[state=closed]:slide-out-to-left-0 max-md:data-[state=closed]:zoom-out-100`;

interface DialogContentProps extends React.ComponentPropsWithoutRef<
  typeof DialogPrimitive.Content
> {
  size?: DialogSize;
  /** Bakes the scroll contract (flex column + overflow-hidden). Default true. */
  scroll?: boolean;
  /**
   * Bakes the surface padding. Default true. Pass `false` for full-bleed
   * shells — a callsite `p-0` cannot cancel the responsive `sm:p-6`, because
   * prefixed and unprefixed classes are different tailwind-merge groups.
   */
  padded?: boolean;
  /** Hide the built-in close button (for dialogs with a custom header close). */
  hideClose?: boolean;
  /** "center" (default) modal, "right" full-height side panel, or "bottom" phone sheet (centred from md). */
  side?: "center" | "right" | "bottom";
}

/** Header and footer run edge to edge by undoing the content's padding, so they must know it. */
const DialogPadded = React.createContext(false);

const DialogContent = React.forwardRef<
  React.ElementRef<typeof DialogPrimitive.Content>,
  DialogContentProps
>(
  (
    {
      className,
      children,
      size,
      scroll = true,
      padded = true,
      hideClose = false,
      side = "center",
      ...props
    },
    ref
  ) => (
    <DialogPortal>
      <DialogOverlay />
      <DialogPadded.Provider value={padded}>
        <DialogPrimitive.Content
          ref={ref}
          aria-describedby={undefined}
          className={cn(
            // Placement + motion (see CENTER_FRAME / RIGHT_FRAME)
            SHARED_MOTION,
            side === "right" ? RIGHT_FRAME : side === "bottom" ? BOTTOM_FRAME : CENTER_FRAME,
            // Surface
            "bg-popover text-popover-foreground",
            padded &&
              "gap-4 px-4 pt-[calc(1.5rem+var(--safe-area-top))] pb-[calc(1rem+var(--safe-area-bottom))] sm:p-6",
            // Scroll contract. Never emit `overflow-y-*` here: it is a different
            // tailwind-merge group from `overflow-hidden` and both would survive.
            scroll ? "flex flex-col overflow-hidden" : "grid overflow-y-auto sm:overflow-visible",
            dialogSizeVariants({ size }),
            className
          )}
          {...props}
        >
          {children}
          {!hideClose && (
            <DialogPrimitive.Close className="ring-offset-background focus:ring-ring data-[state=open]:bg-accent data-[state=open]:text-muted-foreground absolute top-2 right-2 flex h-11 w-11 items-center justify-center rounded-lg opacity-70 transition-opacity hover:opacity-100 focus:ring-2 focus:ring-offset-2 focus:outline-hidden disabled:pointer-events-none sm:top-4 sm:right-4">
              <X className="h-4 w-4" />
              <span className="sr-only">Close</span>
            </DialogPrimitive.Close>
          )}
        </DialogPrimitive.Content>
      </DialogPadded.Provider>
    </DialogPortal>
  )
);
DialogContent.displayName = DialogPrimitive.Content.displayName;

interface DialogSlotProps extends React.HTMLAttributes<HTMLDivElement> {
  /** Render the divider rule. Off for full-bleed (`p-0`) shells. */
  bordered?: boolean;
}

const DialogHeader = ({ className, bordered = true, ...props }: DialogSlotProps) => {
  const padded = React.useContext(DialogPadded);
  return (
    <div
      className={cn(
        "flex shrink-0 flex-col space-y-1.5 text-left",
        bordered && "border-b pb-4",
        // The right padding keeps the title clear of the close button.
        bordered && padded && "-mx-4 pr-14 pl-4 sm:-mx-6 sm:pr-16 sm:pl-6",
        className
      )}
      {...props}
    />
  );
};
DialogHeader.displayName = "DialogHeader";

/**
 * The scrollable middle region. Keeps header and footer pinned. Use exactly
 * one per dialog — nesting a second scroller creates a double-scrollbar.
 *
 * `tabIndex={-1}`: a click on its text focuses it, so keys scroll it. Not 0,
 * which would take the initial focus from a form's first field.
 */
const TABBABLE =
  'a[href], button:not(:disabled), input:not(:disabled), select:not(:disabled), textarea:not(:disabled), [tabindex]:not([tabindex="-1"])';

const canTakeFocus = (control: HTMLElement) => {
  if (control.tabIndex < 0 || getComputedStyle(control).visibility === "hidden") return false;
  for (let node: HTMLElement | null = control; node; node = node.parentElement) {
    if (node.hidden || getComputedStyle(node).display === "none") return false;
  }
  return true;
};

/**
 * Radix only loops Tab at the dialog's first and last control. A focused body with nothing
 * after it (or, for Shift+Tab, before it) would leave the dialog and be pulled straight back.
 */
const wrapTabFromBody = (event: React.KeyboardEvent<HTMLDivElement>) => {
  const body = event.currentTarget;
  if (event.key !== "Tab" || event.target !== body) return;
  const controls = Array.from(
    body
      .closest('[role="dialog"], [role="alertdialog"]')
      ?.querySelectorAll<HTMLElement>(TABBABLE) ?? []
  ).filter(canTakeFocus);
  const side = event.shiftKey ? Node.DOCUMENT_POSITION_PRECEDING : Node.DOCUMENT_POSITION_FOLLOWING;
  if (controls.some((control) => body.compareDocumentPosition(control) & side)) return;
  const target = controls[event.shiftKey ? controls.length - 1 : 0];
  if (!target) return;
  event.preventDefault();
  target.focus();
};

const DialogBody = ({ className, onKeyDown, ...props }: React.HTMLAttributes<HTMLDivElement>) => (
  <div
    tabIndex={-1}
    onKeyDown={(event) => {
      onKeyDown?.(event);
      wrapTabFromBody(event);
    }}
    className={cn(
      "min-h-0 flex-1 [scrollbar-gutter:stable] space-y-4 overflow-y-auto overscroll-contain px-1 py-4 focus:outline-hidden",
      className
    )}
    {...props}
  />
);
DialogBody.displayName = "DialogBody";

const DialogFooter = ({ className, bordered = true, ...props }: DialogSlotProps) => {
  const padded = React.useContext(DialogPadded);
  return (
    <div
      className={cn(
        "flex shrink-0 flex-row flex-wrap justify-end gap-2 sm:space-x-3 [&>button]:flex-1 sm:[&>button]:flex-none pointer-coarse:[&>button]:min-h-11",
        bordered && "border-t pt-4",
        // The band reaches the dialog's sides and bottom edge.
        bordered &&
          padded &&
          "bg-band -mx-4 -mb-[calc(1rem+var(--safe-area-bottom))] px-4 pt-3 pb-[calc(0.75rem+var(--safe-area-bottom))] sm:-mx-6 sm:-mb-6 sm:px-6 sm:pb-3",
        className
      )}
      {...props}
    />
  );
};
DialogFooter.displayName = "DialogFooter";

const DialogTitle = React.forwardRef<
  React.ElementRef<typeof DialogPrimitive.Title>,
  React.ComponentPropsWithoutRef<typeof DialogPrimitive.Title>
>(({ className, ...props }, ref) => (
  <DialogPrimitive.Title
    ref={ref}
    className={cn("flex items-center gap-2 text-base font-bold tracking-tight", className)}
    {...props}
  />
));
DialogTitle.displayName = DialogPrimitive.Title.displayName;

const DialogDescription = React.forwardRef<
  React.ElementRef<typeof DialogPrimitive.Description>,
  React.ComponentPropsWithoutRef<typeof DialogPrimitive.Description>
>(({ className, ...props }, ref) => (
  <DialogPrimitive.Description
    ref={ref}
    className={cn("text-muted-foreground text-sm", className)}
    {...props}
  />
));
DialogDescription.displayName = DialogPrimitive.Description.displayName;

export {
  Dialog,
  DialogPortal,
  DialogOverlay,
  DialogClose,
  DialogTrigger,
  DialogContent,
  DialogHeader,
  DialogBody,
  DialogFooter,
  DialogTitle,
  DialogDescription,
};
