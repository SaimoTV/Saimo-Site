import { LOJA } from '../loja';
/**
 * Tela Inicial (HomeScreen) - 100% Idêntica ao TV Box (EscolhaActivity.kt).
 * Renderiza:
 * 1. Hero Showcase Banner no topo com backdrop em alta resolução e metadados instantâneos.
 * 2. Trilho "Continuar Assistindo" (quando houver filmes/séries em andamento).
 * 3. Trilho "Ao Vivo Agora" (canais abertos e favoritos com programa no ar e barra de progresso).
 * 4. Fileiras dinâmicas de destaques.txt ("Em alta", "Lançamentos", "Séries", "Animes", "Doramas").
 */

import { Escolha } from '../components/Escolha';
import {
  TITULOS, definirEscolhidosRegionais, definirModoRegional, nomesDasPracas, regionaisPerguntado, type ModoRegional,
} from '../../../src/utils/canaisRegionais';
import { State } from '../core/State';
import { Api, VODItem } from '../core/Api';
import { Storage } from '../core/Storage';
import { HeroBanner } from '../components/HeroBanner';
import { Rail, CardModel } from '../components/Rail';
import { SpatialNav } from '../core/SpatialNav';

export class HomeScreen {
  private element: HTMLElement;
  private scrollContainer: HTMLElement;
  private heroBanner: HeroBanner;

  private continueRail: Rail;
  private liveRail: Rail;
  private dynamicRails: Rail[] = [];

  private isLoaded = false;

  private escolhaRegional = new Escolha();

  /** Pergunta uma vez como ver os canais regionais, quando a lista já chegou. */
  private perguntarRegionais() {
    if (regionaisPerguntado() || nomesDasPracas().length === 0) return;
    const modos: ModoRegional[] = ['agrupar', 'todos', 'escolher'];
    this.escolhaRegional.abrir('Canais regionais: como você prefere ver?', modos.map((m) => ({
      rotulo: TITULOS[m].titulo, marcada: m === 'agrupar',
      aoEscolher: () => {
        definirModoRegional(m);
        if (m === 'escolher') definirEscolhidosRegionais(nomesDasPracas());
        State.channels = Api.reaplicarRegionais();
        this.renderLiveRailSync();
      },
    })));
  }

  constructor() {
    this.element = document.createElement('div');
    this.element.className = 'tv-screen tv-home-screen hidden';
    this.element.appendChild(this.escolhaRegional.getElement());
    this.element.id = 'screen-home';

    this.scrollContainer = document.createElement('div');
    this.scrollContainer.className = 'tv-screen-scroll tv-scroll-v com-hero';

    // O cabeçalho fica parado no topo; só as fileiras rolam por baixo dele (como na TV Box).
    this.heroBanner = new HeroBanner();
    this.element.appendChild(this.heroBanner.getElement());

    // Trilhos Locais Fixos
    this.continueRail = new Rail('Continuar assistindo', false);
    this.liveRail = new Rail('Ao vivo agora', true);

    this.scrollContainer.appendChild(this.continueRail.getElement());
    this.scrollContainer.appendChild(this.liveRail.getElement());

    this.element.appendChild(this.scrollContainer);

    // Sem lista nenhuma: boas-vindas com o caminho para adicionar uma lista ou configurar addons.
    this.boasVindas = document.createElement('div');
    this.boasVindas.className = 'tv-boas-vindas hidden';
    this.boasVindas.innerHTML = `
      <div class="tv-boas-vindas-t">Bem-vindo ao Saimo!</div>
      <div class="tv-boas-vindas-p">${LOJA
        ? 'O Saimo é um player: para começar, adicione a sua lista M3U ou uma lista com usuário e senha (Xtream) em Minhas listas.'
        : 'Para começar, adicione uma lista M3U / Xtream em Minhas listas ou configure Addons (Stremio) + Debrid em Ajustes.'}</div>
      <div style="display:flex;align-items:center;justify-content:center">
        <div id="bv-add" class="tv-btn nav-focusable" data-nav="true">Adicionar lista</div>
        ${LOJA ? '' : '<div id="bv-addons" class="tv-btn nav-focusable" data-nav="true" style="margin-left:16px">Configurar Addons</div>'}
      </div>
    `;
    this.boasVindas.querySelector('#bv-add')!.addEventListener('click', () => State.setScreen('minhas'));
    this.boasVindas.querySelector('#bv-addons')?.addEventListener('click', () => State.setScreen('addons'));
    this.element.appendChild(this.boasVindas);

    State.on('addons-changed', () => {
      Api.invalidateDestaquesCache();
      this.isLoaded = false;
      this.dynamicRails.forEach((r) => r.getElement().remove());
      this.dynamicRails = [];
      if (!this.element.classList.contains('hidden')) {
        this.enter();
      }
    });
    const recarregarHome = () => {
      this.isLoaded = false;
      if (!this.element.classList.contains('hidden')) {
        this.enter();
      }
    };
    State.on('minhas-listas-mudou', recarregarHome);
    State.on('listas-mudaram', recarregarHome);
    // A Conta Saimo trouxe (ou tirou) o que foi visto em outro aparelho: a fileira acompanha na hora.
    State.on('conta-sincronizou', () => { this.renderContinueWatching(); });
  }

