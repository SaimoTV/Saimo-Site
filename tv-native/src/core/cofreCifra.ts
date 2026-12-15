/**
 * Contas das listas cifradas (SaimoCatalogos/docs/listas-cifradas.md) em JavaScript
 * puro: SHA-256, HMAC, AES-256-GCM e gzip. As TVs antigas não têm WebCrypto nem
 * DecompressionStream. O mesmo arquivo vale para Samsung, LG e Fire TV.
 */

const K = new Uint32Array([
  0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
  0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
  0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
  0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
  0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
  0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
  0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
  0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
]);

export function sha256(dados: Uint8Array): Uint8Array {
  const tam = dados.length;
  const total = ((tam + 9 + 63) >> 6) << 6;
  const m = new Uint8Array(total);
  m.set(dados);
  m[tam] = 0x80;
  const v = new DataView(m.buffer);
  v.setUint32(total - 8, Math.floor(tam / 0x20000000));
  v.setUint32(total - 4, (tam << 3) >>> 0);
  const h = new Uint32Array([0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a, 0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19]);
  const w = new Uint32Array(64);
  const r = (x: number, n: number) => (x >>> n) | (x << (32 - n));
  for (let o = 0; o < total; o += 64) {
    for (let i = 0; i < 16; i++) w[i] = v.getUint32(o + i * 4);
    for (let i = 16; i < 64; i++) {
      const a = w[i - 15], b = w[i - 2];
      w[i] = w[i - 16] + (r(a, 7) ^ r(a, 18) ^ (a >>> 3)) + w[i - 7] + (r(b, 17) ^ r(b, 19) ^ (b >>> 10));
    }
    let a = h[0], b = h[1], c = h[2], d = h[3], e = h[4], f = h[5], g = h[6], x = h[7];
    for (let i = 0; i < 64; i++) {
      const t1 = (x + (r(e, 6) ^ r(e, 11) ^ r(e, 25)) + ((e & f) ^ (~e & g)) + K[i] + w[i]) | 0;
      const t2 = ((r(a, 2) ^ r(a, 13) ^ r(a, 22)) + ((a & b) ^ (a & c) ^ (b & c))) | 0;
      x = g; g = f; f = e; e = (d + t1) >>> 0; d = c; c = b; b = a; a = (t1 + t2) >>> 0;
    }
    h[0] += a; h[1] += b; h[2] += c; h[3] += d; h[4] += e; h[5] += f; h[6] += g; h[7] += x;
  }
  const saida = new Uint8Array(32);
  const s = new DataView(saida.buffer);
  for (let i = 0; i < 8; i++) s.setUint32(i * 4, h[i]);
  return saida;
}

export function hmacSha256(chave: Uint8Array, dados: Uint8Array): Uint8Array {
  const k = chave.length > 64 ? sha256(chave) : chave;
  const dentro = new Uint8Array(64 + dados.length);
  const fora = new Uint8Array(96);
  for (let i = 0; i < 64; i++) {
    dentro[i] = (k[i] || 0) ^ 0x36;
    fora[i] = (k[i] || 0) ^ 0x5c;
  }
  dentro.set(dados, 64);
  fora.set(sha256(dentro), 64);
  return sha256(fora);
}

// --- AES (só cifrar um bloco: é o que o GCM usa) -------------------------

const SBOX = new Uint8Array(256);
const T0 = new Uint32Array(256), T1 = new Uint32Array(256), T2 = new Uint32Array(256), T3 = new Uint32Array(256);
(function montarTabelas() {
  const exp = new Uint8Array(256), log = new Uint8Array(256);
  for (let i = 0, x = 1; i < 255; i++) {
    exp[i] = x;
    log[x] = i;
    x ^= (x << 1) ^ (x & 0x80 ? 0x11b : 0);
    x &= 0xff;
  }
  for (let i = 0; i < 256; i++) {
    const inv = i ? exp[(255 - log[i]) % 255] : 0;
    let s = inv;
    for (let j = 1; j < 5; j++) s ^= ((inv << j) | (inv >> (8 - j))) & 0xff;
    s ^= 0x63;
    SBOX[i] = s;
    const s2 = ((s << 1) ^ (s & 0x80 ? 0x1b : 0)) & 0xff;
    const t = ((s2 << 24) | (s << 16) | (s << 8) | (s2 ^ s)) >>> 0;
    T0[i] = t;
    T1[i] = ((t >>> 8) | (t << 24)) >>> 0;
    T2[i] = ((t >>> 16) | (t << 16)) >>> 0;
    T3[i] = ((t >>> 24) | (t << 8)) >>> 0;
  }
})();

