/**
 * Ficha Completa de Detalhes de Filmes e Séries (FichaScreen).
 * 100% Idêntica ao FichaActivity.kt do TV Box:
 * - Backdrop de cinema em tela cheia com máscara degradê
 * - Resolução em tempo real de fontes reais via Api.resolveMovieSources / Api.resolveSeriesEpisodes
 * - Metadados do TMDB: nota oficial, sinopse, elenco com fotos redondas
 * - Seletor de Temporadas e trilho de Episódios com fontes prontas para tocar
 */

import { State } from '../core/State';
import { desmarcarAssistido, ehAssistido, marcarAssistido } from '../../../src/services/assistidos';
import { VODItem, Api } from '../core/Api';
import { Addons, TvAddonStreamOption } from '../core/Addons';
import { Storage } from '../core/Storage';
import { SourceModal, SourceModalOption } from '../components/SourceModal';
import { Rail, CardModel } from '../components/Rail';
import { SpatialNav } from '../core/SpatialNav';
import { ehKids } from '../../../src/perfis/kids';

export class FichaScreen {
  private element: HTMLElement;
  private backdropEl: HTMLImageElement;
  private posterEl: HTMLImageElement;
  private titleEl: HTMLElement;
  private badgesContainer: HTMLElement;
  private synopsisEl: HTMLElement;
  private extrasEl: HTMLElement;
  private actionsContainer: HTMLElement;
  private seasonsContainer: HTMLElement;
  private episodesRail: Rail;
  private castRail: Rail;
  private similarRail: Rail;
  private sourceModal: SourceModal;

  private currentItem: VODItem | null = null;
  private currentSeasonIdx = 0;

  constructor() {
    this.element = document.createElement('div');
    // `tv-screen`: é por ela que a navegação acha os botões da tela ativa. Sem
    // ela as setas só enxergavam o menu do topo (direita ia para Ao vivo).
    this.element.className = 'tv-screen tv-ficha-screen hidden';
    this.element.id = 'screen-ficha';

    this.backdropEl = document.createElement('img');
    this.backdropEl.className = 'tv-ficha-backdrop';
    this.element.appendChild(this.backdropEl);

    const content = document.createElement('div');
    content.className = 'tv-ficha-content tv-scroll-v';

    const topSection = document.createElement('div');
    topSection.className = 'tv-ficha-top';

    this.posterEl = document.createElement('img');
    this.posterEl.className = 'tv-ficha-poster';
    topSection.appendChild(this.posterEl);

    this.titleEl = document.createElement('div');
    this.titleEl.className = 'tv-ficha-title';

    this.badgesContainer = document.createElement('div');
    this.badgesContainer.className = 'tv-ficha-badges';

    this.synopsisEl = document.createElement('div');
    this.synopsisEl.className = 'tv-ficha-synopsis';
    // Sinopse longa fica cortada: com o foco nela, OK abre o texto inteiro (rola com as setas).
    this.synopsisEl.setAttribute('data-nav', 'true');
    this.synopsisEl.addEventListener('click', () => abrirSinopseInteira(this.titleEl.textContent || '', this.synopsisEl.textContent || ''));

    this.actionsContainer = document.createElement('div');
    this.actionsContainer.className = 'tv-ficha-actions';

    this.extrasEl = document.createElement('div');
    this.extrasEl.className = 'tv-ficha-extras';

    const mainInfo = document.createElement('div');
    mainInfo.className = 'tv-ficha-main';
    mainInfo.appendChild(this.titleEl);
    mainInfo.appendChild(this.badgesContainer);
    mainInfo.appendChild(this.synopsisEl);
    mainInfo.appendChild(this.actionsContainer);
    mainInfo.appendChild(this.extrasEl);

    topSection.appendChild(mainInfo);
    content.appendChild(topSection);

    // Seção de Séries (Temporadas e Episódios)
    this.seasonsContainer = document.createElement('div');
    this.seasonsContainer.className = 'tv-category-chips';
    this.seasonsContainer.style.display = 'none';
    this.seasonsContainer.style.margin = '20px 0 10px';
    content.appendChild(this.seasonsContainer);

    this.episodesRail = new Rail('Episódios', false);
    this.episodesRail.getElement().classList.add('tv-rail-eps');
    this.episodesRail.getElement().style.display = 'none';
    content.appendChild(this.episodesRail.getElement());

    // Trilho de Elenco com Fotos
    this.castRail = new Rail('Elenco Principal', false);
    this.castRail.getElement().style.display = 'none';
    content.appendChild(this.castRail.getElement());

    // Sugestões, logo abaixo do elenco
    this.similarRail = new Rail('Você também pode gostar', false);
    content.appendChild(this.similarRail.getElement());

    this.element.appendChild(content);

    this.sourceModal = new SourceModal();
    this.element.appendChild(this.sourceModal.getElement());
  }

