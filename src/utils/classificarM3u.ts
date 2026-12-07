/**
 * Classificação de itens de listas .m3u / Xtream do usuário:
 *   1. Separa canais ao vivo de filmes e episódios de séries (nunca mistura VOD nos canais).
 *   2. Agrupa filmes (com versões dub/leg) e séries (com temporadas e episódios) para o On Demand.
 *   3. Resolve a categoria certa de cada canal ao vivo: usa as categorias do Saimo quando existem
 *      e aproveita as categorias da própria lista quando o Saimo não tem aquela categoria.
 */

import { chaveDoNome, ehRestrito, type CanalLido } from './leitorM3u.ts';

export interface MarcaEpisodio {
  temporada: number;
  episodio: number;
  inicio: number;
  forte: boolean;
}

export type TipoItemM3u =
  | { tipo: 'canal' }
  | { tipo: 'filme' }
  | { tipo: 'episodio'; marca: MarcaEpisodio };

export interface ItemVodM3u {
  tipo: 'filme' | 'episodio';
  marca?: MarcaEpisodio;
  nome: string;
  grupo: string;
  url: string;
  logo: string | null;
}

export interface FilmeLista {
  titulo: string;
  ano: string;
  letra: string;
  capa: string;
  generos: string[];
  categorias: ('anime' | 'dorama' | 'novela' | 'kids')[];
  fontes: Record<string, string[]>;
}

export interface EpisodioLista {
  temporada: number;
  numero: number;
  versao: string;
  urls: string[];
}

export interface SerieLista {
  titulo: string;
  ano: string;
  letra: string;
  capa: string;
  generos: string[];
  categorias: ('anime' | 'dorama' | 'novela' | 'kids')[];
  episodios: EpisodioLista[];
}

export interface AcervoDaLista {
  filmes: FilmeLista[];
  series: SerieLista[];
}

