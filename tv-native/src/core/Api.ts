import type { Json } from './json';
import { aplicarRegionais, lembrarTodos } from '../../../src/utils/canaisRegionais';
import { aoMudarPersonalizado, canaisDeListaEditada, listasEditadas } from '../../../src/utils/personalizado';
import { ehKids, idadeMaximaKids } from '../../../src/perfis/kids';
import { canaisDosAddons } from '../../../src/utils/addonCanais';
/**
 * Conector de Dados e Parsers de Alto Desempenho.
 * Lê catalogo.txt, fichas.txt, destaques.txt, indice.txt, fatias por letra, EPG e eventos esportivos.
 * 100% compatível e com resolução fiel idêntica ao SaimoTV-Android (VodFormato, Detalhes, Destaques).
 */

import { Storage } from './Storage';
import { MinhasListas } from './MinhasListas';
import { ListaVod } from './ListaVod';
import { LOJA } from '../loja';
import { Addons, TvAddonStreamOption } from './Addons';
import { resolveImdbToTmdb } from '../../../src/utils/addonClient';
import { normalise } from '../../../src/utils/nomes';
import { fetchDasListas } from './cofre';

// Todo `fetch` deste arquivo passa pelo cofre: os endereços de listas podem ser cifrados.
const fetch = (url: string, init?: RequestInit) =>
  fetchDasListas(url, [Api.enderecoSaimo('canais'), Api.enderecoSaimo('filmes')], init);

export interface ChannelVariant {
  url: string;
  /** Nome da fonte no seletor (ex.: a praça de um canal regional agrupado). */
  label?: string;
  quality?: string;
  referer?: string;
  userAgent?: string;
  clearKey?: string;
}

export interface Channel {
  id: string;
  number: number;
  name: string;
  category: string;
  logo: string;
  variants: ChannelVariant[];
}

export interface EpgProgram {
  title: string;
  start: Date;
  stop: Date;
  durationMin: number;
  remainingMin: number;
  progress: number; // 0 a 1
}

/** Ano, nota (0 a 10), idade (0 = Livre, -1 = não informada) e popularidade. */
export interface Detalhe {
  ano: number;
  nota: number;
  idade: number;
  popularidade: number;
  /** País de origem (ISO), ou vazio. */
  pais?: string;
}

export interface Novelinha {
  id: string;
  titulo: string;
  pasta: string;
  episodios: number;
  dublada: boolean;
  capa: string;
  generos: string[];
  sinopse: string;
}

export interface VODItem {
  id: string;
  title: string;
  letra?: string;
  isSeries: boolean;
  tmdbId?: number;
  imdbId?: string;
  addonMetaId?: string;
  addonType?: 'movie' | 'series';
  poster: string;
  genres: string[];
  year?: string;
  sources?: string[];
  addonStreams?: TvAddonStreamOption[];
  overview?: string;
  rating?: number;
  duration?: string;
  backdrop?: string;
  trailer?: string;
  cast?: { id?: number; name: string; character: string; photo?: string }[];
  /** Dados extras do TMDB para a ficha. */
  extras?: { rotulo: string; valor: string }[];
  tagline?: string;
  /** Coleção do TMDB a que o filme pertence (trilogia, saga): os outros filmes dela abrem as sugestões. */
  colecaoTmdb?: number;
  /** Título de uma lista do usuário (Minhas listas): de qual lista e como achar os episódios. */
  lista?: { id: string; grupo: string; adulto: boolean; novo: number; serie?: string; indice?: number };
  seasons?: {
    seasonNumber: number;
    episodes: {
      episodeNumber: number;
      title: string;
      sources: string[];
      thumb?: string;
      overview?: string;
      duracao?: string;
      data?: string;
      temaDoTmdb?: boolean;
    }[];
  }[];
}

export interface DestaqueFila {
  titulo: string;
  itens: VODItem[];
}

export interface SportsEvent {
  id: string;
  homeTeam: string;
  awayTeam: string;
  homeShield: string;
  awayShield: string;
  league: string;
  leagueLogo?: string;
  startTime: number;
  channelName: string;
  channelId?: string;
  score?: string;
  matchTime?: string;
  isLive: boolean;
}

export interface RadioStation {
  name: string;
  url: string;
  logo: string;
  genre: string;
  /** Sigla do estado, quando a lista sabe (`nome|url|logo|estilo|uf`). */
  uf?: string;
}

export class Api {
  private static TMDB_KEY = '15d2ea6d0dc1d476efbca3eba2b9bbfb';
  private static TMDB_BASE = 'https://api.themoviedb.org/3';

  private static channelsCache: Channel[] = [];
  private static channelsFetchedAt = 0;
  private static epgCache: Map<string, EpgProgram[]> = new Map();
  private static vodCache: VODItem[] = [];
  private static vodFetchedAt = 0;
  private static destaquesCache: DestaqueFila[] = [];
  private static destaquesFetchedAt = 0;
  private static basesCache: string[] = [];
  /** Endereço -> qualidade anunciada na lista de origem ("4k"…), de `marcas.txt` (igual ao Mac). */
  private static marcasCache: Map<string, string> | null = null;
  private static fichasMap: Map<string, { tmdbId?: number; poster?: string; genres: string[] }> = new Map();

  /** A capa de um título já conhecido (fichas e catálogo em memória), ou '' se ainda não há. */
  static capaDe(titulo: string): string {
    const f = this.fichasMap.get(titulo)?.poster;
    if (f) return f;
    const norm = (t: string) => t.toLowerCase().replace(/\s*\(\d{4}\)\s*$/, '').trim();
    const alvo = norm(titulo);
    const achado = this.vodCache.find((v) => v.title === titulo || norm(v.title) === alvo);
    if (achado?.poster) return achado.poster;
    // Os destaques (fileiras da Início) já trazem capa e carregam antes do catálogo inteiro.
    for (const fila of this.destaquesCache) {
      const d = fila.itens.find((v) => v.poster && (v.title === titulo || norm(v.title) === alvo));
      if (d) return d.poster;
    }
    return '';
  }

  /** Sem endereço, os pedidos falham na hora (".invalid" nunca resolve) e as telas ficam vazias. */
  private static readonly SEM_ENDERECO = 'https://sem-lista.invalid/';

  /** O endereço (no formato do Saimo) que a pessoa informou, ou '' se não há. */
  static enderecoSaimo(type: 'canais' | 'filmes'): string {
    if (LOJA) return '';
    const prefs = Storage.getPrefs();
    return ((type === 'canais' ? prefs.urlCanais : prefs.urlFilmes) || '').trim();
  }

  static getBaseUrl(type: 'canais' | 'filmes'): string {
    return this.enderecoSaimo(type) || this.SEM_ENDERECO;
  }

  /** Ainda não há lista ou fonte alguma: nem endereço do Saimo, nem lista própria, nem addons. */
  static semListas(): boolean {
    return (
      !this.enderecoSaimo('canais') &&
      !this.enderecoSaimo('filmes') &&
      MinhasListas.listas().length === 0 &&
      !Addons.hasEnabled()
    );
  }

  // ===== CANAIS AO VIVO =====

  /**
   * Só o que a TV consegue abrir. A fonte que exige Referer (cdn8embed,
   * embedcanais…) não abre na Samsung nem na LG: o player delas não manda esse
   * cabeçalho e o app, sendo uma página, não pode montar um proxy local como o
   * celular faz. Essas fontes saem; o canal que só tinha delas sai da lista.
   * Os números ficam os de sempre (os mesmos dos outros apps).
   */
  static soOQueATvAbre(canaisBase: Channel[]): Channel[] {
    this.semEditadas = canaisBase;
    const canais = canaisBase.concat(this.canaisEditados(canaisBase.length));
    const saida: Channel[] = [];
    for (const c of canais) {
      const abre = (c.variants || []).filter((v) => !v.referer);
      if (abre.length === 0) continue;
      saida.push(abre.length === c.variants.length ? c : { ...c, variants: abre });
    }
    // A lista inteira fica guardada: trocar o ajuste dos regionais refaz a partir dela.
    this.canaisAntesDosRegionais = saida;
    lembrarTodos(saida);
    return this.regionais(saida);
  }

  private static canaisAntesDosRegionais: Channel[] = [];
  private static semEditadas: Channel[] = [];

