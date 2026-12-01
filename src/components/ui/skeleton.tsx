import * as React from "react";
import { cn } from "@/lib/utils";

/** Placeholder animado para estados de carregamento. */
export function Skeleton({ className, ...props }: React.HTMLAttributes<HTMLDivElement>) {
  return (
    <div
      className={cn("animate-pulse rounded-md bg-slate-200", className)}
      {...props}
    />
  );
}
