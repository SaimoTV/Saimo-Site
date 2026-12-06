/**
 * Perfil Kids: o que aparece. Contrato em SaimoPlayer/docs/perfis.md.
 *
 * Filmes e séries só com classificação indicativa conhecida de Livre até a faixa
 * do perfil (idadeMax: Livre, 10, 12, 14 ou 16; padrão 12)
 * (do detalhes.txt da lista); sem classificação, escondido. O filtro mora na
 * leitura do catálogo (vodService), então grades, fileiras, busca e fichas já
 * recebem a lista limpa. Conteúdo adulto nunca destranca no Kids.
 */
import { ativo, idadeMaxDe } from './perfis';
import { carregarDetalhes, detalheDe, type Detalhes } from '../services/infoDosTitulos';


export function ehKids(): boolean {
  try { return ativo().kids === true; } catch { return false; }
}

/** Faixa etária do Kids ativo (Livre = 0). */
export function idadeMaximaKids(): number {
  try { return idadeMaxDe(ativo()); } catch { return 12; }
}

/** Liberado para o Kids? Só com classificação conhecida até a faixa do perfil. */
export function liberadoNoKids(mapa: Detalhes | null, titulo: string, serie: boolean, nomeCompleto?: string,
  max: number = idadeMaximaKids()): boolean {
  const d = detalheDe(mapa, titulo, serie) ?? (nomeCompleto ? detalheDe(mapa, nomeCompleto, serie) : undefined);
  return !!d && d.idade >= 0 && d.idade <= max;
}

/** Fora do Kids devolve a lista como veio; no Kids, só o que é liberado. */
export async function filtrarKids<T>(itens: T[], titulo: (t: T) => string, serie: (t: T) => boolean | 'qualquer',
  nomeCompleto?: (t: T) => string): Promise<T[]> {
  if (!ehKids()) return itens;
  const mapa = await carregarDetalhes();
  return itens.filter((t) => {
    const s = serie(t);
    const nome = nomeCompleto?.(t);
    if (s === 'qualquer') return liberadoNoKids(mapa, titulo(t), true, nome) || liberadoNoKids(mapa, titulo(t), false, nome);
    return liberadoNoKids(mapa, titulo(t), s, nome);
  });
}