const sub = (x: number) => ((SBOX[x >>> 24] << 24) | (SBOX[(x >>> 16) & 255] << 16) | (SBOX[(x >>> 8) & 255] << 8) | SBOX[x & 255]) >>> 0;

function expandir(chave: Uint8Array): Uint32Array {
  const w = new Uint32Array(60);
  for (let i = 0; i < 8; i++) {
    w[i] = (chave[4 * i] << 24) | (chave[4 * i + 1] << 16) | (chave[4 * i + 2] << 8) | chave[4 * i + 3];
  }
  let rcon = 1;
  for (let i = 8; i < 60; i++) {
    let t = w[i - 1];
    if (i % 8 === 0) {
      t = (sub((t << 8) | (t >>> 24)) ^ (rcon << 24)) >>> 0;
      rcon <<= 1;
    } else if (i % 8 === 4) t = sub(t);
    w[i] = w[i - 8] ^ t;
  }
  return w;
}

function cifrarBloco(w: Uint32Array, e: Uint32Array, s: Uint32Array) {
  let a = (e[0] ^ w[0]) >>> 0, b = (e[1] ^ w[1]) >>> 0, c = (e[2] ^ w[2]) >>> 0, d = (e[3] ^ w[3]) >>> 0;
  let k = 4;
  for (let r = 1; r < 14; r++, k += 4) {
    const na = T0[a >>> 24] ^ T1[(b >>> 16) & 255] ^ T2[(c >>> 8) & 255] ^ T3[d & 255] ^ w[k];
    const nb = T0[b >>> 24] ^ T1[(c >>> 16) & 255] ^ T2[(d >>> 8) & 255] ^ T3[a & 255] ^ w[k + 1];
    const nc = T0[c >>> 24] ^ T1[(d >>> 16) & 255] ^ T2[(a >>> 8) & 255] ^ T3[b & 255] ^ w[k + 2];
    const nd = T0[d >>> 24] ^ T1[(a >>> 16) & 255] ^ T2[(b >>> 8) & 255] ^ T3[c & 255] ^ w[k + 3];
    a = na >>> 0; b = nb >>> 0; c = nc >>> 0; d = nd >>> 0;
  }
  const fim = (x: number, y: number, z: number, u: number) =>
    ((SBOX[x >>> 24] << 24) | (SBOX[(y >>> 16) & 255] << 16) | (SBOX[(z >>> 8) & 255] << 8) | SBOX[u & 255]) >>> 0;
  s[0] = fim(a, b, c, d) ^ w[56];
  s[1] = fim(b, c, d, a) ^ w[57];
  s[2] = fim(c, d, a, b) ^ w[58];
  s[3] = fim(d, a, b, c) ^ w[59];
}

// --- GCM -----------------------------------------------------------------

const REDUCAO = [0x0000, 0x1c20, 0x3840, 0x2460, 0x7080, 0x6ca0, 0x48c0, 0x54e0, 0xe100, 0xfd20, 0xd940, 0xc560, 0x9180, 0x8da0, 0xa9c0, 0xb5e0];

