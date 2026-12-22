import { EXCERPT_KEYS, LIMITS } from "@/domain/page-snapshot";
import { MAX_FAVORITES, ZAP_ORIGIN } from "@/domain/zap-favorites";

/** Messages of the /receber window to the page that opened it (plain strings; no private data). */
export const HELLO = "radar:pronto";
export const NEEDS_LOGIN = "radar:entrar";
export const FINISHED = "radar:fim";

/**
 * "Enviar para o Radar": the readable source of the bookmarklet. It runs inside the portal's page,
 * in the owner's browser, so it must be self-contained (the portal's CSP blocks external scripts),
 * use textContent only (Trusted Types) and never insist when the portal refuses a page.
 * Style rules, because minify() is deliberately simple: one statement per line ending in ";", "{",
 * "}" or ",", comments only on their own lines, no backticks and no dollar-brace.
 */
const SOURCE = String.raw`
(function () {
  var APP = "__APP__";
  var ZAP = "__ZAP__";
  var KEYS = __KEYS__;
  var LIM = __LIMITS__;
  var MAX = __MAX__;
  var here = location.origin;
  var zap = here === ZAP;
  var folder = zap && /^\/favoritos\/([\w-]{8,64})\/?$/.exec(location.pathname);

  // Small panel on the portal's page: the owner always sees what is happening on this side too.
  var old = document.getElementById("radar-aviso");
  if (old) old.remove();
  var box = document.createElement("div");
  box.id = "radar-aviso";
  box.setAttribute("role", "status");
  box.style.cssText = "position:fixed;right:16px;bottom:16px;z-index:2147483647;max-width:340px;padding:14px 16px;border-radius:12px;background:#0f172a;color:#fff;font:14px/1.45 system-ui,sans-serif;box-shadow:0 8px 30px rgba(0,0,0,.35);cursor:pointer;white-space:pre-line";
  box.title = "Clique para fechar";
  box.onclick = function () { box.remove(); };
  document.body.appendChild(box);
  var hint = "";
  function say(t) { box.textContent = "Radar: " + t + hint; }

  if (zap && /^\/favoritos\/?$/.test(location.pathname)) {
    say("abra uma das pastas de favoritos (por exemplo, Visitar) e clique de novo no botão.");
    return;
  }

  // Opened at once, while the click still counts as a user gesture.
  var win = window.open(APP + "/receber?de=" + encodeURIComponent(here), "radar-receber", "popup,width=560,height=760");
  if (!win) {
    say("o navegador bloqueou a janela do Radar. Permita pop-ups deste site e clique de novo.");
    return;
  }
  // A second click replaces the first one: its answers would mix with the new ones.
  if (window.__radarOff) window.__radarOff();
  var sent = [];
  var off = false, ready = false, ended = false, heard = false;
  function post(m) {
    if (off) return;
    sent.push(m);
    if (ready) deliver(m);
  }
  function deliver(m) {
    try { win.postMessage(m, APP); } catch (e) { say("não foi possível falar com a janela do Radar."); }
  }
  window.addEventListener("message", listen);
  window.__radarOff = function () {
    off = true;
    window.removeEventListener("message", listen);
  };
  function listen(ev) {
    if (ev.origin !== APP || ev.source !== win) return;
    heard = true;
    if (ev.data === "radar:pronto") {
      // The window may load again (after the login): everything is sent again, in order.
      ready = true;
      hint = "";
      sent.forEach(deliver);
    }
    if (ev.data === "radar:entrar") {
      hint = "";
      say("entre no Radar na outra janela. Os dados esperam aqui.");
      hint = "\nEntre no Radar na outra janela para receber.";
    }
    if (ev.data === "radar:fim") {
      ended = true;
      say("pronto, o Radar recebeu tudo. Pode fechar esta mensagem.");
    }
  }
  setTimeout(function () {
    if (!heard && !off) say("a janela do Radar não respondeu. Este site pode ter cortado a ligação entre as janelas. Copie o link do anúncio e cole na página Importar do Radar.");
  }, 20000);

  function wait(ms) { return new Promise(function (r) { setTimeout(r, ms); }); }
  function clip(s, n) { return String(s || "").trim().slice(0, n); }

  // Windows of embedded JSON around the interesting keys (twin of jsonExcerpts in page-snapshot.ts).
  function excerpts(html) {
    var s = html.replace(/\\+"/g, '"').replace(/\\+u002[fF]|\\+\//g, "/").replace(/\\+u0026/g, "&");
    var spans = [];
    KEYS.forEach(function (k) {
      var from = 0;
      for (var n = 0; n < k[2]; n++) {
        var i = s.indexOf(k[0], from);
        if (i < 0) break;
        spans.push([Math.max(0, i - 60), i + k[0].length + k[1]]);
        from = i + k[0].length;
      }
    });
    spans.sort(function (a, b) { return a[0] - b[0]; });
    var merged = [];
    spans.forEach(function (p) {
      var last = merged[merged.length - 1];
      if (last && p[0] <= last[1] && Math.max(p[1], last[1]) - last[0] <= LIM.excerpt) last[1] = Math.max(last[1], p[1]);
      else merged.push([last && p[0] <= last[1] ? last[1] : p[0], Math.max(p[1], last ? last[1] : 0)]);
    });
    var out = [];
    var total = 0;
    merged.forEach(function (p) {
      var t = s.slice(p[0], Math.min(p[1], p[0] + LIM.excerpt));
      if (!t || total + t.length > LIM.excerptTotal || out.length >= LIM.excerpts) return;
      total += t.length;
      out.push({ pos: p[0], text: t });
    });
    return out;
  }
  function jsonLd(html) {
    var out = [];
    var re = /<script\b[^>]*application\/ld\+json[^>]*>([\s\S]*?)<\/script>/gi;
    var m;
    while ((m = re.exec(html)) && out.length < LIM.jsonLdCount) {
      if (m[1].trim() && m[1].length <= LIM.jsonLd) out.push(m[1].trim());
    }
    return out;
  }

  // Any page that is not a favourites folder: a bounded picture of what is on screen.
  function snapshot() {
    var metas = {};
    document.querySelectorAll("meta[property],meta[name],meta[itemprop]").forEach(function (m) {
      var k = String(m.getAttribute("property") || m.getAttribute("name") || m.getAttribute("itemprop")).toLowerCase();
      if (/^(og:|product:|twitter:|description$|geo\.|icbm$|place:)/.test(k) && m.content && !metas[k] && Object.keys(metas).length < 60) metas[k.slice(0, 100)] = clip(m.content, 3000);
    });
    var images = [];
    Array.prototype.slice.call(document.images).filter(function (i) { return i.naturalWidth >= 300 || i.width >= 200; }).forEach(function (i) {
      var u = i.currentSrc || i.src;
      if (/^https?:/.test(u) && u.length <= 2000 && images.length < LIM.images && images.indexOf(u) < 0) images.push(u);
    });
    var html = document.documentElement.outerHTML;
    box.remove();
    var text = clip(document.body.innerText.replace(/\n\s*\n+/g, "\n"), LIM.text);
    document.body.appendChild(box);
    return { url: location.href.slice(0, 2000), title: clip(document.title, 500), metas: metas, jsonLd: jsonLd(html), images: images, text: text, excerpts: excerpts(html) };
  }

  function part(el, name) {
    var id = "rp-cardProperty-" + name;
    var f = el.querySelector('[data-testid="' + id + '"],[data-cy="' + id + '"]');
    return f ? clip(f.innerText || f.textContent, 400) : "";
  }
  function suggested(li) {
    var sec = li.closest("section,aside");
    var h = sec && sec.querySelector("h1,h2,h3");
    return !!h && !li.contains(h) && /recomend|semelhant|parecid|sugest/i.test(h.textContent);
  }
  // Cards that could not be identified: the reading is then never called complete.
  var missed = 0;
  function cards() {
    var out = [];
    missed = 0;
    var seen = {};
    document.querySelectorAll('li a[href*="/imovel/"]').forEach(function (a) {
      var li = a.closest("li");
      var id = (/id-(\d+)/.exec(a.href) || [])[1];
      if (seen[id] || suggested(li)) return;
      // A card without a price is still a favourite: it is sent and the Radar says why it stayed out.
      var filled = part(li, "price-txt") || part(li, "location-txt") || part(li, "propertyArea-txt");
      // Only a card with data and no number is a favourite that was lost.
      if (!id && filled) missed++;
      if (!id || !filled) return;
      seen[id] = 1;
      var loc = li.querySelector('[data-testid="rp-cardProperty-location-txt"],[data-cy="rp-cardProperty-location-txt"]');
      var img = li.querySelector("img");
      var tag = "";
      li.querySelectorAll("*").forEach(function (e) {
        if (!tag && !e.children.length && /^(comprar|alugar|venda|aluguel)$/i.test(e.textContent.trim())) tag = e.textContent.trim();
      });
      out.push({ id: id, url: ZAP + "/imovel/imovel-id-" + id + "/", tag: tag, price: part(li, "price-txt"), area: part(li, "propertyArea-txt"), bedrooms: part(li, "bedroomQuantity-txt"), bathrooms: part(li, "bathroomQuantity-txt"), parking: part(li, "parkingSpacesQuantity-txt"), location: part(li, "location-txt"), street: part(li, "street-txt") || clip(loc && loc.parentElement && loc.parentElement.innerText, 400), photo: clip(img && (img.currentSrc || img.src), 2000), page: null });
    });
    return out;
  }
  function numbered(root, n) {
    return Array.prototype.slice.call(root.querySelectorAll("button,a,[role=button]")).filter(function (b) {
      return b.textContent.trim() === String(n) && b.getClientRects().length > 0 && !(b.closest("li") && b.closest("li").querySelector('a[href*="/imovel/"]'));
    });
  }
  // The pager is the closest block with both "1" and "2": the header has numbers too (unread alerts).
  function pageButton(n) {
    var pager = null;
    numbered(document, 2).forEach(function (b) {
      for (var e = b.parentElement, up = 0; e && up < 4 && !pager; e = e.parentElement, up++) if (numbered(e, 1)[0]) pager = e;
    });
    return pager ? numbered(pager, n)[0] : undefined;
  }
  // "31 imóveis" written outside the cards.
  function declared() {
    var n = 0;
    document.querySelectorAll("h1,h2,h3,p,span,strong,div").forEach(function (e) {
      if (n || e.children.length > 2 || (e.closest("li") && e.closest("li").querySelector('a[href*="/imovel/"]'))) return;
      var m = /^\(?(\d{1,3}) (im[óo]ve(l|is)|an[úu]ncios?)( salvos?| favorit\w*| nesta pasta)?\)?$/i.exec(clip(e.textContent, 60).replace(/\s+/g, " "));
      if (m) n = Number(m[1]);
    });
    return n;
  }
  function isCurrent(b) {
    return !!b.getAttribute("aria-current") && b.getAttribute("aria-current") !== "false" || b.getAttribute("aria-selected") === "true" || b.disabled;
  }
  function signature() {
    return cards().map(function (c) { return c.id; }).join();
  }
  // Waits for the cards to change and then to stay the same for a moment.
  async function settle(before, limit) {
    var end = Date.now() + limit;
    var last = "";
    while (Date.now() < end) {
      await wait(350);
      var now = signature();
      if (now && now !== before && now === last) return true;
      last = now;
    }
    return false;
  }
  async function allPages() {
    var all = [], seen = {}, complete = true, read = 0;
    function keep() {
      var fresh = 0;
      var now = cards();
      read++;
      if (missed) complete = false;
      now.forEach(function (c) {
        if (seen[c.id]) return;
        seen[c.id] = 1;
        fresh++;
        all.push(c);
      });
      return fresh;
    }
    var sure = true;
    var one = pageButton(1);
    if (one && !isCurrent(one)) {
      var b0 = signature();
      one.click();
      // No change: page 1 was already on screen, or it is slow. It is checked again at the end.
      if (!(await settle(b0, 5000))) sure = false;
    }
    keep();
    for (var n = 2; n <= 60 && all.length < MAX; n++) {
      var b = pageButton(n);
      if (!b) break;
      say("lendo a página " + n + " da pasta (" + all.length + " imóveis até agora).");
      post({ tipo: "progresso", texto: "Lendo a página " + n + " da pasta", feitos: 0, total: all.length });
      var before = signature();
      b.click();
      if (!(await settle(before, 12000)) || !keep()) complete = false;
    }
    if (all.length > MAX) all = all.slice(0, MAX);
    if (all.length >= MAX) complete = false;
    // Pages may be uneven (ads that left the portal have no card): the next page's button decides.
    if (pageButton(read + 1)) complete = false;
    if (!sure && read > 1 && pageButton(1)) {
      var bn = signature();
      pageButton(1).click();
      if (!(await settle(bn, 12000)) || keep()) complete = false;
    }
    // The total written on the page, when there is one, has the last word.
    var said = declared();
    if (said) complete = all.length >= said && all.length < MAX;
    return { items: all, complete: complete };
  }
  function folderName() {
    var generic = /^(meus )?(im[óo]veis )?favoritos$|^in[íi]cio$|^home$|^voltar$|^(meu )?zap|^menu$|^mensagens$|^filtr|^ordenar/i;
    var found = "";
    document.querySelectorAll('h1,[aria-label*="readcrumb"] li,[class*="readcrumb"] li,[aria-label*="readcrumb"] span,main h2,main h3,h2').forEach(function (e) {
      if (e.closest("li") && e.closest("li").querySelector('a[href*="/imovel/"]')) return;
      var t = clip(e.innerText || e.textContent, 200).split("\n")[0].replace(/\s*\(?\d+( im[óo]ve(l|is))?\)?$/i, "").replace(/^[\s\/>›]+|[\s\/>›]+$/g, "");
      if (!found && t && t.length <= 60 && !generic.test(t)) found = t;
    });
    return found;
  }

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

  (async function () {
    if (!folder) {
      say("enviando esta página. Confira os dados na janela do Radar.");
      post({ tipo: "pagina", pagina: snapshot() });
      return;
    }
    var name = folderName();
    say("lendo a pasta " + name + ".");
    post({ tipo: "inicio", pasta: { id: folder[1], name: name } });
    var got = await allPages();
    if (!got.items.length) {
      say("não encontrei imóveis nesta pasta. Espere a página carregar e clique de novo.");
      post({ tipo: "erro", texto: "Nenhum imóvel encontrado nesta pasta. Espere a página do ZAP carregar e clique de novo no botão." });
      return;
    }
    var note = await details(got.items);
    post({ tipo: "itens", pasta: { id: folder[1], name: name }, itens: got.items, completo: got.complete, aviso: note });
    if (!ended) say(got.items.length + " imóveis lidos. " + (note ? note + " Seguem os dados dos cartões. " : "") + "Acompanhe na janela do Radar.");
  })().catch(function () {
    say("algo saiu do esperado ao ler esta página.");
    post({ tipo: "erro", texto: "Algo saiu do esperado ao ler a página. Atualize a página e clique de novo no botão." });
  });
})();
`;

/** Drops comment lines, indentation and line breaks (see the style rules of SOURCE). */
export function minify(source: string): string {
  return source.split("\n").map((l) => l.trim()).filter((l) => l && !l.startsWith("//")).join("\n");
}

/** JavaScript of the bookmarklet for the address where the Radar is open. */
export function bookmarkletCode(appOrigin: string): string {
  const fill: Record<string, string> = { __APP__: new URL(appOrigin).origin, __ZAP__: ZAP_ORIGIN, __KEYS__: JSON.stringify(EXCERPT_KEYS), __LIMITS__: JSON.stringify(LIMITS), __MAX__: String(MAX_FAVORITES) };
  return minify(SOURCE).replace(/__[A-Z]+__/g, (k) => fill[k] ?? k);
}

/** Address of the bookmark. */
export function bookmarkletHref(appOrigin: string): string {
  return `javascript:${encodeURIComponent(bookmarkletCode(appOrigin))}`;
}