  /** Canais das listas editadas no site (vêm da conta); a seção é o group-title. */
  private static canaisEditados(depoisDe: number): Channel[] {
    const porNome = new Map<string, Channel>();
    for (const l of listasEditadas()) {
      for (const c of canaisDeListaEditada(l.texto)) {
        const antes = porNome.get(c.nome.toLowerCase());
        if (antes) { antes.variants.push({ url: c.url }); continue; }
        porNome.set(c.nome.toLowerCase(), {
          id: `ed-${l.id}-${porNome.size}`, number: depoisDe + porNome.size + 1, name: c.nome,
          category: c.grupo || 'Minhas listas', logo: c.logo || '', variants: [{ url: c.url }],
        });
      }
    }
    return [...porNome.values()];
  }

  /** Lista editada nova, tirada ou vinda da conta: refaz a grade. */
  static reaplicarEditadas(): Channel[] {
    this.channelsCache = this.soOQueATvAbre(this.semEditadas);
    return this.channelsCache;
  }

  /** Agrupa, escolhe ou mantém as praças de Globo, SBT, Record e Band (ver canaisRegionais). */
  private static regionais(canais: Channel[]): Channel[] {
    return aplicarRegionais(canais, (rede, membros) => {
      const variants = membros.flatMap(({ canal, praca }) =>
        (canal.variants || []).map((v, i, todas) => ({
          ...v,
          label: `${praca || 'Nacional'}${todas.length > 1 ? ` · ${i + 1}` : ''}`,
        })));
      const logo = membros.find((m) => m.canal.logo)?.canal.logo || '';
      const category = membros.find((m) => m.canal.category)?.canal.category || membros[0].canal.category;
      return { ...membros[0].canal, name: rede, logo, category, variants };
    });
  }

  /** Depois de mudar o ajuste dos canais regionais: devolve a lista já refeita. */
  static reaplicarRegionais(): Channel[] {
    this.channelsCache = this.regionais(this.canaisAntesDosRegionais);
    return this.channelsCache;
  }

  static getCachedChannelsSync(): Channel[] {
    if (this.channelsCache.length > 0) return this.channelsCache;
    const cached = Storage.getCachedChannels();
    if (cached && cached.length > 0) {
      this.channelsCache = this.soOQueATvAbre(cached);
      return this.channelsCache;
    }
    return [];
  }

  /** Canais dos addons de TV (catálogos que não são filme nem série), como o Fenix TV. */
  private static async canaisDeAddon(usados: Set<string>): Promise<Channel[]> {
    const lista = await canaisDosAddons(Addons.enabledList()).catch(() => []);
    return lista.map((c) => {
      let nome = c.nome;
      if (usados.has(nome)) nome = `${c.nome} (${c.grupo})`;
      usados.add(nome);
      return { id: c.id, number: 0, name: nome, category: c.grupo, logo: c.logo, variants: [{ url: c.url }] } as Channel;
    });
  }

  static async fetchChannels(forceRefresh = false): Promise<Channel[]> {
    const netFresh = this.channelsFetchedAt > 0 && Date.now() - this.channelsFetchedAt < 5 * 60 * 1000;
    if (!forceRefresh && netFresh && this.channelsCache.length > 0) {
      return this.channelsCache;
    }

    // Se temos em cache local, popula imediatamente para a UI não esperar
    const cached = Storage.getCachedChannels();
    if (cached && cached.length > 0 && this.channelsCache.length === 0) {
      this.channelsCache = this.soOQueATvAbre(cached);
    }

    // Sem endereço do Saimo: os canais são só os das listas da própria pessoa.
    if (!this.enderecoSaimo('canais')) {
      const minhas = await MinhasListas.canais().catch(() => []);
      const todos = minhas.concat(await this.canaisDeAddon(new Set(minhas.map((c) => c.name))));
      todos.forEach((c, i) => { c.number = i + 1; });
      this.channelsCache = this.soOQueATvAbre(todos);
      this.channelsFetchedAt = Date.now();
      return this.channelsCache;
    }

    try {
      const url = `${this.getBaseUrl('canais')}catalogo.txt?t=${Date.now()}`;
      const res = await fetch(url, { cache: 'no-store' });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const text = await res.text();
      const parsed = this.parseChannels(text);
      if (parsed.length > 0) {
        Storage.setCachedChannels(parsed);
        const minhas = await MinhasListas.canais().catch(() => []);
        const juntos = parsed.concat(minhas);
        const extras = await this.canaisDeAddon(new Set(juntos.map((c) => c.name)));
        let n = parsed.length;
        minhas.concat(extras).forEach((c) => { c.number = ++n; });
        this.channelsCache = this.soOQueATvAbre(juntos.concat(extras));
        this.channelsFetchedAt = Date.now();
      }
      return this.channelsCache;
    } catch (e) {
      console.warn('[SaimoTV] Falha ao baixar catálogo de canais:', e);
      return this.channelsCache;
    }
  }

  private static parseChannels(text: string): Channel[] {
    const lines = text.split('\n');
    const channels: Channel[] = [];
    let current: Partial<Channel> | null = null;
    let currentVariant: Partial<ChannelVariant> | null = null;
    let channelNumber = 1;

    for (let line of lines) {
      line = line.trim();
      if (!line || line.startsWith('#')) continue;

      const colonIdx = line.indexOf(':');
      if (colonIdx === -1) continue;

      const key = line.substring(0, colonIdx).trim().toLowerCase();
      const val = line.substring(colonIdx + 1).trim();

      if (key === 'canal') {
        if (current && current.name && current.variants && current.variants.length > 0) {
          channels.push(current as Channel);
        }
        current = {
          id: `ch_${channelNumber}`,
          number: channelNumber++,
          name: val,
          category: 'Variedades',
          logo: '',
          variants: [],
        };
        currentVariant = null;
      } else if (current) {
        if (key === 'categoria') {
          current.category = val;
        } else if (key === 'logo') {
          current.logo = val;
        } else if (key === 'fonte') {
          currentVariant = { url: val };
          current.variants!.push(currentVariant as ChannelVariant);
        } else if (currentVariant) {
          if (key === 'qualidade') currentVariant.quality = val;
          else if (key === 'referer') currentVariant.referer = val;
          else if (key === 'agente') currentVariant.userAgent = val;
          else if (key === 'chave') currentVariant.clearKey = val;
        }
      }
    }

    if (current && current.name && current.variants && current.variants.length > 0) {
      channels.push(current as Channel);
    }

    // Mesma ordem de seções da TV Box; o número segue essa ordem.
    const ordem = ['TV Aberta', 'Filmes e Séries', 'Esportes', 'Notícias', 'Infantil', 'Documentários', 'Pluto TV', '24 Horas', 'Variedades'];
    const peso = (c: Channel) => { const i = ordem.indexOf(c.category); return i < 0 ? ordem.length : i; };
    channels.sort((a, b) => peso(a) - peso(b) || a.number - b.number);
    channels.forEach((c, i) => { c.number = i + 1; });
    return channels;
  }

  // ===== EPG (GUIA DE PROGRAMAÇÃO) =====
  // guia.txt diz o código de cada canal no meuguia.tv; a página do canal traz a programação.
  private static epgCarregando = false;
  private static epgAtualizadoEm = 0;