  getElement(): HTMLElement {
    return this.element;
  }

  async enter() {
    this.element.classList.remove('hidden');
    const vod = State.currentVOD;
    if (!vod) {
      State.setScreen('home');
      return;
    }

    this.currentItem = vod;
    this.currentSeasonIdx = 0;
    State.currentVariantIndex = 0;
    this.sourceModal.close();
    // O título anterior não pode vazar: temporadas, episódios e elenco somem
    // até os dados deste chegarem.
    this.seasonsContainer.innerHTML = '';
    this.seasonsContainer.style.display = 'none';
    this.episodesRail.setCards([]);
    this.episodesRail.getElement().style.display = 'none';
    this.castRail.setCards([]);
    this.castRail.getElement().style.display = 'none';
    this.similarRail.setCards([]);
    this.similarRail.getElement().style.display = 'none';
    this.renderInitialDetails(vod);

    // Foca o botão assistir imediatamente
    setTimeout(() => {
      const playBtn = this.actionsContainer.querySelector<HTMLElement>('#ficha-btn-play');
      if (playBtn) SpatialNav.focus(playBtn);
    }, 50);

    // Resolve metadados TMDB e fontes reais em paralelo
    this.loadFullDetails(vod);
  }

  leave() {
    this.element.classList.add('hidden');
    this.sourceModal.close();
  }

  private renderInitialDetails(item: VODItem) {
    this.titleEl.textContent = item.title;
    this.synopsisEl.textContent =
      item.overview || 'Carregando sinopse e detalhes do título...';

    // Título vindo do "Continuar assistindo" (ou de um salvo) chega sem capa: usa a que o
    // catálogo já tiver; sem nenhuma, a moldura some em vez de ficar vazia até o TMDB responder.
    if (!item.poster) item.poster = Api.capaDe(item.title);
    this.mostrarCapa(item);

    this.renderBadges(item);
    this.renderExtras(item);
    this.renderActionButtons(item);
  }

  private mostrarCapa(item: VODItem) {
    this.posterEl.onerror = () => { this.posterEl.style.display = 'none'; };
    if (item.poster) {
      if (this.posterEl.getAttribute('src') !== item.poster) this.posterEl.src = item.poster;
      this.posterEl.style.display = 'block';
    } else {
      this.posterEl.removeAttribute('src');
      this.posterEl.style.display = 'none';
    }
    const fundo = item.backdrop || item.poster;
    if (fundo) {
      if (this.backdropEl.getAttribute('src') !== fundo) this.backdropEl.src = fundo;
      this.backdropEl.style.display = 'block';
    } else {
      this.backdropEl.removeAttribute('src');
      this.backdropEl.style.display = 'none';
    }
  }

  /** Lista de dados do título (direção, duração, classificação, países...). */
  private renderExtras(item: VODItem) {
    this.extrasEl.innerHTML = '';
    const linhas = (item.extras || []).slice();
    if (item.tagline) linhas.unshift({ rotulo: '', valor: `“${item.tagline}”` });
    for (const l of linhas) {
      const d = document.createElement('div');
      d.className = 'tv-ficha-extra' + (l.rotulo ? '' : ' frase');
      if (l.rotulo) {
        const r = document.createElement('b');
        r.textContent = l.rotulo;
        d.appendChild(r);
      }
      d.appendChild(document.createTextNode(l.valor));
      this.extrasEl.appendChild(d);
    }
  }

