import { cn } from "@/lib/utils";

/** Plain <select>: the system picker is the easiest one to use on a phone. */
export function NativeSelect({ className, ...props }: React.ComponentProps<"select">) {
  return <select className={cn("h-9 w-full rounded-lg border border-input bg-background px-2 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring/50 disabled:opacity-50", className)} {...props} />;
}
