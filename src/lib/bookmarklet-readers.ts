import { DEFAULT_COLLECT_FILTERS } from "@/domain/collect-filters";
import { REGION_BAIRROS } from "@/domain/region";

/**
 * Part of the bookmarklet used on a search page of the ZAP: it goes through the results of the
 * owner's region, slowly and one page at a time, and sends the street number of each ad. The robot
 * brings the street without it. Same style rules as bookmarklet.ts; stops at the first refusal.
 */
export const REGION_SOURCE = String.raw`
  // Each ad in the page's data: its id first and, a little later, its address.
  function addresses(html, hidden) {
    var s = html.replace(/\\+"/g, '"');
    var re = /"id":"(\d{8,12})"|"streetNumber":"([^",}]{1,12})","street":"([^"\\]{0,200})"/g;
    var out = [], id = "", m;
    while ((m = re.exec(s))) {
      if (m[1]) id = m[1];
      else if (id) {
        var n = m[2].replace(/\D/g, "");
        if (n && Number(n) > 0) out.push({ id: id, number: n, street: m[3] });
        else hidden.push(id);
        id = "";
      }
    }
    return out;
  }
  async function region() {
    var all = [], hidden = [], seen = {}, pages = 0;
    post({ tipo: "progresso", texto: "Lendo os endereços dos seus bairros no ZAP", feitos: 0, total: REGION.slugs.length });
    for (var i = 0; i < REGION.slugs.length && !off; i++) {
      var last = 1;
      for (var p = 1; p <= last && p <= 40 && !off; p++) {
        say("lendo os endereços da região: bairro " + (i + 1) + " de " + REGION.slugs.length + ", " + all.length + " números até agora. Deixe esta aba aberta.");
        if (pages++) await wait(1800);
        var html;
        try {
          var r = await fetch(ZAP + "/venda/imoveis/mg+belo-horizonte++" + REGION.slugs[i] + "/?" + REGION.query + (p > 1 ? "&pagina=" + p : ""), { credentials: "same-origin" });
          // No page for this bairro: the next ones can still be read.
          if (r.status === 404) break;
          if (!r.ok) return { items: all, hidden: hidden, note: "O ZAP interrompeu a leitura (HTTP " + r.status + ")." };
          html = await r.text();
        } catch (e) {
          return { items: all, hidden: hidden, note: "O ZAP interrompeu a leitura." };
        }
        var head = /<h1[^>]*>\s*(?:<[^>]+>\s*)*([\d.]+)/.exec(html);
        if (!head && html.indexOf("streetNumber") < 0) return { items: all, hidden: hidden, note: "O ZAP pediu uma verificação no lugar dos resultados." };
        last = head ? Math.ceil(Number(head[1].replace(/\D/g, "")) / 30) : 1;
        addresses(html, hidden).forEach(function (a) {
          if (seen[a.id]) return;
          seen[a.id] = 1;
          all.push(a);
        });
      }
      post({ tipo: "progresso", texto: "Lendo os endereços dos seus bairros no ZAP (" + all.length + " números)", feitos: i + 1, total: REGION.slugs.length });
    }
    return { items: all, hidden: hidden, note: "" };
  }
  // What the Radar asked for: the lists of the region (first time) or only the ads still missing.
  async function fill(lists, ids) {
    if (!lists) return missing(ids);
    var found = await region();
    if (found.items.length) post({ tipo: "numeros", itens: found.items, vistos: found.hidden, fim: !!found.note, aviso: found.note });
    else post({ tipo: "erro", texto: found.note || "Nenhum endereço encontrado. Atualize a página do ZAP e clique de novo." });
  }
  // Ads the lists left out: the Radar says which ones still have no number, and each page is read once.
  async function missing(ids) {
    var found = [], read = [];
    function flush(end, note) {
      post({ tipo: "numeros", itens: found, vistos: read, fim: end, aviso: note });
      found = [];
      read = [];
    }
    for (var i = 0; i < ids.length && !off; i++) {
      say("completando os endereços: anúncio " + (i + 1) + " de " + ids.length + ". Deixe esta aba aberta.");
      if (i) await wait(2500);
      try {
        var r = await fetch(ZAP + "/imovel/imovel-id-" + ids[i] + "/", { credentials: "same-origin" });
        if (r.status !== 404 && r.status !== 410) {
          if (!r.ok) return flush(true, "O ZAP interrompeu a leitura (HTTP " + r.status + ").");
          var html = await r.text();
          var m = /"streetNumber":"([^",}]{1,12})","street":"([^"\\]{0,200})"/.exec(html.replace(/\\+"/g, '"'));
          var n = m ? m[1].replace(/\D/g, "") : "";
          if (html.indexOf("streetNumber") < 0 && html.indexOf("application/ld+json") < 0) return flush(true, "O ZAP pediu uma verificação no lugar do anúncio.");
          if (n && Number(n) > 0 && r.url.indexOf(ids[i]) >= 0) found.push({ id: ids[i], number: n, street: m[2] });
        }
        read.push(ids[i]);
      } catch (e) {
        return flush(true, "O ZAP interrompeu a leitura.");
      }
      if (read.length >= 20) flush(false, "");
    }
    flush(true, "");
  }
`;

/** Part of the bookmarklet used on a favourites folder: the page of each ad. */
export const DETAILS_SOURCE = String.raw`
  // The listing's own page, one at a time. A refusal or a check stops the reading for good.
  async function details(items) {
    for (var i = 0; i < items.length && !off; i++) {
      say("lendo os detalhes: " + (i + 1) + " de " + items.length + ". Deixe esta aba aberta.");
      post({ tipo: "progresso", texto: "Lendo os detalhes de cada anúncio", feitos: i, total: items.length });
      if (i) await wait(700);
      var html;
      try {
        var r = await fetch(items[i].url, { credentials: "same-origin" });
        // The ad is gone: its card is enough, and the next ones can still be read.
        if (r.status === 404 || r.status === 410) continue;
        if (!r.ok) return "O ZAP recusou a leitura dos detalhes (HTTP " + r.status + ").";
        html = await r.text();
        if (r.url.indexOf(items[i].id) < 0) continue;
      } catch (e) {
        return "O ZAP interrompeu a leitura dos detalhes.";
      }
      if (html.indexOf("application/ld+json") < 0 && !/\\*"(amenities|usableAreas)\\*"/.test(html)) return "O ZAP pediu uma verificação no lugar dos detalhes.";
      items[i].page = { url: items[i].url, title: clip((/<title[^>]*>([^<]*)/i.exec(html) || [])[1], 500), metas: {}, jsonLd: jsonLd(html).filter(function (t) { return /"(Product|Offer|Apartment|House|Residence|RealEstateListing)"/.test(t); }).slice(0, 3), images: [], text: "", excerpts: excerpts(html) };
    }
    return "";
  }
`;

/** Bairros with a page on the portal and the owner's limits, as the portal's address writes them. */
export function regionConfig(): { slugs: string[]; query: string } {
  const f = DEFAULT_COLLECT_FILTERS;
  const slugs = REGION_BAIRROS.filter((b) => b.defaultSelected && b.zapSlug).map((b) => b.zapSlug!);
  return { slugs, query: `precoMinimo=${f.vendaMin}&precoMaximo=${f.vendaMax}&areaMinima=${f.areaMin}` };
}