/** Tabela de 4 bits para multiplicar por H no GF(2^128). */
function tabelaGhash(h: Uint32Array): Int32Array {
  const t = new Int32Array(64);
  let a = h[0] | 0, b = h[1] | 0, c = h[2] | 0, d = h[3] | 0;
  for (let i = 8; i > 0; i >>= 1) {
    t[i * 4] = a; t[i * 4 + 1] = b; t[i * 4 + 2] = c; t[i * 4 + 3] = d;
    const resto = d & 1;
    d = (d >>> 1) | (c << 31);
    c = (c >>> 1) | (b << 31);
    b = (b >>> 1) | (a << 31);
    a = (a >>> 1) ^ (resto ? 0xe1000000 : 0);
  }
  for (let i = 2; i < 16; i <<= 1) {
    for (let j = 1; j < i; j++) {
      for (let p = 0; p < 4; p++) t[(i + j) * 4 + p] = t[i * 4 + p] ^ t[j * 4 + p];
    }
  }
  return t;
}

function ghash(t: Int32Array, y: Int32Array, dados: Uint8Array) {
  for (let o = 0; o < dados.length; o += 16) {
    for (let i = 0; i < 16 && o + i < dados.length; i++) y[i >> 2] ^= dados[o + i] << (24 - 8 * (i & 3));
    let a = 0, b = 0, c = 0, d = 0;
    for (let n = 31; n >= 0; n--) {
      const x = (y[n >> 3] >>> (28 - 4 * (n & 7))) & 15;
      if (n !== 31) {
        const resto = d & 15;
        d = (d >>> 4) | (c << 28);
        c = (c >>> 4) | (b << 28);
        b = (b >>> 4) | (a << 28);
        a = (a >>> 4) ^ (REDUCAO[resto] << 16);
      }
      a ^= t[x * 4]; b ^= t[x * 4 + 1]; c ^= t[x * 4 + 2]; d ^= t[x * 4 + 3];
    }
    y[0] = a; y[1] = b; y[2] = c; y[3] = d;
  }
}

/** nonce (12) + texto cifrado + etiqueta (16). `null` se não confere. */
export function abrirGcm(chave: Uint8Array, bytes: Uint8Array, aad: Uint8Array): Uint8Array | null {
  if (bytes.length < 28) return null;
  const w = expandir(chave);
  const cifrado = bytes.subarray(12, bytes.length - 16);
  const h = new Uint32Array(4);
  cifrarBloco(w, new Uint32Array(4), h);
  const t = tabelaGhash(h);
  const y = new Int32Array(4);
  ghash(t, y, aad);
  ghash(t, y, cifrado);
  const tam = new Uint8Array(16);
  const v = new DataView(tam.buffer);
  v.setUint32(4, (aad.length * 8) >>> 0);
  v.setUint32(8, Math.floor(cifrado.length / 0x20000000));
  v.setUint32(12, (cifrado.length * 8) >>> 0);
  ghash(t, y, tam);

  const n = new DataView(bytes.buffer, bytes.byteOffset, 12);
  const conta = new Uint32Array([n.getUint32(0), n.getUint32(4), n.getUint32(8), 1]);
  const chaveFluxo = new Uint32Array(4);
  cifrarBloco(w, conta, chaveFluxo);
  let erro = 0;
  for (let i = 0; i < 16; i++) {
    const s = 24 - 8 * (i & 3);
    erro |= (((y[i >> 2] >>> s) ^ (chaveFluxo[i >> 2] >>> s)) & 255) ^ bytes[bytes.length - 16 + i];
  }
  if (erro) return null;

  const saida = new Uint8Array(cifrado.length);
  for (let o = 0; o < cifrado.length; o += 16) {
    conta[3]++;
    cifrarBloco(w, conta, chaveFluxo);
    for (let i = 0; i < 16 && o + i < cifrado.length; i++) {
      saida[o + i] = cifrado[o + i] ^ (chaveFluxo[i >> 2] >>> (24 - 8 * (i & 3)));
    }
  }
  return saida;
}

// --- gzip ----------------------------------------------------------------

interface Huffman { conta: Uint16Array; simbolos: Uint16Array }

