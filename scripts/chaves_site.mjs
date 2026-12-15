#!/usr/bin/env node
// Gera src/services/chavesListas.ts (fora do Git). Sem o arquivo de chaves (cópia
// pública do repositório) sai vazio, e o site lê só endereços abertos.
import { createHash } from 'node:crypto';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const raiz = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const arquivo = [
  process.env.SAIMO_CHAVES_LISTAS,
  resolve(raiz, '../chaves/listas.json'),
  join(homedir(), 'Library/Application Support/SaimoTV/chave-listas.json'),
].find((c) => c && existsSync(c));

let bloco = 'null';
if (arquivo) {
  const { id, chave } = JSON.parse(readFileSync(arquivo, 'utf8')).apps.site;
  const k = Buffer.from(chave, 'hex');
  // A chave entra partida em três, derivadas dela mesma.
  const parte = (n) => createHash('sha256').update(k).update(n).digest();
  const a = parte('a'), b = parte('b');
  const c = k.map((v, i) => v ^ a[31 - i] ^ (((b[(i * 7 + 3) % 32] << 3) | (b[(i * 7 + 3) % 32] >> 5)) & 255));
  const lista = (x) => `[${[...x].join(', ')}]`;
  bloco = `{ id: '${id}', a: ${lista(a)}, b: ${lista(b)}, c: ${lista(c)} }`;
} else if (process.env.SAIMO_CHAVES_OBRIGATORIAS) {
  console.error('chaves_site: falta o arquivo de chaves das listas (SAIMO_CHAVES_LISTAS)');
  process.exit(1);
} else {
  console.warn('chaves_site: sem chaves; o site não abrirá listas cifradas');
}

writeFileSync(resolve(raiz, 'src/services/chavesListas.ts'), `// Gerado por scripts/chaves_site.mjs. Não editar nem guardar no Git.
export const CHAVE_DO_SITE: { id: string; a: number[]; b: number[]; c: number[] } | null = ${bloco};
`);
