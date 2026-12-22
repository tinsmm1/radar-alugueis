import { priceFollows } from "@/server/follow/queries";
import { MarkDropsSeen } from "./mark-drops-seen";
import { PriceLine } from "./price-line";

/** Price line of the property page; nothing while the home is not followed. */
export async function FollowPrice({ propertyId }: { propertyId: number }) {
  const follow = (await priceFollows([propertyId])).get(propertyId);
  if (!follow) return null;
  return (
    <section aria-label="Preço acompanhado" className="rounded-2xl border bg-card px-4 py-3 sm:px-5">
      {follow.unseenDropCents != null && <MarkDropsSeen propertyId={propertyId} />}
      <PriceLine follow={follow} now={new Date()} className="text-sm" />
    </section>
  );
}
