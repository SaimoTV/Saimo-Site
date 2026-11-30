/**
 * Filtro da tela Eventos por esporte e por campeonato (site e TVs Samsung/LG),
 * com as mesmas regras do TV Box e do celular (FiltroEventos.kt).
 *
 * A agenda não diz o esporte; ele sai do nome do campeonato e dos times
 * ("Superliga" é vôlei, "NBA" é basquete...). O que não se reconhece é futebol.
 */

const REGRAS: Array<[RegExp, string]> = [
  [/\b(volei|voleibol|volleyball|superliga|vnl)\b/, 'Vôlei'],
  [/\b(futsal|lnf)\b/, 'Futsal'],
  [/\b(nba|nbb|wnba|basquete|basketball|euroleague|euroliga|fiba|ncaab|ncaaw|acb|lnb)\b/, 'Basquete'],
  [/\b(nfl|futebol americano|ncaaf|college football)\b/, 'Futebol americano'],
  [/\b(ufc|mma|boxe|boxing|pfl|bellator|luta|lutas|wwe)\b/, 'Lutas'],
  [/\b(formula|f1|f2|f3|motogp|nascar|stock car|indy|indycar|rally|wec|automobilismo)\b/, 'Automobilismo'],
  [/\b(atp|wta|tenis|tennis|wimbledon|roland garros|copa davis|davis cup)\b/, 'Tênis'],
  [/\b(nhl|hoquei|hockey)\b/, 'Hóquei'],
  [/\b(mlb|beisebol|baseball)\b/, 'Beisebol'],
  [/\b(handebol|handball)\b/, 'Handebol'],
  [/\b(golfe|golf|pga|lpga)\b/, 'Golfe'],
  [/\b(rugby)\b/, 'Rúgbi'],
];

const normalizar = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

export function esporteDe(liga: string, casa = '', fora = ''): string {
  const t = normalizar(`${liga} ${casa} ${fora}`);
  for (const [re, nome] of REGRAS) if (re.test(t)) return nome;
  return 'Futebol';
}

export const campeonatoDe = (liga: string) => (liga || '').trim() || 'Outros';

export interface FiltroEventos { esporte: string | null; campeonato: string | null }

/** A escolha vale enquanto o app está aberto. */
export const filtroEventos: FiltroEventos = { esporte: null, campeonato: null };

type Campos<T> = (j: T) => { liga: string; casa: string; fora: string };

export function aplicarFiltro<T>(jogos: T[], campos: Campos<T>, f: FiltroEventos = filtroEventos): T[] {
  return jogos.filter((j) => {
    const c = campos(j);
    return (!f.esporte || esporteDe(c.liga, c.casa, c.fora) === f.esporte) && (!f.campeonato || campeonatoDe(c.liga) === f.campeonato);
  });
}

function contar(nomes: string[]): Array<[string, number]> {
  const m = new Map<string, number>();
  for (const n of nomes) m.set(n, (m.get(n) || 0) + 1);
  return [...m.entries()].sort((a, b) => b[1] - a[1]);
}

export function esportesDos<T>(jogos: T[], campos: Campos<T>): Array<[string, number]> {
  return contar(jogos.map((j) => { const c = campos(j); return esporteDe(c.liga, c.casa, c.fora); }));
}

/** Campeonatos do esporte escolhido (ou de todos). */
export function campeonatosDos<T>(jogos: T[], campos: Campos<T>, f: FiltroEventos = filtroEventos): Array<[string, number]> {
  return contar(jogos
    .filter((j) => { const c = campos(j); return !f.esporte || esporteDe(c.liga, c.casa, c.fora) === f.esporte; })
    .map((j) => campeonatoDe(campos(j).liga)));
}

export function escolherEsporte(nome: string | null, f: FiltroEventos = filtroEventos): void {
  f.esporte = nome;
  f.campeonato = null;
}
