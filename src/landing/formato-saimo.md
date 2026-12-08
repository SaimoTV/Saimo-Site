# Formato de lista do Saimo

Este documento descreve, arquivo por arquivo, como montar **a sua própria lista de
canais e de filmes e séries** para o Saimo reconhecer. É o mesmo formato que os
apps (Mac, Windows, Linux, Android, TV Box, Samsung e LG) e o site leem. O **Roku**
lê os mesmos arquivos para tocar o vídeo, mas monta as telas a partir de uma pasta
própria, mais leve (`roku/`, item 5.12).

> O Saimo é um reprodutor. Ele não traz nem hospeda conteúdo: só abre o que está
> na lista que **você** informa. Use apenas endereços de conteúdo que você tem
> direito de acessar.

## Sumário

1. [Antes de começar: três jeitos de trazer uma lista](#1-antes-de-começar-três-jeitos-de-trazer-uma-lista)
2. [Como funciona](#2-como-funciona)
3. [Onde publicar](#3-onde-publicar)
4. [Canais](#4-canais) — catálogo, rádios, guia de programação (EPG)
5. [Filmes e séries](#5-filmes-e-séries) — acervo, animes, doramas, novelas, kids, novelinhas, coleções, Roku
6. [Referência rápida](#6-referência-rápida)
7. [Validar antes de usar](#7-validar-antes-de-usar)
8. [Erros comuns](#8-erros-comuns)

---

## 1. Antes de começar: três jeitos de trazer uma lista

| Jeito | Para quem | O que digitar no app |
|---|---|---|
| **Link M3U** | Você já tem uma lista `.m3u` | Só o link (em *Minhas listas*) |
| **Servidor + usuário + senha (Xtream)** | Seu provedor entrega esses dados | Servidor, usuário e senha (usuário e senha só se o provedor exigir) |
| **Formato Saimo** *(este documento)* | Você quer controlar tudo: várias fontes por canal, reserva automática, capas, fileiras, séries por temporada | Dois endereços: um de **canais** e um de **filmes e séries** (em *Ajustes → Listas*) |

M3U e Xtream entram por *Minhas listas* e trazem **canais ao vivo**. O formato Saimo
é o único que entrega o acervo completo de **filmes e séries** (navegação por letra,
busca, destaques, temporadas). Tudo abaixo é sobre ele.

## 2. Como funciona

Você publica **arquivos de texto** em um endereço da internet. No app, em
*Ajustes → Listas*, informa dois endereços:

- **Canais:** `https://seu-site/canais/`
- **Filmes e séries:** `https://seu-site/filmes/`

O app só **acrescenta o nome do arquivo** ao endereço: `…/canais/` + `catalogo.txt`.
Por isso:

- o endereço **começa com `https://` e termina com `/`**. Alguns apps completam sozinhos o que faltar (o Mac, o Roku), mas não conte com isso;
- os dois endereços podem ser o mesmo, com os arquivos na mesma pasta, ou diferentes;
- um arquivo opcional ausente não dá erro: aquele recurso só não aparece;
- trocar um link dentro de um arquivo basta: os apps leem a lista **a cada abertura**
  (no Mac os filmes ficam em cache por até 3 horas e os destaques por 15 minutos).

Regras gerais de **todos** os arquivos:

- texto **UTF-8**, sem BOM, de preferência com quebra de linha **LF**;
- linhas em branco são ignoradas; linhas começadas por `#` são comentários
  (exceção: no `indice.txt`, a linha da letra `#` começa com `#` + TAB — ver abaixo);
- onde se diz **TAB**, é o caractere de tabulação (não espaços);
- endereços de vídeo completos: `https://…` ou `http://…`.

Há exemplos prontos em [`docs/exemplos/`](exemplos/): copie, troque os endereços e
publique.

## 3. Onde publicar

Qualquer hospedagem de **arquivos estáticos** serve: Cloudflare Pages, GitHub Pages,
Netlify, Vercel, um servidor próprio com nginx. Exigências:

| Exigência | Por quê |
|---|---|
| **HTTPS** | O site e as TVs Samsung/LG bloqueiam endereços `http://` em páginas seguras |
| **CORS aberto** (`Access-Control-Allow-Origin: *`) | O site e as TVs Samsung/LG são páginas web e só leem arquivos que permitem. Os apps nativos (Mac, Windows, Android, Roku) não dependem disso |
| Tipo `text/plain` (ou `text/*`) | Alguns navegadores recusam outros tipos |
| Sem login, sem redirecionamento para página de aviso | O app não sabe preencher |

**Cloudflare Pages** e **Netlify**: crie na pasta publicada um arquivo `_headers`:

```
/*
  Access-Control-Allow-Origin: *
  Content-Type: text/plain; charset=utf-8
```

**GitHub Pages** já envia `Access-Control-Allow-Origin: *`.

Teste abrindo `https://seu-site/canais/catalogo.txt` no navegador: deve aparecer o
texto puro. Depois rode o [validador](#7-validar-antes-de-usar).

---

## 4. Canais

Endereço de canais + estes arquivos:

| Arquivo | Obrigatório | Para quê |
|---|---|---|
| `catalogo.txt` | **sim** | A lista de canais, com fontes, reservas e chaves |
| `radios.txt` | não | A aba Rádios |
| `guia.txt` | não | Liga cada canal à sua programação (o que passa agora e a seguir) |
| `epg.json` | não | Guia de programação pronto, com sinopse (item 4.5) |
| `epg-leve.json` | não | O mesmo guia, enxuto, para Roku, Samsung, LG e TV Box com pouca memória (item 4.5) |
| `canais.txt` | não | Canais extras em M3U, que entram como reserva do catálogo |
| `restritos.txt` | não | Canais que só aparecem depois do desbloqueio por código (mesmo formato do catálogo) |

### 4.1 `catalogo.txt`

Um campo por linha, no formato `chave: valor`. Um `canal:` começa um canal novo; o
que vem depois pertence a ele.

```
canal: Canal de Exemplo
logo: https://example.com/logos/canal-exemplo.png
categoria: TV Aberta
fonte: https://example.com/canal-exemplo/principal.m3u8
nome: Principal
fonte: https://example.com/canal-exemplo/reserva.m3u8
nome: Reserva
```

| Chave | Obrigatória | O que é |
|---|---|---|
| `canal:` | sim | Nome do canal. Abre um canal novo. Canais com o mesmo nome (ignorando maiúsculas e "HD") são tratados como o mesmo |
| `fonte:` | **sim, ao menos uma** | Endereço do vídeo. A primeira é a preferida; se ela falhar, o player **desce para a seguinte** sozinho |
| `logo:` | não | Imagem do canal (PNG/JPG/WebP, https) |
| `categoria:` | não | Seção da lista (ver abaixo). Sem ela, o app deduz pelo nome do canal |
| `nome:` | não | Rótulo da fonte acima ("Principal", "Legendado", "Temporada 3"). Aparece no lugar de "Fonte 2" |
| `qualidade:` | não | Marca de qualidade da fonte ("4K", "HD") |
| `referer:` | não | Cabeçalho `Referer` que o servidor da fonte exige |
| `agente:` | não | `User-Agent` que o servidor da fonte exige |
| `chave:` | não | Chave **ClearKey** das fontes DASH (`.mpd`), no formato `KID:CHAVE` (32 hexadecimais cada) |

`nome:`, `qualidade:`, `referer:`, `agente:` e `chave:` **pertencem à fonte
imediatamente acima**, não ao canal. Por isso precisam vir **depois** de um `fonte:`.

**Categorias padrão** (escreva exatamente assim):
`TV Aberta`, `Filmes e Séries`, `Esportes`, `Notícias`, `Infantil`, `Documentários`,
`Pluto TV`, `24 Horas`, `Variedades`, `Músicas`, `Adulto`. Uma categoria diferente
funciona no Roku (vira uma seção própria); nos demais apps cai na regra do nome do canal.

**Tipos de fonte aceitos:** HLS (`.m3u8`), MPEG-TS (`.ts`), MP4 e DASH (`.mpd`, com
`chave:` quando protegido). Cada app reproduz o que o sistema dele suporta; o HLS é o
mais compatível.

**Ordem importa:** o canal aparece na ordem do arquivo dentro de cada seção, e a
numeração dos canais segue essa ordem.

### 4.2 `radios.txt`

Uma rádio por linha, separando os campos com `|`:

```
Rádio Exemplo FM|https://example.com/radio/exemplo.mp3|https://example.com/logos/radio-exemplo.png
Rádio Sem Logo|https://example.com/radio/sem-logo.aac
```

`nome|endereço[|logo]`. O endereço deve começar com `http`. Nomes repetidos: vale a
primeira. **Atenção:** se o arquivo tiver **menos de 10 rádios** válidas, o Mac o trata
como incompleto e mantém a lista anterior; mantenha 10 ou mais.

O app agrupa as rádios por estilo (Rock, Notícias e esporte, Gospel, Pop, Sertanejo/MPB,
Clássica e jazz) a partir de palavras no **nome** — nomeie "Rock de Exemplo", não só
"Exemplo FM", se quiser que ela caia no estilo certo.

### 4.3 `guia.txt`

Liga cada canal à programação. Campos separados por **TAB**:

| Linha | Significado |
|---|---|
| `meuguia`⇥`nome do canal no catálogo`⇥`código no meuguia.tv` | Programação do canal vinda do meuguia.tv |
| `guiadetv`⇥`nome normalizado`⇥`endereço no guiadetv.com` | Idem, do guiadetv.com |
| `alias`⇥`nome normalizado`⇥`nome do canal no feed XMLTV` | Diz que o canal "X" é o "Y" de um feed XMLTV |
| `feed`⇥`-`⇥`endereço de um feed XMLTV` | Um feed XMLTV completo (vale a ordem) |
| `pluto`⇥`-`⇥`endereço do guia da Pluto TV` | Guia da Pluto TV |

**Nome normalizado** = o nome do canal em minúsculas, sem acento, com tudo que não é
letra ou número virando um espaço (e espaços repetidos viram um): "A&E" → `a e`,
"Band SP" → `band sp`, "Globo Rio de Janeiro" → `globo rio de janeiro`.

O terceiro campo das linhas `meuguia` e `guiadetv` é a **chave** da programação daquele
canal no `epg.json` (item 4.5): `m` para `meuguia`, `g` para `guiadetv`. A chave não
precisa existir no meuguia.tv ou no guiadetv.com: se você publicar o seu `epg.json`,
pode inventar chaves próprias (`guiadetv⇥meu canal⇥meu-canal`) e pôr a grade sob
`"g": {"meu-canal": […]}`.

Sem `guia.txt`, o guia sai só do que casa por nome com os feeds do próprio app.

> **Mac:** por enquanto o app do Mac não lê o `guia.txt`; ele usa a tabela de canais
> embutida no app e o `epg.json`. Os demais apps leem os dois.

### 4.4 `canais.txt` (extras em M3U)

Um M3U comum (`#EXTM3U`, `#EXTINF` com `tvg-id`, `tvg-logo`, `group-title`). Como
M3U não guarda chave nem cabeçalhos, esses canais entram **como reserva**: se o nome
(normalizado) já existe no `catalogo.txt`, a fonte do M3U vira uma fonte extra no fim
daquele canal; se não existe, entra como canal novo no fim da lista.

### 4.5 `epg.json` e `epg-leve.json` (guia de programação pronto)

Em vez de cada aparelho montar o guia página por página, você publica a programação
já pronta num arquivo só. Os apps baixam o `epg.json` (o Roku, as TVs Samsung/LG e as
TV Box com pouca memória baixam o `epg-leve.json`); sem ele, cada app busca a grade
de cada canal por conta própria, o que é mais lento.

```json
{
  "v": 1,
  "gerado": 1796650000,
  "g": {
    "meu-canal": [
      [1796655600, 1796659200, "Jornal da Manhã", "As principais notícias do dia."],
      [1796659200, 1796666400, "Filme: Exemplo", "Sinopse curta do filme."]
    ]
  },
  "m": {
    "GLB": [
      [1796655600, 1796657400, "São Paulo x Remo", "Esporte"]
    ]
  }
}
```

| Campo | O que é |
|---|---|
| `v` | Versão do formato: `1` |
| `gerado` | Quando o arquivo foi gerado (segundos desde 1970, UTC) |
| `g` | Programação por chave das linhas `guiadetv` do `guia.txt`. Cada programa: `[início, fim, "título", "sinopse"]` |
| `m` | Programação por chave das linhas `meuguia` do `guia.txt`. Cada programa: `[início, fim, "título", "gênero"]` |

- **Horários em segundos desde 1970, UTC** (não em horário de Brasília). Um programa
  das 20h às 21h de Brasília em 08/12/2026 é `[1796770800, 1796774400, …]`.
- `g` e `m` precisam existir, mesmo vazios (`"m": {}`).
- Programas de um canal em ordem de início, sem sobreposição.
- Guarde de **3 horas para trás** até **48 horas para a frente**. Mais que isso só pesa.
- Sinopse curta: até uns 280 caracteres.
- `epg-leve.json`: o mesmo formato, **sem** a sinopse/gênero (programas com 3 campos)
  e só até **30 horas** à frente.
- Atualize pelo menos **duas vezes por dia**; os apps guardam o guia por algumas horas.

Um canal só mostra programação se o `guia.txt` ligar o nome dele a uma chave que
existe no `epg.json`.

---

## 5. Filmes e séries

Endereço de filmes + estes arquivos. O acervo é **fatiado por letra** para que nenhum
download passe de uns 100 KB: a tela navega por letra, e o app baixa só a fatia que
o usuário abre.

| Arquivo | Obrigatório | Para quê |
|---|---|---|
| `indice.txt` | **sim** | Os servidores (bases) e a contagem por letra |
| `filmes-<LETRA>.txt` | **sim** (um por letra com filmes) | Os filmes da letra e suas fontes |
| `series-<LETRA>.txt` | sim, se houver séries | A lista de séries da letra |
| `series-<LETRA>-<N>.txt` | sim, se houver séries | Os episódios, em pedaços |
| `busca.txt` | recomendado | Busca no acervo inteiro |
| `destaques.txt` | recomendado | As fileiras da tela inicial |
| `fichas.txt`, `generos.txt`, `detalhes.txt` | não | Capas, gêneros, ano, nota e classificação (filtros) |
| `marcas.txt` | não | Qualidade (4K/FHD/HD) por fonte |
| `redeflix/links-animes.txt`, `redeflix/links-doramas.txt` | não | Animes e doramas (título e episódios no mesmo arquivo, item 5.8) |
| `categorias.txt` | não | Abas **Novelas**, **Kids**, **Animes** e **Doramas** com títulos do acervo (item 5.9) |
| `novelinhas.txt` | não | Aba **Novelinhas**: minisséries em pé, de episódios curtos (item 5.10) |
| `colecoes.txt` | não | Filtro e fileiras de **Coleção**: Marvel, DC, Pixar, Netflix, temas (item 5.11) |
| `roku/…` | **sim, para o Roku** | As telas do On Demand no Roku (item 5.12) |

### 5.1 A letra de um título

A letra é a **primeira letra do título, sem acento, em maiúscula**: "Ágata" → `A`,
"Éramos Seis" → `E`. Títulos que começam com número, símbolo ou outro alfabeto vão
em **`#`**. Todos os arquivos por letra seguem essa regra; um título na letra errada
aparece no lugar errado e a busca não o acha.

O arquivo da letra `#` chama-se `filmes-#.txt` (na rede o app pede `filmes-%23.txt`,
que o servidor entende como `#`; se o seu servidor tiver problema com isso, confira
no navegador que `…/filmes-%23.txt` abre).

### 5.2 `indice.txt`

```
base: 0 https://example.com/movie/usuario/senha/
base: 1 https://example.com/series/usuario/senha/
#	1	0	0
A	2	1	0
F	1	0	0
```

**Linhas `base:`** — `base: <número> <endereço>`. São os **servidores** de onde
saem os vídeos. Numere em sequência a partir de **0**. Servem para encurtar os
arquivos: em vez de repetir `https://example.com/movie/usuario/senha/` em 30 mil
linhas, cada fonte escreve só `0:1001`. O endereço da base deve terminar com `/`.

**Linhas de letra** — quatro colunas separadas por **TAB**:

| Coluna | O que é |
|---|---|
| 1 | A letra (`A`–`Z` ou `#`) |
| 2 | Quantos filmes há em `filmes-<letra>.txt` |
| 3 | Quantas séries há em `series-<letra>.txt` |
| 4 | *(opcional)* quantos itens "reservados" (use `0`) |

Letras com `0` filmes **e** `0` séries podem ser omitidas.

> **Importante:** o índice é o único arquivo que dá sentido aos demais, porque cada
> fonte guarda o **número** da base, não o endereço. O app baixa o índice **a cada
> abertura**. Se você reordenar as bases, regere todos os arquivos junto.

### 5.3 `filmes-<LETRA>.txt`

Um filme por linha, com campos separados por **TAB**:

```
A Casa de Exemplo (2026)⇥dub=0:1001,https://example.com/espelho/casa.mp4⇥leg=0:1002
Aventura de Exemplo⇥dub=https://example.com/aventura.mp4
```

`título`⇥`versão=fontes`[⇥`versão=fontes`]

- **Título:** o texto exibido. Pode trazer o ano entre parênteses; escreva
  **exatamente igual** ao usado em `busca.txt`, `destaques.txt` e `fichas.txt`.
- **Versão:** `dub` (dublado) ou `leg` (legendado). Um filme pode ter uma ou as duas.
- **Fontes:** uma ou mais, separadas por **vírgula**; a primeira é a preferida e as
  seguintes são reserva. Cada fonte é:
  - um endereço completo (`https://…/arquivo.mp4`), **ou**
  - `<base>:<resto>`, como `0:1001`. O app cola o resto na base 0. Se o resto **não
    tem ponto**, ganha `.mp4`: `0:1001` vira `…/movie/usuario/senha/1001.mp4`. Se tem
    (`1001.mkv`), é usado como está.
- Uma linha sem nenhuma fonte válida é ignorada.

### 5.4 `series-<LETRA>.txt` e os pedaços

Uma série por linha (**TAB**): `título`⇥`ano`⇥`pedaço`⇥`episódios`

```
A Série de Exemplo⇥2025⇥0⇥3
```

| Coluna | O que é |
|---|---|
| título | Nome da série, **sem** o ano |
| ano | Ano (pode ficar vazio, mas mantenha o TAB) |
| pedaço | Número do arquivo de episódios onde ela está (`0`, `1`, `2`…) |
| episódios | Quantos episódios ela tem (só informativo) |

Os episódios ficam em `series-<LETRA>-<pedaço>.txt`. Agrupe várias séries por
arquivo até uns 100 KB (o app baixa o pedaço inteiro ao abrir uma série). Cada série
começa com um cabeçalho `@título⇥ano` e segue com um episódio por linha:

```
@A Série de Exemplo⇥2025
1⇥1⇥dub⇥1:9001,https://example.com/espelho/s01e01.mp4
1⇥1⇥leg⇥1:9002
1⇥2⇥dub⇥1:9003
2⇥1⇥dub⇥1:9004
```

`temporada`⇥`episódio`⇥`versão`⇥`fontes` — as fontes seguem as mesmas regras do
filme (endereço completo ou `base:resto`; a série usa em geral a base de séries,
a `1` do exemplo). O **título e o ano do `@` devem ser idênticos** aos de
`series-<LETRA>.txt`.

### 5.5 `busca.txt` (busca no acervo inteiro)

Uma linha por título, **TAB**: `título`⇥`f` ou `s`⇥`letra`[⇥`ano`]

```
A Casa de Exemplo (2026)⇥f⇥A⇥2026
A Série de Exemplo⇥s⇥A⇥2025
```

`f` filme, `s` série. Sem este arquivo a busca geral não acha nada (a navegação por
letra continua funcionando).

### 5.6 `destaques.txt` (fileiras da tela inicial)

```
capa: https://image.tmdb.org/t/p/w342
fila⇥Em alta
f⇥A Casa de Exemplo (2026)⇥A⇥2026⇥/caminho-do-poster.jpg
s⇥A Série de Exemplo⇥A⇥2025⇥/outro-poster.jpg
fila⇥Para a família
f⇥Filme de Exemplo (2024)⇥F⇥2024⇥https://example.com/capas/filme.jpg
```

- `capa:` — endereço-base das capas.
- `fila⇥Nome` — abre uma fileira.
- Itens: `tipo`⇥`título`⇥`letra`⇥`ano`⇥`capa`[⇥`trailer`].
  - `tipo`: `f` filme, `s` série, `a` anime, `d` dorama.
  - `capa`: caminho começando em `/` (junta com `capa:`) **ou** endereço completo.
  - Para séries, o título é o **nome sem o ano**; o ano vai na coluna própria.

### 5.7 Arquivos opcionais de enriquecimento

Todos com colunas por **TAB**; linhas `#` são comentário.

| Arquivo | Colunas |
|---|---|
| `fichas.txt` | `tipo` `título` `id TMDB` `capa` `gêneros separados por vírgula` (linha `capa:` define a base) |
| `generos.txt` | `tipo` `título` `gêneros separados por vírgula` |
| `detalhes.txt` | `tipo` `título` `ano` `nota 0–10` `classificação (L/10/12/14/16/18)` `popularidade` |
| `marcas.txt` | `base:resto` `qualidade` (`4k`, `fhd`, `hd`, `sd`) — as fontes 4K passam à frente |

Sem eles o app funciona; só não oferece filtros de gênero, ano, idade e nota.

### 5.8 Animes e doramas

Há dois jeitos de um título aparecer nas abas **Animes** e **Doramas**, e eles se somam:

1. **Arquivo próprio** (este item): `redeflix/links-animes.txt` e
   `redeflix/links-doramas.txt`. Não precisam estar no `indice.txt`, nas letras nem no
   `busca.txt`: o arquivo traz tudo.
2. **Marcando um título do acervo** no `categorias.txt` (item 5.9).

O arquivo próprio junta, num único arquivo, o que o acervo normal separa em dois
(`series-<LETRA>.txt` e os pedaços). Cada série começa com um cabeçalho e segue com
um episódio por linha:

```
@Anime de Exemplo⇥2024⇥99
1⇥1⇥dub⇥1:9101
1⇥1⇥leg⇥1:9102
1⇥2⇥dub⇥1:9103,https://example.com/espelho/anime-s01e02.mp4
@Dorama de Exemplo⇥2025⇥4242
1⇥1⇥leg⇥https://example.com/doramas/exemplo/1-1.mp4
```

| Linha | Campos (TAB) |
|---|---|
| Cabeçalho | `@título`⇥`ano`⇥`id TMDB` — o id (pode ficar vazio) busca capa e sinopse |
| Episódio | `temporada`⇥`episódio`⇥`versão`⇥`fontes` — igual ao item 5.4 |

- As fontes `base:resto` usam as bases do `indice.txt`. O resto pode ter `/`
  (`1:9101/1/2`); sem ponto no fim, ganha `.mp4`.
- Série sem nenhum episódio com fonte válida não aparece.
- Os apps baixam esses dois arquivos **inteiros** ao abrir a aba; mantenha-os abaixo
  de uns 20 MB.

### 5.9 `categorias.txt` (Novelas, Kids, Animes e Doramas)

Diz em que aba especial um título **do acervo** (os das letras) também aparece.
Título fora do arquivo é filme ou série comum.

```
# tipo⇥título⇥categorias
f⇥Filme de Exemplo (2024)⇥kids
s⇥A Série de Exemplo⇥novela
s⇥Outra Série⇥anime,kids
```

| Coluna | O que é |
|---|---|
| tipo | `f` filme, `s` série |
| título | **Igual** ao das letras: filme com o ano entre parênteses, se tiver; série sem o ano |
| categorias | Uma ou mais, separadas por vírgula: `novela`, `kids`, `anime`, `dorama` |

- A aba **Novelas** só existe por este arquivo: marque com `novela` as novelas do
  seu acervo (normalmente séries).
- **Kids** junta filmes e séries; animes e doramas daqui somam-se aos do item 5.8.
- O título continua na aba Filmes ou Séries também.

### 5.10 `novelinhas.txt` (minisséries em pé)

Novelinhas são minisséries **verticais** (vídeo em pé, 720×1280) de episódios curtos,
de 1 a 3 minutos. Ficam numa aba própria e tocam em tela cheia, um episódio atrás
do outro.

```
base: https://example.com/novelinhas/
# id⇥título⇥pasta⇥episódios⇥áudio⇥capa⇥gêneros⇥sinopse
1⇥A Herdeira de Exemplo⇥2⇥76⇥dub⇥https://example.com/novelinhas/2/poster.jpg⇥Romance,Drama⇥Uma herdeira…
2⇥O Segredo do CEO⇥3⇥85⇥leg⇥https://example.com/novelinhas/3/poster.jpg⇥Romance⇥Um CEO…
```

| Coluna | O que é |
|---|---|
| `base:` | Endereço-base dos vídeos (termina com `/`) |
| id | Número único da novelinha (guarda o progresso e os favoritos) |
| título | Nome exibido |
| pasta | Subpasta dos vídeos dela |
| episódios | Quantos episódios ela tem |
| áudio | `dub` (dublada) ou `leg` (legendada) |
| capa | Pôster vertical (endereço completo) |
| gêneros | Separados por vírgula (opcional) |
| sinopse | Texto curto (opcional) |

**Endereço de cada episódio:** `base` + `pasta` + `/episode-` + número com **três
dígitos** + `.mp4`. Com o exemplo acima, o episódio 7 da primeira é
`https://example.com/novelinhas/2/episode-007.mp4`. Os episódios precisam seguir esse
nome; não há fonte por episódio.

### 5.11 `colecoes.txt` (Marvel, DC, Pixar, Netflix, temas)

Alimenta o filtro **Coleção** do On Demand e as fileiras de coleções no fim da tela.
Primeiro vêm as coleções, depois os títulos de cada uma:

```
# filtro⇥id⇥grupo⇥rótulo
filtro⇥marvel⇥Franquias⇥Marvel
filtro⇥pixar⇥Estúdios e canais⇥Pixar
filtro⇥natal⇥Temas⇥Natal
# tipo⇥título⇥ids das coleções
f⇥Filme de Exemplo (2024)⇥marvel,natal
s⇥A Série de Exemplo⇥pixar
```

| Linha | Campos (TAB) |
|---|---|
| `filtro` | `id` (letras minúsculas, sem espaço) ⇥ `grupo` ⇥ `rótulo` exibido. A ordem das linhas é a ordem no menu |
| título | `f` ou `s` ⇥ título **igual** ao das letras ⇥ ids separados por vírgula |

- **Grupos** usados pelos apps: `Franquias`, `Estúdios e canais` e `Temas` (viram as
  seções do menu). Um grupo diferente aparece, mas fora dessas seções.
- Coleção com poucos títulos (menos de 4) fica estranha no menu: prefira não publicar.

### 5.12 Roku: a pasta `roku/`

O Roku tem pouca memória e não consegue baixar o `fichas.txt` nem o `busca.txt`
inteiros. Por isso a grade, a busca e os filtros dele vêm de arquivos pequenos numa
subpasta `roku/` do endereço de filmes. **Para tocar**, ele usa os arquivos normais
(`indice.txt`, `filmes-<LETRA>.txt`, `series-…`, `redeflix/links-…`). Sem a pasta
`roku/`, o On Demand do Roku fica vazio (os canais funcionam).

**Categorias** da pasta: `filmes`, `series`, `animes`, `doramas`, `novelas`, `kids`.
**Letra no nome do arquivo:** `A`–`Z`; a letra `#` vira **`0`** (`filmes-0-1.txt`).

| Arquivo | Conteúdo (TAB entre campos) |
|---|---|
| `roku/indice.txt` | Linha `capa: <base das capas>`, depois `categoria⇥letra⇥páginas⇥quantidade` (letra `#` escrita como `#`) |
| `roku/<categoria>-<letra>-<página>.txt` | Até **50** títulos: `título⇥ano⇥pôster`. Em `novelas` e `kids`, uma 4ª coluna `f` ou `s`. Páginas começam em `1` |
| `roku/busca-<inicial>.txt` | Um arquivo por inicial de **cada palavra** do título (`a`–`z`, `0`–`9`): `chave⇥título⇥categoria⇥letra⇥ano⇥pôster` |
| `roku/filtros-<categoria>.txt` | Os filtros do On Demand (abaixo) |
| `roku/novelinhas.txt` | Igual ao `novelinhas.txt`, só até a coluna da capa |

```
# roku/indice.txt
capa: https://image.tmdb.org/t/p/w185
filmes⇥#⇥1⇥2
filmes⇥A⇥1⇥2
series⇥A⇥1⇥1

# roku/filmes-A-1.txt
A Casa de Exemplo (2026)⇥2026⇥/caminho-do-poster.jpg
Aventura de Exemplo⇥⇥/outro-poster.jpg
```

- **Título** exatamente como nas letras (filme com `(ano)`; série sem). É por ele que
  o Roku acha as fontes.
- **Pôster**: caminho começando em `/` (junta com `capa:`) ou endereço completo. Só
  entra na grade título com pôster.
- **Busca**: `chave` = título normalizado (minúsculas, sem acento, só letras e números
  separados por espaço). O título entra no arquivo de cada palavra, menos artigos e
  preposições (`a o as os de da do das dos e em no na um uma the of and to in on`):
  "A Casa de Exemplo" vai em `busca-c.txt` e `busca-e.txt`.

`roku/filtros-<categoria>.txt`:

```
generos: Ação,Comédia,Drama,Terror
colecoes: Franquias|Marvel,Temas|Natal
A Casa de Exemplo (2026)⇥2026⇥/caminho-do-poster.jpg⇥3⇥16⇥7.4⇥120⇥0,1
Aventura de Exemplo⇥⇥/outro-poster.jpg⇥0,1⇥L⇥⇥35⇥
```

| Coluna | O que é |
|---|---|
| `generos:` | Nomes dos gêneros; as linhas usam o **número** (posição, a partir de 0) |
| `colecoes:` | Grupo e rótulo de cada coleção (separados por barra vertical, como no exemplo), na ordem dos números (opcional) |
| 1–3 | título, ano, pôster (como nas páginas) |
| 4 | Números dos gêneros, separados por vírgula |
| 5 | Classificação: `L`, `10`, `12`, `14`, `16`, `18` ou vazio |
| 6 | Nota 0–10 (ponto decimal) ou vazio |
| 7 | Popularidade (número; maior = mais popular) |
| 8 | Números das coleções, separados por vírgula (opcional) |

---

## 6. Referência rápida

```
canais/                         filmes/
├── catalogo.txt   (obrigatório)├── indice.txt          (obrigatório)
├── radios.txt                  ├── filmes-A.txt … filmes-Z.txt, filmes-#.txt
├── guia.txt                    ├── series-A.txt …      (se houver séries)
├── epg.json                    ├── series-A-0.txt …    (episódios)
├── epg-leve.json               ├── busca.txt, destaques.txt
├── canais.txt     (M3U)        ├── fichas.txt, generos.txt, detalhes.txt, marcas.txt
└── restritos.txt               ├── categorias.txt      (novelas, kids, animes, doramas)
                                ├── colecoes.txt        (Marvel, DC, Pixar, temas)
                                ├── novelinhas.txt
                                ├── redeflix/links-animes.txt, links-doramas.txt
                                └── roku/               (indice, páginas, busca, filtros, novelinhas)
```

| Quero… | Faça |
|---|---|
| Só testar | Publique `catalogo.txt` com um canal e informe o endereço em *Ajustes → Listas* |
| Uma reserva automática | Acrescente outro `fonte:` abaixo do canal |
| Canal que exige cabeçalho | `referer:` / `agente:` logo abaixo da `fonte:` |
| Canal protegido (DASH) | `fonte:` com `.mpd` + `chave:` `KID:CHAVE` |
| Dublado e legendado do mesmo filme | Duas colunas na mesma linha: `dub=…` e `leg=…` |
| Trocar um servidor inteiro | Troque a linha `base:` no `indice.txt`: todos os filmes que usam aquele número passam a apontar para o novo |
| Aba Novelas | Marque as novelas com `novela` no `categorias.txt` |
| Aba Animes ou Doramas | `redeflix/links-animes.txt` / `links-doramas.txt`, ou `anime`/`dorama` no `categorias.txt` |
| Guia de programação | `guia.txt` ligando cada canal a uma chave + `epg.json` com a grade |
| Filtro Marvel, DC… | `colecoes.txt` |
| Funcionar no Roku | Gere a pasta `roku/` a partir das letras e do `fichas.txt` |

## 7. Validar antes de usar

O repositório traz um validador que lê a sua lista (de uma pasta do computador ou do
endereço já publicado) e aponta cada problema com o arquivo e a linha:

```bash
python3 scripts/validar_formato_saimo.py canais docs/exemplos/canais
python3 scripts/validar_formato_saimo.py filmes docs/exemplos/filmes
python3 scripts/validar_formato_saimo.py tudo https://seu-site/canais/ https://seu-site/filmes/
```

Ele confere codificação, formato de cada linha, bases do índice, arquivos por letra,
pedaços de série, correspondência de título e ano, o guia (`epg.json`/`epg-leve.json`),
animes e doramas, `categorias.txt`, `colecoes.txt`, `novelinhas.txt`, a pasta `roku/`
e (em endereços web) o CORS. Termina
com código `0` quando não há **erro**; **avisos** não reprovam, mas valem uma olhada.
Só precisa do Python 3, sem instalar nada.

## 8. Erros comuns

| Sintoma no app | Causa provável |
|---|---|
| Nada aparece | Endereço sem `https://`, ou sem `catalogo.txt`/`indice.txt` na pasta; o app mostra vazio em vez de erro |
| Funciona no Mac e não no site/Samsung/LG | Falta `Access-Control-Allow-Origin: *` |
| Canal some | Não tem `fonte:` (é ignorado) ou a `fonte:` não é `http(s)` completa |
| `referer:`/`chave:` não valem | Vieram **antes** da `fonte:` (pertencem à fonte de cima) |
| Filme abre em tela preta | Número de base inexistente, ou base sem `/` no fim, ou `indice.txt` desatualizado em relação às fatias |
| Série abre vazia | Título/ano do `@` diferente do de `series-<LETRA>.txt`, ou pedaço inexistente |
| Filme não aparece na busca | Falta em `busca.txt`, ou está na letra errada |
| Rádios não atualizam | Menos de 10 rádios válidas no arquivo |
| Canal sem programação no guia | O `guia.txt` não liga o nome normalizado do canal a uma chave, ou a chave não está no `epg.json` |
| Guia com horário errado | Horários do `epg.json` em horário de Brasília em vez de UTC (segundos desde 1970) |
| Aba Novelas vazia | Falta `categorias.txt`, ou o título nele difere do das letras |
| Novelinha não toca | Vídeos fora do padrão `pasta/episode-NNN.mp4` (três dígitos) |
| Filtro Coleção não aparece | Falta `colecoes.txt` (o filtro só aparece quando ele existe) |
| On Demand vazio só no Roku | Falta a pasta `roku/` (ao menos `roku/indice.txt` e as páginas) |
| Acentos quebrados | O arquivo não está em UTF-8 |
| Mudei e nada mudou | Cache (no Mac: filmes até 3 h, destaques 15 min). Feche e abra o app; se persistir, use a opção de limpar cache dos Ajustes |

Dúvidas ou um caso que o formato não cobre? Abra uma *issue* em
<https://github.com/SaimoTV/SaimoPlayer/issues>.