const EXT_VIDEO = new Set([
  'mp4', 'mkv', 'avi', 'mov', 'wmv', 'flv', 'webm', 'm4v', 'mpg', 'mpeg', '3gp', 'divx', 'ogv', 'vob',
]);
const TIPO_CANAL = new Set(['live', 'channel', 'tv', 'radio']);
const TIPO_FILME = new Set(['movie', 'movies', 'vod', 'film', 'filme']);
const TIPO_SERIE = new Set(['series', 'serie', 'tvshow', 'show', 'episode']);
const SEG_FILME = new Set(['movie', 'movies', 'vod', 'filmes']);
const SEG_SERIE = new Set(['series', 'serie']);
const PALAVRAS_ACERVO = new Set([
  'filme', 'filmes', 'movie', 'movies', 'vod', 'serie', 'series', 'novela', 'novelas',
  'anime', 'animes', 'dorama', 'doramas', 'temporada', 'temporadas', 'lancamento',
  'lancamentos', 'coletanea', 'colecao', 'cinema',
]);
const TAGS_LEG = new Set(['l', 'leg', 'legendado', 'legendada', 'sub', 'subtitled']);
const TAGS_DUB = new Set(['d', 'dub', 'dublado', 'dublada', 'nac', 'nacional', 'dual']);
const SEPARADORES_FIM = /[\s\-:|._([\u2013\u2014]+$/;

/** Minúsculas sem acento, preservando comprimento 1:1 para índices de fatia. */
export function dobrar(texto: string): string {
  let out = '';
  for (const ch of texto) {
    const base = ch.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
    out += base.length === 1 ? base : (base[0] ?? ch.toLowerCase());
  }
  return out;
}

function ehAlnum(c: string | undefined): boolean {
  return !!c && ((c >= 'a' && c <= 'z') || (c >= '0' && c <= '9'));
}

function ehDigito(c: string | undefined): boolean {
  return !!c && c >= '0' && c <= '9';
}

function inicioPalavra(n: string, i: number): boolean {
  return i === 0 || !ehAlnum(n[i - 1]);
}

function lerDigitos(n: string, j: number, max: number): [number, number] | null {
  let k = j;
  while (k < n.length && ehDigito(n[k]) && k - j < max) k++;
  if (k === j || (k < n.length && ehDigito(n[k]))) return null;
  const v = Number(n.slice(j, k));
  return Number.isFinite(v) ? [v, k] : null;
}

function pularChars(n: string, j: number, chars: string): number {
  let k = j;
  while (k < n.length && chars.includes(n[k])) k++;
  return k;
}

const PALAVRAS_EP = ['episodio', 'episode', 'capitulo', 'cap', 'ep'];

function palavraDeEpisodio(n: string, j: number): number | null {
  for (const p of PALAVRAS_EP) {
    if (!n.startsWith(p, j)) continue;
    let k = j + p.length;
    if (k < n.length && n[k] >= 'a' && n[k] <= 'z') continue;
    k = pularChars(n, k, '.');
    k = pularChars(n, k, ' ');
    const lido = lerDigitos(n, k, 4);
    if (lido) return lido[0];
  }
  return null;
}

/** Detecta S01E02, T01E02, Temporada 1 Episódio 2, 1x02 ou Ep 12. */
export function marcaEpisodio(nome: string): MarcaEpisodio | null {
  const n = dobrar(nome);
  for (let i = 0; i < n.length; i++) {
    const c = n[i];
    if ((c !== 's' && c !== 't') || !inicioPalavra(n, i)) continue;
    const tLido = lerDigitos(n, i + 1, 3);
    if (!tLido) continue;
    const [t, j0] = tLido;
    let j = pularChars(n, j0, ' ._-');
    if (j < n.length && (n[j] === 'e' || (c === 's' && n[j] === 'x'))) {
      j++;
      if (j < n.length && n[j] === 'p') j++;
      j = pularChars(n, j, ' .');
      const eLido = lerDigitos(n, j, 4);
      if (eLido) return { temporada: t, episodio: eLido[0], inicio: i, forte: true };
    }
  }

  for (let i = 0; i < n.length; i++) {
    if (!inicioPalavra(n, i)) continue;
    for (const p of ['temporada', 'season']) {
      if (!n.startsWith(p, i)) continue;
      const j0 = pularChars(n, i + p.length, ' ');
      const tLido = lerDigitos(n, j0, 3);
      if (!tLido) continue;
      const [t, j] = tLido;
      const lim = Math.min(j + 14, n.length);
      for (let k = j; k < lim; k++) {
        if (!inicioPalavra(n, k)) continue;
        const e = palavraDeEpisodio(n, k);
        if (e !== null) return { temporada: t, episodio: e, inicio: i, forte: true };
      }
    }
  }

  for (let i = 1; i < n.length; i++) {
    if (!ehDigito(n[i]) || !inicioPalavra(n, i)) continue;
    let k = i;
    while (k < n.length && ehDigito(n[k])) k++;
    if (k === i || k - i > 2 || k >= n.length || n[k] !== 'x') continue;
    const t = Number(n.slice(i, k));
    const eLido = lerDigitos(n, k + 1, 3);
    if (eLido && (eLido[1] === n.length || !ehAlnum(n[eLido[1]]))) {
      return { temporada: t, episodio: eLido[0], inicio: i, forte: true };
    }
  }

  for (let i = 0; i < n.length; i++) {
    if (!inicioPalavra(n, i)) continue;
    const e = palavraDeEpisodio(n, i);
    if (e !== null) return { temporada: 1, episodio: e, inicio: i, forte: false };
  }

  return null;
}

function segmentosCaminho(url: string): string[] {
  let u = url.split('#')[0].split('?')[0];
  const idx = u.indexOf('://');
  if (idx >= 0) {
    const resto = u.slice(idx + 3);
    const bar = resto.indexOf('/');
    u = bar >= 0 ? resto.slice(bar + 1) : '';
  }
  return u.toLowerCase().split('/').filter(Boolean);
}

function extensaoVideo(segUltimo: string | undefined): boolean {
  if (!segUltimo) return false;
  const p = segUltimo.lastIndexOf('.');
  return p >= 0 && EXT_VIDEO.has(segUltimo.slice(p + 1).toLowerCase());
}

function eh24HorasOuAoVivo(texto: string): boolean {
  const g = dobrar(texto);
  return /\b24\s*h|\b24\s*horas|24\/7|\bao\s*vivo\b/.test(g);
}

function grupoDeAcervo(grupo: string): boolean {
  if (!grupo || eh24HorasOuAoVivo(grupo)) return false;
  const g = dobrar(grupo);
  const palavras = g.split(/[^a-z0-9]+/).filter(Boolean);
  if (palavras.some((w) => w === 'canal' || w === 'canais' || w === 'live' || w === 'tv')) return false;
  return palavras.some((w) => PALAVRAS_ACERVO.has(w));
}

/** Grupo explicitamente subdividido de VOD, ex.: "Filmes | Comédia", "VOD: Ação", "Lançamentos". */
function grupoExplicitoDeFilme(grupo: string): boolean {
  if (!grupoDeAcervo(grupo)) return false;
  const g = dobrar(grupo).trim();
  // "Filmes e Séries" puro sem subgrupo costuma ser prateleira de canais pagos (HBO, Telecine)
  if (/^filmes?\s*(e|&|\/)\s*series?$/.test(g)) return false;
  if (/\b(vod|lancamentos?|coletanea|colecao|dublados?|legendados?)\b/.test(g)) return true;
  if (/^(filmes?|movies?|cinema)\s*[|:>/\-–]/.test(g)) return true;
  return false;
}

const NOMES_CANAIS_FILMES = /\b(telecine|hbo|megapix|cinemax|space|tnt|warner|sony|axn|amc|paramount\s*(network|channel)|studio\s*universal|universal\s*(tv|premiere|reality)|curta|prime\s*box|cinemonde|tcm|syfy|usa\s*network)\b/;

export function anoNoFim(nome: string): boolean {
  return /\((?:19|20)\d{2}\)\s*$/.test(nome.trim());
}

function anoDoFim(nome: string): string {
  const m = /\(((?:19|20)\d{2})\)\s*$/.exec(nome.trim());
  return m ? m[1] : '';
}

/** Classifica um item de lista M3U em canal ao vivo, filme ou episódio de série. */
export function classificarItem(
  url: string,
  nome: string,
  grupo = '',
  declarado = '',
): TipoItemM3u {
  const m = marcaEpisodio(nome);
  const segs = segmentosCaminho(url);
  const ultimo = segs[segs.length - 1];

  // 1. Arquivo de vídeo (.mp4, .mkv, .avi...) NUNCA é canal ao vivo.
  if (extensaoVideo(ultimo)) {
    return m ? { tipo: 'episodio', marca: m } : { tipo: 'filme' };
  }

  // 2. Tipo explícito declarado na tag #EXTINF (tvg-type / type / media-type)
  const d = declarado.trim().toLowerCase();
  if (TIPO_CANAL.has(d)) return { tipo: 'canal' };

  let acervo = TIPO_FILME.has(d) || TIPO_SERIE.has(d);
  if (!acervo) {
    for (let i = 0; i + 1 < segs.length; i++) {
      const s = segs[i];
      if (SEG_FILME.has(s) || SEG_SERIE.has(s)) { acervo = true; break; }
      if (s === 'live') return { tipo: 'canal' };
    }
    // Canal Xtream sem /live/: /usuario/senha/123(.ts|.m3u8)
    if (!acervo && segs.length === 3) {
      const [num, ext = ''] = segs[2].split('.', 2);
      if (/^\d+$/.test(num) && (ext === '' || ext === 'ts' || ext === 'm3u8')) {
        return { tipo: 'canal' };
      }
    }
  }

  if (acervo) {
    if (m) return { tipo: 'episodio', marca: m };
    if (TIPO_SERIE.has(d) || segs.some((s) => SEG_SERIE.has(s))) {
      return { tipo: 'episodio', marca: { temporada: 1, episodio: 1, inicio: nome.length, forte: false } };
    }
    return { tipo: 'filme' };
  }

  // 3. Marca forte de episódio (S01E02 / T01E02 / 1x02) fora de canais 24h
  if (m && m.forte && !eh24HorasOuAoVivo(`${grupo} ${nome}`)) {
    return { tipo: 'episodio', marca: m };
  }

  // 4. Grupo de acervo VOD (Filmes, Séries, Animes, Novelas...)
  if (grupoDeAcervo(grupo)) {
    if (m) return { tipo: 'episodio', marca: m };
    const limpo = limparTituloVod(nome).nome;
    if (anoNoFim(limpo)) return { tipo: 'filme' };
    if (grupoExplicitoDeFilme(grupo) && !NOMES_CANAIS_FILMES.test(dobrar(limpo))) {
      return { tipo: 'filme' };
    }
  }

  return { tipo: 'canal' };
}

// ───────────────────── limpeza de títulos e montagem do acervo ─────────────────────

function tagRuim(conteudo: string): boolean {
  const t = conteudo.toLowerCase();
  return (
    /\d{3,4}[pi]/i.test(t) ||
    t.includes('not 24/7') ||
    /geo-?blocked/.test(t) ||
    t.includes('backup') ||
    t.includes('vertical') ||
    /\b(sd|hd|fhd|uhd|4k|h264|h265|hevc)\b/.test(t)
  );
}

export function limparTituloVod(bruto: string): { nome: string; versao: string | null } {
  let versao: string | null = null;
  let nome = bruto.trim();

  // Remove extensão de vídeo no final do nome, se houver ("Matrix.mp4")
  const ponto = nome.lastIndexOf('.');
  if (ponto > 0 && EXT_VIDEO.has(nome.slice(ponto + 1).toLowerCase())) {
    nome = nome.slice(0, ponto).trim();
  }

  for (;;) {
    const t = nome.trimEnd();
    const m = /\s*([(\[])([^)\]]*)[)\]]$/.exec(t);
    if (m) {
      const c = dobrar(m[2].trim());
      if (TAGS_LEG.has(c)) { versao = versao ?? 'leg'; nome = t.slice(0, m.index); continue; }
      if (TAGS_DUB.has(c)) { versao = versao ?? 'dub'; nome = t.slice(0, m.index); continue; }
      if (tagRuim(m[2])) { nome = t.slice(0, m.index); continue; }
    }
    const sp = t.lastIndexOf(' ');
    if (sp > 0) {
      const ult = dobrar(t.slice(sp + 1));
      if (ult === 'leg' || ult === 'legendado' || ult === 'legendada') {
        versao = versao ?? 'leg';
        nome = t.slice(0, sp);
        continue;
      }
      if (ult === 'dub' || ult === 'dublado' || ult === 'dublada') {
        versao = versao ?? 'dub';
        nome = t.slice(0, sp);
        continue;
      }
    }
    nome = t;
    break;
  }

  // Tags de versão no meio, ex.: "Matrix [L] (1999)"
  nome = nome.replace(/\s*[(\[]([^)\]]+)[)\]]\s*/g, (trecho, miolo: string) => {
    const c = dobrar(miolo.trim());
    if (TAGS_LEG.has(c)) { versao = versao ?? 'leg'; return ' '; }
    if (TAGS_DUB.has(c)) { versao = versao ?? 'dub'; return ' '; }
    return trecho;
  });

  nome = nome.replace(/\s+/g, ' ').trim();
  // Remove ano duplicado "(2022) (2022)"
  while (anoNoFim(nome)) {
    const antes = nome.slice(0, -6).trim();
    if (anoNoFim(antes) && anoDoFim(antes) === anoDoFim(nome)) nome = antes;
    else break;
  }

  return { nome, versao };
}