  static async fetchEPG(): Promise<void> {
    if (this.epgCarregando) return;
    // Guia já lido há menos de 2 h: não baixa de novo (o servidor refaz às 11h e às 18h).
    if (this.epgCache.size > 0 && Date.now() - this.epgAtualizadoEm < 2 * 3600000) return;
    this.epgCarregando = true;
    try {
      const res = await fetch(`${this.getBaseUrl('canais')}guia.txt`);
      if (!res.ok) return;
      const linhas = (await res.text()).split('\n').map((l) => l.trim().split('\t'));
      const fila = linhas.filter((p) => p[0] === 'meuguia' && p.length >= 3);
      // Guia central (epg-leve.json, montado no servidor às 11h e às 18h): um
      // arquivo só em vez de 69 páginas de ~300 KB lidas na TV.
      try {
        const r = await fetch(`${this.getBaseUrl('canais')}epg-leve.json`);
        if (r.ok) {
          const central = await r.json() as { g?: Record<string, number[][]>; m?: Record<string, number[][]> };
          if (central && central.g && central.m) {
            const converter = (lista?: unknown[][]): EpgProgram[] => (lista ?? []).map((p) => {
              const ini = (p[0] as number) * 1000;
              const fim = (p[1] as number) * 1000;
              return { title: String(p[2]), start: new Date(ini), stop: new Date(fim), durationMin: Math.round((fim - ini) / 60000), remainingMin: 0, progress: 0 };
            }).filter((p) => p.stop.getTime() > Date.now()).slice(0, 12);
            // guiadetv (horários exatos) pelo nome normalizado; meuguia pelo nome do catálogo.
            for (const l of linhas) {
              if (l[0] === 'guiadetv' && l.length >= 3) {
                const lista = converter(central.g[l[2]]);
                if (lista.length) this.epgCache.set(normalise(l[1]), lista);
              }
            }
            for (const l of fila) {
              if (this.epgCache.has(normalise(l[1]))) continue;
              const lista = converter(central.m[l[2]]);
              if (lista.length) this.epgCache.set(l[1], lista);
            }
            this.epgAtualizadoEm = Date.now();
            return;
          }
        }
      } catch { /* sem guia central: página por página, como antes */ }
      const trabalhador = async () => {
        for (let item = fila.shift(); item; item = fila.shift()) {
          try {
            const r = await fetch(`https://meuguia.tv/programacao/canal/${item[2]}`);
            if (r.ok) this.epgCache.set(item[1], this.lerMeuGuia(await r.text()));
          } catch { /* canal fica sem guia */ }
        }
      };
      // Poucas ao mesmo tempo: TV fraca e rede de casa.
      await Promise.all([trabalhador(), trabalhador(), trabalhador(), trabalhador()]);
      this.epgAtualizadoEm = Date.now();
    } catch { /* sem guia */ } finally {
      this.epgCarregando = false;
    }
  }

