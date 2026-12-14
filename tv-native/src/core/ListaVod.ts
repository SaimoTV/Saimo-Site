/**
 * Filmes e séries das listas do usuário ("Minhas listas") no On Demand da TV.
 *
 * - Conta com usuário e senha (Xtream): filmes e séries vêm da API do servidor
 *   (get_vod_streams e get_series, com as categorias); os episódios de uma
 *   série só são pedidos quando a pessoa abre a série (get_series_info).
 * - Lista .m3u comum: os itens com endereço de filme (/movie/) ou de episódio
 *   (/series/) saem dos canais ao vivo e vêm para cá.
 *
 * Tudo fica só na TV (IndexedDB), atualizado a cada 12 h. Conteúdo adulto só
 * aparece com o controle parental destravado; no perfil Kids, nada de lista
 * (sem classificação indicativa conhecida, fica escondido).
 */

import type { Json } from './json';
import { ehRestrito } from '../../../src/utils/leitorM3u';
import type { CanalLido } from '../../../src/utils/leitorM3u';
import { classificarItem } from '../../../src/utils/classificarM3u';
import { deLink, urlApi, urlEpisodio, urlFilme, verificarEntrada, type ContaXtream } from '../../../src/utils/xtream';
import { State } from './State';
import type { VODItem } from './Api';

interface FilmeGuardado { t: string; c: string; g: string; u: string; a: string; n: number; d: number; x: boolean; }
interface EpGuardado { s: number; e: number; t: string; u: string; }
interface SerieGuardada { t: string; c: string; g: string; id: string; a: string; n: number; d: number; x: boolean; s2?: string; eps?: EpGuardado[]; }
interface Guardado { em: number; filmes: FilmeGuardado[]; series: SerieGuardada[]; cats: string[]; }

interface ListaInfo { id: string; link: string; ativa: boolean; }

const DOZE_HORAS = 12 * 3600 * 1000;
const RE_EP = /\bS(\d{1,3})\s*[ .:_-]?\s*E(\d{1,4})\b/i;

function banco(): Promise<IDBDatabase> {
  return new Promise((ok, falha) => {
    const p = indexedDB.open('saimo-listas-vod', 1);
    p.onupgradeneeded = () => p.result.createObjectStore('vod');
    p.onsuccess = () => ok(p.result);
    p.onerror = () => falha(p.error);
  });
}

async function gravar(id: string, dado: Guardado | null) {
  try {
    const bd = await banco();
    await new Promise<void>((ok) => {
      const t = bd.transaction('vod', 'readwrite');
      if (dado) t.objectStore('vod').put(dado, id); else t.objectStore('vod').delete(id);
      t.oncomplete = () => ok();
      t.onerror = () => ok();
      t.onabort = () => ok();
    });
    bd.close();
  } catch { /* sem IndexedDB: fica só na memória */ }
}

async function lerGuardado(id: string): Promise<Guardado | null> {
  try {
    const bd = await banco();
    const r = await new Promise<Guardado | null>((ok) => {
      const p = bd.transaction('vod').objectStore('vod').get(id);
      p.onsuccess = () => ok(p.result && Array.isArray(p.result.filmes) ? p.result : null);
      p.onerror = () => ok(null);
    });
    bd.close();
    return r;
  } catch {
    return null;
  }
}

