/**
 * Trilho Horizontal de Alta Fluidez (Smart TV Rail Component).
 * Desenhado para rolagem de 60 FPS com aceleração de GPU e retenção de foco.
 */

import type { Json } from '../core/json';


export interface CardModel {
  id: string;
  title: string;
  subtitle?: string;
  image?: string;
  /** Segundo escudo: o cartão vira "casa x fora". */
  image2?: string;
  progressPercent?: number;
  badge?: string;
  badgeColor?: string;
  onClick: () => void;
  onFocus?: () => void;
  onRemove?: () => void;
  /** Já assistido (✓) e como marcar/desmarcar: botão verde ou amarelo do controle, ou a tecla M. */
  marcado?: boolean;
  onMarcar?: () => void;
  extraData?: Json;
}

/** Texto vindo de lista/catálogo vai para o HTML sem poder abrir tags. */
function esc(t: unknown): string {
  return String(t ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]!));
}

/** Sem imagem (ou imagem que não carregou): a inicial do nome no lugar. */
const AO_FALHAR = "this.style.display='none';var p=this.parentNode.querySelector('.tv-card-placeholder');if(p)p.style.display='flex'";

export class Rail {
  private element: HTMLElement;
  private titleEl: HTMLElement;
  private countEl: HTMLElement;
  private itemsContainer: HTMLElement;
  private isWide = false;

  constructor(title: string, isWide = false) {
    this.isWide = isWide;
    this.element = document.createElement('div');
    this.element.className = 'tv-rail';

    this.element.innerHTML = `
      <div class="tv-rail-header">
        <span class="tv-rail-title">${title}</span>
        <span class="tv-rail-count"></span>
      </div>
      <div class="tv-rail-items tv-scroll-h"></div>
    `;

    this.titleEl = this.element.querySelector('.tv-rail-title')!;
    this.countEl = this.element.querySelector('.tv-rail-count')!;
    this.itemsContainer = this.element.querySelector('.tv-rail-items')!;
  }

  getElement(): HTMLElement {
    return this.element;
  }

  /*
   * Cartões e fileiras por demanda. Uma tela com 40 fileiras de 24 cartões
   * criava 960 cartões de uma vez e a TV ficava parada até acabar.
   *
   * Com `aosPoucos`:
   * - a fileira cria só os primeiros cartões (os que cabem na tela, com folga)
   *   e os seguintes conforme o foco anda para a direita;
   * - só as primeiras fileiras de cada montagem nascem com cartões; as de baixo
   *   ficam vazias ("dormindo") e acordam quando o foco chega a duas fileiras
   *   de distância. Quem tem o foco sempre tem as vizinhas prontas.
   */
  private static readonly NA_HORA = 8;
  private static readonly FILEIRAS_NA_HORA = 4;
  private static readonly VIZINHAS = 2;
  private static porElemento = new WeakMap<HTMLElement, Rail>();
  private static nesteLote = 0;
  private static loteMarcado = false;
  private pendentes: CardModel[] = [];
  private criados = 0;
  private dormindo = false;

  /** Garante os cartões até a posição `ate` (sem passar do fim da fileira). */
  private completarAte(ate: number) {
    const fim = Math.min(this.pendentes.length, ate);
    if (fim <= this.criados) return;
    const pedaco = document.createDocumentFragment();
    for (let i = this.criados; i < fim; i++) pedaco.appendChild(this.criarCartao(this.pendentes[i], i));
    this.criados = fim;
    this.itemsContainer.appendChild(pedaco);
  }

  private acordar() {
    if (!this.dormindo) return;
    this.dormindo = false;
    this.completarAte(Rail.NA_HORA);
  }

  /** Acorda as fileiras vizinhas (acima e abaixo) da que recebeu o foco. */
  private acordarVizinhas() {
    for (const lado of ['nextElementSibling', 'previousElementSibling'] as const) {
      let el = this.element[lado] as HTMLElement | null;
      let vistas = 0;
      while (el && vistas < Rail.VIZINHAS) {
        const rail = Rail.porElemento.get(el);
        if (rail) { rail.acordar(); vistas++; }
        el = el[lado] as HTMLElement | null;
      }
    }
  }

  /**
   * `aosPoucos`: só para telas de muitas fileiras (Início, On Demand). Quem
   * mexe nos cartões logo depois de montar (a ficha liga as setas de cada um)
   * precisa de todos na hora, que é o padrão.
   */
  setCards(cards: CardModel[], aosPoucos = false) {
    this.itemsContainer.innerHTML = '';
    this.pendentes = cards;
    this.criados = 0;
    this.dormindo = false;
    if (!aosPoucos) { this.completarAte(cards.length); return; }
    Rail.porElemento.set(this.element, this);
    // As primeiras fileiras montadas nesta passada são as do alto da tela.
    if (!Rail.loteMarcado) {
      Rail.loteMarcado = true;
      setTimeout(() => { Rail.loteMarcado = false; Rail.nesteLote = 0; }, 0);
    }
    if (Rail.nesteLote++ < Rail.FILEIRAS_NA_HORA) { this.completarAte(Rail.NA_HORA); return; }
    this.dormindo = true;
    Rail.dormentes.push(this);
    if (!Rail.conferenciaMarcada) {
      Rail.conferenciaMarcada = true;
      setTimeout(Rail.acordarAsDaTela, 0);
    }
  }

  private static dormentes: Rail[] = [];
  private static conferenciaMarcada = false;

