import type { Metadata } from "next";
import { isAuthenticated } from "@/auth/session";
import { Logo } from "@/components/shell/logo";
import { Receiver } from "@/components/import/receiver";
import { originParam } from "@/lib/import-messages";

export const metadata: Metadata = { title: "Receber imóveis", robots: { index: false } };
export const dynamic = "force-dynamic";
export const maxDuration = 60;

/** Window opened by the bookmarklet. Without a session it only says so and offers the login. */
export default async function ReceivePage({ searchParams }: PageProps<"/receber">) {
  const [logged, { de }] = await Promise.all([isAuthenticated(), searchParams]);
  return (
    <main className="mx-auto w-full max-w-3xl px-4 py-6">
      <Logo className="mb-5" />
      <Receiver logged={logged} from={originParam(de)} />
    </main>
  );
}