const anoDoNome = (nome: string) => (/\((\d{4})\)/.exec(nome) || [])[1] || '';
const http = (s: unknown) => { const t = String(s ?? '').trim(); return /^https?:\/\//i.test(t) ? t : ''; };
/**
 * Capa da lista. Muitos painéis guardam a capa do TMDB com o mesmo nome num
 * servidor próprio (".../images/<id do TMDB>_big.jpg") que recusa quem não é
 * o app deles (403): a mesma imagem vem direto do TMDB.
 */
export function capaDaLista(s: unknown): string {
  const t = http(s);
  const m = /\/images\/([A-Za-z0-9]{24,32})(?:_[a-z]+)?\.(jpe?g|png|webp)$/i.exec(t);
  return m && !/image\.tmdb\.org/i.test(t) ? `https://image.tmdb.org/t/p/w342/${m[1]}.${m[2].toLowerCase()}` : t;
}
const numero = (s: unknown) => { const n = parseFloat(String(s ?? '')); return Number.isFinite(n) ? n : 0; };

function mapaCategorias(json: string): { mapa: Map<string, string>; ordem: string[] } {
  const mapa = new Map<string, string>();
  const ordem: string[] = [];
  try {
    for (const o of JSON.parse(json)) {
      const nome = String(o?.category_name ?? '').trim();
      if (!nome) continue;
      mapa.set(String(o?.category_id ?? ''), nome);
      ordem.push(nome);
    }
  } catch { /* sem categorias */ }
  return { mapa, ordem };
}

function lerArray(json: string): Json[] {
  try { const v = JSON.parse(json); return Array.isArray(v) ? v : []; } catch { return []; }
}

/** Lê filmes e séries de uma conta pela API. Lança erro se a conta não entra. */
async function daApi(conta: ContaXtream, buscar: (url: string) => Promise<string>): Promise<Guardado> {
  const motivo = verificarEntrada(await buscar(urlApi(conta)));
  if (motivo) throw new Error('sem acesso');
  const [vc, vs, sc, ss] = await Promise.all([
    buscar(urlApi(conta, 'get_vod_categories')).catch(() => '[]'),
    buscar(urlApi(conta, 'get_vod_streams')).catch(() => '[]'),
    buscar(urlApi(conta, 'get_series_categories')).catch(() => '[]'),
    buscar(urlApi(conta, 'get_series')).catch(() => '[]'),
  ]);
  const catF = mapaCategorias(vc);
  const catS = mapaCategorias(sc);
  const filmes: FilmeGuardado[] = [];
  for (const o of lerArray(vs)) {
    const id = String(o?.stream_id ?? '').trim();
    const t = String(o?.name ?? '').trim();
    if (!id || !t) continue;
    const g = catF.mapa.get(String(o?.category_id ?? '')) || 'Filmes';
    const ext = String(o?.container_extension || 'mp4').replace(/^\.+/, '') || 'mp4';
    filmes.push({
      t, g, c: capaDaLista(o?.stream_icon), u: urlFilme(conta, id, ext), a: anoDoNome(t) || String(o?.year ?? '').slice(0, 4),
      n: numero(o?.rating), d: parseInt(String(o?.added ?? '0'), 10) || 0,
      x: String(o?.is_adult ?? '0') === '1' || ehRestrito({ nome: t, grupo: g }),
    });
  }
  const series: SerieGuardada[] = [];
  for (const o of lerArray(ss)) {
    const id = String(o?.series_id ?? '').trim();
    const t = String(o?.name ?? '').trim();
    if (!id || !t) continue;
    const g = catS.mapa.get(String(o?.category_id ?? '')) || 'Séries';
    series.push({
      t, g, id, c: capaDaLista(o?.cover), a: anoDoNome(t) || String(o?.releaseDate ?? o?.year ?? '').slice(0, 4),
      n: numero(o?.rating), d: parseInt(String(o?.last_modified ?? '0'), 10) || 0,
      x: ehRestrito({ nome: t, grupo: g }), s2: String(o?.plot ?? '').slice(0, 600),
    });
  }
  if (!filmes.length && !series.length) throw new Error('vazio');
  return { em: Date.now(), filmes, series, cats: [...catF.ordem, ...catS.ordem] };
}

/** Endereço de filme ou de episódio numa lista .m3u comum. */
export function ehVod(url: string): 'filme' | 'episodio' | null {
  if (/\/movie\/[^/]+\/[^/]+\/[^/]+$/i.test(url)) return 'filme';
  if (/\/series\/[^/]+\/[^/]+\/[^/]+$/i.test(url)) return 'episodio';
  return null;
}

/**
 * Filme, episódio ou canal: primeiro pelo endereço no estilo Xtream e, se não
 * for, pelo classificador do site (tvg-type, extensão do arquivo, nome e marca
 * de episódio). Antes, lista .m3u comum com filmes em .mp4 ou com
 * tvg-type="movie" ia inteira para os canais nas TVs.
 */
function tipoVod(c: CanalLido): { tipo: 'filme' | 'episodio'; s?: number; e?: number } | null {
  const url = c.fontes[0]?.url || '';
  const pelaUrl = ehVod(url);
  if (pelaUrl) return { tipo: pelaUrl };
  const cl = classificarItem(url, c.nome, c.grupo ?? '', '');
  if (cl.tipo === 'canal') return null;
  if (cl.tipo === 'episodio' && cl.marca) return { tipo: 'episodio', s: cl.marca.temporada, e: cl.marca.episodio };
  return { tipo: cl.tipo };
}

/** Itens de filme/episódio de uma lista .m3u comum → acervo guardado. */
function doM3u(itens: CanalLido[]): Guardado {
  const filmes: FilmeGuardado[] = [];
  const porSerie = new Map<string, SerieGuardada>();
  const cats: string[] = [];
  const cat = (g: string) => { if (!cats.includes(g)) cats.push(g); return g; };
  for (const c of itens) {
    const url = c.fontes[0]?.url || '';
    const v = tipoVod(c);
    if (!v) continue;
    const tipo = v.tipo;
    const nome = c.nome.trim();
    if (tipo === 'filme') {
      const g = cat((c.grupo || 'Filmes').trim());
      filmes.push({ t: nome, g, c: capaDaLista(c.logo), u: url, a: anoDoNome(nome), n: 0, d: 0, x: ehRestrito(c) });
      continue;
    }
    const m = RE_EP.exec(nome);
    const serie = (m ? nome.slice(0, m.index) : nome).replace(/[\s\-–:|]+$/, '').trim() || nome;
    const g = cat((c.grupo || 'Séries').trim());
    let s = porSerie.get(serie.toLowerCase());
    if (!s) {
      s = { t: serie, g, id: '', c: capaDaLista(c.logo), a: anoDoNome(serie), n: 0, d: 0, x: ehRestrito(c), eps: [] };
      porSerie.set(serie.toLowerCase(), s);
    }
    const resto = m ? nome.slice(m.index + m[0].length).replace(/^[\s\-–:|]+/, '').trim() : '';
    s.eps!.push({ s: m ? parseInt(m[1], 10) : (v.s ?? 1), e: m ? parseInt(m[2], 10) : (v.e ?? s.eps!.length + 1), t: resto, u: url });
  }
  return { em: Date.now(), filmes, series: [...porSerie.values()], cats };
}

export class ListaVod {
  private static porLista = new Map<string, Guardado>();
  private static itensCache: VODItem[] | null = null;
  private static pedido: Promise<void> | null = null;
  /** Busca de texto da TV (MinhasListas), injetada para não criar ciclo de import. */
  static buscar: (url: string) => Promise<string> = async () => { throw new Error(); };
  static listas: () => ListaInfo[] = () => [];

  /** Separa os itens de filme/série de uma lista .m3u comum e devolve só os canais ao vivo. */
  static separarDoM3u(id: string, lidos: CanalLido[]): { canais: CanalLido[]; filmes: number; series: number } {
    const canais = lidos.filter((c) => !tipoVod(c));
    if (canais.length === lidos.length) {
      this.porLista.delete(id);
      void gravar(id, null);
      return { canais, filmes: 0, series: 0 };
    }
    const g = doM3u(lidos);
    this.porLista.set(id, g);
    this.itensCache = null;
    void gravar(id, g);
    return { canais, filmes: g.filmes.length, series: g.series.length };
  }

  /** Conta Xtream: baixa filmes e séries agora (ao adicionar ou atualizar a lista). */
  /** null quando a conta não respondeu (fica o que já estava guardado). */
  static async baixarConta(id: string, link: string): Promise<{ filmes: number; series: number } | null> {
    const conta = deLink(link);
    if (!conta) return null;
    try {
      const g = await daApi(conta, this.buscar);
      this.porLista.set(id, g);
      this.itensCache = null;
      await gravar(id, g);
      return { filmes: g.filmes.length, series: g.series.length };
    } catch {
      return null;
    }
  }

  /** Quantos filmes e séries a lista já tem guardados. */
  static contagem(id: string): { filmes: number; series: number } {
    const g = this.porLista.get(id);
    return { filmes: g?.filmes.length || 0, series: g?.series.length || 0 };
  }

  static async esquecer(id: string) {
    this.porLista.delete(id);
    this.itensCache = null;
    await gravar(id, null);
  }

  /** Lê do aparelho (e atualiza as contas com mais de 12 h). Chamado ao abrir On Demand e Busca. */
  static carregar(): Promise<void> {
    if (this.pedido) return this.pedido;
    this.pedido = (async () => {
      const ativas = this.listas().filter((l) => l.ativa);
      const ids = new Set(ativas.map((l) => l.id));
      for (const id of [...this.porLista.keys()]) if (!ids.has(id)) { this.porLista.delete(id); this.itensCache = null; }
      for (const l of ativas) {
        if (!this.porLista.has(l.id)) {
          const g = await lerGuardado(l.id);
          if (g) { this.porLista.set(l.id, g); this.itensCache = null; }
        }
        const atual = this.porLista.get(l.id);
        const conta = deLink(l.link);
        if (conta && (!atual || Date.now() - atual.em > DOZE_HORAS)) {
          await this.baixarConta(l.id, l.link);
        }
      }
    })().finally(() => { this.pedido = null; });
    return this.pedido;
  }

  static temAlgo(): boolean {
    return this.itens().length > 0;
  }

  /** Títulos das listas ativas, já sem o adulto travado. */
  static itens(): VODItem[] {
    if (!this.itensCache) {
      const saida: VODItem[] = [];
      this.porLista.forEach((g, id) => {
        g.filmes.forEach((f, i) => saida.push({
          id: `lf_${id}_${i}`, title: f.t, isSeries: false, poster: f.c, genres: [f.g], year: f.a || undefined,
          rating: f.n || undefined, sources: [f.u], lista: { id, grupo: f.g, adulto: f.x, novo: f.d },
        }));
        g.series.forEach((s, i) => saida.push({
          id: `ls_${id}_${i}`, title: s.t, isSeries: true, poster: s.c, genres: [s.g], year: s.a || undefined,
          rating: s.n || undefined, overview: s.s2 || undefined,
          lista: { id, grupo: s.g, adulto: s.x, novo: s.d, serie: s.id || undefined, indice: i },
        }));
      });
      this.itensCache = saida;
    }
    const ativas = new Set(this.listas().filter((l) => l.ativa).map((l) => l.id));
    const livre = State.unlockedExtras;
    return this.itensCache.filter((v) => ativas.has(v.lista!.id) && (livre || !v.lista!.adulto));
  }

  /** Categorias na ordem do servidor, só as que têm algum título visível. */
  static categorias(): { titulo: string; itens: VODItem[] }[] {
    const porCat = new Map<string, VODItem[]>();
    for (const v of this.itens()) {
      const g = v.lista!.grupo;
      if (!porCat.has(g)) porCat.set(g, []);
      porCat.get(g)!.push(v);
    }
    const ordem: string[] = [];
    this.porLista.forEach((g) => { for (const c of g.cats) if (porCat.has(c) && !ordem.includes(c)) ordem.push(c); });
    porCat.forEach((_, c) => { if (!ordem.includes(c)) ordem.push(c); });
    return ordem.map((titulo) => ({ titulo, itens: porCat.get(titulo)! }));
  }

  /** Temporadas e episódios de uma série da lista (pedidos ao abrir a série). */
  static async episodios(item: VODItem): Promise<void> {
    const ref = item.lista;
    if (!ref) return;
    const g = this.porLista.get(ref.id);
    let eps: EpGuardado[] = [];
    const extras = new Map<string, { thumb?: string; overview?: string; duracao?: string }>();
    if (g && ref.indice !== undefined && g.series[ref.indice]?.eps) {
      eps = g.series[ref.indice].eps!;
    } else if (ref.serie) {
      const l = this.listas().find((x) => x.id === ref.id);
      const conta = l && deLink(l.link);
      if (!conta) return;
      let raiz: Json;
      try { raiz = JSON.parse(await this.buscar(`${urlApi(conta, 'get_series_info')}&series_id=${encodeURIComponent(ref.serie)}`)); } catch { return; }
      const bruto = raiz?.episodes;
      const grupos: Json[][] = Array.isArray(bruto) ? (Array.isArray(bruto[0]) ? bruto : [bruto]) : bruto && typeof bruto === 'object' ? Object.values(bruto) : [];
      for (const lista of grupos) {
        if (!Array.isArray(lista)) continue;
        for (const ep of lista) {
          const id = String(ep?.id ?? '').trim();
          if (!id) continue;
          const ext = String(ep?.container_extension || 'mp4').replace(/^\.+/, '') || 'mp4';
          const titulo = String(ep?.title ?? '').trim();
          const m = RE_EP.exec(titulo);
          const resto = m ? titulo.slice(m.index + m[0].length).replace(/^[\s\-–:|]+/, '').trim() : '';
          const s = parseInt(String(ep?.season ?? (m ? m[1] : '1')), 10) || 1;
          const e = parseInt(String(ep?.episode_num ?? (m ? m[2] : '0')), 10) || 0;
          const u = urlEpisodio(conta, id, ext);
          eps.push({ s, e, t: resto, u });
          const info = ep?.info || {};
          const seg = parseInt(String(info.duration_secs ?? '0'), 10) || 0;
          extras.set(u, {
            thumb: capaDaLista(info.movie_image) || undefined,
            overview: String(info.plot ?? '').trim() || undefined,
            duracao: seg ? `${Math.round(seg / 60)} min` : undefined,
          });
        }
      }
      if (!item.overview && raiz?.info?.plot) item.overview = String(raiz.info.plot);
      const fundo = Array.isArray(raiz?.info?.backdrop_path) ? http(raiz.info.backdrop_path[0]) : '';
      if (fundo && !item.backdrop) item.backdrop = fundo;
    }
    const porTemp = new Map<number, Map<number, { title: string; sources: string[]; thumb?: string; overview?: string; duracao?: string; temaDoTmdb?: boolean }>>();
    eps.forEach((ep, i) => {
      const num = ep.e || i + 1;
      if (!porTemp.has(ep.s)) porTemp.set(ep.s, new Map());
      const t = porTemp.get(ep.s)!;
      const x = extras.get(ep.u);
      const atual = t.get(num);
      if (atual) { atual.sources.push(ep.u); return; }
      t.set(num, {
        title: ep.t || `Episódio ${num}`, sources: [ep.u], ...x,
        // Já veio com imagem e resumo do servidor: o TMDB não precisa completar.
        temaDoTmdb: !!(x && x.thumb && x.overview),
      });
    });
    item.seasons = [...porTemp.entries()].sort((a, b) => a[0] - b[0]).map(([seasonNumber, m]) => ({
      seasonNumber,
      episodes: [...m.entries()].sort((a, b) => a[0] - b[0]).map(([episodeNumber, d]) => ({ episodeNumber, ...d })),
    }));
  }
}