function versaoDoGrupo(grupo: string): string {
  return dobrar(grupo).includes('legendad') ? 'leg' : 'dub';
}

export function tituloDoFilme(nome: string, grupo: string): { titulo: string; ano: string; versao: string } {
  const { nome: limpo, versao } = limparTituloVod(nome);
  const ano = anoNoFim(limpo) ? anoDoFim(limpo) : '';
  return { titulo: limpo, ano, versao: versao ?? versaoDoGrupo(grupo) };
}

export function tituloDaSerie(
  nome: string,
  inicioMarca: number,
  grupo: string,
): { titulo: string; ano: string; versao: string } {
  const antes = nome.slice(0, inicioMarca).replace(SEPARADORES_FIM, '').trim();
  const depois = nome.slice(inicioMarca);
  const { nome: t0, versao: v0 } = limparTituloVod(antes);
  let titulo = t0.replace(SEPARADORES_FIM, '').trim();
  const versao = v0 ?? limparTituloVod(depois).versao ?? versaoDoGrupo(grupo);
  let ano = '';
  if (anoNoFim(titulo)) {
    ano = anoDoFim(titulo);
    titulo = titulo.slice(0, -6).replace(SEPARADORES_FIM, '').trim();
  }
  if (!titulo) {
    titulo = limparRotuloGrupo(grupo) || 'Série';
  }
  return { titulo, ano, versao };
}

