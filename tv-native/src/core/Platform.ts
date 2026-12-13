/**
 * Plataforma Smart TV: Samsung Tizen, LG webOS e Navegador (Dev/Simulador).
 * Normaliza teclas do controle remoto, captura botões de mídia e saída do app.
 */

export type TVBrand = 'tizen' | 'webos' | 'browser';

export interface TVKeys {
  UP: number;
  DOWN: number;
  LEFT: number;
  RIGHT: number;
  ENTER: number;
  BACK: number;
  PLAY_PAUSE: number;
  PLAY: number;
  PAUSE: number;
  STOP: number;
  FAST_FORWARD: number;
  REWIND: number;
  CH_UP: number;
  CH_DOWN: number;
  RED: number;
  GREEN: number;
  YELLOW: number;
  BLUE: number;
  NUM_0: number;
  NUM_9: number;
}

export class Platform {
  static brand: TVBrand = 'browser';
  static isTizen = false;
  static isWebOS = false;

  static init() {
    const ua = navigator.userAgent;
    if (typeof (window as any).tizen !== 'undefined' || ua.includes('Tizen')) {
      this.brand = 'tizen';
      this.isTizen = true;
    } else if (
      typeof (window as any).webOS !== 'undefined' ||
      typeof (window as any).PalmSystem !== 'undefined' ||
      ua.includes('Web0S') ||
      ua.includes('webOS')
    ) {
      this.brand = 'webos';
      this.isWebOS = true;
    } else {
      this.brand = 'browser';
    }

    console.info(`[SaimoTV] Plataforma detectada: ${this.brand.toUpperCase()}`);

    if (this.isTizen) {
      this.registerTizenKeys();
    }
    this.normalizarTeclas();
  }

  /**
   * Alguns controles (Samsung mais novas, teclados e controles Bluetooth) mandam a
   * tecla só em `key`, com keyCode 0 ou 229. O app inteiro lê keyCode: aqui o
   * código certo é preenchido antes de qualquer outra escuta ver o evento.
   */
  private static normalizarTeclas() {
    const porNome: Record<string, number> = {
      ArrowUp: 38, Up: 38, ArrowDown: 40, Down: 40, ArrowLeft: 37, Left: 37, ArrowRight: 39, Right: 39,
      Enter: 13, Accept: 13, Select: 13, Escape: 27, Esc: 27, Backspace: 8,
      XF86Back: 10009, GoBack: 10009, BrowserBack: 10009, Back: 10009,
      MediaPlayPause: 10252, MediaPlay: 415, MediaPause: 19, MediaStop: 413,
      MediaFastForward: 417, MediaRewind: 412, ChannelUp: 427, ChannelDown: 428,
    };
    const corrigir = (e: KeyboardEvent) => {
      if (e.keyCode && e.keyCode !== 229) return;
      // 229 num campo de texto é o teclado da TV compondo: não é tecla do controle.
      const ativo = document.activeElement as HTMLElement | null;
      if (e.keyCode === 229 && ativo && (ativo.tagName === 'INPUT' || ativo.tagName === 'TEXTAREA')) return;
      let codigo = porNome[e.key];
      if (!codigo && /^[0-9]$/.test(e.key)) codigo = 48 + Number(e.key);
      if (!codigo) return;
      try { Object.defineProperty(e, 'keyCode', { get: () => codigo }); } catch { /* evento travado */ }
      try { Object.defineProperty(e, 'which', { get: () => codigo }); } catch { /* idem */ }
    };
    window.addEventListener('keydown', corrigir, true);
    window.addEventListener('keyup', corrigir, true);
  }

  private static registerTizenKeys() {
    const tizen = (window as any).tizen;
    if (!tizen || !tizen.tvinputdevice) return;
    // Uma a uma: se a TV não conhece um nome, só ele é ignorado (o lote inteiro
    // falhava e levava junto as teclas coloridas e os números).
    const teclas = [
      'MediaPlayPause', 'MediaPlay', 'MediaPause', 'MediaStop',
      'MediaFastForward', 'MediaRewind', 'MediaTrackPrevious', 'MediaTrackNext',
      'ColorF0Red', 'ColorF1Green', 'ColorF2Yellow', 'ColorF3Blue',
      'ChannelUp', 'ChannelDown', 'ChannelList', 'PreviousChannel',
      'Info', 'Guide', 'Extra', 'Menu',
      '0', '1', '2', '3', '4', '5', '6', '7', '8', '9'
    ];
    let ok = 0;
    for (let i = 0; i < teclas.length; i++) {
      try { tizen.tvinputdevice.registerKey(teclas[i]); ok++; } catch (e) { /* nome desconhecido nesta TV */ }
    }
    console.info(`[SaimoTV] Teclas registradas no Tizen: ${ok} de ${teclas.length}.`);
  }

  static isBackKey(keyCode: number): boolean {
    return keyCode === 10009 || keyCode === 461 || keyCode === 8 || keyCode === 27;
  }

  static isEnterKey(keyCode: number): boolean {
    return keyCode === 13;
  }

  static isArrowKey(keyCode: number): boolean {
    return keyCode >= 37 && keyCode <= 40;
  }

  static isNumberKey(keyCode: number): boolean {
    return (keyCode >= 48 && keyCode <= 57) || (keyCode >= 96 && keyCode <= 105);
  }

  static getNumber(keyCode: number): number {
    if (keyCode >= 48 && keyCode <= 57) return keyCode - 48;
    if (keyCode >= 96 && keyCode <= 105) return keyCode - 96;
    return -1;
  }

  /**
   * VOLTAR na primeira tela do app. Na LG (webOS 23 a 25) o QA exige que um toque leve à
   * Home da TV: `PalmSystem.platformBack()` faz isso (é o que o webOS.platformBack() da
   * webOSTV.js chama). Sem ele, fecha o app.
   */
  static voltarParaInicioDaTv() {
    const palm = (window as any).PalmSystem;
    if (palm && typeof palm.platformBack === 'function') {
      try { palm.platformBack(); return; } catch (e) { /* cai no fechar */ }
    }
    this.exitApp();
  }

  static exitApp() {
    if (this.isTizen) {
      try {
        (window as any).tizen.application.getCurrentApplication().exit();
      } catch (e) {
        window.close();
      }
    } else if (this.isWebOS) {
      try {
        window.close();
      } catch (e) {
        console.log('webOS exit');
      }
    } else {
      console.log('[SaimoTV] Sair do app (Simulador)');
    }
  }
}
