import * as React from "react";
import { cva, type VariantProps } from "class-variance-authority";
import { cn } from "@/lib/utils";

const badgeVariants = cva(
  "inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] font-medium whitespace-nowrap transition-colors",
  {
    variants: {
      variant: {
        default: "border-white/12 bg-secondary text-muted-foreground",
        accent: "border-amber-400/30 bg-amber-400/10 text-amber-400",
        success: "border-emerald-400/25 bg-emerald-400/10 text-emerald-400",
        info: "border-blue-400/30 bg-blue-400/10 text-blue-400",
        replay: "border-purple-400/30 bg-purple-400/10 text-purple-300",
        destructive: "border-red-500/30 bg-red-500/10 text-red-300",
        outline: "border-white/15 text-foreground/80",
      },
    },
    defaultVariants: {
      variant: "default",
    },
  },
);

export interface BadgeProps
  extends React.HTMLAttributes<HTMLSpanElement>,
    VariantProps<typeof badgeVariants> {}

function Badge({ className, variant, ...props }: BadgeProps) {
  return <span className={cn(badgeVariants({ variant }), className)} {...props} />;
}

export { Badge, badgeVariants };