export function letraDoTitulo(titulo: string): string {
  const d = dobrar(titulo).trimStart();
  const c = d[0];
  return c && c >= 'a' && c <= 'z' ? c.toUpperCase() : '#';
}

/** Limpa prefixos decorativos comuns de grupos IPTV ("CANAIS | ESPORTES" -> "Esportes"). */
export function limparRotuloGrupo(grupo: string | null | undefined): string {
  if (!grupo) return '';
  let g = grupo
    .replace(/[\t\r\n]+/g, ' ')
    .replace(/^[^A-Za-zÀ-ÿ0-9+]+/, '')
    .replace(/[^A-Za-zÀ-ÿ0-9+)]+$/, '')
    .trim();
  // Ex.: "CANAIS | ESPORTES", "FILMES | COMÉDIA", "SÉRIES: NETFLIX", "01 - ABERTOS"
  g = g.replace(/^\d{1,3}\s*[-–.|:]\s*/, '');
  const partes = g.split(/\s*[|›»/]\s*|\s+-\s+/).map((p) => p.trim()).filter(Boolean);
  if (partes.length >= 2) {
    const p0 = dobrar(partes[0]);
    if (/^(canais?|tv|br|brasil|live|filmes?|movies?|vod|series?)$/.test(p0)) {
      g = partes.slice(1).join(' · ');
    }
  }
  if (!g) return '';
  // Se veio TODO EM MAIÚSCULAS (com mais de 4 letras), deixa com iniciais agradáveis preservando siglas
  if (g.length > 4 && g === g.toUpperCase() && /[A-ZÀ-Ý]/.test(g)) {
    const SIGLAS = new Set(['TV', 'HD', 'FHD', 'UHD', '4K', 'SD', 'PPV', 'UFC', 'NBA', 'NFL', 'BBB', 'SBT', 'HBO', 'TNT', 'AMC', 'AXN', 'CNN', 'BBC', 'EUA', 'PT', 'BR', 'RJ', 'SP', 'MG', 'RS', 'PR', 'SC', 'BA', 'PE', 'CE', 'DF', 'GO']);
    g = g
      .toLowerCase()
      .split(/\s+/)
      .map((p, idx) => {
        const up = p.toUpperCase();
        if (SIGLAS.has(up)) return up;
        if (idx > 0 && /^(de|da|do|das|dos|e|em|na|no|para|por|com)$/.test(p)) return p;
        return p.charAt(0).toUpperCase() + p.slice(1);
      })
      .join(' ');
  }
  return g;
}