function huffman(tamanhos: Uint8Array): Huffman {
  const conta = new Uint16Array(16), inicio = new Uint16Array(16), simbolos = new Uint16Array(tamanhos.length);
  for (let i = 0; i < tamanhos.length; i++) conta[tamanhos[i]]++;
  conta[0] = 0;
  for (let i = 1; i < 16; i++) inicio[i] = inicio[i - 1] + conta[i - 1];
  for (let i = 0; i < tamanhos.length; i++) if (tamanhos[i]) simbolos[inicio[tamanhos[i]]++] = i;
  return { conta, simbolos };
}

const BASE_TAM = [3, 4, 5, 6, 7, 8, 9, 10, 11, 13, 15, 17, 19, 23, 27, 31, 35, 43, 51, 59, 67, 83, 99, 115, 131, 163, 195, 227, 258];
const EXTRA_TAM = [0, 0, 0, 0, 0, 0, 0, 0, 1, 1, 1, 1, 2, 2, 2, 2, 3, 3, 3, 3, 4, 4, 4, 4, 5, 5, 5, 5, 0];
const BASE_DIST = [1, 2, 3, 4, 5, 7, 9, 13, 17, 25, 33, 49, 65, 97, 129, 193, 257, 385, 513, 769, 1025, 1537, 2049, 3073, 4097, 6145, 8193, 12289, 16385, 24577];
const EXTRA_DIST = [0, 0, 0, 0, 1, 1, 2, 2, 3, 3, 4, 4, 5, 5, 6, 6, 7, 7, 8, 8, 9, 9, 10, 10, 11, 11, 12, 12, 13, 13];
const ORDEM = [16, 17, 18, 0, 8, 7, 9, 6, 10, 5, 11, 4, 12, 3, 13, 2, 14, 1, 15];

/** gzip sem campos extras, como o do cifrador. `null` se estiver estragado. */
export function descomprimir(gz: Uint8Array): Uint8Array | null {
  if (gz.length < 18 || gz[0] !== 0x1f || gz[1] !== 0x8b || gz[3] !== 0) return null;
  const n = gz.length;
  const tamanho = (gz[n - 4] | (gz[n - 3] << 8) | (gz[n - 2] << 16) | (gz[n - 1] << 24)) >>> 0;
  const saida = new Uint8Array(tamanho);
  let pos = 10, bits = 0, sobra = 0, fim = 0;
  const ler = (q: number) => {
    while (sobra < q) {
      if (pos >= n) throw new Error('gzip curto');
      bits |= gz[pos++] << sobra;
      sobra += 8;
    }
    const v = bits & ((1 << q) - 1);
    bits >>>= q;
    sobra -= q;
    return v;
  };
  const decodificar = (h: Huffman) => {
    let codigo = 0, primeiro = 0, indice = 0;
    for (let l = 1; l < 16; l++) {
      codigo |= ler(1);
      const c = h.conta[l];
      if (codigo - primeiro < c) return h.simbolos[indice + codigo - primeiro];
      indice += c;
      primeiro = (primeiro + c) << 1;
      codigo <<= 1;
    }
    throw new Error('gzip estragado');
  };
  try {
    let ultimo = 0;
    do {
      ultimo = ler(1);
      const tipo = ler(2);
      if (tipo === 0) {
        bits = 0; sobra = 0;
        const q = gz[pos] | (gz[pos + 1] << 8);
        pos += 4;
        saida.set(gz.subarray(pos, pos + q), fim);
        pos += q;
        fim += q;
        continue;
      }
      let lit: Huffman, dist: Huffman;
      if (tipo === 1) {
        const t = new Uint8Array(288);
        for (let i = 0; i < 288; i++) t[i] = i < 144 ? 8 : i < 256 ? 9 : i < 280 ? 7 : 8;
        lit = huffman(t);
        const d = new Uint8Array(30);
        for (let i = 0; i < 30; i++) d[i] = 5;
        dist = huffman(d);
      } else if (tipo === 2) {
        const nl = ler(5) + 257, nd = ler(5) + 1, nc = ler(4) + 4;
        const tc = new Uint8Array(19);
        for (let i = 0; i < nc; i++) tc[ORDEM[i]] = ler(3);
        const hc = huffman(tc);
        const t = new Uint8Array(nl + nd);
        for (let i = 0; i < nl + nd;) {
          const s = decodificar(hc);
          if (s < 16) t[i++] = s;
          else {
            const valor = s === 16 ? t[i - 1] : 0;
            let vezes = s === 16 ? 3 + ler(2) : s === 17 ? 3 + ler(3) : 11 + ler(7);
            while (vezes--) t[i++] = valor;
          }
        }
        lit = huffman(t.subarray(0, nl));
        dist = huffman(t.subarray(nl));
      } else return null;
      for (;;) {
        const s = decodificar(lit);
        if (s === 256) break;
        if (s < 256) {
          saida[fim++] = s;
          continue;
        }
        let q = BASE_TAM[s - 257] + ler(EXTRA_TAM[s - 257]);
        const c = decodificar(dist);
        let de = fim - BASE_DIST[c] - ler(EXTRA_DIST[c]);
        if (de < 0) return null;
        while (q--) saida[fim++] = saida[de++];
      }
    } while (!ultimo);
  } catch {
    return null;
  }
  return fim === tamanho ? saida : null;
}

