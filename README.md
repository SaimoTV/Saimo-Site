# Saimo TV — Web

<p align="center">
  Saimo TV: <a href="https://github.com/SaimoTV/SaimoTV-Android">TV Box</a> · <a href="https://github.com/SaimoTV/Saimo-Cell-V2">Celular</a> · <a href="https://github.com/SaimoTV/SaimoWin">Windows</a> · <a href="https://github.com/SaimoTV/SaimoPlayer">Mac</a> · <a href="https://github.com/SaimoTV/SaimoCatalogos">Catálogo</a> · <b>Site</b> · <a href="https://github.com/SaimoTV/saimo-downloads">Downloads</a>
</p>

Player para as listas e os links que você mesmo adiciona (M3U ou servidor + usuário + senha), direto no navegador:
**<https://saimo-tv.com.br>** (o endereço antigo saimo-tv.pages.dev leva para lá com os dados do aparelho). Versão atual: **3.1.3**.

O site não embute lista nenhuma (nem de canais, nem de filmes, nem tabelas do guia)
nem endereço de lista. Na primeira visita a tela mostra "Bem-vindo ao Saimo!" com
**Adicionar lista** (Ajustes > Minhas listas: link **M3U** ou **servidor + usuário +
senha**, que são opcionais; `src/utils/xtream.ts`, compartilhado com as TVs Samsung e
LG) e **Endereços do Saimo** (Ajustes > Listas, formato do Saimo; sem padrão). O que a
pessoa já tinha gravado continua. O relay `/api/stream` lê o catálogo de apoio da variável
`CATALOGO_FILMES` do projeto no Cloudflare Pages (sem ela, não consulta catálogo).
**Páginas institucionais** (`src/landing/`): a raiz `/` é sempre a apresentação do
projeto, e o app no navegador fica em **`/home`** ("Abrir no navegador"; o PWA abre em
`/home`). Só a TV (pacote ou navegador da TV) e o app instalado abrem direto no app em
`/`. A apresentação também responde em `/sobre`. Logo depois de "Como funciona" vem a seção interativa
**Multi tela e som no celular** (`MultiTelaSom` em `Landing.tsx`: clicar numa metade passa o som da TV para
ela; o celular escolhe ouvir a tela 1, a 2 ou as duas, com o ajuste do fone Bluetooth) e, depois dos
recursos, **Tudo o que ele faz** (`TudoQueFaz`: a lista completa de recursos, com filtro por tema). Ao
acrescentar um recurso nos apps, acrescente o cartão em `TUDO`. Depois dela vêm **App por app** (`APPS`: o forte e os requisitos de cada app),
**Feito para o controle remoto** (`TECLAS_AO_VIVO`/`TECLAS_MULTI`) e **Leve de verdade** (`MEDIDAS`, as medições
do aparelho de 1 GB). Recurso novo num app específico entra também nos destaques dele em `APPS`. O topo dela é uma réplica da
interface real (`TelaDoApp.tsx`: Início, Ao vivo e On Demand, com lista de
demonstração), mais `/formato` (formato de lista do Saimo: canais, EPG, acervo, animes, doramas, novelas, novelinhas, coleções e a pasta do Roku; cópia do `docs/formato-saimo.md` do SaimoPlayer), `/privacidade`, `/termos`, `/conteudo`, `/exclusao-de-dados` e `/suporte`. O e-mail de
contato e o responsável legal ficam em `src/landing/config.ts`. A aba iPhone de `/app`
oferece o IPA (instalação pelo computador). A aba Linux oferece o AppImage (x86_64, ou ARM quando o
navegador se anuncia ARM) e, embaixo, o `.deb` e os pacotes de ARM. A aba Fire TV (Vega OS) oferece o `.vpkg` (`SaimoTV-Vega.vpkg`, atalho `/vega`) com os passos pelo Vega SDK. As abas TV Box, Celular e Roku trazem também o botão da loja oficial (`loja` em `AppDownload.tsx`: Google Play já no ar; Roku só depois de 16/12/2026 17:00 PT, campo `desde`). Os links de download e os
atalhos `/tvbox`, `/celular`, `/mac`, `/windows`, `/linux`, `/linux-arm`, `/samsung` e `/lg` saem dos anexos da última
release de [`SaimoTV/saimo-downloads`](https://github.com/SaimoTV/saimo-downloads/releases/latest),
lidos na hora; o [`versao.json`](https://github.com/SaimoTV/saimo-downloads/releases/latest/download/versao.json) só informa a versão. Desde a 2.8.0 o endereço de fábrica de quem nunca escolheu fica gravado (`localStorage` no site, `Storage.guardarLinksDeFabrica` na TV).

---

## Ao vivo: filtro de lista

- **Filtro de lista no Ao vivo:** escolha todas as listas ou só uma que você colocou (lista principal, "Minhas listas" ou addon de canais). No site e nas TVs LG/Samsung é a primeira pílula da lista de canais.

## Ao vivo: fonte lembrada por canal

Cada canal abre na última fonte que você assistiu nele (a que tocou ou a que você escolheu), por perfil. Guardada pelo endereço, não pelo número; se ela saiu do catálogo, volta à primeira. Se ela não abrir, a troca automática passa pelas outras, dando a volta. Site: `src/utils/fonteDoCanal.ts`. Samsung e LG: `tv-native/src/core/Storage.ts`.

## O que tem

- **Ao vivo com Zero Delay (Normal e Ultra), para os itens ao vivo da sua lista:** Sincronização em tempo real na borda da transmissão sem congelamentos, suporte nativo a HLS (`hls.js`), MPEG-TS (`mpegts.js`) e DASH, com chaveamento automático de fontes reservas se uma oscilar.
- **Áudio Inteligente:** Normalização dinâmica de volume para equalizar canais baixos e altos sem estourar o som.
- **Saimo Connect:** Controle do player via celular pela rede local.
- **Guia de programação (EPG):** Grade completa com linha do "agora", sinopse do programa e botão para assistir (tecla **G** abre e fecha).
- **On Demand:** Os filmes e séries da lista que você adicionou, organizados com capas, sinopse, temporadas, episódios e favoritos.
- **Troca de fonte nas TVs Samsung/LG** (2.7.1): o vigia do Ao vivo mede o andamento do fluxo novo a partir do primeiro tempo que ele informa (o player do Tizen guardava o tempo do canal anterior e trocava de fonte com o canal tocando); erro do `<video>` com o hls.js no comando é ignorado (ele mesmo se recupera); fonte que já tocou e cai é reaberta uma vez antes de trocar.
- **Fichas e cartões nas TVs Samsung/LG** (`tv-native`): temporadas e episódios aparecem na hora e as imagens do TMDB chegam depois, sem a TV esperar a rede; título de lista própria (sem id no catálogo) é procurado no TMDB pelo nome (`Api.buscarTmdbPorTitulo`), para os episódios terem a imagem própria e não a capa repetida (sem imagem, o cartão mostra o número); o caminho das setas até as temporadas não mede mais o layout; os primeiros 14 cartões de cada fileira carregam a imagem na hora (`loading="eager"`), os demais ficam preguiçosos; no Tizen as teclas (coloridas, canal, guia, números, mídia) são registradas uma a uma, e uma tecla que a TV não conhece não derruba as outras.
- **Sites que copiam o Saimo** (24/11/2026): `functions/_lib/origem.ts` barra com 403 qualquer site que não seja o oficial no proxy `/api/*` (`functions/api/_middleware.ts`, só nessas rotas: sem invocação a mais) e no `eventos-extra.json`. Apps e TVs passam. Começou pelo `saimo-tv.com`, cópia que não é nossa. As listas estáticas (`canais-saimo`, `filmes-saimo`) não têm esse filtro.
- **Velocidade e controle na Samsung** (`tv-native`): a velocidade do filme passa pelo player (`setVelocidade`); na Samsung o vídeo roda no AVPlay e só `avplay.setSpeed` muda a velocidade (o `playbackRate` do `<video>` era ignorado e nada acontecia). Se a TV recusar a velocidade naquele vídeo, o seletor reabre avisando. Teclas que chegam só com `key` (keyCode 0 ou 229, comum em controles mais novos e Bluetooth) ganham o keyCode certo em `Platform.normalizarTeclas` antes do resto do app ler.
- **Canais de addon** (site e TVs Samsung/LG, `src/utils/addonCanais.ts`): addon Stremio com catálogo de tipo que não é filme nem série (`tv`, `channel`, `events`...), como o Fenix TV, entra no Ao vivo na categoria com o nome do addon (`Fenix TV`, `Fenix TV · Eventos Ao Vivo`), até 10 páginas de 100 por catálogo (guardado 20 min). O canal guarda `stremio-canal:<addon>/<tipo>/<id>` e o vídeo só é pedido ao addon ao sintonizar (`VideoPlayer` no site, `LiveScreen.tuneChannel` nas TVs): link direto toca, link externo e torrent ficam fora. Na versão de loja das TVs não há addons. Mesma regra no TV Box, celular, Mac, Windows e Roku.
- **LG antiga (webOS 3)** na página de download (aba LG): link para a versão 3.5.11 adaptada pela comunidade para webOS 3.x (Chromium 38), no release fixo `lg-webos3` do saimo-downloads (pré-lançamento, fora do latest, para não mexer nos links `latest/download`). Não recebe atualizações.
- **Filtros do On Demand** (site e TVs Samsung/LG): ano, idade (classificação indicativa), nota mínima e ordem (mais populares, mais bem avaliados, mais novos, A–Z) junto do gênero, sobre a seção inteira. No site, o botão "Filtrar" abre a grade com os filtros; na TV, a barra de filtros abre um seletor navegável pelo controle. Dados do `detalhes.txt` do catálogo.
- **Coleções** (3.5.11, site e TVs Samsung/LG): filtro "Coleção" com franquias (Marvel, DC, Star Wars, Harry Potter, Velozes e Furiosos, Pokémon...), estúdios e canais (Disney, Pixar, DreamWorks, Netflix, HBO, Prime Video, Globoplay...) e temas (super-heróis, fatos reais, zumbis, Natal...), em grupos. Fileiras das principais coleções no fim do On Demand (até 12 franquias, 6 estúdios, 4 temas). Dados do `colecoes.txt` do catálogo (`gerar_colecoes.py`); site: `colecoesDoAcervo()` em `vodService.ts`; TV: `Api.fetchColecoes()`.
- **Filtros globais** (3.5.12, site): a barra de filtros (Tipo, Gênero, Coleção, Ano, Idade, Nota, País, Ordem) também fica no topo da página em fileiras do On Demand; escolher um abre a grade já filtrada, e sem seção a grade junta filmes e séries (`barraDeFiltros` em `VodCatalog.tsx`). As TVs Samsung/LG já tinham a barra no alto (`OnDemandScreen.renderFiltros`).
- **Continuidade inteligente:** O episódio seguinte lembra a fonte preferida anterior (mesmo servidor, mesma faixa de áudio dublado/legendado).
- **Busca universal:** Pesquisa rápida em tudo o que está nas suas listas (filmes, séries, animes e novelas).
- **Pular abertura e créditos:** Integração automática com tempos do TheIntroDB.
- **Legendas sincronizadas:** Suporte a legendas integradas e OpenSubtitles com ajuste de delay em tempo real.
- **Chromecast:** Transmissão direta para aparelhos Google TV e Chromecast na rede.
- **Modo PWA:** Instalável como aplicativo nativo no Chrome/Edge/Safari mobile com suporte a atalhos.
- **Responsivo para Celular:** Layout otimizado para toque, rotação automática em tela cheia e controle gestual.
- **Smart TVs:** Compatibilidade com navegadores de Smart TVs e geração dos pacotes empacotados Samsung Tizen (`.wgt`) e LG webOS (`.ipk`).

---

## Ajustes e acessibilidade

`src/telas/Ajustes.tsx` abre com os grupos (Conta Saimo, Listas e conteúdo, Reprodução, Legendas, Aparência e acessibilidade, Perfis e dados, Mais, Controle parental); cada grupo é `/ajustes#grupo` (`#addons` e `#minhas-listas` caem em Listas). A Conta é um grupo: o QR só consulta o servidor com ela aberta. Acessibilidade (`AcessibilidadeAjustes` em `AjustesExtras.tsx`, `plataforma/tema.ts`, regras no fim de `index.css`): tamanho (zoom do conteúdo, 115/130/150%), negrito, alto contraste, foco reforçado e mais espaço no texto, com prévia (o menu do topo cresce junto, conforme a largura da janela); só Aplicar marca o `<html data-…>`.

## Estrutura do Projeto

| Pasta | Descrição |
|---|---|
| `src/components` | Telas e componentes: player ao vivo, VOD, guia EPG, barra de canais, modals |
| `src/services` | Serviços de catálogo, EPG, áudio inteligente, legendas, telemetria e conectividade |
| `src/hooks` | Hooks React para Media Session, atalhos, vigia de playback e tela cheia |
| `src/utils` | Utilitários de Zero Delay, HLS, MPEG-TS, normalização de links e formatos |
| `functions/` | Cloudflare Pages Functions para proxy CORS (`/api/*`) e atalhos de download |
| `public/` | Ícones, manifest PWA, service worker, abertura e regras de redirecionamento |
| `tv/` | Estrutura e carregador para Smart TVs Samsung (Tizen) e LG (webOS) |

---

## Fontes sem endereço à mostra

- As listas de fontes (canais e filmes) mostram só "Fonte N", o nome da fonte
  (ex.: "Temporada 3") e a qualidade; nunca o servidor nem o endereço.
- Fonte `/api/stream` é resolvida ao abrir o título, porque o destino muda a cada
  pedido e pode ser HLS; o player precisa do endereço final para escolher como tocar.
- Copiar link, compartilhar, abrir em player externo e abrir em nova aba só
  aparecem para fonte **http** (que o site não toca); https nunca sai do site
  (`castService.getAvailableMethods(url)` e trava em `castService.cast`).
- Extensão FlowPick (sniffer de HLS/MP4): `src/plataforma/bloqueioExtensoes.ts`
  detecta as marcas dela (`script[data-m3u8-injected]`, `window.__flowpickPageHook`,
  mensagens `FLOWPICK_*`). Detectada, todo vídeo/rádio para e nada mais carrega,
  sem aviso na tela.

## Minhas listas

Em Ajustes, a pessoa cola o link de uma lista `.m3u` comum (ou escolhe um arquivo) e os canais entram na categoria "Minhas listas". A lista fica só no navegador (metadados no localStorage, canais lidos no IndexedDB) e é atualizada sozinha após 12 h. Canais de grupo adulto só aparecem depois do desbloqueio.

- Leitor: `src/utils/leitorM3u.ts` (idêntico nos cinco clientes; testado contra gabarito em `tests/minhasListas.test.mjs`).
- Download e armazenamento: `src/services/minhasListas.ts`. Tenta direto; se o servidor não liberar CORS, usa `/api/proxy?raw=1` (`functions/api/proxy.ts`).
- Tela: `src/telas/MinhasListas.tsx`.

**Site (3.5.11):** filmes e séries da lista vão para Filmes e Séries (`src/utils/classificarM3u.ts`: separa canal, filme e episódio pelo endereço, pelo `tvg-type` e pelo nome, agrupa versões e temporadas; testes em `tests/classificarM3u.test.mjs`); os canais entram nas categorias do Saimo quando existem, senão nas da lista. Conta Xtream: canais e filmes pela API, episódios pelo M3U completo da conta. Adulto (categoria ou `is_adult`) fica fora do acervo. Cada lista mostra o link e tem **Editar** (`editarLista`: link novo é baixado antes; o antigo vai para as remoções). Link repetido é recusado.

**TVs Samsung e LG (tv-native, 3.5.11):** filmes e séries da lista vão para o On Demand, na aba "Minhas listas" (e duas fileiras no topo de "Todos"); os canais ao vivo continuam no Ao vivo.
- Conta Xtream (`get.php`/`player_api.php`): filmes e séries pela API (`get_vod_streams`, `get_series` e categorias); episódios só ao abrir a série (`get_series_info`). Atualiza a cada 12 h.
- Lista `.m3u` comum: item com endereço `/movie/…` vira filme e `/series/…` vira episódio (série agrupada pelo nome antes de `S01E01`); sai dos canais.
- Capa em servidor do painel com nome de id do TMDB (`/images/<id>_big.jpg`, que costuma dar 403) é trocada pela mesma imagem do `image.tmdb.org`.
- Adulto (categoria ou `is_adult`) só com o parental destravado; no perfil Kids os títulos da lista não aparecem.
- Editar (3.5.11): cada lista tem **Editar**, que põe o nome e o link no formulário para ver e trocar. Link novo é baixado antes; se não abrir, fica a lista antiga. O link antigo vai para o registro de remoções (`anotarLista`), e a TV agora manda e aplica `minhasRemovidas` como o site, para a lista trocada ou removida não voltar pela conta.
- Código: `tv-native/src/core/ListaVod.ts` (dados, IndexedDB `saimo-listas-vod`), aba em `tv-native/src/screens/OnDemandScreen.ts`.

## Custo do proxy

Cada pedido a `/api/proxy` é uma invocação paga das Pages Functions (o plano de
US$ 5 inclui 10 milhões por mês). Para gastar menos:

- `src/utils/segmentoDireto.ts`: segmentos https que vieram pelo proxy são
  pedidos direto à origem; se falhar (CORS, 403, demora, resposta que não é
  vídeo) o mesmo pedido volta ao proxy na hora e o servidor fica lembrado por 6 h.
  Ficam sempre no proxy: segmento http, fonte com `referer`/`agente` e os CDNs
  cujo corpo o proxy conserta (TikTok).
- O player mostra "Este canal toca mais leve no app grátis" quando o canal passa
  pelo proxy (some por 7 dias ao fechar): os apps tocam direto, sem proxy.
- Telemetria e contagem de online estão desligadas (`/telemetria.json` com 0%).
- Publicação: `scripts/publicar_site.sh` (só o projeto `saimo-tv`; os espelhos `saimo-tv2` e `saimo-tv-f2w` não existem mais).
- Página inicial no celular (`/` e `/sobre`): o menu do cabeçalho tem "Abrir no navegador" (o botão do cabeçalho some abaixo de 760 px); a coluna do herói é `minmax(0, 1fr)` para o texto não vazar, e um aviso no topo da página (como o do Discord) fica abaixo do cabeçalho fixo, sem cobrir o logo e o menu.

---

## Desenvolvimento Local

Com [Bun](https://bun.sh) (ou npm):

```bash
bun install
bun run dev        # Inicia o servidor local em http://localhost:5173
bun run build      # Gera o build de produção em dist/
bun run lint       # Validação de código e tipos
```

---

## Smart TVs (Samsung Tizen e LG webOS)

O código da web é empacotado para Smart TVs através do script:

```bash
./scripts/montar_tv.sh
```

Gera `build/tv/SaimoTV-Samsung.wgt`, `build/tv/SaimoTV-LG.ipk` e `build/tv/SaimoTV-LG-720.ipk`
(LG 1280x720 com zoom pela largura; sem ele a loja da LG deixa as TVs Full HD de fora).
`--loja` monta a versão das lojas em `build/tv-loja` — sempre num worktree limpo do último commit.

Regras do QA da LG (reprovado em 07/12/2026 por "App icon background is not a solid color"):
- `tv/webos/icon.png` (80x80) e `largeIcon.png` (130x130): só a marca sobre cor sólida `#e8eaef`,
  sem degradê, brilho, moldura ou transparência, com folga nas bordas; `iconColor` igual no
  `appinfo.json`; `splashBackground` 1920x1080 (1280x720 no pacote 720p). O ícone da loja
  (Seller Lounge) é 400x400 no mesmo padrão: `build/loja-lg/icone-lg-400.png`.
- VOLTAR na primeira tela (Início, boas-vindas, escolha de perfil ao abrir) leva à Home da TV num
  toque só (`Platform.voltarParaInicioDaTv`, `PalmSystem.platformBack()`), exigido no webOS 23–25.

## Smart TVs: foco e teclas coloridas

- O foco da TV é só a classe `nav-focused`: o elemento não tem o foco do navegador. Ação de tecla num cartão (vermelho remove, verde/amarelo marca) se ouve no evento `nav-key`, disparado pelo `SpatialNav`, nunca em `keydown` no elemento.
- Tela sobreposta fora de uma `.tv-screen` (boas-vindas) precisa de `SpatialNav.setTrap`, senão as setas não andam nela.

## Smart TVs: avançar, voltar e começar do início

- O player de filme e série tem o botão **Do início**, que volta o título ou o episódio para o começo.
- Na Samsung, o AVPlay trava se receber uma busca antes de a anterior terminar: os toques seguidos viram um só destino. Se em 15 s não houver resposta, o vídeo é reaberto no ponto pedido.
- O "pular abertura sozinho" vale uma vez por título e não age depois que a pessoa avança ou volta.

## Perfis, Kids e controle parental (3.2.0)

Contrato comum dos apps: `SaimoPlayer/docs/perfis.md`. Até 10 perfis, cada um com avatar (21, de
`SaimoPlayer/docs/avatares`), os seus favoritos, onde parou e recentes; listas, fontes e ajustes valem
para o aparelho todo. O perfil principal usa os dados de antes (ninguém perde nada ao atualizar).
Com 2 ou mais perfis o app abre em "Quem está assistindo?". Perfil Kids: só filmes e séries com
classificação até 12 anos (sem classificação, escondido), nada adulto, sem addons; sair dele,
gerenciar perfis e abrir os Ajustes pedem um código de 4 dígitos (guardado como SHA-256). Controle
parental visível no fim dos Ajustes, discreto: senha padrão 0000, trocável; no Kids nunca libera.

TVs Samsung/LG (3.5.13): liberar ou bloquear o adulto recarrega os canais na hora (`extras-unlocked` em
`tv-native/src/main.ts`); antes, os canais restritos das listas só apareciam ao reabrir o app. Na caixa de
senha (`caixaDeCodigo`), os números do controle (0-9, que a Samsung registra para o app) são escritos no
campo pelo próprio app, sem depender da TV.

PIN do perfil e faixa etária (3.5.7): qualquer perfil, o principal também, pode ter um PIN opcional de 4
dígitos (`codigo` = SHA-256 de `saimo-kids:<id>:<PIN>`, igual ao Kids); com PIN, entrar, editar e apagar o
perfil pedem o PIN, e tirar o PIN é editar. O Kids escolhe a faixa etária `idadeMax` (Livre, 10, 12, 14 ou 16;
padrão 12) que o filtro de classificação usa. `codigo` (qualquer perfil) e `idadeMax` (Kids) viajam pela conta
e pelo Connect; sem `codigo` = sem PIN, e Kids sem `codigo` não existe. Teste: `tests/perfisPin.test.mjs`.

No site e no app da Samsung/LG (`tv-native`): `src/perfis/` (as chaves de perfil ganham `@<id>` na entrada do localStorage, antes de qualquer módulo ler; SHA-256 em JS puro porque a TV roda em `file://`), filtro do Kids em `vodService`/`tv-native/src/core/Api.ts`, `ControleParental.tsx` no fim dos Ajustes. Os catálogos publicados pelo Saimo não têm conteúdo adulto (`SaimoCatalogos/scripts/sem_adulto.py`).

## Brilho do app

`src/plataforma/brilho.ts` (site: Ajustes > Tela; Samsung/LG: Ajustes > Tela): véu preto por cima
da página, 0 a 100. Em até 5% qualquer tecla, botão do controle ou clique traz o brilho de volta,
devagar. Os campos de texto das TVs são sempre escuros com letra branca.

## Conta Saimo (opcional)

Site: Ajustes > Conta Saimo entra com o código do e-mail ou com e-mail e senha, cria e troca a senha, aprova TVs pelo código e apaga a conta; `/conectar?c=ABCD2345` é aonde leva o QR das TVs. App da Samsung e da LG: Ajustes > Conta Saimo mostra o QR e tem e-mail e senha. Núcleo comum em `src/conta/conta.ts`; o que cada um lê e grava em `src/conta/site.ts` e `tv-native/src/core/ContaTv.ts`. Teste: `VITE_CONTA_API=http://127.0.0.1:8787 npx vite`. Contrato: SaimoPlayer/docs/conta.md. Sem conta, nada muda.

Custo e remoções (3.3.3): o QR para de perguntar quando o código vence ("Gerar novo QR") e quando a aba fica escondida; pedidos sem sessão vão como `text/plain` (sem OPTIONS). Uma sincronia é um pedido só (PUT com mudança, GET sem), no máximo um envio a cada 2 min; mudança logo depois de sincronizar não se perde mais. O que sai do Continue assistindo, dos favoritos e das Minhas listas é anotado em `src/conta/remocoes.ts` (olhando o antes e o depois de cada gravação) e viaja no pacote, para a sincronia não trazer de volta.

Samsung/LG (`tv-native/src/core/ContaTv.ts`, desde a 3.3.11): filme vai como filme (antes ia com T1:E1 e virava série), série com os números de verdade, favoritos com tipo e ano (`saimo_tv_fav_vod_info`), letra pela regra do acervo e as remoções (`saimo-remocoes`, anotadas em `Storage.removeProgress` e nos dois favoritar) indo e voltando; o Início refaz o "Continuar" quando a sincronia termina. No site, o item sem ano casa com o de mesmo título.

Samsung/LG, Continuar pelo add-on: o progresso (`VODProgress`) guarda os ids do add-on (tmdbId, imdbId, addonMetaId kitsu:…) e a fonte que tocou (add-on, grupo, link); o Início devolve os ids à ficha e o player começa pela mesma fonte.

## Ajustes da 3.3.4

- **LG**: a TV mandava as setas como "voltar/avançar" de mídia (Media Session) e o filme andava mesmo com o foco nos botões (legendas, episódios): agora só vale sem botão em foco, e seta que o app não usou não chega ao vídeo. No ao vivo, a mesma ação vira a seta (abre a lista); com o ponteiro do Magic Remote deixando os controles à vista, sem botão em foco vale o padrão (esquerda/direita/OK abrem a lista, cima/baixo trocam de canal).
- **On Demand com cache**: o que veio da última vez aparece na hora (memória e, as fileiras, `saimo-ondemand-cache-v1`); a busca por novidade roda por trás e só troca o que mudou.
- **Pular abertura** (app antigo das TVs, tv-native): passou a vir desligado.
- **Números ao vivo** no topo do site: `https://saimo-numeros.pages.dev/numeros.json` (arquivo estático, sem custo; ver SaimoConta/scripts/publicar_numeros.sh).

## Licença

Código aberto sob a licença MIT (arquivo `LICENSE`). Bibliotecas de terceiros seguem as licenças delas.

## TVs LG e Samsung (tv-native)

Os pacotes `.ipk` (LG) e `.wgt` (Samsung) vêm de `tv-native/` (não do bundle do site): `scripts/montar_tv.sh`.

Continuar de série (3.5.6, 03/12): o botão da ficha abre o episódio salvo no progresso (`FichaScreen.indicesDoProgresso`: números de temporada/episódio, ou a posição antiga) e a ficha abre na temporada certa; antes ia sempre ao T1E1. Têm Ajustes por grupos, Acessibilidade com prévia (o menu do topo cresce junto), Saimo Connect (o celular abre a TV e a controla), Conta Saimo com "Esqueci a senha" (código por e-mail) e perfis.

Ficha das TVs (`FichaScreen`): dados do TMDB (duração, direção, classificação...), temporadas numa fileira que rola, episódios com a imagem do próprio episódio e elenco que abre a tela do ator (`AtorScreen`: o que a pessoa tem no seu acervo, cruzando pelo id do TMDB).

LG webOS 4.x (Chromium 53, 3.5.11): na ficha de série as temporadas e os episódios subiam por cima do título, da sinopse e dos botões, porque os filhos da coluna flex de altura fixa encolhiam até 0. `tv-box.css` põe `flex-shrink: 0` nos filhos de `.tv-ficha-content`, `.tv-ficha-top` e `.tv-ficha-main` (testado numa LG 65UK6540, webOS 4.4; sem efeito nas TVs novas).

Guia de programação nas TVs: no Ao vivo, o botão verde (ou GUIDE) abre o guia completo do canal (o que está no ar e tudo o que vem depois, com rolagem); o guia é lido de `epg-leve.json` e só é baixado de novo depois de 2 h.

## Versão na página de download (06/12/2026)

- `functions/api/versao.ts`: o site entrega o `versao.json` da última release (cache de 5 min na borda). O navegador não lê o arquivo direto do GitHub (sem CORS) e a API do GitHub limita 60 pedidos/hora por IP: com o limite estourado a página ficava em "Não consegui buscar o download". `URL_VERSAO` (src/services/versao.ts) aponta para `/api/versao`.
- `public/_routes.json` inclui `/api/versao` e `/api/atualizacoes`: sem a rota listada, a função não roda e o Pages devolve o index.html.

Legenda nas TVs Samsung/LG (3.5.11): a caixa de fundo (translúcida ou preta) vai no texto da fala (`span` inline com `box-decoration-break: clone`), não no bloco da legenda: no bloco de 84% da largura ela aparecia mesmo sem fala e a legenda com fundo saía da área visível. O bloco tem `max-height: 40%` e `overflow: hidden`.

## Filtro Origem (3.5.13)

Na barra de filtros do On Demand (no alto e na grade), **Origem**: Tudo, Saimo (se o endereço de filmes
estiver ligado), cada lista da pessoa com filmes/séries e cada addon ativo. Saimo e lista filtram pelo
índice de origens montado ao ler o acervo (`origensDoTitulo` em `services/vodService.ts`, "saimo" ou
"lista:<id>", também para os repetidos entre origens); addon põe na grade o catálogo dele
(`loadAddonCatalogItems` em `services/addons.ts`, até 12 catálogos × 100). Conferido com uma lista de
teste de 4 filmes (só eles aparecem) e o Cinemeta (170 títulos, a ficha abre).

**TVs Samsung/LG (3.5.13):** o painel de filtros do On Demand ganhou **Origem** (Saimo, cada lista, cada
addon; `Addons.catalogoDe` traz o catálogo do addon). E listas .m3u comuns agora separam filmes e episódios
também pelo classificador do site (`classificarItem`: tvg-type, extensão, nome, marca de episódio), não só
pelo endereço no estilo Xtream: antes, filmes em .mp4 de uma lista comum iam todos para os canais nas TVs.
Conferido no app de TV no navegador: lista de teste (1 canal + 4 filmes, só eles na Origem) e Cinemeta (170).

## Listas cifradas

Endereços de listas do Saimo que publicam a pasta cifrada são lidos cifrados (formato em SaimoCatalogos/docs/listas-cifradas.md), inclusive `mix-canais.pages.dev` e `mix-filmes.pages.dev`. Samsung e LG: `tv-native/src/core/cofre.ts` e `cofreCifra.ts`; a chave é gerada por `tv-native/scripts/chaves.mjs` no `montar_tv.sh` e não vai para o Git. No site: `src/services/cofre.ts`, com chave gerada por `scripts/chaves_site.mjs` no build (fora do Git; sem o arquivo de chaves o site só abre endereços abertos). A chave vai dentro do JavaScript publicado, então é a proteção mais fraca de todas. Os jogos (`functions/eventos-extra.json.ts`) leem o `mix` no servidor com o segredo `CHAVE_LISTAS_SITE` do projeto no Pages (`id:chave em hexadecimal`, a entrada `site` do arquivo de chaves). A retransmissão (`functions/api/stream.ts`) usa o mesmo segredo para ler o catálogo do `mix-filmes`; `CATALOGO_FILMES` fica de reserva.

## Favoritos e Continuar resistem à troca de fontes (17/12)

- Favoritos e "Continue assistindo" reencontram o título no acervo de hoje (id do TMDB, depois nome normalizado): mudar fonte, letra ou grafia não quebra mais o atalho.

## Busca nas TVs Samsung/LG (17/12)

A busca (`tv-native/src/screens/SearchScreen.ts`) normalizava todos os títulos e remontava `getSearchPool()` a cada tecla, o que travava TV fraca. Agora: índice do acervo e dos canais montado uma vez (ao abrir a tela e quando as fichas chegam), espera de 280 ms entre teclas, filmes/séries só a partir de 2 letras, tolerância a erro de digitação só com palavra de 4+ letras, outras versões do título por mapa de TMDB e cards refeitos só quando o resultado muda.

## Canais regionais (17/12)
Modo Agrupar (padrão) / Todos / Escolher para Globo, SBT, Record e Band. Contrato: SaimoPlayer/docs/canais-regionais.md.

## Rádios: filtros
A lista `radios.txt` agora vem como `nome|endereço|logo|estilo|uf`. A tela de rádios filtra por estilo (15 estilos) e por estado, com fileiras "Rádios de <UF>"; sem as colunas novas, o estilo sai do nome da rádio.
