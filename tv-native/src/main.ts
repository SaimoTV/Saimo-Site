/**
 * Ponto de Entrada Principal do Saimo TV Nativo (Tizen & webOS).
 * Orquestra o ciclo de vida, roteador de telas, controle remoto e aceleração de vídeo.
 */

import type { Json } from './core/json';
import { verificarNovosEpisodios } from './core/NovosEpisodios';
import { vigiarVersaoNova } from './core/VersaoNova';
import { LOJA } from './loja';
import { mostrarBoasVindas } from './screens/BoasVindasTv';
import { ajustarEscalaTv } from '../../src/plataforma/tv';
import './core/polyfills';
// Logo depois dos polyfills: favoritos, progresso e recentes leem do perfil ativo.
import '../../src/perfis/instalar';
import { iniciarBrilho } from '../../src/plataforma/brilho';
import { definirCaminhoAvatar, deveEscolherAoAbrir } from '../../src/perfis/perfis';
import './styles/tv.css';
import './styles/tv-box.css';
import './styles/acessibilidade.css';
// TVs que não entendem `gap` nos flex (LG webOS 4.x): margens no lugar (só com .sem-gap no <html>).
import './styles/sem-gap.css';
import { Platform } from './core/Platform';
import { SpatialNav } from './core/SpatialNav';
import { State, ScreenType } from './core/State';
import { Storage } from './core/Storage';
import { Api } from './core/Api';
import { Addons } from './core/Addons';
import { PlayerFactory } from './player/PlayerFactory';
import { MenuGlobal } from './components/MenuGlobal';

import { LiveScreen } from './screens/LiveScreen';
import { HomeScreen } from './screens/HomeScreen';
import { OnDemandScreen } from './screens/OnDemandScreen';
import { FichaScreen } from './screens/FichaScreen';
import { AtorScreen } from './screens/AtorScreen';
import { PlayerScreen } from './screens/PlayerScreen';
import { GuideScreen } from './screens/GuideScreen';
import { EventsScreen } from './screens/EventsScreen';
import { RadiosScreen } from './screens/RadiosScreen';
import { SearchScreen } from './screens/SearchScreen';
import { SettingsScreen } from './screens/SettingsScreen';
import { FavoritesScreen } from './screens/FavoritesScreen';
import { MinhasListasScreen } from './screens/MinhasListasScreen';
import { AddonsScreen } from './screens/AddonsScreen';
import { DoacaoScreen } from './screens/DoacaoScreen';
import { NovelinhaScreen } from './screens/NovelinhaScreen';
import { iniciarTema } from '../../src/plataforma/tema';
import { iniciarConnectTv } from './core/ConnectTv';
import { PerfisScreen } from './screens/PerfisScreen';
import { iniciarConta } from '../../src/conta/conta';
import { adaptadorDaTv } from './core/ContaTv';

// O pacote da TV leva os avatares em PNG, ao lado do index.html.
definirCaminhoAvatar((id) => `img/avatares/${id}.png`);

class SaimoTVApp {
  private videoEl: HTMLVideoElement;
  private menuGlobal: MenuGlobal;
  private screensContainer: HTMLElement;

  private screens: Map<ScreenType, Json> = new Map();
  private lastBackPress = 0;

