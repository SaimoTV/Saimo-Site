/**
 * Filmes e séries, baixados por pedaço do mesmo repositório que o app lê.
 *
 * Porte de `Vod.kt`. A lista de origem tem trinta megabytes e trezentas mil
 * linhas, o que nenhum navegador de TV abre; ela já vem pré-digerida em um
 * catálogo fatiado por letra, com as séries ainda repartidas dentro da letra, de
 * modo que nenhum download passa de uns cem quilobytes. Como a tela também
 * navega por letra, o download acompanha o dedo em vez de contrariá-lo.
 *
 * As capas não existem na origem e vêm do TMDB, buscadas e pontuadas com o
 * mesmo algoritmo do `api-saimo-tv` — o gerador que alimenta o catálogo do
 * Supabase. Pegar só o primeiro resultado (como este site fazia antes, via
 * Cinemeta) errava a capa com frequência; pontuar por título e ano é o que
 * torna a busca confiável o bastante para usar sem checagem manual.
 */

import { fetchDeLista } from './cofre';
import { filtrarKids, ehKids } from '../perfis/kids';
import { linkFilmes } from './listas';
import { acervosDasListas, assinaturaVodListas, chaveDoNome } from './minhasListas';
import { melhorMatch, posterUrl, type TmdbTipo } from './tmdbService';
import { peneirar as semDesligados } from './fontesDesativadas';


export const LETRAS = [
  '#', 'A', 'B', 'C', 'D', 'E', 'F', 'G', 'H', 'I', 'J', 'K', 'L', 'M',
  'N', 'O', 'P', 'Q', 'R', 'S', 'T', 'U', 'V', 'W', 'X', 'Y', 'Z',
];

/** Versão (dublado/legendado) -> fontes em ordem de preferência. */
export interface Filme {
  titulo: string;
  fontes: Record<string, string[]>;
}

export interface Serie {
  titulo: string;
  ano: string;
  pedaco: number;
  episodios: number;
  nomeCompleto: string;
}

export interface Episodio {
  temporada: number;
  numero: number;
  versao: string;
  urls: string[];
}

export type ColecaoVod = 'animes' | 'doramas';

/**
 * Série de uma coleção editorial publicada pelo gerador RedeFlix.
 *
 * Ao contrário do catálogo geral, estas listas são pequenas e já carregam os
 * episódios no mesmo arquivo. O `tmdbId` vem da lista oficial de IDs e evita
 * misturar títulos homônimos quando a capa/metadados forem enriquecidos.
 */
export interface SerieColecao {
  titulo: string;
  ano: string;
  tmdbId: string;
  episodios: Episodio[];
  nomeCompleto: string;
}

export interface Gaveta {
  letra: string;
  filmes: number;
  series: number;
  reservados: number;
}

export interface Achado {
  titulo: string;
  serie: boolean;
  letra: string;
  ano: string;
  nomeCompleto: string;
}

/** Os começos de endereço, numerados. Preenchidos ao ler o índice. */
let bases: string[] = [];
const arquivos = new Map<string, Promise<string | null>>();
let indiceBusca: string | null = null;
const colecoes = new Map<ColecaoVod, Promise<SerieColecao[]>>();
/** De qual endereço vem tudo o que está em memória aqui. */
let baseDaMemoria = '';
let memoriaLidaEm = 0;

/**
 * Esquece o que foi lido de outro endereço ou há mais de 5 minutos. Trocar ou
 * apagar o link de filmes em Ajustes, ou publicar o catálogo, atualiza sem travar em cache velho.
 */
function sincronizar(): string {
  const base = linkFilmes();
  const assinatura = `${base}|${assinaturaVodListas()}`;
  const agora = Date.now();
  if (assinatura !== baseDaMemoria || (memoriaLidaEm > 0 && agora - memoriaLidaEm > 5 * 60 * 1000)) {
    baseDaMemoria = assinatura;
    memoriaLidaEm = agora;
    bases = [];
    arquivos.clear();
    indiceBusca = null;
    colecoes.clear();
    filasEmMemoria = null;
    generosEmMemoria = null;
    categoriasEmMemoria = null;
  }
  if (!memoriaLidaEm) memoriaLidaEm = agora;
  return base;
}

function gaveta(letra: string): string {
  return letra === '#' ? '%23' : letra;
}

/**
 * Conteúdo do arquivo, memorizado por até 5 minutos.
 */
function arquivo(nome: string): Promise<string | null> {
  // Sem endereço de filmes não se pede nada.
  const BASE = sincronizar();
  if (!BASE) return Promise.resolve(null);
  const existente = arquivos.get(nome);
  if (existente) return existente;

  const sep = nome.includes('?') ? '&' : '?';
  const promessa = fetchDeLista(`${BASE}${nome}${sep}v=${Math.floor(Date.now() / 300_000)}`, [BASE])
    .then((r) => (r.ok ? r.text() : null))
    .catch(() => null)
    .then((texto) => {
      // Um download falho não pode virar "não existe" para sempre: sem
      // esquecê-lo, uma oscilação de rede deixaria a letra vazia até recarregar.
      if (texto === null) arquivos.delete(nome);
      return texto;
    });

  arquivos.set(nome, promessa);
  return promessa;
}

/**
 * O item guarda "base:resto"; o endereço inteiro sairia dezenas de vezes maior,
 * e o começo é sempre o mesmo punhado de servidores. Sem a base o que sobra é
 * "0:19927", que só falharia na hora de tocar — melhor devolver vazio.
 */
function montar(valor: string): string {
  if (valor.startsWith('http')) return valor;
  const corte = valor.indexOf(':');
  if (corte <= 0) return '';
  const indice = Number(valor.slice(0, corte));
  if (!Number.isInteger(indice)) return '';
  const resto = valor.slice(corte + 1);
  const base = bases[indice];
  if (!base) return '';
  return resto.includes('.') ? base + resto : `${base}${resto}.mp4`;
}