// --- texto ---------------------------------------------------------------

export function utf8(texto: string): Uint8Array {
  const s = unescape(encodeURIComponent(texto));
  const b = new Uint8Array(s.length);
  for (let i = 0; i < s.length; i++) b[i] = s.charCodeAt(i);
  return b;
}

export function deUtf8(b: Uint8Array): string {
  const partes: string[] = [];
  let unidades: number[] = [];
  for (let i = 0; i < b.length;) {
    const c = b[i++];
    let p: number;
    if (c < 0x80) p = c;
    else if (c < 0xe0) p = ((c & 31) << 6) | (b[i++] & 63);
    else if (c < 0xf0) p = ((c & 15) << 12) | ((b[i++] & 63) << 6) | (b[i++] & 63);
    else p = ((c & 7) << 18) | ((b[i++] & 63) << 12) | ((b[i++] & 63) << 6) | (b[i++] & 63);
    if (p > 0xffff) {
      p -= 0x10000;
      unidades.push(0xd800 | (p >> 10), 0xdc00 | (p & 0x3ff));
    } else unidades.push(p);
    if (unidades.length > 8000 || i >= b.length) {
      partes.push(String.fromCharCode.apply(null, unidades));
      unidades = [];
    }
  }
  const texto = partes.join('');
  return texto.charCodeAt(0) === 0xfeff ? texto.slice(1) : texto;
}

// --- formato das listas --------------------------------------------------

export interface ChavesDasListas { dados: Uint8Array; nomes: Uint8Array }

/** As três partes que o build grava só se juntam aqui. */
export function chaveDoApp(p: { a: number[]; b: number[]; c: number[] }): Uint8Array {
  const chave = new Uint8Array(32);
  for (let i = 0; i < 32; i++) {
    const v = p.b[(i * 7 + 3) % 32];
    chave[i] = p.c[i] ^ p.a[31 - i] ^ (((v << 3) | (v >> 5)) & 255);
  }
  return chave;
}

const igual = (b: Uint8Array, de: number, texto: string) => {
  for (let i = 0; i < texto.length; i++) if (b[de + i] !== texto.charCodeAt(i)) return false;
  return true;
};

export function abrirEnvelope(b: Uint8Array, id: string, chave: Uint8Array): ChavesDasListas | null {
  const entrada = 4 + 12 + 64 + 16;
  if (b.length < 5 || !igual(b, 0, 'SXK1')) return null;
  for (let i = 0; i < b[4]; i++) {
    const de = 5 + i * entrada;
    if (de + entrada > b.length) return null;
    if (!igual(b, de, id)) continue;
    const carga = abrirGcm(chave, b.subarray(de + 4, de + entrada), utf8('SXK1' + id));
    if (!carga || carga.length < 64) return null;
    return { dados: carga.subarray(0, 32), nomes: carga.subarray(32, 64) };
  }
  return null;
}

