/**
 * Busca Global Inteligente (SearchScreen).
 * Teclado virtual integrado otimizado para controle remoto, busca instantânea
 * em tempo real através de canais, filmes, séries e animes sem repaints pesados.
 */

import { State } from '../core/State';
import { Api, VODItem, Channel } from '../core/Api';
import { Addons } from '../core/Addons';
import { VirtualKeyboard } from '../components/VirtualKeyboard';
import { Rail } from '../components/Rail';
import { SpatialNav } from '../core/SpatialNav';
import { buscarPessoas, creditosDe } from '../../../src/services/tmdbService';

const RECENTES = 'saimo-buscas-recentes';
const lerRecentes = (): string[] => {
  try { const l = JSON.parse(localStorage.getItem(RECENTES) || '[]'); return Array.isArray(l) ? l : []; } catch { return []; }
};

function normBusca(s: string): string {
  return s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
}

function palavrasPerto(a: string, b: string): boolean {
  if (a === b || a.includes(b)) return true;
  if (b.length < 4 || Math.abs(a.length - b.length) > 1) return false;
  let diffs = 0, i = 0, j = 0;
  while (i < a.length && j < b.length) {
    if (a[i] === b[j]) { i++; j++; continue; }
    if (++diffs > 1) return false;
    if (a.length > b.length) i++;
    else if (b.length > a.length) j++;
    else { i++; j++; }
  }
  return diffs + (a.length - i) + (b.length - j) <= 1;
}

/** Título já normalizado, calculado uma vez por item (não a cada tecla). */
interface Indexado { v: VODItem; t: string; baixo: string; g: string[]; palavras: string[]; }
interface CanalIndexado { c: Channel; baixo: string; }

export class SearchScreen {
  /** Índice do acervo e dos canais: normalizar milhares de títulos a cada tecla trava TV fraca. */
  private indice: Indexado[] = [];
  private indicePorTmdb: { [k: string]: VODItem[] } = {};
  private canaisIdx: CanalIndexado[] = [];
  private canaisN = -1;
  private chaveVod = '';
  private chaveCanais = '';
  private element: HTMLElement;
  private inputDisplay: HTMLElement;
  private keyboard: VirtualKeyboard;
  private resultsContainer: HTMLElement;

  private currentQuery = '';
  private debounceTimer: ReturnType<typeof setTimeout> | undefined;
  private searchGen = 0;

  private channelsRail: Rail;
  private vodRail: Rail;
  private pessoasRail: Rail;
  private recentesRail: Rail;
  private pessoasGen = 0;
  private pessoasTimer: ReturnType<typeof setTimeout> | undefined;

  constructor() {
    this.element = document.createElement('div');
    this.element.className = 'tv-screen tv-search-screen hidden';
    this.element.id = 'screen-search';

    const layout = document.createElement('div');
    layout.className = 'tv-search-layout';

    // Coluna Esquerda: Campo de Busca + Teclado Virtual
    const leftCol = document.createElement('div');
    leftCol.className = 'tv-search-left';

    this.inputDisplay = document.createElement('div');
    this.inputDisplay.className = 'tv-search-input-box';
    this.inputDisplay.innerHTML = `<span id="search-query-text" style="color:rgba(255,255,255,0.5);">Digite para buscar...</span>`;
    leftCol.appendChild(this.inputDisplay);

    this.keyboard = new VirtualKeyboard({
      onKeyInput: (char) => this.appendChar(char),
      onBackspace: () => this.backspace(),
      onClear: () => this.clearQuery(),
      onSearch: () => this.focusResults(),
    });
    leftCol.appendChild(this.keyboard.getElement());

    // Coluna Direita: Trilhos de Resultados
    this.resultsContainer = document.createElement('div');
    this.resultsContainer.className = 'tv-search-right tv-scroll-v';

    this.channelsRail = new Rail('Canais Encontrados', true);
    this.vodRail = new Rail('Filmes & Séries Encontrados', false);

    this.pessoasRail = new Rail('Atores e Diretores', false);
    this.recentesRail = new Rail('Buscas Recentes', false);
    this.resultsContainer.appendChild(this.recentesRail.getElement());
    this.resultsContainer.appendChild(this.channelsRail.getElement());
    this.resultsContainer.appendChild(this.pessoasRail.getElement());
    this.resultsContainer.appendChild(this.vodRail.getElement());

    layout.appendChild(leftCol);
    layout.appendChild(this.resultsContainer);
    this.element.appendChild(layout);
  }

