/**
 * Player de Vídeo em Tela Cheia para Filmes e Séries (PlayerScreen).
 * Integração com TVPlayer, OSD interativo, salvamento contínuo de progresso ("Continuar de onde parou"),
 * auto-skip de aberturas e encerramento com contagem regressiva para o próximo episódio.
 */

import { opcoesDeBrilho } from '../components/EscolhaDeBrilho';
import { painelFechouHa } from '../components/Escolha';
import { MODOS_TELA, aplicarModoTela, guardarModoTela, limparModoTela, modoTelaAtual } from '../core/ModoTela';
import { resolverDinamica } from '../core/Dinamica';
import { State } from '../core/State';
import { ehAssistido, marcarAssistido, somarTempo } from '../../../src/services/assistidos';
import { estiloAtual } from '../../../src/plataforma/legendaEstilo';
import { Storage, VODProgress } from '../core/Storage';
import { Api } from '../core/Api';
import {
  Addons,
  PENDING_ADDON_STREAM_URL,
  TvAddonStreamOption,
  isTvDebridPendingUrl,
} from '../core/Addons';
import { TVPlayerInstance } from '../player/TVPlayer';
import { PlayerOSD } from '../components/PlayerOSD';
import { SourceModal, SourceModalOption } from '../components/SourceModal';
import { Escolha, OpcaoEscolha } from '../components/Escolha';
import { SpatialNav } from '../core/SpatialNav';
import { LogoCarregando } from '../components/LogoCarregando';

interface SubCue {
  start: number;
  end: number;
  text: string;
}

function parseSubtitleTimestamp(raw: string): number {
  const clean = String(raw || '').trim().replace(',', '.');
  const parts = clean.split(':');
  if (parts.length === 3) {
    return parseFloat(parts[0]) * 3600 + parseFloat(parts[1]) * 60 + parseFloat(parts[2]);
  }
  if (parts.length === 2) {
    return parseFloat(parts[0]) * 60 + parseFloat(parts[1]);
  }
  return NaN;
}

function parseSubtitleCues(text: string): SubCue[] {
  const normalized = String(text || '').replace(/\r\n/g, '\n').replace(/\r/g, '\n');
  const blocks = normalized.split(/\n\n+/);
  const cues: SubCue[] = [];
  for (let i = 0; i < blocks.length; i++) {
    const lines = blocks[i].split('\n').filter((l) => l.trim() !== '');
    if (lines.length < 2) continue;
    let timeLineIdx = -1;
    for (let l = 0; l < lines.length; l++) {
      if (lines[l].indexOf('-->') >= 0) {
        timeLineIdx = l;
        break;
      }
    }
    if (timeLineIdx < 0) continue;
    const arrowParts = lines[timeLineIdx].split('-->');
    const start = parseSubtitleTimestamp(arrowParts[0]);
    const endPart = (arrowParts[1] || '').trim().split(/\s+/)[0];
    const end = parseSubtitleTimestamp(endPart);
    if (isNaN(start) || isNaN(end)) continue;
    const body = lines
      .slice(timeLineIdx + 1)
      .join('\n')
      .replace(/<[^>]+>/g, '')
      .trim();
    if (body) cues.push({ start, end, text: body });
  }
  return cues;
}

/**
 * Temporada e episódio (posições nas listas) de onde a série parou, pelo
 * progresso salvo. Sem progresso, ou sem aquele episódio na lista: o primeiro.
 */
function indicesDoProgresso(vod: { title: string; seasons?: { seasonNumber: number; episodes: { episodeNumber: number }[] }[] }): [number, number] {
  const p = Storage.getProgress(vod.title);
  const temporadas = vod.seasons || [];
  if (!p || !p.season || temporadas.length === 0) return [0, 0];
  let sIdx = temporadas.findIndex((t) => t.seasonNumber === p.season);
  if (sIdx < 0) sIdx = p.season - 1 < temporadas.length ? Math.max(0, p.season - 1) : 0;
  const eps = temporadas[sIdx]?.episodes || [];
  let eIdx = eps.findIndex((e) => e.episodeNumber === p.episode);
  if (eIdx < 0) eIdx = p.episode && p.episode - 1 < eps.length ? Math.max(0, p.episode - 1) : 0;
  return [sIdx, eIdx];
}

export class PlayerScreen {
  private element: HTMLElement;
  private player: TVPlayerInstance;
  private osd: PlayerOSD;
  private sourceModal: SourceModal;

  private isPlaying = false;
  private duration = 0;
  private currentTime = 0;
  /*
   * Busca em andamento. A TV demora a chegar no ponto pedido e, nesse meio
   * tempo, ainda informa a posição antiga (ou a do quadro-chave anterior).
   * Antes o relógio de 2 s copiava essa posição velha por cima do alvo e o
   * próximo toque partia dela: quatro toques viravam "avança 3 e volta 1".
   */
  private alvoDaBusca: number | null = null;
  private buscaEnviadaEm = 0;
  private buscaAgendada: ReturnType<typeof setTimeout> | undefined;
  private saveProgressTimer: ReturnType<typeof setTimeout> | undefined;
  private batidas = 0;
  private tempoAGravar = 0;
  private entrada = 0;
  private nextEpisodeOverlay: HTMLElement;
  private countdownTimer: ReturnType<typeof setTimeout> | undefined;

  private activeSources: string[] = [];
  private activeSourceOptions: Array<TvAddonStreamOption | null> = [];
  private preferredBingeGroup?: string;
  private lastSeriesTitle = '';
  private userPickedVariantExplicitly = false;
  private externalSubtitles: { url: string; lang: string; label: string }[] = [];
  private currentExtSubIndex = -1;
  private currentSubCues: SubCue[] = [];
  private subTimer: ReturnType<typeof setTimeout> | undefined;
  private subOverlayEl: HTMLElement;
  /** O texto da fala: o fundo (caixa) vai nele, abraçando só as letras. */
  private subTextoEl: HTMLElement;
  private subtitleModal = new Escolha();

