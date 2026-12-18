/**
 * Gerenciador de Armazenamento Local e Preferências Persistentes.
 * Guarda configurações, progresso de VOD ("Continuar Assistindo"),
 * canais/filmes favoritos e histórico.
 */

import type { Json } from './json';
import { chaveTitulo, gravarRegistro, lerRegistro } from '../../../src/conta/remocoes';
import { idAtivo } from '../../../src/perfis/perfis';

/** Tipo e ano de um título favorito (a lista de favoritos guarda só o nome). */
export interface InfoTitulo { tipo: 'f' | 's'; ano: string }

/** A letra do título no formato do Saimo: a primeira, sem acento, em maiúscula; o resto em `#`. */
export function letraDoTitulo(titulo: string): string {
  const c = String(titulo || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim().charAt(0).toUpperCase();
  return /[A-Z]/.test(c) ? c : '#';
}

/** Anota no registro do perfil ativo o que saiu daqui (para a Conta Saimo não trazer de volta). */
function anotar(f: (r: ReturnType<typeof lerRegistro>, agora: number) => void): void {
  try {
    const id = idAtivo();
    const r = lerRegistro(id);
    f(r, Date.now());
    gravarRegistro(id, r);
  } catch { /* sem armazenamento: segue */ }
}

export interface VODProgress {
  title: string;
  position: number;      // segundos assistidos
  duration: number;      // duração total em segundos
  percent: number;       // 0 a 100
  updatedAt: number;     // timestamp
  season?: number;
  episode?: number;
  episodeTitle?: string;
  url?: string;
  /** Filme ou série (antes da 3.3.10 os filmes iam com temporada 1 e episódio 1). */
  tipo?: 'f' | 's';
  ano?: string;
  letra?: string;
  /**
   * Visto por um add-on: os ids dele (kitsu:…, tt…) e qual fonte tocou, para
   * o "Continuar assistindo" voltar ao mesmo add-on e ao mesmo link.
   */
  tmdbId?: number;
  imdbId?: string;
  addonMetaId?: string;
  addonType?: 'movie' | 'series';
  addonFonte?: { addon: string; binge?: string; url: string };
}

export interface TVPreferences {
  abrirEm: 'canal' | 'inicio';
  zeroDelay: 'off' | 'equilibrado' | 'agressivo';
  audioInteligente: boolean;
  upscaling: 'off' | 'hd' | '4k';
  versaoAudio: 'dub' | 'leg';
  proximoAutomatico: boolean;
  pularAutomatico: boolean;
  tamanhoLegenda: number; // 0=pequeno, 1=normal, 2=grande, 3=enorme
  legendaFundo: boolean;
  ultimoCanal: string;
  urlCanais: string;
  urlFilmes: string;
}

const DEFAULT_PREFS: TVPreferences = {
  abrirEm: 'inicio',
  zeroDelay: 'off',
  audioInteligente: true,
  upscaling: 'off',
  versaoAudio: 'dub',
  proximoAutomatico: true,
  pularAutomatico: false,
  tamanhoLegenda: 1,
  legendaFundo: true,
  ultimoCanal: '',
  urlCanais: '',
  urlFilmes: '',
};

export class Storage {
  private static PREFS_KEY = 'saimo_tv_prefs';
  private static PROGRESS_KEY = 'saimo_tv_vod_progress';
  private static FAV_CHANNELS_KEY = 'saimo_tv_fav_channels';
  private static FAV_VOD_KEY = 'saimo_tv_fav_vod';
  /** Tipo e ano de cada título favorito, pelo nome (vale para todos os perfis). */
  private static FAV_VOD_INFO_KEY = 'saimo_tv_fav_vod_info';
  private static CACHED_DESTAQUES_KEY = 'saimo_tv_cached_destaques';
  private static CACHED_CHANNELS_KEY = 'saimo_tv_cached_channels';

  // Fonte escolhida (ou a que tocou) em cada canal, pelo nome do canal.
  private static FONTE_CANAL_KEY = 'saimo_tv_fonte_canal';

  /** Guarda o endereço, não o número: as fontes mudam de ordem e saem da lista. */
  static getFonteCanal(canal: string, urls: string[]): number {
    try {
      const mapa = JSON.parse(localStorage.getItem(this.FONTE_CANAL_KEY) || '{}');
      const v = mapa[canal];
      // Versões antigas guardavam a posição.
      if (typeof v === 'number') return v >= 0 && v < urls.length ? v : 0;
      return Math.max(0, urls.indexOf(v));
    } catch {
      return 0;
    }
  }

  static setFonteCanal(canal: string, url: string | undefined) {
    try {
      const mapa = JSON.parse(localStorage.getItem(this.FONTE_CANAL_KEY) || '{}');
      if (!url || mapa[canal] === url) return;
      mapa[canal] = url;
      localStorage.setItem(this.FONTE_CANAL_KEY, JSON.stringify(mapa));
    } catch { /* melhor esforço: segue sem */ }
  }

  // O último canal é de cada perfil (o resto dos ajustes vale para o aparelho todo).
  // Chave própria, que o módulo de perfis separa por perfil; quem já tinha o canal
  // guardado nos ajustes (perfil principal, versões anteriores) continua com ele.
  private static ULTIMO_CANAL_KEY = 'saimo_tv_ultimo_canal';

  static getPrefs(): TVPreferences {
    let prefs: TVPreferences = { ...DEFAULT_PREFS };
    try {
      const data = localStorage.getItem(this.PREFS_KEY);
      if (data) prefs = { ...DEFAULT_PREFS, ...JSON.parse(data) };
      // 3.5.7: Zero Delay vem desligado; quem estava com ele ligado volta ao desligado uma vez.
      if (localStorage.getItem('saimo_zero_delay_off_v1') !== '1') {
        localStorage.setItem('saimo_zero_delay_off_v1', '1');
        if (prefs.zeroDelay !== 'off') {
          prefs.zeroDelay = 'off';
          if (data) localStorage.setItem(this.PREFS_KEY, JSON.stringify({ ...JSON.parse(data), zeroDelay: 'off' }));
        }
      }
      // 3.3.4: "pular aberturas" passou a vir desligado; quem tinha o padrão antigo volta ao desligado uma vez.
      if (localStorage.getItem('saimo_pular_padrao_v2') !== '1') {
        localStorage.setItem('saimo_pular_padrao_v2', '1');
        if (prefs.pularAutomatico) {
          prefs.pularAutomatico = false;
          if (data) localStorage.setItem(this.PREFS_KEY, JSON.stringify({ ...JSON.parse(data), pularAutomatico: false }));
        }
      }
    } catch { /* melhor esforço: segue sem */ }
    try {
      const ultimo = localStorage.getItem(this.ULTIMO_CANAL_KEY);
      if (ultimo !== null) prefs.ultimoCanal = ultimo;
      else if (localStorage.getItem('saimo-perfil-ativo') && localStorage.getItem('saimo-perfil-ativo') !== 'principal') prefs.ultimoCanal = '';
    } catch { /* melhor esforço: segue sem */ }
    return prefs;
  }

  static savePrefs(prefs: Partial<TVPreferences>) {
    try {
      if (typeof prefs.ultimoCanal === 'string') localStorage.setItem(this.ULTIMO_CANAL_KEY, prefs.ultimoCanal);
      const current = this.getPrefs();
      const updated = { ...current, ...prefs };
      localStorage.setItem(this.PREFS_KEY, JSON.stringify(updated));
    } catch { /* melhor esforço: segue sem */ }
  }

  // Progresso de Filmes e Episódios (Continuar Assistindo)
  static getProgress(title: string): VODProgress | null {
    const all = this.getAllProgress();
    return all[title] || null;
  }

  static getAllProgress(): Record<string, VODProgress> {
    try {
      const data = localStorage.getItem(this.PROGRESS_KEY);
      if (data) return JSON.parse(data);
    } catch { /* melhor esforço: segue sem */ }
    return {};
  }

  // Já assistidos (filtro do On Demand): o progresso some ao terminar, então isto guarda à parte.
  private static readonly ASSISTIDOS_KEY = 'saimo_assistidos';

  static chaveAssistido(titulo: string, serie: boolean): string {
    return `${serie ? 's' : 'f'}|${titulo.replace(/\s*\(?(19|20)\d{2}\)?\s*$/, '').trim().toLowerCase()}`;
  }

  static getAssistidos(): Set<string> {
    try {
      const data = localStorage.getItem(this.ASSISTIDOS_KEY);
      if (data) return new Set(JSON.parse(data));
    } catch { /* melhor esforço: segue sem */ }
    return new Set();
  }

  private static marcarAssistido(prog: VODProgress) {
    try {
      const serie = (prog.tipo ?? (prog.season && prog.episode ? 's' : 'f')) === 's';
      // Série: qualquer episódio tocado conta; filme: só perto do fim.
      if (!serie && !(prog.duration > 0 && prog.position / prog.duration >= 0.9)) return;
      const todos = this.getAssistidos();
      const chave = this.chaveAssistido(prog.title, serie);
      if (todos.has(chave)) return;
      todos.add(chave);
      localStorage.setItem(this.ASSISTIDOS_KEY, JSON.stringify([...todos]));
    } catch { /* melhor esforço: segue sem */ }
  }

  static saveProgress(prog: VODProgress) {
    this.marcarAssistido(prog);
    try {
      const all = this.getAllProgress();
      // Não salva se viu menos de 30 segundos ou se já terminou (mais de 95%)
      if (prog.position < 30 || (prog.duration > 0 && prog.position / prog.duration > 0.95)) {
        if (prog.duration > 0 && prog.position / prog.duration > 0.95) {
          delete all[prog.title];
          localStorage.setItem(this.PROGRESS_KEY, JSON.stringify(all));
        }
        return;
      }
      prog.percent = Math.round((prog.position / prog.duration) * 100);
      prog.updatedAt = Date.now();
      // Ano e letra que vieram da Conta Saimo ficam quando o player não os traz.
      const antes = all[prog.title] as VODProgress | undefined;
      all[prog.title] = {
        ...(antes?.ano ? { ano: antes.ano } : {}), ...(antes?.letra ? { letra: antes.letra } : {}), ...(antes?.tipo ? { tipo: antes.tipo } : {}),
        ...prog,
      };
      localStorage.setItem(this.PROGRESS_KEY, JSON.stringify(all));
    } catch { /* melhor esforço: segue sem */ }
  }

  /**
   * Série: marca de qual episódio continuar, do começo (posição 0). Usado quando
   * o episódio anterior terminou; `saveProgress` não serve, porque ignora quem
   * viu menos de 30 segundos.
   */
  static apontarEpisodio(prog: VODProgress) {
    try {
      const all = this.getAllProgress();
      const antes = all[prog.title] as VODProgress | undefined;
      if (antes && antes.season === prog.season && antes.episode === prog.episode) return;
      all[prog.title] = { ...(antes?.ano ? { ano: antes.ano } : {}), ...(antes?.letra ? { letra: antes.letra } : {}), ...prog };
      localStorage.setItem(this.PROGRESS_KEY, JSON.stringify(all));
    } catch { /* melhor esforço: segue sem */ }
  }

  static removeProgress(title: string) {
    try {
      const all = this.getAllProgress();
      const p = all[title];
      // Tirado do "Continue assistindo" aqui: os outros aparelhos tiram também.
      if (p) {
        const tipo = p.tipo ?? (this.getFavoriteVODInfo(title)?.tipo) ?? (p.season && p.episode ? 's' : 'f');
        anotar((r, agora) => { r.prog.push({ tipo, titulo: title, ano: p.ano || '', em: agora }); });
      }
      delete all[title];
      localStorage.setItem(this.PROGRESS_KEY, JSON.stringify(all));
    } catch { /* melhor esforço: segue sem */ }
  }

  // Favoritos
  static getFavoriteChannels(): Set<string> {
    try {
      const data = localStorage.getItem(this.FAV_CHANNELS_KEY);
      if (data) return new Set(JSON.parse(data));
    } catch { /* melhor esforço: segue sem */ }
    return new Set();
  }

  static toggleFavoriteChannel(name: string): boolean {
    const favs = this.getFavoriteChannels();
    const isFav = favs.has(name);
    if (isFav) favs.delete(name);
    else favs.add(name);
    anotar((r, agora) => {
      if (isFav) { r.canal.push({ nome: name, em: agora }); delete r.canalEm[name]; }
      else { r.canalEm[name] = agora; r.canal = r.canal.filter((x) => x.nome !== name); }
    });
    localStorage.setItem(this.FAV_CHANNELS_KEY, JSON.stringify(Array.from(favs)));
    return !isFav;
  }

  static getFavoriteVOD(): Set<string> {
    try {
      const data = localStorage.getItem(this.FAV_VOD_KEY);
      if (data) return new Set(JSON.parse(data));
    } catch { /* melhor esforço: segue sem */ }
    return new Set();
  }

  static getFavoriteVODInfo(title: string): InfoTitulo | null {
    try {
      const m = JSON.parse(localStorage.getItem(this.FAV_VOD_INFO_KEY) || '{}');
      const v = m && m[title];
      return v && (v.tipo === 'f' || v.tipo === 's') ? { tipo: v.tipo, ano: String(v.ano || '') } : null;
    } catch { return null; }
  }

  static setFavoriteVODInfo(title: string, info: InfoTitulo) {
    try {
      const m = JSON.parse(localStorage.getItem(this.FAV_VOD_INFO_KEY) || '{}') || {};
      const atual = m[title];
      if (atual && atual.tipo === info.tipo && (atual.ano || '') === (info.ano || '')) return;
      m[title] = { tipo: info.tipo, ano: info.ano || '' };
      localStorage.setItem(this.FAV_VOD_INFO_KEY, JSON.stringify(m));
    } catch { /* cheio: segue */ }
  }

  /** `info`: filme ou série e o ano, para o favorito casar com o mesmo título nos outros aparelhos. */
  static toggleFavoriteVOD(title: string, info?: InfoTitulo): boolean {
    const favs = this.getFavoriteVOD();
    const isFav = favs.has(title);
    if (isFav) favs.delete(title);
    else favs.add(title);
    if (info) this.setFavoriteVODInfo(title, info);
    const x = info ?? this.getFavoriteVODInfo(title) ?? { tipo: 'f' as const, ano: '' };
    anotar((r, agora) => {
      const k = chaveTitulo({ tipo: x.tipo, titulo: title, ano: x.ano });
      if (isFav) { r.fav.push({ tipo: x.tipo, titulo: title, ano: x.ano, em: agora }); delete r.favEm[k]; }
      else { r.favEm[k] = agora; r.fav = r.fav.filter((f) => chaveTitulo(f) !== k); }
    });
    localStorage.setItem(this.FAV_VOD_KEY, JSON.stringify(Array.from(favs)));
    return !isFav;
  }

  // Cache instantâneo para Boot Zero-Delay
  static getCachedDestaques(): Json[] | null {
    try {
      const data = localStorage.getItem(this.CACHED_DESTAQUES_KEY);
      if (data) return JSON.parse(data);
    } catch { /* melhor esforço: segue sem */ }
    return null;
  }

  static setCachedDestaques(destaques: Json[]) {
    try {
      localStorage.setItem(this.CACHED_DESTAQUES_KEY, JSON.stringify(destaques));
    } catch { /* melhor esforço: segue sem */ }
  }

  static getCachedChannels(): Json[] | null {
    try {
      const data = localStorage.getItem(this.CACHED_CHANNELS_KEY);
      if (data) return JSON.parse(data);
    } catch { /* melhor esforço: segue sem */ }
    return null;
  }

  static setCachedChannels(channels: Json[]) {
    try {
      const slice = channels.slice(0, 100);
      localStorage.setItem(this.CACHED_CHANNELS_KEY, JSON.stringify(slice));
    } catch { /* melhor esforço: segue sem */ }
  }
}