  getElement(): HTMLElement {
    return this.element;
  }

  private montarIndice() {
    const pool = Api.getSearchPool();
    const idx: Indexado[] = new Array(pool.length);
    const porTmdb: { [k: string]: VODItem[] } = {};
    for (let i = 0; i < pool.length; i++) {
      const v = pool[i];
      const t = normBusca(v.title);
      idx[i] = { v, t, baixo: v.title.toLowerCase(), g: v.genres ? v.genres.map(normBusca) : [], palavras: t.split(' ') };
      if (v.tmdbId) {
        const k = (v.isSeries ? 's:' : 'f:') + v.tmdbId;
        (porTmdb[k] || (porTmdb[k] = [])).push(v);
      }
    }
    this.indice = idx;
    this.indicePorTmdb = porTmdb;
    this.chaveVod = '';
  }

  private montarCanais() {
    const ch = State.channels;
    if (ch.length === this.canaisN) return;
    this.canaisN = ch.length;
    this.canaisIdx = ch.map((c) => ({ c, baixo: c.name.toLowerCase() }));
  }

  enter() {
    this.element.classList.remove('hidden');

    if (State.channels.length === 0) {
      State.channels = Api.getCachedChannelsSync();
      if (State.channels.length === 0) {
        Api.fetchChannels().then((c) => { State.channels = c; }).catch(() => {});
      }
    }

    this.montarIndice();
    Api.fetchFichas().then((v) => {
      State.vodItems = v;
      this.montarIndice();
      if (this.currentQuery.trim()) this.performSearch();
    }).catch(() => {});

    this.mostrarRecentes();
    this.keyboard.focusFirst();
  }

  leave() {
    this.element.classList.add('hidden');
  }

  private appendChar(char: string) {
    this.currentQuery += char;
    this.updateQueryDisplay();
    this.scheduleSearch();
  }

  private backspace() {
    if (this.currentQuery.length > 0) {
      this.currentQuery = this.currentQuery.slice(0, -1);
      this.updateQueryDisplay();
      this.scheduleSearch();
    }
  }

  private clearQuery() {
    this.currentQuery = '';
    this.updateQueryDisplay();
    this.scheduleSearch();
  }

  private updateQueryDisplay() {
    const textEl = this.inputDisplay.querySelector('#search-query-text');
    if (textEl) {
      if (this.currentQuery) {
        textEl.textContent = this.currentQuery;
        (textEl as HTMLElement).style.color = '#ffffff';
      } else {
        textEl.textContent = 'Digite para buscar...';
        (textEl as HTMLElement).style.color = 'rgba(255,255,255,0.5)';
      }
    }
  }

  private scheduleSearch() {
    clearTimeout(this.debounceTimer);
    this.debounceTimer = setTimeout(() => {
      this.performSearch();
    }, 280);
  }

  private mostrarRecentes() {
    const lista = lerRecentes();
    if (this.currentQuery.trim() || lista.length === 0) {
      this.recentesRail.getElement().style.display = 'none';
      return;
    }
    this.recentesRail.getElement().style.display = 'block';
    this.recentesRail.setCards(lista.map((t, i) => ({
      id: 'search_recent_' + i,
      title: t,
      subtitle: 'Buscar de novo',
      image: '',
      onClick: () => { this.currentQuery = t; this.updateQueryDisplay(); this.scheduleSearch(); },
    })));
  }

  private guardarRecente(q: string) {
    if (q.length < 2) return;
    const nova = [q].concat(lerRecentes().filter((x) => x !== q)).slice(0, 8);
    try { localStorage.setItem(RECENTES, JSON.stringify(nova)); } catch { /* sem espaço */ }
  }

