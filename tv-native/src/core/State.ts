import type { Json } from './json';
import { conferirSenha } from '../../../src/perfis/parental';
/**
 * Gerenciador de Estado Reativo Global do Saimo TV.
 */

import { Channel, VODItem, Novelinha } from './Api';

export type ScreenType =
  | 'favorites'
  | 'minhas'
  | 'addons'
  | 'live'
  | 'home'
  | 'ondemand'
  | 'ficha'
  | 'ator'
  | 'player'
  | 'guide'
  | 'events'
  | 'radios'
  | 'search'
  | 'settings'
  | 'doacao'
  | 'novelinha'
  | 'perfis';

export type MenuTab =
  | 'buscar'
  | 'inicio'
  | 'ao_vivo'
  | 'eventos'
  | 'on_demand'
  | 'favoritos'
  | 'radios'
  | 'extras'
  | 'ajustes'
  | 'apoie'
  | 'perfil';

export class State {
  static currentScreen: ScreenType = 'home';
  static previousScreen: ScreenType = 'home';
  static origemDaFicha: ScreenType = 'home';
  static activeTab: MenuTab = 'inicio';
  /** A novelinha aberta no player vertical. */
  static currentNovelinha: Novelinha | null = null;
  private static iniciado = false;

  static channels: Channel[] = [];
  static currentChannel: Channel | null = null;
  static currentVariantIndex = 0;

  static vodItems: VODItem[] = [];
  static currentVOD: VODItem | null = null;
  /** Pessoa aberta na tela do ator (elenco da ficha). */
  static currentAtor: { id: number; nome: string; foto?: string } | null = null;
  /** Faixas de áudio do vídeo em reprodução (preenchidas pelo player). */
  static faixasAudio: { index: number; name: string; language: string }[] = [];
  /** Legendas embutidas no vídeo, quando o player desta TV consegue listá-las. */
  static faixasLegenda: { index: number; name: string; language: string }[] = [];
  static currentSeasonIndex = 0;
  /** O player abre o episódio salvo no progresso (card do "Continuar assistindo"). */
  static retomarDoProgresso = false;
  static currentEpisodeIndex = 0;

  static unlockedExtras = false;
  static canalEscolhido = false;

  private static listeners: Map<string, Set<(val: Json) => void>> = new Map();

  static on(event: string, callback: (val: Json) => void) {
    if (!this.listeners.has(event)) {
      this.listeners.set(event, new Set());
    }
    this.listeners.get(event)!.add(callback);
  }

  static off(event: string, callback: (val: Json) => void) {
    this.listeners.get(event)?.delete(callback);
  }

  static emit(event: string, data?: Json) {
    this.listeners.get(event)?.forEach((cb) => {
      try {
        cb(data);
      } catch (e) {
        console.error(`[State] Erro no listener do evento ${event}:`, e);
      }
    });
  }

  static setScreen(screen: ScreenType, params?: { vod?: VODItem; channel?: Channel; ator?: { id: number; nome: string; foto?: string } }) {
    // A primeira chamada sempre passa: é ela que abre a tela inicial.
    if (this.iniciado && this.currentScreen === screen && !params) return;
    this.iniciado = true;

    this.previousScreen = this.currentScreen;
    this.currentScreen = screen;
    // De onde a ficha foi aberta: o Voltar dela leva para lá, mesmo depois de
    // passar pelo player ou pela tela de um ator.
    if (screen === 'ficha' && this.previousScreen !== 'player' && this.previousScreen !== 'ator' && this.previousScreen !== 'ficha') {
      this.origemDaFicha = this.previousScreen;
    }

    if (params?.vod) this.currentVOD = params.vod;
    if (params?.ator) this.currentAtor = params.ator;
    if (params?.channel) {
      this.currentChannel = params.channel;
      this.canalEscolhido = true;
      this.currentVariantIndex = 0;
    }

    // Sincroniza a aba correspondente no menu
    if (screen === 'home') this.activeTab = 'inicio';
    else if (screen === 'live' || screen === 'guide') this.activeTab = 'ao_vivo';
    else if (screen === 'ondemand' || screen === 'novelinha') this.activeTab = 'on_demand';
    else if (screen === 'events') this.activeTab = 'eventos';
    else if (screen === 'radios') this.activeTab = 'radios';
    else if (screen === 'search') this.activeTab = 'buscar';
    else if (screen === 'settings' || screen === 'minhas' || screen === 'addons') this.activeTab = 'ajustes';
    else if (screen === 'favorites') this.activeTab = 'favoritos';
    else if (screen === 'doacao') this.activeTab = 'apoie';
    else if (screen === 'perfis') this.activeTab = 'perfil';

    console.info(`[SaimoTV] Navegando para tela: ${screen}`);
    this.emit('screen-changed', { screen, previous: this.previousScreen, params });
  }

  /** Senha do controle parental (padrão 0000, trocável nos Ajustes). No Kids nunca destranca. */
  static unlockParental(pin: string): boolean {
    if (conferirSenha(pin)) {
      this.unlockedExtras = true;
      this.emit('extras-unlocked');
      return true;
    }
    return false;
  }
}
