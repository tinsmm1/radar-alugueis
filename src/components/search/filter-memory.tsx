"use client";
import { useEffect, useRef } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";

/** Not remembered: the view, the page and the map area ("modo" comes only from old links). */
const SKIP = new Set(["modo", "vista", "pagina", "bbox"]);
/** Same key as the buying mode of the previous version, so its filters are kept. */
const KEY = "radar_filtros_compra";

function filterParams(params: URLSearchParams): URLSearchParams {
  const out = new URLSearchParams();
  for (const [k, v] of params) if (!SKIP.has(k)) out.append(k, v);
  return out;
}

/**
 * Keeps the search filters across pages and visits. Coming back to the search
 * without filters in the URL restores the last ones; they only go away when every filter is
 * removed, as "Limpar tudo" does. Browser storage may be unavailable: then it simply does nothing.
 */
export function FilterMemory() {
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const first = useRef(true);

  useEffect(() => {
    const current = filterParams(new URLSearchParams(params.toString()));
    try {
      if (first.current) {
        first.current = false;
        const saved = localStorage.getItem(KEY);
        if (!current.toString() && saved) {
          const next = new URLSearchParams(saved);
          const view = params.get("vista");
          if (view) next.set("vista", view);
          router.replace(`${pathname}?${next.toString()}`, { scroll: false });
          return;
        }
      }
      if (current.toString()) localStorage.setItem(KEY, current.toString());
      else localStorage.removeItem(KEY);
    } catch {
      // Storage blocked (private mode, policy): filters stay in the URL only.
    }
  }, [params, pathname, router]);

  return null;
}
