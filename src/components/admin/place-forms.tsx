"use client";
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Loader2, MapPin, Plus } from "lucide-react";
import { toast } from "sonner";
import { NearbyPanel } from "@/components/detail/nearby-panel";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { GYM_TIER, GYM_TIERS, type GymTier } from "@/domain/gyms";
import { PLACE_KIND_LABEL, PLACE_KINDS, type PlaceKind } from "@/domain/places";
import { addPlace, setGymTier, testLocation, type TestedLocation } from "@/server/actions/places";

const select = "h-9 w-full rounded-lg border border-input bg-background px-2.5 text-sm shadow-xs outline-none focus-visible:ring-3 focus-visible:ring-ring/50";
const text = (fd: FormData, k: string) => (fd.get(k) as string | null) ?? "";

/** Address or coordinates in, the same walking analysis a property gets out. */
export function TestLocation() {
  const [pending, start] = useTransition();
  const [result, setResult] = useState<TestedLocation | null>(null);
  const submit = (fd: FormData) =>
    start(async () => {
      const floor = text(fd, "floor").trim();
      const res = await testLocation({ where: text(fd, "where"), floor: floor === "" ? null : Number(floor) });
      if (!res.ok) return void toast.error(res.error);
      setResult(res.data);
    });
  return (
    <div className="space-y-4">
      <form onSubmit={(e) => { e.preventDefault(); submit(new FormData(e.currentTarget)); }} className="flex flex-wrap items-end gap-3">
        <div className="min-w-64 flex-1 space-y-1.5">
          <Label htmlFor="t-where">Endereço ou coordenadas</Label>
          <Input id="t-where" name="where" required maxLength={120} placeholder="Ex.: Rua Carlos Gomes, 100, Santo Antônio" />
        </div>
        <div className="w-28 space-y-1.5">
          <Label htmlFor="t-floor">Andar</Label>
          <Input id="t-floor" name="floor" type="number" min={0} max={60} placeholder="Opcional" />
        </div>
        <Button type="submit" disabled={pending}>{pending ? <Loader2 className="animate-spin" /> : <MapPin />} Testar</Button>
      </form>
      {result && (
        <div className="space-y-3 rounded-xl border p-4">
          <p className="text-xs text-muted-foreground">Local encontrado: <b className="text-foreground">{result.label}</b> ({result.lat.toFixed(5)}, {result.lng.toFixed(5)}). Se não for o ponto certo, cole as coordenadas do Google Maps.</p>
          <NearbyPanel summary={result.summary} origin={{ lat: result.lat, lng: result.lng }} />
        </div>
      )}
    </div>
  );
}

export function AddPlace({ kind }: { kind: PlaceKind }) {
  const [pending, start] = useTransition();
  const router = useRouter();
  const submit = (form: HTMLFormElement) =>
    start(async () => {
      const fd = new FormData(form);
      const res = await addPlace({ kind: text(fd, "kind") as PlaceKind, name: text(fd, "name"), brand: text(fd, "brand"), where: text(fd, "where") });
      if (!res.ok) return void toast.error(res.error);
      toast.success(`Local adicionado (${res.data.label}). As distâncias serão recalculadas.`);
      form.reset();
      router.refresh();
    });
  return (
    <form onSubmit={(e) => { e.preventDefault(); submit(e.currentTarget); }} className="grid items-end gap-3 sm:grid-cols-2 lg:grid-cols-5">
      <div className="space-y-1.5">
        <Label htmlFor="n-kind">Tipo</Label>
        <select id="n-kind" name="kind" key={kind} defaultValue={kind} className={select}>{PLACE_KINDS.map((k) => <option key={k} value={k}>{PLACE_KIND_LABEL[k]}</option>)}</select>
      </div>
      <div className="space-y-1.5"><Label htmlFor="n-name">Nome</Label><Input id="n-name" name="name" required minLength={2} maxLength={200} /></div>
      <div className="space-y-1.5"><Label htmlFor="n-brand">Rede (opcional)</Label><Input id="n-brand" name="brand" maxLength={100} placeholder="Ex.: Smart Fit" /></div>
      <div className="space-y-1.5"><Label htmlFor="n-where">Endereço ou coordenadas</Label><Input id="n-where" name="where" required maxLength={120} /></div>
      <Button type="submit" disabled={pending}>{pending ? <Loader2 className="animate-spin" /> : <Plus />} Adicionar</Button>
    </form>
  );
}

/** How much a gym counts: the chain list decides unless the owner chooses here. */
export function GymTierSelect({ id, name, automatic, chosen }: { id: number; name: string; automatic: GymTier; chosen: GymTier | null }) {
  const [pending, start] = useTransition();
  const router = useRouter();
  const change = (value: string) =>
    start(async () => {
      const res = await setGymTier(id, value || null);
      if (!res.ok) toast.error(res.error);
      else toast.success(res.data.note);
      router.refresh();
    });
  return (
    <select aria-label={`Peso de ${name}`} value={chosen ?? ""} disabled={pending} onChange={(e) => change(e.target.value)} className="h-8 rounded-md border bg-background px-2 text-xs">
      <option value="">{GYM_TIER[automatic].label} (automático)</option>
      {GYM_TIERS.map((t) => <option key={t} value={t}>{GYM_TIER[t].label}</option>)}
    </select>
  );
}
