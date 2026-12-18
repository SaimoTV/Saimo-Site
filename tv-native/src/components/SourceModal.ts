/**
 * Diálogo "Escolher Fonte" (Source Selector Modal).
 * Lista as fontes como "Fonte N" e a qualidade: o servidor e o endereço nunca aparecem.
 */

import { ChannelVariant } from '../core/Api';
import { SpatialNav } from '../core/SpatialNav';
import { marcarFechamentoDePainel } from './Escolha';

export interface SourceModalOption {
  url?: string;
  quality?: string;
  label?: string;
  detail?: string;
  badge?: string;
}

export class SourceModal {
  private element: HTMLElement;
  private listEl: HTMLElement;
  private titleEl: HTMLElement;
  private onSelectVariant?: (index: number) => void;

  constructor() {
    this.element = document.createElement('div');
    this.element.className = 'tv-modal-overlay hidden';
    this.element.id = 'tv-source-modal';

    this.element.innerHTML = `
      <div class="tv-modal-content tv-fontes">
        <div class="tv-modal-title" id="source-modal-title">Fontes</div>
        <div class="tv-fontes-dica">Troque de fonte se o vídeo travar ou a imagem estiver ruim.</div>
        <div class="tv-fontes-lista" id="source-modal-list"></div>
      </div>
    `;

    this.titleEl = this.element.querySelector('#source-modal-title')!;
    this.listEl = this.element.querySelector('#source-modal-list')!;
  }

  getElement(): HTMLElement {
    return this.element;
  }

  open(
    title: string,
    variants: (ChannelVariant | SourceModalOption | string)[],
    currentIndex = 0,
    onSelect: (index: number) => void
  ) {
    this.onSelectVariant = onSelect;
    this.titleEl.textContent = 'Fontes';
    void title;
    this.listEl.innerHTML = '';

    if (!variants || variants.length === 0) {
      const emptyMsg = document.createElement('div');
      emptyMsg.className = 'tv-fontes-dica';
      emptyMsg.textContent = 'Nenhuma fonte extra cadastrada no momento.';
      this.listEl.appendChild(emptyMsg);
    } else {
      variants.forEach((v, idx) => {
        const isString = typeof v === 'string';
        const opt = !isString ? (v as SourceModalOption) : null;
        const primaryLabel = opt?.label || `Fonte ${idx + 1}`;
        // Fonte de filme sem resolução conhecida fica sem selo (antes todas diziam "HD").
        const badgeText = opt ? (opt.badge || opt.quality || '') : 'HD';
        const detailText = opt?.detail || '';

        const btn = document.createElement('div');
        const isActive = (idx === currentIndex);
        btn.className = `tv-btn nav-focusable tv-fonte ${isActive ? 'primary' : ''}`;
        btn.setAttribute('data-nav', 'true');

        const safeLabel = String(primaryLabel).replace(/</g, '&lt;');
        const safeBadge = String(badgeText).replace(/</g, '&lt;');
        const safeDetail = detailText ? String(detailText).replace(/</g, '&lt;') : '';

        btn.innerHTML = `
          <span class="tv-fonte-nome">${safeLabel}</span>
          ${safeDetail ? `<span class="tv-fonte-detalhe">${safeDetail}</span>` : ''}
          ${safeBadge ? `<span class="tv-fonte-selo">${safeBadge}</span>` : ''}
          ${isActive ? '<span class="tv-fonte-uso">em uso</span>' : ''}
        `;

        btn.addEventListener('click', () => {
          this.close();
          this.onSelectVariant?.(idx);
        });

        this.listEl.appendChild(btn);
      });
    }

    this.element.classList.remove('hidden');
    SpatialNav.pausado = false;
    SpatialNav.setTrap(this.element);

    const first = this.listEl.querySelector<HTMLElement>('.tv-btn');
    if (first) SpatialNav.focus(first);
  }

  close() {
    if (this.isOpen()) marcarFechamentoDePainel();
    this.element.classList.add('hidden');
    SpatialNav.setTrap(null);
    if (document.querySelector('.tv-painel-canais:not(.hidden)')) {
      SpatialNav.limpar();
      SpatialNav.pausado = true;
    }
  }

  isOpen(): boolean {
    return !this.element.classList.contains('hidden');
  }
}
