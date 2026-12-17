/**
 * O que a pessoa personaliza e viaja na conta (contrato em SaimoPlayer/docs/personalizado-na-conta.md):
 * guias de programação (EPG) próprios, listas editadas no site e o ajuste dos canais regionais.
 * Usado pelo site e pelas TVs Samsung/LG; o servidor junta (SaimoConta/src/juntar.ts).
 */
import {
  definirEscolhidosRegionais, modoRegional, escolhidosRegionais, regionaisEm, aplicarRegionaisDaConta,
} from './canaisRegionais';

export interface EpgPessoal { url: string; nome: string; em: number }
export interface ListaEditada { id: string; nome: string; texto: string; em: number }
interface Remocao { id: string; em: number }

const K_EPGS = 'saimo-epgs-pessoais';
const K_EPGS_REM = 'saimo-epgs-pessoais-rem';
const K_EDIT = 'saimo-listas-editadas';
const K_EDIT_REM = 'saimo-listas-editadas-rem';

const ouvintes = new Set<() => void>();
export const aoMudarPersonalizado = (f: () => void) => { ouvintes.add(f); return () => { ouvintes.delete(f); }; };
export const avisarPersonalizado = () => ouvintes.forEach((f) => f());

function ler<T>(k: string): T[] {
  try { const v = JSON.parse(localStorage.getItem(k) || '[]'); return Array.isArray(v) ? v : []; } catch { return []; }
}
function gravar(k: string, v: unknown) { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* sem espaço */ } }

export const epgsPessoais = () => ler<EpgPessoal>(K_EPGS);
export const listasEditadas = () => ler<ListaEditada>(K_EDIT);