/** Letra -> quantos filmes, séries e reservados começam com ela. */
export async function indice(): Promise<Gaveta[]> {
  const texto = await arquivo('indice.txt');
  const mapa = new Map<string, Gaveta>();
  const encontradas: string[] = [];

  if (texto) {
    for (const linha of texto.split('\n')) {
      if (linha.startsWith('base:')) {
        const partes = linha.slice('base:'.length).trim().split(/\s+/);
        if (partes.length >= 2) encontradas[Number(partes[0])] = partes.slice(1).join(' ');
      } else if (linha.trim()) {
        const campos = linha.split('\t');
        if (campos.length >= 3) {
          mapa.set(campos[0], {
            letra: campos[0],
            filmes: Number(campos[1]) || 0,
            series: Number(campos[2]) || 0,
            reservados: Number(campos[3]) || 0,
          });
        }
      }
    }
    if (encontradas.length) bases = encontradas;
  }

  for (const { acervo } of await acervosDasListas()) {
    for (const f of acervo.filmes) {
      const g = mapa.get(f.letra) ?? { letra: f.letra, filmes: 0, series: 0, reservados: 0 };
      g.filmes += 1;
      mapa.set(f.letra, g);
    }
    for (const s of acervo.series) {
      const g = mapa.get(s.letra) ?? { letra: s.letra, filmes: 0, series: 0, reservados: 0 };
      g.series += 1;
      mapa.set(s.letra, g);
    }
  }

  return [...mapa.values()].sort((a, b) => (a.letra === '#' ? '' : a.letra).localeCompare(b.letra === '#' ? '' : b.letra));
}

/** Garante que as bases de endereço já foram lidas antes de montar uma URL. */
async function comBases<T>(trabalho: () => Promise<T>): Promise<T> {
  if (!bases.length) await indice();
  return trabalho();
}

async function filmesBruto(letra: string, reservados = false): Promise<Filme[]> {
  return comBases(async () => {
    const prefixo = reservados ? 'reservado' : 'filmes';
    const texto = await arquivo(`${prefixo}-${gaveta(letra)}.txt`);
    const out: Filme[] = [];
    const porChave = new Map<string, Filme>();

    if (texto) {
      for (const linha of texto.split('\n')) {
        const campos = linha.split('\t');
        if (campos.length < 2 || !campos[0].trim()) continue;
        const fontes: Record<string, string[]> = {};
        for (const parte of campos.slice(1)) {
          const marca = parte.indexOf('=');
          if (marca <= 0) continue;
          const urls = semDesligados(parte
            .slice(marca + 1)
            .split(',')
            .filter(Boolean)
            .map(montar)
            .filter(Boolean));
          if (urls.length) fontes[parte.slice(0, marca)] = urls;
        }
        if (Object.keys(fontes).length) {
          const f: Filme = { titulo: campos[0], fontes };
          out.push(f);
          porChave.set(chaveDoNome(f.titulo), f);
        }
      }
    }

    if (!reservados) {
      let adicionou = false;
      for (const { acervo } of await acervosDasListas()) {
        for (const fl of acervo.filmes) {
          if (fl.letra !== letra) continue;
          const k = chaveDoNome(fl.titulo);
          const existente = porChave.get(k);
          if (existente) {
            for (const [versao, urls] of Object.entries(fl.fontes)) {
              const limpas = semDesligados(urls);
              if (!limpas.length) continue;
              const atuais = (existente.fontes[versao] ??= []);
              for (const u of limpas) if (!atuais.includes(u)) atuais.push(u);
            }
          } else {
            const fontes: Record<string, string[]> = {};
            for (const [versao, urls] of Object.entries(fl.fontes)) {
              const limpas = semDesligados(urls);
              if (limpas.length) fontes[versao] = [...limpas];
            }
            if (Object.keys(fontes).length) {
              const novo: Filme = { titulo: fl.titulo, fontes };
              out.push(novo);
              porChave.set(k, novo);
              adicionou = true;
            }
          }
        }
      }
      if (adicionou) out.sort((a, b) => a.titulo.localeCompare(b.titulo, 'pt-BR'));
    }

    return out;
  });
}

async function seriesBruto(letra: string): Promise<Serie[]> {
  const texto = await arquivo(`series-${gaveta(letra)}.txt`);
  const out: Serie[] = [];
  const porChave = new Map<string, Serie>();

  if (texto) {
    for (const linha of texto.split('\n')) {
      const campos = linha.split('\t');
      if (campos.length < 4 || !campos[0].trim()) continue;
      const titulo = campos[0];
      const ano = campos[1];
      const s: Serie = {
        titulo,
        ano,
        pedaco: Number(campos[2]) || 0,
        episodios: Number(campos[3]) || 0,
        nomeCompleto: ano.trim() ? `${titulo} (${ano})` : titulo,
      };
      out.push(s);
      porChave.set(`${chaveDoNome(titulo)}|${ano}`, s);
    }
  }

  let adicionou = false;
  for (const { acervo } of await acervosDasListas()) {
    for (const sl of acervo.series) {
      if (sl.letra !== letra) continue;
      const k = `${chaveDoNome(sl.titulo)}|${sl.ano}`;
      const existente = porChave.get(k) ?? [...porChave.values()].find((x) => chaveDoNome(x.titulo) === chaveDoNome(sl.titulo) && (!x.ano || !sl.ano));
      if (existente) {
        existente.episodios = Math.max(existente.episodios, sl.episodios.length);
      } else {
        const s: Serie = {
          titulo: sl.titulo,
          ano: sl.ano,
          pedaco: -1,
          episodios: sl.episodios.length,
          nomeCompleto: sl.ano.trim() ? `${sl.titulo} (${sl.ano})` : sl.titulo,
        };
        out.push(s);
        porChave.set(k, s);
        adicionou = true;
      }
    }
  }
  if (adicionou) out.sort((a, b) => a.titulo.localeCompare(b.titulo, 'pt-BR'));
  return out;
}

