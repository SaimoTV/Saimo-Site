/**
 * Conta Saimo no app da Samsung e da LG: como esta TV lê e grava os seus dados
 * no pacote da conta (núcleo em src/conta/conta.ts, o mesmo do site).
 *
 * - Onde parou: `saimo_tv_vod_progress` (por título, em segundos).
 * - Títulos favoritos: `saimo_tv_fav_vod` (só os nomes).
 * - Canais favoritos: `saimo_tv_fav_channels` (nomes, como no pacote).
 * - Listas: as Minhas listas que vieram de link.
 * - Addons e Debrid: o formato do Connect (core/Addons).
 */
import type { Json } from './json';
import type { Adaptador, DadosDoPerfil } from '../../../src/conta/conta';
import { gravarNoPerfil, lerDoPerfil } from '../../../src/perfis/perfis';
import type { InfoTitulo, VODProgress } from './Storage';
import { Storage as TvStorage, letraDoTitulo } from './Storage';
import {
  camposDoPacote, canalRemovido, chaveTitulo, gravarRegistro, gravarRegistroListas, juntarRegistro, juntarRegistroListas,
  lerRegistro, lerRegistroListas, listaRemovida, tituloRemovido,
} from '../../../src/conta/remocoes';
import { Api } from './Api';
import { MinhasListas } from './MinhasListas';
import { Addons } from './Addons';
import { Platform } from './Platform';
import { State } from './State';
import { normalizarEndereco } from '../../../src/utils/enderecoLista';

type Obj = Record<string, Json>;

const C_PROGRESSO = 'saimo_tv_vod_progress';
const C_FAV_VOD = 'saimo_tv_fav_vod';
const C_FAV_CANAIS = 'saimo_tv_fav_channels';
const C_LISTAS = 'saimo_tv_minhas_listas';
const C_LINKS_EM = 'saimo_tv_links_em';

function lerLinksEm(): number {
  try { return Number(localStorage.getItem(C_LINKS_EM)) || 0; } catch { return 0; }
}

const txt = (v: unknown) => (typeof v === 'string' ? v : '');
const num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : Number(v) || 0);

function lerJson<T>(chave: string, id: string, padrao: T): T {
  try {
    const v = lerDoPerfil(chave, id);
    return v ? (JSON.parse(v) as T) : padrao;
  } catch { return padrao; }
}

/**
 * Filme ou série e o ano de um título daqui: o que foi gravado com ele, a
 * informação do favorito, o acervo carregado e, por último, o palpite antigo
 * (temporada e episódio; antes da 3.3.10 os filmes também iam com T1:E1).
 */
function infoDe(titulo: string, p?: VODProgress): InfoTitulo {
  const fav = TvStorage.getFavoriteVODInfo(titulo);
  const vod = (State.vodItems || []).find((v) => v.title === titulo);
  const tipo: 'f' | 's' = p?.tipo ?? fav?.tipo ?? (vod ? (vod.isSeries ? 's' : 'f') : (p && num(p.season) > 0 && num(p.episode) > 0 ? 's' : 'f'));
  const ano = txt(p?.ano) || fav?.ano || (vod?.year ? String(vod.year) : '');
  return { tipo, ano };
}

function dadosDoPerfil(id: string): DadosDoPerfil {
  const prog = lerJson<Record<string, VODProgress>>(C_PROGRESSO, id, {});
  const reg = lerRegistro(id);
  const progresso = Object.values(prog)
    .filter((p) => p && p.title && num(p.position) > 0 && num(p.duration) > 0)
    .map((p) => {
      const { tipo, ano } = infoDe(p.title, p);
      const serie = tipo === 's' && num(p.season) > 0 && num(p.episode) > 0;
      return {
        tipo: serie ? 's' : 'f', titulo: p.title, ano, letra: txt(p.letra) || letraDoTitulo(p.title),
        temporada: serie ? num(p.season) : 0, episodio: serie ? num(p.episode) : 0,
        pos: Math.round(num(p.position) * 1000), dur: Math.round(num(p.duration) * 1000), em: num(p.updatedAt),
      };
    })
    // Série sem episódio não casa com nada nos outros aparelhos.
    .filter((x) => !(x.tipo === 's' && !(x.temporada > 0 && x.episodio > 0)));
  const favTitulos = lerJson<string[]>(C_FAV_VOD, id, [])
    .filter((t) => typeof t === 'string' && t)
    .map((titulo) => {
      const { tipo, ano } = infoDe(titulo);
      const x = { tipo, titulo, ano, letra: letraDoTitulo(titulo) };
      const em = reg.favEm[chaveTitulo(x)];
      return em ? { ...x, em } : x;
    });
  const favCanais = lerJson<string[]>(C_FAV_CANAIS, id, []).filter((n) => typeof n === 'string' && n);
  return { progresso, favTitulos, favCanais, extras: camposDoPacote(reg) };
}

