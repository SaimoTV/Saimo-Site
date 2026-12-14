/**
 * Histórico de atualizações do Saimo TV em CalVer (YYYY.MM.DD / YYYY.MM.DD.N).
 *
 * Lê as releases reais de `SaimoTV/saimo-downloads` no GitHub, converte a data
 * de publicação para Brasília (-03:00), atribui a marca CalVer de cada dia e
 * guarda 30 min no cache da borda. Se o GitHub limitar pedidos, o front usa
 * `/atualizacoes.json` sem mostrar erro.
 */

const REPO = 'SaimoTV/saimo-downloads';
const BRT_OFFSET_MS = -3 * 3600_000;

interface GhRelease {
  draft?: boolean;
  tag_name?: string;
  published_at?: string;
  body?: string;
}

interface ItemAtualizacao {
  calver: string;
  versao: string;
  tag: string;
  publicadoEm: string;
  data: string;
  notas: string;
}

function limparNotas(body: string): string {
  const linhas = body.replace(/\r\n/g, '\n').trim().split('\n');
  while (
    linhas.length > 0 &&
    (/^#{1,3}\s*saimo(\s+tv)?\s+[\d.]+/i.test(linhas[0].trim()) ||
      /^novidades da vers[aã]o\s+[\d.]+:?$/i.test(linhas[0].trim()) ||
      !linhas[0].trim())
  ) {
    linhas.shift();
  }
  return linhas.join('\n').trim();
}

function formatarCalVer(rels: GhRelease[]): ItemAtualizacao[] {
  const validas = rels
    .filter((r) => !r.draft && r.published_at && (r.body ?? '').trim())
    .sort((a, b) => (a.published_at ?? '').localeCompare(b.published_at ?? ''));

  const totalDia = new Map<string, number>();
  const datas = validas.map((r) => {
    const ms = Date.parse(r.published_at!);
    const isoBrt = new Date(ms + BRT_OFFSET_MS).toISOString();
    const ymd = isoBrt.slice(0, 10); // YYYY-MM-DD
    const base = ymd.replace(/-/g, '.'); // YYYY.MM.DD
    totalDia.set(base, (totalDia.get(base) ?? 0) + 1);
    return { ymd, base };
  });

  const seqDia = new Map<string, number>();
  const saida: ItemAtualizacao[] = [];

  for (let i = 0; i < validas.length; i++) {
    const r = validas[i];
    const { ymd, base } = datas[i];
    const seq = (seqDia.get(base) ?? 0) + 1;
    seqDia.set(base, seq);
    const calver = (totalDia.get(base) ?? 1) > 1 ? `${base}.${seq}` : base;
    const tag = (r.tag_name ?? '').trim();
    const notas = limparNotas(r.body ?? '');
    if (!notas) continue;
    saida.push({
      calver,
      versao: tag.replace(/^v/i, ''),
      tag,
      publicadoEm: r.published_at!,
      data: ymd,
      notas,
    });
  }

  return saida.reverse();
}

export const onRequestGet: PagesFunction = async (ctx) => {
  const cache = (globalThis as unknown as { caches?: { default: Cache } }).caches?.default;
  const chave = new Request('https://saimo-cache.invalid/api/atualizacoes-v1');
  if (cache) {
    const salvo = await cache.match(chave).catch(() => undefined);
    if (salvo) return salvo;
  }

  try {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 7000);
    const res = await fetch(`https://api.github.com/repos/${REPO}/releases?per_page=100`, {
      headers: {
        'User-Agent': 'SaimoTV-Site/1.0',
        Accept: 'application/vnd.github+json',
      },
      signal: ctrl.signal,
    }).finally(() => clearTimeout(timer));

    if (!res.ok) {
      return new Response(JSON.stringify({ erro: 'upstream' }), {
        status: 503,
        headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' },
      });
    }

    const raw = (await res.json()) as GhRelease[];
    if (!Array.isArray(raw)) {
      return new Response(JSON.stringify({ erro: 'formato' }), { status: 503 });
    }

    const lista = formatarCalVer(raw);
    const resposta = new Response(JSON.stringify(lista), {
      headers: {
        'Content-Type': 'application/json; charset=utf-8',
        'Cache-Control': 'public, max-age=900',
      },
    });
    if (cache && lista.length > 0) {
      ctx.waitUntil(cache.put(chave, resposta.clone()).catch(() => undefined));
    }
    return resposta;
  } catch {
    return new Response(JSON.stringify({ erro: 'rede' }), {
      status: 503,
      headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' },
    });
  }
};