  private boasVindas: HTMLElement;

  getElement(): HTMLElement {
    return this.element;
  }

  enter() {
    this.element.classList.remove('hidden');
    const hora = new Date().getHours();
    this.heroBanner.setDefault(hora >= 5 && hora < 12 ? 'Bom dia' : hora >= 12 && hora < 18 ? 'Boa tarde' : 'Boa noite', 'O que vamos assistir?', '');

    // 1. Carrega itens locais e dados em cache imediatamente no frame 0 (< 1ms)
    this.renderContinueWatching();
    this.renderLiveRailSync();
    this.loadDestaquesSync();

    // 2. Foco instantâneo para resposta a comandos do controle remoto
    const semListas = Api.semListas();
    this.boasVindas.classList.toggle('hidden', !semListas);
    if (semListas) {
      SpatialNav.focus(this.boasVindas.querySelector<HTMLElement>('#bv-add'));
    } else {
      this.focusFirstItem();
    }

    // 3. Atualização em segundo plano não bloqueante (fire and forget)
    if (!this.isLoaded) {
      this.isLoaded = true;
      this.syncFreshData();
    }
  }

  leave() {
    this.element.classList.add('hidden');
  }

  private focusFirstItem() {
    const firstCard =
      this.continueRail.getFirstCard() ||
      this.liveRail.getFirstCard() ||
      (this.dynamicRails.length > 0 ? this.dynamicRails[0].getFirstCard() : null);

    if (firstCard) {
      SpatialNav.focus(firstCard);
    }
  }

  private syncFreshData() {
    Promise.all([
      Api.fetchChannels(),
      Api.fetchDestaques()
    ]).then(([channels, destaques]) => {
      if (channels && channels.length > 0) {
        State.channels = channels;
        this.renderLiveRailSync();
        this.perguntarRegionais();
      }
      if (destaques && destaques.length > 0) {
        this.loadDestaquesSync();
        // As capas do "continuar assistindo" saem do catálogo: agora ele já está em memória.
        this.renderContinueWatching();
      }
      if (!document.querySelector('.nav-focused')) {
        this.focusFirstItem();
      }
    }).catch((e) => console.warn('[HomeScreen] syncFreshData erro:', e));
  }

