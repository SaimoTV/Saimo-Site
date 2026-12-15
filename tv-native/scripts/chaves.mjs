#!/usr/bin/env node
// Gera src/core/chavesListas.ts (fora do Git) a partir de ../chaves/listas.json
// ou de SAIMO_CHAVES_LISTAS. Sem o arquivo o app não compila.
import { createHash } from 'node:crypto';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const raiz = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const arquivo = [
  process.env.SAIMO_CHAVES_LISTAS,
  resolve(raiz, '../../chaves/listas.json'),
  join(homedir(), 'Library/Application Support/SaimoTV/chave-listas.json'),
].find((c) => c && existsSync(c));
if (!arquivo) {
  console.error('chaves: falta o arquivo de chaves das listas (SAIMO_CHAVES_LISTAS)');
  process.exit(1);
}
const apps = JSON.parse(readFileSync(arquivo, 'utf8')).apps;

// A chave entra partida em três, derivadas dela mesma.
function bloco(nome) {
  const { id, chave } = apps[nome];
  const k = Buffer.from(chave, 'hex');
  const parte = (n) => createHash('sha256').update(k).update(n).digest();
  const a = parte('a'), b = parte('b');
  const c = k.map((v, i) => v ^ a[31 - i] ^ (((b[(i * 7 + 3) % 32] << 3) | (b[(i * 7 + 3) % 32] >> 5)) & 255));
  const lista = (x) => `[${[...x].join(', ')}]`;
  return `{ id: '${id}', a: ${lista(a)}, b: ${lista(b)}, c: ${lista(c)} }`;
}

const nomes = process.argv.slice(2);
writeFileSync(resolve(raiz, 'src/core/chavesListas.ts'), `// Gerado por scripts/chaves.mjs. Não editar nem guardar no Git.
export const CHAVES_LISTAS = {
${nomes.map((n) => `  ${n}: ${bloco(n)},`).join('\n')}
};
`);
