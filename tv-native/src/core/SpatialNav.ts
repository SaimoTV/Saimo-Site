/**
 * Motor de Navegação Espacial 2D de Ultra-Baixa Latência para Smart TVs.
 * Calcula o próximo elemento na direção do D-Pad (Cima, Baixo, Esquerda, Direita),
 * centraliza a rolagem de trilhos e gerencia armadilhas de foco (modais/gavetas).
 */

export interface NavRect {
  x: number;
  y: number;
  width: number;
  height: number;
  center: { x: number; y: number };
}

export type Direction = 'up' | 'down' | 'left' | 'right';

export class SpatialNav {
  private static currentElement: HTMLElement | null = null;
  private static trapContainer: HTMLElement | null = null;
  private static previousFocusStack: HTMLElement[] = [];
  private static onSelectCallback?: (el: HTMLElement) => void;

  static init() {
    window.addEventListener('keydown', (e) => this.handleKeyDown(e), true);
  }

  /** O foco está no menu do topo (e não num painel da tela)? */
  static noMenu(): boolean {
    return !!this.currentElement?.closest('#tv-menu-global');
  }

  /** Tira o foco de tudo: um painel com teclas próprias assume. */
  static pausado = false;

  static limpar() {
    this.currentElement?.classList.remove('nav-focused');
    this.currentElement = null;
  }

  static setTrap(container: HTMLElement | null) {
    this.trapContainer = container;
    if (container) {
      const first = container.querySelector<HTMLElement>('[data-nav="true"], button, input');
      if (first) this.focus(first);
    }
  }

  static pushFocus(el: HTMLElement) {
    if (this.currentElement) {
      this.previousFocusStack.push(this.currentElement);
    }
    this.focus(el);
  }

  static popFocus() {
    const prev = this.previousFocusStack.pop();
    if (prev && document.body.contains(prev)) {
      this.focus(prev);
    }
  }

  static focus(el: HTMLElement | null, scrollIntoView = true) {
    if (!el || el === this.currentElement) return;

    // Campo de texto com o teclado da TV aberto: ao ir para outro elemento ele é
    // solto (blur). Sem isto o teclado seguia preso ao primeiro campo, e o que se
    // digitava depois caía de novo nele ("só dá para digitar em um campo").
    const ativo = document.activeElement as HTMLElement | null;
    if (ativo && ativo !== el && (ativo.tagName === 'INPUT' || ativo.tagName === 'TEXTAREA')) {
      ativo.blur();
    }

    if (this.currentElement) {
      this.currentElement.classList.remove('nav-focused');
      this.currentElement.dispatchEvent(new CustomEvent('nav-blur'));
    }

    this.currentElement = el;
    el.classList.add('nav-focused');
    el.dispatchEvent(new CustomEvent('nav-focus'));

    if (scrollIntoView) {
      this.scrollToElement(el);
    }
  }

  static getCurrent(): HTMLElement | null {
    return this.currentElement;
  }

  static handleKeyDown(e: KeyboardEvent): boolean {
    // Painel com teclas próprias aberto: só o menu do topo continua aqui.
    if (this.pausado && !this.noMenu()) return false;
    // Na tela do player de filmes/séries (sem modal ativo), o próprio PlayerScreen controla o foco (barra vs botões).
    if (!this.trapContainer && document.querySelector('#screen-player:not(.hidden)')) return false;
    const key = e.keyCode;

    // Digitando num campo: "Concluído"/OK do teclado da TV (13, 65376) fecha o teclado e desce
    // para o próximo item; "Cancelar" (65385) só fecha o teclado.
    const digitando = document.activeElement as HTMLElement | null;
    if (digitando && digitando.tagName === 'INPUT' && digitando === this.currentElement
        && (key === 13 || key === 65376 || key === 65385)) {
      e.preventDefault();
      e.stopPropagation();
      digitando.blur();
      if (key !== 65385) this.move('down');
      return true;
    }

    // Teclas de ação do cartão (vermelho 403, verde 404, amarelo 405, Delete, R, M): o foco
    // aqui é só uma classe, o elemento não tem o foco do navegador e nunca receberia o keydown.
    const focado = this.currentElement;
    if (focado && focado.offsetParent !== null && (digitando === null || digitando.tagName !== 'INPUT')
        && [403, 404, 405, 46, 82, 77].indexOf(key) !== -1) {
      const acao = new CustomEvent('nav-key', { detail: key, cancelable: true });
      if (!focado.dispatchEvent(acao)) {
        e.preventDefault();
        e.stopImmediatePropagation();
        return true;
      }
    }

    let dir: Direction | null = null;
    if (key === 38) dir = 'up';
    else if (key === 40) dir = 'down';
    else if (key === 37) dir = 'left';
    else if (key === 39) dir = 'right';

    if (dir) {
      const handled = this.move(dir);
      if (handled) {
        e.preventDefault();
        e.stopPropagation();
        return true;
      }
    } else if (key === 13) {
      // ENTER / OK
      const atual = this.currentElement;
      if (atual) {
        e.preventDefault();
        e.stopPropagation();
        // O clique pode trocar de tela e limpar o foco: usa a referência guardada.
        atual.click();
        atual.dispatchEvent(new CustomEvent('nav-select'));
        return true;
      }
    }

    return false;
  }

