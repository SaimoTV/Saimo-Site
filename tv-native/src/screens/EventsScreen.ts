/** Eventos: jogos com canal nosso, em cartões, e o cabeçalho seguindo o foco. */

import { State } from '../core/State';
import { Api, SportsEvent } from '../core/Api';
import { SpatialNav } from '../core/SpatialNav';
import { HeroBanner } from '../components/HeroBanner';
import { Rail, CardModel } from '../components/Rail';
import { horaBr } from '../../../src/utils/horaBrasilia';
import {
  aplicarFiltro, campeonatosDos, escolherEsporte, esportesDos, filtroEventos,
} from '../../../src/utils/filtroEventos';

const campos = (j: SportsEvent) => ({ liga: j.league || '', casa: j.homeTeam || '', fora: j.awayTeam || '' });

export class EventsScreen {
  private element: HTMLElement;
  private fileiras: HTMLElement;
  private hero = new HeroBanner();

  constructor() {
    this.element = document.createElement('div');
    this.element.className = 'tv-screen tv-events-screen hidden';
    this.element.id = 'screen-events';
    const rolagem = document.createElement('div');
    rolagem.className = 'tv-screen-scroll tv-scroll-v com-hero';
    this.element.appendChild(this.hero.getElement());
    this.fileiras = document.createElement('div');
    rolagem.appendChild(this.fileiras);
    this.element.appendChild(rolagem);
  }

  getElement(): HTMLElement {
    return this.element;
  }

  private jogos: SportsEvent[] = [];

  async enter() {
    this.element.classList.remove('hidden');
    this.hero.setDefault('Eventos', 'Carregando...', '');
    const jogos = await Api.fetchSportsEvents();
    if (State.currentScreen !== 'events') return;
    this.jogos = jogos;
    this.montar();
    SpatialNav.focus(this.fileiras.querySelector<HTMLElement>('.tv-card'));
  }

  /** Jogos (já filtrados) e, embaixo, as fileiras de filtro por esporte e por campeonato. */
  private montar(focarFiltro?: string) {
    this.fileiras.innerHTML = '';
    if (!this.jogos.length) {
      this.hero.setDefault('Eventos', 'Nenhum jogo agora.', '');
      return;
    }
    const filtrados = aplicarFiltro(this.jogos, campos);
    if (!filtrados.length) this.hero.setDefault('Eventos', 'Nenhum jogo neste filtro.', 'Escolha outro esporte ou campeonato embaixo.');
    this.fileira('Ao vivo agora', filtrados.filter((j) => j.isLive));
    this.fileira('Começa em breve', filtrados.filter((j) => !j.isLive));
    this.filtros();
    if (focarFiltro) SpatialNav.focus(this.fileiras.querySelector<HTMLElement>(`[data-filtro="${focarFiltro}"] .tv-card`) || this.fileiras.querySelector<HTMLElement>('.tv-card'));
  }

  private filtros() {
    const chip = (id: string, titulo: string, marcado: boolean, acao: () => void, faixa: string): CardModel => ({
      id,
      title: titulo,
      subtitle: marcado ? 'Selecionado' : 'OK filtra',
      badge: marcado ? '✓' : undefined,
      badgeColor: '#00e3ff',
      onFocus: () => this.hero.setDefault('Filtrar eventos', titulo, 'OK escolhe · "Todos" limpa o filtro'),
      onClick: () => { acao(); this.montar(faixa); },
    });
    const esportes = esportesDos(this.jogos, campos);
    if (esportes.length > 1 || filtroEventos.esporte) {
      const r = new Rail('Filtrar por esporte', true);
      r.setCards([
        chip('esp_todos', 'Todos', !filtroEventos.esporte, () => escolherEsporte(null), 'esporte'),
        ...esportes.map(([e, n]) => chip(`esp_${e}`, `${e} (${n})`, filtroEventos.esporte === e, () => escolherEsporte(e), 'esporte')),
      ]);
      r.getElement().setAttribute('data-filtro', 'esporte');
      this.fileiras.appendChild(r.getElement());
    }
    const camps = campeonatosDos(this.jogos, campos);
    if (camps.length > 1 || filtroEventos.campeonato) {
      const r = new Rail('Filtrar por campeonato', true);
      r.setCards([
        chip('camp_todos', 'Todos', !filtroEventos.campeonato, () => { filtroEventos.campeonato = null; }, 'campeonato'),
        ...camps.map(([c, n]) => chip(`camp_${c}`, `${c} (${n})`, filtroEventos.campeonato === c, () => { filtroEventos.campeonato = c; }, 'campeonato')),
      ]);
      r.getElement().setAttribute('data-filtro', 'campeonato');
      this.fileiras.appendChild(r.getElement());
    }
  }

  leave() {
    this.element.classList.add('hidden');
  }

  private fileira(titulo: string, jogos: SportsEvent[]) {
    if (!jogos.length) return;
    const hora = (j: SportsEvent) => horaBr(new Date(j.startTime).getTime());
    const r = new Rail(titulo, true);
    r.setCards(jogos.map((j): CardModel => ({
      id: j.id,
      title: `${j.homeTeam} x ${j.awayTeam}`,
      subtitle: `${j.channelName || 'Sem canal'}  ·  ${j.league}`,
      image: j.homeShield,
      image2: j.awayShield,
      badge: j.isLive ? 'AO VIVO' : hora(j),
      onFocus: () => this.hero.setDefault(`${j.homeTeam} x ${j.awayTeam}`, `${j.league}  ·  ${hora(j)}`, j.channelName ? `No canal ${j.channelName}  ·  OK assiste` : 'Sem canal na lista'),
      onClick: () => {
        const canal = State.channels.find((c) => c.name === j.channelName);
        if (canal) State.setScreen('live', { channel: canal });
      },
    })));
    this.fileiras.appendChild(r.getElement());
  }
}