  constructor() {
    Platform.init();
    ajustarEscalaTv(window);
    window.addEventListener('resize', () => ajustarEscalaTv(window));
    setTimeout(() => ajustarEscalaTv(window), 800);
    setTimeout(() => ajustarEscalaTv(window), 3000);
    SpatialNav.init();
    iniciarBrilho();
    // Conta Saimo (opcional): sem login, não faz nada.
    iniciarConta(adaptadorDaTv);
    if (Platform.isTizen) document.documentElement.classList.add('tizen');

    this.videoEl = document.getElementById('tv-video') as HTMLVideoElement;
    this.screensContainer = document.getElementById('tv-screens-container') as HTMLElement;

    // Instancia o player de hardware acelerado
    const player = PlayerFactory.create(this.videoEl, {
      // Erro do player chega depois do play(): as telas decidem trocar de fonte.
      onError: (err) => {
        console.warn('[SaimoTV] Erro no player:', err);
        State.emit('player-erro', err);
      },
      // O botão Áudio lista estas faixas.
      onTracksReady: (audio, legendas) => {
        State.faixasAudio = audio || [];
        State.faixasLegenda = legendas || [];
      },
      onEnded: () => State.emit('player-fim'),
    });

    // App em segundo plano (botão Home do controle, troca de entrada): o vídeo
    // para e o player nativo da Samsung libera o decodificador; na volta, segue
    // de onde estava. Só nas TVs: no navegador, trocar de aba não pausa.
    // Recarregar ou fechar a página não passa pelo leave() do player: grava o ponto antes.
    window.addEventListener('pagehide', () => State.emit('app-oculto'));

    if (Platform.isTizen || Platform.isWebOS) {
      document.addEventListener('visibilitychange', () => {
        if (document.hidden) { State.emit('app-oculto'); player.suspender?.(); }
        else player.retomar?.();
      });
    }

    // Menu Global do Topo
    this.menuGlobal = new MenuGlobal();
    const appEl = document.getElementById('app')!;
    appEl.insertBefore(this.menuGlobal.getElement(), this.screensContainer);

    // Registra todas as Telas
    this.screens.set('live', new LiveScreen(player));
    this.screens.set('home', new HomeScreen());
    this.screens.set('ondemand', new OnDemandScreen());
    this.screens.set('ficha', new FichaScreen());
    this.screens.set('ator', new AtorScreen());
    this.screens.set('player', new PlayerScreen(player));
    this.screens.set('guide', new GuideScreen());
    this.screens.set('events', new EventsScreen());
    this.screens.set('radios', new RadiosScreen(player));
    this.screens.set('search', new SearchScreen());
    this.screens.set('settings', new SettingsScreen());
    this.screens.set('favorites', new FavoritesScreen());
    this.screens.set('minhas', new MinhasListasScreen());
    this.screens.set('addons', new AddonsScreen());
    this.screens.set('doacao', new DoacaoScreen());
    this.screens.set('novelinha', new NovelinhaScreen());
    const telaPerfis = new PerfisScreen();
    this.screens.set('perfis', telaPerfis);
    State.on('abrir-perfis', (modo: 'escolher' | 'gerenciar') => telaPerfis.abrir(modo || 'escolher'));

    Addons.initBridge();
    setTimeout(() => { verificarNovosEpisodios().catch(() => {}); }, 20000);
    setInterval(() => { verificarNovosEpisodios().catch(() => {}); }, 1800000);
    // Versão nova publicada: avisa onde baixar (o app de fora da loja não se troca sozinho).
    if (!LOJA) vigiarVersaoNova();

    // Adiciona elementos das telas ao contêiner
    this.screens.forEach((screen) => {
      this.screensContainer.appendChild(screen.getElement());
    });

    // Escuta mudanças de tela do State
    State.on('tela-cheia', (cheia: boolean) => {
      this.menuGlobal.getElement().style.display = cheia ? 'none' : 'flex';
    });
    State.on('screen-changed', ({ screen, previous }) => {
      this.handleScreenTransition(screen, previous);
    });

    // Listener Global de Tecla Voltar / Sair
    window.addEventListener('keydown', (e) => this.handleGlobalKeyDown(e), true);

    iniciarTema();
    // Saimo Connect: o celular manda abrir o Saimo na TV e a TV se liga a ele.
    iniciarConnectTv();
    // Liberar ou bloquear o adulto muda a lista de canais: o cache foi montado
    // com o estado anterior (os canais restritos das listas ficavam de fora até
    // reabrir o app). Recarrega e avisa Início e Ao vivo.
    State.on('extras-unlocked', () => {
      Api.fetchChannels(true)
        .then((c) => { State.channels = c; State.emit('minhas-listas-mudou'); })
        .catch(() => {});
    });
    this.boot();
  }

  private async boot() {
    console.info('[SaimoTV] Iniciando aplicação nativa 1080p...');

    // Pré-carrega canais e destaques da tela inicial em background de forma assíncrona
    Api.fetchDestaques().catch(() => {});
    Api.fetchChannels().then((c) => { if (c.length) State.channels = c; }).catch(() => {});
    Api.fetchEPG();

    // Sem conta e sem ter escolhido "entrar sem login": primeiro a tela de boas-vindas.
    mostrarBoasVindas(() => this.depoisDasBoasVindas());
  }

