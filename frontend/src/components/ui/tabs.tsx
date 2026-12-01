import * as React from "react";
import * as TabsPrimitive from "@radix-ui/react-tabs";
import { motion } from "framer-motion";
import { DURATION, EASE, useMotionTransition } from "@/lib/motion";
import { cn } from "@/lib/utils";

interface TabsMotionContextValue {
  value: string | undefined;
  layoutId: string | undefined;
}

const TabsMotionContext = React.createContext<TabsMotionContextValue>({
  value: undefined,
  layoutId: undefined,
});

export interface TabsProps extends React.ComponentPropsWithoutRef<typeof TabsPrimitive.Root> {
  layoutId?: string;
}

const Tabs = React.forwardRef<React.ElementRef<typeof TabsPrimitive.Root>, TabsProps>(
  ({ layoutId, value, defaultValue, onValueChange, ...props }, ref) => {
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
      () => ({ value: activeValue, layoutId }),
      [activeValue, layoutId]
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
>(({ className, ...props }, ref) => (
  <TabsPrimitive.List
    ref={ref}
    className={cn(
      "bg-surface-sunken text-muted-foreground inline-flex items-center justify-center gap-0.5 rounded-[var(--control-radius)] p-0.5",
      className
    )}
    {...props}
  />
));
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
  const hasLayoutPill = Boolean(ctx.layoutId);
  const isActivePill = hasLayoutPill && ctx.value === props.value;

  return (
    <TabsPrimitive.Trigger
      ref={ref}
      className={cn(
        "text-muted-foreground focus-visible:ring-focus data-[state=inactive]:hover:text-foreground data-[state=active]:text-foreground inline-flex h-[var(--control-h-sm)] touch-manipulation items-center justify-center rounded-[calc(var(--control-radius)-2px)] px-3 whitespace-nowrap transition-[background-color,color,box-shadow] duration-150 focus-visible:ring-2 focus-visible:outline-hidden disabled:pointer-events-none disabled:opacity-50 motion-reduce:transition-none",
        hasLayoutPill ? "relative" : "data-[state=active]:bg-card data-[state=active]:shadow-card",
        density === "compact" ? "px-3.5 text-xs font-semibold" : "px-3 text-sm font-medium",
        className
      )}
      {...props}
    >
      {hasLayoutPill && !props.asChild ? (
        <>
          {isActivePill && (
            <motion.span
              layoutId={ctx.layoutId}
              transition={springTransition}
              aria-hidden="true"
              className="bg-card shadow-card absolute inset-0 rounded-[calc(var(--control-radius)-2px)]"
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