  constructor(player: TVPlayerInstance) {
    this.player = player;
    this.element = document.createElement('div');
    this.element.className = 'tv-screen tv-player-screen hidden';
    this.element.id = 'screen-player';

    // OSD com Callbacks
    this.osd = new PlayerOSD({
      onSeek: (deltaSec) => this.seekDelta(deltaSec),
      onInicio: () => this.doInicio(),
      onTogglePlay: () => this.togglePlay(),
      onSelectAudio: () => this.selectAudio(),
      onSelectSubtitle: () => this.selectSubtitle(),
      onOpenSources: () => this.openSources(),
      onSelectEpisode: (epIdx) => this.switchEpisode(epIdx),
      onTela: () => this.selectTela(),
      onVelocidade: () => this.selectVelocidade(),
      onBrilho: () => this.subtitleModal.abrir('Brilho', opcoesDeBrilho()),
      onEpisodios: () => this.selectEpisodios(),
      onProximo: () => this.proximoManual(),
    });

    this.sourceModal = new SourceModal();

    // Overlay de Próximo Episódio
    this.nextEpisodeOverlay = document.createElement('div');
    this.nextEpisodeOverlay.className = 'tv-modal-overlay hidden';
    this.nextEpisodeOverlay.innerHTML = `
      <div class="tv-modal-content" style="text-align:center;">
        <div class="tv-modal-title">Próximo Episódio</div>
        <p id="tv-next-ep-countdown" style="font-size:22px; margin-bottom:24px;">Iniciando em 10 segundos...</p>
        <div style="display:flex; justify-content:center; gap:20px;">
          <div class="tv-btn primary nav-focusable" id="btn-next-now" data-nav="true">▶ Assistir Agora</div>
          <div class="tv-btn nav-focusable" id="btn-next-cancel" data-nav="true">✕ Cancelar</div>
        </div>
      </div>
    `;

    this.subOverlayEl = document.createElement('div');
    this.subOverlayEl.id = 'tv-sub-overlay';
    this.subOverlayEl.style.cssText =
      'position:fixed; left:8%; right:8%; bottom:120px; text-align:center; pointer-events:none; z-index:45; font-size:36px; line-height:1.35; font-weight:700; color:#fff; text-shadow:0 2px 6px #000, 0 0 12px rgba(0,0,0,.95); white-space:pre-line;';

    this.subTextoEl = document.createElement('span');
    this.subOverlayEl.appendChild(this.subTextoEl);
    this.element.appendChild(this.subOverlayEl);
    this.element.appendChild(this.osd.getElement());
    this.element.appendChild(this.sourceModal.getElement());
    this.element.appendChild(this.subtitleModal.getElement());
    this.element.appendChild(this.nextEpisodeOverlay);

    this.setupNextEpisodeButtons();
    window.addEventListener('keydown', (e) => this.handleKeyDown(e), true);
    // Erro do player chega depois do play(): a fonte que caiu dá lugar à seguinte.
    State.on('player-erro', () => {
      if (State.currentScreen === 'player') this.failoverNextSource();
    });
    State.on('player-fim', () => this.aoTerminar());
    // App indo para segundo plano (botão Home da TV): guarda onde parou.
    State.on('app-oculto', () => { if (State.currentScreen === 'player') this.gravarAgora(); });
  }

  getElement(): HTMLElement {
    return this.element;
  }

