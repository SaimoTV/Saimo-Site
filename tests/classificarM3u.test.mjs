import assert from 'node:assert/strict';
import test from 'node:test';
import { lerM3u } from '../src/utils/leitorM3u.ts';
import {
  montarAcervoDaLista,
  resolverCategoriaDoCanal,
  separarCanaisJaLidos,
  separarM3u,
} from '../src/utils/classificarM3u.ts';

test('separa canais ao vivo de filmes e séries em uma lista M3U mista', () => {
  const m3u = `#EXTM3U
#EXTINF:-1 tvg-logo="https://img/globo.png" group-title="CANAIS | ABERTOS",Globo SP FHD
https://srv.exemplo/live/u/p/101.m3u8
#EXTINF:-1 tvg-logo="https://img/sportv.png" group-title="CANAIS | ESPORTES",SporTV [1080p]
https://srv.exemplo/live/u/p/102.ts
#EXTINF:-1 tvg-logo="https://img/cancao.png" group-title="CANAIS | RELIGIOSOS",Rede Vida
https://srv.exemplo/live/u/p/103.m3u8
#EXTINF:-1 tvg-logo="https://img/24h.png" group-title="CANAIS | 24 HORAS",24H Os Simpsons
https://srv.exemplo/live/u/p/104.m3u8
#EXTINF:-1 tvg-logo="https://img/matrix.jpg" group-title="Filmes | Ficção Científica",Matrix (1999)
https://srv.exemplo/movie/u/p/5001.mp4
#EXTINF:-1 tvg-logo="https://img/matrix.jpg" group-title="Filmes | Legendados",Matrix [L] (1999)
https://srv.exemplo/movie/u/p/5002.mkv
#EXTINF:-1 tvg-logo="https://img/amor.jpg" group-title="Filmes | Comédia",Amor a Toda Prova
https://srv.exemplo/vod/amor-a-toda-prova.ts
#EXTINF:-1 tvg-logo="https://img/bb.jpg" group-title="Séries | Netflix",Breaking Bad S01E01 [HD]
https://srv.exemplo/series/u/p/9001.mp4
#EXTINF:-1 tvg-logo="https://img/bb.jpg" group-title="Séries | Netflix",Breaking Bad S01E02 [L]
https://srv.exemplo/series/u/p/9002.mp4
#EXTINF:-1 tvg-logo="https://img/shield.jpg" group-title="Series | Animes",The Rising of the Shield Hero S01E20
https://srv.exemplo/play/9999
#EXTINF:-1 group-title="Filmes Adultos +18",Filme XXX (2024)
https://srv.exemplo/movie/u/p/6666.mp4
`;

  const { textoCanais, itensVod } = separarM3u(m3u);
  const canais = lerM3u(textoCanais);
  const acervo = montarAcervoDaLista(itensVod);

  // Nenhum filme ou série vazou para os canais ao vivo
  assert.deepEqual(
    canais.map((c) => c.nome),
    ['Globo SP FHD', 'SporTV', 'Rede Vida', '24H Os Simpsons'],
  );

  // Filmes agrupados corretamente no On Demand (com dub + leg mesclados e sem +18)
  assert.deepEqual(
    acervo.filmes.map((f) => f.titulo),
    ['Amor a Toda Prova', 'Matrix (1999)'],
  );
  const matrix = acervo.filmes.find((f) => f.titulo === 'Matrix (1999)');
  assert.deepEqual(Object.keys(matrix.fontes).sort(), ['dub', 'leg']);
  assert.equal(matrix.ano, '1999');

  // Séries agrupadas com temporadas, episódios e categoria anime detectada
  assert.deepEqual(
    acervo.series.map((s) => s.titulo),
    ['Breaking Bad', 'The Rising of the Shield Hero'],
  );
  const bb = acervo.series.find((s) => s.titulo === 'Breaking Bad');
  assert.equal(bb.episodios.length, 2);
  assert.equal(bb.episodios[0].temporada, 1);
  assert.equal(bb.episodios[0].numero, 1);
  assert.equal(bb.episodios[0].versao, 'dub');
  assert.equal(bb.episodios[1].numero, 2);
  assert.equal(bb.episodios[1].versao, 'leg');

  const shield = acervo.series.find((s) => s.titulo === 'The Rising of the Shield Hero');
  assert.ok(shield.categorias.includes('anime'));
});

