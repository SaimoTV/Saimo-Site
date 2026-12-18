/**
 * Tela On Demand (OnDemandScreen) - Desempenho Instantâneo 0ms.
 * Catálogo categorizado de Filmes, Séries, Animes, Doramas, Novelas e Kids com filtragem instantânea
 * e resposta imediata ao controle remoto.
 */

import { State } from '../core/State';
import { Storage } from '../core/Storage';
import { nomeDoPais } from '../../../src/services/infoDosTitulos';
import { Api, VODItem, DestaqueFila, Novelinha } from '../core/Api';
import { ListaVod } from '../core/ListaVod';
import { MinhasListas } from '../core/MinhasListas';
import { Addons } from '../core/Addons';
import { paradaDaNovelinha } from './NovelinhaScreen';
import { HeroBanner } from '../components/HeroBanner';
import { Rail, CardModel } from '../components/Rail';
import { SpatialNav } from '../core/SpatialNav';
import { Escolha, OpcaoEscolha } from '../components/Escolha';
import { icone } from '../components/Icones';

export type CategoryFilter = 'todos' | 'listas' | 'filmes' | 'series' | 'animes' | 'doramas' | 'novelas' | 'kids' | 'novelinhas';

/** Texto da lista do usuário vai para o HTML (título da fileira) sem poder abrir tags. */
const esc = (t: string) => t.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]!));

/** Categoria do categorias.txt de cada aba que vem dele. */
const CATEGORIA_DA_ABA: Partial<Record<CategoryFilter, string>> = {
  animes: 'anime',
  doramas: 'dorama',
  novelas: 'novela',
  kids: 'kids',
};
/** Gêneros que não fazem sentido numa aba infantil. */
const FORA_DO_KIDS = ['Animação', 'Terror', 'Suspense', 'Crime', 'Guerra'];

type Ordem = 'destaques' | 'novos' | 'az' | 'melhores' | 'populares';

/** Filtros do On Demand, como nos grandes serviços: gênero, ano, idade, nota e ordem. */
interface Filtros {
  genero: string;
  anos: [number, number] | null;
  rotuloAnos: string;
  idade: number | null;
  nota: number;
  pais: string;
  /** Coleção do colecoes.txt (Marvel, DC, Pixar, Netflix, temas...); '' = todas. */
  colecao: string;
  rotuloColecao: string;
  /** 0 todos, 1 só os já assistidos, 2 só os não assistidos. */
  vistos: 0 | 1 | 2;
  /** Origem: '' (tudo), 'saimo', 'lista:<id>' ou 'addon:<id>' — o que a pessoa colocou. */
  origem: string;
  rotuloOrigem: string;
  ordem: Ordem;
}

const ORDENS: { id: Ordem; rotulo: string }[] = [
  { id: 'destaques', rotulo: 'Destaques' },
  { id: 'novos', rotulo: 'Mais novos' },
  { id: 'populares', rotulo: 'Mais populares' },
  { id: 'melhores', rotulo: 'Mais bem avaliados' },
  { id: 'az', rotulo: 'A–Z' },
];
const POR_FILEIRA = 24;
const MAX_FILEIRAS = 10;

export class OnDemandScreen {
  private element: HTMLElement;
  private scrollContainer: HTMLElement;
  private heroBanner: HeroBanner;
  private filterBar: HTMLElement;
  private railsContainer: HTMLElement;

  private currentFilter: CategoryFilter = 'todos';
  private dynamicRails: Rail[] = [];
  private isLoaded = false;
  private filtrosBar: HTMLElement;
  private escolha = new Escolha();
  private filtros: Filtros = { genero: '', anos: null, rotuloAnos: '', idade: null, nota: 0, pais: '', colecao: '', rotuloColecao: '', vistos: 0, origem: '', rotuloOrigem: '', ordem: 'destaques' };
  private geracao = 0;
  /** Categoria escolhida na aba Minhas listas ('' = uma fileira por categoria). */
  private catLista = '';
  private qtdLista = -1;

  constructor() {
    this.element = document.createElement('div');
    this.element.className = 'tv-screen tv-ondemand-screen hidden';
    this.element.id = 'screen-ondemand';

    this.scrollContainer = document.createElement('div');
    this.scrollContainer.className = 'tv-screen-scroll tv-scroll-v com-hero';

    // O cabeçalho fica parado no topo; só as fileiras rolam por baixo dele (como na TV Box).
    this.heroBanner = new HeroBanner();
    this.element.appendChild(this.heroBanner.getElement());

    State.on('extras-unlocked', () => this.listaMudou());
    State.on('addons-changed', () => {
      Api.invalidateDestaquesCache();
      this.isLoaded = false;
      this.dynamicRails = [];
      if (!this.element.classList.contains('hidden')) {
        this.filterAndPopulateRails();
        Api.fetchDestaques(true).then(() => this.filterAndPopulateRails()).catch(() => {});
      }
    });

    // Barra de Categorias Superiores (Pílulas / Chips)
    this.filterBar = document.createElement('div');
    this.filterBar.className = 'tv-category-chips';
    this.filterBar.style.display = 'flex';
    this.filterBar.style.gap = '16px';
    this.filterBar.style.padding = '0 70px 24px';
    this.renderCategoryChips();
    this.scrollContainer.appendChild(this.filterBar);

    // Filtros: gênero, ano, idade, nota e ordem (o acervo inteiro, não só os destaques)
    this.filtrosBar = document.createElement('div');
    this.filtrosBar.className = 'tv-filtros';
    this.scrollContainer.appendChild(this.filtrosBar);
    this.renderFiltros();

    this.railsContainer = document.createElement('div');
    this.railsContainer.className = 'tv-ondemand-rails';
    this.scrollContainer.appendChild(this.railsContainer);

    this.element.appendChild(this.scrollContainer);
    this.element.appendChild(this.escolha.getElement());
  }