  private renderContinueWatching() {
    const allProgress = Storage.getAllProgress();
    const progressList = Object.values(allProgress).sort((a, b) => b.updatedAt - a.updatedAt);

    if (progressList.length === 0) {
      this.continueRail.getElement().style.display = 'none';
      return;
    }

    this.continueRail.getElement().style.display = 'block';
    const cards: CardModel[] = progressList.map((p) => ({
      id: `cont_${encodeURIComponent(p.title)}`,
      title: p.title,
      image: Api.capaDe(p.title) || undefined,
      // O progresso vindo da conta pode não ter o percentual: nada de "null%".
      subtitle: p.episodeTitle || (Number.isFinite(p.percent) && p.percent > 0 ? `${Math.round(p.percent)}% assistido` : 'Continuar assistindo'),
      progressPercent: Number.isFinite(p.percent) ? p.percent : 0,
      badge: `${Number.isFinite(p.percent) ? Math.round(p.percent) : 0}%`,
      badgeColor: '#00e3ff',
      onClick: () => {
        let vod = State.vodItems.find((v) => v.title === p.title);
        if (!vod) {
          vod = {
            id: `saved_${p.title}`,
            title: p.title,
            isSeries: p.tipo ? p.tipo === 's' : Boolean(p.season && p.episode),
            poster: '',
            genres: [],
            sources: p.url ? [p.url] : undefined,
          };
        }
        // Visto por um add-on: os ids dele voltam (sem eles o anime do kitsu
        // ou o título só do add-on não achava mais as fontes).
        if (p.tmdbId && !vod.tmdbId) vod.tmdbId = p.tmdbId;
        if (p.imdbId && !vod.imdbId) vod.imdbId = p.imdbId;
        if (p.addonMetaId && !vod.addonMetaId) vod.addonMetaId = p.addonMetaId;
        if (p.addonType && !vod.addonType) vod.addonType = p.addonType;
        State.setScreen('ficha', { vod });
      },
      onFocus: () => {
        this.heroBanner.setDefault(
          p.title,
          Number.isFinite(p.percent) && p.percent > 0 ? `Continuar assistindo · ${Math.round(p.percent)}% concluído` : 'Continuar assistindo',
          p.episodeTitle
            ? `${p.episodeTitle}. OK para retomar · Botão VERMELHO ou × para remover.`
            : 'OK para retomar · Botão VERMELHO ou × para remover da lista.'
        );
      },
      onRemove: () => {
        Storage.removeProgress(p.title);
        this.renderContinueWatching();
        const nextCard = this.continueRail.getFirstCard();
        if (nextCard) {
          SpatialNav.focus(nextCard);
        } else {
          this.focusFirstItem();
        }
      },
    }));

    this.continueRail.setCards(cards);
  }

  private renderLiveRailSync() {
    const channels = State.channels.length > 0 ? State.channels : Api.getCachedChannelsSync();
    if (channels.length === 0) {
      this.liveRail.getElement().style.display = 'none';
      return;
    }
    State.channels = channels;
    this.liveRail.getElement().style.display = 'block';

    const favs = Storage.getFavoriteChannels();
    const chosenChannels = channels
      .filter((c) => favs.has(c.name) || c.category.includes('Aberta') || c.category.includes('Esporte'))
      .slice(0, 16);

    const cards: CardModel[] = chosenChannels.map((c) => {
      const epg = Api.getNowNext(c.name);
      return {
        id: `ch_rail_${c.id}`,
        title: c.name,
        subtitle: epg.current?.title,
        image: c.logo,
        progressPercent: epg.current ? Math.round(epg.current.progress * 100) : undefined,
        onClick: () => {
          State.setScreen('live', { channel: c });
        },
        onFocus: () => {
          this.heroBanner.setDefault(
            c.name,
            c.category,
            epg.current
              ? `No ar agora: ${epg.current.title} (${epg.current.remainingMin} min restantes). A seguir: ${epg.next?.title || 'Programação ao vivo'}.`
              : ''
          );
        },
      };
    });

    this.liveRail.setCards(cards);
  }

  private loadDestaquesSync() {
    const filas = Api.getCachedDestaquesSync();
    if (filas.length === 0) {
      this.dynamicRails.forEach((r) => r.getElement().remove());
      this.dynamicRails = [];
      return;
    }

    if (this.dynamicRails.length > 0 && this.dynamicRails.length === filas.length) {
      return;
    }

    this.dynamicRails.forEach((r) => r.getElement().remove());
    this.dynamicRails = [];

    filas.forEach((f) => {
      if (f.itens.length === 0) return;
      const rail = new Rail(f.titulo, false);
      rail.setCards(this.mapCards(f.itens));
      this.scrollContainer.appendChild(rail.getElement());
      this.dynamicRails.push(rail);
    });
  }

  private mapCards(items: VODItem[]): CardModel[] {
    return items.map((item) => ({
      id: `destaque_${item.id}`,
      title: item.title,
      subtitle: item.year ? `${item.year} · ${item.isSeries ? 'Série' : 'Filme'}` : (item.isSeries ? 'Série' : 'Filme'),
      image: item.poster,
      badge: item.year || (item.isSeries ? 'SÉRIE' : '4K'),
      badgeColor: item.isSeries ? '#7aa2ff' : '#4fe3d0',
      onClick: () => {
        State.setScreen('ficha', { vod: item });
      },
      onFocus: () => {
        this.heroBanner.update(item);
      },
    }));
  }
}
