"use client";
import { useId, useState, useTransition } from "react";
import { Loader2, Save, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { IMPORT_TYPES, purchaseVerdict, type ImportType, type ListingDraft } from "@/domain/extract-listing";
import { TYPE_LABEL } from "@/domain/property-type";
import { groupDigits, parseBrNumber } from "@/domain/money";
import { saveImported } from "@/server/actions/import";

const select = "h-9 w-full rounded-lg border border-input bg-background px-2.5 text-sm shadow-xs outline-none focus-visible:ring-3 focus-visible:ring-ring/50";
const money = (cents: number | null) => (cents == null ? "" : groupDigits((cents / 100).toFixed(cents % 100 ? 2 : 0).replace(".", ",")));
const plain = (n: number | null) => (n == null ? "" : String(n).replace(".", ","));

/** Draft with nothing but the link: typing by hand when the site refuses the reading. */
export function emptyDraft(url: string): ListingDraft {
  return {
    url, title: null, description: null, type: "apartamento", refusal: null, deal: "venda", salePriceCents: null, condoCents: null, iptuCents: null, iptuPeriod: null, areaM2: null, bedrooms: null, suites: null,
    bathrooms: null, parking: null, floor: null, features: [], photos: [], street: null, number: null, neighborhood: null, city: "Belo Horizonte", lat: null, lng: null, approximate: false,
  };
}

/** Editable preview of an imported listing. Blank fields are stored as "não informado". */
export function DraftForm({ draft, onSaved, onCancel }: { draft: ListingDraft; onSaved: (r: { propertyId: number | null; created: boolean }) => void; onCancel?: () => void }) {
  const uid = useId();
  const [photos, setPhotos] = useState(draft.photos);
  const [photoUrl, setPhotoUrl] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const verdict = purchaseVerdict(draft);
  const refused = !verdict.ok && (draft.refusal != null || draft.deal === "aluguel") ? verdict.reason : null;
  const [insist, setInsist] = useState(false);
  const field = (name: string, label: string, value: string, opts: { money?: boolean; className?: string; required?: boolean; hint?: string } = {}) => (
    <div className={`space-y-1.5 ${opts.className ?? ""}`}>
      <Label htmlFor={`${uid}-${name}`}>{label}</Label>
      <Input id={`${uid}-${name}`} name={name} defaultValue={value} required={opts.required} placeholder={opts.hint ?? "não informado"} inputMode={opts.money ? "decimal" : undefined}
        onInput={opts.money ? (e) => { e.currentTarget.value = groupDigits(e.currentTarget.value); } : undefined} />
    </div>
  );
  const submit = (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const fd = new FormData(e.currentTarget);
    const str = (k: string) => String(fd.get(k) ?? "").trim() || null;
    const n = (k: string) => parseBrNumber(String(fd.get(k) ?? ""));
    const cents = (k: string) => { const v = n(k); return v == null ? null : Math.round(v * 100); };
    const period = fd.get("iptuPeriod");
    const street = str("street");
    const number = str("number");
    const neighborhood = str("neighborhood") ?? "";
    // A corrected address no longer matches the coordinates of the page: it is located again.
    const same = street === draft.street && number === draft.number && neighborhood === (draft.neighborhood ?? "");
    setError(null);
    start(async () => {
      const res = await saveImported({
        url: draft.url, title: str("title"), description: draft.description, type: fd.get("type") as ImportType, salePriceCents: cents("price") ?? 0, condoCents: cents("condo"), iptuCents: cents("iptu"),
        iptuPeriod: period === "mensal" || period === "anual" ? period : null, areaM2: n("area"), bedrooms: n("bedrooms"), suites: n("suites"), bathrooms: n("bathrooms"), parking: n("parking"), floor: n("floor"),
        features: draft.features, photos, street, number, neighborhood, city: str("city"), lat: same ? draft.lat : null, lng: same ? draft.lng : null, approximate: same && draft.approximate, readPriceCents: draft.salePriceCents,
      });
      if (res.ok) onSaved(res.data);
      else setError(res.error);
    });
  };
  const addPhoto = () => {
    const u = photoUrl.trim();
    if (!/^https?:\/\/\S+$/i.test(u) || !URL.canParse(u)) return setError("Cole o endereço completo da foto (https://…).");
    setPhotos((cur) => (cur.includes(u) ? cur : [...cur, u].slice(0, 40)));
    setPhotoUrl("");
  };
  if (refused && !insist) {
    return (
      <div className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-950">
        <p className="font-medium">Este anúncio não entra no Radar: {refused}.</p>
        <p className="mt-1">O Radar guarda só apartamentos, coberturas e áreas privativas à venda.{draft.title && <> Título lido: {draft.title}.</>}</p>
        <div className="mt-2.5 flex flex-wrap gap-2">
          <Button type="button" size="sm" variant="outline" onClick={() => setInsist(true)}>O Radar leu errado, corrigir</Button>
          {onCancel && <Button type="button" size="sm" variant="ghost" onClick={onCancel}>Cancelar</Button>}
        </div>
      </div>
    );
  }
  return (
    <form onSubmit={submit} className="space-y-4">
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        {field("title", "Título", draft.title ?? "", { className: "sm:col-span-2 lg:col-span-4" })}
        <div className="space-y-1.5">
          <Label htmlFor={`${uid}-type`}>Tipo</Label>
          <select id={`${uid}-type`} name="type" className={select} required defaultValue={draft.refusal ? "" : (draft.type ?? "apartamento")}>
            {draft.refusal && <option value="" disabled>Escolha</option>}
            {IMPORT_TYPES.map((t) => <option key={t} value={t}>{TYPE_LABEL[t]}</option>)}
          </select>
        </div>
        {field("price", "Preço de venda (R$)", money(draft.salePriceCents), { money: true, required: true, hint: "obrigatório" })}
        {field("condo", "Condomínio (R$/mês)", money(draft.condoCents), { money: true })}
        <div className="grid grid-cols-2 gap-2">
          {field("iptu", "IPTU (R$)", money(draft.iptuCents), { money: true })}
          <div className="space-y-1.5">
            <Label htmlFor={`${uid}-period`}>Período</Label>
            <select id={`${uid}-period`} name="iptuPeriod" className={select} defaultValue={draft.iptuPeriod ?? ""}><option value="">não sei</option><option value="mensal">por mês</option><option value="anual">por ano</option></select>
          </div>
        </div>
        {field("area", "Área (m²)", groupDigits(plain(draft.areaM2)), { money: true })}
        {field("bedrooms", "Quartos", plain(draft.bedrooms))}
        {field("suites", "Suítes", plain(draft.suites))}
        {field("bathrooms", "Banheiros", plain(draft.bathrooms))}
        {field("parking", "Vagas", plain(draft.parking))}
        {field("floor", "Andar (0 = térreo)", plain(draft.floor))}
        {field("street", "Rua", draft.street ?? "", { className: "sm:col-span-2" })}
        {field("number", "Número", draft.number ?? "")}
        {field("neighborhood", "Bairro", draft.neighborhood ?? "", { required: true, hint: "obrigatório" })}
        {field("city", "Cidade", draft.city ?? "Belo Horizonte")}
      </div>
      <fieldset className="space-y-2">
        <legend className="text-sm font-medium">Fotos ({photos.length})</legend>
        {photos.length > 0 && (
          <ul className="flex gap-2 overflow-x-auto pb-1">
            {photos.map((src, i) => (
              <li key={src} className="relative shrink-0">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={src} alt={`Foto ${i + 1}`} loading="lazy" referrerPolicy="no-referrer" className="h-20 w-28 rounded-lg border bg-muted object-cover" />
                <button type="button" onClick={() => setPhotos((cur) => cur.filter((x) => x !== src))} aria-label={`Remover foto ${i + 1}`} className="absolute top-1 right-1 rounded-full bg-black/70 p-1 text-white hover:bg-black"><X className="size-3" /></button>
              </li>
            ))}
          </ul>
        )}
        <div className="flex gap-2">
          <Input value={photoUrl} onChange={(e) => setPhotoUrl(e.target.value)} aria-label="Endereço de uma foto" placeholder="Adicionar foto pelo endereço (https://…)" />
          <Button type="button" variant="outline" onClick={addPhoto} disabled={!photoUrl.trim()}>Adicionar</Button>
        </div>
      </fieldset>
      {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
      <div className="flex flex-wrap items-center gap-2">
        <Button type="submit" disabled={pending}>{pending ? <Loader2 className="animate-spin" /> : <Save />}Salvar no Radar</Button>
        {onCancel && <Button type="button" variant="ghost" onClick={onCancel} disabled={pending}>Cancelar</Button>}
        <p className="text-xs text-muted-foreground">Confira os dados. O que ficar em branco entra como não informado.</p>
      </div>
    </form>
  );
}