  private filtrando(): boolean {
    const f = this.filtros;
    return !!f.genero || !!f.anos || f.idade !== null || f.nota > 0 || !!f.pais || !!f.colecao || f.vistos !== 0 || !!f.origem || f.ordem !== 'destaques';
  }

  private renderFiltros() {
    const f = this.filtros;
    const botoes: { id: string; rotulo: string; ativo: boolean; abrir: () => void }[] = [
      { id: 'colecao', rotulo: `Coleção: ${f.rotuloColecao || 'Todas'}`, ativo: !!f.colecao, abrir: () => this.escolherColecao() },
      { id: 'genero', rotulo: `Gênero: ${f.genero || 'Todos'}`, ativo: !!f.genero, abrir: () => this.escolherGenero() },
      { id: 'ano', rotulo: `Ano: ${f.rotuloAnos || 'Todos'}`, ativo: !!f.anos, abrir: () => this.escolherAno() },
      { id: 'idade', rotulo: `Idade: ${f.idade === null ? 'Todas' : f.idade === 0 ? 'Livre' : `até ${f.idade} anos`}`, ativo: f.idade !== null, abrir: () => this.escolherIdade() },
      { id: 'nota', rotulo: `Nota: ${f.nota ? `${f.nota} ou mais` : 'Qualquer'}`, ativo: f.nota > 0, abrir: () => this.escolherNota() },
      { id: 'pais', rotulo: `País: ${f.pais ? nomeDoPais(f.pais) : 'Todos'}`, ativo: !!f.pais, abrir: () => this.escolherPais() },
      ...(this.opcoesDeOrigem().length ? [{ id: 'origem', rotulo: `Origem: ${f.rotuloOrigem || 'Tudo'}`, ativo: !!f.origem, abrir: () => this.escolherOrigem() }] : []),
      { id: 'vistos', rotulo: `Assistidos: ${['Todos', 'Só assistidos', 'Não assistidos'][f.vistos]}`, ativo: f.vistos !== 0, abrir: () => this.escolherVistos() },
      { id: 'ordem', rotulo: `Ordem: ${ORDENS.find((o) => o.id === f.ordem)!.rotulo}`, ativo: f.ordem !== 'destaques', abrir: () => this.escolherOrdem() },
    ];
    if (this.filtrando()) {
      botoes.push({ id: 'limpar', rotulo: 'Limpar filtros', ativo: false, abrir: () => {
        this.filtros = { genero: '', anos: null, rotuloAnos: '', idade: null, nota: 0, pais: '', colecao: '', rotuloColecao: '', vistos: 0, origem: '', rotuloOrigem: '', ordem: 'destaques' };
        this.aplicarFiltros('limpar');
      } });
    }
    this.filtrosBar.innerHTML = '';
    for (const b of botoes) {
      const el = document.createElement('div');
      el.className = `tv-filtro nav-focusable ${b.ativo ? 'ativo' : ''}`;
      el.setAttribute('data-nav', 'true');
      el.id = `filtro-${b.id}`;
      el.innerHTML = `<span>${b.rotulo}</span>${b.id === 'limpar' ? '' : icone('expand')}`;
      el.addEventListener('click', b.abrir);
      this.filtrosBar.appendChild(el);
    }
  }

  /** Refaz a tela e devolve o foco ao botão que mudou. */
  private aplicarFiltros(botao: string) {
    this.renderFiltros();
    this.filterAndPopulateRails();
    const alvo = this.filtrosBar.querySelector<HTMLElement>(`#filtro-${botao}`) || this.filtrosBar.querySelector<HTMLElement>('.tv-filtro');
    if (alvo) SpatialNav.focus(alvo);
  }

  private abrirEscolha(titulo: string, botao: string, opcoes: { rotulo: string; marcada: boolean; aplicar: () => void }[]) {
    const lista: OpcaoEscolha[] = opcoes.map((o) => ({
      rotulo: o.rotulo,
      marcada: o.marcada,
      aoEscolher: () => { o.aplicar(); this.aplicarFiltros(botao); },
    }));
    this.escolha.abrir(titulo, lista);
  }

  private async escolherGenero() {
    const todos = await Api.fetchFichas();
    const generos = new Set<string>();
    for (const v of todos) for (const g of v.genres) if (g && !/^\d+$/.test(g)) generos.add(g);
    const lista = [...generos].sort((a, b) => a.localeCompare(b));
    this.abrirEscolha('Gênero', 'genero', [
      { rotulo: 'Todos', marcada: !this.filtros.genero, aplicar: () => { this.filtros.genero = ''; } },
      ...lista.map((g) => ({ rotulo: g, marcada: this.filtros.genero === g, aplicar: () => { this.filtros.genero = g; } })),
    ]);
  }