/** Episódios de uma série. Baixa o pedaço publicado (se houver) e mescla os das listas M3U. */
export async function episodios(letra: string, serie: Serie): Promise<Episodio[]> {
  return comBases(async () => {
    const out: Episodio[] = [];
    const indiceEp = new Map<string, Episodio>();

    if (serie.pedaco >= 0) {
      const texto = await arquivo(`series-${gaveta(letra)}-${serie.pedaco}.txt`);
      if (texto) {
        let dentro = false;
        for (const linha of texto.split('\n')) {
          if (linha.startsWith('@')) {
            if (dentro) break;
            const identidade = linha.slice(1).split('\t');
            const chunkAno = identidade[1] ?? '';
            dentro = identidade[0] === serie.titulo && (chunkAno === serie.ano || !chunkAno || !serie.ano);
            continue;
          }
          if (!dentro) continue;
          const campos = linha.split('\t');
          if (campos.length < 4) continue;
          const urls = semDesligados(campos[3].split(',').filter(Boolean).map(montar).filter(Boolean));
          if (!urls.length) continue;
          const ep: Episodio = {
            temporada: Number(campos[0]) || 0,
            numero: Number(campos[1]) || 0,
            versao: campos[2],
            urls,
          };
          out.push(ep);
          indiceEp.set(`${ep.temporada}|${ep.numero}|${ep.versao}`, ep);
        }
      }
    }

    const alvoChave = chaveDoNome(serie.titulo);
    let mesclou = false;
    for (const { acervo } of await acervosDasListas()) {
      for (const sl of acervo.series) {
        if (chaveDoNome(sl.titulo) !== alvoChave) continue;
        if (serie.ano && sl.ano && serie.ano !== sl.ano) continue;
        for (const epL of sl.episodios) {
          const urls = semDesligados(epL.urls);
          if (!urls.length) continue;
          const ek = `${epL.temporada}|${epL.numero}|${epL.versao}`;
          const existente = indiceEp.get(ek);
          if (existente) {
            for (const u of urls) if (!existente.urls.includes(u)) existente.urls.push(u);
          } else {
            const novo: Episodio = {
              temporada: epL.temporada,
              numero: epL.numero,
              versao: epL.versao,
              urls: [...urls],
            };
            out.push(novo);
            indiceEp.set(ek, novo);
            mesclou = true;
          }
        }
      }
    }
    if (mesclou) {
      out.sort((a, b) => a.temporada - b.temporada || a.numero - b.numero || (a.versao === 'dub' ? -1 : 1));
    }
    return out;
  });
}