  /** Atores e diretores pelo nome: o que fizeram e existe no acervo (cruza pelo id do TMDB). */
  private buscarPessoasNoAcervo(q: string) {
    clearTimeout(this.pessoasTimer);
    const gen = ++this.pessoasGen;
    if (q.length < 4) { this.pessoasRail.getElement().style.display = 'none'; return; }
    this.pessoasTimer = setTimeout(() => {
      buscarPessoas(q).then((pessoas) => {
        const ids = pessoas.filter((p) => p.area === 'Atuação' || p.area === 'Direção').slice(0, 2);
        return Promise.all(ids.map((p) => creditosDe(p.id)));
      }).then((listas) => {
        if (gen !== this.pessoasGen) return;
        const porTmdb: { [k: string]: VODItem } = {};
        for (const k in this.indicePorTmdb) porTmdb[k.replace(':', '')] = this.indicePorTmdb[k][0];
        const vistos: { [k: string]: boolean } = {};
        const achados: VODItem[] = [];
        for (let l = 0; l < listas.length; l++) {
          for (let i = 0; i < listas[l].length && achados.length < 25; i++) {
            const c = listas[l][i];
            const item = porTmdb[(c.serie ? 's' : 'f') + c.id];
            if (item && !vistos[item.id]) { vistos[item.id] = true; achados.push(item); }
          }
        }
        if (achados.length === 0) { this.pessoasRail.getElement().style.display = 'none'; return; }
        this.pessoasRail.getElement().style.display = 'block';
        this.pessoasRail.setCards(achados.map((v) => ({
          id: 'search_pessoa_' + v.id,
          title: v.title,
          subtitle: v.genres ? v.genres.slice(0, 2).join(' · ') : '',
          image: v.poster,
          badge: v.year || (v.isSeries ? 'SÉRIE' : ''),
          badgeColor: v.isSeries ? '#7aa2ff' : '#4fe3d0',
          onClick: () => { this.guardarRecente(q); State.setScreen('ficha', { vod: v }); },
        })));
      }).catch(() => {});
    }, 450);
  }

