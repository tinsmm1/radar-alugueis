import { NextResponse } from "next/server";
import { isAuthenticated } from "@/auth/session";
import { visitIcs } from "@/domain/visits";
import { logger } from "@/lib/logger";
import { calendarVisit } from "@/lib/visit-calendar";
import { agendaVisit } from "@/server/tracking/queries";

export const dynamic = "force-dynamic";

/** One visit as an .ics file (session required). */
export async function GET(_request: Request, ctx: RouteContext<"/api/visitas/[id]/ics">) {
  if (!(await isAuthenticated())) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  const { id: raw } = await ctx.params;
  if (!/^\d{1,9}$/.test(raw)) return NextResponse.json({ error: "visita inválida" }, { status: 400 });
  try {
    const v = await agendaVisit(Number(raw));
    if (!v) return NextResponse.json({ error: "visita não encontrada" }, { status: 404 });
    return new NextResponse(visitIcs(calendarVisit(v), new Date()), {
      headers: { "content-type": "text/calendar; charset=utf-8", "content-disposition": `attachment; filename="visita-${v.id}.ics"`, "cache-control": "no-store" },
    });
  } catch (err) {
    logger.error({ visit: raw, msg: (err as Error).message }, "visit ics failed");
    return NextResponse.json({ error: "falha ao gerar o arquivo" }, { status: 500 });
  }
}
