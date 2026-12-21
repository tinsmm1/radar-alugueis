"use client";
import { Heart } from "lucide-react";
import { Button } from "@/components/ui/button";
import { trackFavorites } from "@/server/actions/tracking";
import { useAction } from "./use-action";

/** Brings favourites saved before the funnel existed into "Em análise". */
export function TrackFavorites({ count }: { count: number }) {
  const { pending, run } = useAction();
  if (!count) return null;
  return (
    <Button type="button" variant="outline" className="h-9" disabled={pending} onClick={() => run(trackFavorites, (n) => (n === 1 ? "1 favorito trazido." : `${n} favoritos trazidos.`))}>
      <Heart /> Trazer {count === 1 ? "1 favorito" : `${count} favoritos`} para cá
    </Button>
  );
}
