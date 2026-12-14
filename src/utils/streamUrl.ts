/**
 * Endereços de reprodução que o navegador consegue abrir.
 *
 * O `fetch` do navegador não deixa mandar Referer nem User-Agent, recusa HTTP
 * numa página HTTPS e obedece ao CORS — três liberdades que o app Android tem e
 * o site não. O proxy da própria origem resolve as três, mas não sai de graça:
 * os IPs de datacenter da Cloudflare são recusados por parte dos CDNs desta
 * lista, que respondem 403 a quem não vem de uma conexão residencial. Por isso a
 * regra é tentar direto primeiro e só cair no proxy quando o direto não puder
 * funcionar — e nunca o contrário.
 */

import type { ChannelSource } from '../types/channel';
import { httpsFirst } from './sourceOrder';
import { ehAppDaTv, hlsNativo } from '../plataforma/tv';

export function isDash(url: string): boolean {
  return url.toLowerCase().includes('.mpd');
}

export function isHls(url: string): boolean {
  const lower = url.toLowerCase();
  const path = lower.split('?')[0];
  return lower.includes('.m3u8') || lower.includes('/api/play/') || path.endsWith('.txt');
}

/** Fluxo MPEG-TS cru, servido sem playlist. */
export function isMpegTs(url: string): boolean {
  return /\.ts(\?|$)/i.test(url);
}

/**
 * Só o conteúdo misto é impossível de tentar direto: uma página HTTPS não abre
 * um vídeo HTTP, e o navegador nem chega a fazer o pedido. Todo o resto merece
 * uma tentativa direta antes do proxy.
 */
export function needsProxy(source: ChannelSource | { url: string }): boolean {
  // Na TV o app é instalado: não existe conteúdo misto nem CORS de página. O vídeo
  // abre direto, inclusive http, e o proxy só entra como última tentativa (buildAttempts).
  if (ehAppDaTv()) return false;
  // Streams do provedor cloudfront-net.lat (EmbedTV) têm CORS (*) liberado e abrem direto sem proxy.
  if (source.url.includes('cloudfront-net.lat')) return false;
  // Masters `.txt` costumam vir como text/plain e sem CORS. Começar pelo proxy evita uma tentativa direta que o browser
  // obrigatoriamente bloquearia e garante que os filhos também sejam reescritos.
  return source.url.startsWith('http://') ||
         source.url.split('?')[0].toLowerCase().endsWith('.txt');
}

/**
 * Onde o proxy atende.
 *
 * No site é a própria origem da página, que serve `/api/proxy` como função da
 * Cloudflare. No aplicativo de janela não há origem de site: quem atende é um
 * servidor local, e o endereço dele é injetado antes do primeiro script rodar.
 * O contrato dos dois é o mesmo de propósito — a correção feita para um vale
 * para o outro sem virar duas implementações.
 */
export function proxyBase(): string {
  const injetado = (globalThis as { __SAIMO_PROXY__?: string }).__SAIMO_PROXY__;
  if (injetado) return injetado;
  // Parte dos CDNs recusa os IPs da Cloudflare, que é onde o site mora: para
  // eles o proxy da própria origem responde 403 e o canal não abre de jeito
  // nenhum. Apontar esta variável para um proxy hospedado fora da Cloudflare
  // resolve sem mexer no resto — o contrato de `/api/proxy` é o mesmo.
  const externo = import.meta.env.VITE_PROXY_BASE;
  if (externo) return externo.replace(/\/$/, '');
  // Pacote de TV: a origem é local (file://), então o proxy de reserva é o do site.
  const principal = ehAppDaTv()
    ? PROXY_PRINCIPAL
    : (typeof window !== 'undefined' ? window.location.origin : '');
  // O plano gratuito da Cloudflare corta as funções do site (e com elas o proxy) depois de 100 mil
  // pedidos no dia: aí `/api/proxy` devolve a página inicial. Quando a sondagem acusa isso, o proxy
  // de reserva (outra conta, sem esse corte) atende no lugar.
  if (proxyPrincipalCaido && principal !== PROXY_RESERVA) return PROXY_RESERVA;
  return principal;
}

const PROXY_PRINCIPAL = 'https://saimo-tv.pages.dev';
const PROXY_RESERVA = 'https://saimo-tv2.pages.dev';
const proxyPrincipalCaido = false;

