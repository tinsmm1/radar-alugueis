"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { Bell, Bookmark, CalendarDays, Columns3, Compass, Heart, Home, Import, KanbanSquare, Map, Menu, Search, Settings, Sparkles } from "lucide-react";
import { Button } from "@/components/ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { SEARCH_PATH } from "@/domain/filters";
import { cn } from "@/lib/utils";
import { Logo } from "./logo";

type Item = { href: string; label: string; short?: string; icon: typeof Home };

/** Main menu, in the owner's order. The first five fit the phone's bottom bar. */
export const NAV: Item[] = [
  { href: "/", label: "Início", icon: Home },
  { href: "/meus-imoveis", label: "Meus imóveis", short: "Meus", icon: KanbanSquare },
  { href: "/agenda", label: "Agenda", icon: CalendarDays },
  { href: SEARCH_PATH, label: "Buscar", icon: Search },
  { href: "/comparar", label: "Comparar", icon: Columns3 },
  { href: "/importar", label: "Importar", icon: Import },
];
const BOTTOM = 5;

/** Under "Mais"; on phones it also holds what does not fit the bottom bar. */
export const MORE: Item[] = [
  { href: "/oportunidades", label: "Oportunidades", icon: Sparkles },
  { href: "/bairros", label: "Bairros", icon: Map },
  { href: "/guia", label: "Guia", icon: Compass },
  { href: "/buscas", label: "Buscas salvas", icon: Bookmark },
  { href: "/favoritos", label: "Favoritos", icon: Heart },
];

const active = (pathname: string, href: string) => pathname === href || (href !== "/" && pathname.startsWith(`${href}/`));
const topItem = "inline-flex h-9 items-center gap-1.5 rounded-lg px-3 text-sm font-medium text-muted-foreground transition-colors hover:bg-accent hover:text-accent-foreground";
const iconItem = "relative inline-flex size-9 items-center justify-center rounded-lg text-muted-foreground hover:bg-accent hover:text-accent-foreground";
const on = "bg-accent text-accent-foreground";

function MoreMenu({ pathname }: { pathname: string }) {
  const inMore = MORE.some((i) => active(pathname, i.href));
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="ghost" className={cn("h-9 gap-1.5 px-2.5 text-muted-foreground lg:px-3", inMore && on)} aria-label="Mais páginas">
          <Menu className="size-[18px] lg:size-4" aria-hidden />
          <span className="hidden sm:inline">Mais</span>
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-52">
        {[...NAV.slice(BOTTOM).map((i) => ({ ...i, phoneOnly: true })), ...MORE.map((i) => ({ ...i, phoneOnly: false }))].map(({ href, label, icon: Icon, phoneOnly }) => (
          <DropdownMenuItem key={href} asChild className={phoneOnly ? "lg:hidden" : undefined}>
            <Link href={href} aria-current={active(pathname, href) ? "page" : undefined} className="py-2">
              <Icon className="size-4" aria-hidden />
              {label}
            </Link>
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

/** Top bar (desktop/tablet) and bottom bar (phone). "Mais", bell and gear are always visible. */
export function Nav({ unread, compareCount }: { unread: number; compareCount?: number }) {
  const pathname = usePathname();
  return (
    <>
      <header className="sticky top-0 z-40 border-b bg-card/90 backdrop-blur supports-[backdrop-filter]:bg-card/75">
        <div className="mx-auto flex h-14 max-w-[1600px] items-center gap-2 px-4 lg:px-6">
          <Link href="/" className="mr-3 shrink-0" aria-label="Radar Apê BH, início">
            <Logo />
          </Link>
          <nav className="hidden items-center gap-0.5 lg:flex" aria-label="Principal">
            {NAV.map(({ href, label, icon: Icon }) => (
              <Link key={href} href={href} aria-current={active(pathname, href) ? "page" : undefined} className={cn(topItem, active(pathname, href) && on)}>
                <Icon className="size-4" aria-hidden />
                {label}
                {href === "/comparar" && compareCount ? <span className="rounded-full bg-primary px-1.5 text-[11px] leading-5 text-primary-foreground">{compareCount}</span> : null}
              </Link>
            ))}
          </nav>
          <div className="ml-auto flex items-center gap-1">
            <MoreMenu pathname={pathname} />
            <Link href="/notificacoes" className={cn(iconItem, active(pathname, "/notificacoes") && on)} aria-label={unread ? `Notificações: ${unread} novas` : "Notificações"}>
              <Bell className="size-[18px]" />
              {unread > 0 && <span className="absolute top-1 right-1 min-w-4 rounded-full bg-destructive px-1 text-center text-[10px] leading-4 font-semibold text-white">{unread > 99 ? "99+" : unread}</span>}
            </Link>
            <Link href="/admin" className={cn(iconItem, active(pathname, "/admin") && on)} aria-label="Administração">
              <Settings className="size-[18px]" />
            </Link>
          </div>
        </div>
      </header>
      <nav className="fixed inset-x-0 bottom-0 z-40 grid grid-cols-5 border-t bg-card/95 pb-[env(safe-area-inset-bottom)] backdrop-blur lg:hidden" aria-label="Principal (celular)">
        {NAV.slice(0, BOTTOM).map(({ href, label, short, icon: Icon }) => (
          <Link key={href} href={href} aria-label={label} aria-current={active(pathname, href) ? "page" : undefined} className={cn("flex flex-col items-center gap-0.5 py-2 text-[11px] font-medium text-muted-foreground", active(pathname, href) && "text-primary")}>
            <Icon className="size-5" aria-hidden />
            {short ?? label}
          </Link>
        ))}
      </nav>
    </>
  );
}
