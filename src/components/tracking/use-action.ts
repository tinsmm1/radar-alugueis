"use client";
import { useTransition } from "react";
import { toast } from "sonner";
import type { ActionResult } from "@/server/actions/run-action";

/** Runs a server action with the shared pending state and toasts; `then` runs only on success. */
export function useAction() {
  const [pending, start] = useTransition();
  const run = <T,>(action: () => Promise<ActionResult<T>>, done?: string | ((data: T) => string | null), then?: () => void) =>
    start(async () => {
      const res = await action();
      if (!res.ok) return void toast.error(res.error);
      const msg = typeof done === "function" ? done(res.data) : done;
      if (msg) toast.success(msg);
      then?.();
    });
  return { pending, run };
}