function normalizar(texto: string): string {
  return texto
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

function palavrasPerto(a: string, b: string): boolean {
  if (a === b || a.includes(b)) return true;
  if (b.length < 4 || Math.abs(a.length - b.length) > 1) return false;
  let diffs = 0, i = 0, j = 0;
  while (i < a.length && j < b.length) {
    if (a[i] === b[j]) { i++; j++; continue; }
    if (++diffs > 1) return false;
    if (a.length > b.length) i++;
    else if (b.length > a.length) j++;
    else { i++; j++; }
  }
  return diffs + (a.length - i) + (b.length - j) <= 1;
}

function casarComTolerancia(tituloNorm: string, queryNorm: string): boolean {
  if (!queryNorm) return false;
  if (tituloNorm.includes(queryNorm)) return true;
  const qWords = queryNorm.split(' ').filter(Boolean);
  if (qWords.length === 0) return false;
  const tWords = tituloNorm.split(' ').filter(Boolean);
  return qWords.every((qw) => tWords.some((tw) => palavrasPerto(tw, qw)));
}

/**
 * Procura em todo o acervo (com tolerância a acentos e 1 letra de erro por palavra).
 */
async function buscarBruto(termo: string): Promise<Achado[]> {
  const alvo = normalizar(termo);
  if (alvo.length < 2) return [];
  sincronizar();
  const texto = indiceBusca ?? (await arquivo('busca.txt'));
  if (texto) indiceBusca = texto;

  const out: Achado[] = [];
  const aproximados: Achado[] = [];
  const vistos = new Set<string>();

  const testarItem = (item: Achado) => {
    const k = `${item.serie ? 's' : 'f'}|${chaveDoNome(item.titulo)}|${item.ano}`;
    if (vistos.has(k)) return;
    const normLinha = normalizar(`${item.titulo} ${item.ano}`);
    if (normLinha.includes(alvo)) {
      vistos.add(k);
      out.push(item);
    } else if (aproximados.length < 50 && casarComTolerancia(normLinha, alvo)) {
      vistos.add(k);
      aproximados.push(item);
    }
  };

  if (texto) {
    for (const linha of texto.split('\n')) {
      if (out.length >= 200) break;
      const campos = linha.split('\t');
      if (campos.length < 3) continue;
      const ano = campos[3] ?? '';
      testarItem({
        titulo: campos[0],
        serie: campos[1] === 's',
        letra: campos[2],
        ano,
        nomeCompleto: ano.trim() ? `${campos[0]} (${ano})` : campos[0],
      });
    }
  }

  for (const { acervo } of await acervosDasListas()) {
    for (const f of acervo.filmes) {
      if (out.length >= 200) break;
      testarItem({ titulo: f.titulo, serie: false, letra: f.letra, ano: f.ano, nomeCompleto: f.titulo });
    }
    for (const s of acervo.series) {
      if (out.length >= 200) break;
      testarItem({
        titulo: s.titulo,
        serie: true,
        letra: s.letra,
        ano: s.ano,
        nomeCompleto: s.ano.trim() ? `${s.titulo} (${s.ano})` : s.titulo,
      });
    }
  }

  for (const item of aproximados) {
    if (out.length >= 200) break;
    out.push(item);
  }
  return out;
}

/**
 * Todo o acervo de um tipo, de uma vez.
 *
 * Antes a tela pedia uma letra de cada vez, porque o acervo é publicado por
 * letra e a letra A sozinha já traz três mil e quinhentos filmes. Mas o índice
 * de busca tem os trinta mil nomes em menos de um megabyte, e é o mesmo
 * arquivo que a busca já baixa: dá para mostrar tudo e deixar a pessoa rolar,
 * sem escolher letra nenhuma. O endereço de cada título continua vindo da
 * letra dele, na hora em que for aberto.
 */
/**
 * De onde veio cada título (filtro Origem): "saimo" (acervo publicado) ou
 * "lista:<id>" (acervo de uma lista da pessoa). Preenchido ao ler o acervo
 * inteiro (`todos`), inclusive para os repetidos entre origens.
 */
const origensPorTitulo = new Map<string, Set<string>>();
const chaveDeOrigem = (serie: boolean, titulo: string, ano: string) => `${serie ? 's' : 'f'}|${chaveDoNome(titulo)}|${ano}`;
function anotarOrigem(serie: boolean, titulo: string, ano: string, origem: string) {
  const k = chaveDeOrigem(serie, titulo, ano);
  let s = origensPorTitulo.get(k);
  if (!s) { s = new Set(); origensPorTitulo.set(k, s); }
  s.add(origem);
}
export function origensDoTitulo(serie: boolean, titulo: string, ano = ''): Set<string> {
  return origensPorTitulo.get(chaveDeOrigem(serie, titulo, ano)) ?? origensPorTitulo.get(chaveDeOrigem(serie, titulo, '')) ?? new Set();
}

async function todosBruto(serie: boolean): Promise<Achado[]> {
  sincronizar();
  const texto = indiceBusca ?? (await arquivo('busca.txt'));
  if (texto) indiceBusca = texto;

  const out: Achado[] = [];
  const vistos = new Set<string>();

  if (texto) {
    for (const linha of texto.split('\n')) {
      const campos = linha.split('\t');
      if (campos.length < 3) continue;
      if ((campos[1] === 's') !== serie) continue;
      const ano = campos[3] ?? '';
      vistos.add(`${chaveDoNome(campos[0])}|${ano}`);
      anotarOrigem(serie, campos[0], ano, 'saimo');
      out.push({
        titulo: campos[0],
        serie,
        letra: campos[2],
        ano,
        nomeCompleto: ano.trim() ? `${campos[0]} (${ano})` : campos[0],
      });
    }
  }

  for (const { lista, acervo } of await acervosDasListas()) {
    if (!serie) {
      for (const f of acervo.filmes) {
        const k = `${chaveDoNome(f.titulo)}|${f.ano}`;
        anotarOrigem(false, f.titulo, f.ano, 'lista:' + lista.id);
        if (vistos.has(k)) continue;
        vistos.add(k);
        out.push({ titulo: f.titulo, serie: false, letra: f.letra, ano: f.ano, nomeCompleto: f.titulo });
      }
    } else {
      for (const s of acervo.series) {
        const k = `${chaveDoNome(s.titulo)}|${s.ano}`;
        anotarOrigem(true, s.titulo, s.ano, 'lista:' + lista.id);
        if (vistos.has(k)) continue;
        vistos.add(k);
        out.push({
          titulo: s.titulo,
          serie: true,
          letra: s.letra,
          ano: s.ano,
          nomeCompleto: s.ano.trim() ? `${s.titulo} (${s.ano})` : s.titulo,
        });
      }
    }
  }
  return out;
}

/** Um filme específico, pelo nome, dentro da letra dele. */
async function filmeBruto(achado: Achado): Promise<Filme | null> {
  const lista = await filmes(achado.letra);
  let direto = lista.find((f) => f.titulo === achado.titulo);
  if (!direto) {
    const limpo = achado.titulo.replace(/\s*\(\d{4}\)\s*$/, '').trim().toLowerCase();
    direto = lista.find((f) => f.titulo.replace(/\s*\(\d{4}\)\s*$/, '').trim().toLowerCase() === limpo);
  }
  if (direto) return direto;
  const reservado = await filmes(achado.letra, true);
  let res = reservado.find((f) => f.titulo === achado.titulo);
  if (!res) {
    const limpo = achado.titulo.replace(/\s*\(\d{4}\)\s*$/, '').trim().toLowerCase();
    res = reservado.find((f) => f.titulo.replace(/\s*\(\d{4}\)\s*$/, '').trim().toLowerCase() === limpo);
  }
  return res ?? null;
}

/** Uma série específica, pelo nome, dentro da letra dela. */
async function serieBruto(achado: Achado): Promise<Serie | null> {
  const lista = await series(achado.letra);
  let direto = lista.find(
    (s) => s.titulo === achado.titulo && (!achado.ano.trim() || s.ano === achado.ano),
  );
  if (!direto) {
    const limpo = achado.titulo.replace(/\s*\(\d{4}\)\s*$/, '').trim().toLowerCase();
    direto = lista.find((s) => s.titulo.replace(/\s*\(\d{4}\)\s*$/, '').trim().toLowerCase() === limpo);
  }
  return direto ?? null;
}

/** Lê `vod/redeflix/links-animes.txt` ou `links-doramas.txt`. */
async function colecaoBruto(tipo: ColecaoVod): Promise<SerieColecao[]> {
  const BASE = sincronizar();
  if (!BASE) return [];
  if (!bases.length) await indice();
  const existente = colecoes.get(tipo);
  if (existente) return existente;

  // Estas duas listas são atualizadas semanalmente. O raw do GitHub aceita
  // cache agressivo e chegava a mostrar por horas a classificação anterior
  // (anime dentro de Doramas) mesmo depois do arquivo já ter sido corrigido.
  const promessa = fetchDeLista(
    `${BASE}redeflix/links-${tipo}.txt?v=${Math.floor(Date.now() / 60_000)}`,
    [BASE],
    { cache: 'no-store' },
  )
    .then((r) => {
      if (!r.ok) throw new Error(`Coleção ${tipo} indisponível (${r.status})`);
      return r.text();
    })
    .then((texto) => {
      const out: SerieColecao[] = [];
      let atual: SerieColecao | null = null;

      for (const linhaBruta of texto.split('\n')) {
        const linha = linhaBruta.trim();
        if (!linha) continue;
        if (linha.startsWith('@')) {
          const [titulo = '', ano = '', tmdbId = ''] = linha.slice(1).split('\t');
          if (!titulo.trim()) { atual = null; continue; }
          atual = {
            titulo: titulo.trim(),
            ano: ano.trim(),
            tmdbId: tmdbId.trim(),
            episodios: [],
            nomeCompleto: ano.trim() ? `${titulo.trim()} (${ano.trim()})` : titulo.trim(),
          };
          out.push(atual);
          continue;
        }
        if (!atual) continue;
        const [temporada, numero, versao, urlsTexto] = linhaBruta.split('\t');
        const urls = semDesligados((urlsTexto ?? '').split(',')
          .map((url) => montar(url.trim()))
          .filter(Boolean));
        if (!urls.length) continue;
        atual.episodios.push({
          temporada: Number(temporada) || 0,
          numero: Number(numero) || 0,
          versao: versao?.trim() || 'dub',
          urls,
        });
      }
      return out.filter((serie) => serie.episodios.length > 0);
    })
    .catch((erro) => {
      colecoes.delete(tipo);
      throw erro;
    });

  colecoes.set(tipo, promessa);
  return promessa;
}

// ============================================================
// CAPAS
// ============================================================

/// Título -> capa. Vazio quer dizer procurado e não achado, e é guardado
/// também: sem isso a mesma busca infrutífera se repetiria a cada rolagem.
const capasEmMemoria = new Map<string, Promise<string | null>>();

export function capa(titulo: string, serieBool: boolean): Promise<string | null> {
  const chave = `${serieBool ? 's' : 'f'}:${titulo}`;
  const existente = capasEmMemoria.get(chave);
  if (existente) return existente;

  const tipo: TmdbTipo = serieBool ? 'tv' : 'movie';
  const promessa = melhorMatch(titulo, tipo)
    .then((match) => posterUrl(match?.resultado.poster_path))
    .catch(() => null);

  capasEmMemoria.set(chave, promessa);
  return promessa;
}

/**
 * As fileiras da tela inicial, prontas para desenhar.
 *
 * O acervo tem trinta e quatro mil filmes e nenhuma data de entrada, então não
 * há como o site descobrir sozinho o que é novidade — e perguntar a capa de
 * cada título ao TMDB, a cada abertura, seria uma tela que demora para
 * aparecer. A conta é feita no repositório (`gerar_destaques.py`) e chega aqui
 * pronta: seis fileiras, cento e vinte títulos, sete quilobytes, com o caminho
 * do pôster junto.
 *
 * O formato de cada item é o mesmo de um resultado de busca — tipo, título,
 * letra, ano —, então abrir um destaque passa pelo caminho que já abre um
 * título procurado. É o mesmo arquivo que a TV Box, o Mac e o Windows leem.
 */
export interface ItemDestaque {
  /** 'f' filme, 's' série, 'a' anime, 'd' dorama. */
  tipo: string;
  titulo: string;
  letra: string;
  ano: string;
  /** Endereço inteiro da capa, ou vazio quando o gerador não achou uma. */
  capa: string;
}

export interface FilaDestaque {
  titulo: string;
  itens: ItemDestaque[];
}

let filasEmMemoria: FilaDestaque[] | null = null;

async function destaquesBruto(): Promise<FilaDestaque[]> {
  sincronizar();
  if (filasEmMemoria) return filasEmMemoria;
  const texto = await arquivo('destaques.txt');
  const filas: FilaDestaque[] = [];

  if (texto) {
    let titulo: string | null = null;
    let itens: ItemDestaque[] = [];
    let base = '';

    const fechar = () => {
      if (titulo && itens.length) filas.push({ titulo, itens });
      itens = [];
    };

    for (const linha of texto.split('\n')) {
      if (!linha.trim() || linha.startsWith('#')) continue;
      if (linha.startsWith('capa:')) { base = linha.slice('capa:'.length).trim(); continue; }
      if (linha.startsWith('fila\t')) { fechar(); titulo = linha.slice('fila\t'.length).trim(); continue; }
      const campos = linha.split('\t');
      if (campos.length < 3) continue;
      const poster = campos[4] ?? '';
      itens.push({
        tipo: campos[0]?.charAt(0) || 'f',
        titulo: campos[1],
        letra: campos[2],
        ano: campos[3] ?? '',
        capa: poster ? comBase(base, poster) : '',
      });
    }
    fechar();
  }

  // Fileiras de destaque geradas a partir dos acervos de Minhas listas
  for (const { lista, acervo } of await acervosDasListas()) {
    const ordenarComCapa = <T extends { capa: string }>(arr: T[]) =>
      [...arr].sort((a, b) => (b.capa ? 1 : 0) - (a.capa ? 1 : 0));

    if (acervo.filmes.length) {
      filas.push({
        titulo: `${lista.nome} · Filmes`,
        itens: ordenarComCapa(acervo.filmes).slice(0, 28).map((f) => ({
          tipo: 'f',
          titulo: f.titulo,
          letra: f.letra,
          ano: f.ano,
          capa: f.capa,
        })),
      });
    }
    if (acervo.series.length) {
      filas.push({
        titulo: `${lista.nome} · Séries`,
        itens: ordenarComCapa(acervo.series).slice(0, 28).map((s) => ({
          tipo: 's',
          titulo: s.titulo,
          letra: s.letra,
          ano: s.ano,
          capa: s.capa,
        })),
      });
    }

    // Até 4 fileiras extras pelos grupos mais ricos da lista (quando não há catálogo publicado)
    if (!texto) {
      const porGrupo = new Map<string, ItemDestaque[]>();
      for (const f of ordenarComCapa(acervo.filmes)) {
        const g = f.generos[0];
        if (!g) continue;
        let arr = porGrupo.get(g);
        if (!arr) { arr = []; porGrupo.set(g, arr); }
        if (arr.length < 24) arr.push({ tipo: 'f', titulo: f.titulo, letra: f.letra, ano: f.ano, capa: f.capa });
      }
      for (const s of ordenarComCapa(acervo.series)) {
        const g = s.generos[0];
        if (!g) continue;
        let arr = porGrupo.get(g);
        if (!arr) { arr = []; porGrupo.set(g, arr); }
        if (arr.length < 24) arr.push({ tipo: 's', titulo: s.titulo, letra: s.letra, ano: s.ano, capa: s.capa });
      }
      const melhoresGrupos = [...porGrupo.entries()]
        .filter(([, arr]) => arr.length >= 4)
        .sort((a, b) => b[1].length - a[1].length)
        .slice(0, 6);
      for (const [rotuloGrupo, arr] of melhoresGrupos) {
        filas.push({ titulo: rotuloGrupo, itens: arr });
      }
    }
  }

  filasEmMemoria = filas;
  return filas;
}

/**
 * O gênero de cada título: Ação, Terror, Animação, Comédia.
 *
 * O catálogo não tem gênero — as listas de origem trazem nome e endereço, nada
 * mais. Perguntar ao TMDB por trinta e quatro mil títulos, no navegador de cada
 * pessoa, é uma tela que nunca abre. A pergunta é feita uma vez no repositório
 * (`gerar_generos.py`) e chega aqui pronta, no mesmo arquivo que os aplicativos
 * leem.
 */
export interface Generos {
  /** "f|Nome" ou "s|Nome" -> os gêneros dele. */
  mapa: Map<string, string[]>;
  /** "f|Nome" ou "s|Nome" -> o endereço do pôster, quando o TMDB conhece. */
  capas: Map<string, string>;
  /**
   * "f|Nome" ou "s|Nome" -> o id do TMDB. Com ele, a ficha completa de um
   * título é um pedido só, sem busca por nome nem desempate.
   */
  ids: Map<string, number>;
  /**
   * O caminho inverso: id do TMDB -> título do acervo. É assim que a
   * filmografia de um ator vira uma lista clicável — só entra o que existe
   * aqui dentro. Série entra com o id negativo, para não colidir com o filme
   * de mesmo número.
   */
  porId: Map<number, string>;
  /** Todos os que aparecem no acervo, em ordem. */
  todos: string[];
}

let generosEmMemoria: Generos | null = null;

export async function generos(): Promise<Generos> {
  sincronizar();
  if (generosEmMemoria) return generosEmMemoria;
  const texto = await arquivo('fichas.txt');
  const mapa = new Map<string, string[]>();
  const capas = new Map<string, string>();
  const ids = new Map<string, number>();
  const porId = new Map<number, string>();
  const vistos = new Set<string>();
  let base = '';
  // tipo \t título \t id do TMDB \t pôster \t gêneros
  for (const linha of (texto ?? '').split('\n')) {
    if (!linha) continue;
    if (linha.startsWith('capa:')) { base = linha.slice('capa:'.length).trim(); continue; }
    if (linha.startsWith('#')) continue;
    const campos = linha.split('\t');
    if (campos.length < 5) continue;
    const chave = `${campos[0]}|${campos[1]}`;
    if (campos[3]) capas.set(chave, comBase(base, campos[3]));
    const id = Number(campos[2]);
    if (Number.isFinite(id) && id > 0) {
      ids.set(chave, id);
      const marca = campos[0] === 's' ? -id : id;
      // Um mesmo id pode aparecer duas vezes no acervo (o mesmo filme em duas
      // grafias); o primeiro basta.
      if (!porId.has(marca)) porId.set(marca, campos[1]);
    }
    const lista = campos[4].split(',').map((g) => g.trim()).filter(Boolean);
    if (!lista.length) continue;
    mapa.set(chave, lista);
    lista.forEach((g) => vistos.add(g));
  }
  for (const { acervo } of await acervosDasListas()) {
    for (const f of acervo.filmes) {
      const chave = `f|${f.titulo}`;
      if (f.capa && !capas.has(chave)) capas.set(chave, f.capa);
      if (f.generos.length) {
        const atuais = mapa.get(chave) ?? [];
        const novos = [...new Set([...atuais, ...f.generos])];
        mapa.set(chave, novos);
        f.generos.forEach((g) => vistos.add(g));
      }
    }
    for (const s of acervo.series) {
      const chave = `s|${s.titulo}`;
      if (s.capa && !capas.has(chave)) capas.set(chave, s.capa);
      if (s.generos.length) {
        const atuais = mapa.get(chave) ?? [];
        const novos = [...new Set([...atuais, ...s.generos])];
        mapa.set(chave, novos);
        s.generos.forEach((g) => vistos.add(g));
      }
    }
  }
  generosEmMemoria = {
    mapa, capas, ids, porId,
    todos: [...vistos].sort((a, b) => a.localeCompare(b, 'pt-BR')),
  };
  return generosEmMemoria;
}

/**
 * Pôster da ficha: em geral um caminho do TMDB, que vai depois da base
 * (`capa:`); as capas tiradas de outras listas vêm com o endereço inteiro.
 */
export function comBase(base: string, poster: string): string {
  return /^https?:\/\//i.test(poster) ? poster : base + poster;
}

/**
 * Categoria de cada título do acervo: anime, dorama, novela, kids
 * (`categorias.txt`, gerado por gerar_categorias.py a partir do país de origem
 * e do idioma no TMDB). Título fora do arquivo é filme ou série comum.
 */
/**
 * Coleções do acervo: franquias (Marvel, DC, Star Wars...), estúdios e canais
 * (Pixar, Netflix...) e temas (`colecoes.txt`, gerado por gerar_colecoes.py do
 * TMDB): "filtro<TAB>id<TAB>grupo<TAB>rótulo" e depois "tipo<TAB>título<TAB>ids".
 */
export interface FiltroColecao { id: string; grupo: string; rotulo: string }
export interface Colecoes { filtros: FiltroColecao[]; mapa: Map<string, string[]> }

let colecoesEmMemoria: Promise<Colecoes> | null = null;

export function colecoesDoAcervo(): Promise<Colecoes> {
  sincronizar();
  if (colecoesEmMemoria) return colecoesEmMemoria;
  colecoesEmMemoria = (async () => {
    const texto = await arquivo('colecoes.txt');
    const filtros: FiltroColecao[] = [];
    const mapa = new Map<string, string[]>();
    for (const linha of (texto ?? '').split('\n')) {
      if (!linha || linha[0] === '#') continue;
      const c = linha.split('\t');
      if (c[0] === 'filtro' && c.length >= 4) { filtros.push({ id: c[1], grupo: c[2], rotulo: c[3].trim() }); continue; }
      if (c.length < 3 || (c[0] !== 'f' && c[0] !== 's')) continue;
      const ids = c[2].split(',').map((x) => x.trim()).filter(Boolean);
      if (ids.length) mapa.set(`${c[0]}|${c[1]}`, ids);
    }
    return { filtros, mapa };
  })().catch(() => {
    colecoesEmMemoria = null;
    return { filtros: [], mapa: new Map() };
  });
  return colecoesEmMemoria;
}

export function temColecao(c: Colecoes | null, titulo: string, serie: boolean, id: string): boolean {
  if (!c) return false;
  const k = serie ? 's|' : 'f|';
  const lista = c.mapa.get(k + titulo) ?? c.mapa.get(k + titulo.replace(/\s*\(\d{4}\)\s*$/, ''));
  return !!lista && lista.includes(id);
}

export type Categoria = 'anime' | 'dorama' | 'novela' | 'kids';
export type Categorias = Map<string, Categoria[]>;

let categoriasEmMemoria: Promise<Categorias> | null = null;

export function categorias(): Promise<Categorias> {
  sincronizar();
  if (categoriasEmMemoria) return categoriasEmMemoria;
  categoriasEmMemoria = (async () => {
    const texto = await arquivo('categorias.txt');
    const mapa: Categorias = new Map();
    for (const linha of (texto ?? '').split('\n')) {
      if (!linha || linha[0] === '#') continue;
      const c = linha.split('\t');
      if (c.length < 3) continue;
      const lista = c[2].split(',').map((x) => x.trim()).filter(Boolean) as Categoria[];
      if (lista.length) mapa.set(`${c[0]}|${c[1]}`, lista);
    }
    for (const { acervo } of await acervosDasListas()) {
      for (const f of acervo.filmes) {
        if (!f.categorias.length) continue;
        const chave = `f|${f.titulo}`;
        mapa.set(chave, [...new Set([...(mapa.get(chave) ?? []), ...f.categorias])]);
      }
      for (const s of acervo.series) {
        if (!s.categorias.length) continue;
        const chave = `s|${s.titulo}`;
        mapa.set(chave, [...new Set([...(mapa.get(chave) ?? []), ...s.categorias])]);
      }
    }
    return mapa;
  })().catch(() => {
    categoriasEmMemoria = null;
    return new Map();
  });
  return categoriasEmMemoria;
}

export function temCategoria(mapa: Categorias | null, titulo: string, serie: boolean, cat: Categoria): boolean {
  if (!mapa || !mapa.size) return false;
  const k = serie ? 's|' : 'f|';
  const lista = mapa.get(k + titulo) || mapa.get(k + semAno(titulo));
  return !!lista && lista.includes(cat);
}

/** O título sem o ano final, que é como a lista de gêneros o guarda. */
export function semAno(titulo: string): string {
  return titulo.replace(/\s*\(\d{4}\)\s*$/, '').trim();
}

/**
 * A chave é o nome como o acervo o escreve — e o acervo escreve o ano dentro do
 * nome do filme, mas guarda o da série num campo à parte. Quem chama nem sempre
 * sabe de qual dos dois veio, então procura-se o nome como ele chegou e, não
 * achando, sem o ano.
 */
/** Chaves candidatas para casamento tolerante a pontuação e espaços em fichas.txt */
function chavesCandidatas(marca: string, titulo: string): string[] {
  const sAno = semAno(titulo);
  const chaves = new Set<string>();
  for (const t of [titulo, sAno]) {
    if (!t) continue;
    chaves.add(`${marca}|${t}`);
    // Variações de vírgula (com espaço / sem espaço)
    chaves.add(`${marca}|${t.replace(/,\s*/g, ', ')}`);
    chaves.add(`${marca}|${t.replace(/,\s*/g, ',')}`);
    // Variações de dois pontos
    chaves.add(`${marca}|${t.replace(/:\s*/g, ': ')}`);
    chaves.add(`${marca}|${t.replace(/:\s*/g, ':')}`);
    // Sem pontuação (dois pontos, traços - ex: Demon Slayer: Kimetsu no Yaiba -> Demon Slayer Kimetsu no Yaiba)
    chaves.add(`${marca}|${t.replace(/[:\-–—]/g, ' ').replace(/\s+/g, ' ').trim()}`);
    chaves.add(`${marca}|${t.replace(/[:\-–—]/g, '').replace(/\s+/g, ' ').trim()}`);
    // Espaços em branco normais
    chaves.add(`${marca}|${t.replace(/\s+/g, ' ').trim()}`);
  }
  return [...chaves];
}

/**
 * O pôster de um título, pelo id que o gerador já resolveu.
 *
 * Antes a capa era procurada pelo nome no TMDB, no navegador de cada pessoa:
 * lento, e errado quando dois filmes se chamam igual. Quem não tem ficha fica
 * sem capa, e a tela põe uma marca no lugar.
 */
export function capaDaFicha(g: Generos, titulo: string, serie: boolean, tmdbId?: string | number): string | null {
  const marca = serie ? 's' : 'f';
  for (const c of chavesCandidatas(marca, titulo)) {
    const val = g.capas.get(c);
    if (val) return val;
  }
  if (tmdbId) {
    const numId = Number(tmdbId);
    if (Number.isFinite(numId) && numId > 0) {
      const orig = g.porId.get(serie ? -numId : numId);
      if (orig) {
        const val = g.capas.get(`${marca}|${orig}`);
        if (val) return val;
      }
    }
  }
  return null;
}

/** O id do TMDB de um título, quando o gerador o resolveu. */
export function idDaFicha(g: Generos, titulo: string, serie: boolean): number | null {
  const marca = serie ? 's' : 'f';
  for (const c of chavesCandidatas(marca, titulo)) {
    const val = g.ids.get(c);
    if (val) return val;
  }
  return null;
}

/** O título do acervo que corresponde a um id do TMDB, se houver. */
export function tituloDoId(g: Generos, id: number, serie: boolean): string | null {
  return g.porId.get(serie ? -id : id) ?? null;
}

export function temGenero(g: Generos, titulo: string, serie: boolean, genero: string, tmdbId?: string | number): boolean {
  if (!genero) return true;
  const marca = serie ? 's' : 'f';
  let lista: string[] | undefined;
  for (const c of chavesCandidatas(marca, titulo)) {
    lista = g.mapa.get(c);
    if (lista) break;
  }
  if (!lista && tmdbId) {
    const numId = Number(tmdbId);
    if (Number.isFinite(numId) && numId > 0) {
      const orig = g.porId.get(serie ? -numId : numId);
      if (orig) {
        lista = g.mapa.get(`${marca}|${orig}`);
      }
    }
  }
  if (!lista) return false;
  if (lista.includes(genero)) return true;
  // Casamento flexível para categorias compostas de TV do TMDB
  if (genero === 'Ação' || genero === 'Aventura') {
    return lista.includes('Ação e aventura') || lista.includes('Ação') || lista.includes('Aventura');
  }
  if (genero === 'Ficção científica' || genero === 'Fantasia') {
    return lista.includes('Ficção e fantasia') || lista.includes('Ficção científica') || lista.includes('Fantasia');
  }
  return false;
}

/* ───────── Perfil Kids: o filtro mora aqui, na leitura (ver perfis/kids.ts) ───────── */

export async function filmes(letra: string, reservados = false): Promise<Filme[]> {
  return filtrarKids(await filmesBruto(letra, reservados), (f) => f.titulo, () => false);
}

export async function series(letra: string): Promise<Serie[]> {
  return filtrarKids(await seriesBruto(letra), (s) => s.titulo, () => true, (s) => s.nomeCompleto);
}

export async function buscar(termo: string): Promise<Achado[]> {
  return filtrarKids(await buscarBruto(termo), (a) => a.titulo, (a) => a.serie, (a) => a.nomeCompleto);
}

export async function todos(serie: boolean): Promise<Achado[]> {
  return filtrarKids(await todosBruto(serie), (a) => a.titulo, (a) => a.serie, (a) => a.nomeCompleto);
}

/**
 * Acha no acervo de hoje um título guardado antes (favorito, "continuar").
 * Nome + letra mudam quando as fontes mudam; o id do TMDB não. Ordem: o mesmo
 * endereço, o id do TMDB, o nome sem acento/caixa/pontuação/ano.
 */
export async function reencontrar(item: ItemDestaque, tmdbId?: string | number): Promise<ItemDestaque> {
  if (item.tipo !== 'f' && item.tipo !== 's') return item;
  const serie = item.tipo === 's';
  try {
    const lista = await todos(serie);
    if (!lista.length) return item;
    if (lista.some((a) => a.letra === item.letra && a.titulo === item.titulo)) return item;
    const g = await generos();
    const id = Number(tmdbId) || idDaFicha(g, item.titulo, serie) || 0;
    let achado: Achado | undefined;
    if (id > 0) {
      const doId = lista.filter((a) => idDaFicha(g, a.nomeCompleto, serie) === id || idDaFicha(g, a.titulo, serie) === id);
      achado = doId.find((a) => item.ano && a.ano === item.ano) ?? doId[0];
    }
    if (!achado) {
      const k = normalizar(semAno(item.titulo));
      if (k) {
        const iguais = lista.filter((a) => normalizar(semAno(a.titulo)) === k);
        achado = iguais.find((a) => item.ano && a.ano === item.ano) ?? iguais[0];
      }
    }
    return achado ? { ...item, titulo: achado.titulo, letra: achado.letra, ano: achado.ano } : item;
  } catch {
    return item;
  }
}

export async function colecao(tipo: ColecaoVod): Promise<SerieColecao[]> {
  return filtrarKids(await colecaoBruto(tipo), (s) => s.titulo, () => true, (s) => s.nomeCompleto);
}

export async function destaques(): Promise<FilaDestaque[]> {
  const filas = await destaquesBruto();
  if (!ehKids()) return filas;
  const out: FilaDestaque[] = [];
  for (const f of filas) {
    const itens = await filtrarKids(f.itens, (i) => i.titulo,
      (i) => (i.tipo === 'f' ? false : i.tipo === 's' ? true : 'qualquer'));
    if (itens.length) out.push({ ...f, itens });
  }
  return out;
}

export async function filme(achado: Achado): Promise<Filme | null> {
  const f = await filmeBruto(achado);
  if (!f) return null;
  return (await filtrarKids([f], (x) => x.titulo, () => false)).length ? f : null;
}

export async function serie(achado: Achado): Promise<Serie | null> {
  const s = await serieBruto(achado);
  if (!s) return null;
  return (await filtrarKids([s], (x) => x.titulo, () => true, (x) => x.nomeCompleto)).length ? s : null;
}
