"use client";
import { useCallback, useState } from "react";
import { Check, Copy, Radar } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { bookmarkletHref } from "@/lib/bookmarklet";

/** The draggable "Enviar para o Radar". React blocks javascript: addresses, so a ref sets it. */
export function BookmarkletButton() {
  const [copied, setCopied] = useState(false);
  const ref = useCallback((el: HTMLAnchorElement | null) => {
    el?.setAttribute("href", bookmarkletHref(window.location.origin));
  }, []);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(bookmarkletHref(window.location.origin));
      setCopied(true);
    } catch {
      toast.error("O navegador não deixou copiar. Arraste o botão para a barra de favoritos.");
    }
  };
  return (
    <div className="flex flex-wrap items-center gap-3">
      <a
        ref={ref}
        draggable
        onClick={(e) => {
          e.preventDefault();
          toast.info("Arraste este botão para a barra de favoritos do navegador. Ele funciona nas páginas dos portais, não aqui.");
        }}
        className="inline-flex cursor-grab items-center gap-2 rounded-xl bg-primary px-4 py-2.5 text-sm font-semibold text-primary-foreground shadow-sm active:cursor-grabbing"
      >
        <Radar className="size-4" aria-hidden />
        Enviar para o Radar
      </a>
      <Button variant="outline" size="sm" onClick={() => void copy()}>{copied ? <Check /> : <Copy />}{copied ? "Código copiado" : "Copiar código"}</Button>
    </div>
  );
}
