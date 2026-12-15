/**
 * Quem pode usar as funções do site (proxy, eventos).
 *
 * Os apps (celular, TV Box, Mac, Windows, Roku, Vega) não mandam `Origin`: passam.
 * As TVs Samsung e LG rodam de arquivo local (`Origin: null` ou `file://`):
 * passam. Pelo navegador, só o site do Saimo (saimo-tv.com.br e os endereços
 * do Pages) e o teste local. Qualquer outro site que copie o Saimo (ex.:
 * saimo-tv.com, que não é nosso) leva 403 e não usa a conta de ninguém.
 */
const PERMITIDAS = [
  /^https:\/\/(www\.)?saimo-tv\.com\.br$/i,
  /^https:\/\/([a-z0-9-]+\.)?saimo-tv(2|-f2w)?\.pages\.dev$/i,
  /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/i,
];

/** Sites que copiam o Saimo: barrados também pelo `Referer` (quando não vem `Origin`). */
const CLONES = [/(^|\.)saimo-tv\.com$/i];

export function origemPermitida(req: Request): boolean {
  const origem = req.headers.get('origin');
  if (origem && origem !== 'null' && !origem.startsWith('file:')) {
    if (!PERMITIDAS.some((r) => r.test(origem))) return false;
  }
  const ref = req.headers.get('referer');
  if (ref) {
    try { if (CLONES.some((r) => r.test(new URL(ref).hostname))) return false; } catch { /* referer estranho: segue */ }
  }
  return true;
}

export function recusarOrigem(): Response {
  return new Response(JSON.stringify({ erro: 'origem', mensagem: 'Este site não pode usar o Saimo.' }), {
    status: 403,
    headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', 'vary': 'Origin, Referer' },
  });
}