  private renderBadges(item: VODItem) {
    this.badgesContainer.innerHTML = '';
    const addBadge = (text: string, cls = '') => {
      const b = document.createElement('span');
      b.className = `tv-ficha-badge ${cls}`;
      b.textContent = text;
      this.badgesContainer.appendChild(b);
    };

    if (item.isSeries) addBadge('Série', 'cyan');
    else addBadge('Filme', 'cyan');

    if (item.year) addBadge(item.year);
    if (item.rating) addBadge(`★ ${item.rating.toFixed(1)}`, 'rating');
    addBadge('4K UHD');

    if (item.genres && item.genres.length > 0) {
      addBadge(item.genres.slice(0, 3).join(' · '));
    }
  }

  private async loadFullDetails(item: VODItem) {
    // 1. Busca metadados TMDB (sinopse rica, backdrop 1280p, elenco)
    await Api.fetchTMDBDetails(item);
    // Outro título foi aberto enquanto os dados deste chegavam.
    if (this.currentItem !== item) return;
    // O TMDB também traz a capa de quem chegou sem ela.
    this.mostrarCapa(item);
    if (item.overview) {
      this.synopsisEl.textContent = item.overview;
    }
    this.renderBadges(item);
    this.renderExtras(item);

    // 2. Resolve fontes reais de reprodução
    if (!item.isSeries) {
      const baseSources = await Api.resolveMovieSources(item);
      let addonStreams: TvAddonStreamOption[] = [];
      if (Addons.hasStreamAddons()) {
        addonStreams = await Addons.resolveMediaStreams(item).catch(() => []);
      }
      const mergedUrls = baseSources.slice();
      for (let i = 0; i < addonStreams.length; i++) {
        if (mergedUrls.indexOf(addonStreams[i].url) === -1) {
          mergedUrls.push(addonStreams[i].url);
        }
      }
      item.addonStreams = addonStreams;
      item.sources = mergedUrls;
      if (this.currentItem !== item) return;
      this.renderActionButtons(item);
    } else {
      await Api.resolveSeriesEpisodes(item);
      if ((!item.seasons || item.seasons.length === 0) && Addons.hasEnabled()) {
        await Addons.resolveSeriesEpisodes(item);
      }
      if (this.currentItem !== item) return;
      // Série de lista do usuário: a sinopse e o fundo podem vir junto com os episódios.
      if (item.overview) this.synopsisEl.textContent = item.overview;
      if (item.backdrop && this.backdropEl.src !== item.backdrop) this.backdropEl.src = item.backdrop;
      // A ficha abre na temporada onde a pessoa parou.
      this.currentSeasonIdx = this.indicesDoProgresso(item)[0];
      // Temporadas e episódios aparecem já; as imagens e sinopses do TMDB
      // chegam depois e só refazem a lista (a TV não espera a rede para mostrar).
      this.renderSeasonsAndEpisodes(item);
      this.buscarImagensDaTemporada(item, this.currentSeasonIdx);
    }

    // 3. Renderiza Elenco
    if (item.cast && item.cast.length > 0) {
      this.castRail.getElement().style.display = 'block';
      this.castRail.setCards(
        item.cast.map((c) => ({
          id: `cast_${encodeURIComponent(c.name)}`,
          title: c.name,
          subtitle: c.character,
          image: c.photo,
          onClick: () => {
            if (c.id) State.setScreen('ator', { ator: { id: c.id, nome: c.name, foto: c.photo } });
          },
        }))
      );
    }

    // 4. Sugestões: chegam depois (rede), sem segurar o resto da ficha
    this.ligarNavegacao();
    void this.renderSimilarTitles(item);
  }

