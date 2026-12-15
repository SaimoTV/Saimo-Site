/**
 * Os dois endereços (no formato do Saimo) de onde o site lê a lista de canais e
 * a de filmes e séries. O site não traz endereço nenhum: a pessoa informa em
 * Ajustes > Listas (ou adiciona uma lista M3U / com usuário e senha em "Minhas
 * listas"). Quem já usava um endereço o tem gravado e continua com ele.
 *
 *   linkCanais  catalogo.txt, canais.txt, restritos.txt, radios.txt, guia.txt
 *   linkFilmes  a pasta vod/: indice.txt, filmes-A.txt, imdb/…, novidades.json
 *
 * No armazenamento do navegador: valor ausente = padrão; texto vazio guardado
 * = lista desligada de propósito (estado vazio, nenhum pedido de rede).
 */
import { fetchDeLista } from './cofre';
import { useSyncExternalStore } from 'react';
import { normalizarEndereco, resolverEndereco } from '../utils/enderecoLista';

export { normalizarEndereco };


const CHAVE_CANAIS = 'saimo-link-canais';
const CHAVE_FILMES = 'saimo-link-filmes';
const CHAVE_MIGRADO = 'saimo-sem-listas-v1';
/** Quando a pessoa escolheu os endereços por último (ms), para a sincronia saber qual vale. */
const CHAVE_EM = 'saimo-links-em';

export function linksEm(): number {
  try { return Number(localStorage.getItem(CHAVE_EM)) || 0; } catch { return 0; }
}
const EVENTO = 'saimo-listas-mudaram';

export type Lista = 'canais' | 'filmes';

/** Arquivo que prova que o endereço é de uma lista de verdade. */
const ARQUIVO_DE_TESTE: Record<Lista, string> = { canais: 'catalogo.txt', filmes: 'indice.txt' };

function ler(chave: string): string {
  try { return resolverEndereco(localStorage.getItem(chave), ''); } catch { return ''; }
}

// Sem localStorage (aba privada estrita) o endereço vale só até recarregar.
const memoria: Record<Lista, string> = { canais: '', filmes: '' };
let lidoDoDisco = false;

function carregar(): void {
  if (lidoDoDisco) return;
  lidoDoDisco = true;
  memoria.canais = ler(CHAVE_CANAIS);
  memoria.filmes = ler(CHAVE_FILMES);
}

/** Endereço-base da lista de canais, com barra no fim; `''` se não houver. */
export function linkCanais(): string { carregar(); return memoria.canais; }
/** Endereço-base da lista de filmes e séries, com barra no fim; `''` se não houver. */
export function linkFilmes(): string { carregar(); return memoria.filmes; }

export function definirLink(lista: Lista, endereco: string, em = Date.now()): void {
  carregar();
  try { localStorage.setItem(CHAVE_EM, String(em)); } catch { /* segue */ }
  const chave = lista === 'canais' ? CHAVE_CANAIS : CHAVE_FILMES;
  memoria[lista] = endereco;
  // Vazio é guardado como vazio: a lista fica desligada, não volta ao padrão.
  try { localStorage.setItem(chave, endereco); } catch { /* segue só na memória desta visita */ }
  window.dispatchEvent(new Event(EVENTO));
}

function assinar(aviso: () => void): () => void {
  window.addEventListener(EVENTO, aviso);
  return () => window.removeEventListener(EVENTO, aviso);
}

/** Os dois endereços como texto único, para o React comparar por valor. */
const instantaneo = () => `${linkCanais()}\n${linkFilmes()}`;

/** Re-renderiza a tela quando um dos endereços muda. */
export function useListas(): { canais: string; filmes: string } {
  const valor = useSyncExternalStore(assinar, instantaneo, () => '\n');
  const [canais, filmes] = valor.split('\n');
  return { canais, filmes };
}

/** `GET <base><arquivo>` deve dar 200. Qualquer falha (rede, CORS, 404) é "não abriu". */
export async function testarEndereco(lista: Lista, base: string): Promise<boolean> {
  const controle = new AbortController();
  const limite = window.setTimeout(() => controle.abort(), 12_000);
  try {
    const r = await fetchDeLista(`${base}${ARQUIVO_DE_TESTE[lista]}`, [base], { cache: 'no-store', signal: controle.signal });
    return r.status === 200;
  } catch {
    return false;
  } finally {
    window.clearTimeout(limite);
  }
}

// ============================================================
// CACHES DE LISTAS
// ============================================================

/** Chaves do localStorage que guardam conteúdo de lista, por qual endereço. */
const CACHES_DE_CANAIS = [
  'saimo-catalogo-v2', 'saimo-guia-tabelas', 'saimo-restritos-v1',
  'saimo-epg-v3', 'saimo-epg-v4', 'saimo-epg-v5', 'saimo-epg-v6',
];
const CACHES_DE_RADIOS = ['saimo-radios-lista'];

function apagarChaves(chaves: string[]): void {
  for (const c of chaves) { try { localStorage.removeItem(c); } catch { /* nada a apagar */ } }
}

/** Apaga o que foi guardado de uma lista, ao trocar ou tirar o endereço. */
export function apagarDadosDa(lista: Lista): void {
  if (lista === 'canais') apagarChaves([...CACHES_DE_CANAIS, ...CACHES_DE_RADIOS]);
}

/**
 * Primeira execução desta versão: esquece o que as versões anteriores
 * guardaram (catálogo, rádios, guia, fichas) em localStorage e Cache Storage.
 * Favoritos, progresso e ajustes ficam. Roda uma vez, marcada em disco.
 */
export function migrarUmaVez(): void {
  try {
    if (localStorage.getItem(CHAVE_MIGRADO)) return;
  } catch { return; }
  apagarChaves([...CACHES_DE_CANAIS, ...CACHES_DE_RADIOS]);
  try {
    // O site não usa IndexedDB para listas; só a casca do app fica no Cache Storage.
    if ('caches' in window) {
      void caches.keys().then((nomes) => Promise.all(
        nomes.filter((n) => !n.startsWith('saimo-casca')).map((n) => caches.delete(n)),
      ));
    }
  } catch { /* sem Cache Storage */ }
  try { localStorage.setItem(CHAVE_MIGRADO, '1'); } catch { /* tenta de novo na próxima */ }
}