  private escolherAno() {
    const atual = new Date().getFullYear();
    const faixas: { rotulo: string; anos: [number, number] | null }[] = [{ rotulo: 'Todos', anos: null }];
    for (let a = atual; a >= atual - 2; a--) faixas.push({ rotulo: String(a), anos: [a, a] });
    const decada = Math.floor(atual / 10) * 10;
    if (atual - 3 >= decada) faixas.push({ rotulo: `${decada}–${atual - 3}`, anos: [decada, atual - 3] });
    for (let d = decada - 10; d >= 1990; d -= 10) faixas.push({ rotulo: `Anos ${d}`, anos: [d, d + 9] });
    faixas.push({ rotulo: 'Antes de 1990', anos: [1, 1989] });
    this.abrirEscolha('Ano', 'ano', faixas.map((f) => ({
      rotulo: f.rotulo,
      marcada: f.anos === null ? !this.filtros.anos : !!this.filtros.anos && this.filtros.anos[0] === f.anos[0] && this.filtros.anos[1] === f.anos[1],
      aplicar: () => { this.filtros.anos = f.anos; this.filtros.rotuloAnos = f.anos ? f.rotulo : ''; },
    })));
  }

  private escolherIdade() {
    const opcoes: { rotulo: string; idade: number | null }[] = [
      { rotulo: 'Todas', idade: null }, { rotulo: 'Livre', idade: 0 },
      ...[10, 12, 14, 16].map((i) => ({ rotulo: `Até ${i} anos`, idade: i })),
    ];
    this.abrirEscolha('Classificação indicativa', 'idade', opcoes.map((o) => ({
      rotulo: o.rotulo, marcada: this.filtros.idade === o.idade, aplicar: () => { this.filtros.idade = o.idade; },
    })));
  }

  private async escolherPais() {
    const mapa = await Api.fetchDetalhes();
    const conta: Record<string, number> = {};
    mapa.forEach((d) => { if (d.pais) conta[d.pais] = (conta[d.pais] || 0) + 1; });
    const paises = Object.keys(conta).filter((c) => conta[c] >= 30).sort((a, b) => conta[b] - conta[a]);
    this.abrirEscolha('País de origem', 'pais', [
      { rotulo: 'Todos', marcada: !this.filtros.pais, aplicar: () => { this.filtros.pais = ''; } },
      ...paises.map((c) => ({ rotulo: nomeDoPais(c), marcada: this.filtros.pais === c, aplicar: () => { this.filtros.pais = c; } })),
    ]);
  }

  /** Franquias, estúdios e canais, temas: Marvel, DC, Star Wars, Pixar, Netflix... */
  private async escolherColecao() {
    const [lista, todos] = await Promise.all([Api.fetchColecoes(), Api.fetchFichas()]);
    if (!lista.length) {
      this.abrirEscolha('Coleção', 'colecao', [{ rotulo: 'Ainda não há coleções neste acervo', marcada: false, aplicar: () => {} }]);
      return;
    }
    const conta = new Map<string, number>();
    for (const v of todos) for (const c of lista) if (Api.temColecao(v, c.id)) conta.set(c.id, (conta.get(c.id) || 0) + 1);
    const opcoes: OpcaoEscolha[] = [{
      rotulo: 'Todas', marcada: !this.filtros.colecao,
      aoEscolher: () => { this.filtros.colecao = ''; this.filtros.rotuloColecao = ''; this.aplicarFiltros('colecao'); },
    }];
    let grupo = '';
    for (const c of lista) {
      const n = conta.get(c.id) || 0;
      if (!n) continue;
      opcoes.push({
        rotulo: `${c.rotulo} (${n.toLocaleString('pt-BR')})`,
        marcada: this.filtros.colecao === c.id,
        secao: c.grupo !== grupo ? c.grupo : undefined,
        aoEscolher: () => { this.filtros.colecao = c.id; this.filtros.rotuloColecao = c.rotulo; this.aplicarFiltros('colecao'); },
      });
      grupo = c.grupo;
    }
    this.escolha.abrir('Coleção', opcoes);
  }

  /** Saimo (se ligado), cada lista da pessoa com filmes/séries, cada addon ativo. */
  private opcoesDeOrigem(): { id: string; nome: string }[] {
    const listas = MinhasListas.listas().filter((l) => l.ativa && ((l.filmes ?? 0) + (l.series ?? 0)) > 0);
    const addons = Addons.enabledList();
    if (!listas.length && !addons.length) return [];
    const out: { id: string; nome: string }[] = [];
    if (Api.enderecoSaimo('filmes')) out.push({ id: 'saimo', nome: 'Saimo' });
    for (const l of listas) out.push({ id: 'lista:' + l.id, nome: l.nome });
    for (const a of addons) out.push({ id: 'addon:' + a.id, nome: a.manifest.name || a.id });
    return out;
  }

  private escolherOrigem() {
    this.abrirEscolha('Origem', 'origem', [{ id: '', nome: 'Tudo' }, ...this.opcoesDeOrigem()].map((o) => ({
      rotulo: o.nome, marcada: this.filtros.origem === o.id,
      aplicar: () => { this.filtros.origem = o.id; this.filtros.rotuloOrigem = o.id ? o.nome : ''; },
    })));
  }

  private escolherVistos() {
    this.abrirEscolha('Assistidos', 'vistos', ([[0, 'Todos'], [1, 'Só os que já assisti'], [2, 'Só os que não assisti']] as [0 | 1 | 2, string][]).map(([n, rotulo]) => ({
      rotulo, marcada: this.filtros.vistos === n, aplicar: () => { this.filtros.vistos = n; },
    })));
  }

