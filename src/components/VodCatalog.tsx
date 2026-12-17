/**
 * Tela On Demand - Paridade 100% com o aplicativo do macOS (SaimoPlayer)
 *
 * Arquitetura em Fileiras (TelaEmFileiras):
 * - Hero Destaque no topo (DestaqueTopo) com imagem larga ao fundo (FundoDoDestaque)
 *   que se atualiza com debounce suave ao passar o mouse sobre qualquer cartão.
 * - Fileira de Categorias com cartões colagem 330px (Filmes, Séries, Animes, Doramas, 18+).
 * - Fileira Continue assistindo com barra de progresso e retorno imediato.
 * - Fileiras de Destaques e Novidades (Em alta, Lançamentos, Séries novas, etc.).
 * - Fileiras de Filmes por Gênero (Ação, Comédia, Terror, Ficção científica, etc.)
 *   terminando em cartão "Ver todos" que abre a grade daquele gênero.
 * - Fileira Explorar de A a Z.
 * - Modo Explorar (Grade A a Z) com filtro de letras, gêneros e busca.
 * - Modal de Ficha de Filme (FichaTela) e Série (SerieTela) idênticos ao macOS,
 *   com fotos do elenco (AtorTela), seletores de temporadas em pílulas e
 *   trilha horizontal de cartões 16:9 de episódios com imagem de cena.
 * - Suporte total a mouse: rolagem horizontal suave, setas flutuantes de vidro,
 *   menu de contexto de botão direito para favoritar.
 */

import { useCallback, useEffect, useMemo, useRef, useState, memo } from 'react';
import { ImagemLazy } from './ImagemLazy';
import { useLocation, useNavigate } from 'react-router-dom';
import { createPortal } from 'react-dom';
import type { Movie, MovieSource, SeriesEpisodeInfo } from '../types/movie';
import { ehTv } from '../plataforma/tv';
import { linkFilmes } from '../services/listas';
import { assinaturaVodListas, listas as minhasListas, temVodDeListas, useTemVodDeListas } from '../services/minhasListas';
import {
  discoveryToItemDestaque,
  discoverTmdbPopular,
  fetchMetaFromAddons,
  fetchTmdbSeasonEpisodes,
  fetchTmdbSeriesSeasonsCount,
  getEnabledAddons,
  hasEnabledStreamAddons,
  loadAddonCatalogRails,
  loadAddonCatalogItems,
  metaPreviewToItemDestaque,
  resolveAddonStreamsForTitle,
  resolveImdbToTmdb,
  resolveTmdbToImdb,
  searchAddonsCatalogs,
  searchTmdbMulti,
  useAddons,
  useTemAddons,
  type AddonItemDestaque,
} from '../services/addons';
import {
  LETRAS,
  buscar,
  todos as listarTudo,
  origensDoTitulo,
  capaDaFicha,
  semAno,
  idDaFicha,
  reencontrar,
  tituloDoId,
  colecao,
  destaques,
  episodios,
  generos as lerGeneros,
  categorias as lerCategorias,
  colecoesDoAcervo,
  temColecao,
  type Colecoes,
  temCategoria,
  type Categorias,
  type Categoria,
  temGenero,
  filme as buscarFilme,
  indice,
  serie as buscarSerie,
  type Achado,
  type Episodio,
  type FilaDestaque,
  type Generos,
  type ItemDestaque,
  type Filme,
  type Gaveta,
  type Serie,
  type SerieColecao,
} from '../services/vodService';
import {
  ficha as buscarFicha,
  melhorMatch,
  creditosDe,
  perfil as buscarPerfil,
  episodiosDaTemporada,
  type Ficha,
  type Pessoa,
  type Perfil,
  type EpisodioTmdb,
} from '../services/tmdbService';
import { useVoltarFecha } from '../hooks/useVoltarFecha';
import { useFichaDe } from '../hooks/useFichaDe';
import { httpsFirst } from '../utils/sourceOrder';
import { lista as listaAndamento, remover as removerAndamento } from '../services/continuar';
import {
  alternar as alternarFavorito,
  aoMudar as aoMudarFavoritos,
  contem as ehFavorito,
} from '../services/vodFavoritos';
import { aoMudarAssistidos, desmarcarAssistido, ehAssistido, marcarAssistido } from '../services/assistidos';
import { carregarDetalhes, detalheDe, faixasDeAno, nomeDoPais, paisesDoAcervo, type Detalhes } from '../services/infoDosTitulos';
import { NovelinhasTela } from './Novelinhas';
import { carregarNovelinhas } from '../services/novelinhas';
import './VodCatalog.css';

export type Secao = 'filmes' | 'series' | 'animes' | 'doramas' | 'novelas' | 'kids' | 'novelinhas' | 'extra';

/** Seções que vêm do categorias.txt (país de origem e idioma no TMDB). */
type SecaoCategoria = 'animes' | 'doramas' | 'novelas' | 'kids';
const CATEGORIA_DA_SECAO: Record<SecaoCategoria, Categoria> = {
  animes: 'anime',
  doramas: 'dorama',
  novelas: 'novela',
  kids: 'kids',
};
const NOME_SECAO: Record<Secao, string> = {
  filmes: 'Filmes',
  series: 'Séries',
  animes: 'Animes',
  doramas: 'Doramas',
  novelas: 'Novelas',
  kids: 'Kids',
  novelinhas: 'Novelinhas',
  extra: '18+ Adulto',
};
function ehSecaoCategoria(s: Secao | null): s is SecaoCategoria {
  return s === 'animes' || s === 'doramas' || s === 'novelas' || s === 'kids';
}
/** Nome sem ano, acento e pontuação: junta "Naruto" da coleção com o do acervo. */
function chaveNome(titulo: string): string {
  return titulo.replace(/\s*\(\d{4}\)\s*$/, '').normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
}

interface VodCatalogProps {
  onSelectMovie: (movie: Movie, seriesInfo?: SeriesEpisodeInfo | null) => void;
  onBack: () => void;
  playerOpen?: boolean;
  activeMovie?: Movie | null;
  isAdultUnlocked: boolean;
}

interface Item {
  chave: string;
  titulo: string;
  rotulo: string;
  serie: boolean;
  letra: string;
  ano?: string;
  capa?: string;
  tmdbId?: number;
  imdbId?: string;
  addonMetaId?: string;
  filme?: Filme;
  dados?: Serie;
  colecao?: SerieColecao;
}

interface EpisodioAgrupado {
  temporada: number;
  numero: number;
  fontes: MovieSource[];
  versoes: string[];
}

interface Trabalho {
  item: Item;
  capa: string | null;
  papel: string;
}

const PAGINA = 120;

const GENEROS_ON_DEMAND = [
  'Ação',
  'Comédia',
  'Terror',
  'Ficção científica',
  'Romance',
  'Suspense',
  'Animação',
  'Aventura',
  'Drama',
  'Crime',
  'Fantasia',
];

const ORDEM_GENEROS = [
  'Ação',
  'Comédia',
  'Drama',
  'Terror',
  'Suspense',
  'Ficção científica',
  'Animação',
  'Romance',
  'Aventura',
  'Crime',
  'Família',
  'Fantasia',
  'Mistério',
  'Documentário',
  'Guerra',
  'Faroeste',
  'História',
  'Sci-Fi & Fantasy',
  'Action & Adventure',
];

const SOBRE_SECAO: Record<Secao, string> = {
  filmes: 'Lançamentos, clássicos e tudo entre eles, dublados e legendados.',
  series: 'Temporadas completas, com o próximo episódio emendando sozinho.',
  animes: 'Os animes do momento e os que marcaram época.',
  doramas: 'Romance, drama e suspense da Coreia, do Japão e da China.',
  novelas: 'Novelas brasileiras, mexicanas e turcas, do primeiro ao último capítulo.',
  kids: 'Desenhos, animações e filmes para a família, com classificação livre.',
  novelinhas: 'Minisséries em pé, de um minuto por episódio, para maratonar no celular.',
  extra: 'Catálogo adulto reservado e protegido por senha.',
};

function normalizar(texto: string): string {
  return texto.normalize('NFD').replace(/[̀-ͯ]+/g, '').toLowerCase();
}

function agruparEpisodios(lista: Episodio[]): EpisodioAgrupado[] {
  const mapa = new Map<string, EpisodioAgrupado>();
  for (const episodio of lista) {
    const chave = `${episodio.temporada}:${episodio.numero}`;
    let atual = mapa.get(chave);
    if (!atual) {
      atual = { temporada: episodio.temporada, numero: episodio.numero, fontes: [], versoes: [] };
      mapa.set(chave, atual);
    }
    if (episodio.versao && !atual.versoes.includes(episodio.versao)) atual.versoes.push(episodio.versao);
    for (const url of episodio.urls) {
      if (!atual.fontes.some((fonte) => fonte.url === url)) {
        atual.fontes.push({ url, versao: episodio.versao });
      }
    }
  }
  return [...mapa.values()]
    .map((episodio) => ({ ...episodio, fontes: httpsFirst(episodio.fontes) }))
    .sort((a, b) => a.temporada - b.temporada || a.numero - b.numero);
}


/* ───────────── cache do On Demand ───────────── */

interface CacheOnDemand {
  link?: string;
  filasDestaque?: FilaDestaque[];
  generos?: Generos;
  gavetas?: Gaveta[];
  todosFilmes?: Achado[];
  todasSeries?: Achado[];
  animesColecao?: SerieColecao[];
  doramasColecao?: SerieColecao[];
  categoriasMapa?: Categorias;
  totalNovelinhas?: number;
  capasNovelinhas?: string[];
}

/** Na memória enquanto a página está aberta (trocar de aba e voltar é instantâneo). */
const memoriaOnDemand: CacheOnDemand = {};
/** As fileiras também ficam no armazenamento: abrir o site de novo já as mostra. */
const CHAVE_CACHE_ONDEMAND = 'saimo-ondemand-cache-v1';

function lerCacheOnDemand(link: string): CacheOnDemand {
  if (memoriaOnDemand.link !== link) {
    for (const k of Object.keys(memoriaOnDemand)) delete (memoriaOnDemand as Record<string, unknown>)[k];
    memoriaOnDemand.link = link;
    try {
      const salvo = JSON.parse(localStorage.getItem(CHAVE_CACHE_ONDEMAND) || 'null');
      if (salvo && salvo.link === link) {
        memoriaOnDemand.filasDestaque = salvo.filasDestaque;
        memoriaOnDemand.gavetas = salvo.gavetas;
      }
    } catch { /* sem armazenamento */ }
  }
  return memoriaOnDemand;
}

/** Guarda e diz se mudou (igual ao que já está na tela: nada a fazer). */
function guardarOnDemand<K extends keyof CacheOnDemand>(chave: K, valor: CacheOnDemand[K]): boolean {
  const antes = memoriaOnDemand[chave];
  if (antes === valor) return false;
  // Listas pequenas: compara o conteúdo (a mesma resposta não redesenha a tela).
  if ((chave === 'filasDestaque' || chave === 'gavetas') && antes && JSON.stringify(antes) === JSON.stringify(valor)) return false;
  if (Array.isArray(antes) && Array.isArray(valor) && antes.length === valor.length && antes.length > 2000
    && JSON.stringify(antes[0]) === JSON.stringify(valor[0]) && JSON.stringify(antes[antes.length - 1]) === JSON.stringify(valor[valor.length - 1])) return false;
  memoriaOnDemand[chave] = valor;
  if (chave === 'filasDestaque' || chave === 'gavetas') {
    try {
      localStorage.setItem(CHAVE_CACHE_ONDEMAND, JSON.stringify({
        link: memoriaOnDemand.link, filasDestaque: memoriaOnDemand.filasDestaque, gavetas: memoriaOnDemand.gavetas,
      }));
    } catch { /* cheio: fica só na memória */ }
  }
  return true;
}