  /** Itens <li>: cabeçalho do dia e programas; o fim de um é o início do seguinte. Hora de Brasília. */
  private static lerMeuGuia(html: string): EpgProgram[] {
    const hoje = new Date(Date.now() - 3 * 3600 * 1000);
    const ano = hoje.getUTCFullYear();
    let mes = hoje.getUTCMonth() + 1;
    let dia = hoje.getUTCDate();
    const lista: { title: string; start: number }[] = [];
    for (const item of html.split('<li')) {
      if (item.includes('subheader')) {
        const d = /,\s*(\d+)\/(\d+)/.exec(item);
        if (d) { dia = +d[1]; mes = +d[2]; }
        continue;
      }
      const hora = /lileft time['"]>\s*(\d+):(\d+)/.exec(item);
      const titulo = /<h2>([^<]*)<\/h2>/.exec(item);
      if (!hora || !titulo) continue;
      const t = document.createElement('textarea');
      t.innerHTML = titulo[1];
      lista.push({ title: t.value.trim(), start: Date.UTC(ano, mes - 1, dia, +hora[1] + 3, +hora[2]) });
    }
    const agora = Date.now();
    return lista.map((p, i) => {
      const stop = i + 1 < lista.length ? lista[i + 1].start : p.start + 3600000;
      return { title: p.title, start: new Date(p.start), stop: new Date(stop), durationMin: Math.round((stop - p.start) / 60000), remainingMin: 0, progress: 0 };
    }).filter((p) => p.stop.getTime() > agora).slice(0, 12);
  }

  /** Programação do canal daqui para a frente (a que está no ar e as seguintes). */
  static getGrade(channelName: string): EpgProgram[] {
    const list = this.epgCache.get(channelName) ?? this.epgCache.get(normalise(channelName));
    if (!list || list.length === 0) return [];
    const now = Date.now();
    return [...list]
      .sort((a, b) => a.start.getTime() - b.start.getTime())
      .filter((p) => p.stop.getTime() > now)
      .map((p) => {
        const total = p.stop.getTime() - p.start.getTime();
        p.remainingMin = Math.max(0, Math.round((p.stop.getTime() - now) / 60000));
        p.progress = Math.max(0, Math.min(1, (now - p.start.getTime()) / total));
        return p;
      });
  }

  static getNowNext(channelName: string): { current?: EpgProgram; next?: EpgProgram } {
    // Pelo nome exato e, sem ele, pelo normalizado (canais das listas da pessoa).
    const list = this.epgCache.get(channelName) ?? this.epgCache.get(normalise(channelName));
    if (!list || list.length === 0) return {};
    const now = Date.now();
    const sorted = [...list].sort((a, b) => a.start.getTime() - b.start.getTime());
    for (const p of sorted) {
      const total = p.stop.getTime() - p.start.getTime();
      p.remainingMin = Math.max(0, Math.round((p.stop.getTime() - now) / 60000));
      p.progress = Math.max(0, Math.min(1, (now - p.start.getTime()) / total));
    }

    const currentIdx = sorted.findIndex((p) => now >= p.start.getTime() && now < p.stop.getTime());
    if (currentIdx !== -1) {
      return {
        current: sorted[currentIdx],
        next: sorted[currentIdx + 1],
      };
    }
    return {};
  }

  // ===== BASES DE VOD (INDICE.TXT) =====
  static async fetchBases(): Promise<string[]> {
    if (this.basesCache.length > 0) return this.basesCache;
    try {
      const url = `${this.getBaseUrl('filmes')}indice.txt?t=${Date.now()}`;
      const res = await fetch(url);
      if (!res.ok) return [];
      const text = await res.text();
      const bases: string[] = [];

      for (const line of text.split('\n')) {
        if (line.startsWith('base:')) {
          const parts = line.substring(5).trim().split(' ');
          if (parts.length >= 2) {
            const idx = parseInt(parts[0], 10);
            const baseUri = parts[1].trim();
            bases[idx] = baseUri;
          }
        }
      }
      this.basesCache = bases;
      return bases;
    } catch {
      return [];
    }
  }

  /** Lê `marcas.txt` uma vez (depois das bases: os endereços vêm como "base:id"). */
  static async fetchMarcas(bases: string[]): Promise<Map<string, string>> {
    if (this.marcasCache) return this.marcasCache;
    const mapa = new Map<string, string>();
    try {
      const res = await fetch(`${this.getBaseUrl('filmes')}marcas.txt`);
      if (res.ok) {
        for (const linha of (await res.text()).split('\n')) {
          const [chave, q] = linha.split('\t');
          if (!chave || !q) continue;
          const url = this.montarUrl(chave, bases);
          if (url) mapa.set(url, q.trim().toLowerCase());
        }
      }
    } catch { /* sem marcas: ordem do catálogo */ }
    this.marcasCache = mapa;
    return mapa;
  }

  /** A qualidade anunciada de uma fonte ("4k"…), quando a lista diz. */
  static qualidadeDe(url: string): string | undefined {
    const q = this.marcasCache?.get(url);
    const selos: Record<string, string> = { '4k': '4K', uhd: '4K', fhd: 'Full HD', hd: 'HD', sd: 'SD', hdr: 'HDR' };
    return q ? selos[q] : undefined;
  }

  /** Ordem de preferência, a mesma do Mac e dos outros apps: 4K, FHD/HDR, sem marca, HD, SD. */
  static posicaoDaQualidade(q?: string): number {
    if (q === '4k' || q === 'uhd') return 0;
    if (q === 'fhd' || q === 'hdr') return 1;
    if (q === 'hd') return 3;
    if (q === 'sd') return 4;
    return 2;
  }

  static montarUrl(valor: string, bases: string[]): string {
    const item = valor.trim();
    if (item.startsWith('https://') || item.startsWith('http://')) return item;
    const corte = item.indexOf(':');
    if (corte <= 0 || corte === item.length - 1) return '';
    const indice = parseInt(item.slice(0, corte), 10);
    if (isNaN(indice)) return '';
    const base = bases[indice];
    if (!base) return '';
    const resto = item.slice(corte + 1);
    return resto.includes('.') ? base + resto : `${base}${resto}.mp4`;
  }

  // ===== DESTAQUES DA TELA INICIAL (DESTAQUES.TXT) =====
  static invalidateDestaquesCache(): void {
    if (!this.enderecoSaimo('filmes')) {
      this.destaquesCache = [];
    }
  }

  static getCachedDestaquesSync(): DestaqueFila[] {
    return this.filasDoKids(this.getCachedDestaquesSyncBruto());
  }

  private static getCachedDestaquesSyncBruto(): DestaqueFila[] {
    if (!this.enderecoSaimo('filmes')) {
      return Addons.hasEnabled() ? this.destaquesCache : [];
    }
    if (this.destaquesCache.length > 0) return this.destaquesCache;
    const cached = Storage.getCachedDestaques();
    if (cached && cached.length > 0) {
      this.destaquesCache = cached;
      return cached;
    }
    return [];
  }

  // ===== PERFIL KIDS =====
  // Só títulos com classificação conhecida de Livre até a faixa do perfil (idadeMax; detalhes.txt);
  // sem classificação, escondido. O filtro mora aqui, na leitura do acervo.
  static liberadoNoKids(item: VODItem): boolean {
    if (!ehKids()) return true;
    const d = this.detalheDe(item);
    return !!d && d.idade >= 0 && d.idade <= idadeMaximaKids();
  }

  private static filasDoKids(filas: DestaqueFila[]): DestaqueFila[] {
    if (!ehKids()) return filas;
    return filas.map((f) => ({ ...f, itens: f.itens.filter((i) => this.liberadoNoKids(i)) })).filter((f) => f.itens.length > 0);
  }

  static async fetchDestaques(forceRefresh = false): Promise<DestaqueFila[]> {
    const filas = await this.fetchDestaquesBruto(forceRefresh);
    if (!ehKids()) return filas;
    await this.fetchDetalhes();
    return this.filasDoKids(filas);
  }

  private static async fetchDestaquesBruto(forceRefresh = false): Promise<DestaqueFila[]> {
    if (!this.enderecoSaimo('filmes')) {
      if (!Addons.hasEnabled()) {
        this.destaquesCache = [];
        return [];
      }
      if (!forceRefresh && this.destaquesCache.length > 0) return this.destaquesCache;
      try {
        const addonRails = await Addons.discoverRails();
        this.destaquesCache = addonRails;
        return this.destaquesCache;
      } catch (e) {
        console.warn('[SaimoTV] Falha ao carregar catálogos de addons:', e);
        return this.destaquesCache;
      }
    }

    const destaquesFresh = this.destaquesFetchedAt > 0 && Date.now() - this.destaquesFetchedAt < 5 * 60 * 1000;
    if (!forceRefresh && destaquesFresh && this.destaquesCache.length > 0) return this.destaquesCache;

    const cached = Storage.getCachedDestaques();
    if (cached && cached.length > 0 && this.destaquesCache.length === 0) {
      this.destaquesCache = cached;
    }

    try {
      const url = `${this.getBaseUrl('filmes')}destaques.txt?t=${Math.floor(Date.now() / 300000)}`;
      const res = await fetch(url, { cache: 'no-store' });
      if (!res.ok) return this.destaquesCache;
      const text = await res.text();

      const filas: DestaqueFila[] = [];
      let currentFila: DestaqueFila | null = null;
      let baseCapa = 'https://image.tmdb.org/t/p/w342';

      for (let line of text.split('\n')) {
        line = line.trim();
        if (!line || line.startsWith('#')) continue;

        if (line.startsWith('capa:')) {
          baseCapa = line.substring(5).trim();
        } else if (line.startsWith('fila\t')) {
          const nomeFila = line.substring(5).trim();
          currentFila = { titulo: nomeFila, itens: [] };
          filas.push(currentFila);
        } else if (currentFila) {
          const cols = line.split('\t');
          if (cols.length < 3) continue;
          const tipo = cols[0].trim();
          const titulo = cols[1].trim();
          const letra = cols[2].trim();
          const ano = cols[3]?.trim() || '';
          const posterRel = cols[4]?.trim() || '';
          const trailer = cols[5]?.trim() || '';
          const isSeries = tipo !== 'f';

          const poster = posterRel ? (posterRel.startsWith('http') ? posterRel : `${baseCapa}${posterRel}`) : '';

          currentFila.itens.push({
            id: `${tipo}_${titulo}`,
            title: titulo,
            letra,
            isSeries,
            year: ano,
            poster,
            trailer,
            genres: [isSeries ? 'Série' : 'Filme'],
          });
        }
      }

      if (filas.length > 0) {
        this.destaquesCache = filas;
        this.destaquesFetchedAt = Date.now();
        Storage.setCachedDestaques(filas);
      }
      return this.destaquesCache;
    } catch (e) {
      console.warn('[SaimoTV] Falha ao carregar destaques.txt:', e);
      return this.destaquesCache;
    }
  }

  // ===== DETALHES (FILTROS DO ON DEMAND) =====
  // Ano, nota, classificação indicativa e popularidade de cada título
  // (detalhes.txt, gerado do TMDB). Chave: "f|título" ou "s|título".
  private static detalhesMap: Map<string, Detalhe> | null = null;
  private static detalhesPedido: Promise<Map<string, Detalhe>> | null = null;

  static detalhesProntos(): boolean {
    return !!this.detalhesMap && this.detalhesMap.size > 0;
  }

  static detalheDe(item: VODItem): Detalhe | undefined {
    const m = this.detalhesMap;
    if (!m) return undefined;
    const k = item.isSeries ? 's|' : 'f|';
    return m.get(k + item.title) || m.get(k + item.title.replace(/\s*\(\d{4}\)\s*$/, ''));
  }

  static fetchDetalhes(): Promise<Map<string, Detalhe>> {
    if (this.detalhesMap) return Promise.resolve(this.detalhesMap);
    if (this.detalhesPedido) return this.detalhesPedido;
    this.detalhesPedido = fetch(`${this.getBaseUrl('filmes')}detalhes.txt`, { cache: 'default' })
      .then((r) => (r.ok ? r.text() : ''))
      .then((texto) => {
        const mapa = new Map<string, Detalhe>();
        for (const linha of texto.split('\n')) {
          if (!linha || linha[0] === '#') continue;
          const c = linha.split('\t');
          if (c.length < 6) continue;
          const idade = c[4] === 'L' ? 0 : c[4] ? parseInt(c[4], 10) : -1;
          mapa.set(`${c[0]}|${c[1]}`, {
            ano: parseInt(c[2], 10) || 0,
            nota: parseFloat(c[3]) || 0,
            idade: isNaN(idade) ? -1 : idade,
            popularidade: parseInt(c[5], 10) || 0,
            pais: (c[6] || '').trim(),
          });
        }
        this.detalhesMap = mapa;
        return mapa;
      })
      .catch(() => new Map<string, Detalhe>())
      .finally(() => { this.detalhesPedido = null; });
    return this.detalhesPedido;
  }

  // ===== NOVELINHAS (minisséries em pé da RedeFlix) =====
  // novelinhas.txt: base e, por novelinha, id, título, pasta, episódios,
  // áudio, capa, gêneros e sinopse. Episódio N = base + pasta + /episode-NNN.mp4.
  private static novelinhasCache: { base: string; lista: Novelinha[] } | null = null;

  static async fetchNovelinhas(): Promise<{ base: string; lista: Novelinha[] }> {
    if (this.novelinhasCache) return this.novelinhasCache;
    if (!this.enderecoSaimo('filmes')) return { base: '', lista: [] };
    try {
      const r = await fetch(`${this.getBaseUrl('filmes')}novelinhas.txt`, { cache: 'default' });
      const texto = r.ok ? await r.text() : '';
      let base = '';
      const lista: Novelinha[] = [];
      for (const linha of texto.split('\n')) {
        if (!linha || linha[0] === '#') continue;
        if (linha.indexOf('base:') === 0) { base = linha.slice(5).trim(); continue; }
        const c = linha.split('\t');
        const episodios = parseInt(c[3], 10) || 0;
        if (c.length < 6 || !episodios) continue;
        lista.push({
          id: c[0], titulo: c[1], pasta: c[2], episodios, dublada: c[4] === 'dub', capa: c[5],
          generos: (c[6] || '').split(',').map((g) => g.trim()).filter(Boolean), sinopse: c[7] || '',
        });
      }
      if (base && lista.length) this.novelinhasCache = { base, lista };
      return { base, lista };
    } catch {
      return { base: '', lista: [] };
    }
  }

  static urlNovelinha(n: Novelinha, ep: number): string {
    const num = String(ep);
    return `${this.novelinhasCache?.base || ''}${n.pasta}/episode-${'000'.slice(num.length) + num}.mp4`;
  }

  // ===== CATEGORIAS (anime, dorama, novela, kids) =====
  // categorias.txt (gerar_categorias.py, pelo país de origem e idioma no TMDB).
  // Só traz títulos do acervo; quem não está nele é filme ou série comum.
  private static categoriasMap: Map<string, string[]> | null = null;
  private static categoriasPedido: Promise<Map<string, string[]>> | null = null;

  static fetchCategorias(): Promise<Map<string, string[]>> {
    if (this.categoriasMap) return Promise.resolve(this.categoriasMap);
    if (this.categoriasPedido) return this.categoriasPedido;
    if (!this.enderecoSaimo('filmes')) return Promise.resolve(new Map());
    this.categoriasPedido = fetch(`${this.getBaseUrl('filmes')}categorias.txt`, { cache: 'default' })
      .then((r) => (r.ok ? r.text() : ''))
      .then((texto) => {
        const mapa = new Map<string, string[]>();
        for (const linha of texto.split('\n')) {
          if (!linha || linha[0] === '#') continue;
          const c = linha.split('\t');
          if (c.length < 3) continue;
          const lista = c[2].split(',').map((x) => x.trim()).filter(Boolean);
          if (lista.length) mapa.set(`${c[0]}|${c[1]}`, lista);
        }
        if (mapa.size) this.categoriasMap = mapa;
        return mapa;
      })
      .catch(() => new Map<string, string[]>())
      .finally(() => { this.categoriasPedido = null; });
    return this.categoriasPedido;
  }

  // ===== COLEÇÕES (Marvel, DC, Star Wars, Pixar, Netflix, temas...) =====
  // colecoes.txt (gerar_colecoes.py, do TMDB): "filtro<TAB>id<TAB>grupo<TAB>rótulo"
  // e depois "tipo<TAB>título<TAB>ids".
  private static colecoesMapa: Map<string, string[]> | null = null;
  private static colecoesLista: { id: string; grupo: string; rotulo: string }[] = [];
  private static colecoesPedido: Promise<{ id: string; grupo: string; rotulo: string }[]> | null = null;

  static fetchColecoes(): Promise<{ id: string; grupo: string; rotulo: string }[]> {
    if (this.colecoesMapa) return Promise.resolve(this.colecoesLista);
    if (this.colecoesPedido) return this.colecoesPedido;
    if (!this.enderecoSaimo('filmes')) return Promise.resolve([]);
    this.colecoesPedido = fetch(`${this.getBaseUrl('filmes')}colecoes.txt`, { cache: 'default' })
      .then((r) => (r.ok ? r.text() : ''))
      .then((texto) => {
        const mapa = new Map<string, string[]>();
        const lista: { id: string; grupo: string; rotulo: string }[] = [];
        for (const linha of texto.split('\n')) {
          if (!linha || linha[0] === '#') continue;
          const c = linha.split('\t');
          if (c[0] === 'filtro' && c.length >= 4) { lista.push({ id: c[1], grupo: c[2], rotulo: c[3].trim() }); continue; }
          if (c.length < 3 || (c[0] !== 'f' && c[0] !== 's')) continue;
          const ids = c[2].split(',').map((x) => x.trim()).filter(Boolean);
          if (ids.length) mapa.set(`${c[0]}|${c[1]}`, ids);
        }
        if (mapa.size) { this.colecoesMapa = mapa; this.colecoesLista = lista; }
        return lista;
      })
      .catch(() => [] as { id: string; grupo: string; rotulo: string }[])
      .finally(() => { this.colecoesPedido = null; });
    return this.colecoesPedido;
  }

  static temColecao(item: VODItem, colecao: string): boolean {
    const m = this.colecoesMapa;
    if (!m) return false;
    const k = item.isSeries ? 's|' : 'f|';
    const lista = m.get(k + item.title) || m.get(k + item.title.replace(/\s*\(\d{4}\)\s*$/, ''));
    return !!lista && lista.includes(colecao);
  }

  static temCategoria(item: VODItem, categoria: string): boolean {
    const m = this.categoriasMap;
    if (!m) return false;
    const k = item.isSeries ? 's|' : 'f|';
    const lista = m.get(k + item.title) || m.get(k + item.title.replace(/\s*\(\d{4}\)\s*$/, ''));
    return !!lista && lista.includes(categoria);
  }

  // ===== FICHAS DO ACERVO COMPLETO =====
  static async fetchFichas(): Promise<VODItem[]> {
    const itens = await this.fetchFichasBruto();
    if (!ehKids()) return itens;
    await this.fetchDetalhes();
    return itens.filter((i) => this.liberadoNoKids(i));
  }

  private static async fetchFichasBruto(): Promise<VODItem[]> {
    if (!this.enderecoSaimo('filmes')) {
      if (Addons.hasEnabled()) {
        if (this.destaquesCache.length === 0) {
          await this.fetchDestaques(true);
        }
        return this.getDestaquesFlat();
      }
      return [];
    }
    const vodFresh = this.vodFetchedAt > 0 && Date.now() - this.vodFetchedAt < 5 * 60 * 1000;
    if (vodFresh && this.vodCache.length > 0) return this.vodCache;
    try {
      const url = `${this.getBaseUrl('filmes')}fichas.txt?t=${Math.floor(Date.now() / 300000)}`;
      const res = await fetch(url, { cache: 'no-store' });
      if (!res.ok) return this.vodCache;
      const text = await res.text();
      const items: VODItem[] = [];
      const lines = text.split('\n');
      const nextFichas = new Map<string, { tmdbId?: number; poster?: string; genres: string[] }>();

      for (const line of lines) {
        if (!line || line[0] === '#' || line.startsWith('capa:')) continue;
        const p = line.split('\t');
        if (p.length < 5) continue;
        const isSeries = p[0] === 's';
        const title = p[1].trim();
        const tmdbId = parseInt(p[2]) || undefined;
        let poster = p[3].trim();
        if (poster && !poster.startsWith('http')) {
          poster = `https://image.tmdb.org/t/p/w500${poster}`;
        }
        const genres = p[4].split(',').map((g) => g.trim());

        // Extrai a letra do título
        const primeiraLetra = title.normalize('NFD').replace(/[\u0300-\u036f]/g, '').charAt(0).toUpperCase();
        const letra = /[A-Z]/.test(primeiraLetra) ? primeiraLetra : '#';

        const item: VODItem = {
          id: `${isSeries ? 's' : 'f'}_${title}`,
          title,
          letra,
          isSeries,
          tmdbId,
          poster,
          genres,
        };

        items.push(item);
        nextFichas.set(title, { tmdbId, poster, genres });
      }
      if (items.length > 0) {
        this.vodCache = items;
        this.fichasMap = nextFichas;
        this.vodFetchedAt = Date.now();
      }
      return this.vodCache;
    } catch {
      return this.vodCache;
    }
  }

  static getDestaquesFlat(): VODItem[] {
    const filas = this.getCachedDestaquesSync();
    const map = new Map<string, VODItem>();
    for (const f of filas) {
      for (const item of f.itens) {
        if (!map.has(item.title)) {
          map.set(item.title, item);
        }
      }
    }
    return Array.from(map.values());
  }

  static getSearchPool(): VODItem[] {
    const daLista = ListaVod.itens().filter((i) => this.liberadoNoKids(i));
    if (this.vodCache.length > 0) return this.vodCache.filter((i) => this.liberadoNoKids(i)).concat(daLista);
    return this.getDestaquesFlat().concat(daLista);
  }

  // ===== RESOLUÇÃO REAL DE FONTES DE FILME =====
  static async resolveMovieSources(item: VODItem): Promise<string[]> {
    if (item.sources && item.sources.length > 0) return item.sources;
    if (!this.enderecoSaimo('filmes')) return item.sources || [];

    const bases = await this.fetchBases();
    const letra = item.letra || item.title.charAt(0).toUpperCase();
    const gaveta = /[A-Z]/.test(letra) ? letra : '#';

    try {
      const url = `${this.getBaseUrl('filmes')}filmes-${gaveta}.txt?t=${Date.now()}`;
      const res = await fetch(url);
      if (!res.ok) return [];
      const text = await res.text();

      const marcas = await this.fetchMarcas(bases);
      const linhas = text.split('\n');
      // O título exato primeiro; "Anônimo" não pode pegar a linha de "Anônimo (2011)".
      const linha = linhas.find((l) => l.split('\t')[0].trim() === item.title)
        ?? linhas.find((l) => l.split('\t')[0].trim().startsWith(`${item.title} (`));
      if (linha) {
        const p = linha.split('\t');
        // Mesma ordem de todos os apps: dublado antes do legendado e, em cada versão,
        // a fonte de maior resolução primeiro (ordem do catálogo entre as iguais).
        const versoes = p.slice(1).map((c) => c.trim()).filter((c) => c.indexOf('=') > 0)
          .sort((a, b) => (a.startsWith('leg=') ? 1 : 0) - (b.startsWith('leg=') ? 1 : 0));
        const sources: string[] = [];
        for (const campo of versoes) {
          const urls = campo.substring(campo.indexOf('=') + 1).split(',')
            .map((u) => this.montarUrl(u, bases)).filter(Boolean)
            .map((url, i) => ({ url, i, pos: this.posicaoDaQualidade(marcas.get(url)) }))
            .sort((a, b) => a.pos - b.pos || a.i - b.i)
            .map((x) => x.url);
          sources.push(...urls);
        }
        item.sources = sources;
        return sources;
      }
    } catch (e) {
      console.warn(`[SaimoTV] Falha ao resolver fontes do filme ${item.title}:`, e);
    }

    return item.sources || [];
  }

  // ===== RESOLUÇÃO REAL DE EPISÓDIOS DE SÉRIES =====
  static async resolveSeriesEpisodes(item: VODItem): Promise<void> {
    if (item.seasons && item.seasons.length > 0) return;
    if (item.lista) { await ListaVod.episodios(item); return; }

    if (!this.enderecoSaimo('filmes')) {
      if (Addons.hasEnabled()) {
        await Addons.resolveSeriesEpisodes(item);
      }
      return;
    }

    const bases = await this.fetchBases();
    const letra = item.letra || item.title.charAt(0).toUpperCase();
    const gaveta = /[A-Z]/.test(letra) ? letra : '#';

    try {
      // 1. Descobre o pedaço da série em series-{gaveta}.txt
      const indexUrl = `${this.getBaseUrl('filmes')}series-${gaveta}.txt?t=${Date.now()}`;
      const indexRes = await fetch(indexUrl);
      if (!indexRes.ok) return;
      const indexText = await indexRes.text();

      let pedaco = 0;
      const normSerie = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/\s*\(\d{4}\)\s*$/, '').trim();
      const alvoNorm = normSerie(item.title);
      let tituloNoIndice = item.title;
      for (const line of indexText.split('\n')) {
        const parts = line.split('\t');
        if (parts.length >= 3) {
          const cand = parts[0].trim();
          if (cand === item.title || normSerie(cand) === alvoNorm) {
            pedaco = parseInt(parts[2].trim(), 10) || 0;
            tituloNoIndice = cand;
            break;
          }
        }
      }

      // 2. Baixa o pedaço series-{gaveta}-{pedaco}.txt
      const sliceUrl = `${this.getBaseUrl('filmes')}series-${gaveta}-${pedaco}.txt?t=${Date.now()}`;
      const sliceRes = await fetch(sliceUrl);
      if (!sliceRes.ok) return;
      const sliceText = await sliceRes.text();

      const seasonsMap = new Map<number, Map<number, { title: string; sources: string[] }>>();
      let dentroDaSerie = false;

      for (const line of sliceText.split('\n')) {
        if (line.startsWith('@')) {
          if (dentroDaSerie) break;
          const identity = line.substring(1).split('\t')[0].trim();
          if (identity === tituloNoIndice || identity === item.title || normSerie(identity) === alvoNorm) {
            dentroDaSerie = true;
          }
          continue;
        }

        if (!dentroDaSerie) continue;

        const cols = line.split('\t');
        if (cols.length < 4) continue;

        const temporadaNum = parseInt(cols[0].trim(), 10) || 1;
        const episodioNum = parseInt(cols[1].trim(), 10) || 1;
        const urlsRaw = cols[3].split(',');
        const urls: string[] = [];

        for (const u of urlsRaw) {
          const finalUrl = this.montarUrl(u, bases);
          if (finalUrl) urls.push(finalUrl);
        }

        if (!seasonsMap.has(temporadaNum)) {
          seasonsMap.set(temporadaNum, new Map());
        }

        if (!seasonsMap.get(temporadaNum)!.has(episodioNum)) {
          seasonsMap.get(temporadaNum)!.set(episodioNum, {
            title: `Episódio ${episodioNum}`,
            sources: urls,
          });
        } else {
          seasonsMap.get(temporadaNum)!.get(episodioNum)!.sources.push(...urls);
        }
      }

      const seasonsResult: Json[] = [];
      seasonsMap.forEach((epsMap, seasonNum) => {
        const episodesList: Json[] = [];
        epsMap.forEach((epData, epNum) => {
          episodesList.push({
            episodeNumber: epNum,
            title: epData.title,
            sources: epData.sources,
          });
        });
        episodesList.sort((a, b) => a.episodeNumber - b.episodeNumber);
        seasonsResult.push({
          seasonNumber: seasonNum,
          episodes: episodesList,
        });
      });

      seasonsResult.sort((a, b) => a.seasonNumber - b.seasonNumber);
      item.seasons = seasonsResult;
    } catch (e) {
      console.warn(`[SaimoTV] Falha ao resolver episódios de ${item.title}:`, e);
    }
  }

