/**
 * Filtro do Ao vivo: todas as listas ou só uma que a pessoa colocou (a lista
 * principal, uma de "Minhas listas" ou um addon de canais). Mesma regra dos
 * outros apps. Compartilhado pelo site, pelas TVs (tv-native) e copiado no Fire TV (Vega): sem DOM.
 */
export interface OpcaoDeLista { id: string; nome: string }

interface CanalFiltravel { id: string }

/* No Fire TV (Vega) não há `localStorage`: a escolha chega por parâmetro. */
declare const localStorage: { getItem(k: string): string | null; setItem(k: string, v: string): void };

const CHAVE = 'saimo_filtro_lista';
const PRINCIPAL = 'principal';
let ouvintes: Array<() => void> = [];

export function listaEscolhida(): string {
  try { return localStorage.getItem(CHAVE) || ''; } catch { return ''; }
}

export function escolherLista(id: string): void {
  try { localStorage.setItem(CHAVE, id); } catch { /* sem armazenamento */ }
  ouvintes.forEach((f) => f());
}

export function aoMudarFiltro(f: () => void): () => void {
  ouvintes.push(f);
  return () => { ouvintes = ouvintes.filter((x) => x !== f); };
}

/** Canais de uma lista da pessoa têm id "minha-<lista>-..."; os de addon, "addon:<addon>:...". */
const daLista = (c: CanalFiltravel, id: string) => c.id.indexOf(`minha-${id}-`) === 0;
const doAddon = (c: CanalFiltravel, id: string) => c.id.indexOf(`addon:${id}:`) === 0;
const acrescentado = (c: CanalFiltravel) => c.id.indexOf('minha-') === 0 || c.id.indexOf('addon:') === 0;

export function separarPorLista<C extends CanalFiltravel>(
  canais: C[],
  listas: OpcaoDeLista[],
  addons: OpcaoDeLista[],
  escolhida: string = listaEscolhida(),
): { opcoes: OpcaoDeLista[]; escolha: string; visiveis: C[] } {
  const regras: Array<{ id: string; nome: string; tem: (c: C) => boolean }> = [
    { id: PRINCIPAL, nome: 'Lista principal', tem: (c: C) => !acrescentado(c) },
  ];
  listas.forEach((l) => regras.push({ id: `l:${l.id}`, nome: l.nome, tem: (c) => daLista(c, l.id) }));
  addons.forEach((a) => regras.push({ id: `a:${a.id}`, nome: a.nome, tem: (c) => doAddon(c, a.id) }));
  const comCanais = regras.filter((r) => canais.some(r.tem));
  if (comCanais.length < 2) return { opcoes: [], escolha: '', visiveis: canais };
  const atual = comCanais.filter((r) => r.id === escolhida)[0];
  return {
    opcoes: comCanais.map((r) => ({ id: r.id, nome: r.nome })),
    escolha: atual ? atual.id : '',
    visiveis: atual ? canais.filter(atual.tem) : canais,
  };
}