/** Tira daqui o que foi removido (em outro aparelho) depois de entrar. */
function aplicarRemocoes(id: string, reg: ReturnType<typeof lerRegistro>): void {
  const prog = lerJson<Record<string, VODProgress>>(C_PROGRESSO, id, {});
  let mudou = false;
  for (const [k, p] of Object.entries(prog)) {
    if (!p?.title) continue;
    const { tipo, ano } = infoDe(p.title, p);
    if (tituloRemovido(reg.prog, { tipo, titulo: p.title, ano }, num(p.updatedAt))) { delete prog[k]; mudou = true; }
  }
  if (mudou) gravarNoPerfil(C_PROGRESSO, id, JSON.stringify(prog));
  const fav = lerJson<string[]>(C_FAV_VOD, id, []);
  const favFica = fav.filter((t) => {
    const { tipo, ano } = infoDe(t);
    return !tituloRemovido(reg.fav, { tipo, titulo: t, ano }, num(reg.favEm[chaveTitulo({ tipo, titulo: t, ano })]));
  });
  if (favFica.length !== fav.length) gravarNoPerfil(C_FAV_VOD, id, JSON.stringify(favFica));
  const canais = lerJson<string[]>(C_FAV_CANAIS, id, []);
  const canaisFica = canais.filter((n) => !canalRemovido(reg, n));
  if (canaisFica.length !== canais.length) gravarNoPerfil(C_FAV_CANAIS, id, JSON.stringify(canaisFica));
}

function juntarNoPerfil(id: string, chegou: Partial<DadosDoPerfil> & Obj): void {
  const reg = juntarRegistro(lerRegistro(id), chegou);
  gravarRegistro(id, reg);
  aplicarRemocoes(id, reg);
  if (Array.isArray(chegou.progresso) && chegou.progresso.length) {
    const atuais = lerJson<Record<string, VODProgress>>(C_PROGRESSO, id, {});
    let mudou = false;
    for (const p of chegou.progresso) {
      const titulo = txt(p?.titulo);
      const pos = num(p?.pos) / 1000, dur = num(p?.dur) / 1000, em = num(p?.em);
      if (!titulo || !(pos > 0) || !(dur > 0) || pos / dur > 0.95) continue;
      const serie = p.tipo === 's' && num(p.temporada) > 0 && num(p.episodio) > 0;
      if (p.tipo === 's' && !serie) continue;
      if (tituloRemovido(reg.prog, { tipo: serie ? 's' : 'f', titulo, ano: txt(p.ano) }, em)) continue;
      const local = atuais[titulo];
      if (local && num(local.updatedAt) >= em) continue;
      atuais[titulo] = {
        title: titulo, position: pos, duration: dur, percent: Math.round((pos / dur) * 100), updatedAt: em,
        tipo: serie ? 's' : 'f',
        ...(txt(p.ano) ? { ano: txt(p.ano) } : local?.ano ? { ano: local.ano } : {}),
        ...(txt(p.letra) ? { letra: txt(p.letra) } : {}),
        ...(serie ? { season: num(p.temporada), episode: num(p.episodio) } : {}),
      };
      mudou = true;
    }
    if (mudou) gravarNoPerfil(C_PROGRESSO, id, JSON.stringify(atuais));
  }
  // Títulos favoritos: união, sem o que foi removido; o tipo e o ano ficam guardados.
  if (Array.isArray(chegou.favTitulos) && chegou.favTitulos.length) {
    const atuais = lerJson<string[]>(C_FAV_VOD, id, []);
    const somar: string[] = [];
    for (const f of chegou.favTitulos) {
      const titulo = txt(f?.titulo);
      if (!titulo) continue;
      const tipo: 'f' | 's' = f.tipo === 's' ? 's' : 'f';
      const ano = txt(f.ano);
      if (tituloRemovido(reg.fav, { tipo, titulo, ano }, num(f.em))) continue;
      if (!TvStorage.getFavoriteVODInfo(titulo) || ano) TvStorage.setFavoriteVODInfo(titulo, { tipo, ano });
      if (!atuais.includes(titulo) && !somar.includes(titulo)) somar.push(titulo);
    }
    if (somar.length) gravarNoPerfil(C_FAV_VOD, id, JSON.stringify([...atuais, ...somar]));
  }
  if (Array.isArray(chegou.favCanais) && chegou.favCanais.length) {
    const atuais = lerJson<string[]>(C_FAV_CANAIS, id, []);
    const somar = [...new Set(chegou.favCanais.map(txt).filter((n) => n && !atuais.includes(n) && !canalRemovido(reg, n)))];
    if (somar.length) gravarNoPerfil(C_FAV_CANAIS, id, JSON.stringify([...atuais, ...somar]));
  }
}

