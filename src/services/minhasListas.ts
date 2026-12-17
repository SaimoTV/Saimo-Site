/**
 * Minhas listas: o usuário cola o link de uma lista .m3u comum (ou escolhe um
 * arquivo):
 *  - Os canais ao vivo entram no Ao vivo divididos nas categorias certas (usa
 *    as categorias do Saimo quando existem, ou as da própria lista quando o
 *    Saimo não tiver aquela categoria).
 *  - Os filmes e episódios de séries NUNCA entram nos canais: vão separados
 *    direto para o On Demand (Filmes e Séries).
 *
 * A lista fica só neste navegador: os metadados no localStorage e os dados já
 * lidos no IndexedDB.
 */

import { useEffect, useState } from 'react';
import { anotarLista } from '../conta/remocoes';
import type { Channel, ChannelSource } from '../types/channel';
import {
  montarAcervoDaLista,
  resolverCategoriaDoCanal,
  separarCanaisJaLidos,
  separarM3u,
  type AcervoDaLista,
  type ItemVodM3u,
} from '../utils/classificarM3u';
import { chaveDoNome, ehRestrito, lerM3u, type CanalLido } from '../utils/leitorM3u';
import {
  canaisDaApi,
  deLink,
  ErroXtream,
  filmesDaApi,
  linkM3u,
  SEM_API,
  urlApi,
  verificarEntrada,
} from '../utils/xtream';

export { linkDoFormulario } from '../utils/xtream';
export { chaveDoNome, ehRestrito, lerM3u };
export type { CanalLido, FonteLida } from '../utils/leitorM3u';
export type { AcervoDaLista, EpisodioLista, FilmeLista, SerieLista } from '../utils/classificarM3u';

export interface ConteudoDaLista {
  canais: CanalLido[];
  acervo: AcervoDaLista;
}

// ───────────────────────────── baixar ─────────────────────────────

export class ErroDeLista extends Error {}

const LIMITE_BYTES = 150 * 1024 * 1024;

async function lerComLimite(r: Response): Promise<string> {
  if (!r.body) return r.text();
  const leitor = r.body.getReader();
  const pedacos: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await leitor.read();
    if (done) break;
    total += value.byteLength;
    if (total > LIMITE_BYTES) {
      leitor.cancel().catch(() => {});
      throw new ErroDeLista('A lista passa de 150 MB');
    }
    pedacos.push(value);
  }
  const todo = new Uint8Array(total);
  let ponto = 0;
  for (const p of pedacos) { todo.set(p, ponto); ponto += p.byteLength; }
  return new TextDecoder('utf-8').decode(todo);
}

async function pedir(url: string, prazo: number): Promise<string> {
  const ctrl = new AbortController();
  const timer = window.setTimeout(() => ctrl.abort(), prazo);
  try {
    const r = await fetch(url, { signal: ctrl.signal, redirect: 'follow', cache: 'no-store' });
    if (!r.ok) throw new Error(`HTTP ${r.status}`);
    return await lerComLimite(r);
  } finally {
    window.clearTimeout(timer);
  }
}

/** Confere se o texto é de uma lista .m3u e separa canais ao vivo de filmes/séries. */
export function lerListaBaixada(texto: string): ConteudoDaLista {
  const limpo = texto.replace(/^\uFEFF+/, '').trimStart();
  if (!limpo.toUpperCase().startsWith('#EXTM3U') && !/#EXTINF/i.test(limpo)) {
    throw new ErroDeLista('Isso não parece uma lista .m3u');
  }
  const { textoCanais, itensVod } = separarM3u(texto);
  const canais = lerM3u(textoCanais);
  const acervo = montarAcervoDaLista(itensVod);
  if (!canais.length && !acervo.filmes.length && !acervo.series.length) {
    throw new ErroDeLista('Essa lista está vazia');
  }
  return { canais, acervo };
}

export async function buscarTexto(url: string, prazo = 20_000): Promise<string> {
  const direto = !(window.location.protocol === 'https:' && url.startsWith('http://'));
  if (direto) {
    try { return await pedir(url, prazo); } catch (e) {
      if (e instanceof ErroDeLista) throw e;
    }
  }
  throw new ErroDeLista(direto
    ? 'Essa lista não abre no navegador (o servidor dela bloqueia). Use o app do Saimo no celular, TV ou computador.'
    : 'Lista http não abre no site (só https). Use o app do Saimo no celular, TV ou computador.');
}