export function VodCatalog({
  onSelectMovie,
  onBack,
  playerOpen = false,
  activeMovie = null,
  isAdultUnlocked,
}: VodCatalogProps) {
  const local = useLocation();
  const navegar = useNavigate();

  // Seção ativa: null é a página raiz On Demand, ou categoria específica
  const [secao, setSecao] = useState<Secao | null>(null);
  // Modo de exibição: 'fileiras' (carrosséis como no Mac) ou 'explorar' (grade A-Z)
  const [modo, setModo] = useState<'fileiras' | 'explorar'>('fileiras');
  const [generoFiltro, setGeneroFiltro] = useState<string>('');
  // Filtros como nos grandes serviços: ano, idade, nota e ordem (detalhes.txt).
  const [anosFiltro, setAnosFiltro] = useState<string>('');
  const [idadeFiltro, setIdadeFiltro] = useState<string>('');
  const [notaFiltro, setNotaFiltro] = useState<string>('');
  const [paisFiltro, setPaisFiltro] = useState<string>('');
  // Coleção (colecoes.txt): Marvel, DC, Star Wars, Pixar, Netflix, temas...
  const [colecaoFiltro, setColecaoFiltro] = useState<string>('');
  const [colecoes, setColecoes] = useState<Colecoes | null>(null);
  // Origem: '' (tudo), 'saimo', 'lista:<id>' ou 'addon:<id>' — o que a própria pessoa colocou.
  const [origemFiltro, setOrigemFiltro] = useState<string>('');
  const [itensDoAddon, setItensDoAddon] = useState<Item[]>([]);
  useEffect(() => { void colecoesDoAcervo().then((c) => setColecoes(c.filtros.length ? c : null)); }, []);
  // Muda quando um episódio é marcado ou concluído: refaz os ✓ da lista.
  const [versaoAssistidos, setVersaoAssistidos] = useState(0);
  useEffect(() => aoMudarAssistidos(() => setVersaoAssistidos((v) => v + 1)), []);
  const [ordemFiltro, setOrdemFiltro] = useState<'az' | 'novos' | 'populares' | 'melhores'>('az');
  const [detalhes, setDetalhes] = useState<Detalhes | null>(null);
  useEffect(() => { carregarDetalhes().then((m) => setDetalhes(m.size ? m : null)); }, []);
  const filtrosExtras = !!(anosFiltro || idadeFiltro || notaFiltro || paisFiltro || colecaoFiltro || origemFiltro || ordemFiltro !== 'az');
  const [letraFiltro, setLetraFiltro] = useState<string>('A');
  const [termoBusca, setTermoBusca] = useState<string>('');

  // Favoritos
  const [, setMarcaFav] = useState(0);
  useEffect(() => aoMudarFavoritos(() => setMarcaFav((n) => n + 1)), []);

  // Catálogos e metadados
  // Cache do On Demand: o que foi carregado da última vez aparece na hora (da
  // memória e, as fileiras, do armazenamento); a busca por novidade roda em
  // segundo plano e só troca o que mudou.
  const temVodListas = useTemVodDeListas();
  const temSaimoFilmes = Boolean(linkFilmes());
  const chaveCacheVod = `${linkFilmes()}|${assinaturaVodListas()}`;
  const guardado = useMemo(() => lerCacheOnDemand(chaveCacheVod), [chaveCacheVod]);
  const [filasDestaque, setFilasDestaqueBruto] = useState<FilaDestaque[]>(guardado.filasDestaque ?? []);
  const [generos, setGenerosBruto] = useState<Generos | null>(guardado.generos ?? null);
  const [gavetas, setGavetasBruto] = useState<Gaveta[]>(guardado.gavetas ?? []);
  const [todosFilmes, setTodosFilmesBruto] = useState<Achado[]>(guardado.todosFilmes ?? []);
  const [todasSeries, setTodasSeriesBruto] = useState<Achado[]>(guardado.todasSeries ?? []);
  const [animesColecao, setAnimesColecaoBruto] = useState<SerieColecao[]>(guardado.animesColecao ?? []);
  const [doramasColecao, setDoramasColecaoBruto] = useState<SerieColecao[]>(guardado.doramasColecao ?? []);
  const [categoriasMapa, setCategoriasMapaBruto] = useState<Categorias | null>(guardado.categoriasMapa ?? null);
  const [totalNovelinhas, setTotalNovelinhas] = useState(guardado.totalNovelinhas ?? 0);
  const [capasNovelinhas, setCapasNovelinhas] = useState<string[]>(guardado.capasNovelinhas ?? []);
  const [carregandoDados, setCarregandoDados] = useState(!guardado.filasDestaque?.length);
  const setFilasDestaque = useCallback((v: FilaDestaque[]) => { if (guardarOnDemand('filasDestaque', v)) setFilasDestaqueBruto(v); }, []);
  const setGeneros = useCallback((v: Generos) => { if (guardarOnDemand('generos', v)) setGenerosBruto(v); }, []);
  const setGavetas = useCallback((v: Gaveta[]) => { if (guardarOnDemand('gavetas', v)) setGavetasBruto(v); }, []);
  const setTodosFilmes = useCallback((v: Achado[]) => { if (guardarOnDemand('todosFilmes', v)) setTodosFilmesBruto(v); }, []);
  const setTodasSeries = useCallback((v: Achado[]) => { if (guardarOnDemand('todasSeries', v)) setTodasSeriesBruto(v); }, []);
  const setAnimesColecao = useCallback((v: SerieColecao[]) => { if (guardarOnDemand('animesColecao', v)) setAnimesColecaoBruto(v); }, []);
  const setDoramasColecao = useCallback((v: SerieColecao[]) => { if (guardarOnDemand('doramasColecao', v)) setDoramasColecaoBruto(v); }, []);
  const setCategoriasMapa = useCallback((v: Categorias) => { if (guardarOnDemand('categoriasMapa', v)) setCategoriasMapaBruto(v); }, []);

  // Item atualmente sob o cursor do mouse para o Hero Destaque
  const [itemSobMouse, setItemSobMouse] = useState<ItemDestaque | null>(null);
  const fichaSobMouse = useFichaDe(itemSobMouse);
  const timerLimparMouse = useRef<number | null>(null);

  const passarItem = useCallback((item: ItemDestaque | null) => {
    if (timerLimparMouse.current) {
      window.clearTimeout(timerLimparMouse.current);
      timerLimparMouse.current = null;
    }
    if (item) {
      setItemSobMouse(item);
    } else {
      timerLimparMouse.current = window.setTimeout(() => {
        setItemSobMouse(null);
      }, 350);
    }
  }, []);

  useEffect(() => {
    return () => {
      if (timerLimparMouse.current) window.clearTimeout(timerLimparMouse.current);
    };
  }, []);

  // Título e Modais
  const [aberto, setAberto] = useState<Item | null>(null);
  const [episodiosAbertos, setEpisodiosAbertos] = useState<Episodio[] | null>(null);
  const [fontesAbertas, setFontesAbertas] = useState<MovieSource[] | null>(null);
  const [modalCarregando, setModalCarregando] = useState(false);
  const [erroModal, setErroModal] = useState<string | null>(null);
  const [temporada, setTemporada] = useState(0);
  const [ultimoEpisodioId, setUltimoEpisodioId] = useState<string | null>(null);
  const [detalhesTemporada, setDetalhesTemporada] = useState<Record<number, EpisodioTmdb>>({});
  const [versaoFiltro, setVersaoFiltro] = useState<string>('todas');
  const [versaoAndamento, setVersaoAndamento] = useState(0);
  const trilhaEpisodiosRef = useRef<HTMLDivElement | null>(null);
  const janelaRef = useRef<HTMLElement | null>(null);
  const subBarraPillsRef = useRef<HTMLDivElement | null>(null);
  const aberturaRef = useRef(0);

  // Rolagem suave da pílula ativa na barra de categorias do catálogo
  useEffect(() => {
    const el = subBarraPillsRef.current?.querySelector<HTMLButtonElement>('.vod-sub-pill.ativa');
    if (el) {
      el.scrollIntoView({ behavior: 'smooth', inline: 'center', block: 'nearest' });
    }
  }, [secao]);

  // Sincronizar se o modo adulto for bloqueado durante a navegação
  if (!isAdultUnlocked && secao === 'extra') {
    setSecao(null);
  }

  // Ficha do título aberto
  const [fichaAchada, setFichaAchada] = useState<{ chave: string; ficha: Ficha | null } | null>(null);
  // Ator aberto (filmografia)
  const [ator, setAtor] = useState<Pessoa | null>(null);
  const [filmografiaAchada, setFilmografiaAchada] = useState<{ ator: number; lista: Trabalho[] } | null>(null);
  const [perfilAchado, setPerfilAchado] = useState<{ ator: number; perfil: Perfil | null } | null>(null);

  // Rolar modal para o topo sempre que abrir novo título
  useEffect(() => {
    if (aberto) {
      janelaRef.current?.scrollTo({ top: 0, behavior: 'instant' });
    }
  }, [aberto]);

  // Paginação da Grade A-Z sem efeito cascata
  const filtroAtual = `${secao || 'ondemand'}:${generoFiltro}:${letraFiltro}:${termoBusca.trim()}:${modo}:${anosFiltro}:${idadeFiltro}:${notaFiltro}:${paisFiltro}:${ordemFiltro}`;
  const [pagina, setPagina] = useState({ filtro: '', quantos: PAGINA });
  const visiveis = pagina.filtro === filtroAtual ? pagina.quantos : PAGINA;
  const sentinelaRef = useRef<HTMLDivElement | null>(null);

  // Abertura de Item
  const abrirItem = useCallback(async (item: Item) => {
    setErroModal(null);
    setAberto(item);
    setEpisodiosAbertos(null);
    setFontesAbertas(null);
    setModalCarregando(true);
    const tentativa = ++aberturaRef.current;
    const temLista = Boolean(linkFilmes()) || temVodDeListas();

    try {
      if (!item.serie) {
        const dadosProm = temLista
          ? (item.filme
              ? Promise.resolve(item.filme)
              : buscarFilme({
                  titulo: item.titulo,
                  serie: false,
                  letra: item.letra,
                  ano: item.ano || '',
                  nomeCompleto: item.titulo,
                }).catch(() => null))
          : Promise.resolve(null);

        const tmdbParaAddon =
          item.tmdbId ||
          (generos ? idDaFicha(generos, item.titulo, false) : null) ||
          (await melhorMatch(item.titulo, 'movie').then((m) => m?.resultado?.id).catch(() => undefined));

        const addonProm = hasEnabledStreamAddons()
          ? resolveAddonStreamsForTitle({
              tmdbId: tmdbParaAddon ?? undefined,
              imdbId: item.imdbId,
              addonMetaId: item.addonMetaId,
              isSeries: false,
            }).catch(() => ({ sources: [] as MovieSource[], imdbId: item.imdbId }))
          : Promise.resolve({ sources: [] as MovieSource[], imdbId: item.imdbId });

        const [dados, addonRes] = await Promise.all([dadosProm, addonProm]);
        const saimoFontes: MovieSource[] = Object.entries(dados?.fontes ?? {}).flatMap(([versao, urls]) =>
          urls.map((url) => ({ url, versao })),
        );
        const vistas = new Set<string>();
        const combinadas: MovieSource[] = [];
        for (const f of [...httpsFirst(saimoFontes), ...addonRes.sources]) {
          if (!f.url || vistas.has(f.url)) continue;
          vistas.add(f.url);
          combinadas.push(f);
        }
        if (tentativa !== aberturaRef.current) return;
        if (addonRes.imdbId && !item.imdbId) {
          setAberto((atual) => (atual ? { ...atual, imdbId: addonRes.imdbId, tmdbId: atual.tmdbId ?? tmdbParaAddon ?? undefined } : atual));
        }
        setFontesAbertas(combinadas);
        if (!combinadas.length) setErroModal(`Sem fonte disponível para "${item.titulo}".`);
        return;
      }

      if (item.colecao) {
        setEpisodiosAbertos(item.colecao.episodios);
        setTemporada(item.colecao.episodios[0]?.temporada ?? 1);
        return;
      }

      const ano = item.dados?.ano ?? item.ano ?? '';
      const dados = temLista
        ? (item.dados ??
            (await buscarSerie({
              titulo: item.titulo,
              serie: true,
              letra: item.letra,
              ano,
              nomeCompleto: item.rotulo,
            }).catch(() => null)))
        : null;
      if (tentativa !== aberturaRef.current) return;

      if (dados) {
        setAberto({ ...item, dados });
        const lista = await episodios(item.letra, dados);
        if (tentativa !== aberturaRef.current) return;
        setEpisodiosAbertos(lista);
        setTemporada(lista[0]?.temporada ?? 1);
        if (!lista.length) setErroModal('Nenhum episódio encontrado.');
        return;
      }

      // Modo addon-only ou série fora da lista M3U: monta episódios via meta de addon e/ou TMDB
      let tmdbSerie = item.tmdbId ?? (generos ? idDaFicha(generos, item.titulo, true) : null) ?? undefined;
      let imdbSerie = item.imdbId;
      if (!tmdbSerie && imdbSerie) {
        const achado = await resolveImdbToTmdb(imdbSerie, 'series').catch(() => null);
        if (achado?.tmdbId) tmdbSerie = achado.tmdbId;
      }
      if (!tmdbSerie) {
        const match = await melhorMatch(item.titulo, 'tv').catch(() => null);
        if (match?.resultado?.id) tmdbSerie = match.resultado.id;
      }
      if (!imdbSerie && tmdbSerie) {
        imdbSerie = (await resolveTmdbToImdb(tmdbSerie, true).catch(() => null)) ?? undefined;
      }

      if (tentativa !== aberturaRef.current) return;
      setAberto((atual) =>
        atual ? { ...atual, tmdbId: atual.tmdbId ?? tmdbSerie, imdbId: atual.imdbId ?? imdbSerie } : atual,
      );

      const candidateIds: string[] = [];
      if (imdbSerie) candidateIds.push(imdbSerie);
      if (item.addonMetaId && !candidateIds.includes(item.addonMetaId)) candidateIds.push(item.addonMetaId);
      if (tmdbSerie && !candidateIds.includes(`tmdb:${tmdbSerie}`)) candidateIds.push(`tmdb:${tmdbSerie}`);

      const metaAddons = getEnabledAddons();
      const addonMeta = candidateIds.length > 0
        ? await fetchMetaFromAddons(metaAddons, 'series', candidateIds).catch(() => null)
        : null;

      const episodiosGerados: Episodio[] = [];
      if (addonMeta?.videos && addonMeta.videos.length > 0) {
        for (const v of addonMeta.videos) {
          const temp = Number(v.season ?? 1);
          const epNum = Number(v.episode ?? v.number ?? 0);
          if (temp <= 0 || epNum <= 0) continue;
          episodiosGerados.push({
            temporada: temp,
            numero: epNum,
            versao: 'leg',
            urls: ['addon-stream://pending'],
          });
        }
      } else if (tmdbSerie) {
        const numsTemporadas = await fetchTmdbSeriesSeasonsCount(tmdbSerie).catch(() => [1]);
        const listasTemp = await Promise.all(
          numsTemporadas.slice(0, 15).map((n) => fetchTmdbSeasonEpisodes(tmdbSerie!, n).catch(() => [])),
        );
        for (const epsTemp of listasTemp) {
          for (const ep of epsTemp) {
            episodiosGerados.push({
              temporada: ep.seasonNumber,
              numero: ep.episodeNumber,
              versao: 'leg',
              urls: ['addon-stream://pending'],
            });
          }
        }
      }

      if (tentativa !== aberturaRef.current) return;
      setEpisodiosAbertos(episodiosGerados);
      setTemporada(episodiosGerados[0]?.temporada ?? 1);
      if (!episodiosGerados.length) setErroModal(`Nenhum episódio encontrado para "${item.rotulo}".`);
    } catch {
      if (tentativa === aberturaRef.current) setErroModal(`Não foi possível abrir "${item.rotulo}".`);
    } finally {
      if (tentativa === aberturaRef.current) setModalCarregando(false);
    }
  }, [generos]);

  const abrirItemDestaque = useCallback(
    async (itemGuardado: ItemDestaque) => {
      const ext = itemGuardado as AddonItemDestaque;
      // Favorito e "continuar" guardam nome e letra de quando foram salvos;
      // com a troca de fontes isso deixava de abrir. Reencontra pelo TMDB/nome.
      const destaqueItem = ext.addonMetaId ? itemGuardado : await reencontrar(itemGuardado, ext.tmdbId);
      const serie = destaqueItem.tipo !== 'f';
      const base: Item = {
        chave: `${destaqueItem.tipo}:${destaqueItem.titulo}`,
        titulo: destaqueItem.titulo,
        rotulo: destaqueItem.titulo,
        serie,
        letra: destaqueItem.letra,
        ano: destaqueItem.ano,
        capa: destaqueItem.capa,
        tmdbId: ext.tmdbId,
        imdbId: ext.imdbId,
        addonMetaId: ext.addonMetaId,
      };

      if (destaqueItem.tipo !== 'a' && destaqueItem.tipo !== 'd') {
        await abrirItem(base);
        return;
      }

      const tipoColecao = destaqueItem.tipo === 'a' ? 'animes' : 'doramas';
      setAberto(base);
      setModalCarregando(true);
      setErroModal(null);
      try {
        const lista = await colecao(tipoColecao);
        const achada = lista.find((s) => normalizar(s.titulo) === normalizar(destaqueItem.titulo));
        if (!achada) {
          setErroModal(`Não foi possível abrir "${destaqueItem.titulo}".`);
          return;
        }
        await abrirItem({
          ...base,
          chave: `${tipoColecao}:${achada.tmdbId}:${achada.titulo}`,
          rotulo: achada.titulo,
          colecao: achada,
        });
      } catch {
        setErroModal(`Não foi possível abrir "${destaqueItem.titulo}".`);
      } finally {
        setModalCarregando(false);
      }
    },
    [abrirItem],
  );

  // Carregamento principal (catálogo Saimo + listas M3U + trilhos de Addons / TMDB Discovery)
  const addons = useAddons();
  const temAddons = useTemAddons();
  const temListaFilmes = temSaimoFilmes || temVodListas;

  useEffect(() => {
    let ativo = true;
    // Com o cache na tela não há "carregando": a novidade entra quando chegar.
    // eslint-disable-next-line react-hooks/set-state-in-effect -- começo de uma busca
    if (!memoriaOnDemand.filasDestaque?.length) setCarregandoDados(true);
    void (async () => {
      try {
        const [destaquesSaimo, addonRails, tmdbRails] = await Promise.all([
          temListaFilmes ? destaques().catch(() => [] as FilaDestaque[]) : Promise.resolve([] as FilaDestaque[]),
          temAddons ? loadAddonCatalogRails(6).catch(() => []) : Promise.resolve([]),
          !temListaFilmes && temAddons ? discoverTmdbPopular().catch(() => []) : Promise.resolve([]),
        ]);
        if (!ativo) return;

        const todasFilas: FilaDestaque[] = [...destaquesSaimo];
        for (const r of addonRails) {
          todasFilas.push({ titulo: r.titulo, itens: r.itens });
        }
        for (const t of tmdbRails) {
          todasFilas.push({ titulo: t.title, itens: t.items.map(discoveryToItemDestaque) });
        }
        setFilasDestaque(todasFilas);

        if (!temListaFilmes && temAddons) {
          const moviesMap = new Map<string, Achado & { capa?: string; tmdbId?: number; imdbId?: string; addonMetaId?: string }>();
          const seriesMap = new Map<string, Achado & { capa?: string; tmdbId?: number; imdbId?: string; addonMetaId?: string }>();
          for (const f of todasFilas) {
            for (const it of f.itens) {
              const ext = it as AddonItemDestaque;
              const entry = {
                serie: it.tipo === 's',
                titulo: it.titulo,
                nomeCompleto: it.titulo,
                letra: it.letra || '#',
                ano: it.ano || '',
                capa: it.capa,
                tmdbId: ext.tmdbId,
                imdbId: ext.imdbId,
                addonMetaId: ext.addonMetaId,
              };
              const k = `${entry.titulo.toLowerCase()}|${entry.ano}`;
              if (entry.serie) { if (!seriesMap.has(k)) seriesMap.set(k, entry); }
              else { if (!moviesMap.has(k)) moviesMap.set(k, entry); }
            }
          }
          setTodosFilmes([...moviesMap.values()]);
          setTodasSeries([...seriesMap.values()]);
        }
      } finally {
        if (ativo) setCarregandoDados(false);
      }
    })();

    if (!temListaFilmes) {
      return () => { ativo = false; };
    }

    // 2. Metadados de coleções, gêneros e gavetas carregam em segundo plano (somente com lista M3U/VOD)
    Promise.all([
      lerGeneros().catch(() => null),
      indice().catch(() => []),
      colecao('animes').catch(() => []),
      colecao('doramas').catch(() => []),
    ]).then(([gen, gav, animes, doramas]) => {
      if (!ativo) return;
      if (gen) setGeneros(gen);
      setGavetas(gav);
      setAnimesColecao(animes);
      setDoramasColecao(doramas);
    });

    // Categorias à parte: a coleção de animes tem 15 MB e não pode segurar
    // Novelas e Kids até terminar de chegar.
    lerCategorias().then((cats) => { if (ativo && cats.size) setCategoriasMapa(cats); }).catch(() => {});
    carregarNovelinhas().then(({ lista }) => {
      if (!ativo) return;
      setTotalNovelinhas(lista.length);
      setCapasNovelinhas(lista.slice(0, 4).map((n) => n.capa));
      memoriaOnDemand.totalNovelinhas = lista.length;
      memoriaOnDemand.capasNovelinhas = lista.slice(0, 4).map((n) => n.capa);
    }).catch(() => {});

    // 3. Carga do índice completo de busca (30k títulos) postergada para não concorrer com as capas
    const timerBusca = setTimeout(() => {
      if (!ativo) return;
      listarTudo(false).then((lista) => { if (ativo) setTodosFilmes(lista); });
      listarTudo(true).then((lista) => { if (ativo) setTodasSeries(lista); });
    }, 350);

    return () => {
      ativo = false;
      clearTimeout(timerBusca);
    };
  }, [temListaFilmes, chaveCacheVod, temAddons, addons, setFilasDestaque, setGeneros, setGavetas, setTodosFilmes, setTodasSeries, setAnimesColecao, setDoramasColecao, setCategoriasMapa]);

  // Títulos do acervo em cada categoria. Animes e doramas somam-se às coleções
  // (sem repetir o que a coleção já tem); novelas e kids vêm só do acervo.
  const acervoDaSecao = useMemo(() => {
    const out: Record<SecaoCategoria, Achado[]> = { animes: [], doramas: [], novelas: [], kids: [] };
    if (!categoriasMapa) return out;
    const naColecao = {
      animes: new Set(animesColecao.map((s) => chaveNome(s.titulo))),
      doramas: new Set(doramasColecao.map((s) => chaveNome(s.titulo))),
    };
    const vistos = new Set<string>();
    for (const lista of [todasSeries, todosFilmes]) {
      for (const a of lista) {
        for (const secaoCat of ['animes', 'doramas', 'novelas', 'kids'] as SecaoCategoria[]) {
          if (!temCategoria(categoriasMapa, a.titulo, a.serie, CATEGORIA_DA_SECAO[secaoCat])) continue;
          const nome = chaveNome(a.titulo);
          if ((secaoCat === 'animes' || secaoCat === 'doramas') && naColecao[secaoCat].has(nome)) continue;
          const marca = `${secaoCat}|${a.serie ? 's' : 'f'}|${nome}`;
          if (vistos.has(marca)) continue;
          vistos.add(marca);
          out[secaoCat].push(a);
        }
      }
    }
    return out;
  }, [categoriasMapa, todasSeries, todosFilmes, animesColecao, doramasColecao]);

  // Totais para exibição nos cartões de categoria e Hero
  const contagens = useMemo(() => {
    const totalFilmes = gavetas.reduce((acc, g) => acc + (g.filmes || 0), 0) || todosFilmes.length || (temSaimoFilmes ? 24500 : 0);
    const totalSeries = gavetas.reduce((acc, g) => acc + (g.series || 0), 0) || todasSeries.length || (temSaimoFilmes ? 7200 : 0);
    const totalAnimes = animesColecao.length + acervoDaSecao.animes.length || (temSaimoFilmes ? 1050 : 0);
    const totalDoramas = doramasColecao.length + acervoDaSecao.doramas.length || (temSaimoFilmes ? 580 : 0);
    const totalExtras = gavetas.reduce((acc, g) => acc + (g.reservados || 0), 0);
    const totalGeral = totalFilmes + totalSeries + totalAnimes + totalDoramas;
    return {
      totalGeral,
      filmes: totalFilmes,
      series: totalSeries,
      animes: totalAnimes,
      doramas: totalDoramas,
      novelas: acervoDaSecao.novelas.length,
      kids: acervoDaSecao.kids.length,
      novelinhas: totalNovelinhas,
      extra: totalExtras,
    };
  }, [gavetas, todosFilmes.length, todasSeries.length, animesColecao.length, doramasColecao.length, acervoDaSecao, totalNovelinhas, temSaimoFilmes]);

  // Imagens para mosaico de capas das seções
  const colagens = useMemo(() => {
    const todosDestaques = filasDestaque.flatMap((f) => f.itens);
    const pegarCapas = (tipoChar: string) => {
      const comCapa = todosDestaques.filter((i) => i.tipo === tipoChar && i.capa);
      const unicos = [...new Set(comCapa.map((i) => i.capa))];
      if (unicos.length >= 4) return unicos.slice(0, 4);
      // Fallback seguro caso as fileiras de destaque não contenham o tipo
      if (tipoChar === 's' && unicos.length === 0) {
        return [
          'https://image.tmdb.org/t/p/w342/dx28DE7EgLy0FatOvnaUg0k9j92.jpg',
          'https://image.tmdb.org/t/p/w342/rOYLWCdAifpUtPlTf1WHxyaxeMt.jpg',
          'https://image.tmdb.org/t/p/w342/3f7lVELRz23j4GOEh3419UyR3XA.jpg',
          'https://image.tmdb.org/t/p/w342/rdNvIaPXpkUZl5tQLsTP15osfu2.jpg',
        ];
      }
      return unicos.slice(0, 4);
    };
    // Completa com capas do acervo da categoria quando os destaques não bastam.
    const doAcervo = (lista: Achado[], ja: string[]) => {
      const out = [...ja];
      if (!generos) return out;
      for (const a of lista) {
        if (out.length >= 4) break;
        const c = capaDaFicha(generos, a.titulo, a.serie);
        if (c && !out.includes(c)) out.push(c);
      }
      return out;
    };
    return {
      filmes: pegarCapas('f'),
      series: pegarCapas('s'),
      animes: doAcervo(acervoDaSecao.animes, pegarCapas('a')),
      doramas: doAcervo(acervoDaSecao.doramas, pegarCapas('d')),
      novelas: doAcervo(acervoDaSecao.novelas, []),
      kids: doAcervo(acervoDaSecao.kids, []),
      novelinhas: capasNovelinhas,
      extra: [] as string[],
    };
  }, [filasDestaque, generos, acervoDaSecao, capasNovelinhas]);

  // Fileiras de Gênero dinâmicas (100% igual ao macOS TelasDoAcervo.swift:301-325)
  const fileirasDeGenero = useMemo(() => {
    if (!generos) return [];

    const ehSerie = secao === 'series';
    const listaBase = ehSerie ? todasSeries : todosFilmes;

    const generosAlvo = (secao === null)
      ? GENEROS_ON_DEMAND
      : ORDEM_GENEROS.filter((g) => generos.todos.includes(g));

    const out: { titulo: string; genero: string; itens: ItemDestaque[] }[] = [];
    if (secao === 'novelinhas' || secao === 'extra') return out;

    // Títulos do acervo (filme ou série comum) com capa, de um gênero ou de todos.
    const doAcervo = (lista: Achado[], genero: string | null, cota: number): ItemDestaque[] => {
      const itens: ItemDestaque[] = [];
      for (const a of lista) {
        if (itens.length >= cota) break;
        if (genero && !temGenero(generos, a.titulo, a.serie, genero)) continue;
        const capa = capaDaFicha(generos, a.titulo, a.serie);
        if (!capa) continue;
        itens.push({ tipo: a.serie ? 's' : 'f', titulo: a.titulo, letra: a.letra, ano: a.ano, capa });
      }
      return itens;
    };
    const popularidade = (a: Achado) => detalheDe(detalhes, a.titulo, a.serie)?.popularidade || 0;

    if (secao === 'novelas' || secao === 'kids') {
      const lista = [...acervoDaSecao[secao]].sort((a, b) => popularidade(b) - popularidade(a));
      const topo = doAcervo(lista, null, 25);
      if (topo.length >= 3) out.push({ titulo: 'Mais populares', genero: '', itens: topo });
      if (secao === 'kids') {
        const series = doAcervo(lista.filter((a) => a.serie), null, 25);
        if (series.length >= 4) out.push({ titulo: 'Desenhos e séries', genero: '', itens: series });
        const filmes = doAcervo(lista.filter((a) => !a.serie), null, 25);
        if (filmes.length >= 4) out.push({ titulo: 'Filmes para a família', genero: '', itens: filmes });
      }
      for (const g of generosAlvo) {
        if (secao === 'kids' && ['Animação', 'Terror', 'Suspense', 'Crime', 'Guerra'].includes(g)) continue;
        const doGenero = doAcervo(lista, g, 25);
        if (doGenero.length >= 4) out.push({ titulo: g, genero: g, itens: doGenero });
      }
      return out;
    }

    if (secao === 'animes') {
      // Fileira dedicada aos animes populares e novidades
      const popularesNomes = [
        'solo leveling', 'jujutsu kaisen', 'demon slayer', 'kimetsu no yaiba',
        'chainsaw man', 'frieren', 'dandadan', 'kaiju no. 8', 'attack on titan',
        'ataque dos titas', 'spy x family', 'boku no hero', 'one piece',
        'black clover', 'bleach', 'naruto', 'hunter x hunter', 'death note',
        'fullmetal alchemist', 'tokyo ghoul', 'mashle', 'hell\'s paradise',
        'dragon ball', 'yu yu hakusho', 'overlord', 'dr. stone',
      ];
      const popularesItens: ItemDestaque[] = [];
      for (const pop of popularesNomes) {
        const achado = animesColecao.find((s) => s.titulo.toLowerCase().includes(pop));
        if (achado) {
          const c = capaDaFicha(generos, achado.titulo, true, achado.tmdbId) || '';
          if (c && !popularesItens.some((i) => i.titulo === achado.titulo)) {
            popularesItens.push({
              tipo: 'a',
              titulo: achado.titulo,
              letra: '#',
              ano: achado.ano,
              capa: c,
            });
          }
        }
      }
      if (popularesItens.length >= 3) {
        out.push({
          titulo: 'Populares e em alta',
          genero: 'Populares',
          itens: popularesItens,
        });
      }

      for (const g of generosAlvo) {
        const doGenero = animesColecao
          .filter((s) => temGenero(generos, s.titulo, true, g, s.tmdbId))
          .map((s) => ({
            tipo: 'a',
            titulo: s.titulo,
            letra: '#',
            ano: s.ano,
            capa: capaDaFicha(generos, s.titulo, true, s.tmdbId) || '',
          }))
          .filter((s) => !!s.capa)
          .slice(0, 25);
        if (doGenero.length < 25) doGenero.push(...doAcervo(acervoDaSecao.animes, g, 25 - doGenero.length));
        if (doGenero.length >= 3) {
          out.push({
            titulo: g,
            genero: g,
            itens: doGenero,
          });
        }
      }
      return out;
    }

    if (secao === 'doramas') {
      for (const g of generosAlvo) {
        const doGenero = doramasColecao
          .filter((s) => temGenero(generos, s.titulo, true, g))
          .map((s) => ({
            tipo: 'd',
            titulo: s.titulo,
            letra: '#',
            ano: s.ano,
            capa: capaDaFicha(generos, s.titulo, true) || '',
          }))
          .filter((s) => !!s.capa)
          .slice(0, 25);
        if (doGenero.length < 25) doGenero.push(...doAcervo(acervoDaSecao.doramas, g, 25 - doGenero.length));
        if (doGenero.length >= 4) {
          out.push({
            titulo: g,
            genero: g,
            itens: doGenero,
          });
        }
      }
      return out;
    }

    if (!listaBase.length) return [];

    const tipoLetra = ehSerie ? 's' : 'f';
    const prefixoTitulo = secao === null ? 'Filmes de ' : '';

    // Otimização extrema para TV: UMA ÚNICA PASSADA com early break assim que preencher as cotas
    const generosValidos = generosAlvo.filter((g) => generos.todos.includes(g));
    const baldes: Record<string, ItemDestaque[]> = {};
    for (const g of generosValidos) baldes[g] = [];

    const COTA = 25;
    let pendentes = generosValidos.length;

    for (let i = 0; i < listaBase.length; i++) {
      const item = listaBase[i];
      let capaCache: string | null | undefined = undefined;

      for (const g of generosValidos) {
        if (baldes[g].length >= COTA) continue;
        if (temGenero(generos, item.titulo, ehSerie, g)) {
          if (capaCache === undefined) {
            capaCache = capaDaFicha(generos, item.titulo, ehSerie) || '';
          }
          if (capaCache) {
            baldes[g].push({
              tipo: tipoLetra,
              titulo: item.titulo,
              letra: item.letra,
              ano: item.ano,
              capa: capaCache,
            });
            if (baldes[g].length === COTA) {
              pendentes--;
            }
          }
        }
      }
      if (pendentes <= 0) break;
    }

    for (const g of generosValidos) {
      if (baldes[g].length >= 4) {
        out.push({
          titulo: prefixoTitulo ? `${prefixoTitulo}${g.toLowerCase()}` : g,
          genero: g,
          itens: baldes[g],
        });
      }
    }

    return out;
  }, [generos, secao, todasSeries, todosFilmes, animesColecao, doramasColecao, acervoDaSecao, detalhes]);

  // A coleção às vezes traz o mesmo título duas vezes: cada fileira sem repetir.
  const fileirasSemRepetir = useMemo(() => fileirasDeGenero.map((fg) => {
    const vistos = new Set<string>();
    return {
      ...fg,
      itens: fg.itens.filter((i) => {
        const k = `${i.tipo}:${i.titulo}:${i.ano}`;
        if (vistos.has(k)) return false;
        vistos.add(k);
        return true;
      }),
    };
  }), [fileirasDeGenero]);

  // Fileiras das coleções (Marvel, DC, Star Wars, Pixar, Netflix...): até 12
  // franquias, 6 estúdios e canais e 4 temas, na raiz e em Filmes/Séries.
  const fileirasDeColecao = useMemo(() => {
    if (!colecoes || !generos || !(secao === null || secao === 'filmes' || secao === 'series')) return [];
    const base: Achado[] = secao === 'filmes' ? todosFilmes : secao === 'series' ? todasSeries : [...todosFilmes, ...todasSeries];
    if (!base.length) return [];
    const limite: Record<string, number> = { Franquias: 12, 'Estúdios e canais': 6, Temas: 4 };
    const porGrupo: Record<string, number> = {};
    const pop = (a: Achado) => detalheDe(detalhes, a.titulo, a.serie)?.popularidade || 0;
    const out: { titulo: string; colecao: string; itens: ItemDestaque[] }[] = [];
    for (const f of colecoes.filtros) {
      if ((porGrupo[f.grupo] || 0) >= (limite[f.grupo] ?? 4)) continue;
      const vistos = new Set<string>();
      const itens: ItemDestaque[] = base
        .filter((a) => temColecao(colecoes, a.titulo, a.serie, f.id))
        .sort((a, b) => pop(b) - pop(a))
        .map((a) => ({ tipo: a.serie ? 's' : 'f', titulo: a.titulo, letra: a.letra, ano: a.ano, capa: capaDaFicha(generos, a.titulo, a.serie) || '' }))
        .filter((i) => {
          const k = `${i.tipo}|${i.titulo.replace(/\s*\(\d{4}\)\s*$/, '').toLowerCase()}`;
          if (!i.capa || vistos.has(k)) return false;
          vistos.add(k);
          return true;
        })
        .slice(0, 25);
      if (itens.length < 6) continue;
      porGrupo[f.grupo] = (porGrupo[f.grupo] || 0) + 1;
      out.push({ titulo: f.rotulo, colecao: f.id, itens });
    }
    return out;
  }, [colecoes, generos, secao, todosFilmes, todasSeries, detalhes]);

  // Itens em andamento ("Continue assistindo")
  const itensAndamento = useMemo(() => {
    void versaoAndamento; // muda quando o "continue assistindo" é gravado
    const lista = listaAndamento();
    if (!lista.length) return [];
    return lista
      .filter((a) => {
        if (!secao) return true;
        if (secao === 'filmes') return a.origem.tipo === 'f';
        if (secao === 'series') return a.origem.tipo === 's';
        if (secao === 'animes') return a.origem.tipo === 'a' || (a.origem.tipo === 's' && temCategoria(categoriasMapa, a.origem.titulo, true, 'anime'));
        if (secao === 'doramas') return a.origem.tipo === 'd' || (a.origem.tipo === 's' && temCategoria(categoriasMapa, a.origem.titulo, true, 'dorama'));
        if (secao === 'novelas') return temCategoria(categoriasMapa, a.origem.titulo, a.origem.tipo !== 'f', 'novela');
        if (secao === 'kids') return temCategoria(categoriasMapa, a.origem.titulo, a.origem.tipo !== 'f', 'kids');
        if (secao === 'novelinhas') return false;
        return true;
      })
      .map((a) => ({
        ...a.origem,
        capa: a.origem.capa || (generos ? capaDaFicha(generos, a.origem.titulo, a.origem.tipo !== 'f') ?? '' : ''),
        progresso: a.fracao,
        subtitulo: a.rotulo,
      }));
  }, [secao, generos, versaoAndamento, categoriasMapa]);

  // Hero Destaque: título, selos e sinopse
  const heroiAtual = useMemo(() => {
    if (itemSobMouse) {
      const tituloLimpo = semAno(itemSobMouse.titulo);
      const selos: string[] = [];
      if (fichaSobMouse?.nota && fichaSobMouse.nota > 0) selos.push(`★ ${fichaSobMouse.nota.toFixed(1)}`);
      if (itemSobMouse.ano) selos.push(itemSobMouse.ano);
      if (fichaSobMouse?.duracao) {
        const d = fichaSobMouse.duracao;
        selos.push(itemSobMouse.tipo !== 'f' ? `${d} min/ep` : d >= 60 ? `${Math.floor(d / 60)}h ${d % 60}m` : `${d} min`);
      }
      if (fichaSobMouse?.temporadas) selos.push(`${fichaSobMouse.temporadas} temporada${fichaSobMouse.temporadas > 1 ? 's' : ''}`);
      if (fichaSobMouse?.generos?.length) selos.push(...fichaSobMouse.generos.slice(0, 3));

      return {
        titulo: tituloLimpo,
        selos: selos.length ? selos : [itemSobMouse.tipo === 's' ? 'Série' : itemSobMouse.tipo === 'a' ? 'Anime' : itemSobMouse.tipo === 'd' ? 'Dorama' : 'Filme'],
        sinopse: fichaSobMouse?.sinopse || '',
      };
    }

    // Estado Padrão Idle
    if (!secao) {
      return {
        titulo: 'On Demand',
        selos: [`${contagens.totalGeral.toLocaleString('pt-BR')} títulos`],
        sinopse: 'Filmes, séries, animes, doramas, novelas e kids. Lançamentos, clássicos e produções completas.',
      };
    }

    const nome = NOME_SECAO[secao];
    const total = contagens[secao] || 0;
    return {
      titulo: nome,
      selos: [`${total.toLocaleString('pt-BR')} títulos`],
      sinopse: SOBRE_SECAO[secao] || '',
    };
  }, [itemSobMouse, fichaSobMouse, secao, contagens]);

  // Fundo de cinema dinâmico: nunca usa capa vertical de poster como fundo!
  // Carrega apenas fundos 16:9 legítimos do TMDB, pré-carregados para evitar flash.
  const backdropPadrao = useMemo(() => {
    if (!secao) return colagens.filmes[0] || null;
    return colagens[secao]?.[0] || colagens.filmes[0] || null;
  }, [secao, colagens]);

  const [backdropSobMouse, setBackdropSobMouse] = useState<string | null>(null);

  // Pré-carrega o fundo 16:9 do TMDB quando a ficha chegar
  useEffect(() => {
    if (!itemSobMouse || !fichaSobMouse?.fundo) return;
    let ativo = true;
    const url = fichaSobMouse.fundo;
    const img = new Image();
    img.src = url;
    img.onload = () => {
      if (ativo) setBackdropSobMouse(url);
    };
    return () => { ativo = false; };
  }, [itemSobMouse, fichaSobMouse]);

  // Se o usuário está sobre um item e já carregou o backdrop 16:9 do TMDB, exibe-o sem blur;
  // senão, exibe o backdrop padrão suave/ambient da seção.
  const backdropAtivo = itemSobMouse && backdropSobMouse ? backdropSobMouse : backdropPadrao;
  const backdropIsIdle = !itemSobMouse || !backdropSobMouse;

  // Abertura de títulos vindos do histórico de navegação
  useEffect(() => {
    const st = local.state as { abrir?: ItemDestaque; aba?: Secao; secao?: Secao } | null;
    if (!st || (!st.abrir && !st.aba && !st.secao)) return;
    const id = window.setTimeout(() => {
      if (st.secao) setSecao(st.secao);
      else if (st.aba) setSecao(st.aba);
      if (st.abrir) void abrirItemDestaque(st.abrir);
      navegar(local.pathname, { replace: true, state: null });
    }, 0);
    return () => window.clearTimeout(id);
  }, [local.state, local.pathname, navegar, abrirItemDestaque]);

  // Observer do sentinela da grade
  useEffect(() => {
    const alvo = sentinelaRef.current;
    if (!alvo || modo !== 'explorar') return;
    const observer = new IntersectionObserver(
      ([entry]) => {
        if (entry.isIntersecting) {
          setPagina((atual) => ({
            filtro: filtroAtual,
            quantos: (atual.filtro === filtroAtual ? atual.quantos : PAGINA) + PAGINA,
          }));
        }
      },
      { rootMargin: '600px' },
    );
    observer.observe(alvo);
    return () => observer.disconnect();
  }, [filtroAtual, modo]);


  // Ficha do título aberto
  const [tmdbFallbackId, setTmdbFallbackId] = useState<number | null>(null);
  const idDiretoItem = (aberto as (Item & { tmdbId?: number }) | null)?.tmdbId ?? null;
  const idFicha = idDiretoItem ?? (aberto && generos ? idDaFicha(generos, aberto.titulo, aberto.serie) : null);
  const idEfetivo = idFicha ?? tmdbFallbackId;
  const chaveFicha = aberto && idEfetivo ? `${aberto.serie ? 's' : 'f'}:${idEfetivo}` : null;
  const ficha = chaveFicha && fichaAchada?.chave === chaveFicha ? fichaAchada.ficha : null;

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- título trocou
    setTmdbFallbackId(null);
  }, [aberto?.chave]);

  useEffect(() => {
    if (!aberto) return;
    let vivo = true;
    const ext = aberto as Item & { imdbId?: string; tmdbId?: number };
    if (idFicha) {
      const k = `${aberto.serie ? 's' : 'f'}:${idFicha}`;
      buscarFicha(idFicha, aberto.serie)
        .then((achada) => { if (vivo) setFichaAchada({ chave: k, ficha: achada }); })
        .catch(() => { if (vivo) setFichaAchada({ chave: k, ficha: null }); });
    } else if (ext.imdbId) {
      resolveImdbToTmdb(ext.imdbId, aberto.serie ? 'series' : 'movie')
        .then(async (found) => {
          if (!vivo || !found?.tmdbId) return;
          setTmdbFallbackId(found.tmdbId);
          const f = await buscarFicha(found.tmdbId, aberto.serie);
          if (vivo) setFichaAchada({ chave: `${aberto.serie ? 's' : 'f'}:${found.tmdbId}`, ficha: f });
        })
        .catch(() => {});
    } else {
      // Fallback: se não estiver no fichas.txt, busca dinamicamente pelo título no TMDB
      melhorMatch(aberto.titulo, aberto.serie ? 'tv' : 'movie')
        .then(async (match) => {
          if (!vivo || !match?.resultado?.id) return;
          const novoId = match.resultado.id;
          setTmdbFallbackId(novoId);
          const f = await buscarFicha(novoId, aberto.serie);
          if (vivo) setFichaAchada({ chave: `${aberto.serie ? 's' : 'f'}:${novoId}`, ficha: f });
        })
        .catch(() => {});
    }
    return () => { vivo = false; };
  }, [aberto, idFicha]);

  // Filmografia do Ator
  useEffect(() => {
    if (!ator || !generos) return;
    let vivo = true;
    const idAtor = ator.id;
    buscarPerfil(idAtor).then((achado) => { if (vivo) setPerfilAchado({ ator: idAtor, perfil: achado }); });

    (async () => {
      const creditos = await creditosDe(idAtor);
      const [comFilmes, comSeries] = await Promise.all([listarTudo(false), listarTudo(true)]);
      if (!vivo) return;

      const porNome = new Map<string, Achado>();
      for (const achado of [...comFilmes, ...comSeries]) {
        porNome.set(`${achado.serie ? 's' : 'f'}|${achado.titulo}`, achado);
      }

      const vistos = new Set<string>();
      const saida: Trabalho[] = [];
      for (const credito of creditos) {
        const titulo = tituloDoId(generos, credito.id, credito.serie);
        if (!titulo) continue;
        const marca = credito.serie ? 's' : 'f';
        const achado = porNome.get(`${marca}|${titulo}`) ?? porNome.get(`${marca}|${semAno(titulo)}`);
        if (!achado) continue;
        const chave = `${marca}:${achado.letra}:${achado.titulo}`;
        if (vistos.has(chave)) continue;
        vistos.add(chave);
        saida.push({
          item: {
            chave,
            titulo: achado.titulo,
            rotulo: achado.nomeCompleto || achado.titulo,
            serie: achado.serie,
            letra: achado.letra,
            ano: achado.ano,
          },
          capa: credito.capa ?? capaDaFicha(generos, achado.titulo, achado.serie),
          papel: credito.papel,
        });
      }
      setFilmografiaAchada({ ator: idAtor, lista: saida });
    })();

    return () => { vivo = false; };
  }, [ator, generos]);

  const fecharModal = useCallback(() => {
    aberturaRef.current += 1;
    setAberto(null);
    setEpisodiosAbertos(null);
    setFontesAbertas(null);
    setErroModal(null);
    setModalCarregando(false);
    setAtor(null);
  }, []);

  const fecharAtor = useCallback(() => setAtor(null), []);
  useVoltarFecha(!!aberto, fecharModal);
  useVoltarFecha(!!ator, fecharAtor);

  // Reproduzir filme
  const tocarFilme = useCallback(
    (titulo: string, fontes: MovieSource[], escolhida?: string) => {
      const ordenadas = httpsFirst(fontes);
      const primeira = escolhida ?? ordenadas[0]?.url;
      if (!primeira) return;
      const ext = aberto as (Item & Partial<AddonItemDestaque>) | null;
      const tmdbFinal =
        ext?.tmdbId ||
        (generos && idDaFicha(generos, titulo, false)) ||
        tmdbFallbackId ||
        undefined;
      const origem: AddonItemDestaque | undefined = aberto ? {
        tipo: aberto.chave.startsWith('animes') ? 'a' : aberto.chave.startsWith('doramas') ? 'd' : aberto.serie ? 's' : 'f',
        titulo: aberto.titulo,
        letra: aberto.letra,
        ano: aberto.ano ?? '',
        capa: ext?.capa || (generos && capaDaFicha(generos, aberto.titulo, aberto.serie)) || '',
        tmdbId: tmdbFinal,
        imdbId: ext?.imdbId,
        addonMetaId: ext?.addonMetaId,
      } : undefined;

      onSelectMovie(
        {
          tmdbId: tmdbFinal,
          imdbId: ext?.imdbId,
          addonMetaId: ext?.addonMetaId,
          origem,
          id: `movie-${titulo}-${primeira}`.slice(0, 200),
          name: titulo,
          url: primeira,
          sources: ordenadas,
          initialSourceUrl: escolhida,
          category: 'Filmes',
          type: 'movie',
        },
        null,
      );
    },
    [onSelectMovie, generos, aberto, tmdbFallbackId],
  );

  // Reproduzir episódio de série
  const episodiosAgrupados = useMemo(() => agruparEpisodios(episodiosAbertos ?? []), [episodiosAbertos]);
  const temporadas = useMemo(
    () => [...new Set(episodiosAgrupados.map((e) => e.temporada))].sort((a, b) => a - b),
    [episodiosAgrupados],
  );

  const filmesDaSerie = useMemo<Movie[]>(() => {
    if (!aberto?.serie) return [];
    const ext = aberto as Item & Partial<AddonItemDestaque>;
    const tmdbSeriesId =
      ext.tmdbId ||
      (generos && idDaFicha(generos, aberto.titulo, true)) ||
      (aberto.colecao?.tmdbId ? Number(aberto.colecao.tmdbId) : undefined) ||
      tmdbFallbackId ||
      undefined;
    return episodiosAgrupados.map((e) => ({
      id: `series-${aberto.chave}-s${e.temporada}e${e.numero}`,
      name: `${aberto.rotulo} · T${e.temporada}:E${e.numero}`,
      url: e.fontes[0]?.url ?? '',
      sources: e.fontes,
      category: 'Séries',
      type: 'series' as const,
      seriesName: aberto.rotulo,
      seasonNumber: e.temporada,
      episodeNumber: e.numero,
      tmdbId: tmdbSeriesId,
      imdbId: ext.imdbId,
      addonMetaId: ext.addonMetaId,
      origem: {
        tipo: aberto.chave.startsWith('animes') ? 'a' : aberto.chave.startsWith('doramas') ? 'd' : 's',
        titulo: aberto.titulo,
        letra: aberto.letra,
        ano: aberto.ano ?? '',
        capa: ext.capa || (generos && capaDaFicha(generos, aberto.titulo, true, aberto.colecao?.tmdbId)) || '',
        tmdbId: tmdbSeriesId,
        imdbId: ext.imdbId,
        addonMetaId: ext.addonMetaId,
      } as AddonItemDestaque,
    })).filter((m) => !!m.url);
  }, [aberto, episodiosAgrupados, generos, tmdbFallbackId]);

  const tocarEpisodio = useCallback(
    (episodio: EpisodioAgrupado) => {
      if (!aberto) return;
      const movie = filmesDaSerie.find(
        (m) => m.seasonNumber === episodio.temporada && m.episodeNumber === episodio.numero,
      );
      if (!movie) return;
      setTemporada(episodio.temporada);
      setUltimoEpisodioId(movie.id);
      const info: SeriesEpisodeInfo = {
        currentEpisode: episodio.numero,
        currentSeason: episodio.temporada,
        totalEpisodes: filmesDaSerie.length,
        episodes: filmesDaSerie,
        seriesName: aberto.rotulo,
      };
      onSelectMovie(movie, info);
    },
    [aberto, filmesDaSerie, onSelectMovie],
  );

  // Onde continuar na série
  const partidaSerie = useMemo(() => {
    if (!aberto?.serie || !episodiosAgrupados.length) return null;
    const andamento = listaAndamento();
    const itemAndamento = andamento.find((a) => a.origem.titulo === aberto.titulo);
    if (itemAndamento) {
      const match = /T(\d+)[:\s]E(\d+)/i.exec(itemAndamento.rotulo);
      if (match) {
        const t = Number(match[1]);
        const n = Number(match[2]);
        const achou = episodiosAgrupados.find((e) => e.temporada === t && e.numero === n);
        if (achou) return { temporada: t, numero: n, comecado: true };
      }
    }
    const primeiro = episodiosAgrupados[0];
    return primeiro ? { temporada: primeiro.temporada, numero: primeiro.numero, comecado: false } : null;
  }, [aberto, episodiosAgrupados]);

  const temporadaAtiva = temporada > 0 && temporadas.includes(temporada)
    ? temporada
    : (partidaSerie?.temporada ?? temporadas[0] ?? 1);

  // Detalhes dos episódios da temporada (TMDB)
  const idTmdbAberto = idEfetivo;
  useEffect(() => {
    if (!aberto?.serie || !idTmdbAberto || temporadaAtiva <= 0) return;
    let cancelado = false;
    episodiosDaTemporada(idTmdbAberto, temporadaAtiva)
      .then((lista) => {
        if (cancelado) return;
        const mapa: Record<number, EpisodioTmdb> = {};
        for (const ep of lista) mapa[ep.numero] = ep;
        setDetalhesTemporada(mapa);
      })
      .catch(() => { if (!cancelado) setDetalhesTemporada({}); });
    return () => { cancelado = true; };
  }, [aberto, idTmdbAberto, temporadaAtiva]);

  // Rolar início da trilha de episódios ao mudar de temporada
  useEffect(() => {
    trilhaEpisodiosRef.current?.scrollTo({ left: 0, behavior: 'smooth' });
  }, [temporadaAtiva]);

  // Lista da temporada ativa
  const episodiosDaTempAtiva = useMemo(() => {
    const daTemp = episodiosAgrupados.filter((e) => e.temporada === temporadaAtiva);
    if (versaoFiltro === 'todas') return daTemp;
    return daTemp.filter((e) => e.versoes.includes(versaoFiltro));
  }, [episodiosAgrupados, temporadaAtiva, versaoFiltro]);

  const versoesDisponiveis = useMemo(() => {
    const s = new Set<string>();
    for (const ep of episodiosAgrupados) {
      for (const v of ep.versoes) s.add(v);
    }
    return [...s].sort((a, b) => (a === 'leg' ? 1 : 0) - (b === 'leg' ? 1 : 0));
  }, [episodiosAgrupados]);

  // Itens da grade de busca / explorar
  const [buscaAchados, setBuscaAchados] = useState<Array<Achado & { capa?: string; tmdbId?: number; imdbId?: string; addonMetaId?: string }>>([]);
  const buscaAtiva = termoBusca.trim().length >= 2;
  useEffect(() => {
    const termo = termoBusca.trim();
    if (termo.length < 2) return;
    let vivo = true;
    const espera = setTimeout(() => {
      void (async () => {
        const res = temListaFilmes ? await buscar(termo).catch(() => []) : [];
        if (!vivo) return;
        const out: Array<Achado & { capa?: string; tmdbId?: number; imdbId?: string; addonMetaId?: string }> = [...(res || [])];
        if (temAddons) {
          const [addonMetas, tmdbItems] = await Promise.all([
            searchAddonsCatalogs(addons.filter((a) => a.enabled), termo).catch(() => []),
            searchTmdbMulti(termo).catch(() => []),
          ]);
          if (!vivo) return;
          const vistos = new Set(out.map((x) => `${x.serie ? 's' : 'f'}:${x.titulo.toLowerCase()}`));
          for (const m of addonMetas) {
            const conv = metaPreviewToItemDestaque(m);
            const k = `${conv.tipo}:${conv.titulo.toLowerCase()}`;
            if (!vistos.has(k)) {
              vistos.add(k);
              out.push({
                serie: conv.tipo === 's',
                titulo: conv.titulo,
                nomeCompleto: conv.titulo,
                letra: conv.letra,
                ano: conv.ano,
                capa: conv.capa,
                tmdbId: conv.tmdbId,
                imdbId: conv.imdbId,
                addonMetaId: conv.addonMetaId,
              });
            }
          }
          for (const td of tmdbItems) {
            const conv = discoveryToItemDestaque(td);
            const k = `${conv.tipo}:${conv.titulo.toLowerCase()}`;
            if (!vistos.has(k)) {
              vistos.add(k);
              out.push({
                serie: conv.tipo === 's',
                titulo: conv.titulo,
                nomeCompleto: conv.titulo,
                letra: conv.letra,
                ano: conv.ano,
                capa: conv.capa,
                tmdbId: conv.tmdbId,
                imdbId: conv.imdbId,
              });
            }
          }
        }
        if (vivo) setBuscaAchados(out);
      })();
    }, 220);
    return () => { vivo = false; clearTimeout(espera); };
  }, [termoBusca, temListaFilmes, temAddons, addons]);

  // Itens para a Grade Explorar
  const itensGrade = useMemo<Item[]>(() => {
    const doAcervoNaGrade = (secaoCat: SecaoCategoria): Item[] =>
      acervoDaSecao[secaoCat]
        .filter((a) => !generoFiltro || (generos && temGenero(generos, a.titulo, a.serie, generoFiltro)))
        .map((a) => ({
          chave: `${a.serie ? 's' : 'f'}:${a.titulo}:${a.ano}`,
          titulo: a.titulo,
          rotulo: a.nomeCompleto || a.titulo,
          serie: a.serie,
          letra: a.letra,
          ano: a.ano,
        }));

    if (buscaAtiva) {
      return buscaAchados
        .filter((a) => {
          if (!secao) return true;
          if (secao === 'filmes') return !a.serie;
          if (secao === 'series') return a.serie;
          return true;
        })
        .map((a) => ({
          chave: `${a.serie ? 's' : 'f'}:${a.titulo}:${a.ano}`,
          titulo: a.titulo,
          rotulo: a.nomeCompleto || a.titulo,
          serie: a.serie,
          letra: a.letra,
          ano: a.ano,
          capa: a.capa,
          tmdbId: a.tmdbId,
          imdbId: a.imdbId,
          addonMetaId: a.addonMetaId,
        }));
    }

    if (secao === 'animes') {
      return animesColecao
        .filter((s) => !generoFiltro || temGenero(generos!, s.titulo, true, generoFiltro, s.tmdbId))
        .map((s) => ({
          chave: `animes:${s.tmdbId}:${s.titulo}`,
          titulo: s.titulo,
          rotulo: s.nomeCompleto,
          serie: true,
          letra: '#',
          ano: s.ano,
          colecao: s,
        }) as Item)
        .concat(doAcervoNaGrade('animes'));
    }

    if (secao === 'doramas') {
      return doramasColecao
        .filter((s) => !generoFiltro || temGenero(generos!, s.titulo, true, generoFiltro))
        .map((s) => ({
          chave: `doramas:${s.tmdbId}:${s.titulo}`,
          titulo: s.titulo,
          rotulo: s.nomeCompleto,
          serie: true,
          letra: '#',
          ano: s.ano,
          colecao: s,
        }) as Item)
        .concat(doAcervoNaGrade('doramas'));
    }

    if (secao === 'novelinhas') return [];
    if (secao === 'novelas' || secao === 'kids') {
      return doAcervoNaGrade(secao)
        .sort((a, b) => a.titulo.localeCompare(b.titulo, 'pt-BR'));
    }

    // Sem seção (vindo dos filtros do alto do On Demand): filmes e séries juntos.
    const base = secao === 'series' ? todasSeries : secao === 'filmes' ? todosFilmes : [...todosFilmes, ...todasSeries];
    let filtrados = base;
    // Com ano, idade, nota ou ordem escolhidos, a busca é na seção inteira.
    if (letraFiltro && !filtrosExtras) {
      filtrados = filtrados.filter((a) => a.letra === letraFiltro);
    }
    if (generoFiltro && generos) {
      filtrados = filtrados.filter((a) => temGenero(generos, a.titulo, a.serie, generoFiltro));
    }
    return filtrados.map((a) => ({
      chave: `${a.serie ? 's' : 'f'}:${a.titulo}:${a.ano}`,
      titulo: a.titulo,
      rotulo: a.nomeCompleto || a.titulo,
      serie: a.serie,
      letra: a.letra,
      ano: a.ano,
    }));
  }, [buscaAtiva, buscaAchados, secao, animesColecao, doramasColecao, todasSeries, todosFilmes, letraFiltro, generoFiltro, generos, filtrosExtras, acervoDaSecao]);

  // Ano, idade, nota e ordem sobre o que a seção (e o gênero) deixou.
  const itensFiltrados = useMemo(() => {
    if (!filtrosExtras) return itensGrade;
    const ehAddon = origemFiltro.startsWith('addon:');
    const baseDaGrade = ehAddon
      ? itensDoAddon.filter((i) => secao === 'filmes' ? !i.serie : secao === 'series' ? i.serie : true)
      : itensGrade;
    const faixa = faixasDeAno().find((f) => f.rotulo === anosFiltro)?.anos;
    const idadeMax = idadeFiltro === '' ? null : Number(idadeFiltro);
    const notaMin = Number(notaFiltro) || 0;
    const anoDe = (i: { titulo: string; serie: boolean; ano?: string }) =>
      detalheDe(detalhes, i.titulo, i.serie)?.ano || Number(i.ano) || Number((i.titulo.match(/\((\d{4})\)\s*$/) || [])[1]) || 0;
    let lista = baseDaGrade.filter((i) => {
      if (origemFiltro && !ehAddon && !origensDoTitulo(i.serie, i.titulo, i.ano || '').has(origemFiltro)) return false;
      const d = detalheDe(detalhes, i.titulo, i.serie);
      if (faixa) { const a = anoDe(i); if (a < faixa[0] || a > faixa[1]) return false; }
      if (idadeMax !== null && !(d && d.idade >= 0 && d.idade <= idadeMax)) return false;
      if (notaMin && !(d && d.nota >= notaMin)) return false;
      if (paisFiltro && d?.pais !== paisFiltro) return false;
      if (colecaoFiltro && !temColecao(colecoes, i.titulo, i.serie, colecaoFiltro)) return false;
      return true;
    });
    // O mesmo título em duas pastas ("Jack" e "Jack (1993)") aparece uma vez só.
    const vistos = new Set<string>();
    lista = lista.filter((i) => {
      const base = i.titulo.replace(/\s*\(\d{4}\)\s*$/, '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
      const chave = `${i.serie ? 's' : 'f'}|${base}|${anoDe(i)}`;
      if (vistos.has(chave)) return false;
      vistos.add(chave);
      return true;
    });
    if (ordemFiltro === 'novos') lista = [...lista].sort((a, b) => anoDe(b) - anoDe(a));
    else if (ordemFiltro === 'populares') lista = [...lista].sort((a, b) => (detalheDe(detalhes, b.titulo, b.serie)?.popularidade || 0) - (detalheDe(detalhes, a.titulo, a.serie)?.popularidade || 0));
    else if (ordemFiltro === 'melhores') lista = [...lista].sort((a, b) => (detalheDe(detalhes, b.titulo, b.serie)?.nota || 0) - (detalheDe(detalhes, a.titulo, a.serie)?.nota || 0));
    return lista;
  }, [itensGrade, filtrosExtras, anosFiltro, idadeFiltro, notaFiltro, paisFiltro, colecaoFiltro, colecoes, ordemFiltro, detalhes, origemFiltro, itensDoAddon, secao]);

  const paisesDisponiveis = useMemo(() => paisesDoAcervo(detalhes), [detalhes]);

  /** As origens: Saimo (se ligado), cada lista da pessoa com filmes/séries, cada addon ativo. */
  const opcoesDeOrigem = (() => {
    const comAcervo = minhasListas().filter((l) => l.ativa && ((l.filmes ?? 0) + (l.series ?? 0)) > 0);
    const ativos = addons.filter((a) => a.enabled);
    if (!comAcervo.length && !ativos.length) return [] as { id: string; nome: string }[];
    const out: { id: string; nome: string }[] = [];
    if (linkFilmes()) out.push({ id: 'saimo', nome: 'Saimo' });
    comAcervo.forEach((l) => out.push({ id: 'lista:' + l.id, nome: l.nome }));
    ativos.forEach((a) => out.push({ id: 'addon:' + a.id, nome: a.manifest.name || a.id }));
    return out;
  })();

  const escolherOrigem = (id: string) => {
    setOrigemFiltro(id);
    setItensDoAddon([]);
    if (!id.startsWith('addon:')) return;
    const tipo = secao === 'filmes' ? 'movie' : secao === 'series' ? 'series' : undefined;
    void loadAddonCatalogItems(id.slice(6), tipo).then((itens) => {
      setItensDoAddon(itens.map((d) => ({
        chave: `addon:${d.tipo}:${d.addonMetaId || d.titulo}`,
        titulo: d.titulo,
        rotulo: d.ano ? `${d.titulo} (${d.ano})` : d.titulo,
        serie: d.tipo === 's',
        letra: d.letra,
        ano: d.ano,
        capa: d.capa,
        tmdbId: d.tmdbId,
        imdbId: d.imdbId,
        addonMetaId: d.addonMetaId,
      })));
    });
  };

  /**
   * Os filtros do acervo (coleção, ano, idade, nota, país, ordem; no alto das
   * fileiras também tipo e gênero). Valem para o acervo inteiro: escolher um
   * nas fileiras abre a grade já filtrada (sem seção, filmes e séries juntos).
   */
  const barraDeFiltros = (noTopo: boolean) => {
    const mudar = (fn: () => void) => { fn(); if (modo !== 'explorar') setModo('explorar'); };
    return (
      <div className={`vod-filtros-barra${noTopo ? ' vod-filtros-topo' : ''}`}>
              {noTopo && secao === null && (
                <label className="vod-filtro">
                  <span>Tipo</span>
                  <select value="" onChange={(e) => { const v = e.target.value as '' | 'filmes' | 'series'; if (v) { setSecao(v); setModo('explorar'); } }}>
                    <option value="">Filmes e séries</option>
                    <option value="filmes">Só filmes</option>
                    <option value="series">Só séries</option>
                  </select>
                </label>
              )}
              {noTopo && generos && generos.todos.length > 0 && (
                <label className={`vod-filtro${generoFiltro ? ' ativo' : ''}`}>
                  <span>Gênero</span>
                  <select value={generoFiltro} onChange={(e) => mudar(() => setGeneroFiltro(e.target.value))}>
                    <option value="">Todos</option>
                    {generos.todos.map((g) => <option key={g} value={g}>{g}</option>)}
                  </select>
                </label>
              )}

              {colecoes && (
                <label className={`vod-filtro${colecaoFiltro ? ' ativo' : ''}`}>
                  <span>Coleção</span>
                  <select value={colecaoFiltro} onChange={(e) => mudar(() => setColecaoFiltro(e.target.value))}>
                    <option value="">Todas</option>
                    {[...new Set(colecoes.filtros.map((f) => f.grupo))].map((g) => (
                      <optgroup key={g} label={g}>
                        {colecoes.filtros.filter((f) => f.grupo === g).map((f) => <option key={f.id} value={f.id}>{f.rotulo}</option>)}
                      </optgroup>
                    ))}
                  </select>
                </label>
              )}
              {opcoesDeOrigem.length > 0 && (
                <label className={`vod-filtro${origemFiltro ? ' ativo' : ''}`}>
                  <span>Origem</span>
                  <select value={origemFiltro} onChange={(e) => mudar(() => escolherOrigem(e.target.value))}>
                    <option value="">Tudo</option>
                    {opcoesDeOrigem.map((o) => <option key={o.id} value={o.id}>{o.nome}</option>)}
                  </select>
                </label>
              )}
              <label className={`vod-filtro${anosFiltro ? ' ativo' : ''}`}>
                <span>Ano</span>
                <select value={anosFiltro} onChange={(e) => mudar(() => setAnosFiltro(e.target.value))}>
                  <option value="">Todos</option>
                  {faixasDeAno().map((f) => <option key={f.rotulo} value={f.rotulo}>{f.rotulo}</option>)}
                </select>
              </label>
              <label className={`vod-filtro${idadeFiltro ? ' ativo' : ''}`}>
                <span>Idade</span>
                <select value={idadeFiltro} onChange={(e) => mudar(() => setIdadeFiltro(e.target.value))}>
                  <option value="">Todas</option>
                  <option value="0">Livre</option>
                  {[10, 12, 14, 16].map((i) => <option key={i} value={String(i)}>Até {i} anos</option>)}
                </select>
              </label>
              <label className={`vod-filtro${notaFiltro ? ' ativo' : ''}`}>
                <span>Nota</span>
                <select value={notaFiltro} onChange={(e) => mudar(() => setNotaFiltro(e.target.value))}>
                  <option value="">Qualquer</option>
                  {[6, 7, 8].map((n) => <option key={n} value={String(n)}>{n} ou mais</option>)}
                </select>
              </label>
              {paisesDisponiveis.length > 0 && (
                <label className={`vod-filtro${paisFiltro ? ' ativo' : ''}`}>
                  <span>País</span>
                  <select value={paisFiltro} onChange={(e) => mudar(() => setPaisFiltro(e.target.value))}>
                    <option value="">Todos</option>
                    {paisesDisponiveis.map((c) => <option key={c} value={c}>{nomeDoPais(c)}</option>)}
                  </select>
                </label>
              )}
              <label className={`vod-filtro${ordemFiltro !== 'az' ? ' ativo' : ''}`}>
                <span>Ordem</span>
                <select value={ordemFiltro} onChange={(e) => mudar(() => setOrdemFiltro(e.target.value as typeof ordemFiltro))}>
                  <option value="az">A–Z</option>
                  <option value="populares">Mais populares</option>
                  <option value="melhores">Mais bem avaliados</option>
                  <option value="novos">Mais novos</option>
                </select>
              </label>
              {filtrosExtras && (
                <button className="vod-filtro-limpar" onClick={() => { setAnosFiltro(''); setIdadeFiltro(''); setNotaFiltro(''); setPaisFiltro(''); setColecaoFiltro(''); setOrigemFiltro(''); setItensDoAddon([]); setOrdemFiltro('az'); }}>
                  Limpar filtros
                </button>
              )}
              {modo === 'explorar' && <span className="vod-filtro-total">{itensFiltrados.length.toLocaleString('pt-BR')} títulos</span>}
                  </div>
    );
  };

  return (
    <div className="vod-catalog">
      {/* ── Fundo Do Destaque (Cinema Backdrop) ── */}
      <div className="vod-fundo-destaque" aria-hidden="true">
        {backdropAtivo && (
          <img
            key={backdropAtivo}
            src={backdropAtivo}
            alt=""
            referrerPolicy="no-referrer"
            className={backdropIsIdle ? 'idle' : ''}
          />
        )}
        <div className="vod-fundo-destaque-veu-horiz" />
        <div className="vod-fundo-destaque-veu-vert" />
      </div>

      {/* ── Hero Destaque Topo (DestaqueTopo) ── */}
      <header className="vod-destaque-topo">
        <h1 className="vod-destaque-titulo" title={heroiAtual.titulo}>
          {heroiAtual.titulo}
        </h1>
        <div className="vod-destaque-meta">
          {heroiAtual.selos.map((s, idx) => (
            <span key={idx} className={s.startsWith('★') ? 'com-nota' : ''}>
              {s}
            </span>
          ))}
        </div>
        <p className="vod-destaque-sinopse">
          {heroiAtual.sinopse || '\u00A0'}
        </p>
      </header>

      {/* ── Barra de Navegação / Sub-Categorias ── */}
      <nav className="vod-sub-barra" aria-label="Subcategorias do On Demand">
        <div className="vod-sub-barra-pills" ref={subBarraPillsRef}>
          {(secao !== null || modo === 'explorar') ? (
            <button
              className="vod-sub-pill vod-sub-pill-voltar"
              onClick={() => {
                if (modo === 'explorar' && secao === null) setModo('fileiras');
                else if (secao !== null) { setSecao(null); setModo('fileiras'); }
                else onBack();
              }}
              title="Voltar"
            >
              ‹ Voltar
            </button>
          ) : (
            <button
              className="vod-sub-pill vod-sub-pill-voltar"
              onClick={onBack}
              title="Voltar ao início"
            >
              ‹ Início
            </button>
          )}
          <button
            className={`vod-sub-pill${secao === null ? ' ativa' : ''}`}
            onClick={() => { setSecao(null); setModo('fileiras'); }}
          >
            On Demand
          </button>
          <button
            className={`vod-sub-pill${secao === 'filmes' ? ' ativa' : ''}`}
            onClick={() => { setSecao('filmes'); setModo('fileiras'); }}
          >
            Filmes
          </button>
          <button
            className={`vod-sub-pill${secao === 'series' ? ' ativa' : ''}`}
            onClick={() => { setSecao('series'); setModo('fileiras'); }}
          >
            Séries
          </button>
          <button
            className={`vod-sub-pill${secao === 'animes' ? ' ativa' : ''}`}
            onClick={() => { setSecao('animes'); setModo('fileiras'); }}
          >
            Animes
          </button>
          <button
            className={`vod-sub-pill${secao === 'doramas' ? ' ativa' : ''}`}
            onClick={() => { setSecao('doramas'); setModo('fileiras'); }}
          >
            Doramas
          </button>
          {contagens.novelas > 0 && (
            <button
              className={`vod-sub-pill${secao === 'novelas' ? ' ativa' : ''}`}
              onClick={() => { setSecao('novelas'); setModo('fileiras'); }}
            >
              Novelas
            </button>
          )}
          {contagens.kids > 0 && (
            <button
              className={`vod-sub-pill${secao === 'kids' ? ' ativa' : ''}`}
              onClick={() => { setSecao('kids'); setModo('fileiras'); }}
            >
              Kids
            </button>
          )}
          {contagens.novelinhas > 0 && (
            <button
              className={`vod-sub-pill${secao === 'novelinhas' ? ' ativa' : ''}`}
              onClick={() => { setSecao('novelinhas'); setModo('fileiras'); }}
            >
              Novelinhas
            </button>
          )}
          {isAdultUnlocked && (
            <button
              className={`vod-sub-pill${secao === 'extra' ? ' ativa' : ''}`}
              onClick={() => { setSecao('extra'); setModo('explorar'); }}
            >
              18+
            </button>
          )}
        </div>

        <div className="vod-sub-barra-acoes">
          <label className="vod-sub-busca" title="Buscar no catálogo">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
              <circle cx="11" cy="11" r="7" />
              <path d="m20 20-3.5-3.5" />
            </svg>
            <input
              type="search"
              placeholder="Buscar título…"
              value={termoBusca}
              onChange={(e) => {
                setTermoBusca(e.target.value);
                if (e.target.value.trim().length >= 2) setModo('explorar');
              }}
            />
          </label>

          {secao !== 'novelinhas' && <button
            className={`vod-sub-btn-modo${modo === 'explorar' ? ' ativo' : ''}`}
            onClick={() => setModo((m) => (m === 'fileiras' ? 'explorar' : 'fileiras'))}
            title={modo === 'fileiras' ? 'Filtrar por gênero, ano, idade e nota' : 'Ver em fileiras'}
          >
            {modo === 'fileiras' ? 'Filtrar' : 'Fileiras'}
          </button>}
        </div>
      </nav>

      {/* ── Novelinhas: grade em pé e player vertical próprios ── */}
      {secao === 'novelinhas' && <NovelinhasTela />}

      {/* ── Exibição: FILEIRAS (Modo Principal) ── */}
      {modo === 'fileiras' && secao !== 'novelinhas' && (
        <div className="vod-conteudo-fileiras">
          {(secao === null || secao === 'filmes' || secao === 'series') && (detalhes || colecoes || generos) && barraDeFiltros(true)}
          {/* Fileira 1: Categorias (Quando na raiz On Demand) */}
          {secao === null && (
            <section className="vod-fileira">
              <header className="vod-fileira-header">
                <h2>Categorias</h2>
              </header>
              <div className="vod-fileira-trilho-wrapper">
                <div className="vod-secoes-grid">
                  {/* Filmes Card */}
                  <button
                    className="vod-card-secao secao-filmes"
                    onClick={() => { setSecao('filmes'); setModo('fileiras'); }}
                    onMouseEnter={() => passarItem({ tipo: 'f', titulo: 'Filmes', letra: '#', ano: '', capa: colagens.filmes[0] || '' })}
                    onMouseLeave={() => passarItem(null)}
                  >
                    <div className="vod-card-secao-colagem">
                      {colagens.filmes.map((c, i) => (
                        <ImagemLazy key={i} src={c} alt="" referrerPolicy="no-referrer" />
                      ))}
                    </div>
                    <div className="vod-card-secao-veu" />
                    <div className="vod-card-secao-info">
                      <div className="vod-card-secao-icone" style={{ background: '#4fe3d0' }}>
                        <svg viewBox="0 0 24 24" fill="currentColor">
                          <path d="M4 3h16a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2zm2 2v3h3V5H6zm5 0v3h3V5h-3zm5 0v3h3V5h-3zM4 10v4h16v-4H4zm2 6v3h3v-3H6zm5 0v3h3v-3h-3zm5 0v3h3v-3h-3z" />
                        </svg>
                      </div>
                      <div>
                        <h3>Filmes</h3>
                        <p>{contagens.filmes.toLocaleString('pt-BR')} títulos</p>
                      </div>
                    </div>
                  </button>

                  {/* Séries Card */}
                  <button
                    className="vod-card-secao secao-series"
                    onClick={() => { setSecao('series'); setModo('fileiras'); }}
                    onMouseEnter={() => passarItem({ tipo: 's', titulo: 'Séries', letra: '#', ano: '', capa: colagens.series[0] || '' })}
                    onMouseLeave={() => passarItem(null)}
                  >
                    <div className="vod-card-secao-colagem">
                      {colagens.series.map((c, i) => (
                        <ImagemLazy key={i} src={c} alt="" referrerPolicy="no-referrer" />
                      ))}
                    </div>
                    <div className="vod-card-secao-veu" />
                    <div className="vod-card-secao-info">
                      <div className="vod-card-secao-icone" style={{ background: '#7aa2ff' }}>
                        <svg viewBox="0 0 24 24" fill="currentColor">
                          <rect x="2" y="7" width="20" height="15" rx="2" />
                          <polyline points="17 2 12 7 7 2" fill="none" stroke="currentColor" strokeWidth="2" />
                        </svg>
                      </div>
                      <div>
                        <h3>Séries</h3>
                        <p>{contagens.series.toLocaleString('pt-BR')} títulos</p>
                      </div>
                    </div>
                  </button>

                  {/* Animes Card */}
                  <button
                    className="vod-card-secao secao-animes"
                    onClick={() => { setSecao('animes'); setModo('fileiras'); }}
                    onMouseEnter={() => passarItem({ tipo: 'a', titulo: 'Animes', letra: '#', ano: '', capa: colagens.animes[0] || '' })}
                    onMouseLeave={() => passarItem(null)}
                  >
                    <div className="vod-card-secao-colagem">
                      {colagens.animes.map((c, i) => (
                        <ImagemLazy key={i} src={c} alt="" referrerPolicy="no-referrer" />
                      ))}
                    </div>
                    <div className="vod-card-secao-veu" />
                    <div className="vod-card-secao-info">
                      <div className="vod-card-secao-icone" style={{ background: '#ffb454' }}>
                        <svg viewBox="0 0 24 24" fill="currentColor">
                          <path d="M12 2l2.4 7.2h7.6l-6.2 4.5 2.4 7.3-6.2-4.5-6.2 4.5 2.4-7.3-6.2-4.5h7.6z" />
                        </svg>
                      </div>
                      <div>
                        <h3>Animes</h3>
                        <p>{contagens.animes.toLocaleString('pt-BR')} títulos</p>
                      </div>
                    </div>
                  </button>

                  {/* Doramas Card */}
                  <button
                    className="vod-card-secao secao-doramas"
                    onClick={() => { setSecao('doramas'); setModo('fileiras'); }}
                    onMouseEnter={() => passarItem({ tipo: 'd', titulo: 'Doramas', letra: '#', ano: '', capa: colagens.doramas[0] || '' })}
                    onMouseLeave={() => passarItem(null)}
                  >
                    <div className="vod-card-secao-colagem">
                      {colagens.doramas.map((c, i) => (
                        <ImagemLazy key={i} src={c} alt="" referrerPolicy="no-referrer" />
                      ))}
                    </div>
                    <div className="vod-card-secao-veu" />
                    <div className="vod-card-secao-info">
                      <div className="vod-card-secao-icone" style={{ background: '#ff7eb6' }}>
                        <svg viewBox="0 0 24 24" fill="currentColor">
                          <path d="M12 21.35l-1.45-1.32C5.4 15.36 2 12.28 2 8.5 2 5.42 4.42 3 7.5 3c1.74 0 3.41.81 4.5 2.09C13.09 3.81 14.76 3 16.5 3 19.58 3 22 5.42 22 8.5c0 3.78-3.4 6.86-8.55 11.54L12 21.35z" />
                        </svg>
                      </div>
                      <div>
                        <h3>Doramas</h3>
                        <p>{contagens.doramas.toLocaleString('pt-BR')} títulos</p>
                      </div>
                    </div>
                  </button>

                  {/* Novelas Card */}
                  {contagens.novelas > 0 && (
                    <button
                      className="vod-card-secao secao-novelas"
                      onClick={() => { setSecao('novelas'); setModo('fileiras'); }}
                      onMouseEnter={() => passarItem({ tipo: 's', titulo: 'Novelas', letra: '#', ano: '', capa: colagens.novelas[0] || '' })}
                      onMouseLeave={() => passarItem(null)}
                    >
                      <div className="vod-card-secao-colagem">
                        {colagens.novelas.map((c, i) => (
                          <ImagemLazy key={i} src={c} alt="" referrerPolicy="no-referrer" />
                        ))}
                      </div>
                      <div className="vod-card-secao-veu" />
                      <div className="vod-card-secao-info">
                        <div className="vod-card-secao-icone" style={{ background: '#c792ea' }}>
                          <svg viewBox="0 0 24 24" fill="currentColor">
                            <path d="M12 2a5 5 0 0 1 5 5c0 2.4-1.7 4.4-4 4.9V14h3v2h-3v6h-2v-6H8v-2h3v-2.1A5 5 0 0 1 12 2zm0 2a3 3 0 1 0 0 6 3 3 0 0 0 0-6z" />
                          </svg>
                        </div>
                        <div>
                          <h3>Novelas</h3>
                          <p>{contagens.novelas.toLocaleString('pt-BR')} títulos</p>
                        </div>
                      </div>
                    </button>
                  )}

                  {/* Novelinhas Card */}
                  {contagens.novelinhas > 0 && (
                    <button
                      className="vod-card-secao secao-novelinhas"
                      onClick={() => { setSecao('novelinhas'); setModo('fileiras'); }}
                      onMouseEnter={() => passarItem({ tipo: 's', titulo: 'Novelinhas', letra: '#', ano: '', capa: colagens.novelinhas[0] || '' })}
                      onMouseLeave={() => passarItem(null)}
                    >
                      <div className="vod-card-secao-colagem">
                        {colagens.novelinhas.map((c, i) => (
                          <ImagemLazy key={i} src={c} alt="" referrerPolicy="no-referrer" />
                        ))}
                      </div>
                      <div className="vod-card-secao-veu" />
                      <div className="vod-card-secao-info">
                        <div className="vod-card-secao-icone" style={{ background: '#ff7eb6' }}>
                          <svg viewBox="0 0 24 24" fill="currentColor">
                            <path d="M8 2h8a2 2 0 0 1 2 2v16a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2zm2 6v8l6-4-6-4z" />
                          </svg>
                        </div>
                        <div>
                          <h3>Novelinhas</h3>
                          <p>{contagens.novelinhas.toLocaleString('pt-BR')} minisséries em pé</p>
                        </div>
                      </div>
                    </button>
                  )}

                  {/* Kids Card */}
                  {contagens.kids > 0 && (
                    <button
                      className="vod-card-secao secao-kids"
                      onClick={() => { setSecao('kids'); setModo('fileiras'); }}
                      onMouseEnter={() => passarItem({ tipo: 's', titulo: 'Kids', letra: '#', ano: '', capa: colagens.kids[0] || '' })}
                      onMouseLeave={() => passarItem(null)}
                    >
                      <div className="vod-card-secao-colagem">
                        {colagens.kids.map((c, i) => (
                          <ImagemLazy key={i} src={c} alt="" referrerPolicy="no-referrer" />
                        ))}
                      </div>
                      <div className="vod-card-secao-veu" />
                      <div className="vod-card-secao-info">
                        <div className="vod-card-secao-icone" style={{ background: '#7ee787' }}>
                          <svg viewBox="0 0 24 24" fill="currentColor">
                            <path d="M12 2a10 10 0 1 1 0 20 10 10 0 0 1 0-20zm-3.5 7a1.5 1.5 0 1 0 0 3 1.5 1.5 0 0 0 0-3zm7 0a1.5 1.5 0 1 0 0 3 1.5 1.5 0 0 0 0-3zM7.8 14a4.5 4.5 0 0 0 8.4 0H7.8z" />
                          </svg>
                        </div>
                        <div>
                          <h3>Kids</h3>
                          <p>{contagens.kids.toLocaleString('pt-BR')} títulos</p>
                        </div>
                      </div>
                    </button>
                  )}
                </div>
              </div>
            </section>
          )}

          {/* Continue assistindo */}
          {itensAndamento.length > 0 && (
            <CarrosselFileira
              titulo="Continue assistindo"
              itens={itensAndamento}
              aoAbrir={abrirItemDestaque}
              aoPassar={passarItem}
              aoRemover={(item) => {
                removerAndamento(item.titulo);
                setVersaoAndamento((v) => v + 1);
              }}
            />
          )}

          {/* Destaques do catálogo (Filtrados por seção ou todos) */}
          {filasDestaque.map((fila, idx) => {
            const itensDaFila = secao
              ? fila.itens.filter((i) => {
                if (secao === 'filmes') return i.tipo === 'f';
                if (secao === 'series') return i.tipo === 's';
                if (secao === 'animes') return i.tipo === 'a' || (i.tipo === 's' && temCategoria(categoriasMapa, i.titulo, true, 'anime'));
                if (secao === 'doramas') return i.tipo === 'd' || (i.tipo === 's' && temCategoria(categoriasMapa, i.titulo, true, 'dorama'));
                if (secao === 'novelas') return temCategoria(categoriasMapa, i.titulo, i.tipo !== 'f', 'novela');
                if (secao === 'kids') return temCategoria(categoriasMapa, i.titulo, i.tipo !== 'f', 'kids');
                return false;
              })
              : fila.itens;
            // O destaque às vezes traz o mesmo título duas vezes (coleção e acervo).
            const vistosNaFila = new Set<string>();
            const itensUnicos = itensDaFila.filter((i) => {
              const k = `${i.tipo}:${i.titulo}:${i.ano}`;
              if (vistosNaFila.has(k)) return false;
              vistosNaFila.add(k);
              return true;
            });
            if (itensUnicos.length < 3) return null;
            const elemento = (
              <CarrosselFileira
                key={fila.titulo}
                titulo={fila.titulo}
                itens={itensUnicos}
                aoAbrir={abrirItemDestaque}
                aoPassar={passarItem}
              />
            );
            return idx < 2 ? elemento : <LazyFileira key={fila.titulo}>{elemento}</LazyFileira>;
          })}

          {/* Fileiras de Gênero dinâmicas com Lazy Loading (Filmes, Séries, Animes ou Doramas) */}
          {fileirasSemRepetir.map((fg) => (
            <LazyFileira key={fg.titulo}>
              <CarrosselFileira
                titulo={fg.titulo}
                itens={fg.itens}
                aoAbrir={abrirItemDestaque}
                aoPassar={passarItem}
                verTodos={() => {
                  setSecao(secao && secao !== 'extra' ? secao : 'filmes');
                  setGeneroFiltro(fg.genero);
                  setModo('explorar');
                }}
                rotuloVerTodos={fg.genero ? `Todos de ${fg.genero}` : 'Ver todos'}
              />
            </LazyFileira>
          ))}

          {/* Coleções: Marvel, DC, Star Wars, Pixar, Netflix... */}
          {fileirasDeColecao.map((fc) => (
            <LazyFileira key={`col-${fc.colecao}`}>
              <CarrosselFileira
                titulo={fc.titulo}
                itens={fc.itens}
                aoAbrir={abrirItemDestaque}
                aoPassar={passarItem}
                verTodos={() => {
                  setSecao(secao === 'series' ? 'series' : 'filmes');
                  setGeneroFiltro('');
                  setColecaoFiltro(fc.colecao);
                  setModo('explorar');
                }}
                rotuloVerTodos={`Todos de ${fc.titulo}`}
              />
            </LazyFileira>
          ))}

          {/* Seção Explorar de A a Z */}
          <section className="vod-fileira">
            <header className="vod-fileira-header">
              <h2>
                {secao && secao !== 'extra' ? `Explorar ${NOME_SECAO[secao]} de A a Z` : 'Explorar de A a Z'}
              </h2>
            </header>
            <div className="vod-secoes-grid">
              {(secao === null || secao === 'filmes') && (
                <button
                  className="vod-card-secao secao-az"
                  onClick={() => { setSecao('filmes'); setModo('explorar'); }}
                >
                  <div className="vod-card-secao-info">
                    <div className="vod-card-secao-icone" style={{ background: '#4fe3d0' }}>
                      <span style={{ fontSize: '1.2rem', fontWeight: 800 }}>A-Z</span>
                    </div>
                    <div>
                      <h3>Filmes de A a Z</h3>
                      <p>{contagens.filmes.toLocaleString('pt-BR')} títulos no índice</p>
                    </div>
                  </div>
                </button>
              )}

              {(secao === null || secao === 'series') && (
                <button
                  className="vod-card-secao secao-az"
                  onClick={() => { setSecao('series'); setModo('explorar'); }}
                >
                  <div className="vod-card-secao-info">
                    <div className="vod-card-secao-icone" style={{ background: '#7aa2ff' }}>
                      <span style={{ fontSize: '1.2rem', fontWeight: 800 }}>A-Z</span>
                    </div>
                    <div>
                      <h3>Séries de A a Z</h3>
                      <p>{contagens.series.toLocaleString('pt-BR')} temporadas completas</p>
                    </div>
                  </div>
                </button>
              )}

              {(secao === null || secao === 'animes') && (
                <button
                  className="vod-card-secao secao-az"
                  onClick={() => { setSecao('animes'); setModo('explorar'); }}
                >
                  <div className="vod-card-secao-info">
                    <div className="vod-card-secao-icone" style={{ background: '#ffb454' }}>
                      <span style={{ fontSize: '1.2rem', fontWeight: 800 }}>A-Z</span>
                    </div>
                    <div>
                      <h3>Animes de A a Z</h3>
                      <p>{contagens.animes.toLocaleString('pt-BR')} séries catalogadas</p>
                    </div>
                  </div>
                </button>
              )}

              {(secao === null || secao === 'doramas') && (
                <button
                  className="vod-card-secao secao-az"
                  onClick={() => { setSecao('doramas'); setModo('explorar'); }}
                >
                  <div className="vod-card-secao-info">
                    <div className="vod-card-secao-icone" style={{ background: '#ff7eb6' }}>
                      <span style={{ fontSize: '1.2rem', fontWeight: 800 }}>A-Z</span>
                    </div>
                    <div>
                      <h3>Doramas de A a Z</h3>
                      <p>{contagens.doramas.toLocaleString('pt-BR')} produções asiáticas</p>
                    </div>
                  </div>
                </button>
              )}

              {(secao === null || secao === 'novelas') && contagens.novelas > 0 && (
                <button
                  className="vod-card-secao secao-az"
                  onClick={() => { setSecao('novelas'); setModo('explorar'); }}
                >
                  <div className="vod-card-secao-info">
                    <div className="vod-card-secao-icone" style={{ background: '#c792ea' }}>
                      <span style={{ fontSize: '1.2rem', fontWeight: 800 }}>A-Z</span>
                    </div>
                    <div>
                      <h3>Novelas de A a Z</h3>
                      <p>{contagens.novelas.toLocaleString('pt-BR')} novelas</p>
                    </div>
                  </div>
                </button>
              )}

              {(secao === null || secao === 'kids') && contagens.kids > 0 && (
                <button
                  className="vod-card-secao secao-az"
                  onClick={() => { setSecao('kids'); setModo('explorar'); }}
                >
                  <div className="vod-card-secao-info">
                    <div className="vod-card-secao-icone" style={{ background: '#7ee787' }}>
                      <span style={{ fontSize: '1.2rem', fontWeight: 800 }}>A-Z</span>
                    </div>
                    <div>
                      <h3>Kids de A a Z</h3>
                      <p>{contagens.kids.toLocaleString('pt-BR')} desenhos e filmes</p>
                    </div>
                  </div>
                </button>
              )}
            </div>
          </section>
        </div>
      )}

      {/* ── Exibição: EXPLORAR / GRADE A-Z (Modo Grade) ── */}
      {modo === 'explorar' && secao !== 'novelinhas' && (
        <div className="vod-conteudo-grade">
          {/* Barra de Letras A-Z (com filtros de ano, idade, nota ou ordem, a busca é na seção inteira) */}
          {!ehSecaoCategoria(secao) && !filtrosExtras && (
            <div className="vod-letras-barra" role="tablist" aria-label="Letras do alfabeto">
              {LETRAS.map((l) => (
                <button
                  key={l}
                  className={`vod-letra-pill${letraFiltro === l ? ' ativa' : ''}`}
                  onClick={() => setLetraFiltro(l)}
                >
                  {l}
                </button>
              ))}
            </div>
          )}

          {/* Barra de Gêneros */}
          {generos && generos.todos.length > 0 && (
            <div className="vod-generos-barra">
              <button
                className={`vod-genero-pill${generoFiltro === '' ? ' ativa' : ''}`}
                onClick={() => setGeneroFiltro('')}
              >
                Todos
              </button>
              {generos.todos.map((g) => (
                <button
                  key={g}
                  className={`vod-genero-pill${generoFiltro === g ? ' ativa' : ''}`}
                  onClick={() => setGeneroFiltro(generoFiltro === g ? '' : g)}
                >
                  {g}
                </button>
              ))}
            </div>
          )}

          {/* Filtros: coleção, ano, idade, nota, país e ordem */}
          {(detalhes || colecoes) && barraDeFiltros(false)}

          {/* Grade de Cartões */}
          <div className="vod-grade-cards">
            {itensFiltrados.slice(0, visiveis).map((item) => {
              const extItem = item as Item & { capa?: string };
              const capaSrc = extItem.capa || (generos ? capaDaFicha(generos, item.titulo, item.serie, item.colecao?.tmdbId) : null);
              const fav = ehFavorito({ tipo: item.serie ? 's' : 'f', titulo: item.titulo, letra: item.letra, ano: item.ano || '', capa: capaSrc || '' });
              return (
                <button
                  key={item.chave}
                  className="vod-card-poster"
                  onClick={() => abrirItem(item)}
                  onMouseEnter={() => passarItem({
                    tipo: item.serie ? 's' : 'f',
                    titulo: item.titulo,
                    letra: item.letra,
                    ano: item.ano || '',
                    capa: capaSrc || '',
                  })}
                  onMouseLeave={() => passarItem(null)}
                  onContextMenu={(e) => {
                    e.preventDefault();
                    alternarFavorito({
                      tipo: item.serie ? 's' : 'f',
                      titulo: item.titulo,
                      letra: item.letra,
                      ano: item.ano || '',
                      capa: capaSrc || '',
                    });
                  }}
                  title={item.rotulo}
                >
                  <div className="vod-card-poster-thumb">
                    {capaSrc ? (
                      <ImagemLazy src={capaSrc} alt={item.rotulo} referrerPolicy="no-referrer" />
                    ) : (
                      <span className="vod-poster-letra">{item.titulo.charAt(0)}</span>
                    )}
                    {fav && <span className="vod-badge-favorito">★</span>}
                  </div>
                  <strong className="vod-card-poster-nome">{item.rotulo}</strong>
                  {item.ano && <small className="vod-card-poster-ano">{item.ano}</small>}
                </button>
              );
            })}
          </div>

          <div ref={sentinelaRef} className="vod-sentinela" aria-hidden="true" />

          {itensFiltrados.length === 0 && !carregandoDados && (
            <p className="vod-aviso">Nenhum título encontrado com os filtros atuais.</p>
          )}
        </div>
      )}

      {/* ── MODAL FICHA DE FILME OU SÉRIE (FichaTela & SerieTela 100% macOS) ── */}
      {aberto && createPortal(
        <div
          className={`vod-modal-backdrop${playerOpen ? ' vod-modal-suspenso' : ''}`}
          onMouseDown={playerOpen ? undefined : fecharModal}
        >
          <section
            ref={janelaRef}
            className="vod-modal-janela"
            role="dialog"
            aria-modal="true"
            onMouseDown={(e) => e.stopPropagation()}
          >
            {ator ? (
              /* Ator / Filmografia (AtorTela) */
              <div className="vod-ator-tela">
                <div className="vod-ator-barra">
                  <button className="vod-btn-voltar" onClick={() => setAtor(null)}>
                    ‹ Voltar à ficha
                  </button>
                  <button className="vod-btn-fechar" onClick={fecharModal} aria-label="Fechar">×</button>
                </div>
                <header className="vod-ator-topo">
                  <div className="vod-ator-foto">
                    {perfilAchado?.perfil?.foto || ator.foto ? (
                      <img src={perfilAchado?.perfil?.foto || ator.foto || ''} alt="" />
                    ) : (
                      <span aria-hidden="true">{ator.nome.charAt(0)}</span>
                    )}
                  </div>
                  <div className="vod-ator-dados">
                    <h2>{perfilAchado?.perfil?.nome || ator.nome}</h2>
                    {perfilAchado?.perfil?.dados && <p className="vod-ator-info-extra">{perfilAchado.perfil.dados}</p>}
                    {perfilAchado?.perfil?.biografia && <p className="vod-ator-biografia">{perfilAchado.perfil.biografia}</p>}
                  </div>
                </header>

                <h3 className="vod-ator-contagem">
                  {filmografiaAchada === null
                    ? 'Procurando obras no acervo…'
                    : filmografiaAchada.lista.length === 1
                    ? '1 título neste acervo'
                    : `${filmografiaAchada.lista.length} títulos neste acervo`}
                </h3>

                {filmografiaAchada?.lista && (
                  <div className="vod-ator-grade">
                    {filmografiaAchada.lista.map(({ item, capa, papel }) => (
                      <button
                        key={item.chave}
                        className="vod-card-poster"
                        onClick={() => { setAtor(null); abrirItem(item); }}
                      >
                        <div className="vod-card-poster-thumb">
                          {capa ? (
                            <img src={capa} alt="" loading="lazy" />
                          ) : (
                            <span className="vod-poster-letra">{item.titulo.charAt(0)}</span>
                          )}
                        </div>
                        <strong className="vod-card-poster-nome">{item.rotulo}</strong>
                        <small className="vod-card-poster-ano">{papel}</small>
                      </button>
                    ))}
                  </div>
                )}
              </div>
            ) : (
              /* Ficha do Filme ou Série */
              <>
                <div className="vod-ficha-hero">
                  {ficha?.fundo && (
                    <img className="vod-ficha-hero-fundo" src={ficha.fundo} alt="" referrerPolicy="no-referrer" />
                  )}
                  <div className="vod-ficha-hero-veu" />
                  <button className="vod-btn-fechar" onClick={fecharModal} aria-label="Fechar">×</button>

                  <div className="vod-ficha-hero-corpo">
                    {/* Capa Vertical */}
                    <div className="vod-ficha-hero-capa">
                      {ficha?.capa || aberto.capa || (generos ? capaDaFicha(generos, aberto.titulo, aberto.serie) : null) ? (
                        <img
                          src={ficha?.capa || aberto.capa || capaDaFicha(generos!, aberto.titulo, aberto.serie) || ''}
                          alt=""
                          referrerPolicy="no-referrer"
                        />
                      ) : (
                        <span className="vod-poster-letra-grande">{aberto.titulo.charAt(0)}</span>
                      )}
                    </div>

                    {/* Metadados e Ações */}
                    <div className="vod-ficha-hero-detalhes">
                      <span className="vod-ficha-tag-tipo">
                        {aberto.serie ? (aberto.chave.startsWith('animes') ? 'ANIME' : aberto.chave.startsWith('doramas') ? 'DORAMA' : 'SÉRIE') : 'FILME'}
                      </span>
                      <h2 className="vod-ficha-titulo">{semAno(aberto.titulo)}</h2>
                      {ficha?.frase && <p className="vod-ficha-frase">{ficha.frase}</p>}

                      <div className="vod-ficha-selos">
                        {ficha?.nota && ficha.nota > 0 ? (
                          <span className="vod-selo-nota">★ {ficha.nota.toFixed(1)}</span>
                        ) : null}
                        {ficha?.ano && <span className="vod-selo">{ficha.ano}</span>}
                        {ficha?.duracao ? (
                          <span className="vod-selo">
                            {aberto.serie ? `${ficha.duracao} min/ep` : ficha.duracao >= 60 ? `${Math.floor(ficha.duracao / 60)}h ${ficha.duracao % 60}m` : `${ficha.duracao} min`}
                          </span>
                        ) : null}
                        {aberto.serie && (ficha?.temporadas || temporadas.length) ? (
                          <span className="vod-selo">
                            {(ficha?.temporadas || temporadas.length)} temporada{(ficha?.temporadas || temporadas.length) > 1 ? 's' : ''}
                          </span>
                        ) : null}
                        {ficha?.classificacao && (
                          <span className="vod-selo vod-selo-classificacao">{ficha.classificacao}</span>
                        )}
                      </div>

                      {ficha?.generos && ficha.generos.length > 0 && (
                        <p className="vod-ficha-generos-linha">{ficha.generos.join('  ·  ')}</p>
                      )}

                      {/* Botões de Ação */}
                      <div className="vod-ficha-botoes">
                        {aberto.serie ? (
                          <button
                            className="vod-btn-assistir"
                            disabled={!temporadas.length}
                            onClick={() => {
                              if (partidaSerie) {
                                const epPartida = episodiosAgrupados.find(
                                  (e) => e.temporada === partidaSerie.temporada && e.numero === partidaSerie.numero,
                                );
                                if (epPartida) { tocarEpisodio(epPartida); return; }
                              }
                              if (episodiosAgrupados[0]) tocarEpisodio(episodiosAgrupados[0]);
                            }}
                          >
                            ▶ {partidaSerie ? (partidaSerie.comecado ? `Continuar T${partidaSerie.temporada} E${partidaSerie.numero}` : `Assistir T${partidaSerie.temporada} E${partidaSerie.numero}`) : 'Assistir'}
                          </button>
                        ) : (
                          <button
                            className="vod-btn-assistir"
                            disabled={!fontesAbertas?.length}
                            onClick={() => {
                              if (fontesAbertas?.length) tocarFilme(aberto.titulo, fontesAbertas);
                            }}
                          >
                            ▶ Assistir
                          </button>
                        )}

                        {(() => {
                          const origemItem: AddonItemDestaque = {
                            tipo: aberto.chave.startsWith('animes') ? 'a' : aberto.chave.startsWith('doramas') ? 'd' : aberto.serie ? 's' : 'f',
                            titulo: aberto.titulo,
                            letra: aberto.letra,
                            ano: aberto.ano || '',
                            capa: aberto.capa || (generos && capaDaFicha(generos, aberto.titulo, aberto.serie)) || ficha?.capa || '',
                            tmdbId: aberto.tmdbId,
                            imdbId: aberto.imdbId,
                            addonMetaId: aberto.addonMetaId,
                          };
                          const fav = ehFavorito(origemItem);
                          return (
                            <button
                              className={`vod-btn-fav${fav ? ' ativo' : ''}`}
                              onClick={() => alternarFavorito(origemItem)}
                            >
                              {fav ? '★ Nos favoritos' : '♡ Favoritar'}
                            </button>
                          );
                        })()}
                      </div>

                      {ficha?.sinopse && (
                        <p className="vod-ficha-sinopse">{ficha.sinopse}</p>
                      )}

                      {ficha && (
                        <dl className="vod-ficha-creditos">
                          {ficha.assinatura && (
                            <>
                              <dt>{aberto.serie ? 'Criação' : 'Direção'}</dt>
                              <dd>{ficha.assinatura}</dd>
                            </>
                          )}
                          {ficha.roteiro && (
                            <>
                              <dt>Roteiro</dt>
                              <dd>{ficha.roteiro}</dd>
                            </>
                          )}
                          {ficha.produtora && (
                            <>
                              <dt>Produção</dt>
                              <dd>{ficha.produtora}</dd>
                            </>
                          )}
                        </dl>
                      )}
                    </div>
                  </div>
                </div>

                {/* Conteúdo Inferior: Episódios de Série, Fontes e Elenco */}
                <div className="vod-ficha-corpo">
                  {/* Bloco de Episódios (Para Séries) */}
                  {aberto.serie && temporadas.length > 0 && (
                    <div className="vod-episodios-bloco">
                      <div className="vod-episodios-cabecalho">
                        <div>
                          <h3>Episódios</h3>
                          <small>{filmesDaSerie.length} episódio{filmesDaSerie.length > 1 ? 's' : ''}</small>
                        </div>
                        <div className="vod-episodios-acoes-topo">
                          {versoesDisponiveis.length > 1 && (
                            <div className="vod-pilulas-grupo" role="tablist">
                              <button
                                type="button"
                                className={`vod-pilula vod-pilula-versao${versaoFiltro === 'todas' ? ' ativa' : ''}`}
                                onClick={() => setVersaoFiltro('todas')}
                              >
                                Todas
                              </button>
                              {versoesDisponiveis.map((v) => (
                                <button
                                  key={v}
                                  type="button"
                                  className={`vod-pilula vod-pilula-versao${versaoFiltro === v ? ' ativa' : ''}`}
                                  onClick={() => setVersaoFiltro(v)}
                                >
                                  {v === 'leg' ? 'Legendado' : 'Dublado'}
                                </button>
                              ))}
                            </div>
                          )}
                          <div className="vod-episodios-setas">
                            <button
                              type="button"
                              className="vod-seta-btn"
                              onClick={() => trilhaEpisodiosRef.current?.scrollBy({ left: -580, behavior: 'smooth' })}
                              aria-label="Episódios anteriores"
                            >
                              ‹
                            </button>
                            <button
                              type="button"
                              className="vod-seta-btn"
                              onClick={() => trilhaEpisodiosRef.current?.scrollBy({ left: 580, behavior: 'smooth' })}
                              aria-label="Próximos episódios"
                            >
                              ›
                            </button>
                          </div>
                        </div>
                      </div>

                      {/* Pílulas de Temporadas */}
                      {temporadas.length > 1 && (
                        <div className="vod-pilulas-grupo" role="tablist">
                          {temporadas.map((t) => {
                            const ativa = t === temporadaAtiva;
                            const totalNaTemp = episodiosAgrupados.filter((e) => e.temporada === t).length;
                            return (
                              <button
                                key={t}
                                type="button"
                                role="tab"
                                aria-selected={ativa}
                                className={`vod-pilula${ativa ? ' ativa' : ''}`}
                                onClick={() => setTemporada(t)}
                              >
                                Temporada {t} ({totalNaTemp})
                              </button>
                            );
                          })}
                        </div>
                      )}

                      {/* Trilha horizontal de cartões 16:9 de episódios */}
                      <div
                        className="vod-episodios-trilha"
                        ref={trilhaEpisodiosRef}
                        onWheel={(e) => {
                          if (Math.abs(e.deltaY) > Math.abs(e.deltaX)) {
                            e.currentTarget.scrollLeft += e.deltaY;
                          }
                        }}
                      >
                        {episodiosDaTempAtiva.map((e) => {
                          const id = `series-${aberto.chave}-s${e.temporada}e${e.numero}`;
                          const infoEp = detalhesTemporada[e.numero];
                          const nome = infoEp?.nome && infoEp.nome.trim() ? infoEp.nome : `Episódio ${e.numero}`;
                          const duracao = infoEp?.duracao ? `${infoEp.duracao} min` : null;
                          const versoesRotulo = e.versoes.map((v) => (v === 'leg' ? 'Legendado' : 'Dublado')).join(' / ');
                          const ehDestaque = (partidaSerie?.temporada === e.temporada && partidaSerie?.numero === e.numero) || ultimoEpisodioId === id;
                          const ehNoPlayer = activeMovie?.id === id;

                          let progressoFracao = 0;
                          try {
                            const salvo = localStorage.getItem(`movie-progress-${id}`);
                            if (salvo) {
                              const parsed = JSON.parse(salvo);
                              if (parsed.duration > 0 && parsed.currentTime > 0) {
                                progressoFracao = Math.min(1, parsed.currentTime / parsed.duration);
                              }
                            }
                          } catch { /* ignorar */ }
                          void versaoAssistidos;
                          const assistido = ehAssistido(aberto.titulo, e.temporada, e.numero);

                          return (
                            <button
                              key={`${e.temporada}-${e.numero}`}
                              type="button"
                              className={`vod-ep-card${ehNoPlayer ? ' no-player' : ''}${ehDestaque ? ' destaque' : ''}`}
                              onClick={() => tocarEpisodio(e)}
                            >
                              <div className="vod-ep-thumb">
                                {infoEp?.imagem ? (
                                  <img src={infoEp.imagem} alt="" loading="lazy" />
                                ) : (
                                  <span className="vod-ep-numero-grande">{e.numero}</span>
                                )}
                                {ehDestaque && (
                                  <span className="vod-ep-badge continuar">
                                    {ehNoPlayer ? '● No ar' : partidaSerie?.comecado ? '▶ Continuar' : '▶ Comece aqui'}
                                  </span>
                                )}
                                {assistido && <span className="vod-ep-badge assistido">✓ Assistido</span>}
                                <span
                                  role="button"
                                  tabIndex={0}
                                  className={`vod-ep-marcar${assistido ? ' ativo' : ''}`}
                                  title={assistido ? 'Desmarcar como assistido' : 'Marcar como assistido'}
                                  aria-label={assistido ? 'Desmarcar como assistido' : 'Marcar como assistido'}
                                  aria-pressed={assistido}
                                  onClick={(ev) => {
                                    ev.stopPropagation();
                                    if (assistido) desmarcarAssistido(aberto.titulo, e.temporada, e.numero);
                                    else marcarAssistido(aberto.titulo, e.temporada, e.numero, 0, true);
                                  }}
                                  onKeyDown={(ev) => {
                                    if (ev.key !== 'Enter' && ev.key !== ' ') return;
                                    ev.preventDefault();
                                    ev.stopPropagation();
                                    if (assistido) desmarcarAssistido(aberto.titulo, e.temporada, e.numero);
                                    else marcarAssistido(aberto.titulo, e.temporada, e.numero, 0, true);
                                  }}
                                >
                                  <svg viewBox="0 0 24 24" fill="currentColor"><path d="M9 16.2 4.8 12l-1.4 1.4L9 19 21 7l-1.4-1.4z" /></svg>
                                </span>
                                {progressoFracao > 0 && !assistido && (
                                  <div className="vod-ep-progresso-trilho">
                                    <div
                                      className="vod-ep-progresso-barra"
                                      style={{ width: `${Math.round(progressoFracao * 100)}%` }}
                                    />
                                  </div>
                                )}
                                <div className="vod-ep-play-overlay" aria-hidden="true">
                                  <div className="vod-ep-play-circulo">
                                    <svg viewBox="0 0 24 24" fill="currentColor">
                                      <path d="M8 5v14l11-7z" />
                                    </svg>
                                  </div>
                                </div>
                              </div>
                              <div className="vod-ep-info">
                                <h4 className="vod-ep-titulo">{e.numero}. {nome}</h4>
                                <span className="vod-ep-meta">{[duracao, versoesRotulo].filter(Boolean).join(' · ')}</span>
                                {infoEp?.sinopse && <p className="vod-ep-sinopse">{infoEp.sinopse}</p>}
                              </div>
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  )}

                  {/* Fontes alternativas para filmes (oculto na TV para tocar direto sem pedir confirmação) */}
                  {!ehTv() && !aberto.serie && fontesAbertas && fontesAbertas.length > 0 && (
                    <div className="vod-fontes-seletor">
                      <p>Fontes e versões disponíveis:</p>
                      <div className="vod-fontes-lista">
                        {fontesAbertas.map((fonte, idx) => (
                          <button
                            key={`${fonte.url}-${idx}`}
                            className="vod-fonte-item"
                            onClick={() => tocarFilme(aberto.titulo, fontesAbertas, fonte.url)}
                          >
                            <span>
                              <strong>{fonte.rotulo || `Fonte ${idx + 1}`}</strong>
                              <small>
                                {[
                                  fonte.versao === 'leg' ? 'Legendado' : fonte.versao === 'dub' ? 'Dublado' : '',
                                  fonte.detalhe,
                                  fonte.webAviso,
                                ].filter(Boolean).join(' · ')}
                              </small>
                            </span>
                          </button>
                        ))}
                      </div>
                    </div>
                  )}

                  {/* Elenco com Fotos Redondas */}
                  {ficha?.elenco && ficha.elenco.length > 0 && (
                    <div className="vod-ficha-elenco">
                      <h3>Elenco</h3>
                      <ul>
                        {ficha.elenco.map((pessoa) => (
                          <li key={pessoa.id}>
                            <button onClick={() => setAtor(pessoa)} title={`Ver o que ${pessoa.nome} tem no acervo`}>
                              {pessoa.foto ? (
                                <img src={pessoa.foto} alt="" loading="lazy" />
                              ) : (
                                <span className="vod-ficha-sem-foto">{pessoa.nome.charAt(0)}</span>
                              )}
                              <strong>{pessoa.nome}</strong>
                              <small>{pessoa.papel}</small>
                            </button>
                          </li>
                        ))}
                      </ul>
                    </div>
                  )}

                  {modalCarregando && <p className="vod-aviso">Carregando opções…</p>}
                  {erroModal && <p className="vod-erro">{erroModal}</p>}
                </div>
              </>
            )}
          </section>
        </div>,
        document.body,
      )}
    </div>
  );
}

// ─────────────────────────────────────────────────────────────────────────────
// Subcomponente de Fileira com Carregamento Sob Demanda (Lazy Row) para TVs
// ─────────────────────────────────────────────────────────────────────────────

interface LazyFileiraProps {
  children: React.ReactNode;
  altura?: number;
}

const LazyFileira = memo(function LazyFileira({ children, altura = 300 }: LazyFileiraProps) {
  const [visivel, setVisivel] = useState(false);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    if (typeof IntersectionObserver === 'undefined') {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- navegador sem IntersectionObserver
      setVisivel(true);
      return;
    }
    const observer = new IntersectionObserver(
      ([entry]) => {
        if (entry.isIntersecting) {
          setVisivel(true);
          observer.disconnect();
        }
      },
      { rootMargin: '600px 0px' }
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  return (
    <div ref={ref} style={visivel ? undefined : { minHeight: `${altura}px` }}>
      {visivel ? children : null}
    </div>
  );
});

// ─────────────────────────────────────────────────────────────────────────────
// Subcomponente de Fileira Horizontal com Suporte a Mouse Wheel e Setas de Vidro
// ─────────────────────────────────────────────────────────────────────────────

interface CarrosselFileiraProps {
  titulo: string;
  itens: (ItemDestaque & { progresso?: number; subtitulo?: string })[];
  aoAbrir: (item: ItemDestaque) => void;
  aoPassar: (item: ItemDestaque | null) => void;
  aoRemover?: (item: ItemDestaque) => void;
  verTodos?: () => void;
  rotuloVerTodos?: string;
}

function CarrosselFileira({
  titulo,
  itens,
  aoAbrir,
  aoPassar,
  aoRemover,
  verTodos,
  rotuloVerTodos = 'Ver todos',
}: CarrosselFileiraProps) {
  const trilhoRef = useRef<HTMLDivElement | null>(null);
  const [borda, setBorda] = useState({ esq: false, dir: true });

  const medir = useCallback(() => {
    const el = trilhoRef.current;
    if (!el) return;
    const esq = el.scrollLeft > 6;
    const dir = el.scrollLeft + el.clientWidth < el.scrollWidth - 6;
    setBorda((prev) => (prev.esq !== esq || prev.dir !== dir ? { esq, dir } : prev));
  }, []);

  useEffect(() => {
    medir();
    window.addEventListener('resize', medir);
    return () => window.removeEventListener('resize', medir);
  }, [medir, itens]);

  const rolar = (sentido: number) => {
    trilhoRef.current?.scrollBy({ left: sentido * 540, behavior: 'smooth' });
  };

  const onWheel = (e: React.WheelEvent<HTMLDivElement>) => {
    if (Math.abs(e.deltaY) > Math.abs(e.deltaX) && trilhoRef.current) {
      trilhoRef.current.scrollLeft += e.deltaY * 1.3;
    }
  };

  return (
    <section className="vod-fileira">
      <header className="vod-fileira-header">
        <h2>{titulo}</h2>
        {verTodos && (
          <button className="vod-fileira-ver" onClick={verTodos}>
            {rotuloVerTodos} ›
          </button>
        )}
      </header>

      <div className="vod-fileira-trilho-wrapper">
        {borda.esq && (
          <button className="vod-fileira-seta esq" onClick={() => rolar(-1)} aria-label="Anterior">
            ‹
          </button>
        )}

        <div
          className="vod-fileira-trilho"
          ref={trilhoRef}
          onScroll={medir}
          onWheel={onWheel}
          onMouseLeave={() => aoPassar(null)}
        >
          {itens.map((item) => {
            const fav = ehFavorito(item);
            const posterBtn = (
              <button
                key={aoRemover ? undefined : `${item.tipo}:${item.titulo}:${item.ano}`}
                className="vod-card-poster"
                onClick={() => aoAbrir(item)}
                onMouseEnter={() => aoPassar(item)}
                onMouseLeave={() => aoPassar(null)}
                onContextMenu={(e) => {
                  e.preventDefault();
                  alternarFavorito(item);
                }}
                title={item.titulo}
              >
                <div className="vod-card-poster-thumb">
                  {item.capa ? (
                    <ImagemLazy src={item.capa} alt={item.titulo} referrerPolicy="no-referrer" />
                  ) : (
                    <span className="vod-poster-letra">{item.titulo.charAt(0)}</span>
                  )}
                  {fav && !aoRemover && <span className="vod-badge-favorito">★</span>}
                  {item.progresso != null && item.progresso > 0 && (
                    <div className="vod-card-progresso">
                      <div style={{ width: `${Math.round(item.progresso * 100)}%` }} />
                    </div>
                  )}
                </div>
                <strong className="vod-card-poster-nome">{item.titulo}</strong>
                <small className="vod-card-poster-ano">{item.subtitulo || item.ano}</small>
              </button>
            );
            if (!aoRemover) return posterBtn;
            return (
              <div key={`${item.tipo}:${item.titulo}:${item.ano}`} className="vod-card-poster-wrap">
                {posterBtn}
                <button
                  type="button"
                  className="cartao-capa-remover"
                  title="Remover de Continue assistindo"
                  aria-label={`Remover ${item.titulo} de Continue assistindo`}
                  onPointerDown={(e) => e.stopPropagation()}
                  onClick={(e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    aoRemover(item);
                  }}
                >
                  ×
                </button>
              </div>
            );
          })}

          {verTodos && (
            <button className="vod-card-ver-todos" onClick={verTodos}>
              <div className="vod-card-ver-todos-thumb">
                <span className="vod-card-ver-todos-icone">›</span>
              </div>
              <strong>Ver todos</strong>
              <small>De A a Z</small>
            </button>
          )}
        </div>

        {borda.dir && (
          <button className="vod-fileira-seta dir" onClick={() => rolar(1)} aria-label="Próximo">
            ›
          </button>
        )}
      </div>
    </section>
  );
}