  async enter() {
    // Enquanto o próximo vídeo carrega, o relógio de progresso fica parado. Ele
    // lia a posição do vídeo ANTERIOR (ainda na tela) e gravava como se fosse do
    // episódio novo: o episódio seguinte abria no minuto do anterior, e o
    // "Continuar assistindo" apontava para o lugar errado.
    clearInterval(this.saveProgressTimer);
    this.saveProgressTimer = undefined;
    this.currentTime = 0;
    this.duration = 0;
    // Só a entrada mais recente toca. Antes, apertar Voltar enquanto as fontes
    // eram buscadas não cancelava nada: o vídeo começava depois, escondido
    // atrás do Início, com som.
    const vez = ++this.entrada;
    const atual = () => vez === this.entrada && State.currentScreen === 'player';
    const retomar = State.retomarDoProgresso;
    State.retomarDoProgresso = false;
    this.aplicarEstiloDaLegenda();
    this.element.classList.remove('hidden');
    const vod = State.currentVOD;
    if (!vod) {
      State.setScreen('home');
      return;
    }

    if (vod.isSeries) {
      if (this.lastSeriesTitle !== vod.title) {
        this.lastSeriesTitle = vod.title;
        this.preferredBingeGroup = undefined;
      }
      if (!vod.seasons || vod.seasons.length === 0) {
        await Api.resolveSeriesEpisodes(vod);
        if ((!vod.seasons || vod.seasons.length === 0) && Addons.hasEnabled()) {
          await Addons.resolveSeriesEpisodes(vod);
        }
      }
      if (!atual()) return;
      // Veio do "Continuar assistindo": o episódio é o que ficou salvo.
      if (retomar) [State.currentSeasonIndex, State.currentEpisodeIndex] = indicesDoProgresso(vod);
      const season = vod.seasons?.[State.currentSeasonIndex] || vod.seasons?.[0];
      const ep = season?.episodes?.[State.currentEpisodeIndex] || season?.episodes?.[0];
      const rawEpSources = (ep?.sources || vod.sources || []).filter((u) => u && u !== PENDING_ADDON_STREAM_URL);
      let addonOpts: TvAddonStreamOption[] = [];
      if (season && ep && (rawEpSources.length === 0 || Addons.hasStreamAddons())) {
        addonOpts = await Addons.resolveMediaStreams(vod, season.seasonNumber, ep.episodeNumber).catch(() => []);
      }
      this.buildActiveSources(rawEpSources, addonOpts);
    } else {
      this.preferredBingeGroup = undefined;
      if (!vod.sources || vod.sources.length === 0) {
        await Api.resolveMovieSources(vod);
      }
      let addonOpts = vod.addonStreams || [];
      if (Addons.hasStreamAddons() && addonOpts.length === 0) {
        addonOpts = await Addons.resolveMediaStreams(vod).catch(() => []);
        vod.addonStreams = addonOpts;
      }
      this.buildActiveSources(vod.sources || [], addonOpts);
    }

    if (!atual()) return;

    // Retomada de algo visto por um add-on: começa pela mesma fonte (mesmo
    // link; senão o mesmo grupo do add-on; senão o mesmo add-on).
    const salvo = Storage.getProgress(vod.title)?.addonFonte;
    if (salvo && State.currentVariantIndex === 0 && !this.userPickedVariantExplicitly && !this.preferredBingeGroup) {
      const ops = this.activeSourceOptions;
      let i = ops.findIndex((o) => !!o && o.url === salvo.url);
      if (i < 0 && salvo.binge) i = ops.findIndex((o) => !!o && o.bingeGroup === salvo.binge);
      if (i < 0) i = ops.findIndex((o) => !!o && o.addonName === salvo.addon);
      if (i >= 0) State.currentVariantIndex = i;
    }

    if (vod.isSeries && this.preferredBingeGroup && State.currentVariantIndex === 0 && !this.userPickedVariantExplicitly) {
      const bingeIdx = this.activeSourceOptions.findIndex(
        (opt) => opt && opt.bingeGroup === this.preferredBingeGroup
      );
      if (bingeIdx >= 0) {
        State.currentVariantIndex = bingeIdx;
      }
    }
    this.userPickedVariantExplicitly = false;

    const chave = `${vod.title}|${vod.isSeries ? `${State.currentSeasonIndex}:${State.currentEpisodeIndex}` : ''}`;
    if (chave !== this.chaveAtual) { this.chaveAtual = chave; this.falhas = 0; this.aberturaPulada = false; }
    // Os números do vídeo anterior não valem para este.
    this.esquecerBusca();
    this.currentTime = 0;
    this.duration = 0;

    const seasonNumForTitle = vod.seasons?.[State.currentSeasonIndex]?.seasonNumber || (State.currentSeasonIndex + 1);
    const epNumForTitle = vod.seasons?.[State.currentSeasonIndex]?.episodes?.[State.currentEpisodeIndex]?.episodeNumber || (State.currentEpisodeIndex + 1);
    const title = vod.isSeries
      ? `${vod.title} - T${seasonNumForTitle}E${epNumForTitle}`
      : vod.title;

    this.osd.setInfo(title, `Fonte ${State.currentVariantIndex + 1} de ${Math.max(1, this.activeSources.length)}`);
    SpatialNav.limpar();
    this.velocidade = 1;
    this.player.setVelocidade?.(1);
    this.osd.setPlaying(true);
    this.osd.setSerie(Boolean(vod.isSeries));
    aplicarModoTela(document.getElementById('tv-video') as HTMLVideoElement | null);
    this.osd.show();

    this.tituloAtual = title;
    if (this.activeSources.length === 0) {
      console.warn(`[PlayerScreen] Nenhuma fonte encontrada para ${title}`);
      this.osd.setInfo(title, 'Este título ainda não está disponível em nenhuma fonte. Tente de novo mais tarde.');
      return;
    }

    const chosenIdx = Math.min(State.currentVariantIndex, this.activeSources.length - 1);
    const pedida = this.activeSources[chosenIdx] || this.activeSources[0];
    const chosenOpt = this.activeSourceOptions[chosenIdx] || null;
    if (chosenOpt?.bingeGroup) {
      this.preferredBingeGroup = chosenOpt.bingeGroup;
    }

    let streamUrl: string | null;
    if (isTvDebridPendingUrl(pedida)) {
      this.osd.setInfo(title, 'Resolvendo torrent no Debrid...');
      try {
        streamUrl = await Addons.resolvePendingStreamUrl(pedida, chosenOpt || undefined);
        this.activeSources[chosenIdx] = streamUrl;
        if (chosenOpt) {
          chosenOpt.url = streamUrl;
          chosenOpt.debridResolved = true;
        }
      } catch (falha) {
        if (!atual()) return;
        const debErr = falha as Error;
        console.warn('[PlayerScreen] Erro Debrid:', debErr);
        this.osd.setInfo(title, debErr?.message || 'Não foi possível resolver torrent no Debrid.');
        this.failoverNextSource();
        return;
      }
    } else {
      streamUrl = await resolverDinamica(pedida);
    }

    if (!atual()) return;

    if (streamUrl === null) {
      // O servidor afirma que não há vídeo em provedor nenhum: nem tenta tocar.
      this.osd.setInfo(title, 'Este título ainda não está disponível em nenhuma fonte. Tente de novo mais tarde.');
      this.failoverNextSource();
      return;
    }

    this.clearExternalSubtitles();
    this.externalSubtitles = [];
    State.faixasLegenda = [];
    this.faixaLegenda = -1;
    this.buscandoLegendas = true;
    Addons.fetchMediaSubtitles(
      vod,
      vod.isSeries ? seasonNumForTitle : undefined,
      vod.isSeries ? epNumForTitle : undefined,
      chosenOpt?.subtitles
    )
      .then((subs) => {
        if (State.currentScreen === 'player' && this.tituloAtual === title) {
          this.externalSubtitles = subs;
          this.buscandoLegendas = false;
        }
      })
      .catch(() => { if (this.tituloAtual === title) this.buscandoLegendas = false; });

    try {
      LogoCarregando.mostrar((vod as { poster?: string; logo?: string }).poster || (vod as { logo?: string }).logo);
      await this.player.play({
        url: streamUrl,
        title,
        headers: chosenOpt?.headers,
        isLive: false,
      });
      // Saiu da tela (ou trocou de vídeo) enquanto este abria: quem saiu já parou o player.
      if (!atual()) return;
      LogoCarregando.esconder();

      // Retomada: verifica se havia progresso salvo
      const saved = Storage.getProgress(vod.title);
      // Série: só retoma se o que foi salvo é deste mesmo episódio (antes o episódio 2 abria no minuto do 1).
      const [tNum, eNum] = this.numerosDoEpisodio();
      const mesmoEpisodio = !vod.isSeries ||
        (saved?.season === tNum && saved?.episode === eNum) ||
        // Gravado antes da 3.3.10 (pela posição na lista).
        (saved?.season === State.currentSeasonIndex + 1 && saved?.episode === State.currentEpisodeIndex + 1);
      if (saved && mesmoEpisodio && saved.position > 30 && (!saved.duration || saved.position / saved.duration < 0.95)) {
        console.info(`[PlayerScreen] Retomando reprodução em ${saved.position}s`);
        this.player.seek(saved.position);
      }

      this.isPlaying = true;
      this.startProgressTracker();
    } catch (e) {
      if (!atual()) return;
      LogoCarregando.esconder();
      console.warn('[PlayerScreen] Erro na fonte atual. Tentando failover automático...', e);
      this.failoverNextSource();
    }
  }

  leave() {
    this.entrada++;
    this.esquecerBusca();
    LogoCarregando.esconder();
    this.element.classList.add('hidden');
    this.osd.hide();
    this.sourceModal.close();
    this.subtitleModal.fechar();
    this.clearExternalSubtitles();
    this.hideNextEpisodePrompt();
    clearInterval(this.saveProgressTimer);
    this.saveProgressTimer = undefined;
    this.saveCurrentProgress();
    this.player.stop();
    const v = document.getElementById('tv-video') as HTMLVideoElement | null;
    limparModoTela(v);
    if (v) v.playbackRate = 1;
  }

  private buildActiveSources(baseUrls: string[], addonOpts: TvAddonStreamOption[]) {
    const urls: string[] = [];
    const opts: Array<TvAddonStreamOption | null> = [];
    for (let i = 0; i < baseUrls.length; i++) {
      const u = baseUrls[i];
      if (!u || u === PENDING_ADDON_STREAM_URL) continue;
      if (urls.indexOf(u) === -1) {
        const matched = addonOpts.find((o) => o.url === u) || null;
        urls.push(u);
        opts.push(matched);
      }
    }
    for (let i = 0; i < addonOpts.length; i++) {
      const opt = addonOpts[i];
      if (!opt || !opt.url) continue;
      if (urls.indexOf(opt.url) === -1) {
        urls.push(opt.url);
        opts.push(opt);
      }
    }
    this.activeSources = urls;
    this.activeSourceOptions = opts;
  }