  private renderActionButtons(item: VODItem) {
    this.actionsContainer.innerHTML = '';

    const progress = Storage.getProgress(item.title);
    const hasProgress = progress && progress.position > 30;

    // Botão Assistir
    const playBtn = document.createElement('div');
    playBtn.className = 'tv-btn primary nav-focusable';
    playBtn.setAttribute('data-nav', 'true');
    playBtn.id = 'ficha-btn-play';
    const ondeParou = item.isSeries && progress?.season && progress?.episode ? `T${progress.season}E${progress.episode} · ` : '';
    playBtn.innerHTML = hasProgress
      ? `Continuar (${ondeParou}${Math.round(progress.position / 60)} min)`
      : ondeParou ? `Continuar (${ondeParou.replace(' · ', '')})` : 'Assistir';

    let abrindo = false;
    playBtn.addEventListener('click', async () => {
      if (abrindo) return;
      State.currentVariantIndex = 0;
      // Série: o Continuar abre o episódio onde parou (antes ia sempre ao T1E1).
      if (item.isSeries) {
        // O botão aparece antes de a lista de episódios chegar. Apertado nesse
        // intervalo, não havia como achar o episódio salvo: tocava o T1E1 do
        // começo e, 30 s depois, gravava isso por cima de onde a pessoa parou.
        if (!item.seasons || item.seasons.length === 0) {
          abrindo = true;
          try {
            await Api.resolveSeriesEpisodes(item);
            if ((!item.seasons || item.seasons.length === 0) && Addons.hasEnabled()) await Addons.resolveSeriesEpisodes(item);
          } catch { /* sem episódios: o player avisa */ }
          abrindo = false;
          if (this.currentItem !== item || State.currentScreen !== 'ficha') return;
        }
        const [sIdx, eIdx] = this.indicesDoProgresso(item);
        State.currentSeasonIndex = sIdx;
        State.currentEpisodeIndex = eIdx;
      }
      State.setScreen('player', { vod: item });
    });
    this.actionsContainer.appendChild(playBtn);

    // Botão Favoritar
    const favs = Storage.getFavoriteVOD();
    const isFav = favs.has(item.title);

    const favBtn = document.createElement('div');
    favBtn.className = 'tv-btn nav-focusable';
    favBtn.setAttribute('data-nav', 'true');
    favBtn.id = 'ficha-btn-fav';
    favBtn.innerHTML = isFav ? 'Nos favoritos' : 'Favoritar';

    favBtn.addEventListener('click', () => {
      const nowFav = Storage.toggleFavoriteVOD(item.title, { tipo: item.isSeries ? 's' : 'f', ano: String(item.year || '') });
      favBtn.innerHTML = nowFav ? 'Nos favoritos' : 'Favoritar';
    });
    this.actionsContainer.appendChild(favBtn);

    const totalFontes = (item.sources && item.sources.length) || 0;
    if (totalFontes > 0) {
      const srcBtn = document.createElement('div');
      srcBtn.className = 'tv-btn nav-focusable';
      srcBtn.setAttribute('data-nav', 'true');
      srcBtn.id = 'ficha-btn-sources';
      srcBtn.innerHTML = `Fontes (${totalFontes})`;
      srcBtn.addEventListener('click', () => {
        const opts: (SourceModalOption | string)[] = (item.sources || []).map((url, idx) => {
          const matched = item.addonStreams?.find((a) => a.url === url);
          return matched
            ? {
                url: matched.url,
                label: matched.label,
                detail: matched.detail,
                badge: matched.badge || matched.addonName,
              }
            : { url, label: `Fonte ${idx + 1}`, quality: Api.qualidadeDe(url) ?? '' };
        });
        this.sourceModal.open(item.title, opts, 0, (idx) => {
          State.currentVariantIndex = idx;
          State.setScreen('player', { vod: item });
        });
      });
      this.actionsContainer.appendChild(srcBtn);
    }

    this.ligarNavegacao();

    // Foco no Assistir, a não ser que a pessoa já tenha descido para outra parte da ficha.
    setTimeout(() => {
      const atual = SpatialNav.getCurrent();
      if (!atual || !this.element.contains(atual) || this.actionsContainer.contains(atual) || !document.body.contains(atual)) {
        SpatialNav.focus(playBtn);
      }
    }, 10);
  }

