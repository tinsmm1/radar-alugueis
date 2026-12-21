import { requireAuth } from "@/auth/session";
import { Nav } from "@/components/shell/nav";
import { unreadCount } from "@/server/notify/events";

export default async function AppLayout({ children }: LayoutProps<"/">) {
  await requireAuth();
  const unread = await unreadCount().catch(() => 0);
  return (
    <div className="flex flex-1 flex-col">
      <Nav unread={unread} />
      <main className="flex-1 pb-20 lg:pb-0">{children}</main>
    </div>
  );
}
