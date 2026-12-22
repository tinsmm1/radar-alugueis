"use client";
import { X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useAction } from "@/components/tracking/use-action";
import { dismissDropBanner } from "@/server/actions/follow";

export function DismissBanner({ ids }: { ids: number[] }) {
  const { pending, run } = useAction();
  return <Button type="button" variant="ghost" size="icon" disabled={pending} onClick={() => run(() => dismissDropBanner(ids))} aria-label="Fechar aviso" className="shrink-0"><X /></Button>;
}
