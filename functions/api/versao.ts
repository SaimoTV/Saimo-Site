/**
 * O versao.json da última release, servido pelo próprio site.
 *
 * O navegador não consegue ler o arquivo direto do GitHub (o download não libera CORS) e a
 * API do GitHub limita 60 pedidos por hora por IP — em rede compartilhada a página de
 * download ficava em "Não consegui buscar o download". Aqui o pedido sai do servidor, com
 * 5 minutos de cache na borda: é um arquivo de poucos KB, sem custo de proxy de vídeo.
 */
const VERSAO = 'https://github.com/SaimoTV/saimo-downloads/releases/latest/download/versao.json';

export const onRequestGet: PagesFunction = async () => {
  try {
    const r = await fetch(VERSAO, { cf: { cacheTtl: 300, cacheEverything: true } } as RequestInit);
    if (!r.ok) throw new Error(String(r.status));
    const texto = await r.text();
    JSON.parse(texto);
    return new Response(texto, {
      headers: {
        'Content-Type': 'application/json; charset=utf-8',
        'Cache-Control': 'public, max-age=300',
        'Access-Control-Allow-Origin': '*',
      },
    });
  } catch {
    return new Response(JSON.stringify({ erro: 'indisponivel' }), {
      status: 503,
      headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' },
    });
  }
};