  /**
   * Temporada e episódio (posições nas listas) de onde a série parou. O progresso
   * guarda os números (temporada 2, episódio 5); antes da 3.3.10 guardava a posição + 1.
   * Sem progresso, ou sem a temporada/episódio na lista: o primeiro.
   */
  private indicesDoProgresso(item: VODItem): [number, number] {
    const p = Storage.getProgress(item.title);
    const temporadas = item.seasons || [];
    if (!p || !p.season || temporadas.length === 0) return [0, 0];
    let sIdx = temporadas.findIndex((t) => t.seasonNumber === p.season);
    if (sIdx < 0) sIdx = p.season - 1 < temporadas.length ? Math.max(0, p.season - 1) : 0;
    const eps = temporadas[sIdx]?.episodes || [];
    let eIdx = eps.findIndex((e) => e.episodeNumber === p.episode);
    if (eIdx < 0) eIdx = p.episode && p.episode - 1 < eps.length ? Math.max(0, p.episode - 1) : 0;
    return [sIdx, eIdx];
  }

  /** Pede ao TMDB as imagens da temporada e refaz a lista mantendo o foco. */
  private buscarImagensDaTemporada(item: VODItem, sIdx: number) {
    void Api.fetchTMDBSeason(item, sIdx).then((novo) => {
      if (!novo || this.currentItem !== item || this.currentSeasonIdx !== sIdx) return;
      const f = SpatialNav.getCurrent()?.id;
      this.renderSeasonsAndEpisodes(item);
      if (f) { const el = document.getElementById(f); if (el) SpatialNav.focus(el); }
    }).catch(() => { /* sem imagens do TMDB: ficam os números */ });
  }

  private renderSeasonsAndEpisodes(item: VODItem) {
    if (!item.seasons || item.seasons.length === 0) return;

    this.seasonsContainer.innerHTML = '';
    this.seasonsContainer.style.display = 'flex';
    this.episodesRail.getElement().style.display = 'block';

    item.seasons.forEach((season, sIdx) => {
      const tab = document.createElement('div');
      tab.className = `tv-btn nav-focusable ${sIdx === this.currentSeasonIdx ? 'primary' : ''}`;
      tab.setAttribute('data-nav', 'true');
      tab.id = `season-tab-${sIdx}`;
      tab.textContent = `Temporada ${season.seasonNumber}`;

      tab.addEventListener('click', () => {
        this.currentSeasonIdx = sIdx;
        this.renderSeasonsAndEpisodes(item);
        // As abas são refeitas: o foco volta para a aba escolhida.
        SpatialNav.focus(this.seasonsContainer.querySelector<HTMLElement>(`#season-tab-${sIdx}`));
        // As imagens e sinopses desta temporada chegam do TMDB e a lista é refeita.
        this.buscarImagensDaTemporada(item, sIdx);
      });

      this.seasonsContainer.appendChild(tab);
    });

    // Com muitas temporadas a fileira rola: a escolhida fica à vista e o título diz qual é.
    const escolhida = this.seasonsContainer.querySelector<HTMLElement>(`#season-tab-${this.currentSeasonIdx}`);
    if (escolhida) this.seasonsContainer.scrollLeft = Math.max(0, escolhida.offsetLeft - 600);
    const tituloEps = this.episodesRail.getElement().querySelector('.tv-rail-title');
    if (tituloEps) tituloEps.textContent = `Episódios · Temporada ${item.seasons[this.currentSeasonIdx].seasonNumber} de ${item.seasons.length}`;

    const currentSeason = item.seasons[this.currentSeasonIdx];
    const episodeCards: CardModel[] = (currentSeason?.episodes || []).map((ep, epIdx) => ({
      id: `ep_${currentSeason.seasonNumber}_${ep.episodeNumber}`,
      title: `${ep.episodeNumber}. ${ep.title}`,
      subtitle: [ep.duracao, ep.data].filter(Boolean).join(' · ') || ep.overview || `Temporada ${currentSeason.seasonNumber}`,
      // Sem imagem do episódio, o cartão mostra o número, não a capa repetida.
      image: ep.thumb,
      marcado: ehAssistido(item.title, currentSeason.seasonNumber, ep.episodeNumber),
      onMarcar: () => {
        if (ehAssistido(item.title, currentSeason.seasonNumber, ep.episodeNumber)) desmarcarAssistido(item.title, currentSeason.seasonNumber, ep.episodeNumber);
        else marcarAssistido(item.title, currentSeason.seasonNumber, ep.episodeNumber, 0, true);
        const atual = SpatialNav.getCurrent()?.id;
        this.renderSeasonsAndEpisodes(item);
        if (atual) setTimeout(() => { const el = document.getElementById(atual); if (el) SpatialNav.focus(el); }, 30);
      },
      onClick: () => {
        State.currentSeasonIndex = this.currentSeasonIdx;
        State.currentEpisodeIndex = epIdx;
        State.setScreen('player', { vod: item });
      },
    }));

    this.episodesRail.setCards(episodeCards);
    this.ligarNavegacao();
  }