  private clearExternalSubtitles() {
    clearInterval(this.subTimer);
    this.subTimer = undefined;
    this.currentSubCues = [];
    this.currentExtSubIndex = -1;
    this.subTextoEl.textContent = '';
  }

  private async activateExternalSubtitle(idx: number) {
    const sub = this.externalSubtitles[idx];
    if (!sub) return;
    this.clearExternalSubtitles();
    try {
      const res = await fetch(sub.url);
      if (!res.ok) return;
      const text = await res.text();
      this.currentSubCues = parseSubtitleCues(text);
      this.currentExtSubIndex = idx;
      this.player.setSubtitleTrack(-1);
      this.subTimer = setInterval(() => {
        const now = this.player.getCurrentTime();
        let activeText = '';
        for (let i = 0; i < this.currentSubCues.length; i++) {
          const cue = this.currentSubCues[i];
          if (now >= cue.start && now <= cue.end) {
            activeText = cue.text;
            break;
          }
        }
        if (this.subTextoEl.textContent !== activeText) {
          this.subTextoEl.textContent = activeText;
          this.subTextoEl.style.display = activeText ? '' : 'none';
        }
      }, 250);
    } catch {
      /* falha ao baixar legenda externa */
    }
  }

  /** Fontes que já falharam neste título; esgotadas, para de rodar em círculo. */
  private falhas = 0;
  private chaveAtual = '';
  /** O pulo automático da abertura vale uma vez por título. */
  private aberturaPulada = false;

  private tituloAtual = '';

  private failoverNextSource() {
    this.falhas++;
    if (this.falhas >= this.activeSources.length) {
      this.osd.setInfo(this.tituloAtual, 'Nenhuma fonte deste título abriu agora. Tente de novo mais tarde.');
      this.osd.show();
      return;
    }
    State.currentVariantIndex = (State.currentVariantIndex + 1) % this.activeSources.length;
    this.enter();
  }

  private startProgressTracker() {
    clearInterval(this.saveProgressTimer);
    this.saveProgressTimer = setInterval(() => {
      this.currentTime = this.posicaoAtual();
      this.duration = this.player.getDuration();
      this.osd.updateProgress(this.currentTime, this.duration);
      // A barra anda a cada 2 s; gravar na memória da TV, só a cada 10 s (e ao
      // pausar, sair ou trocar de episódio). Antes eram três gravações a cada
      // 2 s, cada uma relendo e reescrevendo tudo, no meio do vídeo.
      if (this.isPlaying) this.tempoAGravar += 2;
      if (++this.batidas % 5 === 0) this.saveCurrentProgress();

      // Pular abertura automático se configurado nas preferências
      const prefs = Storage.getPrefs();
      if (prefs.pularAutomatico && !this.aberturaPulada && this.currentTime >= 15 && this.currentTime <= 25) {
        // Pula os primeiros 85 segundos se for início padrão de abertura
        console.info('[PlayerScreen] Auto-skip de abertura acionado');
        this.seekDelta(85);
      }

      // Verifica fim do episódio para séries
      if (
        State.currentVOD?.isSeries &&
        this.temProximoEpisodio() &&
        this.duration > 0 &&
        this.currentTime >= this.duration - 20 &&
        !this.countdownTimer
      ) {
        this.promptNextEpisode();
      }
    }, 2000);
  }

  private saveCurrentProgress() {
    if (!State.currentVOD || this.currentTime < 10) return;
    // Estatísticas: o tempo de tela (a cada 2 s tocando) e a conclusão (passou de 90%).
    if (this.tempoAGravar > 0) { somarTempo(Math.min(120, this.tempoAGravar)); this.tempoAGravar = 0; }
    if (this.duration > 0 && this.currentTime / this.duration >= 0.9) {
      const serie = State.currentVOD.isSeries;
      // Pelos números de verdade do episódio, como a ficha confere (antes ia a
      // posição na lista, e o "visto" caía no vizinho quando faltava um episódio).
      const [t, e] = serie ? this.numerosDoEpisodio() : [undefined, undefined];
      marcarAssistido(State.currentVOD.title, t, e, this.duration);
    }
    const vod = State.currentVOD;
    // Episódio praticamente no fim (créditos) e há outro depois: o "Continuar"
    // passa a apontar para o próximo, do começo. Antes o progresso da série era
    // apagado aqui e ela sumia do "Continuar assistindo" (ou voltava para os
    // créditos do episódio já visto).
    if (vod.isSeries && this.duration > 0 && this.currentTime / this.duration > 0.95) {
      const proximo = this.proximoEpisodio();
      if (proximo) {
        const t = vod.seasons?.[proximo[0]];
        const e = t?.episodes?.[proximo[1]];
        Storage.apontarEpisodio({
          title: vod.title, position: 0, duration: 0, percent: 0, updatedAt: Date.now(),
          season: t?.seasonNumber || proximo[0] + 1, episode: e?.episodeNumber || proximo[1] + 1,
          tipo: 's',
          ...(vod.year ? { ano: String(vod.year) } : {}),
          ...this.dadosDoAddon(),
        });
        return;
      }
    }
    // Filme vai sem temporada (antes ia como T1:E1 e a conta o tratava como série);
    // série vai com os números de verdade, não a posição na lista.
    const [temporada, episodio] = vod.isSeries ? this.numerosDoEpisodio() : [0, 0];
    Storage.saveProgress({
      title: vod.title,
      position: this.currentTime,
      duration: this.duration,
      percent: this.duration > 0 ? Math.round((this.currentTime / this.duration) * 100) : 0,
      updatedAt: Date.now(),
      ...(vod.isSeries ? { season: temporada, episode: episodio } : {}),
      tipo: vod.isSeries ? 's' : 'f',
      ...(vod.year ? { ano: String(vod.year) } : {}),
      ...this.dadosDoAddon(),
    });
  }