function categoriasEspeciaisDoGrupo(grupo: string): ('anime' | 'dorama' | 'novela' | 'kids')[] {
  const g = dobrar(grupo);
  const out: ('anime' | 'dorama' | 'novela' | 'kids')[] = [];
  if (/\banimes?\b/.test(g)) out.push('anime');
  if (/\b(doramas?|k-?dramas?|corean)\b/.test(g)) out.push('dorama');
  if (/\bnovelas?\b/.test(g)) out.push('novela');
  if (/\b(infanti[ls]?|kids?|desenhos?|animac(?:ao|oes))\b/.test(g)) out.push('kids');
  return out;
}

/**
 * Separa um texto .m3u bruto em:
 *  - `textoCanais`: M3U contendo apenas os canais ao vivo (para o leitorM3u padrão)
 *  - `itensVod`: todos os filmes e episódios de séries (sem limite de 20 mil canais)
 */
export function separarM3u(texto: string): { textoCanais: string; itensVod: ItemVodM3u[] } {
  const linhasCanais: string[] = ['#EXTM3U'];
  const itensVod: ItemVodM3u[] = [];
  let pendentes: string[] = [];
  let extinf: string | null = null;
  let extgrp = '';

  const lerAtrib = (linha: string, chave: string): string => {
    const rx = new RegExp(`(?:^|[\\s:])${chave.replace(/-/g, '\\-')}="([^"]*)"`, 'i');
    const m = rx.exec(linha);
    return m ? m[1].trim() : '';
  };

  const lerExibido = (linha: string): string => {
    let dentro = false;
    for (let i = 0; i < linha.length; i++) {
      const c = linha[i];
      if (c === '"') dentro = !dentro;
      else if (c === ',' && !dentro) return linha.slice(i + 1).trim();
    }
    return '';
  };

  for (const bruta of texto.replace(/^\uFEFF+/, '').split(/\r\n|\r|\n/)) {
    const linha = bruta.trim();
    if (!linha || linha.toUpperCase().startsWith('#EXTM3U')) continue;
    if (linha.startsWith('#EXTINF')) {
      extinf = linha;
      pendentes = [linha];
      extgrp = '';
      continue;
    }
    if (linha.startsWith('#')) {
      if (linha.startsWith('#EXTGRP:')) extgrp = linha.slice(8).trim();
      pendentes.push(linha);
      continue;
    }

    const barra = linha.indexOf('|');
    const urlSemOpcoes = barra >= 0 && linha.slice(barra + 1).includes('=')
      ? linha.slice(0, barra).trim()
      : linha;

    if (!/^https?:\/\//i.test(urlSemOpcoes)) {
      extinf = null;
      pendentes = [];
      extgrp = '';
      continue;
    }

    const inf = extinf ?? '';
    const nome = (inf ? lerExibido(inf) || lerAtrib(inf, 'tvg-name') || lerAtrib(inf, 'tvg-id') : '') || '';
    let grupo = (inf ? lerAtrib(inf, 'group-title') : '') || extgrp;
    if (grupo.includes(';')) grupo = grupo.split(';')[0].trim();
    const declarado = inf
      ? lerAtrib(inf, 'tvg-type') || lerAtrib(inf, 'type') || lerAtrib(inf, 'media-type')
      : '';

    const cl = classificarItem(urlSemOpcoes, nome, grupo, declarado);
    if (cl.tipo === 'canal') {
      for (const p of pendentes) linhasCanais.push(p);
      linhasCanais.push(linha);
    } else if (!ehRestrito({ nome, grupo })) {
      const logo = inf ? lerAtrib(inf, 'tvg-logo') : '';
      itensVod.push({
        tipo: cl.tipo,
        marca: cl.tipo === 'episodio' ? cl.marca : undefined,
        nome,
        grupo,
        url: urlSemOpcoes,
        logo: /^https?:\/\//i.test(logo) ? logo : null,
      });
    }

    extinf = null;
    pendentes = [];
    extgrp = '';
  }

  return { textoCanais: linhasCanais.join('\n') + '\n', itensVod };
}