  /**
   * Caminho das setas entre as faixas da ficha: botões, temporadas, episódios,
   * elenco e parecidos. A navegação por distância pulava as temporadas e subia
   * do episódio direto para o menu do topo.
   */
  private ligarNavegacao() {
    // Só o display decide: medir o layout falha na TV quando a tela ainda está sendo montada.
    const visivel = (el: HTMLElement) => el.style.display !== 'none';
    const faixas: HTMLElement[][] = [];
    const botoes = [...this.actionsContainer.querySelectorAll<HTMLElement>('[data-nav="true"]')];
    if (botoes.length) faixas.push(botoes);
    if (visivel(this.seasonsContainer)) {
      const abas = [...this.seasonsContainer.querySelectorAll<HTMLElement>('[data-nav="true"]')];
      if (abas.length) faixas.push(abas);
    }
    for (const rail of [this.episodesRail, this.castRail, this.similarRail]) {
      if (!visivel(rail.getElement())) continue;
      const cards = [...rail.getElement().querySelectorAll<HTMLElement>('[data-nav="true"]')];
      if (cards.length) faixas.push(cards);
    }
    const ancora = (faixa: HTMLElement[]) =>
      faixa.find((el) => el.classList.contains('primary') && el.id.startsWith('season-tab')) || faixa[0];
    faixas.forEach((faixa, i) => {
      const acima = i > 0 ? ancora(faixas[i - 1]) : null;
      const abaixo = i + 1 < faixas.length ? ancora(faixas[i + 1]) : null;
      for (const el of faixa) {
        if (acima) el.setAttribute('data-nav-up', acima.id);
        else el.removeAttribute('data-nav-up');
        if (abaixo) el.setAttribute('data-nav-down', abaixo.id);
        else el.setAttribute('data-nav-down', 'none');
      }
    });
  }