  /** Ids e fonte do add-on, quando o que toca veio de um (para o Continuar voltar a ele). */
  private dadosDoAddon(): Partial<VODProgress> {
    const vod = State.currentVOD;
    if (!vod) return {};
    const idx = Math.min(State.currentVariantIndex, this.activeSources.length - 1);
    const opt = this.activeSourceOptions[idx] || null;
    const ids: Partial<VODProgress> = {
      ...(vod.tmdbId ? { tmdbId: vod.tmdbId } : {}),
      ...(vod.imdbId ? { imdbId: vod.imdbId } : {}),
      ...(vod.addonMetaId ? { addonMetaId: vod.addonMetaId } : {}),
      ...(vod.addonType ? { addonType: vod.addonType } : {}),
    };
    if (!opt) return ids;
    return { ...ids, addonFonte: { addon: opt.addonName, binge: opt.bingeGroup, url: opt.url } };
  }

  /** Temporada e episódio de verdade (números do acervo) do que está tocando. */
  private numerosDoEpisodio(): [number, number] {
    const t = State.currentVOD?.seasons?.[State.currentSeasonIndex];
    const e = t?.episodes?.[State.currentEpisodeIndex];
    return [t?.seasonNumber || State.currentSeasonIndex + 1, e?.episodeNumber || State.currentEpisodeIndex + 1];
  }

  /** Fonte, tamanho, cor, fundo e posição da legenda (Ajustes > Legendas). */
  private aplicarEstiloDaLegenda() {
    const e = estiloAtual();
    const tamanho = { pequena: 28, media: 36, grande: 48, enorme: 60 }[e.tamanho];
    const cor = { branco: '#ffffff', amarelo: '#ffe14d', ciano: '#4fe3d0', verde: '#7ee787' }[e.cor];
    const fonte = { padrao: 'inherit', classica: 'Georgia, serif', mono: 'monospace', arredondada: '"Trebuchet MS", sans-serif' }[e.fonte];
    // A caixa vai no texto (inline, uma por linha), não no bloco inteiro: no
    // bloco, de 84% da largura, ela aparecia mesmo sem fala e com o padding a
    // legenda passava da borda da tela nas TVs.
    const caixa = e.fundo === 'preto' ? '#000' : e.fundo === 'translucido' ? 'rgba(0,0,0,.72)' : '';
    const sombra = e.fundo === 'sombra' || e.fundo === 'nenhum' ? 'text-shadow:0 0 4px #000,0 0 4px #000,2px 2px 3px #000,-2px -2px 3px #000;' : 'text-shadow:none;';
    const posicao = e.posicao === 'topo' ? 'top:90px;' : e.posicao === 'alto' ? 'bottom:260px;' : 'bottom:120px;';
    this.subOverlayEl.style.cssText =
      `position:fixed; left:8%; right:8%; ${posicao} text-align:center; pointer-events:none; z-index:45; font-size:${tamanho}px; line-height:1.45; font-weight:700; color:${cor}; font-family:${fonte}; ${sombra} white-space:pre-line; overflow:hidden; max-height:40%;`;
    this.subTextoEl.style.cssText = caixa
      ? `background:${caixa}; padding:0 .35em; border-radius:6px; -webkit-box-decoration-break:clone; box-decoration-break:clone;`
      : '';
    if (!this.subTextoEl.textContent) this.subTextoEl.style.display = 'none';
  }

  /** Volta o filme ou o episódio para o começo, tocando. */
  doInicio() {
    this.aberturaPulada = true;
    this.hideNextEpisodePrompt();
    this.esquecerBusca();
    this.player.seek(0);
    this.currentTime = 0;
    if (!this.isPlaying) this.togglePlay();
    this.osd.updateProgress(0, this.duration);
    this.osd.show();
  }

  seekDelta(deltaSec: number) {
    // Quem avança ou volta manda na posição: o pulo automático não age mais neste título.
    this.aberturaPulada = true;
    // Antes do primeiro tique a duração ainda é 0, e o limite jogaria tudo para o começo.
    const duracao = this.duration || this.player.getDuration();
    // Toques seguidos somam a partir do alvo, não do que o player ainda informa.
    // Sem busca pendente parte de onde o vídeo está agora (o relógio da tela tem até 2 s de atraso).
    const agora = this.player.getCurrentTime();
    const base = this.alvoDaBusca !== null ? this.alvoDaBusca : agora > 0 ? agora : this.currentTime;
    const pedido = Math.max(0, base + deltaSec);
    const target = duracao > 0 ? Math.min(duracao, pedido) : pedido;
    this.alvoDaBusca = target;
    this.currentTime = target;
    this.osd.updateProgress(this.currentTime, this.duration);
    this.osd.show();
    // O primeiro toque vai na hora; os seguintes, em rajada, viram um pedido só
    // com o destino final (cada busca refaz o buffer da TV).
    clearTimeout(this.buscaAgendada);
    const espera = 350 - (Date.now() - this.buscaEnviadaEm);
    if (espera <= 0) this.enviarBusca();
    else this.buscaAgendada = setTimeout(() => this.enviarBusca(), espera);
  }

  private enviarBusca() {
    if (this.alvoDaBusca === null) return;
    this.buscaEnviadaEm = Date.now();
    this.player.seek(this.alvoDaBusca);
  }

  private esquecerBusca() {
    clearTimeout(this.buscaAgendada);
    this.alvoDaBusca = null;
    this.buscaEnviadaEm = 0;
  }

  /** A posição para mostrar e salvar: durante uma busca vale o alvo, não o que o player informa. */
  private posicaoAtual(): number {
    const real = this.player.getCurrentTime();
    if (this.alvoDaBusca === null) return real;
    const pendente = Date.now() - this.buscaEnviadaEm < 350;
    // Chegou perto do alvo (o player para no quadro-chave anterior), ou passaram
    // 8 s sem chegar: volta a valer o que o player informa.
    const chegou = !pendente && Math.abs(real - this.alvoDaBusca) <= 6;
    const desistiu = !pendente && Date.now() - this.buscaEnviadaEm > 8000;
    if (chegou || desistiu) { this.alvoDaBusca = null; return real; }
    return this.alvoDaBusca;
  }

  togglePlay() {
    if (this.isPlaying) {
      this.player.pause();
      this.isPlaying = false;
      this.gravarAgora();
    } else {
      this.player.resume();
      this.isPlaying = true;
    }
    this.osd.setPlaying(this.isPlaying);
    this.osd.show();
  }

  selectAudio() {
    // Lista as faixas do vídeo (antes só trocava às cegas para a faixa 1).
    const faixas = State.faixasAudio;
    if (faixas.length < 2) {
      this.osd.setInfo(this.tituloAtual, faixas.length === 1 ? 'Este vídeo tem uma faixa de áudio só' : 'Faixas de áudio indisponíveis neste vídeo');
      this.osd.show();
      return;
    }
    this.subtitleModal.abrir('Áudio', faixas.map((f, i) => ({
      rotulo: f.name || f.language || `Faixa ${i + 1}`,
      marcada: i === this.faixaAudio,
      aoEscolher: () => { this.faixaAudio = i; this.player.setAudioTrack(f.index ?? i); },
    })));
  }