/**
 * Migra listas antigas já guardadas como `CanalLido[]` (quando tudo ia junto para canais):
 * devolve apenas os canais reais e extrai os filmes/séries para o acervo On Demand.
 */
export function separarCanaisJaLidos(lidos: CanalLido[]): { canais: CanalLido[]; itensVod: ItemVodM3u[] } {
  const canais: CanalLido[] = [];
  const itensVod: ItemVodM3u[] = [];

  for (const c of lidos) {
    const url0 = c.fontes[0]?.url ?? '';
    const cl = classificarItem(url0, c.nome, c.grupo ?? '', '');
    if (cl.tipo === 'canal') {
      canais.push(c);
    } else if (!ehRestrito(c)) {
      for (const f of c.fontes) {
        if (!f.url) continue;
        itensVod.push({
          tipo: cl.tipo,
          marca: cl.tipo === 'episodio' ? cl.marca : undefined,
          nome: c.nome,
          grupo: c.grupo ?? '',
          url: f.url,
          logo: c.logo,
        });
      }
    }
  }
  return { canais, itensVod };
}

/** Agrupa `ItemVodM3u[]` em filmes e séries estruturados prontos para o `vodService`. */
export function montarAcervoDaLista(itens: ItemVodM3u[]): AcervoDaLista {
  if (!itens.length) return { filmes: [], series: [] };

  const filmes: FilmeLista[] = [];
  const idxFilme = new Map<string, number>();
  const series: SerieLista[] = [];
  const idxSerie = new Map<string, { pos: number; eps: Map<string, EpisodioLista> }>();
  const usosLogo = new Map<string, number>();

  for (const item of itens) {
    const generoLimpo = limparRotuloGrupo(item.grupo).replace(/,/g, ' ').trim();
    const cats = categoriasEspeciaisDoGrupo(item.grupo);

    if (item.tipo === 'filme') {
      const { titulo, ano, versao } = tituloDoFilme(item.nome, item.grupo);
      if (!titulo) continue;
      const k = chaveDoNome(titulo);
      let pos = idxFilme.get(k);
      if (pos === undefined) {
        pos = filmes.length;
        idxFilme.set(k, pos);
        filmes.push({
          titulo,
          ano,
          letra: letraDoTitulo(titulo),
          capa: item.logo ?? '',
          generos: generoLimpo ? [generoLimpo] : [],
          categorias: [...cats],
          fontes: {},
        });
        if (item.logo) usosLogo.set(item.logo, (usosLogo.get(item.logo) ?? 0) + 1);
      } else {
        const f = filmes[pos];
        if (!f.capa && item.logo) {
          f.capa = item.logo;
          usosLogo.set(item.logo, (usosLogo.get(item.logo) ?? 0) + 1);
        }
        if (generoLimpo && !f.generos.includes(generoLimpo)) f.generos.push(generoLimpo);
        for (const c of cats) if (!f.categorias.includes(c)) f.categorias.push(c);
      }
      const f = filmes[pos];
      const listaUrls = (f.fontes[versao] ??= []);
      if (!listaUrls.includes(item.url)) listaUrls.push(item.url);
    } else {
      const marca = item.marca ?? { temporada: 1, episodio: 1, inicio: item.nome.length, forte: false };
      const { titulo, ano, versao } = tituloDaSerie(item.nome, marca.inicio, item.grupo);
      if (!titulo) continue;
      const k = `${chaveDoNome(titulo)}|${ano}`;
      let reg = idxSerie.get(k);
      if (!reg) {
        const pos = series.length;
        reg = { pos, eps: new Map() };
        idxSerie.set(k, reg);
        series.push({
          titulo,
          ano,
          letra: letraDoTitulo(titulo),
          capa: item.logo ?? '',
          generos: generoLimpo ? [generoLimpo] : [],
          categorias: [...cats],
          episodios: [],
        });
        if (item.logo) usosLogo.set(item.logo, (usosLogo.get(item.logo) ?? 0) + 1);
      } else {
        const s = series[reg.pos];
        if (!s.capa && item.logo) {
          s.capa = item.logo;
          usosLogo.set(item.logo, (usosLogo.get(item.logo) ?? 0) + 1);
        }
        if (generoLimpo && !s.generos.includes(generoLimpo)) s.generos.push(generoLimpo);
        for (const c of cats) if (!s.categorias.includes(c)) s.categorias.push(c);
      }
      const ek = `${marca.temporada}|${marca.episodio}|${versao}`;
      let ep = reg.eps.get(ek);
      if (!ep) {
        ep = { temporada: marca.temporada, numero: marca.episodio, versao, urls: [item.url] };
        reg.eps.set(ek, ep);
        series[reg.pos].episodios.push(ep);
      } else if (!ep.urls.includes(item.url)) {
        ep.urls.push(item.url);
      }
    }
  }

  // Logo repetida em mais de 3 títulos diferentes é marca genérica do servidor: descarta.
  for (const f of filmes) {
    if (f.capa && (usosLogo.get(f.capa) ?? 0) > 3) f.capa = '';
  }
  for (const s of series) {
    if (s.capa && (usosLogo.get(s.capa) ?? 0) > 3) s.capa = '';
    s.episodios.sort(
      (a, b) => a.temporada - b.temporada || a.numero - b.numero || (a.versao === 'dub' ? -1 : 1),
    );
  }

  filmes.sort((a, b) => a.titulo.localeCompare(b.titulo, 'pt-BR'));
  series.sort((a, b) => a.titulo.localeCompare(b.titulo, 'pt-BR'));
  return { filmes, series };
}