  /**
   * "Você também pode gostar", logo abaixo do elenco. Primeiro as sugestões do
   * TMDB que existem no acervo (na ordem dele); com addon de vídeo, as que não
   * estão no acervo também entram, porque o addon acha a fonte pelo id. O que
   * faltar para encher a fileira vem do acervo, pelo gênero em comum.
   * Antes dependia de `State.vodItems`, que só a Busca preenchia: sem passar
   * pela Busca a fileira nunca aparecia.
   */
  private async renderSimilarTitles(item: VODItem) {
    const LIMITE = 16;
    const semAcento = (t: string) => t.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]/g, '');
    const [sugestoes] = await Promise.all([
      Api.fetchTMDBRecomendados(item),
      Api.fetchFichas().catch(() => [] as VODItem[]),
    ]);
    if (this.currentItem !== item) return;

    const acervo = Api.getSearchPool();
    const porId = new Map<string, VODItem>();
    const porTitulo = new Map<string, VODItem>();
    for (const v of acervo) {
      const tipo = v.isSeries ? 's' : 'f';
      if (v.tmdbId && !porId.has(tipo + v.tmdbId)) porId.set(tipo + v.tmdbId, v);
      if (!porTitulo.has(tipo + semAcento(v.title))) porTitulo.set(tipo + semAcento(v.title), v);
    }

    // Fora do acervo só entra com addon de vídeo, e nunca no perfil Kids
    // (não há classificação etária para conferir).
    const aceitaDeFora = Addons.hasStreamAddons() && !ehKids();
    const escolhidos: VODItem[] = [];
    const vistos = new Set<string>([item.id, (item.isSeries ? 's' : 'f') + semAcento(item.title)]);
    const juntar = (v: VODItem) => {
      const chave = (v.isSeries ? 's' : 'f') + semAcento(v.title);
      if (escolhidos.length >= LIMITE || vistos.has(v.id) || vistos.has(chave)) return;
      vistos.add(v.id);
      vistos.add(chave);
      escolhidos.push(v);
    };
    for (const s of sugestoes) {
      const tipo = s.serie ? 's' : 'f';
      const doAcervo = porId.get(tipo + s.tmdbId) || porTitulo.get(tipo + semAcento(s.titulo));
      if (doAcervo) juntar(doAcervo);
      else if (aceitaDeFora && s.poster) {
        juntar({ id: `tmdb_${tipo}${s.tmdbId}`, title: s.titulo, isSeries: s.serie, tmdbId: s.tmdbId, poster: s.poster, genres: [], year: s.ano || undefined });
      }
    }
    if (escolhidos.length < LIMITE && item.genres?.length) {
      for (const v of acervo) {
        if (escolhidos.length >= LIMITE) break;
        if (v.isSeries === item.isSeries && v.genres?.some((g) => item.genres.includes(g))) juntar(v);
      }
    }

    if (escolhidos.length === 0) {
      this.similarRail.getElement().style.display = 'none';
      this.ligarNavegacao();
      return;
    }

    this.similarRail.getElement().style.display = 'block';
    const cards: CardModel[] = escolhidos.map((v) => ({
      id: `sim_${v.id}`,
      title: v.title,
      subtitle: v.genres?.slice(0, 2).join(' · ') || (v.isSeries ? 'Série' : 'Filme'),
      image: v.poster,
      badge: v.year || (v.isSeries ? 'SÉRIE' : '4K'),
      badgeColor: v.isSeries ? '#7aa2ff' : '#4fe3d0',
      onClick: () => {
        State.setScreen('ficha', { vod: v });
      },
    }));

    this.similarRail.setCards(cards);
    this.ligarNavegacao();
  }
}


/** A sinopse inteira por cima da ficha: setas rolam, OK ou VOLTAR fecham. */
function abrirSinopseInteira(titulo: string, texto: string): void {
  if (!texto.trim()) return;
  const antes = document.activeElement as HTMLElement | null;
  const fundo = document.createElement('div');
  fundo.style.cssText = 'position:fixed;inset:0;z-index:300;background:rgba(5,8,15,.94);display:flex;align-items:center;justify-content:center;';
  const caixa = document.createElement('div');
  caixa.style.cssText = 'width:72%;max-height:80%;display:flex;flex-direction:column;gap:18px;';
  const t = document.createElement('div');
  t.textContent = titulo;
  t.style.cssText = 'font-size:34px;font-weight:800;color:#fff;';
  const corpo = document.createElement('div');
  corpo.textContent = texto;
  corpo.style.cssText = 'font-size:28px;line-height:1.55;color:rgba(255,255,255,.92);overflow-y:auto;white-space:pre-line;padding-right:12px;';
  const dica = document.createElement('div');
  dica.textContent = 'Setas para cima e para baixo rolam · OK ou VOLTAR fecham';
  dica.style.cssText = 'font-size:20px;color:rgba(255,255,255,.55);';
  caixa.appendChild(t); caixa.appendChild(corpo); caixa.appendChild(dica);
  fundo.appendChild(caixa);
  document.body.appendChild(fundo);
  const tecla = (e: KeyboardEvent) => {
    const k = e.keyCode;
    e.preventDefault();
    e.stopImmediatePropagation();
    if (k === 38 || e.key === 'ArrowUp') corpo.scrollTop -= 160;
    else if (k === 40 || e.key === 'ArrowDown') corpo.scrollTop += 160;
    else if (k === 13 || k === 10009 || k === 461 || k === 8 || k === 27 || e.key === 'Enter' || e.key === 'Escape') {
      window.removeEventListener('keydown', tecla, true);
      fundo.remove();
      antes?.focus();
    }
  };
  // O OK que abriu ainda pode chegar aqui: ouve só depois dele.
  setTimeout(() => window.addEventListener('keydown', tecla, true), 0);
  fundo.addEventListener('click', () => { window.removeEventListener('keydown', tecla, true); fundo.remove(); });
}