  private faixaAudio = 0;
  private faixaLegenda = -1;
  private buscandoLegendas = false;
  private velocidade = 1;

  selectTela() {
    const atual = modoTelaAtual();
    this.subtitleModal.abrir('Tela', MODOS_TELA.map((m) => ({
      rotulo: `${m.nome}  ·  ${m.sobre}`,
      marcada: m.id === atual,
      aoEscolher: () => {
        guardarModoTela(m.id);
        aplicarModoTela(document.getElementById('tv-video') as HTMLVideoElement | null, m.id);
      },
    })));
  }

  selectVelocidade(recusada?: number) {
    const opcoes = [0.5, 0.75, 1, 1.25, 1.5, 2];
    const nome = (v: number) => (v === 1 ? 'Normal (1×)' : `${String(v).replace('.', ',')}×`);
    // Samsung: o vídeo roda no AVPlay e só ele muda a velocidade (o <video> é só a janela).
    const titulo = recusada ? `Velocidade · ${nome(recusada)} não funciona neste vídeo nesta TV` : 'Velocidade';
    this.subtitleModal.abrir(titulo, opcoes.map((v) => ({
      rotulo: nome(v),
      marcada: v === this.velocidade,
      aoEscolher: () => {
        const el = document.getElementById('tv-video') as HTMLVideoElement | null;
        const ok = this.player.setVelocidade ? this.player.setVelocidade(v) : true;
        if (!this.player.setVelocidade && el) el.playbackRate = v;
        if (!ok) {
          setTimeout(() => this.selectVelocidade(v), 0);
          return;
        }
        this.velocidade = v;
      },
    })));
  }

