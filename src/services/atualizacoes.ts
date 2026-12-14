/**
 * Histórico de atualizações do Saimo TV em CalVer (YYYY.MM.DD / YYYY.MM.DD.N).
 *
 * Carrega instantaneamente o snapshot estático `/atualizacoes.json` (sem risco
 * de limite da API do GitHub) e mescla automaticamente com `/api/atualizacoes`
 * caso já exista uma versão mais nova publicada depois do build do site.
 */

export interface Atualizacao {
  /** Marca CalVer no horário de Brasília, ex.: "2026.12.02" ou "2026.12.01.2". */
  calver: string;
  /** Número da versão dentro do app, ex.: "3.5.6". */
  versao: string;
  tag: string;
  /** Data ISO UTC da publicação. */
  publicadoEm: string;
  /** Data YYYY-MM-DD em Brasília. */
  data: string;
  /** Notas de lançamento em texto/markdown simples. */
  notas: string;
}

export interface SecaoNotas {
  titulo: string;
  tipo: 'novidades' | 'correcoes' | 'geral';
  itens: string[];
}

const MESES_CURTOS = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez'];
const MESES_LONGOS = [
  'janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho',
  'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro',
];

/** "2026-12-02" -> "2 dez 2026" (ou "2 de dezembro de 2026" com longo=true). */
export function formatarDataCalVer(ymd: string, longo = false): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(ymd);
  if (!m) return ymd;
  const ano = m[1];
  const mes = parseInt(m[2], 10) - 1;
  const dia = parseInt(m[3], 10);
  if (mes < 0 || mes > 11) return ymd;
  return longo
    ? `${dia} de ${MESES_LONGOS[mes]} de ${ano}`
    : `${dia} ${MESES_CURTOS[mes]} ${ano}`;
}

const BRT_OFFSET_MS = 3 * 3_600_000;

function diaCalendarioBrt(ms: number): number {
  return Math.floor((ms - BRT_OFFSET_MS) / 86_400_000);
}

/** Ex.: "hoje", "ontem", "há 2 dias", "há 2 semanas" (por dia civil em Brasília). */
export function tempoRelativo(iso: string): string {
  const ms = Date.parse(iso);
  if (isNaN(ms)) return '';
  const diffDias = diaCalendarioBrt(Date.now()) - diaCalendarioBrt(ms);
  if (diffDias <= 0) return 'hoje';
  if (diffDias === 1) return 'ontem';
  if (diffDias < 7) return `há ${diffDias} dias`;
  const sem = Math.floor(diffDias / 7);
  if (diffDias < 30) return sem === 1 ? 'há 1 semana' : `há ${sem} semanas`;
  const meses = Math.floor(diffDias / 30);
  return meses === 1 ? 'há 1 mês' : `há ${meses} meses`;
}

/** Divide as notas de uma release em seções limpas (Novidades / Correções / Geral). */
export function quebrarNotas(notas: string): SecaoNotas[] {
  const secoes: SecaoNotas[] = [];
  let atual: SecaoNotas = { titulo: '', tipo: 'geral', itens: [] };

  const finalizar = () => {
    if (atual.itens.length > 0) secoes.push(atual);
  };

  for (const bruta of notas.replace(/\r\n/g, '\n').split('\n')) {
    const l = bruta.trim();
    if (!l) continue;

    // Cabeçalho de seção: "**Novidades**", "**Correções**", "### Novidades", "Novidades:"
    const cab = l.replace(/^#{1,4}\s*/, '').replace(/^\*\*(.+?)\*\*:?$/, '$1').replace(/:$/, '').trim();
    const ehHeadingMd = /^#{1,4}\s+/.test(l) && cab.length <= 72;
    const ehNegritoCab = /^\*\*[^*]+\*\*:?$/.test(l) && cab.length <= 48 && !cab.includes('. ');
    const ehPalavraCab = /^(novidades|corre[çc][õo]es|melhorias)$/i.test(cab);
    if (ehHeadingMd || ehNegritoCab || ehPalavraCab) {
      finalizar();
      const low = cab.toLowerCase();
      const tipo: SecaoNotas['tipo'] = low.includes('corre')
        ? 'correcoes'
        : low.includes('novid') || low.includes('melhor')
          ? 'novidades'
          : 'geral';
      atual = { titulo: cab, tipo, itens: [] };
      continue;
    }

    // Item de lista (- , * , • ) ou parágrafo solto
    const texto = l.replace(/^[-*•]\s+/, '').trim();
    if (texto) {
      atual.itens.push(texto);
    }
  }
  finalizar();
  return secoes;
}

/** Quantos itens de mudança existem na release (para o resumo recolhido). */
export function contarItens(notas: string): number {
  return quebrarNotas(notas).reduce((acc, s) => acc + s.itens.length, 0);
}

/** Primeira linha de destaque limpa (sem markdown) para preview compacto. */
export function resumoCurto(notas: string): string {
  const secoes = quebrarNotas(notas);
  const primeiro = secoes[0]?.itens[0] ?? '';
  return primeiro.replace(/\*\*(.+?)\*\*/g, '$1').replace(/`([^`]+)`/g, '$1');
}

export function casaBusca(a: Atualizacao, busca: string): boolean {
  const q = busca.trim();
  if (!q) return true;
  const texto = `${a.calver} ${a.versao} ${a.data} ${a.notas}`;
  const norm = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
  return norm(texto).includes(norm(q));
}

let cacheMemoria: Atualizacao[] | null = null;

async function lerJson(url: string): Promise<Atualizacao[] | null> {
  try {
    const r = await fetch(url, { cache: 'no-cache' });
    if (!r.ok) return null;
    const d = await r.json();
    return Array.isArray(d) && d.length > 0 ? (d as Atualizacao[]) : null;
  } catch {
    return null;
  }
}

/**
 * Retorna imediatamente o histórico salvo e, se `/api/atualizacoes` responder
 * com uma versão mais recente, devolve a lista atualizada.
 */
export async function buscarAtualizacoes(aoAtualizar?: (lista: Atualizacao[]) => void): Promise<Atualizacao[]> {
  if (cacheMemoria) return cacheMemoria;

  const estatico = (await lerJson('/atualizacoes.json')) ?? [];
  if (estatico.length > 0) {
    cacheMemoria = estatico;
  }

  // Atualiza em segundo plano pela Function (pega releases novas automaticamente)
  lerJson('/api/atualizacoes').then((remoto) => {
    if (!remoto || remoto.length === 0) return;
    if (!cacheMemoria || remoto[0].tag !== cacheMemoria[0]?.tag || remoto.length > cacheMemoria.length) {
      cacheMemoria = remoto;
      aoAtualizar?.(remoto);
    }
  });

  return estatico;
}
