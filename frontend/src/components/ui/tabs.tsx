import * as React from "react";
import * as TabsPrimitive from "@radix-ui/react-tabs";
import { motion } from "framer-motion";
import { DURATION, EASE, useMotionTransition } from "@/lib/motion";
import { cn } from "@/lib/utils";

export type TabsVariant = "pill" | "underline";

interface TabsMotionContextValue {
  value: string | undefined;
  layoutId: string | undefined;
  variant: TabsVariant;
}

const TabsMotionContext = React.createContext<TabsMotionContextValue>({
  value: undefined,
  layoutId: undefined,
  variant: "pill",
});

export interface TabsProps extends React.ComponentPropsWithoutRef<typeof TabsPrimitive.Root> {
  layoutId?: string;
  variant?: TabsVariant;
}

const Tabs = React.forwardRef<React.ElementRef<typeof TabsPrimitive.Root>, TabsProps>(
  ({ layoutId, variant = "pill", value, defaultValue, onValueChange, ...props }, ref) => {
    const [uncontrolledValue, setUncontrolledValue] = React.useState(defaultValue);
    const isControlled = value !== undefined;
    const activeValue = isControlled ? value : uncontrolledValue;

    const handleValueChange = React.useCallback(
      (nextValue: string) => {
        if (!isControlled) {
          setUncontrolledValue(nextValue);
        }
        onValueChange?.(nextValue);
      },
      [isControlled, onValueChange]
    );

    const contextValue = React.useMemo(
      () => ({ value: activeValue, layoutId, variant }),
      [activeValue, layoutId, variant]
    );

    return (
      <TabsMotionContext.Provider value={contextValue}>
        <TabsPrimitive.Root
          ref={ref}
          value={value}
          defaultValue={defaultValue}
          onValueChange={handleValueChange}
          {...props}
        />
      </TabsMotionContext.Provider>
    );
  }
);
Tabs.displayName = TabsPrimitive.Root.displayName;

const TabsList = React.forwardRef<
  React.ElementRef<typeof TabsPrimitive.List>,
  React.ComponentPropsWithoutRef<typeof TabsPrimitive.List>
>(({ className, ...props }, ref) => {
  const ctx = React.useContext(TabsMotionContext);
  return (
    <TabsPrimitive.List
      ref={ref}
      className={cn(
        ctx.variant === "underline"
          ? "border-border text-muted-foreground inline-flex h-auto items-center justify-start gap-1 overflow-x-auto rounded-none border-b bg-transparent p-0"
          : "bg-surface-sunken text-muted-foreground inline-flex items-center justify-center gap-0.5 rounded-[var(--control-radius)] p-0.5",
        className
      )}
      {...props}
    />
  );
});
TabsList.displayName = TabsPrimitive.List.displayName;

const TabsTrigger = React.forwardRef<
  React.ElementRef<typeof TabsPrimitive.Trigger>,
  React.ComponentPropsWithoutRef<typeof TabsPrimitive.Trigger> & {
    density?: "default" | "compact";
  }
>(({ className, density = "default", children, ...props }, ref) => {
  const ctx = React.useContext(TabsMotionContext);
  const springTransition = useMotionTransition({
    type: "spring",
    stiffness: 520,
    damping: 38,
  });
  const isUnderline = ctx.variant === "underline";
  const hasLayoutIndicator = Boolean(ctx.layoutId) && !props.asChild;
  const isActiveIndicator = hasLayoutIndicator && ctx.value === props.value;

  return (
    <TabsPrimitive.Trigger
      ref={ref}
      className={cn(
        isUnderline
          ? "text-muted-foreground focus-visible:ring-focus data-[state=inactive]:hover:text-foreground data-[state=active]:text-primary relative -mb-px inline-flex h-9 shrink-0 touch-manipulation items-center justify-center rounded-none bg-transparent px-4 py-2 whitespace-nowrap transition-colors duration-150 focus-visible:ring-2 focus-visible:outline-hidden focus-visible:ring-inset disabled:pointer-events-none disabled:opacity-50 motion-reduce:transition-none"
          : "text-muted-foreground focus-visible:ring-focus data-[state=inactive]:hover:text-foreground data-[state=active]:text-foreground inline-flex h-[var(--control-h-sm)] touch-manipulation items-center justify-center rounded-[calc(var(--control-radius)-2px)] px-3 whitespace-nowrap transition-[background-color,color,box-shadow] duration-150 focus-visible:ring-2 focus-visible:outline-hidden disabled:pointer-events-none disabled:opacity-50 motion-reduce:transition-none",
        isUnderline
          ? !hasLayoutIndicator &&
              "after:bg-primary after:pointer-events-none after:absolute after:inset-x-0 after:bottom-0 after:h-0.5 after:opacity-0 after:transition-opacity after:duration-150 data-[state=active]:after:opacity-100 motion-reduce:after:transition-none"
          : hasLayoutIndicator
            ? "relative"
            : "data-[state=active]:bg-card data-[state=active]:shadow-card",
        isUnderline
          ? density === "compact"
            ? "text-xs font-semibold"
            : "text-sm font-medium"
          : density === "compact"
            ? "px-3.5 text-xs font-semibold"
            : "px-3 text-sm font-medium",
        className
      )}
      {...props}
    >
      {hasLayoutIndicator ? (
        <>
          {isActiveIndicator && (
            <motion.span
              layoutId={ctx.layoutId}
              transition={springTransition}
              aria-hidden="true"
              className={
                isUnderline
                  ? "bg-primary pointer-events-none absolute inset-x-0 bottom-0 h-0.5 rounded-full"
                  : "bg-card shadow-card absolute inset-0 rounded-[calc(var(--control-radius)-2px)]"
              }
            />
          )}
          <span className="relative z-10 inline-flex items-center gap-1.5">{children}</span>
        </>
      ) : (
        children
      )}
    </TabsPrimitive.Trigger>
  );
});
TabsTrigger.displayName = TabsPrimitive.Trigger.displayName;

const TabsContent = React.forwardRef<
  React.ElementRef<typeof TabsPrimitive.Content>,
  React.ComponentPropsWithoutRef<typeof TabsPrimitive.Content>
>(({ className, children, ...props }, ref) => {
  const contentTransition = useMotionTransition({ duration: DURATION.fast, ease: EASE.out });
  return (
    <TabsPrimitive.Content asChild ref={ref} {...props}>
      <motion.div
        className={cn(
          "focus-visible:ring-focus mt-2 focus-visible:ring-2 focus-visible:outline-hidden",
          className
        )}
        initial={{ opacity: 0, y: 3 }}
        animate={{ opacity: 1, y: 0 }}
        transition={contentTransition}
      >
        {children}
      </motion.div>
    </TabsPrimitive.Content>
  );
});
TabsContent.displayName = TabsPrimitive.Content.displayName;

export { Tabs, TabsList, TabsTrigger, TabsContent };