  selectEpisodios() {
    const vod = State.currentVOD;
    const temporadas = vod?.seasons || [];
    if (!vod?.isSeries || temporadas.length === 0) return;
    const esc = (t: unknown) => String(t ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]!));
    const abrirTemporadas = () => {
      this.subtitleModal.abrir('Temporadas', temporadas.map((t, si) => ({
        rotulo: `Temporada ${t.seasonNumber ?? si + 1}  ·  ${t.episodes.length} episódios`,
        marcada: si === State.currentSeasonIndex,
        aoEscolher: () => { setTimeout(() => abrirEpisodios(si), 0); },
      })));
    };
    // Lista no jeito dos streamings: imagem, número, título, duração e sinopse de cada
    // episódio; o que está tocando vem marcado e com a barra de quanto já foi visto.
    const abrirEpisodios = async (si: number) => {
      // Nomes, imagens e sinopses reais (TMDB), se ainda não vieram para esta temporada.
      await Api.fetchTMDBSeason(vod, si).catch(() => false);
      if (State.currentScreen !== 'player' || State.currentVOD !== vod) return;
      const t = temporadas[si];
      const visto = this.duration > 0 ? Math.max(0, Math.min(100, Math.round((this.posicaoAtual() / this.duration) * 100))) : 0;
      const opcoes: OpcaoEscolha[] = t.episodes.map((ep, i) => {
        const tocando = si === State.currentSeasonIndex && i === State.currentEpisodeIndex;
        const num = ep.episodeNumber ?? i + 1;
        const nome = ep.title && !/^epis[óo]dio\s*\d+$/i.test(ep.title.trim()) ? ep.title : `Episódio ${num}`;
        return {
          rotulo: nome,
          marcada: tocando,
          classe: 'tv-ep',
          html: `
            <span class="tv-ep-capa">
              ${ep.thumb ? `<img src="${esc(ep.thumb)}" loading="lazy" decoding="async" alt="" onerror="this.style.display='none'" />` : ''}
              <span class="tv-ep-num">${num}</span>
              ${!tocando && ehAssistido(vod.title, t.seasonNumber ?? si + 1, num) ? '<span class="tv-ep-visto">✓</span>' : ''}
              ${tocando ? `<span class="tv-ep-barra"><span style="width:${visto}%"></span></span>` : ''}
            </span>
            <span class="tv-ep-texto">
              <span class="tv-ep-linha"><span class="tv-ep-nome">${esc(nome)}</span>${ep.duracao ? `<span class="tv-ep-dur">${esc(ep.duracao)}</span>` : ''}</span>
              ${tocando ? '<span class="tv-ep-agora">Assistindo agora</span>' : ''}
              ${ep.overview ? `<span class="tv-ep-sinopse">${esc(ep.overview)}</span>` : ''}
            </span>`,
          aoEscolher: () => { if (!tocando) { State.currentSeasonIndex = si; this.switchEpisode(i); } },
        };
      });
      if (temporadas.length > 1) {
        opcoes.unshift({
          rotulo: '', marcada: false, classe: 'tv-ep-temporada',
          html: `<span>Temporada ${t.seasonNumber ?? si + 1}</span><span class="tv-ep-trocar">Trocar de temporada</span>`,
          aoEscolher: () => { setTimeout(abrirTemporadas, 0); },
        });
      }
      this.subtitleModal.abrir(temporadas.length > 1 ? vod.title : `Temporada ${t.seasonNumber ?? si + 1}`, opcoes, 'tv-escolha-eps');
    };
    // Abre direto na temporada que está tocando; trocar de temporada é a primeira linha.
    abrirEpisodios(Math.min(State.currentSeasonIndex, temporadas.length - 1));
  }

  /** Botão Próximo: vai ao episódio seguinte (ou à primeira da próxima temporada). */
  proximoManual() {
    const temporadas = State.currentVOD?.seasons || [];
    const t = temporadas[State.currentSeasonIndex];
    if (!t) return;
    if (State.currentEpisodeIndex + 1 < t.episodes.length) {
      this.switchEpisode(State.currentEpisodeIndex + 1);
    } else if (State.currentSeasonIndex + 1 < temporadas.length) {
      State.currentSeasonIndex++;
      this.switchEpisode(0);
    } else {
      this.osd.setInfo(this.tituloAtual, 'Este é o último episódio');
      this.osd.show();
    }
  }

  selectSubtitle() {
    const opcoes: OpcaoEscolha[] = [
      {
        rotulo: 'Desativar legendas',
        marcada: this.currentExtSubIndex === -1 && this.faixaLegenda === -1,
        aoEscolher: () => {
          this.clearExternalSubtitles();
          this.faixaLegenda = -1;
          this.player.setSubtitleTrack(-1);
        },
      },
    ];

    // Legendas embutidas: só as que o vídeo tem de verdade. Antes havia uma
    // opção fixa "Faixa interna (Track 1)" que aparecia sempre e, na maioria
    // dos vídeos, não fazia nada.
    State.faixasLegenda.forEach((f, i) => {
      opcoes.push({
        rotulo: `${f.name || f.language || `Legenda ${i + 1}`} · do vídeo`,
        marcada: this.faixaLegenda === i,
        aoEscolher: () => {
          this.clearExternalSubtitles();
          this.faixaLegenda = i;
          this.player.setSubtitleTrack(f.index ?? i);
        },
      });
    });

    for (let i = 0; i < this.externalSubtitles.length; i++) {
      const idx = i;
      const sub = this.externalSubtitles[i];
      opcoes.push({
        rotulo: sub.label,
        marcada: this.currentExtSubIndex === idx,
        aoEscolher: () => {
          this.faixaLegenda = -1;
          this.activateExternalSubtitle(idx);
        },
      });
    }

    if (opcoes.length === 1) {
      // A lista vem da rede e pode ainda estar a caminho.
      this.osd.setInfo(this.tituloAtual, this.buscandoLegendas ? 'Buscando legendas, tente de novo em instantes' : 'Nenhuma legenda encontrada para este vídeo');
      this.osd.show();
      return;
    }

    this.subtitleModal.abrir('Legendas', opcoes);
  }

  openSources() {
    if (this.activeSources.length === 0) return;
    const title = State.currentVOD?.title || 'Título';
    const modalOptions: (SourceModalOption | string)[] = this.activeSources.map((url, idx) => {
      const opt = this.activeSourceOptions[idx];
      return opt
        ? {
            url,
            label: opt.label,
            detail: opt.detail,
            badge: opt.badge || opt.addonName,
          }
        : { url, label: `Fonte ${idx + 1}`, quality: 'HD' };
    });
    this.sourceModal.open(title, modalOptions, State.currentVariantIndex, (idx) => {
      this.userPickedVariantExplicitly = true;
      this.preferredBingeGroup = this.activeSourceOptions[idx]?.bingeGroup;
      State.currentVariantIndex = idx;
      this.enter();
    });
  }

  switchEpisode(epIdx: number) {
    // O tempo do episódio anterior não pode ser salvo como se fosse deste.
    this.esquecerBusca();
    this.currentTime = 0;
    this.duration = 0;
    State.currentEpisodeIndex = epIdx;
    State.currentVariantIndex = 0;
    this.apontarParaEste();
    this.enter();
  }

  private promptNextEpisode() {
    const countdownEl = this.nextEpisodeOverlay.querySelector<HTMLElement>('#tv-next-ep-countdown');
    let timeLeft = 10;
    this.nextEpisodeOverlay.classList.remove('hidden');
    SpatialNav.setTrap(this.nextEpisodeOverlay);

    const btn = this.nextEpisodeOverlay.querySelector<HTMLElement>('#btn-next-now');
    if (btn) SpatialNav.focus(btn);

    this.countdownTimer = setInterval(() => {
      timeLeft--;
      if (countdownEl) countdownEl.textContent = `Iniciando em ${timeLeft} segundos...`;
      if (timeLeft <= 0) {
        this.hideNextEpisodePrompt();
        this.playNextEpisode();
      }
    }, 1000);
  }

  private hideNextEpisodePrompt() {
    clearInterval(this.countdownTimer);
    this.countdownTimer = undefined;
    this.nextEpisodeOverlay.classList.add('hidden');
    SpatialNav.setTrap(null);
  }

  /** Trocou de episódio: o "Continuar" já passa a apontar para ele, do começo. */
  private apontarParaEste() {
    const vod = State.currentVOD;
    if (!vod || !vod.isSeries) return;
    const [t, e] = this.numerosDoEpisodio();
    Storage.apontarEpisodio({
      title: vod.title, position: 0, duration: 0, percent: 0, updatedAt: Date.now(),
      season: t, episode: e, tipo: 's',
      ...(vod.year ? { ano: String(vod.year) } : {}),
      ...(vod.tmdbId ? { tmdbId: vod.tmdbId } : {}), ...(vod.imdbId ? { imdbId: vod.imdbId } : {}),
      ...(vod.addonMetaId ? { addonMetaId: vod.addonMetaId } : {}), ...(vod.addonType ? { addonType: vod.addonType } : {}),
    });
  }

  /** Lê a posição do player e grava o progresso na hora (pausa, app em segundo plano). */
  private gravarAgora() {
    if (!this.saveProgressTimer) return; // nada tocando ainda
    this.currentTime = this.posicaoAtual();
    this.duration = this.player.getDuration() || this.duration;
    this.saveCurrentProgress();
  }

  /**
   * O vídeo chegou ao fim. Antes ninguém ouvia este aviso: o filme ficava
   * parado no último quadro, com o botão "Pausar", até a pessoa apertar Voltar.
   */
  private aoTerminar() {
    const vod = State.currentVOD;
    if (State.currentScreen !== 'player' || !vod) return;
    const dur = this.player.getDuration() || this.duration;
    // Fonte que cai no meio também avisa "fim": só vale perto do fim de verdade.
    if (dur > 0 && Math.max(this.player.getCurrentTime(), this.currentTime) < dur - 30) return;
    if (dur > 0) {
      this.currentTime = dur;
      this.duration = dur;
      this.saveCurrentProgress(); // marca como visto; série aponta para o próximo
    }
    if (this.countdownTimer) return; // o aviso de próximo episódio já está contando
    if (vod.isSeries && this.temProximoEpisodio()) { this.playNextEpisode(); return; }
    State.setScreen('ficha');
  }

  /** Posições (temporada, episódio) do episódio seguinte, ou null no último. */
  private proximoEpisodio(): [number, number] | null {
    const temporadas = State.currentVOD?.seasons || [];
    const t = temporadas[State.currentSeasonIndex];
    if (!t) return null;
    if (State.currentEpisodeIndex + 1 < t.episodes.length) return [State.currentSeasonIndex, State.currentEpisodeIndex + 1];
    if (State.currentSeasonIndex + 1 < temporadas.length && temporadas[State.currentSeasonIndex + 1].episodes.length > 0) return [State.currentSeasonIndex + 1, 0];
    return null;
  }

  /** Há episódio depois deste (na temporada ou na seguinte)? Sem isto o último episódio voltava ao primeiro. */
  private temProximoEpisodio(): boolean {
    const temporadas = State.currentVOD?.seasons || [];
    const t = temporadas[State.currentSeasonIndex];
    if (!t) return false;
    return State.currentEpisodeIndex + 1 < t.episodes.length || State.currentSeasonIndex + 1 < temporadas.length;
  }

  private playNextEpisode() {
    const temporadas = State.currentVOD?.seasons || [];
    const t = temporadas[State.currentSeasonIndex];
    if (t && State.currentEpisodeIndex + 1 >= t.episodes.length && State.currentSeasonIndex + 1 < temporadas.length) {
      State.currentSeasonIndex++;
      State.currentEpisodeIndex = 0;
    } else {
      State.currentEpisodeIndex++;
    }
    this.currentTime = 0;
    this.duration = 0;
    State.currentVariantIndex = 0;
    this.apontarParaEste();
    this.enter();
  }

  private setupNextEpisodeButtons() {
    const playNowBtn = this.nextEpisodeOverlay.querySelector<HTMLElement>('#btn-next-now');
    const cancelBtn = this.nextEpisodeOverlay.querySelector<HTMLElement>('#btn-next-cancel');

    playNowBtn?.addEventListener('click', () => {
      this.hideNextEpisodePrompt();
      this.playNextEpisode();
    });

    cancelBtn?.addEventListener('click', () => {
      this.hideNextEpisodePrompt();
    });
  }

  private handleKeyDown(e: KeyboardEvent) {
    if (State.currentScreen !== 'player') return;
    // O OK que acabou de escolher uma opção num painel já foi tratado: não pausa o vídeo.
    if ((e.keyCode === 13 || e.key === 'Enter') && painelFechouHa() < 350) {
      e.preventDefault();
      return;
    }

    if (
      this.sourceModal.isOpen() ||
      this.subtitleModal.aberta() ||
      this.osd.menuAberto() ||
      !this.nextEpisodeOverlay.classList.contains('hidden')
    ) {
      if (e.keyCode === 10009 || e.keyCode === 461 || e.keyCode === 8 || e.keyCode === 27) {
        e.preventDefault();
        e.stopImmediatePropagation();
        // O menu da engrenagem fecha sozinho; os painéis e o aviso, juntos.
        if (this.osd.menuAberto()) { this.osd.fecharMenu(); return; }
        this.sourceModal.close();
        this.subtitleModal.fechar();
        this.hideNextEpisodePrompt();
      }
      return;
    }

    const key = e.keyCode;
    // Botões de mídia do controle (Samsung e LG): tocar, pausar, avançar, voltar, parar, próximo.
    const nome = e.key || '';
    const midia =
      key === 10252 || nome === 'MediaPlayPause' ? 'alternar'
      : key === 415 || nome === 'MediaPlay' ? 'tocar'
      : key === 19 || nome === 'MediaPause' || nome === 'Pause' ? 'pausar'
      : key === 417 || nome === 'MediaFastForward' ? 'avancar'
      : key === 412 || nome === 'MediaRewind' ? 'voltar'
      : key === 413 || nome === 'MediaStop' ? 'parar'
      : key === 10233 || nome === 'MediaTrackNext' ? 'proximo'
      : key === 10232 || nome === 'MediaTrackPrevious' ? 'anterior'
      : null;
    if (midia) {
      e.preventDefault();
      e.stopPropagation();
      if (midia === 'alternar') this.togglePlay();
      else if (midia === 'tocar') { if (!this.isPlaying) this.togglePlay(); else this.osd.show(); }
      else if (midia === 'pausar') { if (this.isPlaying) this.togglePlay(); else this.osd.show(); }
      else if (midia === 'avancar') { this.osd.focusSeekbar(); this.seekDelta(30); }
      else if (midia === 'voltar') { this.osd.focusSeekbar(); this.seekDelta(-10); }
      else if (midia === 'parar') State.setScreen('ficha');
      else if (midia === 'proximo') { if (State.currentVOD?.isSeries && this.temProximoEpisodio()) this.playNextEpisode(); else this.seekDelta(60); }
      else if (midia === 'anterior') this.seekDelta(-60);
      return;
    }
    const isLeft = key === 37 || e.key === 'ArrowLeft' || e.key === 'Left';
    const isUp = key === 38 || e.key === 'ArrowUp' || e.key === 'Up';
    const isRight = key === 39 || e.key === 'ArrowRight' || e.key === 'Right';
    const isDown = key === 40 || e.key === 'ArrowDown' || e.key === 'Down';
    const isEnter = key === 13 || e.key === 'Enter';
    const isBack = key === 10009 || key === 461 || key === 8 || key === 27 || e.key === 'Escape' || e.key === 'Backspace';

    const osdVisible = this.osd.isVisible();
    const onSeekbar = osdVisible && this.osd.isSeekbarFocused();
    const onButtons = osdVisible && this.osd.isButtonFocused();

    if (isDown) {
      e.preventDefault();
      e.stopPropagation();
      this.osd.show();
      if (!osdVisible || (!onSeekbar && !onButtons)) {
        // Primeiro toque para baixo: foca na barra de progresso
        this.osd.focusSeekbar();
      } else if (onSeekbar) {
        // Já na barra de progresso: desce para as opções de baixo
        this.osd.focusFirstButton();
      }
    } else if (isUp) {
      e.preventDefault();
      e.stopPropagation();
      this.osd.show();
      if (!osdVisible || (!onSeekbar && !onButtons) || onButtons) {
        // Das opções de baixo (ou sem foco): sobe para a barra de progresso
        this.osd.focusSeekbar();
      }
    } else if (isLeft || isRight) {
      e.preventDefault();
      e.stopPropagation();
      this.osd.show();
      if (onButtons) {
        // Foco nas opções de baixo: navega apenas entre os botões, NUNCA avança ou volta o vídeo
        const buttons = this.osd.getButtons();
        const current = SpatialNav.getCurrent();
        const idx = current ? buttons.indexOf(current) : -1;
        if (idx >= 0) {
          const nextIdx = isLeft ? Math.max(0, idx - 1) : Math.min(buttons.length - 1, idx + 1);
          SpatialNav.focus(buttons[nextIdx], false);
        } else if (buttons.length > 0) {
          SpatialNav.focus(buttons[0], false);
        }
      } else {
        // Foco na barra de progresso (ou sem foco nas opções): foca na barra e avança/volta o vídeo
        this.osd.focusSeekbar();
        this.seekDelta(isLeft ? -10 : 10);
      }
    } else if (isEnter) {
      e.preventDefault();
      e.stopPropagation();
      if (onButtons) {
        this.osd.show();
        SpatialNav.getCurrent()?.click();
      } else {
        this.osd.show();
        this.osd.focusSeekbar();
        this.togglePlay();
      }
    } else if (isBack) {
      e.preventDefault();
      // Para aqui: o tratador geral de teclas vinha logo depois, via a tela já
      // como "ficha" e voltava mais uma. Um Voltar no player caía no Início.
      e.stopImmediatePropagation();
      State.setScreen('ficha');
    }
  }
}