  private escolherNota() {
    this.abrirEscolha('Nota mínima', 'nota', [0, 6, 7, 8].map((n) => ({
      rotulo: n ? `${n} ou mais` : 'Qualquer', marcada: this.filtros.nota === n, aplicar: () => { this.filtros.nota = n; },
    })));
  }

  private escolherOrdem() {
    this.abrirEscolha('Ordem', 'ordem', ORDENS.map((o) => ({
      rotulo: o.rotulo, marcada: this.filtros.ordem === o.id, aplicar: () => { this.filtros.ordem = o.id; },
    })));
  }

  /** Com filtro ativo: o acervo inteiro filtrado, em fileiras de até 24 títulos. */
  private async mostrarResultados() {
    const geracao = ++this.geracao;
    this.railsContainer.innerHTML = '<div class="tv-filtro-aviso">Procurando no acervo…</div>';
    this.dynamicRails = [];
    const [todos] = await Promise.all([Api.fetchFichas(), Api.fetchDetalhes(), Api.fetchCategorias(), Api.fetchColecoes()]);
    if (geracao !== this.geracao) return;
    const f = this.filtros;
    const cat = this.currentFilter;
    let base = todos.length > 0 ? todos : Api.getDestaquesFlat();
    if (cat === 'listas') base = ListaVod.itens().filter((v) => Api.liberadoNoKids(v));
    // Origem: só o acervo do Saimo, só uma lista da pessoa ou o catálogo de um addon.
    if (f.origem === 'saimo') base = todos;
    else if (f.origem.startsWith('lista:')) {
      const id = f.origem.slice(6);
      base = ListaVod.itens().filter((v) => v.lista?.id === id && Api.liberadoNoKids(v));
    } else if (f.origem.startsWith('addon:')) {
      base = await Addons.catalogoDe(f.origem.slice(6));
      if (geracao !== this.geracao) return;
    }
    else if (cat === 'filmes') base = base.filter((v) => !v.isSeries);
    else if (cat === 'series') base = base.filter((v) => v.isSeries);
    else if (CATEGORIA_DA_ABA[cat]) base = base.filter((v) => Api.temCategoria(v, CATEGORIA_DA_ABA[cat]!));
    const anoDe = (v: VODItem) => Api.detalheDe(v)?.ano || parseInt((v.title.match(/\((\d{4})\)\s*$/) || [])[1] || v.year || '0', 10) || 0;
    const assistidos = Storage.getAssistidos();
    let lista = base.filter((v) => {
      if (!v.poster) return false;
      if (f.genero && !v.genres.includes(f.genero)) return false;
      const d = Api.detalheDe(v);
      if (f.anos) { const a = anoDe(v); if (a < f.anos[0] || a > f.anos[1]) return false; }
      if (f.idade !== null && !(d && d.idade >= 0 && d.idade <= f.idade)) return false;
      if (f.nota > 0 && !(d && d.nota >= f.nota)) return false;
      if (f.pais && d?.pais !== f.pais) return false;
      if (f.colecao && !Api.temColecao(v, f.colecao)) return false;
      if (f.vistos !== 0 && assistidos.has(Storage.chaveAssistido(v.title, v.isSeries)) !== (f.vistos === 1)) return false;
      return true;
    });
    const nome = (v: VODItem) => v.title.toLowerCase();
    if (f.ordem === 'az') lista.sort((a, b) => nome(a).localeCompare(nome(b)));
    else if (f.ordem === 'melhores') lista.sort((a, b) => (Api.detalheDe(b)?.nota || 0) - (Api.detalheDe(a)?.nota || 0));
    else if (f.ordem === 'novos') lista.sort((a, b) => anoDe(b) - anoDe(a));
    else lista.sort((a, b) => (Api.detalheDe(b)?.popularidade || 0) - (Api.detalheDe(a)?.popularidade || 0));

    // O mesmo título cadastrado duas vezes (com e sem o ano no nome) aparece uma vez só.
    const vistos = new Set<string>();
    lista = lista.filter((v) => {
      const chave = `${v.isSeries ? 's' : 'f'}|${v.tmdbId || v.title.replace(/\s*\(\d{4}\)\s*$/, '').toLowerCase()}`;
      if (vistos.has(chave)) return false;
      vistos.add(chave);
      return true;
    });

    this.railsContainer.innerHTML = '';
    if (lista.length === 0) {
      this.railsContainer.innerHTML = '<div class="tv-filtro-aviso">Nenhum título com esses filtros. Tente afrouxar algum deles.</div>';
      return;
    }
    const total = lista.length;
    lista = lista.slice(0, POR_FILEIRA * MAX_FILEIRAS);
    for (let i = 0; i < lista.length; i += POR_FILEIRA) {
      const titulo = i === 0 ? `Resultados · ${total.toLocaleString('pt-BR')} títulos` : 'Mais resultados';
      const rail = new Rail(titulo, false);
      rail.setCards(this.mapCards(lista.slice(i, i + POR_FILEIRA)), true);
      this.railsContainer.appendChild(rail.getElement());
      this.dynamicRails.push(rail);
    }
  }

  getElement(): HTMLElement {
    return this.element;
  }