function listas(): Obj {
  const prefs = TvStorage.getPrefs();
  const reg = lerRegistroListas();
  return {
    canais: (prefs.urlCanais || '').trim(),
    filmes: (prefs.urlFilmes || '').trim(),
    em: lerLinksEm(),
    minhas: MinhasListas.listas().filter((l) => !!l.link).map((l) => {
      const em = reg.em[l.link];
      return { nome: l.nome, link: l.link, ...(em ? { em } : {}) };
    }),
    ...(reg.rem.length ? { minhasRemovidas: reg.rem } : {}),
  };
}

async function aplicarListas(l: Obj): Promise<void> {
  const em = num(l.em);
  const local = lerLinksEm();
  const lerUrl = (v: unknown): string | null => (typeof v === 'string' ? normalizarEndereco(v) ?? '' : null);
  const canais = lerUrl(l.canais);
  const filmes = lerUrl(l.filmes);
  let linksMudaram = false;
  if (canais !== null && filmes !== null) {
    const prefs = TvStorage.getPrefs();
    let c = (prefs.urlCanais || '').trim();
    let f = (prefs.urlFilmes || '').trim();
    if (em > local) {
      c = canais;
      f = filmes;
    } else if (local === 0) {
      if (canais && !c) c = canais;
      if (filmes && !f) f = filmes;
    }
    const quando = em > local ? em : (c || f ? Date.now() : 0);
    if (c !== (prefs.urlCanais || '').trim() || f !== (prefs.urlFilmes || '').trim()) {
      TvStorage.savePrefs({ urlCanais: c, urlFilmes: f });
      if (quando) localStorage.setItem(C_LINKS_EM, String(quando));
      linksMudaram = true;
    } else if (quando > local) {
      localStorage.setItem(C_LINKS_EM, String(quando));
    }
  }
  // Lista removida (ou com o link trocado) em outro aparelho sai daqui também.
  const reg = juntarRegistroListas(lerRegistroListas(), l.minhasRemovidas);
  gravarRegistroListas(reg);
  let novas = 0;
  for (const x of MinhasListas.listas()) {
    // Lista daqui sem data anotada (de antes da 3.5.11): vale quando ela entrou (o id é a hora).
    const entrou = reg.em[x.link] || parseInt(x.id, 36) || 0;
    if (x.link && listaRemovida(reg, x.link, entrou)) { await MinhasListas.remover(x.id).catch(() => { /* segue */ }); novas++; }
  }
  const minhas: Obj[] = Array.isArray(l.minhas) ? l.minhas : [];
  for (const m of minhas) {
    const link = txt(m?.link).trim();
    if (!/^https?:\/\//i.test(link) || MinhasListas.listas().some((x) => x.link === link) || listaRemovida(reg, link, num(m.em))) continue;
    try { await MinhasListas.adicionar(link, txt(m.nome)); novas++; } catch { /* fora do ar ou no limite: segue */ }
  }
  if (linksMudaram || novas) {
    Api.invalidateDestaquesCache();
    await Api.fetchChannels(true).then((ch) => { State.channels = ch; }).catch(() => {});
    if (novas) State.emit('minhas-listas-mudou');
    if (linksMudaram) State.emit('listas-mudaram');
  }
}

function nomeDoAparelho(): string {
  return Platform.isTizen ? 'Saimo na TV Samsung' : Platform.isWebOS ? 'Saimo na TV LG' : 'Saimo na TV (navegador)';
}

function aoMudarLocal(f: () => void): void {
  const chaves = new Set([C_PROGRESSO, C_FAV_VOD, C_FAV_CANAIS, C_LISTAS, C_LINKS_EM, 'saimo-perfis', 'saimo-perfis-removidos', 'saimo_addons_v1', 'saimo_debrid_v1']);
  const proto = Storage.prototype;
  const set = proto.setItem;
  proto.setItem = function (this: Storage, k: string, v: string) {
    set.call(this, k, v);
    if (chaves.has(String(k).split('@')[0])) f();
  };
  State.on('addons-changed', f);
}

export const adaptadorDaTv: Adaptador = {
  nomeDoAparelho,
  dadosDoPerfil,
  juntarNoPerfil,
  listas,
  aplicarListas,
  addons: () => Addons.exportDados() as Obj,
  aplicarAddons: (p) => { Addons.applyDados(p); },
  avisarTelas: () => State.emit('conta-sincronizou'),
  aoMudarLocal,
};