  private performSearch() {
    const q = this.currentQuery.trim().toLowerCase();
    this.mostrarRecentes();
    this.buscarPessoasNoAcervo(q);
    if (!q) {
      this.searchGen++;
      this.pessoasRail.getElement().style.display = 'none';
      this.channelsRail.getElement().style.display = 'none';
      this.vodRail.getElement().style.display = 'none';
      return;
    }

    // Busca Canais (nomes já em minúsculas no índice; só remonta os cards se o resultado mudou)
    this.montarCanais();
    const matchedChannels: CanalIndexado[] = [];
    for (let i = 0; i < this.canaisIdx.length && matchedChannels.length < 15; i++) {
      if (this.canaisIdx[i].baixo.indexOf(q) >= 0) matchedChannels.push(this.canaisIdx[i]);
    }
    const chaveCanais = matchedChannels.map((m) => m.c.id).join(',');
    if (matchedChannels.length > 0) {
      this.channelsRail.getElement().style.display = 'block';
      if (chaveCanais !== this.chaveCanais) {
        this.channelsRail.setCards(
          matchedChannels.map(({ c }) => ({
            id: `search_ch_${c.id}`,
            title: c.name,
            subtitle: c.category,
            image: c.logo,
            onClick: () => {
              this.guardarRecente(q);
              State.setScreen('live', { channel: c });
            },
          }))
        );
      }
    } else {
      this.channelsRail.getElement().style.display = 'none';
    }
    this.chaveCanais = chaveCanais;

    // Com 1 letra quase tudo casa: só canais. Filmes e séries a partir de 2 letras.
    if (q.length < 2) {
      this.searchGen++;
      this.vodRail.getElement().style.display = 'none';
      this.chaveVod = '';
      return;
    }

    // Filmes e séries pelo índice, com normalização de acentos e tolerância a erro de digitação
    const qNorm = normBusca(q);
    const matchedVOD: VODItem[] = [];
    const fuzzyVOD: VODItem[] = [];
    const matchedTmdbIds: { [k: string]: boolean } = {};
    const seenIds: { [k: string]: boolean } = {};
    const qWords = qNorm.split(' ').filter(Boolean);
    // A tolerância a erro de digitação custa caro: só quando há palavra com 4+ letras.
    const podeFuzzy = qWords.some((w) => w.length >= 4);

    for (let i = 0; i < this.indice.length; i++) {
      const it = this.indice[i];
      const v = it.v;
      if (it.t.indexOf(qNorm) >= 0 || it.baixo.indexOf(q) >= 0 || it.g.some((g) => g.indexOf(qNorm) >= 0)) {
        matchedVOD.push(v);
        seenIds[v.id] = true;
        if (v.tmdbId) matchedTmdbIds[`${v.isSeries ? 's' : 'f'}:${v.tmdbId}`] = true;
        if (matchedVOD.length >= 25) break;
      } else if (podeFuzzy && fuzzyVOD.length < 25 && qWords.every((qw) => it.palavras.some((tw) => palavrasPerto(tw, qw)))) {
        fuzzyVOD.push(v);
        if (v.tmdbId) matchedTmdbIds[`${v.isSeries ? 's' : 'f'}:${v.tmdbId}`] = true;
      }
    }

    for (let i = 0; i < fuzzyVOD.length && matchedVOD.length < 25; i++) {
      if (!seenIds[fuzzyVOD[i].id]) {
        seenIds[fuzzyVOD[i].id] = true;
        matchedVOD.push(fuzzyVOD[i]);
      }
    }

    // Outras versões do mesmo título (mesmo id do TMDB): pelo mapa, sem varrer o acervo de novo.
    if (matchedVOD.length < 25) {
      for (const k in matchedTmdbIds) {
        const outros = this.indicePorTmdb[k];
        if (!outros) continue;
        for (let i = 0; i < outros.length && matchedVOD.length < 25; i++) {
          if (!seenIds[outros[i].id]) { seenIds[outros[i].id] = true; matchedVOD.push(outros[i]); }
        }
        if (matchedVOD.length >= 25) break;
      }
    }

    const renderVodMatches = (items: VODItem[]) => {
      if (items.length > 0) {
        this.vodRail.getElement().style.display = 'block';
        const chave = items.slice(0, 25).map((v) => v.id).join(',');
        if (chave === this.chaveVod) return;
        this.chaveVod = chave;
        this.vodRail.setCards(
          items.slice(0, 25).map((v) => ({
            id: `search_vod_${v.id}`,
            title: v.title,
            subtitle: v.genres?.slice(0, 2).join(' · '),
            image: v.poster,
            badge: v.year || (v.isSeries ? 'SÉRIE' : '4K'),
            badgeColor: v.isSeries ? '#7aa2ff' : '#4fe3d0',
            onClick: () => {
              this.guardarRecente(q);
              State.setScreen('ficha', { vod: v });
            },
          }))
        );
      } else {
        this.vodRail.getElement().style.display = 'none';
        this.chaveVod = '';
      }
    };

    renderVodMatches(matchedVOD);

    const gen = ++this.searchGen;
    if (Addons.hasEnabled() && (!Api.enderecoSaimo('filmes') || matchedVOD.length < 10)) {
      Addons.searchCatalogsAndTmdb(q)
        .then((addonItems) => {
          if (gen !== this.searchGen || !addonItems || addonItems.length === 0) return;
          const combined: VODItem[] = matchedVOD.slice();
          const seen = new Set(combined.map((x) => `${x.title.toLowerCase()}:${Boolean(x.isSeries)}`));
          for (let i = 0; i < addonItems.length && combined.length < 25; i++) {
            const k = `${addonItems[i].title.toLowerCase()}:${Boolean(addonItems[i].isSeries)}`;
            if (!seen.has(k)) {
              seen.add(k);
              combined.push(addonItems[i]);
            }
          }
          renderVodMatches(combined);
        })
        .catch(() => {});
    }
  }

  private focusResults() {
    const firstCard =
      this.channelsRail.getFirstCard() ||
      this.vodRail.getFirstCard();
    if (firstCard) {
      SpatialNav.focus(firstCard);
    }
  }
}