  private renderCategoryChips() {
    this.filterBar.innerHTML = '';

    const chips: { id: CategoryFilter; label: string; color: string }[] = [
      { id: 'todos', label: 'Todos os Conteúdos', color: '#00e3ff' },
      ...(ListaVod.temAlgo() ? [{ id: 'listas' as CategoryFilter, label: 'Minhas listas', color: '#FFD166' }] : []),
      { id: 'filmes', label: 'Filmes', color: '#4FE3D0' },
      { id: 'series', label: 'Séries', color: '#7AA2FF' },
      { id: 'animes', label: 'Animes', color: '#FFB454' },
      { id: 'doramas', label: 'Doramas', color: '#FF7EB6' },
      { id: 'novelas', label: 'Novelas', color: '#C792EA' },
      { id: 'novelinhas', label: 'Novelinhas', color: '#FF7EB6' },
      { id: 'kids', label: 'Kids', color: '#7EE787' },
    ];

    chips.forEach((c) => {
      const chip = document.createElement('div');
      chip.className = `tv-btn nav-focusable ${this.currentFilter === c.id ? 'primary' : ''}`;
      chip.setAttribute('data-nav', 'true');
      chip.id = `chip-${c.id}`;
      chip.textContent = c.label;
      if (this.currentFilter === c.id) {
        chip.style.backgroundColor = c.color;
        chip.style.color = '#070709';
      }

      chip.addEventListener('click', () => {
        if (this.currentFilter === c.id) return;
        this.currentFilter = c.id;
        this.catLista = '';
        this.renderCategoryChips();
        this.filterAndPopulateRails();
        const activeChip = this.filterBar.querySelector<HTMLElement>(`#chip-${c.id}`);
        if (activeChip) SpatialNav.focus(activeChip);
      });

      this.filterBar.appendChild(chip);
    });
  }

  enter() {
    this.element.classList.remove('hidden');
    // A Origem depende das listas e addons de agora (podem ter mudado nos Ajustes).
    this.renderFiltros();
    this.heroBanner.setDefault(
      'On Demand',
      'Filmes · Séries · Animes · Doramas · Novelas · Kids',
      'Explore milhares de títulos sob demanda catalogados por categoria e gênero com zero delay.'
    );

    // 1. Popula trilhos instantaneamente com cache local (<1ms)
    this.filterAndPopulateRails();

    // 2. Foca no chip da categoria ativa imediatamente
    const activeChip = this.filterBar.querySelector<HTMLElement>(`#chip-${this.currentFilter}`) ||
                       this.filterBar.querySelector<HTMLElement>('.tv-btn');
    if (activeChip) {
      SpatialNav.focus(activeChip);
    }

    // Filmes e séries das listas do usuário (Minhas listas): lidos do aparelho e
    // atualizados a cada 12 h. Só redesenha se a quantidade mudou.
    ListaVod.carregar().then(() => this.listaMudou()).catch(() => {});

    // 3. Atualização não bloqueante em background se necessário
    if (!this.isLoaded || Api.getCachedDestaquesSync().length === 0) {
      this.isLoaded = true;
      Api.fetchDestaques().then((destaques) => {
        if (destaques && destaques.length > 0) {
          this.filterAndPopulateRails();
        }
      }).catch(() => {});
    }
  }

  leave() {
    this.element.classList.add('hidden');
  }

  private listaMudou() {
    const qtd = ListaVod.itens().length;
    if (qtd === this.qtdLista) return;
    const antes = this.qtdLista;
    this.qtdLista = qtd;
    if (antes === -1 && !qtd) return;
    if (this.element.classList.contains('hidden')) return;
    const foco = SpatialNav.getCurrent();
    const focoId = foco && this.filterBar.contains(foco) ? foco.id : '';
    if (!qtd && this.currentFilter === 'listas') this.currentFilter = 'todos';
    this.renderCategoryChips();
    // Só refaz as fileiras se a pessoa ainda não entrou nelas (não rouba o foco).
    const noConteudo = !!foco && this.railsContainer.contains(foco);
    if (!noConteudo && (this.currentFilter === 'todos' || this.currentFilter === 'listas')) this.filterAndPopulateRails();
    const volta = focoId ? this.filterBar.querySelector<HTMLElement>(`#${focoId}`) : null;
    if (volta) SpatialNav.focus(volta);
  }