/**
 * Confere se o proxy principal está de pé. Sem o parâmetro `url` um proxy vivo responde 400 em
 * JSON; um proxy cortado (cota do dia) responde a página do site. Chamar ao abrir e de tempos em
 * tempos: custa um pedido.
 */
export async function sondarProxy(): Promise<void> {
  // O proxy do site saiu (3.3): nada a sondar. Fica para quem ainda importa.
}

/**
 * Se o vídeo pode passar pelo proxy.
 *
 * No site, não: cada pedaço de vídeo que passa por `/api/proxy` é um pedido
 * cobrado na Cloudflare, e um canal aberto gera milhares por hora. Canal que só
 * abre pelo proxy (Referer/User-Agent obrigatório, servidor sem CORS) fica para
 * o aplicativo. Continuam usando: o app da TV (Samsung/LG), que não tem outro
 * caminho, e o app de janela, cujo proxy é local e não custa nada.
 */
export function proxyDeVideoLiberado(): boolean {
  // Desde a 3.3 o proxy do site (/api/proxy) não existe mais: o custo era dele.
  // Só o app de janela, que tem proxy próprio no computador, continua usando.
  return !!(globalThis as { __SAIMO_PROXY__?: string }).__SAIMO_PROXY__;
}

/** Fonte que o servidor só entrega com Referer ou User-Agent próprios, coisa que o navegador não manda. */
export function exigeCabecalho(source: ChannelSource): boolean {
  return !!(source.referer || source.userAgent);
}

/** Endereço do proxy desta origem para uma fonte, com os cabeçalhos dela. */
export function proxyUrl(source: ChannelSource): string {
  const base = proxyBase();
  let out = `${base}/api/proxy?url=${encodeURIComponent(source.url)}`;
  if (source.referer) out += `&referer=${encodeURIComponent(source.referer)}`;
  if (source.userAgent) out += `&ua=${encodeURIComponent(source.userAgent)}`;
  return out;
}

/** Endereço a entregar ao player: o proxy quando obrigatório, a origem quando não. */
export function playableUrl(source: ChannelSource): string {
  return needsProxy(source) && proxyDeVideoLiberado() ? proxyUrl(source) : source.url;
}

/** Uma tentativa de reprodução: a mesma fonte, por um caminho ou pelo outro. */
export interface Attempt {
  source: ChannelSource;
  url: string;
  viaProxy: boolean;
  /** Na TV: entrega o endereço ao decodificador da própria TV (HLS nativo), sem hls.js. */
  nativo?: boolean;
}

/*
 * Servidores que o navegador não deixa abrir direto.
 *
 * Nem todo CDN manda o cabeçalho de CORS, e sem ele o navegador recusa o
 * pedido direto — o proxy resolve, mas só depois de a tentativa direta gastar
 * o tempo do relógio de segurança. Guardar quem já falhou faz a segunda visita
 * ir direto ao proxy, e a lista mora no próprio navegador porque a resposta
 * depende da origem de quem assiste, não do catálogo.
 */
const CHAVE_SEM_CORS = 'saimo-sem-cors';

function hostsSemCors(): string[] {
  try {
    const bruto = localStorage.getItem(CHAVE_SEM_CORS);
    return bruto ? (JSON.parse(bruto) as string[]) : ['jmp2.uk'];
  } catch { return ['jmp2.uk']; }
}

/** Anota que este endereço não abre direto, só pelo proxy. */
export function marcarSemCors(url: string): void {
  try {
    if (url.includes('cloudfront-net.lat')) return;
    const host = new URL(url).host;
    const lista = hostsSemCors();
    if (lista.includes(host)) return;
    localStorage.setItem(CHAVE_SEM_CORS, JSON.stringify([...lista, host].slice(-100)));
  } catch { /* endereço estranho ou armazenamento bloqueado */ }
}

function precisaComecarPeloProxy(source: ChannelSource): boolean {
  try {
    if (source.url.includes('cloudfront-net.lat')) return false;
    return hostsSemCors().includes(new URL(source.url).host);
  }
  catch { return false; }
}

/**
 * As tentativas de um canal, em ordem.
 *
 * Cada fonte rende até duas: a direta, que é a que tem chance de passar pelos
 * CDNs que barram datacenter, e a do proxy, que é a que tem chance quando falta
 * CORS ou cabeçalho. Fonte HTTP só rende a segunda.
 */
