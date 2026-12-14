/**
 * Cartão do Programa no Ar (Zap HUD Banner).
 * Mostra número, logo, canal, qualidade, botão de fontes, programa atual e tempo restante.
 */

import { Channel, Api } from '../core/Api';

export class ZapHUD {
  private element: HTMLElement;
  private logoEl: HTMLImageElement;
  private channelNumEl: HTMLElement;
  private channelNameEl: HTMLElement;
  private qualityEl: HTMLElement;
  private sourcesBadgeEl: HTMLElement;
  private currentProgramEl: HTMLElement;
  private currentTimingEl: HTMLElement;
  private progressBarEl: HTMLElement;
  private nextProgramEl: HTMLElement;
  private hideTimer: ReturnType<typeof setTimeout> | undefined;
  private onOpenSources?: () => void;

  constructor() {
    this.element = document.createElement('div');
    this.element.className = 'tv-zap-hud hidden';
    this.element.id = 'tv-zap-hud';

    this.element.innerHTML = `
      <img class="tv-zap-logo" id="zap-logo" src="" alt="" />
      <div class="tv-zap-info">
        <div class="tv-zap-channel-line" style="display:flex; align-items:center; gap:12px;">
          <span id="zap-num">1</span>
          <span id="zap-name">Canal</span>
          <span id="zap-quality" style="font-size:14px; background:rgba(0,227,255,0.2); padding:2px 8px; border-radius:4px; font-weight:700;">FHD</span>
          <div id="zap-sources-badge" style="font-size:13px; background:#162032; border:1px solid rgba(0,227,255,0.5); color:#00e3ff; padding:2px 10px; border-radius:10px; font-weight:600; display:none;">
            <span>Fonte 1</span>
          </div>
        </div>
        <div class="tv-zap-current-program" id="zap-cur-prog">Sem programação</div>
        <div class="tv-zap-next-line">
          <span id="zap-timing">--:--</span>
          <span id="zap-next-prog">A seguir: --</span>
        </div>
        <div class="tv-zap-progress-container">
          <div class="tv-zap-progress-bar" id="zap-prog-bar" style="width: 0%;"></div>
        </div>
        <div id="zap-dica" style="font-size:18px; color:rgba(255,255,255,0.6); margin-top:10px;">esquerda canais · cima/baixo troca</div>
      </div>
    `;

    this.logoEl = this.element.querySelector('#zap-logo')!;
    this.channelNumEl = this.element.querySelector('#zap-num')!;
    this.channelNameEl = this.element.querySelector('#zap-name')!;
    this.qualityEl = this.element.querySelector('#zap-quality')!;
    this.sourcesBadgeEl = this.element.querySelector('#zap-sources-badge')!;
    this.currentProgramEl = this.element.querySelector('#zap-cur-prog')!;
    this.currentTimingEl = this.element.querySelector('#zap-timing')!;
    this.progressBarEl = this.element.querySelector('#zap-prog-bar')!;
    this.nextProgramEl = this.element.querySelector('#zap-next-prog')!;

    this.sourcesBadgeEl.addEventListener('click', (e) => {
      e.stopPropagation();
      this.onOpenSources?.();
    });
  }

  getElement(): HTMLElement {
    return this.element;
  }

  setOnOpenSources(cb: () => void) {
    this.onOpenSources = cb;
  }

  show(channel: Channel, variantIndex = 0) {
    this.channelNumEl.textContent = String(channel.number);
    this.channelNameEl.textContent = channel.name;

    if (channel.logo) {
      this.logoEl.src = channel.logo;
      this.logoEl.style.display = 'block';
    } else {
      this.logoEl.style.display = 'none';
    }

    const currentVariant = channel.variants[variantIndex] || channel.variants[0];
    this.qualityEl.textContent = currentVariant?.quality || 'FHD';

    const totalVariants = channel.variants?.length || 1;
    const dica = this.element.querySelector('#zap-dica') as HTMLElement;
    dica.textContent = totalVariants > 1
      ? 'direita escolhe a fonte · esquerda canais · cima/baixo troca'
      : 'esquerda canais · cima/baixo troca';
    if (totalVariants > 1) {
      this.sourcesBadgeEl.innerHTML = `<span>Fonte ${variantIndex + 1}/${totalVariants}</span>`;
      this.sourcesBadgeEl.style.display = 'block';
    } else {
      this.sourcesBadgeEl.style.display = 'none';
    }

    const epg = Api.getNowNext(channel.name);
    if (epg.current) {
      this.currentProgramEl.textContent = epg.current.title;
      const startStr = epg.current.start.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
      const stopStr = epg.current.stop.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
      this.currentTimingEl.textContent = `${startStr} – ${stopStr} · faltam ${epg.current.remainingMin} min`;
      this.progressBarEl.style.width = `${Math.round(epg.current.progress * 100)}%`;
    } else {
      this.currentProgramEl.textContent = 'Transmissão ao Vivo';
      this.currentTimingEl.textContent = 'Programação ao vivo';
      this.progressBarEl.style.width = '100%';
    }

    if (epg.next) {
      const nextStartStr = epg.next.start.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
      this.nextProgramEl.textContent = `·  A seguir: ${epg.next.title} (${nextStartStr})`;
      this.nextProgramEl.style.display = 'inline';
    } else {
      this.nextProgramEl.style.display = 'none';
    }

    this.element.classList.remove('hidden');

    clearTimeout(this.hideTimer);
    this.hideTimer = setTimeout(() => {
      this.hide();
    }, 5500);
  }

  /** Mensagem no lugar do programa (canal fora do ar, trocando de fonte). */
  aviso(texto: string, segundos = 8) {
    this.currentProgramEl.textContent = texto;
    this.element.classList.remove('hidden');
    clearTimeout(this.hideTimer);
    this.hideTimer = setTimeout(() => this.hide(), segundos * 1000);
  }

  hide() {
    this.element.classList.add('hidden');
    clearTimeout(this.hideTimer);
  }
}
