/**
 * Canais regionais das redes Globo, SBT, Record e Band (contrato em docs/canais-regionais.md).
 *
 * Três jeitos de ver: `todos` (cada praça no seu canal), `escolher` (só as praças marcadas) e
 * `agrupar` (padrão): um canal por rede, com as praças como fontes, cada uma com o nome da praça.
 * Usado pelo site e pelas TVs Samsung/LG.
 */
export type ModoRegional = 'todos' | 'escolher' | 'agrupar';

export const REDES = ['Globo', 'SBT', 'Record', 'Band'];
const NAO_REGIONAL = new Set(['news', 'sports', 'sport', 'play', 'filmes', 'kids', 'mais', 'series', 'novelas', 'cine', 'noticias', 'plus', 'msc']);
const ETIQUETAS = new Set(['hd', 'fhd', 'sd', '4k', 'uhd', 'h265', 'hevc']);

export const TITULOS: Record<ModoRegional, { titulo: string; detalhe: string }> = {
  agrupar: { titulo: 'Agrupar por rede (recomendado)', detalhe: 'Um canal por rede; as praças viram fontes, com o nome de cada uma.' },
  todos: { titulo: 'Ver todos os canais regionais', detalhe: 'Cada praça aparece como um canal.' },
  escolher: { titulo: 'Escolher quais ver', detalhe: 'Você marca as praças que quer na lista.' },
};

const CH_MODO = 'saimo-regionais-modo';
const CH_ESC = 'saimo-regionais-escolhidos';
const ouvintes = new Set<() => void>();
const aviso = () => ouvintes.forEach((f) => f());

export const aoMudarRegionais = (f: () => void) => { ouvintes.add(f); return () => { ouvintes.delete(f); }; };

const ler = (k: string) => { try { return localStorage.getItem(k); } catch { return null; } };
const gravar = (k: string, v: string) => { try { localStorage.setItem(k, v); } catch { /* sem espaço */ } };

export function modoRegional(): ModoRegional {
  const m = ler(CH_MODO);
  return m === 'todos' || m === 'escolher' || m === 'agrupar' ? m : 'agrupar';
}
export function escolhidosRegionais(): string[] {
  try { const l = JSON.parse(ler(CH_ESC) || '[]'); return Array.isArray(l) ? l : []; } catch { return []; }
}
const CH_EM = 'saimo-regionais-em';
export const regionaisEm = () => Number(ler(CH_EM)) || 0;
export function definirModoRegional(m: ModoRegional) { gravar(CH_MODO, m); gravar(CH_EM, String(Date.now())); aviso(); }
export function definirEscolhidosRegionais(l: string[]) { gravar(CH_ESC, JSON.stringify(l)); gravar(CH_EM, String(Date.now())); aviso(); }

/** Ajuste que veio da conta: vale se for mais novo que o daqui. */
export function aplicarRegionaisDaConta(r: unknown): boolean {
  const o = r as { modo?: string; escolhidos?: unknown; em?: unknown } | undefined;
  const em = Number(o?.em) || 0;
  if (!o || em <= regionaisEm() || !['todos', 'escolher', 'agrupar'].includes(String(o.modo))) return false;
  gravar(CH_MODO, String(o.modo));
  gravar(CH_ESC, JSON.stringify(Array.isArray(o.escolhidos) ? o.escolhidos : []));
  gravar(CH_EM, String(em));
  aviso();
  return true;
}

/** Assinatura que muda quando qualquer ajuste muda (para memoizar). */
export const assinaturaRegionais = () => `${modoRegional()}|${ler(CH_ESC) || ''}`;

const MARCAS = /[\u0300-\u036f]/g;
const NAO_ALFA = /[^a-z0-9]+/g;
const normalizar = (s: string) =>
  s.normalize('NFD').replace(MARCAS, '').toLowerCase().replace(NAO_ALFA, ' ').trim();
const REDES_NORM = new Map(REDES.map((r) => [normalizar(r), r]));
const cacheRegional = new Map<string, { rede: string; praca: string } | null>();

/** { rede, praca } se o nome é de um canal regional das quatro redes; praça vazia é o nacional. */
export function regionalDe(nome: string): { rede: string; praca: string } | null {
  const salvo = cacheRegional.get(nome);
  if (salvo !== undefined) return salvo;
  const resultado = calcularRegional(nome);
  cacheRegional.set(nome, resultado);
  return resultado;
}

function calcularRegional(nome: string): { rede: string; praca: string } | null {
  const palavras = normalizar(nome).split(' ').filter(Boolean);
  const rede = REDES_NORM.get(palavras[0]);
  if (!rede) return null;
  const resto = palavras.slice(1);
  while (resto.length && ETIQUETAS.has(resto[resto.length - 1])) resto.pop();
  if (resto.length && NAO_REGIONAL.has(resto[0])) return null;
  const original = nome.trim().split(/\s+/).slice(1);
  while (original.length && ETIQUETAS.has(normalizar(original[original.length - 1]))) original.pop();
  return { rede, praca: original.join(' ') };
}

/** As praças (regionais com nome de praça), para a tela de escolha. */
export function pracasDe<T extends { name: string }>(canais: T[]): T[] {
  return canais.filter((c) => (regionalDe(c.name)?.praca ?? '') !== '')
    .sort((a, b) => a.name.localeCompare(b.name));
}

/**
 * Aplica o modo escolhido. `juntar` monta o canal da rede com as praças (nacional, depois SP,
 * depois as outras por nome), cada uma com o nome que vira o rótulo das fontes.
 */
export function aplicarRegionais<T extends { name: string }>(
  canais: T[],
  juntar: (rede: string, membros: { canal: T; praca: string }[]) => T,
): T[] {
  const modo = modoRegional();
  if (modo === 'todos') return canais;
  if (modo === 'escolher') {
    const marcados = new Set(escolhidosRegionais());
    return canais.filter((c) => {
      const r = regionalDe(c.name);
      return !r || r.praca === '' || marcados.has(c.name);
    });
  }
  const grupos = new Map<string, { canal: T; praca: string }[]>();
  const posicao = new Map<string, number>();
  const saida: T[] = [];
  for (const c of canais) {
    const r = regionalDe(c.name);
    if (!r) { saida.push(c); continue; }
    if (!grupos.has(r.rede)) { posicao.set(r.rede, saida.length); saida.push(c); grupos.set(r.rede, []); }
    grupos.get(r.rede)!.push({ canal: c, praca: r.praca });
  }
  const peso = (m: { praca: string }) => (m.praca === '' ? 0 : normalizar(m.praca) === 'sp' ? 1 : 2);
  for (const [rede, membros] of grupos) {
    membros.sort((a, b) => peso(a) - peso(b) || a.canal.name.localeCompare(b.canal.name));
    saida[posicao.get(rede)!] = juntar(rede, membros);
  }
  return saida;
}

/** A lista inteira (antes de agrupar ou esconder praças), para a tela de escolha. */
let todosOsNomes: string[] = [];
export function lembrarTodos(canais: { name: string }[]) { todosOsNomes = pracasDe(canais).map((c) => c.name); }
export const nomesDasPracas = () => todosOsNomes;
