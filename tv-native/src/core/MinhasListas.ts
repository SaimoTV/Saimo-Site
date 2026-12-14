/**
 * Minhas listas: listas .m3u do usuário, guardadas só na TV (dados no
 * localStorage, canais lidos no IndexedDB). O leitor é o mesmo do site.
 */

import { chaveDoNome, ehRestrito, lerM3u } from '../../../src/utils/leitorM3u';
import { canaisXtream, deLink, ErroXtream } from '../../../src/utils/xtream';
import type { CanalLido } from '../../../src/utils/leitorM3u';
import { State } from './State';
import { anotarLista } from '../../../src/conta/remocoes';
import { ehVod, ListaVod } from './ListaVod';
import type { Channel } from './Api';

export interface MinhaLista { id: string; nome: string; link: string; atualizadaEm: number; ativa: boolean; total: number; filmes?: number; series?: number; }

const CHAVE = 'saimo_tv_minhas_listas';
const DOZE_HORAS = 12 * 3600 * 1000;

function banco(): Promise<IDBDatabase> {
  return new Promise((ok, falha) => {
    const p = indexedDB.open('saimo-minhas-listas', 1);
    p.onupgradeneeded = () => p.result.createObjectStore('canais');
    p.onsuccess = () => ok(p.result);
    p.onerror = () => falha(p.error);
  });
}

async function guardar(id: string, canais: CanalLido[] | null) {
  const bd = await banco();
  await new Promise<void>((ok) => {
    const t = bd.transaction('canais', 'readwrite');
    if (canais) t.objectStore('canais').put(canais, id); else t.objectStore('canais').delete(id);
    t.oncomplete = () => ok();
    t.onerror = () => ok();
  });
  bd.close();
}

async function ler(id: string): Promise<CanalLido[]> {
  const bd = await banco();
  const r = await new Promise<CanalLido[]>((ok) => {
    const p = bd.transaction('canais').objectStore('canais').get(id);
    p.onsuccess = () => ok(Array.isArray(p.result) ? p.result : []);
    p.onerror = () => ok([]);
  });
  bd.close();
  return r;
}

/** Baixa um texto (M3U ou resposta da API). Erro genérico, sem o endereço. */
export async function buscarTexto(url: string): Promise<string> {
  const ctrl = new AbortController();
  const prazo = setTimeout(() => ctrl.abort(), 30000);
  let texto: string;
  try {
    const r = await fetch(url, { signal: ctrl.signal, redirect: 'follow', cache: 'no-store' });
    if (!r.ok) throw new Error();
    texto = await r.text();
  } catch {
    throw new Error('Não consegui baixar essa lista');
  } finally {
    clearTimeout(prazo);
  }
  if (texto.length > 30 * 1024 * 1024) throw new Error('A lista passa de 30 MB');
  return texto;
}