  private static idsPorTitulo: Map<string, number> = new Map();

  /** Id do TMDB de um título que o catálogo não traz; 0 quando não acha com segurança. */
  private static async buscarTmdbPorTitulo(item: VODItem): Promise<number> {
    const norm = (t: string) => t.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
    const limpo = String(item.title || '')
      .replace(/\[[^\]]*\]|\([^)]*\)/g, ' ')
      .replace(/\b(4k|uhd|fhd|hd|sd|dublado|legendado|dual|leg|dub)\b/gi, ' ')
      .replace(/\s+/g, ' ')
      .trim();
    if (!limpo) return 0;
    const ano = String(item.year || '').match(/\d{4}/)?.[0] || '';
    const tipo = item.isSeries ? 'tv' : 'movie';
    const chave = `${tipo}|${norm(limpo)}|${ano}`;
    const guardado = this.idsPorTitulo.get(chave);
    if (guardado !== undefined) return guardado;
    let id = 0;
    try {
      const anoParam = ano ? `&${item.isSeries ? 'first_air_date_year' : 'year'}=${ano}` : '';
      const url = `${this.TMDB_BASE}/search/${tipo}?api_key=${this.TMDB_KEY}&language=pt-BR&include_adult=false&query=${encodeURIComponent(limpo)}${anoParam}`;
      const res = await fetch(url);
      if (res.ok) {
        const dados = await res.json();
        const alvo = norm(limpo);
        for (const r of dados.results || []) {
          const nomes = [r.title, r.name, r.original_title, r.original_name].filter(Boolean).map((n: string) => norm(n));
          if (nomes.some((n: string) => n === alvo || (n.length > 3 && (n.indexOf(alvo) === 0 || alvo.indexOf(n) === 0)))) { id = r.id; break; }
        }
      }
    } catch { /* sem rede: tenta de novo na próxima vez */ return 0; }
    this.idsPorTitulo.set(chave, id);
    return id;
  }

  /**
   * Garante o id do TMDB do título, pelo catálogo ou pelo nome e ano. As
   * legendas dependem dele, e o player pode abrir antes de a ficha buscá-lo
   * (ou sem passar pela ficha, pelo "Continuar assistindo").
   */
  static async garantirTmdb(item: VODItem): Promise<void> {
    if (item.tmdbId) return;
    const ficha = this.fichasMap.get(item.title);
    if (ficha?.tmdbId) { item.tmdbId = ficha.tmdbId; return; }
    // O ano costuma vir só no nome: "Matrix (1999)".
    const ano = item.year || (item.title.match(/\((\d{4})\)\s*$/)?.[1] ?? '');
    const achado = await this.buscarTmdbPorTitulo({ ...item, year: ano } as VODItem).catch(() => 0);
    if (achado) item.tmdbId = achado;
  }

  // ===== ENRIQUECIMENTO TMDB (SINOPSE, BACKDROP, ELENCO) =====
  static async fetchTMDBDetails(item: VODItem): Promise<void> {
    const ficha = this.fichasMap.get(item.title);
    if (ficha?.tmdbId) item.tmdbId = ficha.tmdbId;

    if (!item.tmdbId && item.imdbId) {
      const bridge = await resolveImdbToTmdb(item.imdbId, item.isSeries ? 'series' : 'movie').catch(() => null);
      if (bridge) {
        item.tmdbId = bridge.tmdbId;
      }
    }

    // Título de lista própria, que o catálogo não conhece: procura pelo nome.
    // Sem o id não há temporadas com imagem nem elenco, e os episódios
    // ficavam todos com a capa.
    if (!item.tmdbId) {
      const achado = await this.buscarTmdbPorTitulo(item).catch(() => 0);
      if (achado) item.tmdbId = achado;
    }

    if (!item.tmdbId) return;

    try {
      const type = item.isSeries ? 'tv' : 'movie';
      const url = `${this.TMDB_BASE}/${type}/${item.tmdbId}?api_key=${this.TMDB_KEY}&language=pt-BR&append_to_response=credits,external_ids,${item.isSeries ? 'content_ratings' : 'release_dates'}`;
      const res = await fetch(url);
      if (!res.ok) return;
      const data = await res.json();

      if (data.external_ids?.imdb_id && !item.imdbId) {
        item.imdbId = data.external_ids.imdb_id;
      }

      item.overview = data.overview || item.overview;
      item.rating = data.vote_average || item.rating;
      if (data.belongs_to_collection?.id) item.colecaoTmdb = data.belongs_to_collection.id;

      if (data.backdrop_path) {
        item.backdrop = `https://image.tmdb.org/t/p/w1280${data.backdrop_path}`;
      }
      if (data.poster_path && !item.poster) {
        item.poster = `https://image.tmdb.org/t/p/w500${data.poster_path}`;
      }

      if (data.genres && Array.isArray(data.genres)) {
        item.genres = data.genres.map((g: Json) => g.name);
      }

      // Dados extras para a ficha: duração, país, direção, classificação...
      const extras: { rotulo: string; valor: string }[] = [];
      const add = (rotulo: string, valor: unknown) => {
        const v = Array.isArray(valor) ? valor.filter(Boolean).join(', ') : valor == null ? '' : String(valor);
        if (v.trim()) extras.push({ rotulo, valor: v.trim() });
      };
      const dataBr = (iso?: string) => {
        const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso || '');
        return m ? `${m[3]}/${m[2]}/${m[1]}` : '';
      };
      const classif = (): string => {
        try {
          if (item.isSeries) {
            const l = data.content_ratings?.results || [];
            return (l.find((r: Json) => r.iso_3166_1 === 'BR') || {}).rating || '';
          }
          const l = data.release_dates?.results || [];
          const br = l.find((r: Json) => r.iso_3166_1 === 'BR');
          const c = (br?.release_dates || []).map((r: Json) => r.certification).find((x: string) => x);
          return c || '';
        } catch { return ''; }
      };
      const dir = (data.credits?.crew || []).filter((c: Json) => c.job === 'Director').map((c: Json) => c.name);
      const roteiro = (data.credits?.crew || []).filter((c: Json) => ['Writer', 'Screenplay', 'Story'].indexOf(c.job) >= 0).map((c: Json) => c.name);
      if (data.tagline) item.tagline = data.tagline;
      if (!item.isSeries) {
        if (data.runtime) { item.duration = `${Math.floor(data.runtime / 60)}h ${data.runtime % 60}min`; add('Duração', item.duration); }
        add('Lançamento', dataBr(data.release_date));
        add('Direção', dir.slice(0, 3));
        add('Roteiro', roteiro.filter((n: string, i: number, a: string[]) => a.indexOf(n) === i).slice(0, 3));
      } else {
        add('Criação', (data.created_by || []).map((c: Json) => c.name).slice(0, 3));
        add('Temporadas', data.number_of_seasons ? `${data.number_of_seasons} (${data.number_of_episodes || '?'} episódios)` : '');
        const rt = (data.episode_run_time || [])[0];
        if (rt) add('Duração do episódio', `${rt} min`);
        add('Estreia', dataBr(data.first_air_date));
        add('Situação', ({ 'Returning Series': 'Em exibição', Ended: 'Encerrada', Canceled: 'Cancelada', 'In Production': 'Em produção' } as Json)[data.status] || data.status);
        add('Emissora', (data.networks || []).map((n: Json) => n.name).slice(0, 3));
      }
      const cl = classif();
      add('Classificação', /^\d+$/.test(cl) ? `${cl} anos` : cl === 'L' ? 'Livre' : cl);
      // Nomes em português quando a TV sabe (Intl.DisplayNames); senão, o do TMDB.
      const nomeDe = (tipo: 'region' | 'language', cod: string, padrao: string): string => {
        try {
          const DN = (Intl as Json).DisplayNames;
          return DN ? new DN(['pt-BR'], { type: tipo }).of(cod) || padrao : padrao;
        } catch { return padrao; }
      };
      add('Países', (data.production_countries || []).map((c: Json) => nomeDe('region', c.iso_3166_1, c.name)).slice(0, 3));
      add('Idioma original', data.original_language ? nomeDe('language', data.original_language, String(data.original_language).toUpperCase()) : '');
      if (data.original_title && data.original_title !== item.title) add('Título original', data.original_title);
      else if (data.original_name && data.original_name !== item.title) add('Título original', data.original_name);
      add('Estúdios', (data.production_companies || []).map((c: Json) => c.name).slice(0, 3));
      item.extras = extras;

      if (data.credits?.cast && Array.isArray(data.credits.cast)) {
        item.cast = data.credits.cast.slice(0, 15).map((c: Json) => ({
          id: c.id,
          name: c.name,
          character: c.character,
          photo: c.profile_path ? `https://image.tmdb.org/t/p/w185${c.profile_path}` : undefined,
        }));
      }
    } catch { /* melhor esforço: segue sem */ }
  }

  /** Perfil de uma pessoa e tudo em que ela atuou (TMDB). */
  static async fetchTMDBPessoa(id: number): Promise<{
    nome: string; foto?: string; biografia: string; dados: string[];
    creditos: { tmdbId: number; titulo: string; serie: boolean; papel: string }[];
  } | null> {
    try {
      const url = `${this.TMDB_BASE}/person/${id}?api_key=${this.TMDB_KEY}&language=pt-BR&append_to_response=combined_credits`;
      const res = await fetch(url);
      if (!res.ok) return null;
      const d = await res.json();
      const dataBr = (iso?: string) => {
        const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso || '');
        return m ? `${m[3]}/${m[2]}/${m[1]}` : '';
      };
      const dados: string[] = [];
      const depto: Record<string, string> = { Acting: 'Atuação', Directing: 'Direção', Writing: 'Roteiro', Production: 'Produção' };
      if (d.known_for_department) dados.push(depto[d.known_for_department] || d.known_for_department);
      if (d.birthday) {
        const nasc = parseInt(String(d.birthday).slice(0, 4), 10);
        const morr = d.deathday ? parseInt(String(d.deathday).slice(0, 4), 10) : 0;
        dados.push(morr ? `${nasc} – ${morr}` : `${dataBr(d.birthday)} · ${new Date().getFullYear() - nasc} anos`);
      }
      if (d.place_of_birth) dados.push(d.place_of_birth);
      const cast: Json[] = (d.combined_credits?.cast || []).slice().sort((a: Json, b: Json) => (b.popularity || 0) - (a.popularity || 0));
      return {
        nome: d.name || '',
        foto: d.profile_path ? `https://image.tmdb.org/t/p/w342${d.profile_path}` : undefined,
        biografia: d.biography || '',
        dados,
        creditos: cast.map((c) => ({
          tmdbId: c.id, titulo: c.title || c.name || '', serie: c.media_type === 'tv', papel: c.character || '',
        })),
      };
    } catch { return null; }
  }

  /**
   * Sugestões para um título. Primeiro os outros filmes da mesma coleção do
   * TMDB (trilogia, saga), na ordem de lançamento: a recomendação dele sozinha
   * costuma deixar as continuações de fora. Depois o "quem viu este também viu"
   * (ou os similares, quando o título é pouco visto).
   */
  static async fetchTMDBRecomendados(item: VODItem): Promise<{
    tmdbId: number; titulo: string; serie: boolean; ano: string; poster: string;
  }[]> {
    if (!item.tmdbId) return [];
    const tipo = item.isSeries ? 'tv' : 'movie';
    const pedir = async (caminho: string): Promise<Json> => {
      try {
        const res = await fetch(`${this.TMDB_BASE}/${caminho}?api_key=${this.TMDB_KEY}&language=pt-BR&page=1`);
        return res.ok ? await res.json() : null;
      } catch { return null; }
    };
    const lista = (d: Json, campo: string): Json[] => (d && Array.isArray(d[campo]) ? d[campo] : []);
    const data = (r: Json) => String(r.release_date || r.first_air_date || '');

    const [colecao, recomendados] = await Promise.all([
      !item.isSeries && item.colecaoTmdb ? pedir(`collection/${item.colecaoTmdb}`) : Promise.resolve(null),
      pedir(`${tipo}/${item.tmdbId}/recommendations`),
    ]);
    // Sem data (ainda não lançado) vai para o fim da saga.
    const daSaga = lista(colecao, 'parts').slice().sort((a, b) => (data(a) || '9999').localeCompare(data(b) || '9999'));
    let outros = lista(recomendados, 'results');
    if (outros.length === 0) outros = lista(await pedir(`${tipo}/${item.tmdbId}/similar`), 'results');

    const vistos = new Set<number>([item.tmdbId]);
    const saida: { tmdbId: number; titulo: string; serie: boolean; ano: string; poster: string }[] = [];
    for (const r of daSaga.concat(outros)) {
      if (!r || !r.id || r.adult || !(r.title || r.name) || vistos.has(r.id)) continue;
      vistos.add(r.id);
      saida.push({
        tmdbId: r.id,
        titulo: r.title || r.name,
        serie: item.isSeries,
        ano: data(r).slice(0, 4),
        poster: r.poster_path ? `https://image.tmdb.org/t/p/w342${r.poster_path}` : '',
      });
    }
    return saida;
  }

  /** Imagens, títulos e sinopses reais dos episódios de uma temporada (TMDB). */
  static async fetchTMDBSeason(item: VODItem, seasonIdx: number): Promise<boolean> {
    const season = item.seasons?.[seasonIdx];
    if (!item.tmdbId || !season) return false;
    if (season.episodes.some((e) => e.temaDoTmdb)) return false;
    try {
      const url = `${this.TMDB_BASE}/tv/${item.tmdbId}/season/${season.seasonNumber}?api_key=${this.TMDB_KEY}&language=pt-BR`;
      const res = await fetch(url);
      if (!res.ok) return false;
      const data = await res.json();
      const porNumero = new Map<number, Json>();
      for (const e of data.episodes || []) porNumero.set(e.episode_number, e);
      for (const ep of season.episodes) {
        const t = porNumero.get(ep.episodeNumber);
        ep.temaDoTmdb = true;
        if (!t) continue;
        if (t.still_path) ep.thumb = `https://image.tmdb.org/t/p/w300${t.still_path}`;
        if (t.overview) ep.overview = t.overview;
        if (t.runtime) ep.duracao = `${t.runtime} min`;
        if (t.air_date) { const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(t.air_date); if (m) ep.data = `${m[3]}/${m[2]}/${m[1]}`; }
        // Título genérico ("Episódio 3") ou vazio: usa o do TMDB.
        if (t.name && (!ep.title || /^epis[óo]dio\s*\d+$/i.test(ep.title.trim()))) ep.title = t.name;
      }
      return true;
    } catch { return false; }
  }

  // ===== EVENTOS ESPORTIVOS =====
  static async fetchSportsEvents(): Promise<SportsEvent[]> {
    try {
      // Agenda do Saimo (nenhum site de streaming de terceiros é consultado).
      const res = await fetch('https://saimo-tv.pages.dev/eventos-extra.json');
      if (!res.ok) return [];
      const json = await res.json();
      if (!Array.isArray(json)) return [];
      const agora = Date.now();
      const limpar = (t: string) =>
        t
          .normalize('NFD')
          .replace(/[\u0300-\u036f]/g, '')
          .toLowerCase()
          .replace(/\b(fhd|uhd|4k|hd|sd|h265|hevc|br|pt|tv)\b/g, '')
          .replace(/[^a-z0-9]/g, '');
      const canais = await this.fetchChannels();
      const grande = (u: string) => (u || '').replace('w_34,h_34', 'w_256,h_256');
      const saida: SportsEvent[] = [];
      for (const j of json) {
        if (!j.teams) continue;
        const players = Array.isArray(j.players) ? j.players : [];
        let canal: Channel | undefined;
        for (const p of players) {
          const apelido = limpar(String(p || '').split('/').pop() || '');
          if (!apelido) continue;
          canal =
            canais.find((c) => limpar(c.name) === apelido) ||
            canais.find((c) => limpar(c.name).includes(apelido));
          if (canal) break;
        }
        const inicio = new Date(j.time_start).getTime();
        const fim = j.time_end ? new Date(j.time_end).getTime() : inicio + 7200000;
        if (fim <= agora) continue;
        saida.push({
          id: `jogo_${j.id}`,
          homeTeam: j.teams.home.name,
          awayTeam: j.teams.away.name,
          homeShield: grande(j.teams.home.image),
          awayShield: grande(j.teams.away.image),
          league: j.league?.name || '',
          startTime: inicio,
          channelName: canal ? canal.name : '',
          isLive: agora >= inicio,
        });
      }
      return saida.sort((a, b) => a.startTime - b.startTime);
    } catch {
      return [];
    }
  }

  /** Mesmos estilos da TV Box: rádio que cabe em dois fica no primeiro. */
  private static estiloDaRadio(nome: string): string {
    const n = `${nome.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()} `;
    const estilos: [string, string[]][] = [
      ['Rock', ['rock', 'metal', 'kiss', 'punk']],
      ['Notícias e esporte', ['news', 'noticia', 'cbn', 'gaucha', 'itatiaia', 'tupi', 'esporte', 'jornal', 'bandnews', 'radio globo', 'eldorado', 'bandeirantes']],
      ['Gospel e católicas', ['gospel', 'evangel', 'catolic', 'crista', 'louvor', 'aleluia', 'cancao nova', 'novo tempo', 'aparecida', 'fe ', 'deus', 'jesus', 'igreja', 'biblia']],
      ['Pop e hits', ['pop', 'hits', 'dance', 'mix', 'jovem pan', 'transamerica', 'energia', 'eletro', 'club', 'pulse', 'top']],
      ['Sertanejo, MPB e samba', ['sertanej', 'mpb', 'samba', 'pagode', 'forro', 'nativa', 'caipira', 'brega', 'axe', 'piseiro', 'moda de viola']],
      ['Clássica e jazz', ['classic', 'jazz', 'cultura', 'educativa', 'universit', 'instrumental', 'blues', 'lounge']],
    ];
    const achado = estilos.find(([, palavras]) => palavras.some((p) => n.includes(p)));
    return achado ? achado[0] : 'Outras';
  }

  static async fetchRadios(): Promise<RadioStation[]> {
    try {
      const url = `${this.getBaseUrl('canais')}radios.txt?t=${Date.now()}`;
      const res = await fetch(url);
      if (!res.ok) return [];
      const text = await res.text();
      const radios: RadioStation[] = [];

      for (const line of text.split('\n')) {
        if (!line.trim() || line.startsWith('#')) continue;
        const parts = line.split('|');
        if (parts.length >= 2) {
          radios.push({ name: parts[0].trim(), url: parts[1].trim(), logo: parts[2]?.trim() || '', genre: parts[3]?.trim() || this.estiloDaRadio(parts[0]), uf: parts[4]?.trim() || undefined });
        }
      }
      return radios;
    } catch {
      return [];
    }
  }
}

// Lista editada nova ou vinda da conta: a grade se refaz sozinha.
aoMudarPersonalizado(() => { if (Api.getCachedChannelsSync().length) Api.reaplicarEditadas(); });