  static move(dir: Direction): boolean {
    if (!this.currentElement) {
      const all = this.getFocusables();
      if (all.length > 0) {
        this.focus(all[0]);
        return true;
      }
      return false;
    }

    // Permite que o elemento intercepte navegação específica (ex: data-nav-left="id")
    const customTargetId = this.currentElement.getAttribute(`data-nav-${dir}`);
    if (customTargetId) {
      if (customTargetId === 'none') return true; // Bloqueia movimento
      const customEl = document.getElementById(customTargetId);
      if (customEl) {
        this.focus(customEl);
        return true;
      }
    }

    const currentRect = this.getRect(this.currentElement);
    const candidates = this.getFocusables().filter((el) => el !== this.currentElement);

    let bestCandidate: HTMLElement | null = null;
    let minDistance = Infinity;

    for (const candidate of candidates) {
      const candidateRect = this.getRect(candidate);
      if (!this.isInDirection(currentRect, candidateRect, dir)) continue;

      const dist = this.calculateDistance(currentRect, candidateRect, dir);
      if (dist < minDistance) {
        minDistance = dist;
        bestCandidate = candidate;
      }
    }

    if (bestCandidate) {
      this.focus(bestCandidate);
      return true;
    }

    return false;
  }

  private static getFocusables(): HTMLElement[] {
    if (this.trapContainer) {
      const list = this.trapContainer.querySelectorAll<HTMLElement>(
        '[data-nav="true"]:not([disabled]):not([data-nav-disabled="true"])'
      );
      const result: HTMLElement[] = [];
      for (let i = 0; i < list.length; i++) {
        const el = list[i];
        if (el.offsetParent !== null && el.style.display !== 'none' && el.style.visibility !== 'hidden') {
          result.push(el);
        }
      }
      return result;
    }

    const activeScreen = document.querySelector<HTMLElement>('.tv-screen:not(.hidden)');
    const menuGlobal = document.querySelector<HTMLElement>('.tv-menu-global');

    const result: HTMLElement[] = [];

    // Inclui itens do menu do topo quando estiver visível
    if (menuGlobal && menuGlobal.style.display !== 'none') {
      const menuList = menuGlobal.querySelectorAll<HTMLElement>(
        '[data-nav="true"]:not([disabled]):not([data-nav-disabled="true"])'
      );
      for (let i = 0; i < menuList.length; i++) {
        const el = menuList[i];
        if (el.offsetParent !== null && el.style.display !== 'none' && el.style.visibility !== 'hidden') {
          result.push(el);
        }
      }
    }

    // Inclui itens da tela ativa
    if (activeScreen) {
      const screenList = activeScreen.querySelectorAll<HTMLElement>(
        '[data-nav="true"]:not([disabled]):not([data-nav-disabled="true"])'
      );
      for (let i = 0; i < screenList.length; i++) {
        const el = screenList[i];
        if (
          el.offsetParent !== null &&
          !el.closest('.hidden') &&
          el.style.display !== 'none' &&
          el.style.visibility !== 'hidden'
        ) {
          result.push(el);
        }
      }
    }

    return result;
  }

  private static getRect(el: HTMLElement): NavRect {
    const b = el.getBoundingClientRect();
    return {
      x: b.left,
      y: b.top,
      width: b.width,
      height: b.height,
      center: {
        x: b.left + b.width / 2,
        y: b.top + b.height / 2,
      },
    };
  }

  private static isInDirection(from: NavRect, to: NavRect, dir: Direction): boolean {
    const threshold = 4;
    switch (dir) {
      case 'left':
        return to.center.x < from.center.x - threshold;
      case 'right':
        return to.center.x > from.center.x + threshold;
      case 'up':
        return to.center.y < from.center.y - threshold;
      case 'down':
        return to.center.y > from.center.y + threshold;
    }
  }

  private static calculateDistance(from: NavRect, to: NavRect, dir: Direction): number {
    const dx = to.center.x - from.center.x;
    const dy = to.center.y - from.center.y;

    // Penaliza o desvio perpendicular para favorecer elementos alinhados no mesmo trilho
    if (dir === 'left' || dir === 'right') {
      return Math.abs(dx) + Math.abs(dy) * 2.5;
    } else {
      return Math.abs(dy) + Math.abs(dx) * 2.5;
    }
  }

  /** A escala do conteúdo (Acessibilidade > Tamanho): o rect é visual, a rolagem é em px da tela. */
  private static escala(): number {
    const k = parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--k'));
    return k > 0 ? k : 1;
  }

  private static scrollToElement(el: HTMLElement) {
    const k = this.escala();
    // 1. Rolagem horizontal no trilho pai (Instantânea a 60 FPS na GPU da TV)
    const rail = el.closest<HTMLElement>('.tv-rail-items, .tv-scroll-h, .tv-category-chips');
    if (rail) {
      const railRect = rail.getBoundingClientRect();
      const elRect = el.getBoundingClientRect();
      const targetScroll =
        rail.scrollLeft + ((elRect.left - railRect.left) - (railRect.width / 2 - elRect.width / 2)) / k;
      rail.scrollLeft = targetScroll;
    }

    // 2. Rolagem vertical na tela principal
    const screen = el.closest<HTMLElement>('.tv-screen-scroll, .tv-scroll-v, .tv-escolha-lista');
    if (screen && screen.classList.contains('com-hero')) {
      // Com cabeçalho parado no topo: a fileira do item focado sobe até logo abaixo dele.
      const linha = el.closest<HTMLElement>('.tv-rail, .tv-radio-linha, .tv-eventos-linha') ?? el;
      const hero = screen.parentElement?.querySelector<HTMLElement>('.tv-hero-banner');
      const topoUtil = hero ? hero.getBoundingClientRect().bottom : 116 + 314;
      screen.scrollTop = Math.max(0, screen.scrollTop + (linha.getBoundingClientRect().top - topoUtil) / k);
    } else if (screen) {
      const screenRect = screen.getBoundingClientRect();
      const elRect = el.getBoundingClientRect();
      const targetScrollY =
        screen.scrollTop + ((elRect.top - screenRect.top) - (screenRect.height / 2 - elRect.height / 2)) / k;
      screen.scrollTop = targetScrollY;
    }
  }
}