export function nomeOpaco(chaves: ChavesDasListas, caminho: string): string {
  const h = hmacSha256(chaves.nomes, utf8(caminho));
  let s = '';
  for (let i = 0; i < 16; i++) s += (256 + h[i]).toString(16).slice(1);
  return s;
}

/** `null` se o arquivo foi alterado ou trocado por outro. */
export function abrirArquivo(chaves: ChavesDasListas, caminho: string, bytes: Uint8Array): Uint8Array | null {
  if (!igual(bytes, 0, 'SX1\0')) return null;
  const gz = abrirGcm(chaves.dados, bytes.subarray(4), utf8(caminho));
  return gz && descomprimir(gz);
}

// --- pedido --------------------------------------------------------------

interface Resposta { codigo: number; bytes: Uint8Array }

function pedir(url: string, prazoMs: number): Promise<Resposta> {
  return new Promise((resolve, reject) => {
    const x = new XMLHttpRequest();
    x.open('GET', url, true);
    x.responseType = 'arraybuffer';
    x.timeout = prazoMs;
    x.onload = () => resolve({ codigo: x.status || 200, bytes: new Uint8Array((x.response as ArrayBuffer) || new ArrayBuffer(0)) });
    x.onerror = x.ontimeout = x.onabort = () => reject(new Error('Network request failed'));
    x.send();
  });
}

export interface RespostaDeLista {
  ok: boolean;
  status: number;
  text(): Promise<string>;
  json(): Promise<any>;
}

/**
 * Um endereço de listas que publica `c/k` é lido cifrado: o pedido de
 * `base + arquivo` vira o arquivo opaco em `base + c/`, aberto aqui. Devolve
 * `null` quando o pedido não é desses e deve seguir como sempre.
 */
export function criarCofre(chaveDeste: () => { id: string; chave: Uint8Array } | null) {
  const lembradas: { [base: string]: ChavesDasListas | null } = {};

  async function chavesDe(base: string): Promise<ChavesDasListas | null> {
    if (base in lembradas) return lembradas[base];
    const app = chaveDeste();
    if (!app) return null;
    let r: Resposta;
    // Rede fora ou erro do servidor não decide nada: pergunta de novo depois.
    try {
      r = await pedir(base + 'c/k', 20000);
    } catch {
      return null;
    }
    if (r.codigo >= 500) return null;
    return (lembradas[base] = r.codigo === 200 ? abrirEnvelope(r.bytes, app.id, app.chave) : null);
  }

  return async function ler(url: string, bases: string[]): Promise<RespostaDeLista | null> {
    const base = bases.filter((b) => !!b && url.indexOf(b) === 0)[0];
    if (!base) return null;
    const resto = url.slice(base.length).split(/[?#]/)[0];
    let caminho: string;
    try {
      caminho = decodeURIComponent(resto);
    } catch {
      return null;
    }
    if (!caminho || caminho === 'versao.json' || caminho === 'apoiadores.txt' || caminho.indexOf('c/') === 0) return null;
    const chaves = await chavesDe(base);
    if (!chaves) return null;
    // A marca de tempo do pedido original segue: fura o cache do mesmo jeito.
    const consulta = url.indexOf('?') >= 0 ? url.slice(url.indexOf('?')) : '';
    const r = await pedir(base + 'c/' + nomeOpaco(chaves, caminho) + consulta, 60000);
    const ok = r.codigo >= 200 && r.codigo < 300;
    let texto = '';
    if (ok) {
      const claro = abrirArquivo(chaves, caminho, r.bytes);
      if (!claro) throw new Error('Lista alterada ou incompleta');
      texto = deUtf8(claro);
    }
    return {
      ok,
      status: r.codigo,
      text: () => Promise.resolve(texto),
      json: () => new Promise((resolve) => resolve(JSON.parse(texto))),
    };
  };
}
