/**
 * Interface Sobreposta do Player VOD (Player OSD).
 * Barra de progresso com seek, seleção de faixas de áudio, legendas e carrossel de episódios.
 */

import { SpatialNav } from '../core/SpatialNav';
import { icone } from './Icones';
import { marcarFechamentoDePainel } from './Escolha';

export class PlayerOSD {
  private element: HTMLElement;
  private titleEl: HTMLElement;
  private epEl: HTMLElement;
  private bolhaEl: HTMLElement;
  private menuEl: HTMLElement;
  private sourceTagEl: HTMLElement;
  private currentTimeEl: HTMLElement;
  private durationEl: HTMLElement;
  private seekbarEl: HTMLElement;
  private seekbarFillEl: HTMLElement;
  private buttonsContainer: HTMLElement;
  private episodesDrawerEl: HTMLElement;
  private hideTimer: ReturnType<typeof setTimeout> | undefined;

  private onSeekAction?: (deltaSec: number) => void;
  private onInicioAction?: () => void;
  private onTogglePlayAction?: () => void;
  private onSelectAudioAction?: () => void;
  private onSelectSubtitleAction?: () => void;
  private onOpenSourcesAction?: () => void;
  private onSelectEpisodeAction?: (epIndex: number) => void;
  private onTelaAction?: () => void;
  private onVelocidadeAction?: () => void;
  private onBrilhoAction?: () => void;
  private onEpisodiosAction?: () => void;
  private onProximoAction?: () => void;
  /** Série: ganha os botões Episódios e Próximo. */
  private serie = false;

  constructor(callbacks: {
    onSeek: (deltaSec: number) => void;
    onInicio?: () => void;
    onTogglePlay: () => void;
    onSelectAudio: () => void;
    onSelectSubtitle: () => void;
    onOpenSources: () => void;
    onSelectEpisode?: (epIndex: number) => void;
    onTela?: () => void;
    onVelocidade?: () => void;
    onBrilho?: () => void;
    onEpisodios?: () => void;
    onProximo?: () => void;
  }) {
    this.onTelaAction = callbacks.onTela;
    this.onVelocidadeAction = callbacks.onVelocidade;
    this.onBrilhoAction = callbacks.onBrilho;
    this.onEpisodiosAction = callbacks.onEpisodios;
    this.onProximoAction = callbacks.onProximo;
    this.onSeekAction = callbacks.onSeek;
    this.onInicioAction = callbacks.onInicio;
    this.onTogglePlayAction = callbacks.onTogglePlay;
    this.onSelectAudioAction = callbacks.onSelectAudio;
    this.onSelectSubtitleAction = callbacks.onSelectSubtitle;
    this.onOpenSourcesAction = callbacks.onOpenSources;
    this.onSelectEpisodeAction = callbacks.onSelectEpisode;

    this.element = document.createElement('div');
    this.element.className = 'tv-player-osd hidden';
    this.element.id = 'tv-player-osd';

    // Em cima, o que está tocando; embaixo, a barra e os controles em três
    // grupos (o episódio à esquerda, o transporte no meio, os ajustes à direita).
    this.element.innerHTML = `
      <div class="tv-osd-topo">
        <div class="tv-osd-title" id="osd-title">Filme</div>
        <div class="tv-osd-linha2"><span class="tv-osd-ep" id="osd-ep"></span><span class="tv-osd-source-tag" id="osd-source-tag"></span></div>
      </div>
      <div class="tv-osd-base">
        <div class="tv-osd-progress-line">
          <span class="tv-osd-time" id="osd-cur-time">00:00</span>
          <div class="tv-osd-seekbar nav-focusable" id="osd-seekbar" data-nav="true" data-nav-up="none" data-nav-down="osd-btn-play" data-nav-left="none" data-nav-right="none" role="slider" aria-label="Barra de progresso">
            <div class="tv-osd-seekbar-fill" id="osd-seek-fill" style="width: 0%;"><span class="tv-osd-bolha" id="osd-bolha">00:00</span></div>
          </div>
          <span class="tv-osd-time tv-osd-time-fim" id="osd-duration">00:00</span>
        </div>
        <div class="tv-osd-buttons" id="osd-buttons"></div>
        <div class="tv-osd-menu hidden" id="osd-menu"></div>
        <div id="osd-episodes-drawer" style="display:none; margin-top:14px; overflow-x:hidden;"></div>
      </div>
    `;

    this.titleEl = this.element.querySelector('#osd-title')!;
    this.epEl = this.element.querySelector('#osd-ep')!;
    this.bolhaEl = this.element.querySelector('#osd-bolha')!;
    this.menuEl = this.element.querySelector('#osd-menu')!;
    this.sourceTagEl = this.element.querySelector('#osd-source-tag')!;
    this.currentTimeEl = this.element.querySelector('#osd-cur-time')!;
    this.durationEl = this.element.querySelector('#osd-duration')!;
    this.seekbarEl = this.element.querySelector('#osd-seekbar')!;
    this.seekbarFillEl = this.element.querySelector('#osd-seek-fill')!;
    this.buttonsContainer = this.element.querySelector('#osd-buttons')!;
    this.episodesDrawerEl = this.element.querySelector('#osd-episodes-drawer')!;

    this.seekbarEl.addEventListener('click', () => this.onTogglePlayAction?.());

    this.renderButtons();
  }