// ───────────────────── categorias inteligentes para canais ao vivo ─────────────────────

/**
 * Mapeia o nome de um grupo para uma categoria padrão do Saimo APENAS quando o
 * grupo representa de fato aquela categoria padrão. Grupos próprios que o Saimo
 * não tem (ex.: "Religiosos", "Músicas", "Reality Show", "Portugal", "4K UHD",
 * "Agronegócio", "Culinária") retornam `null` para que a categoria da lista seja
 * preservada!
 */
export function canonizarGrupoPadraoSaimo(grupoLimpo: string): string | null {
  const g = dobrar(grupoLimpo)
    .replace(/^canais?\s+/, '')
    .replace(/\s+/g, ' ')
    .trim();
  if (!g) return null;

  if (/^(tv\s*aberta|abertos?|canais?\s*abertos?|rede\s*aberta)$/.test(g)) return 'TV Aberta';
  if (/^(esportes?|sports?|canais?\s*de\s*esportes?)$/.test(g)) return 'Esportes';
  if (/^(filmes?|filmes?\s*(e|&|\/)\s*series?|cinema|movies?)$/.test(g)) return 'Filmes';
  if (/^(series?|seriados?|novelas?)$/.test(g)) return 'Series';
  if (/^(noticias?|news|jornalismo|informacao)$/.test(g)) return 'Noticias';
  if (/^(infanti[ls]?|kids?|desenhos?|criancas?)$/.test(g)) return 'Infantil';
  if (/^(documentarios?|docs?|conhecimento|cultura\s*e\s*conhecimento)$/.test(g)) return 'Documentarios';
  if (/^(entretenimento|variedades?|estilo\s*de\s*vida|lifestyle)$/.test(g)) return 'Entretenimento';
  if (/^pluto(\s*tv)?$/.test(g)) return 'Pluto TV';
  if (/^(24\s*h|24\s*horas|24\/7)$/.test(g)) return '24 Horas';
  if (/^(internacionais?|internacional|mundo|world)$/.test(g)) return 'Internacionais';
  if (/^(adultos?|xxx|\+18|18\+|eroticos?)$/.test(g)) return 'Adulto';

  return null;
}