/** Canais ao vivo da lista, e quantos filmes e séries ela trouxe para o On Demand. */
async function baixar(id: string, link: string): Promise<{ canais: CanalLido[]; filmes: number; series: number }> {
  if (!/^https?:\/\//i.test(link)) throw new Error('O link precisa começar com http:// ou https://');
  // Conta com usuário e senha (Xtream): lê pela API do servidor.
  const conta = deLink(link);
  if (conta) {
    let canais: CanalLido[];
    try {
      canais = await canaisXtream(conta, buscarTexto, lerM3u);
    } catch (e) {
      throw e instanceof ErroXtream ? new Error(e.message) : e;
    }
    // Filmes e séries da conta vão para o On Demand (a API traz separado).
    // Sem API (o servidor só deu o M3U): separa os filmes/episódios do próprio M3U.
    const vod = await ListaVod.baixarConta(id, link);
    if (!vod) {
      if (canais.some((c) => ehVod(c.fontes[0]?.url || ''))) return ListaVod.separarDoM3u(id, canais);
      return { canais, ...ListaVod.contagem(id) };
    }
    return { canais: canais.filter((c) => !ehVod(c.fontes[0]?.url || '')), ...vod };
  }
  const texto = await buscarTexto(link);
  const limpo = texto.replace(/^\uFEFF+/, '').trimStart();
  if (!limpo.toUpperCase().startsWith('#EXTM3U') && !/#EXTINF/i.test(limpo)) throw new Error('Isso não parece uma lista .m3u');
  // Filmes e episódios de série da lista saem dos canais e vão para o On Demand.
  const r = ListaVod.separarDoM3u(id, lerM3u(texto));
  if (!r.canais.length && !r.filmes && !r.series) throw new Error('Essa lista não tem canais');
  return r;
}

export class MinhasListas {
  static listas(): MinhaLista[] {
    try {
      const l = JSON.parse(localStorage.getItem(CHAVE) || '[]');
      return Array.isArray(l) ? l : [];
    } catch {
      return [];
    }
  }

  private static salvar(l: MinhaLista[]) {
    localStorage.setItem(CHAVE, JSON.stringify(l));
  }

  static async adicionar(link: string, nome: string) {
    const atuais = this.listas();
    if (atuais.length >= 10) throw new Error('Já são 10 listas: remova uma antes');
    if (atuais.some((x) => x.link === link.trim())) throw new Error('Essa lista já está adicionada');
    const id = Date.now().toString(36);
    const { canais, filmes, series } = await baixar(id, link.trim());
    await guardar(id, canais);
    this.salvar([...atuais, { id, nome: nome.trim() || `Lista ${atuais.length + 1}`, link: link.trim(), atualizadaEm: Date.now(), ativa: true, total: canais.length, filmes, series }]);
    anotarLista(link.trim(), false);
  }

  static async atualizar(id: string) {
    const l = this.listas().find((x) => x.id === id);
    if (!l) return;
    const { canais, filmes, series } = await baixar(id, l.link);
    await guardar(id, canais);
    this.salvar(this.listas().map((x) => (x.id === id ? { ...x, atualizadaEm: Date.now(), total: canais.length, filmes, series } : x)));
  }

  /**
   * Troca o nome e/ou o link. Link novo: baixa antes e só troca se a lista
   * nova abriu (se não, fica a antiga, sem perder nada).
   */
  static async editar(id: string, nome: string, link: string) {
    const l = this.listas().find((x) => x.id === id);
    if (!l) return;
    const novoNome = nome.trim() || l.nome;
    const novoLink = link.trim();
    if (!novoLink || novoLink === l.link) {
      this.salvar(this.listas().map((x) => (x.id === id ? { ...x, nome: novoNome } : x)));
      return;
    }
    if (this.listas().some((x) => x.id !== id && x.link === novoLink)) throw new Error('Essa lista já está adicionada');
    const { canais, filmes, series } = await baixar(id, novoLink);
    await guardar(id, canais);
    this.salvar(this.listas().map((x) => (x.id === id ? { ...x, nome: novoNome, link: novoLink, atualizadaEm: Date.now(), total: canais.length, filmes, series } : x)));
    // A conta guarda as listas pelo link: o antigo sai, para não voltar dos outros aparelhos.
    anotarLista(l.link, true);
    anotarLista(novoLink, false);
  }

  static alternar(id: string) {
    this.salvar(this.listas().map((x) => (x.id === id ? { ...x, ativa: !x.ativa } : x)));
  }

  static async remover(id: string) {
    const l = this.listas().find((x) => x.id === id);
    await guardar(id, null);
    await ListaVod.esquecer(id);
    this.salvar(this.listas().filter((x) => x.id !== id));
    anotarLista(l?.link, true);
  }

  /** Atualiza em silêncio as listas com mais de 12 h e devolve os canais ativos. */
  static async canais(): Promise<Channel[]> {
    const saida: Channel[] = [];
    for (const l of this.listas()) {
      if (!l.ativa) continue;
      if (Date.now() - l.atualizadaEm > DOZE_HORAS) {
        try { await this.atualizar(l.id); } catch { /* fica a guardada */ }
      }
      for (const c of await ler(l.id)) {
        // Lista guardada antes da 3.5.11: filme/episódio ainda junto dos canais.
        if (ehVod(c.fontes[0]?.url || '')) continue;
        if (!State.unlockedExtras && ehRestrito(c)) continue;
        saida.push({
          id: `minha-${l.id}-${chaveDoNome(c.nome)}`,
          number: 0,
          name: c.nome,
          category: 'Minhas listas',
          logo: c.logo || '',
          variants: c.fontes.map((f) => ({
            url: f.url,
            quality: f.qualidade || undefined,
            referer: f.referer || undefined,
            userAgent: f.ua || undefined,
            clearKey: f.keyId && f.key ? `${f.keyId}:${f.key}` : undefined,
          })),
        });
      }
    }
    return saida.sort((a, b) => a.name.localeCompare(b.name, 'pt-BR'));
  }
}

// O On Demand das listas usa a mesma busca e as mesmas listas desta tela.
ListaVod.buscar = buscarTexto;
ListaVod.listas = () => MinhasListas.listas();
