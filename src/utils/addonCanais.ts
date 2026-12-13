/**
 * Canais ao vivo vindos de addons Stremio (catálogos de tipo que não é filme
 * nem série: "tv", "channel", "events", "sport"...). Entram no Ao vivo como
 * uma lista a mais; o vídeo só é pedido ao addon na hora de sintonizar
 * (/stream/<tipo>/<id>.json), porque os links desses addons costumam vencer.
 *
 * Compartilhado pelo site e pelas TVs Samsung/LG (tv-native). A mesma regra
 * vale nos outros apps (docs/addons-canais.md no SaimoPlayer).
 *
 * ES5-friendly (Chromium 38+), sem DOM.
 */
import {
  buildAddonEndpointUrl,
  type AddonRecord,
  type StremioCatalogDecl,
  type StremioMetaPreview,
  type StremioStream,
} from './addonProtocol';

/** Tipos que já são do On Demand. Todo o resto de um addon é canal. */
const TIPOS_DO_ACERVO = ['movie', 'series', 'anime', 'other'];
/** Até 10 páginas de 100 por catálogo (os addons paginam com skip). */
const PAGINAS = 10;
const VALIDADE_MS = 20 * 60 * 1000;
export const PREFIXO_CANAL_ADDON = 'stremio-canal:';

export interface CanalDeAddon {
  /** Estável entre aberturas: addon + tipo + id do item. */
  id: string;
  nome: string;
  /** Segunda linha do nome (horário do evento, campeonato...). */
  detalhe: string;
  logo: string;
  grupo: string;
  addonId: string;
  addonNome: string;
  /** Endereço "stremio-canal:..." que o player troca pelo vídeo ao sintonizar. */
  url: string;
}

export interface FonteDeCanal {
  url: string;
  titulo: string;
  headers?: Record<string, string>;
}

const ehDoAcervo = (tipo: string) => TIPOS_DO_ACERVO.indexOf(String(tipo || '').toLowerCase()) >= 0;

function exigeFiltro(cat: StremioCatalogDecl): boolean {
  return Array.isArray(cat.extra) && cat.extra.some((ex) => Boolean(ex && ex.isRequired));
}

/** Catálogos de canais de um addon ligado (vazio se ele só tem filmes e séries). */
export function catalogosDeCanais(addon: AddonRecord): StremioCatalogDecl[] {
  if (!addon || !addon.enabled || !addon.manifest) return [];
  const cats = addon.manifest.catalogs || [];
  return cats.filter((c) => c && c.id && c.type && !ehDoAcervo(c.type) && !exigeFiltro(c));
}

export function temCanais(addon: AddonRecord): boolean {
  return catalogosDeCanais(addon).length > 0;
}

export function urlDoCanalDeAddon(addonId: string, tipo: string, metaId: string): string {
  return PREFIXO_CANAL_ADDON + encodeURIComponent(addonId) + '/' + encodeURIComponent(tipo) + '/' + encodeURIComponent(metaId);
}

export function ehCanalDeAddon(url: string | null | undefined): boolean {
  return typeof url === 'string' && url.indexOf(PREFIXO_CANAL_ADDON) === 0;
}

function lerUrl(url: string): { addonId: string; tipo: string; metaId: string } | null {
  if (!ehCanalDeAddon(url)) return null;
  const partes = url.slice(PREFIXO_CANAL_ADDON.length).split('/');
  if (partes.length !== 3) return null;
  try {
    return { addonId: decodeURIComponent(partes[0]), tipo: decodeURIComponent(partes[1]), metaId: decodeURIComponent(partes[2]) };
  } catch {
    return null;
  }
}

async function buscarJson(url: string, ms: number): Promise<unknown> {
  const ctrl = typeof AbortController === 'function' ? new AbortController() : null;
  const t = ctrl ? setTimeout(() => ctrl.abort(), ms) : null;
  try {
    const r = await fetch(url, ctrl ? { signal: ctrl.signal } : undefined);
    if (!r.ok) return null;
    return await r.json();
  } catch {
    return null;
  } finally {
    if (t) clearTimeout(t);
  }
}

const http = (s: unknown) => {
  const t = String(s || '').trim();
  return /^https?:\/\//i.test(t) ? t : '';
};

/** "⚽ Lazio x Roma\n⏰ 08:30 • Italiano" → nome e detalhe. */
function separarNome(bruto: string): { nome: string; detalhe: string } {
  const linhas = String(bruto || '').split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  return { nome: linhas[0] || '', detalhe: linhas.slice(1).join(' · ') };
}

/** "Fenix TV" ou "Fenix TV · Eventos Ao Vivo" (mesma regra do TV Box). */
function categoriaDoCatalogo(addon: AddonRecord, cat: StremioCatalogDecl): string {
  const a = (addon.manifest.name || 'Addon').trim();
  const n = (cat.name || cat.id || '').trim();
  return !n || n.toLowerCase() === a.toLowerCase() ? a : a + ' · ' + n;
}