  getElement(): HTMLElement {
    return this.element;
  }

  getSeekbar(): HTMLElement {
    return this.seekbarEl;
  }

  getButtons(): HTMLElement[] {
    return Array.from(this.buttonsContainer.querySelectorAll<HTMLElement>('.tv-osd-btn:not(.recolhido)'));
  }

  /** Qual lado está com os saltos maiores à mostra ('rew', 'fwd' ou nenhum). */
  private saltosAbertos: 'rew' | 'fwd' | null = null;

  private abrirSaltos(lado: 'rew' | 'fwd' | null) {
    if (this.saltosAbertos === lado) return;
    this.saltosAbertos = lado;
    this.buttonsContainer.querySelectorAll<HTMLElement>('.tv-osd-btn.menor').forEach((b) => {
      b.classList.toggle('recolhido', b.getAttribute('data-lado') !== lado);
    });
  }

  focusSeekbar() {
    this.abrirSaltos(null);
    SpatialNav.focus(this.seekbarEl, false);
  }

  focusFirstButton() {
    // Da barra, o foco desce para o botão do meio (pausar), não para o da ponta.
    const first = this.buttonsContainer.querySelector<HTMLElement>('#osd-btn-play') || this.buttonsContainer.querySelector<HTMLElement>('.tv-osd-btn');
    if (first) SpatialNav.focus(first, false);
  }

  isSeekbarFocused(): boolean {
    return SpatialNav.getCurrent() === this.seekbarEl;
  }

  isButtonFocused(): boolean {
    const cur = SpatialNav.getCurrent();
    return !!cur && this.buttonsContainer.contains(cur);
  }

  isFocusedWithin(): boolean {
    const cur = SpatialNav.getCurrent();
    return !!cur && this.element.contains(cur);
  }

  private jogando = true;

  /** Série: mostra Episódios e Próximo; filme: esconde. */
  setSerie(serie: boolean) {
    if (this.serie === serie) return;
    this.serie = serie;
    this.renderButtons();
  }

  /** O primeiro botão vira Reproduzir quando está pausado. */
  setPlaying(jogando: boolean) {
    this.jogando = jogando;
    const b = this.buttonsContainer.querySelector<HTMLElement>('#osd-btn-play');
    if (b) b.innerHTML = this.miolo(this.jogando ? 'pause' : 'play', this.jogando ? 'Pausar' : 'Reproduzir');
  }

  /** Um botão: o círculo com o ícone e o nome embaixo. */
  private miolo(nomeDoIcone: string, rotulo: string): string {
    return `<span class="tv-osd-bola">${icone(nomeDoIcone)}</span><span class="tv-osd-rotulo">${rotulo}</span>`;
  }