  /** Aba Minhas listas: uma fileira por categoria da lista, ou uma categoria inteira. */
  private mostrarListas() {
    this.railsContainer.innerHTML = '';
    this.dynamicRails = [];
    const cats = ListaVod.categorias().map((c) => ({ ...c, itens: c.itens.filter((v) => Api.liberadoNoKids(v)) })).filter((c) => c.itens.length);
    if (!cats.length) {
      this.railsContainer.innerHTML = '<div class="tv-filtro-aviso">Sua lista não tem filmes nem séries.</div>';
      return;
    }
    const total = cats.reduce((n, c) => n + c.itens.length, 0);
    const escolhida = cats.find((c) => c.titulo === this.catLista);
    if (!escolhida) this.catLista = '';

    // Botão de categoria (todas as categorias da lista, com a quantidade).
    const barra = document.createElement('div');
    barra.className = 'tv-filtros';
    const botao = document.createElement('div');
    botao.className = `tv-filtro nav-focusable ${escolhida ? 'ativo' : ''}`;
    botao.setAttribute('data-nav', 'true');
    botao.id = 'filtro-catlista';
    botao.innerHTML = `<span>Categoria: ${esc(escolhida ? escolhida.titulo : 'Todas')}</span>${icone('expand')}`;
    botao.addEventListener('click', () => {
      const opcoes: OpcaoEscolha[] = [
        { rotulo: `Todas (${total.toLocaleString('pt-BR')})`, marcada: !this.catLista, aoEscolher: () => this.escolherCatLista('') },
        ...cats.map((c) => ({ rotulo: `${c.titulo} (${c.itens.length.toLocaleString('pt-BR')})`, marcada: this.catLista === c.titulo, aoEscolher: () => this.escolherCatLista(c.titulo) })),
      ];
      this.escolha.abrir('Categoria da sua lista', opcoes);
    });
    barra.appendChild(botao);
    this.railsContainer.appendChild(barra);

    const fileiras: { titulo: string; itens: VODItem[] }[] = [];
    if (escolhida) {
      const lista = escolhida.itens.slice(0, POR_FILEIRA * 40);
      for (let i = 0; i < lista.length; i += POR_FILEIRA) {
        fileiras.push({ titulo: i === 0 ? `${escolhida.titulo} · ${escolhida.itens.length.toLocaleString('pt-BR')} títulos` : 'Mais', itens: lista.slice(i, i + POR_FILEIRA) });
      }
      if (escolhida.itens.length > lista.length) {
        fileiras.push({ titulo: 'Para achar o resto, use a Busca', itens: [] });
      }
    } else {
      const itens = cats.reduce((a, c) => a.concat(c.itens), [] as VODItem[]);
      const novosF = itens.filter((v) => !v.isSeries && v.lista!.novo).sort((a, b) => b.lista!.novo - a.lista!.novo).slice(0, POR_FILEIRA);
      const novasS = itens.filter((v) => v.isSeries && v.lista!.novo).sort((a, b) => b.lista!.novo - a.lista!.novo).slice(0, POR_FILEIRA);
      if (novosF.length >= 4) fileiras.push({ titulo: 'Filmes adicionados por último', itens: novosF });
      if (novasS.length >= 4) fileiras.push({ titulo: 'Séries atualizadas por último', itens: novasS });
      for (const c of cats.slice(0, 40)) fileiras.push({ titulo: `${c.titulo} · ${c.itens.length.toLocaleString('pt-BR')}`, itens: c.itens.slice(0, POR_FILEIRA) });
      if (cats.length > 40) fileiras.push({ titulo: 'Mais categorias no botão Categoria', itens: [] });
    }
    for (const f of fileiras) {
      if (!f.itens.length) {
        const aviso = document.createElement('div');
        aviso.className = 'tv-filtro-aviso';
        aviso.textContent = f.titulo;
        this.railsContainer.appendChild(aviso);
        continue;
      }
      const rail = new Rail(esc(f.titulo), false);
      rail.setCards(this.mapCards(f.itens), true);
      this.railsContainer.appendChild(rail.getElement());
      this.dynamicRails.push(rail);
    }
  }

  private escolherCatLista(cat: string) {
    this.catLista = cat;
    this.mostrarListas();
    const alvo = this.railsContainer.querySelector<HTMLElement>('#filtro-catlista');
    if (alvo) SpatialNav.focus(alvo);
  }

  /** Duas fileiras da lista do usuário no topo de "Todos". */
  private fileirasDaListaNoTodos() {
    const itens = ListaVod.itens().filter((v) => Api.liberadoNoKids(v));
    if (!itens.length) return;
    const recentes = (series: boolean) => itens.filter((v) => v.isSeries === series)
      .sort((a, b) => b.lista!.novo - a.lista!.novo).slice(0, POR_FILEIRA);
    for (const [titulo, lista] of [['Filmes da sua lista', recentes(false)], ['Séries da sua lista', recentes(true)]] as [string, VODItem[]][]) {
      if (lista.length < 4) continue;
      const rail = new Rail(titulo, false);
      rail.setCards(this.mapCards(lista), true);
      this.railsContainer.appendChild(rail.getElement());
      this.dynamicRails.push(rail);
    }
  }