  private depoisDasBoasVindas() {
    // Com 2 ou mais perfis, a partida pergunta quem está assistindo.
    if (deveEscolherAoAbrir()) {
      (this.screens.get('perfis') as PerfisScreen).obrigatoria = true;
      State.setScreen('perfis');
      return;
    }

    const prefs = Storage.getPrefs();
    if (prefs.abrirEm === 'canal' && prefs.ultimoCanal) {
      State.setScreen('live');
    } else {
      State.setScreen('home');
    }
  }

  private handleScreenTransition(nextScreen: ScreenType, prevScreen: ScreenType) {
    const prevInstance = this.screens.get(prevScreen);
    if (prevInstance && typeof prevInstance.leave === 'function') {
      prevInstance.leave();
    }

    // Mostra/esconde o menu do topo
    const menuEl = this.menuGlobal.getElement();
    menuEl.style.display = nextScreen === 'player' || nextScreen === 'novelinha' || nextScreen === 'perfis' ? 'none' : 'flex';
    // Na Samsung o vídeo fica atrás da página: o fundo tem de sumir.
    const comVideo = nextScreen === 'live' || nextScreen === 'player';
    document.documentElement.classList.toggle('video-ativo', comVideo);
    document.body.classList.toggle('video-ativo', comVideo);

    const nextInstance = this.screens.get(nextScreen);
    if (nextInstance && typeof nextInstance.enter === 'function') {
      nextInstance.enter();
    }
  }

  private handleGlobalKeyDown(e: KeyboardEvent) {
    if (Platform.isBackKey(e.keyCode)) {
      e.preventDefault();
      e.stopPropagation();

      const current = State.currentScreen;

      if (current === 'perfis') {
        State.emit('perfis-voltar');
      } else if (current === 'ficha') {
        State.setScreen(State.origemDaFicha);
      } else if (current === 'guide') {
        State.setScreen('live');
      } else if (current === 'ator') {
        State.setScreen('ficha');
      } else if (current === 'player') {
        State.setScreen('ficha');
      } else if (current === 'novelinha') {
        State.setScreen('ondemand');
      } else if (current === 'settings' && document.querySelector('.tv-conta')) {
        // Caixa da Conta Saimo aberta: VOLTAR fecha só ela.
        document.querySelector<HTMLElement>('.tv-conta [data-acao="voltar"]')?.click();
      } else if (current === 'minhas' || current === 'addons') {
        State.setScreen('settings');
      } else if (current === 'live' && !document.getElementById('tv-channel-drawer')?.classList.contains('hidden')) {
        // Lista lateral aberta: VOLTAR só fecha a lista, o canal volta à tela cheia.
        State.emit('live-fechar-painel');
      } else if (current === 'live') {
        State.setScreen('home');
      } else if (current !== 'home') {
        State.setScreen('home');
      } else if (Platform.isWebOS) {
        // LG: primeira tela (Início ou boas-vindas), um VOLTAR leva à Home da TV (regra do QA da LG).
        Platform.voltarParaInicioDaTv();
      } else {
        // Na Home: duplo clique em VOLTAR em menos de 2s encerra o app
        const now = Date.now();
        if (now - this.lastBackPress < 2000) {
          Platform.exitApp();
        } else {
          this.lastBackPress = now;
          console.info('[SaimoTV] Pressione VOLTAR novamente para sair.');
        }
      }
    }
  }
}

function iniciarApp() {
  if (window.__saimoTVIniciado) return;
  window.__saimoTVIniciado = true;
  if (Platform.isWebOS) {
    document.documentElement.classList.add('webos');
  }
  try {
    new SaimoTVApp();
  } catch (falha) {
    const err = falha as Error;
    console.error('[SaimoTV] Falha fatal ao iniciar:', err);
    const root = document.getElementById('app') || document.body;
    const aviso = document.createElement('div');
    aviso.style.cssText =
      'position:fixed;inset:0;background:#0d0e12;color:#fff;display:flex;flex-direction:column;align-items:center;justify-content:center;font-family:sans-serif;padding:48px;z-index:99999;text-align:center;';
    aviso.innerHTML =
      '<h1 style="font-size:40px;margin-bottom:16px;color:#e50914;">Saimo TV</h1>' +
      '<p style="font-size:26px;opacity:0.85;">Erro ao inicializar aplicativo na TV.</p>' +
      '<pre style="margin-top:20px;font-size:20px;color:#f87171;white-space:pre-wrap;">' +
      String(err?.message || err || 'Erro desconhecido') +
      '</pre>';
    root.appendChild(aviso);
  }
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', iniciarApp);
} else {
  iniciarApp();
}