/** Infere a categoria padrão do Saimo pelo nome do canal (quando o canal é conhecido ou sem grupo). */
export function inferirCategoriaPorNome(nome: string): string | null {
  const n = ` ${dobrar(nome).replace(/[^a-z0-9]+/g, ' ').trim()} `;
  if (n.length <= 2) return null;

  const tem = (rx: RegExp) => rx.test(n);

  if (tem(/\bpluto\s*tv\b/)) return 'Pluto TV';
  if (tem(/\b(24h|24\s*horas)\b/)) return '24 Horas';
  if (tem(/\b(sexy\s*hot|playboy|sex\s*prive|penthouse|venus|hustler|brasileirinhas)\b/)) return 'Adulto';

  if (
    tem(/\b(premiere|sportv|espn|combate|bandsports|band\s*sports|nsports|n\s*sports|xsports|caze\s*tv|cazetv|canal\s*goat|tnt\s*sports|fox\s*sports|dazn|sport\s*tv|nosso\s*futebol|sportynet|golf\s*channel|nba\s*tv|nfl|ufc|motorvision|fish\s*tv)\b/) &&
    !tem(/\buniversal\b/)
  ) {
    return 'Esportes';
  }

  if (tem(/\b(warner|sony\s*channel|universal\s*tv|tnt\s*series|tnt\s*novelas|amc\s*series|axn|syfy|lifetime)\b/)) {
    return 'Series';
  }

  if (tem(/\b(telecine|hbo|megapix|cinemax|paramount|space|tnt|amc|studio\s*universal|sony\s*movies|universal\s*premiere|cinemonde|darkflix|tcm|prime\s*box|curta)\b/)) {
    return 'Filmes';
  }

  if (tem(/\b(cartoon|gloob|gloobinho|nick|nickelodeon|discovery\s*kids|boomerang|tooncast|cartoonito|box\s*kids|ra\s*tim\s*bum|babyfirst|dumdum|dreamworks|disney\s*channel|disney\s*jr|zoo\s*moo|tv\s*ratimbum)\b/)) {
    return 'Infantil';
  }

  if (tem(/\b(discovery\s*(channel|science|theater|turbo|world)|investigacao\s*discovery|id\b|history|h2|animal\s*planet|nat\s*geo|national\s*geographic|a\s*e\b)\b/)) {
    return 'Documentarios';
  }

  if (tem(/\b(globonews|globo\s*news|cnn|record\s*news|jovem\s*pan\s*news|bandnews|band\s*news|sbt\s*news|cnbc|bbc\s*world|bloomberg|euronews|dw\b|fox\s*news|climatempo|canal\s*uol|times\s*brasil)\b/)) {
    return 'Noticias';
  }

  if (tem(/\b(multishow|gnt|viva|canal\s*off|\boff\b|\bbis\b|music\s*box|arte\s*1|arte1|tlc|hgtv|food\s*network|discovery\s*home|discovery\s*h\s*h|modo\s*viagem|sabor\s*e\s*arte|fashion\s*tv|travel\s*box|woohoo|comedy\s*central|mtv|\be\b)\b/)) {
    return 'Entretenimento';
  }

  if (tem(/\b(rtp\b|tvi\b|porto\s*canal|sic\b|rai\s*italia|tv5\s*monde|nhk|tve\s*internacional)\b/)) {
    return 'Internacionais';
  }

  if (tem(/\b(globo|sbt|record|recordtv|band\b|redetv|rede\s*tv|tv\s*brasil|tv\s*cultura|cultura|tv\s*gazeta|rede\s*vida|cancao\s*nova|tv\s*aparecida|tv\s*senado|tv\s*camara|tv\s*justica|canal\s*gov|futura|cnt\b|rede\s*brasil|rede\s*familia|rede\s*minas|rede\s*super|play\s*tv|playtv|eptv|rbs\s*tv|nsc\s*tv|rpc\b|tv\s*bahia|tv\s*anhanguera|tv\s*liberal|tv\s*morena|tv\s*vanguarda|tv\s*tribuna|tv\s*tem|tv\s*alterosa|tv\s*aratu|tv\s*jangadeiro|tv\s*jornal|tv\s*serra\s*dourada|tv\s*atalaia|tv\s*pajuçara|tv\s*diario|tv\s*pai\s*eterno|tv\s*evangelizar|novo\s*tempo)\b/)) {
    return 'TV Aberta';
  }

  return null;
}

/**
 * Decide a categoria final de um canal vindo de uma lista .m3u:
 *  1. Conteúdo restrito -> "Adulto".
 *  2. Se o canal já existe no catálogo do Saimo (`categoriasSaimoPorCanal`), usa a categoria dele no Saimo.
 *  3. Se a lista traz `grupo`:
 *     - Se equivale a uma categoria padrão do Saimo (ex.: "CANAIS | ESPORTES" -> "Esportes"), usa a do Saimo;
 *     - Se é uma categoria que o Saimo NÃO tem (ex.: "Religiosos", "Músicas", "Portugal", "Reality Show",
 *       "Premiere", "4K UHD"), usa a categoria limpa da própria lista!
 *  4. Se a lista NÃO trouxe grupo para o canal, infere pela tabela de canais conhecidos ou cai em "Outros".
 */
export function resolverCategoriaDoCanal(
  canal: Pick<CanalLido, 'nome' | 'grupo'>,
  categoriasSaimoPorCanal?: ReadonlyMap<string, string>,
): string {
  if (ehRestrito(canal)) return 'Adulto';

  const chave = chaveDoNome(canal.nome);
  const doCatalogo = categoriasSaimoPorCanal?.get(chave);
  if (doCatalogo) return doCatalogo;

  const grupoLimpo = limparRotuloGrupo(canal.grupo);
  if (grupoLimpo) {
    const padrao = canonizarGrupoPadraoSaimo(grupoLimpo);
    if (padrao) return padrao;
    // A lista tem uma categoria própria que não existe nas nossas fixas: usa a dela!
    return grupoLimpo;
  }

  return inferirCategoriaPorNome(canal.nome) ?? 'Outros';
}
