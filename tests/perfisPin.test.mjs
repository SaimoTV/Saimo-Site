import assert from 'node:assert/strict';
import test from 'node:test';
import { buildSync } from 'esbuild';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createHash } from 'node:crypto';

// localStorage em memória antes de carregar o módulo.
const mem = new Map();
globalThis.window = globalThis;
globalThis.localStorage = {
  getItem: (k) => (mem.has(k) ? mem.get(k) : null), setItem: (k, v) => { mem.set(k, String(v)); }, removeItem: (k) => { mem.delete(k); },
  key: (i) => [...mem.keys()][i] ?? null, get length() { return mem.size; },
};
globalThis.window.dispatchEvent = () => true;

const saida = join(mkdtempSync(join(tmpdir(), 'perfis-')), 'perfis.mjs');
buildSync({
  stdin: { contents: "export * from './src/perfis/perfis.ts';", resolveDir: process.cwd(), loader: 'ts' },
  bundle: true, format: 'esm', platform: 'node', outfile: saida, logLevel: 'error',
});
const P = await import(saida);
const sha = (t) => createHash('sha256').update(t).digest('hex');

test('PIN em perfil comum e no principal usa o mesmo hash do Kids', () => {
  const p = P.criar('Ana', 'gato', { codigo: '1234' });
  assert.equal(p.codigo, sha(`saimo-kids:${p.id}:1234`));
  assert.ok(!p.kids && P.temPin(p) && !P.pedeCodigo(p));
  assert.ok(P.conferirCodigo(p, '1234') && !P.conferirCodigo(p, '0000'));
  P.editar(P.PRINCIPAL, 'Principal', 'gato', { codigo: '4321' });
  assert.equal(P.perfis()[0].codigo, sha('saimo-kids:principal:4321'));
});

test('editar: sem codigo mantém, null tira; Kids não perde o código', () => {
  const p = P.perfis().find((x) => x.nome === 'Ana');
  P.editar(p.id, 'Ana', 'gato', {});
  assert.ok(P.perfis().find((x) => x.id === p.id).codigo);
  P.editar(p.id, 'Ana', 'gato', { codigo: null });
  assert.equal(P.perfis().find((x) => x.id === p.id).codigo, undefined);
  assert.equal(P.criar('Sem', 'gato', { kids: true }), null); // Kids sem código não existe
  const k = P.criar('Léo', 'dino', { kids: true, codigo: '1111', idadeMax: 10 });
  assert.ok(k.kids && k.idadeMax === 10 && P.pedeCodigo(k));
  P.editar(k.id, 'Léo', 'dino', { kids: true, codigo: null });
  assert.ok(P.perfis().find((x) => x.id === k.id).codigo);
  P.editar(k.id, 'Léo', 'dino', { kids: true, idadeMax: 99 });
  assert.equal(P.idadeMaxDe(P.perfis().find((x) => x.id === k.id)), 10);
});

test('idadeMax: ausente ou inválido = 12; só 0,10,12,14,16', () => {
  assert.equal(P.idadeMaxDe({}), 12);
  assert.equal(P.idadeMaxDe({ idadeMax: 13 }), 12);
  assert.equal(P.idadeMaxDe({ idadeMax: 0 }), 0);
  assert.equal(P.idadeMaxDe({ idadeMax: 16 }), 16);
});

test('mesclar: codigo em qualquer perfil, idadeMax no Kids, Kids sem codigo não existe', () => {
  const h = sha('x').slice(0, 64);
  P.mesclarPerfis([
    { id: 'pa', nome: 'A', avatar: 'gato', em: 5, codigo: h },
    { id: 'pb', nome: 'B', avatar: 'gato', em: 5, kids: true, codigo: h, idadeMax: 14 },
    { id: 'pc', nome: 'C', avatar: 'gato', em: 5, kids: true },
    { id: 'pd', nome: 'D', avatar: 'gato', em: 5, kids: true, codigo: h, idadeMax: 7 },
  ], []);
  const l = Object.fromEntries(P.perfis().map((p) => [p.id, p]));
  assert.equal(l.pa.codigo, h); assert.ok(!l.pa.kids);
  assert.ok(l.pb.kids && l.pb.idadeMax === 14);
  assert.ok(!l.pc.kids);
  assert.equal(l.pd.idadeMax, 12);
  // PIN tirado em outro aparelho (em maior) chega sem codigo.
  P.mesclarPerfis([{ id: 'pa', nome: 'A', avatar: 'gato', em: 9 }], []);
  assert.equal(P.perfis().find((p) => p.id === 'pa').codigo, undefined);
});