export async function baixarLista(link: string): Promise<ConteudoDaLista> {
  if (!/^https?:\/\//i.test(link.trim())) throw new ErroDeLista('O link precisa começar com http:// ou https://');
  const url = link.trim();
  const conta = deLink(url);
  if (conta) {
    const peloM3u = async () => {
      let texto: string;
      try { texto = await buscarTexto(linkM3u(conta), 30_000); } catch (e) {
        if (e instanceof ErroDeLista) throw e;
        throw new ErroDeLista('Não consegui falar com o servidor');
      }
      return lerListaBaixada(texto);
    };

    let motivo: string;
    try { motivo = verificarEntrada(await buscarTexto(urlApi(conta))); } catch { return peloM3u(); }
    if (motivo === SEM_API) return peloM3u();
    if (motivo) throw new ErroDeLista(motivo);

    try {
      const [liveCats, liveStreams, vodCats, vodStreams] = await Promise.all([
        buscarTexto(urlApi(conta, 'get_live_categories')).catch(() => '[]'),
        buscarTexto(urlApi(conta, 'get_live_streams')).catch(() => '[]'),
        buscarTexto(urlApi(conta, 'get_vod_categories')).catch(() => '[]'),
        buscarTexto(urlApi(conta, 'get_vod_streams')).catch(() => '[]'),
      ]);
      const canais = canaisDaApi(conta, liveStreams, liveCats);
      let itensVod: ItemVodM3u[] = filmesDaApi(conta, vodStreams, vodCats);

      // Tenta também o M3U completo para capturar episódios de séries, se couber no limite
      try {
        const m3uCompleto = await buscarTexto(linkM3u(conta), 25_000);
        const sep = separarM3u(m3uCompleto);
        const soEpisodios = sep.itensVod.filter((i) => i.tipo === 'episodio');
        if (soEpisodios.length) itensVod = [...itensVod, ...soEpisodios];
        if (!itensVod.length && sep.itensVod.length) itensVod = sep.itensVod;
      } catch {
        // Sem M3U completo (servidor grande ou lento): segue com canais + filmes da API
      }

      const acervo = montarAcervoDaLista(itensVod);
      if (canais.length || acervo.filmes.length || acervo.series.length) {
        return { canais, acervo };
      }
      return peloM3u();
    } catch (e) {
      if (e instanceof ErroXtream) throw new ErroDeLista(e.message);
      return peloM3u();
    }
  }
  return lerListaBaixada(await buscarTexto(url, 30_000));
}

// ───────────────────────────── guardar ─────────────────────────────

export interface MinhaLista {
  id: string;
  nome: string;
  /** O link que a pessoa colou; `null` para lista vinda de arquivo. */
  link: string | null;
  atualizadaEm: number;
  ativa: boolean;
  /** Quantidade de canais ao vivo. */
  total: number;
  /** Quantidade de filmes separados para o On Demand. */
  filmes?: number;
  /** Quantidade de séries separadas para o On Demand. */
  series?: number;
}

const CHAVE = 'saimo-minhas-listas';
const EVENTO = 'saimo-minhas-listas-mudou';
const BANCO = 'saimo-minhas-listas';
const ARMAZEM_CANAIS = 'canais';
const ARMAZEM_ACERVOS = 'acervos';
export const MAXIMO_LISTAS = 10;
const DOZE_HORAS = 12 * 60 * 60 * 1000;

const ACERVO_VAZIO: AcervoDaLista = { filmes: [], series: [] };
const canaisMemoria = new Map<string, CanalLido[]>();
const acervosMemoria = new Map<string, AcervoDaLista>();
let migracaoPromessa: Promise<void> | null = null;

export function listas(): MinhaLista[] {
  try {
    const bruto = JSON.parse(localStorage.getItem(CHAVE) || '[]');
    return Array.isArray(bruto) ? bruto.filter((l) => l && typeof l.id === 'string') : [];
  } catch {
    return [];
  }
}

function salvarListas(l: MinhaLista[]): void {
  try { localStorage.setItem(CHAVE, JSON.stringify(l)); } catch { /* sem armazenamento */ }
  window.dispatchEvent(new Event(EVENTO));
}

export function aoMudar(fn: () => void): () => void {
  window.addEventListener(EVENTO, fn);
  return () => window.removeEventListener(EVENTO, fn);
}

/** Assinatura reativa para invalidar cache do On Demand quando listas VOD mudam. */
export function assinaturaVodListas(): string {
  return listas()
    .filter((l) => l.ativa && ((l.filmes ?? 0) > 0 || (l.series ?? 0) > 0 || l.filmes === undefined))
    .map((l) => `${l.id}:${l.atualizadaEm}:${l.filmes ?? '?'}:${l.series ?? '?'}`)
    .join(',');
}

export function temVodDeListas(): boolean {
  return listas().some((l) => l.ativa && ((l.filmes ?? 0) > 0 || (l.series ?? 0) > 0));
}

export function useTemVodDeListas(): boolean {
  const [tem, setTem] = useState(temVodDeListas);
  useEffect(() => {
    void garantirListasMigradas().then(() => setTem(temVodDeListas()));
    return aoMudar(() => setTem(temVodDeListas()));
  }, []);
  return tem;
}

function abrirBanco(): Promise<IDBDatabase> {
  return new Promise((ok, falha) => {
    const pedido = indexedDB.open(BANCO, 2);
    pedido.onupgradeneeded = () => {
      const db = pedido.result;
      if (!db.objectStoreNames.contains(ARMAZEM_CANAIS)) db.createObjectStore(ARMAZEM_CANAIS);
      if (!db.objectStoreNames.contains(ARMAZEM_ACERVOS)) db.createObjectStore(ARMAZEM_ACERVOS);
    };
    pedido.onsuccess = () => ok(pedido.result);
    pedido.onerror = () => falha(pedido.error);
  });
}

async function gravarDadosLista(id: string, canais: CanalLido[], acervo: AcervoDaLista): Promise<void> {
  canaisMemoria.set(id, canais);
  acervosMemoria.set(id, acervo);
  try {
    const bd = await abrirBanco();
    await new Promise<void>((ok, falha) => {
      const t = bd.transaction([ARMAZEM_CANAIS, ARMAZEM_ACERVOS], 'readwrite');
      t.objectStore(ARMAZEM_CANAIS).put(canais, id);
      t.objectStore(ARMAZEM_ACERVOS).put(acervo, id);
      t.oncomplete = () => ok();
      t.onerror = () => falha(t.error);
    });
    bd.close();
  } catch { /* sem IndexedDB: vale só até fechar a página */ }
}

async function lerCanaisBrutos(id: string): Promise<CanalLido[]> {
  const memoria = canaisMemoria.get(id);
  if (memoria) return memoria;
  try {
    const bd = await abrirBanco();
    const canais = await new Promise<CanalLido[]>((ok) => {
      const pedido = bd.transaction(ARMAZEM_CANAIS).objectStore(ARMAZEM_CANAIS).get(id);
      pedido.onsuccess = () => ok(Array.isArray(pedido.result) ? pedido.result : []);
      pedido.onerror = () => ok([]);
    });
    bd.close();
    canaisMemoria.set(id, canais);
    return canais;
  } catch {
    return [];
  }
}

async function lerAcervoGuardado(id: string): Promise<AcervoDaLista> {
  const memoria = acervosMemoria.get(id);
  if (memoria) return memoria;
  try {
    const bd = await abrirBanco();
    const acervo = await new Promise<AcervoDaLista>((ok) => {
      const pedido = bd.transaction(ARMAZEM_ACERVOS).objectStore(ARMAZEM_ACERVOS).get(id);
      pedido.onsuccess = () => {
        const r = pedido.result;
        ok(r && Array.isArray(r.filmes) && Array.isArray(r.series) ? (r as AcervoDaLista) : ACERVO_VAZIO);
      };
      pedido.onerror = () => ok(ACERVO_VAZIO);
    });
    bd.close();
    acervosMemoria.set(id, acervo);
    return acervo;
  } catch {
    return ACERVO_VAZIO;
  }
}

/**
 * Se alguma lista foi salva antes da separação (quando filmes e séries ficavam
 * misturados em `canais`), separa automaticamente uma única vez sem precisar
 * adicionar a lista de novo.
 */
export async function garantirListasMigradas(): Promise<void> {
  const pendentes = listas().filter((l) => l.filmes === undefined || l.series === undefined);
  if (!pendentes.length) return;
  if (migracaoPromessa) return migracaoPromessa;

  migracaoPromessa = (async () => {
    try {
      let mudou = false;
      const atuais = listas();
      for (let i = 0; i < atuais.length; i++) {
        const l = atuais[i];
        if (l.filmes !== undefined && l.series !== undefined) continue;
        const guardados = await lerCanaisBrutos(l.id);
        const { canais, itensVod } = separarCanaisJaLidos(guardados);
        const acervo = montarAcervoDaLista(itensVod);
        await gravarDadosLista(l.id, canais, acervo);
        atuais[i] = {
          ...l,
          total: canais.length,
          filmes: acervo.filmes.length,
          series: acervo.series.length,
        };
        mudou = true;
      }
      if (mudou) salvarListas(atuais);
    } finally {
      migracaoPromessa = null;
    }
  })();

  return migracaoPromessa;
}

async function apagarDadosLista(id: string): Promise<void> {
  canaisMemoria.delete(id);
  acervosMemoria.delete(id);
  try {
    const bd = await abrirBanco();
    await new Promise<void>((ok) => {
      const t = bd.transaction([ARMAZEM_CANAIS, ARMAZEM_ACERVOS], 'readwrite');
      t.objectStore(ARMAZEM_CANAIS).delete(id);
      t.objectStore(ARMAZEM_ACERVOS).delete(id);
      t.oncomplete = () => ok();
      t.onerror = () => ok();
    });
    bd.close();
  } catch { /* nada guardado */ }
}

function novoId(): string {
  return Math.random().toString(36).slice(2, 8) + Date.now().toString(36).slice(-4);
}

function normalizarEntrada(entrada: CanalLido[] | ConteudoDaLista): ConteudoDaLista {
  if (Array.isArray(entrada)) {
    const { canais, itensVod } = separarCanaisJaLidos(entrada);
    return { canais, acervo: montarAcervoDaLista(itensVod) };
  }
  return entrada;
}

/** Acrescenta uma lista já lida (do link ou de um arquivo). */
export async function adicionarLista(
  nome: string,
  link: string | null,
  entrada: CanalLido[] | ConteudoDaLista,
): Promise<MinhaLista> {
  const atuais = listas();
  if (atuais.length >= MAXIMO_LISTAS) throw new ErroDeLista(`Já são ${MAXIMO_LISTAS} listas: remova uma antes`);
  if (link && atuais.some((l) => l.link === link)) throw new ErroDeLista('Essa lista já está adicionada');
  const { canais, acervo } = normalizarEntrada(entrada);
  const lista: MinhaLista = {
    id: novoId(),
    nome: nome.trim() || `Lista ${atuais.length + 1}`,
    link,
    atualizadaEm: Date.now(),
    ativa: true,
    total: canais.length,
    filmes: acervo.filmes.length,
    series: acervo.series.length,
  };
  await gravarDadosLista(lista.id, canais, acervo);
  salvarListas([...atuais, lista]);
  anotarLista(link, false);
  return lista;
}

/** Baixa de novo uma lista que veio de um link. */
export async function atualizarLista(id: string): Promise<void> {
  const lista = listas().find((l) => l.id === id);
  if (!lista?.link) throw new ErroDeLista('Esta lista veio de um arquivo: escolha o arquivo de novo');
  const { canais, acervo } = await baixarLista(lista.link);
  await gravarDadosLista(id, canais, acervo);
  salvarListas(
    listas().map((l) =>
      l.id === id
        ? {
            ...l,
            atualizadaEm: Date.now(),
            total: canais.length,
            filmes: acervo.filmes.length,
            series: acervo.series.length,
          }
        : l,
    ),
  );
}

/**
 * Troca o nome e/ou o link. Link novo: baixa antes e só troca se abriu (se não,
 * fica a lista de agora). O link antigo vai para as remoções, para não voltar
 * dos outros aparelhos pela conta.
 */
export async function editarLista(id: string, nome: string, link: string | null): Promise<void> {
  const atual = listas().find((l) => l.id === id);
  if (!atual) return;
  const novoNome = nome.trim() || atual.nome;
  const novoLink = link?.trim() || null;
  if (!novoLink || novoLink === atual.link || !atual.link) {
    salvarListas(listas().map((l) => (l.id === id ? { ...l, nome: novoNome } : l)));
    return;
  }
  if (listas().some((l) => l.id !== id && l.link === novoLink)) throw new ErroDeLista('Essa lista já está adicionada');
  const { canais, acervo } = await baixarLista(novoLink);
  await gravarDadosLista(id, canais, acervo);
  salvarListas(
    listas().map((l) =>
      l.id === id
        ? { ...l, nome: novoNome, link: novoLink, atualizadaEm: Date.now(), total: canais.length, filmes: acervo.filmes.length, series: acervo.series.length }
        : l,
    ),
  );
  anotarLista(atual.link, true);
  anotarLista(novoLink, false);
}

export function definirAtiva(id: string, ativa: boolean): void {
  salvarListas(listas().map((l) => (l.id === id ? { ...l, ativa } : l)));
}

/** `anotar` falso: quem tira é a sincronia (a remoção já veio anotada de outro aparelho). */
export async function removerLista(id: string, anotar = true): Promise<void> {
  const link = listas().find((l) => l.id === id)?.link;
  await apagarDadosLista(id);
  salvarListas(listas().filter((l) => l.id !== id));
  if (anotar) anotarLista(link, true);
}

let atualizando = false;
/** Ao abrir o site: atualiza, uma de cada vez e sem avisar, as listas com mais de 12 h. */
export async function atualizarVencidas(): Promise<void> {
  if (atualizando) return;
  atualizando = true;
  try {
    await garantirListasMigradas();
    for (const l of listas()) {
      if (l.link && l.ativa && Date.now() - l.atualizadaEm > DOZE_HORAS) {
        try { await atualizarLista(l.id); } catch { /* mantém a que está guardada */ }
      }
    }
  } finally {
    atualizando = false;
  }
}

/** Formata resumo legível de quantidades ("120 canais · 850 filmes · 90 séries"). */
export function resumoContagemLista(l: Pick<MinhaLista, 'total' | 'filmes' | 'series'>): string {
  const partes: string[] = [];
  if (l.total > 0) partes.push(`${l.total} ${l.total === 1 ? 'canal' : 'canais'}`);
  if ((l.filmes ?? 0) > 0) partes.push(`${l.filmes} ${l.filmes === 1 ? 'filme' : 'filmes'}`);
  if ((l.series ?? 0) > 0) partes.push(`${l.series} ${l.series === 1 ? 'série' : 'séries'}`);
  return partes.join(' · ') || '0 itens';
}

// ───────────────────────── do leitor para o site ─────────────────────────

/** Converte canais lidos da lista em canais do site, divididos nas categorias corretas. */
export function paraCanais(
  lista: MinhaLista,
  lidos: CanalLido[],
  desbloqueado: boolean,
  categoriasSaimoPorCanal?: ReadonlyMap<string, string>,
): Channel[] {
  const saida: Channel[] = [];
  for (const c of lidos) {
    if (!desbloqueado && ehRestrito(c)) continue;
    const sources: ChannelSource[] = c.fontes.map((f) => ({
      url: f.url,
      quality: f.qualidade ?? undefined,
      referer: f.referer ?? undefined,
      userAgent: f.ua ?? undefined,
      keyId: f.keyId ?? undefined,
      key: f.key ?? undefined,
    }));
    saida.push({
      id: `minha-${lista.id}-${chaveDoNome(c.nome)}`,
      name: c.nome,
      url: sources[0]?.url ?? '',
      logo: c.logo ?? undefined,
      category: resolverCategoriaDoCanal(c, categoriasSaimoPorCanal),
      sources,
    });
  }
  return saida.sort((a, b) => a.name.localeCompare(b.name, 'pt-BR'));
}

/** Os canais ao vivo de todas as listas ativas, nas categorias corretas. */
export async function canaisDasListas(
  desbloqueado: boolean,
  categoriasSaimoPorCanal?: ReadonlyMap<string, string>,
): Promise<Channel[]> {
  await garantirListasMigradas();
  const todos: Channel[] = [];
  for (const l of listas()) {
    if (!l.ativa) continue;
    todos.push(...paraCanais(l, await lerCanaisBrutos(l.id), desbloqueado, categoriasSaimoPorCanal));
  }
  return todos;
}

/** Os acervos de filmes e séries de todas as listas ativas, para o `vodService`. */
export async function acervosDasListas(): Promise<{ lista: MinhaLista; acervo: AcervoDaLista }[]> {
  await garantirListasMigradas();
  const saida: { lista: MinhaLista; acervo: AcervoDaLista }[] = [];
  for (const l of listas()) {
    if (!l.ativa) continue;
    if ((l.filmes ?? 0) === 0 && (l.series ?? 0) === 0) continue;
    const acervo = await lerAcervoGuardado(l.id);
    if (acervo.filmes.length || acervo.series.length) {
      saida.push({ lista: l, acervo });
    }
  }
  return saida;
}