  private renderButtons() {
    this.buttonsContainer.innerHTML = '';

    type Botao = { id: string; icone: string; rotulo: string; action: () => void; principal?: boolean; menor?: boolean; lado?: 'rew' | 'fwd' };
    const esquerda: Botao[] = [
      { id: 'osd-btn-inicio', icone: 'inicio', rotulo: 'Do início', action: () => this.onInicioAction?.() },
    ];
    if (this.serie) {
      esquerda.push({ id: 'osd-btn-eps', icone: 'episodes', rotulo: 'Episódios', action: () => this.onEpisodiosAction?.() });
      esquerda.push({ id: 'osd-btn-next', icone: 'next', rotulo: 'Próximo', action: () => this.onProximoAction?.() });
    }
    const meio: Botao[] = [
      // À vista só −10 s e +10 s. O OK num deles salta e abre ao lado os saltos
      // maiores (30 s, 1 min, 5 min), que se recolhem quando o foco sai dali.
      { id: 'osd-btn-rew300', icone: 'rew', rotulo: '−5 min', action: () => this.onSeekAction?.(-300), menor: true, lado: 'rew' },
      { id: 'osd-btn-rew60', icone: 'rew', rotulo: '−1 min', action: () => this.onSeekAction?.(-60), menor: true, lado: 'rew' },
      { id: 'osd-btn-rew30', icone: 'rew', rotulo: '−30 s', action: () => this.onSeekAction?.(-30), menor: true, lado: 'rew' },
      { id: 'osd-btn-rew', icone: 'rew', rotulo: '−10 s', action: () => { this.onSeekAction?.(-10); this.abrirSaltos('rew'); }, lado: 'rew' },
      { id: 'osd-btn-play', icone: this.jogando ? 'pause' : 'play', rotulo: this.jogando ? 'Pausar' : 'Reproduzir', action: () => this.onTogglePlayAction?.(), principal: true },
      { id: 'osd-btn-fwd', icone: 'ff', rotulo: '+10 s', action: () => { this.onSeekAction?.(10); this.abrirSaltos('fwd'); }, lado: 'fwd' },
      { id: 'osd-btn-fwd30', icone: 'ff', rotulo: '+30 s', action: () => this.onSeekAction?.(30), menor: true, lado: 'fwd' },
      { id: 'osd-btn-fwd60', icone: 'ff', rotulo: '+1 min', action: () => this.onSeekAction?.(60), menor: true, lado: 'fwd' },
      { id: 'osd-btn-fwd300', icone: 'ff', rotulo: '+5 min', action: () => this.onSeekAction?.(300), menor: true, lado: 'fwd' },
    ];
    const direita: Botao[] = [
      { id: 'osd-btn-sub', icone: 'subs', rotulo: 'Legendas', action: () => this.onSelectSubtitleAction?.() },
      { id: 'osd-btn-audio', icone: 'audio', rotulo: 'Áudio', action: () => this.onSelectAudioAction?.() },
      // O que se mexe pouco fica guardado na engrenagem.
      { id: 'osd-btn-mais', icone: 'settings', rotulo: 'Ajustes', action: () => this.abrirMenu() },
    ];

    const grupos: [string, Botao[]][] = [['esq', esquerda], ['meio', meio], ['dir', direita]];
    const total = esquerda.length + meio.length + direita.length;
    let idx = 0;
    grupos.forEach(([nome, lista]) => {
      const grupo = document.createElement('div');
      grupo.className = `tv-osd-grupo ${nome}`;
      lista.forEach((b) => {
        const btn = document.createElement('div');
        btn.className = `nav-focusable tv-osd-btn${b.principal ? ' principal' : ''}${b.menor ? ' menor' : ''}`;
        btn.setAttribute('data-nav', 'true');
        btn.setAttribute('data-nav-up', 'osd-seekbar');
        btn.setAttribute('data-nav-down', 'none');
        if (idx === 0) btn.setAttribute('data-nav-left', 'none');
        if (idx === total - 1) btn.setAttribute('data-nav-right', 'none');
        btn.id = b.id;
        btn.innerHTML = this.miolo(b.icone, b.rotulo);
        btn.addEventListener('click', b.action);
        if (b.lado) btn.setAttribute('data-lado', b.lado);
        if (b.menor && b.lado !== this.saltosAbertos) btn.classList.add('recolhido');
        // O foco saiu daquele lado: os saltos maiores se recolhem.
        btn.addEventListener('nav-focus', () => { if (b.lado !== this.saltosAbertos) this.abrirSaltos(null); });
        grupo.appendChild(btn);
        idx++;
      });
      this.buttonsContainer.appendChild(grupo);
    });
  }