test('categorias de canais: usa as do Saimo quando existem e usa as da lista quando o Saimo não tem', () => {
  const catalogoSaimo = new Map([
    ['globosp', 'TV Aberta'],
    ['sportv', 'Esportes'],
  ]);

  // 1. Canal existente no catálogo Saimo herda a categoria do Saimo
  assert.equal(
    resolverCategoriaDoCanal({ nome: 'SporTV', grupo: 'Grupo Estranho' }, catalogoSaimo),
    'Esportes',
  );

  // 2. Grupo equivalente a categoria padrão do Saimo é normalizado para a categoria do Saimo
  assert.equal(
    resolverCategoriaDoCanal({ nome: 'Canal Local', grupo: 'CANAIS | ABERTOS' }, catalogoSaimo),
    'TV Aberta',
  );
  assert.equal(
    resolverCategoriaDoCanal({ nome: 'ESPN Extra', grupo: 'CANAIS | ESPORTES' }, catalogoSaimo),
    'Esportes',
  );

  // 3. Categoria própria da lista que o Saimo NÃO tem é preservada limpa!
  assert.equal(
    resolverCategoriaDoCanal({ nome: 'TV Pai Eterno', grupo: 'CANAIS | RELIGIOSOS' }, catalogoSaimo),
    'Religiosos',
  );
  assert.equal(
    resolverCategoriaDoCanal({ nome: 'Trace Brazuca', grupo: 'CANAIS | MÚSICAS' }, catalogoSaimo),
    'Músicas',
  );
  assert.equal(
    resolverCategoriaDoCanal({ nome: 'CMTV', grupo: 'CANAIS | PORTUGAL' }, catalogoSaimo),
    'Portugal',
  );
  assert.equal(
    resolverCategoriaDoCanal({ nome: 'BBB Câmera 1', grupo: 'Reality Show' }, catalogoSaimo),
    'Reality Show',
  );

  // 4. Lista sem group-title divide nas categorias corretas pelo nome do canal
  assert.equal(resolverCategoriaDoCanal({ nome: 'HBO Plus', grupo: null }), 'Filmes');
  assert.equal(resolverCategoriaDoCanal({ nome: 'Cartoon Network', grupo: null }), 'Infantil');
  assert.equal(resolverCategoriaDoCanal({ nome: 'CNN Brasil', grupo: null }), 'Noticias');
  assert.equal(resolverCategoriaDoCanal({ nome: 'Globo RJ', grupo: null }), 'TV Aberta');
});

test('migra automaticamente listas antigas já salvas no navegador', () => {
  const antiga = [
    { nome: 'Band', grupo: 'Abertos', logo: null, fontes: [{ url: 'https://x/live/1.m3u8', referer: null, ua: null, keyId: null, key: null, qualidade: null }] },
    { nome: 'Oppenheimer (2023)', grupo: 'Filmes', logo: 'https://img/opp.jpg', fontes: [{ url: 'https://x/movie/2.mp4', referer: null, ua: null, keyId: null, key: null, qualidade: null }] },
    { nome: 'Dark S02E04', grupo: 'Séries', logo: 'https://img/dark.jpg', fontes: [{ url: 'https://x/series/3.mkv', referer: null, ua: null, keyId: null, key: null, qualidade: null }] },
  ];

  const { canais, itensVod } = separarCanaisJaLidos(antiga);
  const acervo = montarAcervoDaLista(itensVod);

  assert.deepEqual(canais.map((c) => c.nome), ['Band']);
  assert.deepEqual(acervo.filmes.map((f) => f.titulo), ['Oppenheimer (2023)']);
  assert.deepEqual(acervo.series.map((s) => s.titulo), ['Dark']);
});