export function buildAttempts(sources: ChannelSource[]): Attempt[] {
  const out: Attempt[] = [];
  const tv = ehAppDaTv();
  for (const source of httpsFirst(sources)) {
    // No app da TV a tentativa direta vale para qualquer endereço (http, .txt): primeiro
    // pelo hls.js (o mesmo caminho do site, que já se provou), depois pelo decodificador da
    // própria TV (sem CORS), e por último o proxy. Muitas TVs dizem que tocam HLS sozinhas e
    // depois recusam ("The element has no supported sources").
    // Fonte que exige Referer ou User-Agent só abre pelo proxy: o navegador da TV não deixa
    // definir esses cabeçalhos, e a tentativa direta sempre leva 403 (ex.: cdn13embed).
    const direta = tv && !source.referer && !source.userAgent;
    if (direta) out.push({ source, url: source.url, viaProxy: false });
    if (direta && isHls(source.url) && hlsNativo()) out.push({ source, url: source.url, viaProxy: false, nativo: true });
    if (!proxyDeVideoLiberado()) {
      // Site: só a tentativa direta. Fonte http entra na lista (o aviso de página
      // separada depende dela) mas nunca é tentada; fonte com cabeçalho obrigatório
      // ou CDN sem CORS para origens externas (mais.uol.com.br) não abre no navegador
      // e fica de fora: o canal aparece como "só no aplicativo".
      if (!direta && !exigeCabecalho(source) && !source.url.includes('mais.uol.com.br')) {
        out.push({ source, url: source.url, viaProxy: false });
      }
      continue;
    }
    if (!tv && !needsProxy(source) && !precisaComecarPeloProxy(source)) {
      out.push({ source, url: source.url, viaProxy: false });
    }
    out.push({ source, url: proxyUrl(source), viaProxy: true });
  }
  return out;
}

/**
 * Corrige segmentos relativos de proxies cuja playlist aponta para outra pasta.
 *
 * A playlist dos Telecine chega em `/tos-.../proxy.m3u8`, mas o parâmetro
 * `url=https://origem/docs/telecinepipoca/__index.m3u8` diz que os segmentos
 * vivem em `/docs/telecinepipoca/`. Pedir o segmento ao lado da playlist devolve
 * 521; pedir na pasta do `url=` devolve o vídeo. Mesma correção que o app faz em
 * `Playback.corrigirCaminhoDaPlaylist`, e que o proxy repete do lado do servidor
 * para quando a reprodução passa por ele.
 */
export function fixNestedPath(manifestUrl: string, requestUrl: string): string {
  let manifest: URL;
  let request: URL;
  try {
    manifest = new URL(manifestUrl);
    request = new URL(requestUrl);
  } catch {
    return requestUrl;
  }

  // A própria playlist conserva a query assinada; só filhos relativos mudam.
  if (request.pathname === manifest.pathname) return requestUrl;
  if (manifest.protocol !== request.protocol || manifest.host !== request.host) return requestUrl;

  // `url=` carrega um endereço inteiro com query própria, então o valor bruto é
  // fatiado na mão: URLSearchParams cortaria no primeiro `&` do endereço aninhado.
  const rawQuery = manifest.search.replace(/^\?/, '');
  const nestedValue = rawQuery
    .split('&')
    .find((part) => part.startsWith('url='))
    ?.slice('url='.length);
  if (!nestedValue) return requestUrl;

  let nestedPath: string;
  try {
    nestedPath = new URL(decodeURIComponent(nestedValue)).pathname;
  } catch {
    return requestUrl;
  }

  const manifestDir = manifest.pathname.slice(0, manifest.pathname.lastIndexOf('/') + 1);
  const nestedDir = nestedPath.slice(0, nestedPath.lastIndexOf('/') + 1);
  if (!manifestDir || !nestedDir) return requestUrl;
  if (!request.pathname.startsWith(manifestDir)) return requestUrl;

  const corrected = nestedDir + request.pathname.slice(manifestDir.length);
  return `${request.protocol}//${request.host}${corrected}${request.search}${request.hash}`;
}

/**
 * Converte hexadecimal em base64url, que é o formato que o EME do navegador
 * pede para o KID e a chave do ClearKey.
 */
export function hexToBase64Url(hex: string): string {
  const clean = hex.replace(/-/g, '').trim();
  const bytes = new Uint8Array(clean.length / 2);
  for (let i = 0; i < bytes.length; i++) {
    bytes[i] = parseInt(clean.substring(i * 2, i * 2 + 2), 16);
  }
  let binary = '';
  bytes.forEach((b) => { binary += String.fromCharCode(b); });
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}