  /*
   * Menu da engrenagem: abre para cima, sobre o botão. Cima/baixo escolhem,
   * OK abre a opção, Voltar fecha. Enquanto está aberto os controles não somem.
   */
  private abrirMenu() {
    const opcoes: { id: string; icone: string; rotulo: string; action: () => void }[] = [
      { id: 'osd-btn-vel', icone: 'speed', rotulo: 'Velocidade', action: () => this.onVelocidadeAction?.() },
      { id: 'osd-btn-tela', icone: 'tela', rotulo: 'Formato da tela', action: () => this.onTelaAction?.() },
      { id: 'osd-btn-brilho', icone: 'brilho', rotulo: 'Brilho', action: () => this.onBrilhoAction?.() },
      { id: 'osd-btn-src', icone: 'autorenew', rotulo: 'Trocar de fonte', action: () => this.onOpenSourcesAction?.() },
    ];
    this.menuEl.innerHTML = '';
    opcoes.forEach((o) => {
      const item = document.createElement('div');
      item.className = 'nav-focusable tv-osd-menu-item';
      item.setAttribute('data-nav', 'true');
      item.id = o.id;
      item.innerHTML = `${icone(o.icone)}<span>${o.rotulo}</span>`;
      item.addEventListener('click', () => { this.fecharMenu(); o.action(); });
      this.menuEl.appendChild(item);
    });
    clearTimeout(this.hideTimer);
    this.menuEl.classList.remove('hidden');
    SpatialNav.setTrap(this.menuEl);
    SpatialNav.focus(this.menuEl.firstElementChild as HTMLElement, false);
  }

  menuAberto(): boolean {
    return !this.menuEl.classList.contains('hidden');
  }

  fecharMenu() {
    if (!this.menuAberto()) return;
    // O OK que escolheu a opção não pode valer também como clique no player.
    marcarFechamentoDePainel();
    this.menuEl.classList.add('hidden');
    SpatialNav.setTrap(null);
    const engrenagem = this.buttonsContainer.querySelector<HTMLElement>('#osd-btn-mais');
    if (engrenagem && this.isVisible()) SpatialNav.focus(engrenagem, false);
    this.show();
  }

  setInfo(title: string, sourceLabel: string) {
    // "Série - T1E2" vira o nome em destaque e o episódio na linha de baixo.
    const m = /^(.*) - T(\d+)E(\d+)$/.exec(title);
    this.titleEl.textContent = m ? m[1] : title;
    this.epEl.textContent = m ? `T${m[2]} · E${m[3]}` : '';
    this.sourceTagEl.textContent = sourceLabel;
  }

  updateProgress(currentSec: number, durationSec: number) {
    this.currentTimeEl.textContent = this.formatTime(currentSec);
    this.bolhaEl.textContent = this.currentTimeEl.textContent;
    this.durationEl.textContent = this.formatTime(durationSec);

    const percent = durationSec > 0 ? Math.min(100, (currentSec / durationSec) * 100) : 0;
    this.seekbarFillEl.style.width = `${percent}%`;
  }

  private formatTime(sec: number): string {
    const s = Math.floor(sec || 0);
    const m = Math.floor(s / 60);
    const h = Math.floor(m / 60);
    const remainM = m % 60;
    const remainS = s % 60;

    if (h > 0) {
      return `${h}:${String(remainM).padStart(2, '0')}:${String(remainS).padStart(2, '0')}`;
    }
    return `${String(remainM).padStart(2, '0')}:${String(remainS).padStart(2, '0')}`;
  }

  show() {
    this.element.classList.remove('hidden');
    clearTimeout(this.hideTimer);
    if (this.menuAberto()) return;
    this.hideTimer = setTimeout(() => {
      this.hide();
    }, 5000);
  }

  hide() {
    if (this.menuAberto()) { this.menuEl.classList.add('hidden'); SpatialNav.setTrap(null); }
    this.element.classList.add('hidden');
    this.abrirSaltos(null);
    if (this.isFocusedWithin()) {
      SpatialNav.limpar();
    }
  }

  isVisible(): boolean {
    return !this.element.classList.contains('hidden');
  }
}
