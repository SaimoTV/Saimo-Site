/**
 * Leitura das listas cifradas no servidor (SaimoCatalogos/docs/listas-cifradas.md),
 * com a criptografia nativa do Workers. A chave não fica no código: é o segredo
 * `CHAVE_LISTAS_SITE` do projeto no Pages, no formato `id:chave em hexadecimal`.
 */

interface Chaves { dados: CryptoKey; nomes: CryptoKey }

const texto = (s: string) => new TextEncoder().encode(s);
const deHex = (s: string) => new Uint8Array((s.match(/../g) ?? []).map((b) => parseInt(b, 16)));
const marca = (b: Uint8Array, de: number, m: string) => m.split('').every((c, i) => b[de + i] === c.charCodeAt(0));

const chaveGcm = (bytes: Uint8Array) => crypto.subtle.importKey('raw', bytes, 'AES-GCM', false, ['decrypt']);

/** nonce (12) + texto cifrado + etiqueta (16). Lança se não confere. */
async function abrirGcm(chave: CryptoKey, bytes: Uint8Array, aad: string): Promise<Uint8Array> {
  return new Uint8Array(await crypto.subtle.decrypt(
    { name: 'AES-GCM', iv: bytes.slice(0, 12), additionalData: texto(aad) }, chave, bytes.slice(12),
  ));
}

async function abrirEnvelope(b: Uint8Array, segredo: string): Promise<Chaves | null> {
  const [id, hexa] = segredo.trim().split(':');
  const entrada = 4 + 12 + 64 + 16;
  if (!hexa || b.length < 5 || !marca(b, 0, 'SXK1')) return null;
  for (let i = 0; i < b[4]; i++) {
    const de = 5 + i * entrada;
    if (de + entrada > b.length) return null;
    if (!marca(b, de, id)) continue;
    const carga = await abrirGcm(await chaveGcm(deHex(hexa)), b.slice(de + 4, de + entrada), 'SXK1' + id);
    return {
      dados: await chaveGcm(carga.slice(0, 32)),
      nomes: await crypto.subtle.importKey('raw', carga.slice(32, 64), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']),
    };
  }
  return null;
}

// As chaves de cada endereço ficam lembradas enquanto a função está quente.
const lembradas = new Map<string, { chaves: Chaves; em: number }>();

async function chavesDe(base: string, segredo: string, sinal?: AbortSignal): Promise<Chaves | null> {
  const guardada = lembradas.get(base + segredo);
  if (guardada && Date.now() - guardada.em < 10 * 60_000) return guardada.chaves;
  const k = await fetch(base + 'c/k', { signal: sinal });
  if (!k.ok) return null;
  const chaves = await abrirEnvelope(new Uint8Array(await k.arrayBuffer()), segredo);
  if (chaves) lembradas.set(base + segredo, { chaves, em: Date.now() });
  return chaves;
}

/** O texto de `base + arquivo`, lido da cópia cifrada. `null` se não der. */
export async function lerTextoCifrado(base: string, arquivo: string, segredo: string | undefined, sinal?: AbortSignal): Promise<string | null> {
  if (!segredo) return null;
  const chaves = await chavesDe(base, segredo, sinal);
  if (!chaves) return null;
  const nome = [...new Uint8Array(await crypto.subtle.sign('HMAC', chaves.nomes, texto(arquivo))).slice(0, 16)]
    .map((n) => n.toString(16).padStart(2, '0')).join('');
  const r = await fetch(`${base}c/${nome}`, { signal: sinal });
  if (!r.ok) return null;
  const bytes = new Uint8Array(await r.arrayBuffer());
  if (!marca(bytes, 0, 'SX1\0')) return null;
  const gz = await abrirGcm(chaves.dados, bytes.slice(4), arquivo);
  return new Response(new Response(gz).body!.pipeThrough(new DecompressionStream('gzip'))).text();
}

export async function lerJsonCifrado(base: string, arquivo: string, segredo: string | undefined, sinal?: AbortSignal): Promise<unknown> {
  const t = await lerTextoCifrado(base, arquivo, segredo, sinal);
  return t === null ? null : JSON.parse(t);
}