  private filterAndPopulateRails() {
    if (this.filtrando()) {
      this.mostrarResultados();
      return;
    }
    this.geracao++;
    if (this.currentFilter === 'listas') {
      if (ListaVod.temAlgo()) { this.mostrarListas(); return; }
      this.currentFilter = 'todos';
      this.renderCategoryChips();
    }
    const allFilas = Api.getCachedDestaquesSync();
    // Sem catálogo do Saimo, mas com filmes/séries na lista do usuário: abre neles.
    if (allFilas.length === 0 && this.currentFilter === 'todos' && ListaVod.temAlgo()) {
      this.mostrarListas();
      return;
    }
    if (allFilas.length === 0) {
      this.railsContainer.innerHTML =
        '<div class="tv-filtro-aviso">Nenhum catálogo disponível. Adicione uma lista de filmes ou configure Addons Stremio em Ajustes.</div>';
      this.dynamicRails = [];
      return;
    }

    if (this.currentFilter === 'novelinhas') {
      this.mostrarNovelinhas();
      return;
    }

    // Abas do categorias.txt: fileiras montadas do acervo da categoria.
    if (CATEGORIA_DA_ABA[this.currentFilter]) {
      this.mostrarCategoria(this.currentFilter, allFilas);
      return;
    }

    // Filtra as fileiras correspondentes à categoria atual
    let matchingFilas: DestaqueFila[] = [];

    if (this.currentFilter === 'todos') {
      matchingFilas = allFilas;
    } else if (this.currentFilter === 'filmes') {
      matchingFilas = allFilas.filter((f) => {
        const t = f.titulo.toLowerCase();
        return !t.includes('série') && !t.includes('anime') && !t.includes('dorama');
      });
    } else if (this.currentFilter === 'series') {
      matchingFilas = allFilas.filter((f) => {
        const t = f.titulo.toLowerCase();
        return t.includes('série');
      });
    } else if (this.currentFilter === 'animes') {
      matchingFilas = allFilas.filter((f) => f.titulo.toLowerCase().includes('anime'));
    } else if (this.currentFilter === 'doramas') {
      matchingFilas = allFilas.filter((f) => f.titulo.toLowerCase().includes('dorama'));
    }

    // Limpa os trilhos existentes do contêiner
    this.railsContainer.innerHTML = '';
    this.dynamicRails = [];
    if (this.currentFilter === 'todos') this.fileirasDaListaNoTodos();

    // Cria os trilhos dinâmicos
    matchingFilas.forEach((f) => {
      if (f.itens.length === 0) return;
      const rail = new Rail(f.titulo, false);
      rail.setCards(this.mapCards(f.itens), true);
      this.railsContainer.appendChild(rail.getElement());
      this.dynamicRails.push(rail);
    });

    // Trilho A-Z rápido e sem travamento de CPU (baseado no conjunto de títulos da categoria)
    const itemsMap = new Map<string, VODItem>();
    matchingFilas.forEach((f) => {
      f.itens.forEach((it) => {
        if (!itemsMap.has(it.title)) itemsMap.set(it.title, it);
      });
    });

    const uniqueItems = Array.from(itemsMap.values());
    if (uniqueItems.length > 0) {
      const sortedAZ = uniqueItems.slice(0, 35).sort((a, b) => a.title.localeCompare(b.title));
      const azRail = new Rail('Explorar de A a Z', false);
      azRail.setCards(this.mapCards(sortedAZ), true);
      this.railsContainer.appendChild(azRail.getElement());
      this.dynamicRails.push(azRail);
    }
    if (this.currentFilter === 'todos' || this.currentFilter === 'filmes' || this.currentFilter === 'series') void this.fileirasDeColecoes();
  }

  /** Fileiras das coleções mais marcantes (Marvel, DC, Star Wars, Pixar, Netflix...) no fim da aba. */
  private async fileirasDeColecoes() {
    const geracao = this.geracao;
    const aba = this.currentFilter;
    const [lista, todos] = await Promise.all([Api.fetchColecoes(), Api.fetchFichas(), Api.fetchDetalhes()]);
    if (geracao !== this.geracao || aba !== this.currentFilter || !lista.length) return;
    const base = todos.filter((v) => v.poster && (aba === 'todos' || (aba === 'series') === v.isSeries));
    const porGrupo: Record<string, number> = {};
    const limite: Record<string, number> = { Franquias: 12, 'Estúdios e canais': 6, Temas: 4 };
    for (const c of lista) {
      if ((porGrupo[c.grupo] || 0) >= (limite[c.grupo] ?? 4)) continue;
      const vistos = new Set<string>();
      const itens = base.filter((v) => Api.temColecao(v, c.id)).filter((v) => {
        const k = `${v.isSeries ? 's' : 'f'}|${v.tmdbId || v.title.toLowerCase()}`;
        if (vistos.has(k)) return false;
        vistos.add(k);
        return true;
      }).sort((a, b) => (Api.detalheDe(b)?.popularidade || 0) - (Api.detalheDe(a)?.popularidade || 0));
      if (itens.length < 6) continue;
      porGrupo[c.grupo] = (porGrupo[c.grupo] || 0) + 1;
      const rail = new Rail(esc(c.rotulo), false);
      rail.setCards(this.mapCards(itens.slice(0, POR_FILEIRA)), true);
      this.railsContainer.appendChild(rail.getElement());
      this.dynamicRails.push(rail);
    }
  }