  /**
   * Rede de segurança da contagem acima: com tudo no lugar, qualquer fileira
   * dormindo que esteja na tela (ou a menos de meia tela abaixo) acorda, seja
   * qual for a ordem em que a tela foi montada.
   */
  private static acordarAsDaTela() {
    Rail.conferenciaMarcada = false;
    const limite = (window.innerHeight || 1080) * 1.5;
    const restam: Rail[] = [];
    for (const rail of Rail.dormentes) {
      if (!rail.dormindo) continue;
      const el = rail.element;
      if (document.body.contains(el) && el.offsetParent !== null && el.getBoundingClientRect().top < limite) rail.acordar();
      else if (document.body.contains(el)) restam.push(rail);
    }
    Rail.dormentes = restam;
  }

  private criarCartao(card: CardModel, idx: number): HTMLElement {
      const cardEl = document.createElement('div');
      cardEl.className = `tv-card nav-focusable ${this.isWide ? 'wide' : ''}`;
      cardEl.setAttribute('data-nav', 'true');
      cardEl.id = `card-${card.id}`;

      // Conteúdo do Card
      let innerHtml: string;
      if (this.isWide) {
        innerHtml = `
          <div class="tv-card-wide-inner">
            ${card.badge ? `<span class="tv-selo">${card.badge}</span>` : ''}
            ${card.image ? `<img class="tv-card-img ${card.image2 ? 'par' : ''}" src="${esc(card.image)}" onerror="${AO_FALHAR}" loading="${idx < 14 ? 'eager' : 'lazy'}" decoding="async" alt="" />` : ''}
            ${card.image2 ? `<span class="tv-x">x</span><img class="tv-card-img par" src="${esc(card.image2)}" onerror="this.style.display='none'" loading="${idx < 14 ? 'eager' : 'lazy'}" decoding="async" alt="" />` : ''}
            <div class="tv-card-placeholder" style="display:${card.image ? 'none' : 'flex'}">${esc(card.title.trim().charAt(0).toUpperCase())}</div>
          </div>
          <div class="tv-card-title">${esc(card.title)}</div>
          ${card.subtitle ? `<div class="tv-card-subtitle">${esc(card.subtitle)}</div>` : ''}
          ${card.progressPercent !== undefined ? `
            <div class="tv-card-progress-bar">
              <div class="tv-card-progress-fill" style="width: ${card.progressPercent}%"></div>
            </div>` : ''}
        `;
      } else {
        innerHtml = `
          <div class="tv-card-poster-wrap">
            ${card.image ? `<img class="tv-card-img" src="${esc(card.image)}" onerror="${AO_FALHAR}" loading="${idx < 14 ? 'eager' : 'lazy'}" decoding="async" alt="" />` : ''}
            <div class="tv-card-placeholder" style="display:${card.image ? 'none' : 'flex'}">${esc(card.title.trim().charAt(0).toUpperCase())}</div>
            ${card.badge ? `<span class="tv-card-badge" style="background:${card.badgeColor || '#00e3ff'}">${card.badge}</span>` : ''}
            ${card.onRemove ? `<span role="button" class="tv-card-remove" title="Remover de Continuar assistindo">×</span>` : ''}
            ${card.marcado ? `<span class="tv-card-marcado">✓ Assistido</span>` : ''}
            ${card.progressPercent !== undefined ? `
              <div class="tv-card-progress-bar">
                <div class="tv-card-progress-fill" style="width: ${card.progressPercent}%"></div>
              </div>` : ''}
          </div>
          <div class="tv-card-title">${esc(card.title)}</div>
          ${card.subtitle ? `<div class="tv-card-subtitle">${esc(card.subtitle)}</div>` : ''}
        `;
      }

      cardEl.innerHTML = innerHtml;

      const removeEl = cardEl.querySelector('.tv-card-remove');
      if (removeEl && card.onRemove) {
        removeEl.addEventListener('mousedown', (e) => {
          e.stopPropagation();
        });
        removeEl.addEventListener('click', (e) => {
          e.preventDefault();
          e.stopPropagation();
          card.onRemove?.();
        });
      }

      if (card.onRemove) {
        cardEl.addEventListener('nav-key', (e) => {
          // Botão vermelho (403), Delete (46) ou R (82) remove da fila
          const tecla = (e as CustomEvent<number>).detail;
          if (tecla === 403 || tecla === 46 || tecla === 82) {
            e.preventDefault();
            card.onRemove?.();
          }
        });
      }

      if (card.onMarcar) {
        cardEl.addEventListener('nav-key', (e) => {
          // Verde (404), amarelo (405) ou M (77): marca ou desmarca como assistido
          const tecla = (e as CustomEvent<number>).detail;
          if (tecla === 404 || tecla === 405 || tecla === 77) {
            e.preventDefault();
            card.onMarcar?.();
          }
        });
      }

      cardEl.addEventListener('click', () => {
        card.onClick();
      });

      cardEl.addEventListener('nav-focus', () => {
        // O foco chegou aqui: os próximos já ficam prontos antes de serem pedidos.
        this.completarAte(idx + 1 + Rail.NA_HORA);
        this.acordarVizinhas();
        card.onFocus?.();
      });

      return cardEl;
  }

  getFirstCard(): HTMLElement | null {
    this.acordar();
    return this.itemsContainer.querySelector<HTMLElement>('.tv-card');
  }
}