export function adicionarEpg(url: string, nome: string): boolean {
  const u = url.trim();
  if (!/^https?:\/\//i.test(u) || u.length > 1000) return false;
  const l = epgsPessoais().filter((e) => e.url !== u);
  if (l.length >= 20) return false;
  l.push({ url: u, nome: nome.trim().slice(0, 80), em: Date.now() });
  gravar(K_EPGS, l);
  avisarPersonalizado();
  return true;
}
export function removerEpg(url: string) {
  gravar(K_EPGS, epgsPessoais().filter((e) => e.url !== url));
  gravar(K_EPGS_REM, [...ler<Remocao>(K_EPGS_REM).filter((r) => r.id !== url), { id: url, em: Date.now() }]);
  avisarPersonalizado();
}

/** Texto máximo de todas as listas editadas juntas (o pacote da conta tem 2 MB). */
export const MAX_TEXTO_EDITADAS = 900 * 1024;
export function guardarListaEditada(l: { id?: string; nome: string; texto: string }): { ok: true; id: string } | { ok: false; motivo: string } {
  const id = l.id || `e${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
  const outras = listasEditadas().filter((x) => x.id !== id);
  const total = outras.reduce((n, x) => n + x.texto.length, 0) + l.texto.length;
  if (outras.length >= 10) return { ok: false, motivo: 'Limite de 10 listas editadas.' };
  if (total > MAX_TEXTO_EDITADAS) return { ok: false, motivo: 'Lista grande demais para a conta (limite de cerca de 900 KB no total).' };
  gravar(K_EDIT, [...outras, { id, nome: l.nome.trim().slice(0, 80) || 'Lista editada', texto: l.texto, em: Date.now() }]);
  avisarPersonalizado();
  return { ok: true, id };
}
export function removerListaEditada(id: string) {
  gravar(K_EDIT, listasEditadas().filter((x) => x.id !== id));
  gravar(K_EDIT_REM, [...ler<Remocao>(K_EDIT_REM).filter((r) => r.id !== id), { id, em: Date.now() }]);
  avisarPersonalizado();
}

/** O que vai para a conta. */
export function pacotePersonalizado(): Record<string, unknown> {
  const s: Record<string, unknown> = {};
  const em = regionaisEm();
  if (em > 0) s.regionais = { modo: modoRegional(), escolhidos: escolhidosRegionais(), em };
  const e = epgsPessoais();
  if (e.length) s.epgs = e;
  const er = ler<Remocao>(K_EPGS_REM);
  if (er.length) s.epgsRemovidos = er.map((r) => ({ url: r.id, em: r.em }));
  const l = listasEditadas();
  if (l.length) s.editadas = l;
  const lr = ler<Remocao>(K_EDIT_REM);
  if (lr.length) s.editadasRemovidas = lr;
  return s;
}

const n = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : Number(v) || 0);

function juntarLista<T extends { em: number }>(daqui: T[], chegou: unknown, removidos: Remocao[], chave: (x: T) => string): { lista: T[]; mudou: boolean } {
  const mapa = new Map(daqui.map((x) => [chave(x), x]));
  for (const o of Array.isArray(chegou) ? chegou : []) {
    if (!o || typeof o !== 'object') continue;
    const x = o as T;
    const k = chave(x);
    if (!k) continue;
    const atual = mapa.get(k);
    if (!atual || n(x.em) > atual.em) mapa.set(k, { ...x, em: n(x.em) });
  }
  const fora = new Map(removidos.map((r) => [r.id, r.em]));
  const lista = [...mapa.values()].filter((x) => !(fora.has(chave(x)) && fora.get(chave(x))! >= x.em));
  return { lista, mudou: JSON.stringify(lista) !== JSON.stringify(daqui) };
}

function juntarRemocoesLocais(k: string, chegou: unknown, campo: 'url' | 'id'): Remocao[] {
  const mapa = new Map(ler<Remocao>(k).map((r) => [r.id, r.em]));
  for (const o of Array.isArray(chegou) ? chegou : []) {
    const id = (o as Record<string, unknown>)?.[campo];
    if (typeof id !== 'string') continue;
    mapa.set(id, Math.max(mapa.get(id) ?? 0, n((o as Record<string, unknown>).em)));
  }
  const r = [...mapa].map(([id, em]) => ({ id, em }));
  gravar(k, r);
  return r;
}

/** Junta o que veio da conta; devolve true se algo mudou (a tela recarrega os canais e o guia). */
export function aplicarPersonalizado(p: Record<string, unknown>): boolean {
  let mudou = false;
  if (aplicarRegionaisDaConta(p.regionais)) mudou = true;
  const remE = juntarRemocoesLocais(K_EPGS_REM, p.epgsRemovidos, 'url');
  const e = juntarLista<EpgPessoal>(epgsPessoais(), p.epgs, remE, (x) => x.url);
  if (e.mudou) { gravar(K_EPGS, e.lista); mudou = true; }
  const remL = juntarRemocoesLocais(K_EDIT_REM, p.editadasRemovidas, 'id');
  const l = juntarLista<ListaEditada>(listasEditadas(), p.editadas, remL, (x) => x.id);
  if (l.mudou) { gravar(K_EDIT, l.lista); mudou = true; }
  if (mudou) avisarPersonalizado();
  return mudou;
}

/** Texto M3U de uma lista editada → canais no formato do site (a categoria é o group-title). */
export function canaisDeListaEditada(texto: string): { nome: string; url: string; logo?: string; grupo: string }[] {
  const out: { nome: string; url: string; logo?: string; grupo: string }[] = [];
  let nome = '', grupo = '', logo = '';
  const attr = (l: string, k: string) => { const m = l.match(new RegExp(`${k}="([^"]*)"`)); return m ? m[1] : ''; };
  for (const bruta of texto.split('\n')) {
    const l = bruta.trim();
    if (!l) continue;
    if (l.startsWith('#EXTINF')) {
      nome = l.slice(l.lastIndexOf(',') + 1).trim();
      grupo = attr(l, 'group-title');
      logo = attr(l, 'tvg-logo');
      continue;
    }
    if (l.startsWith('#') || !/^(https?:\/\/|stremio-canal:)/i.test(l)) continue;
    out.push({ nome: nome || l, url: l, logo: logo || undefined, grupo });
    nome = ''; grupo = ''; logo = '';
  }
  return out;
}

export { definirEscolhidosRegionais };