  /**
   * Aba de categoria (Animes, Doramas, Novelas, Kids): as fileiras de destaque
   * daquela categoria, depois "Mais populares" e uma fileira por gênero, tudo
   * do acervo marcado no categorias.txt.
   */
  private async mostrarCategoria(aba: CategoryFilter, allFilas: DestaqueFila[]) {
    const geracao = this.geracao;
    const categoria = CATEGORIA_DA_ABA[aba]!;
    this.railsContainer.innerHTML = '';
    this.dynamicRails = [];
    const porNome = aba === 'animes' ? 'anime' : aba === 'doramas' ? 'dorama' : '';
    if (porNome) {
      for (const f of allFilas) {
        if (!f.titulo.toLowerCase().includes(porNome) || f.itens.length === 0) continue;
        const rail = new Rail(f.titulo, false);
        rail.setCards(this.mapCards(f.itens), true);
        this.railsContainer.appendChild(rail.getElement());
        this.dynamicRails.push(rail);
      }
    }
    const [todos] = await Promise.all([Api.fetchFichas(), Api.fetchDetalhes(), Api.fetchCategorias()]);
    if (geracao !== this.geracao || this.currentFilter !== aba) return;
    const vistos = new Set<string>();
    const lista = todos
      .filter((v) => v.poster && Api.temCategoria(v, categoria))
      .filter((v) => {
        const chave = `${v.isSeries ? 's' : 'f'}|${v.tmdbId || v.title.replace(/\s*\(\d{4}\)\s*$/, '').toLowerCase()}`;
        if (vistos.has(chave)) return false;
        vistos.add(chave);
        return true;
      })
      .sort((a, b) => (Api.detalheDe(b)?.popularidade || 0) - (Api.detalheDe(a)?.popularidade || 0));
    if (lista.length === 0) {
      if (!this.dynamicRails.length) {
        this.railsContainer.innerHTML = '<div class="tv-filtro-aviso">Nenhum título nesta categoria ainda.</div>';
      }
      return;
    }
    const fileiras: { titulo: string; itens: VODItem[] }[] = [
      { titulo: `Mais populares · ${lista.length.toLocaleString('pt-BR')} títulos`, itens: lista.slice(0, POR_FILEIRA) },
    ];
    if (aba === 'kids') {
      fileiras.push({ titulo: 'Desenhos e séries', itens: lista.filter((v) => v.isSeries).slice(0, POR_FILEIRA) });
      fileiras.push({ titulo: 'Filmes para a família', itens: lista.filter((v) => !v.isSeries).slice(0, POR_FILEIRA) });
    }
    const contagem = new Map<string, number>();
    for (const v of lista) for (const g of v.genres) if (g && !/^\d+$/.test(g)) contagem.set(g, (contagem.get(g) || 0) + 1);
    const generos = [...contagem.entries()]
      .filter(([g, n]) => n >= 6 && !(aba === 'kids' && FORA_DO_KIDS.includes(g)))
      .sort((a, b) => b[1] - a[1])
      .slice(0, MAX_FILEIRAS)
      .map(([g]) => g);
    for (const g of generos) fileiras.push({ titulo: g, itens: lista.filter((v) => v.genres.includes(g)).slice(0, POR_FILEIRA) });
    const az = [...lista].sort((a, b) => a.title.localeCompare(b.title)).slice(0, 35);
    fileiras.push({ titulo: 'Explorar de A a Z', itens: az });
    for (const f of fileiras) {
      if (f.itens.length < 4) continue;
      const rail = new Rail(f.titulo, false);
      rail.setCards(this.mapCards(f.itens), true);
      this.railsContainer.appendChild(rail.getElement());
      this.dynamicRails.push(rail);
    }
  }

  /** Novelinhas: continuar, dubladas, uma fileira por tema e legendadas. */
  private async mostrarNovelinhas() {
    const geracao = this.geracao;
    this.railsContainer.innerHTML = '<div class="tv-filtro-aviso">Carregando novelinhas…</div>';
    this.dynamicRails = [];
    const { lista } = await Api.fetchNovelinhas();
    if (geracao !== this.geracao || this.currentFilter !== 'novelinhas') return;
    this.railsContainer.innerHTML = '';
    if (!lista.length) {
      this.railsContainer.innerHTML = '<div class="tv-filtro-aviso">Nenhuma novelinha disponível agora.</div>';
      return;
    }
    const fileiras: { titulo: string; itens: Novelinha[] }[] = [];
    const continuar = lista.filter((n) => paradaDaNovelinha(n.id) > 0).slice(0, 20);
    if (continuar.length) fileiras.push({ titulo: 'Continue assistindo', itens: continuar });
    fileiras.push({ titulo: 'Dubladas', itens: lista.filter((n) => n.dublada).slice(0, 40) });
    const conta: Record<string, number> = {};
    for (const n of lista) for (const g of n.generos) conta[g] = (conta[g] || 0) + 1;
    Object.keys(conta).filter((g) => conta[g] >= 6).sort((a, b) => conta[b] - conta[a]).slice(0, 10)
      .forEach((g) => fileiras.push({ titulo: g, itens: lista.filter((n) => n.generos.indexOf(g) >= 0).slice(0, 40) }));
    fileiras.push({ titulo: 'Legendadas', itens: lista.filter((n) => !n.dublada).slice(0, 60) });
    for (const f of fileiras) {
      if (!f.itens.length) continue;
      const rail = new Rail(f.titulo, false);
      rail.setCards(f.itens.map((n) => {
        const parou = paradaDaNovelinha(n.id);
        const sub = parou ? `Ep. ${parou} de ${n.episodios}` : `${n.episodios} episódios`;
        return {
          id: `novelinha_${n.id}`,
          title: n.titulo,
          subtitle: sub,
          image: n.capa,
          badge: n.dublada ? 'DUB' : 'LEG',
          badgeColor: n.dublada ? '#7EE787' : '#FFB454',
          onClick: () => {
            State.currentNovelinha = n;
            State.setScreen('novelinha');
          },
          onFocus: () => {
            this.heroBanner.setDefault(n.titulo, `${sub} · ${n.dublada ? 'Dublado' : 'Legendado'}`, n.sinopse);
          },
        } as CardModel;
      }));
      this.railsContainer.appendChild(rail.getElement());
      this.dynamicRails.push(rail);
    }
  }

  private mapCards(items: VODItem[]): CardModel[] {
    return items.map((item) => ({
      id: `ondemand_${item.id}`,
      title: item.title,
      subtitle: item.year ? `${item.year} · ${item.isSeries ? 'Série' : 'Filme'}` : (item.isSeries ? 'Série' : 'Filme'),
      image: item.poster,
      badge: item.year || (item.isSeries ? 'SÉRIE' : '4K'),
      badgeColor: item.isSeries ? '#7aa2ff' : '#4fe3d0',
      onClick: () => {
        State.setScreen('ficha', { vod: item });
      },
      onFocus: () => {
        this.heroBanner.update(item);
      },
    }));
  }
}
