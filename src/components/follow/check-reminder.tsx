import Link from "next/link";
import { RefreshCw } from "lucide-react";
import { favouritesOutsideRobot } from "@/server/follow/queries";
import { STALE_CHECK_DAYS } from "@/domain/price-follow";

/** Asks for the favourites button when followed ZAP ads went days without a price check. */
export async function CheckReminder() {
  const stale = (await favouritesOutsideRobot()).filter((f) => f.stale);
  if (!stale.length) return null;
  const filtered = stale.filter((f) => f.filtered).length;
  const n = stale.length;
  return (
    <section aria-label="Conferir preços" className="flex items-start gap-3 rounded-xl border border-amber-300 bg-amber-50 p-3 text-sm text-amber-950">
      <RefreshCw className="mt-0.5 size-4 shrink-0 text-amber-700" aria-hidden />
      <p>
        <b>{n === 1 ? "1 favorito está" : `${n} favoritos estão`} há {STALE_CHECK_DAYS} dias ou mais sem conferência de preço.</b>{" "}
        Abra seus favoritos no ZAP e toque no botão do Radar para conferir todos de uma vez.
        {filtered > 0 && ` ${filtered === 1 ? "Um deles fica" : `${filtered} deles ficam`} fora dos filtros do robô, então só o botão confere.`}{" "}
        <Link href="/importar" className="font-medium text-amber-800 underline">Como fazer</Link>
      </p>
    </section>
  );
}