function paraCanal(addon: AddonRecord, cat: StremioCatalogDecl, m: StremioMetaPreview): CanalDeAddon | null {
  if (!m || !m.id || !m.name) return null;
  const { nome, detalhe } = separarNome(m.name);
  if (!nome) return null;
  const tipo = m.type || cat.type;
  return {
    id: 'addon:' + addon.id + ':' + tipo + ':' + m.id,
    nome,
    detalhe,
    logo: http(m.logo) || http(m.poster),
    grupo: categoriaDoCatalogo(addon, cat),
    addonId: addon.id,
    addonNome: addon.manifest.name || 'Addon',
    url: urlDoCanalDeAddon(addon.id, tipo, m.id),
  };
}

async function canaisDoCatalogo(addon: AddonRecord, cat: StremioCatalogDecl): Promise<CanalDeAddon[]> {
  const saida: CanalDeAddon[] = [];
  const vistos: Record<string, true> = {};
  for (let p = 0; p < PAGINAS; p++) {
    const caminho = 'catalog/' + encodeURIComponent(cat.type) + '/' + encodeURIComponent(cat.id) + (p ? '/skip=' + p * 100 : '') + '.json';
    const dado = (await buscarJson(buildAddonEndpointUrl(addon, caminho), 12000)) as { metas?: StremioMetaPreview[] } | null;
    const metas = dado && Array.isArray(dado.metas) ? dado.metas : [];
    let novos = 0;
    for (let i = 0; i < metas.length; i++) {
      const c = paraCanal(addon, cat, metas[i]);
      if (!c || vistos[c.id]) continue;
      vistos[c.id] = true;
      saida.push(c);
      novos++;
    }
    // Página curta ou repetida: acabou (há addon que ignora o skip e devolve a mesma).
    if (metas.length < 50 || !novos) break;
  }
  return saida;
}

const cache: Record<string, { em: number; canais: CanalDeAddon[] }> = {};

/** Canais de todos os addons ligados que têm catálogo de canais. Guarda por 20 min. */
export async function canaisDosAddons(addons: AddonRecord[], forcar = false): Promise<CanalDeAddon[]> {
  const comCanais = addons.filter((a) => temCanais(a));
  const listas = await Promise.all(
    comCanais.map(async (a) => {
      const k = a.id + '|' + a.baseUrl + '|' + (a.queryString || '');
      const c = cache[k];
      if (!forcar && c && Date.now() - c.em < VALIDADE_MS) return c.canais;
      const porCat = await Promise.all(catalogosDeCanais(a).map((cat) => canaisDoCatalogo(a, cat).catch(() => [] as CanalDeAddon[])));
      const canais: CanalDeAddon[] = [];
      const ids: Record<string, true> = {};
      for (let i = 0; i < porCat.length; i++) {
        for (let j = 0; j < porCat[i].length; j++) {
          const x = porCat[i][j];
          if (ids[x.id]) continue;
          ids[x.id] = true;
          canais.push(x);
        }
      }
      if (canais.length) cache[k] = { em: Date.now(), canais };
      return canais.length ? canais : c ? c.canais : [];
    }),
  );
  const tudo: CanalDeAddon[] = [];
  for (let i = 0; i < listas.length; i++) for (let j = 0; j < listas[i].length; j++) tudo.push(listas[i][j]);
  return tudo;
}

/**
 * Troca o "stremio-canal:..." pelos vídeos que o addon devolve agora. Só os
 * que tocam no app: link direto (http/https). Link externo (página para
 * assinar, abrir no navegador) e torrent ficam fora.
 */
export async function resolverCanalDeAddon(url: string, addons: AddonRecord[]): Promise<FonteDeCanal[]> {
  const ref = lerUrl(url);
  if (!ref) return [];
  const addon = addons.filter((a) => a.enabled && a.id === ref.addonId)[0];
  if (!addon) return [];
  const caminho = 'stream/' + encodeURIComponent(ref.tipo) + '/' + encodeURIComponent(ref.metaId) + '.json';
  const dado = (await buscarJson(buildAddonEndpointUrl(addon, caminho), 15000)) as { streams?: StremioStream[] } | null;
  const streams = dado && Array.isArray(dado.streams) ? dado.streams : [];
  const saida: FonteDeCanal[] = [];
  for (let i = 0; i < streams.length; i++) {
    const s = streams[i];
    const u = http(s && s.url);
    if (!u) continue;
    const h = s.behaviorHints && s.behaviorHints.proxyHeaders && s.behaviorHints.proxyHeaders.request;
    saida.push({
      url: u,
      titulo: separarNome(String(s.title || s.name || '')).nome || addon.manifest.name || 'Addon',
      headers: h && typeof h === 'object' ? h : undefined,
    });
  }
  return saida;
}
