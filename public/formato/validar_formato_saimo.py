#!/usr/bin/env python3
"""Confere uma lista no formato Saimo antes de colocar o endereço no app.

Uso:
    python3 scripts/validar_formato_saimo.py canais  <pasta-ou-endereço>
    python3 scripts/validar_formato_saimo.py filmes  <pasta-ou-endereço>
    python3 scripts/validar_formato_saimo.py tudo    <pasta-canais> <pasta-filmes>

O alvo pode ser uma pasta do computador ou o endereço publicado
(https://seu-site.pages.dev/). Só usa a biblioteca padrão do Python 3.

Sai com código 0 quando não há ERRO (avisos não reprovam) e 1 quando há.
O formato está descrito em docs/formato-saimo.md.
"""
import os
import re
import sys
import urllib.error
import urllib.request

CATEGORIAS = {
    "TV Aberta", "Filmes e Séries", "Esportes", "Notícias", "Infantil",
    "Documentários", "Pluto TV", "24 Horas", "Variedades", "Músicas", "Adulto",
}
LETRAS = set("ABCDEFGHIJKLMNOPQRSTUVWXYZ#")
VERSOES = {"dub", "leg"}

erros: list[str] = []
avisos: list[str] = []


def erro(arq: str, linha: int | None, msg: str) -> None:
    erros.append(f"ERRO   {arq}{':' + str(linha) if linha else ''}  {msg}")


def aviso(arq: str, linha: int | None, msg: str) -> None:
    avisos.append(f"aviso  {arq}{':' + str(linha) if linha else ''}  {msg}")


class Fonte:
    """Lê arquivos de uma pasta ou de um endereço, do mesmo jeito."""

    def __init__(self, alvo: str):
        self.web = alvo.startswith(("http://", "https://"))
        self.alvo = alvo if not self.web or alvo.endswith("/") else alvo + "/"
        if self.web and not alvo.endswith("/"):
            aviso("endereço", None, "o endereço deve terminar com / (o app só acrescenta o nome do arquivo)")

    def ler(self, nome: str) -> str | None:
        try:
            if self.web:
                req = urllib.request.Request(
                    self.alvo + nome.replace("#", "%23"),
                    headers={"User-Agent": "validador-formato-saimo"})
                with urllib.request.urlopen(req, timeout=25) as r:
                    cors = r.headers.get("Access-Control-Allow-Origin")
                    if cors not in ("*",) and not getattr(self, "_avisou_cors", False):
                        self._avisou_cors = True
                        aviso(nome, None, "sem 'Access-Control-Allow-Origin: *': o site e as TVs Samsung/LG "
                                          "não vão conseguir ler (apps nativos leem normalmente)")
                    dados = r.read()
            else:
                with open(os.path.join(self.alvo, nome), "rb") as f:
                    dados = f.read()
        except (urllib.error.URLError, FileNotFoundError, OSError, ValueError):
            return None
        try:
            texto = dados.decode("utf-8")
        except UnicodeDecodeError:
            erro(nome, None, "o arquivo não está em UTF-8")
            texto = dados.decode("utf-8", "replace")
        if texto.startswith("﻿"):
            aviso(nome, None, "tem BOM no início; salve como UTF-8 sem BOM")
        if "\r" in texto:
            aviso(nome, None, "tem quebra de linha do Windows (CRLF); prefira LF")
        return texto


def linhas(texto: str):
    for i, bruta in enumerate(texto.split("\n"), 1):
        yield i, bruta.rstrip("\r")


def url_ok(valor: str) -> bool:
    return bool(re.match(r"^https?://[^\s]+$", valor))


# ---------------------------------------------------------------- canais

def validar_catalogo(src: Fonte, nome: str = "catalogo.txt", obrigatorio: bool = True) -> int:
    texto = src.ler(nome)
    if texto is None:
        if obrigatorio:
            erro(nome, None, "não encontrado")
        return 0
    if texto.lstrip().startswith("#EXTM3U"):
        aviso(nome, None, "é M3U: o Mac e o site leem, mas o Roku só lê o formato 'chave: valor'. "
                          "Para funcionar em todos os apps, use o formato Saimo")
        return texto.count("#EXTINF")
    canais = 0
    nomes: set[str] = set()
    atual = None
    fontes = 0
    ultima_fonte = False

    def fechar(l: int):
        if atual is not None and fontes == 0:
            erro(nome, l, f"o canal '{atual}' não tem nenhuma 'fonte:' e será ignorado")

    for i, l in linhas(texto):
        t = l.strip()
        if not t or t.startswith("#"):
            continue
        if ":" not in t:
            aviso(nome, i, "linha sem 'chave: valor' é ignorada")
            continue
        chave, _, valor = t.partition(":")
        chave, valor = chave.strip().lower(), valor.strip()
        if not valor:
            continue
        if chave == "canal":
            fechar(i)
            atual, fontes, ultima_fonte = valor, 0, False
            canais += 1
            if valor.lower() in nomes:
                aviso(nome, i, f"canal repetido: '{valor}' (junte as fontes em um só)")
            nomes.add(valor.lower())
        elif atual is None:
            erro(nome, i, f"'{chave}:' antes de qualquer 'canal:'")
        elif chave == "logo":
            if not url_ok(valor):
                aviso(nome, i, "logo não é um endereço http(s)")
        elif chave == "categoria":
            if valor not in CATEGORIAS:
                aviso(nome, i, f"categoria '{valor}' não é uma das padrão (vira seção própria no Roku "
                               "e cai na regra do nome nos demais)")
        elif chave == "fonte":
            fontes += 1
            ultima_fonte = True
            if not url_ok(valor):
                erro(nome, i, "fonte precisa ser um endereço http(s) completo")
        elif chave in ("referer", "agente", "chave", "nome", "qualidade"):
            if not ultima_fonte:
                erro(nome, i, f"'{chave}:' precisa vir depois de uma 'fonte:'")
            if chave == "chave" and not re.match(r"^[0-9a-fA-F]{32}:[0-9a-fA-F]{32}$", valor):
                aviso(nome, i, "chave ClearKey deve ser KID:CHAVE, 32 hexadecimais cada")
        else:
            aviso(nome, i, f"chave desconhecida '{chave}' é ignorada")
    fechar(0)
    if canais == 0:
        erro(nome, None, "nenhum canal encontrado")
    return canais


def validar_radios(src: Fonte) -> None:
    texto = src.ler("radios.txt")
    if texto is None:
        aviso("radios.txt", None, "não encontrado (opcional: sem ele a aba Rádios fica vazia)")
        return
    vistos, boas = set(), 0
    for i, l in linhas(texto):
        if not l.strip():
            continue
        p = [x.strip() for x in l.split("|")]
        if len(p) < 2 or not p[0] or not p[1].startswith("http"):
            erro("radios.txt", i, "esperado: nome|endereço[|logo], com endereço começando em http")
            continue
        if p[0] in vistos:
            aviso("radios.txt", i, f"nome repetido '{p[0]}' (o app guarda só a primeira)")
        vistos.add(p[0])
        boas += 1
    if 0 < boas < 10:
        aviso("radios.txt", None, f"só {boas} rádios válidas: os apps ignoram a lista inteira se vierem "
                                  "menos de 10 (o Mac a trata como incompleta)")


def validar_guia(src: Fonte) -> None:
    texto = src.ler("guia.txt")
    if texto is None:
        return
    for i, l in linhas(texto):
        if not l.strip() or l.startswith("#"):
            continue
        c = l.split("\t")
        if len(c) < 3 or c[0] not in ("meuguia", "guiadetv", "alias", "feed", "pluto"):
            erro("guia.txt", i, "esperado: tipo<TAB>nome<TAB>valor (tipos: meuguia, guiadetv, alias, feed, pluto)")


def validar_canais(src: Fonte) -> None:
    n = validar_catalogo(src)
    validar_catalogo(src, "canais.txt", obrigatorio=False)
    validar_catalogo(src, "restritos.txt", obrigatorio=False)
    validar_radios(src)
    validar_guia(src)
    validar_epg(src, "epg.json", com_extra=True)
    validar_epg(src, "epg-leve.json", com_extra=False)
    print(f"canais: {n} canal(is) no catalogo.txt")


def validar_epg(src: Fonte, nome: str, com_extra: bool) -> None:
    import json
    texto = src.ler(nome)
    if texto is None:
        return
    try:
        raiz = json.loads(texto)
    except ValueError as e:
        erro(nome, None, f"JSON inválido: {e}")
        return
    if not isinstance(raiz, dict) or not isinstance(raiz.get("g"), dict) or not isinstance(raiz.get("m"), dict):
        erro(nome, None, "esperado um objeto com \"g\" e \"m\" (mesmo vazios)")
        return
    for grupo in ("g", "m"):
        for chave, programas in raiz[grupo].items():
            if not isinstance(programas, list):
                erro(nome, None, f"{grupo}.{chave}: esperada uma lista de programas")
                continue
            anterior = 0
            for p in programas:
                ok = (isinstance(p, list) and len(p) >= 3 and isinstance(p[0], (int, float))
                      and isinstance(p[1], (int, float)) and isinstance(p[2], str))
                if not ok:
                    erro(nome, None, f"{grupo}.{chave}: programa deve ser [início, fim, \"título\"{', \"extra\"' if com_extra else ''}]")
                    break
                if p[0] > 1e11:
                    erro(nome, None, f"{grupo}.{chave}: horário em milissegundos; use segundos desde 1970 (UTC)")
                    break
                if p[1] <= p[0]:
                    erro(nome, None, f"{grupo}.{chave}: programa '{p[2][:30]}' termina antes de começar")
                if p[0] < anterior:
                    aviso(nome, None, f"{grupo}.{chave}: programas fora de ordem de início")
                anterior = p[0]


# ---------------------------------------------------------------- filmes

def letra_do(titulo: str) -> str:
    import unicodedata
    t = unicodedata.normalize("NFKD", titulo).encode("ascii", "ignore").decode().strip()[:1].upper()
    return t if "A" <= t <= "Z" else "#"


def fonte_vod_ok(valor: str, nbases: int) -> bool:
    if valor.startswith("http"):
        return url_ok(valor)
    m = re.match(r"^(\d+):(.+)$", valor)
    return bool(m) and int(m.group(1)) < nbases


def validar_episodios(arq: str, texto: str, nbases: int, titulo: str | None = None) -> int:
    n = 0
    for i, l in linhas(texto):
        if not l.strip() or l.startswith("@"):
            continue
        c = l.split("\t")
        if len(c) < 4:
            erro(arq, i, "episódio: esperado temporada<TAB>episódio<TAB>versão<TAB>fontes")
            continue
        if not (c[0].isdigit() and c[1].isdigit()):
            erro(arq, i, "temporada e episódio devem ser números")
        if c[2] not in VERSOES:
            aviso(arq, i, f"versão '{c[2]}' (use dub ou leg)")
        for f in c[3].split(","):
            if not fonte_vod_ok(f.strip(), nbases):
                erro(arq, i, f"fonte inválida (base fora do índice ou endereço incompleto): {f.strip()[:60]}")
        n += 1
    return n


def validar_filmes(src: Fonte) -> None:
    ind = src.ler("indice.txt")
    if ind is None:
        erro("indice.txt", None, "não encontrado: é o arquivo que dá sentido aos outros")
        return
    bases: list[str] = []
    gavetas: dict[str, tuple[int, int, int]] = {}
    for i, l in linhas(ind):
        if not l.strip() or (l.startswith("#") and not l.startswith("#\t")):
            continue
        if l.startswith("base:"):
            p = l[5:].strip().split(" ", 1)
            if len(p) != 2 or not p[0].isdigit() or not url_ok(p[1]):
                erro("indice.txt", i, "esperado: base: N endereço-completo")
                continue
            if int(p[0]) != len(bases):
                erro("indice.txt", i, f"as bases devem ser numeradas em sequência a partir de 0 (veio {p[0]})")
            if not p[1].endswith("/"):
                aviso("indice.txt", i, "base sem / no fim: o app cola o resto direto nela")
            bases.append(p[1])
            continue
        c = l.split("\t")
        if len(c) < 3 or c[0] not in LETRAS or not (c[1].isdigit() and c[2].isdigit()):
            erro("indice.txt", i, "esperado: letra<TAB>filmes<TAB>séries[<TAB>reservados]")
            continue
        gavetas[c[0]] = (int(c[1]), int(c[2]), int(c[3]) if len(c) > 3 and c[3].isdigit() else 0)
    if not gavetas:
        erro("indice.txt", None, "nenhuma linha de letra encontrada")
    total_f = total_s = 0
    titulos: set[tuple[str, str]] = set()
    for letra, (nf, ns, _) in sorted(gavetas.items()):
        if nf:
            arq = f"filmes-{letra}.txt"
            t = src.ler(arq)
            if t is None:
                erro(arq, None, f"o índice anuncia {nf} filme(s) nesta letra, mas o arquivo não existe")
            else:
                achados = 0
                for i, l in linhas(t):
                    if not l.strip():
                        continue
                    c = l.split("\t")
                    if len(c) < 2 or not c[0].strip():
                        erro(arq, i, "esperado: título<TAB>versão=fontes[<TAB>versão=fontes]")
                        continue
                    if letra_do(c[0]) != letra:
                        aviso(arq, i, f"'{c[0][:40]}' começa com {letra_do(c[0])}, não {letra}")
                    ok = False
                    for parte in c[1:]:
                        if "=" not in parte:
                            erro(arq, i, "fonte sem 'versão=' (ex.: dub=0:1001)")
                            continue
                        v, _, lista = parte.partition("=")
                        if v not in VERSOES:
                            aviso(arq, i, f"versão '{v}' (use dub ou leg)")
                        for f in lista.split(","):
                            if fonte_vod_ok(f.strip(), len(bases)):
                                ok = True
                            else:
                                erro(arq, i, f"fonte inválida (base fora do índice ou endereço incompleto): {f.strip()[:60]}")
                    if ok:
                        achados += 1
                        titulos.add(("f", c[0]))
                if achados != nf:
                    aviso(arq, None, f"o índice diz {nf} filme(s), o arquivo tem {achados}")
                total_f += achados
        if ns:
            arq = f"series-{letra}.txt"
            t = src.ler(arq)
            if t is None:
                erro(arq, None, f"o índice anuncia {ns} série(s) nesta letra, mas o arquivo não existe")
                continue
            pedacos: dict[int, list[tuple[str, str, int]]] = {}
            for i, l in linhas(t):
                if not l.strip():
                    continue
                c = l.split("\t")
                if len(c) < 4 or not (c[2].isdigit() and c[3].isdigit()):
                    erro(arq, i, "esperado: título<TAB>ano<TAB>pedaço<TAB>nº de episódios")
                    continue
                pedacos.setdefault(int(c[2]), []).append((c[0], c[1], int(c[3])))
                titulos.add(("s", c[0]))
            total_s += sum(len(v) for v in pedacos.values())
            for p, series in sorted(pedacos.items()):
                parq = f"series-{letra}-{p}.txt"
                tp = src.ler(parq)
                if tp is None:
                    erro(parq, None, "pedaço citado em " + arq + " não existe")
                    continue
                cabecalhos = {}
                for i, l in linhas(tp):
                    if l.startswith("@"):
                        h = l[1:].split("\t")
                        cabecalhos[(h[0], h[1] if len(h) > 1 else "")] = i
                for tit, ano, _ in series:
                    if (tit, ano) not in cabecalhos:
                        erro(parq, None, f"falta o bloco '@{tit}' (ano '{ano}'): título e ano devem ser idênticos aos de {arq}")
                validar_episodios(parq, tp, len(bases))
    # opcionais
    for nome, minimo in (("busca.txt", 3), ("destaques.txt", 5), ("fichas.txt", 5), ("detalhes.txt", 6)):
        t = src.ler(nome)
        if t is None:
            aviso(nome, None, "não encontrado (opcional)")
            continue
        for i, l in linhas(t):
            if not l.strip() or l.startswith("#") or l.startswith("capa:") or l.startswith("fila\t"):
                continue
            if len(l.split("\t")) < minimo:
                erro(nome, i, f"esperadas pelo menos {minimo} colunas separadas por TAB")
    for tipo in ("animes", "doramas"):
        arq = f"redeflix/links-{tipo}.txt"
        t = src.ler(arq)
        if t is None:
            continue
        for i, l in linhas(t):
            if l.startswith("@") and not l[1:].split("\t")[0].strip():
                erro(arq, i, "cabeçalho sem título: esperado @título<TAB>ano<TAB>id TMDB")
        validar_episodios(arq, t, len(bases))
    validar_categorias(src, titulos)
    validar_colecoes(src, titulos)
    validar_novelinhas(src, "novelinhas.txt", 6)
    validar_roku(src)
    print(f"filmes: {len(bases)} base(s), {len(gavetas)} letra(s), {total_f} filme(s), {total_s} série(s)")


def _titulo_conhecido(arq: str, i: int, tipo: str, titulo: str, titulos: set) -> None:
    if titulos and (tipo, titulo) not in titulos:
        aviso(arq, i, f"'{titulo[:40]}' ({tipo}) não está nas letras: o título deve ser idêntico")


def validar_categorias(src: Fonte, titulos: set) -> None:
    arq = "categorias.txt"
    t = src.ler(arq)
    if t is None:
        aviso(arq, None, "não encontrado (opcional): sem ele não há aba Novelas nem Kids")
        return
    validas = {"novela", "kids", "anime", "dorama"}
    for i, l in linhas(t):
        if not l.strip() or l.startswith("#"):
            continue
        c = l.split("\t")
        if len(c) < 3 or c[0] not in ("f", "s"):
            erro(arq, i, "esperado: f|s<TAB>título<TAB>categorias")
            continue
        for cat in c[2].split(","):
            if cat.strip() not in validas:
                erro(arq, i, f"categoria '{cat.strip()}' (use novela, kids, anime ou dorama)")
        _titulo_conhecido(arq, i, c[0], c[1], titulos)


def validar_colecoes(src: Fonte, titulos: set) -> None:
    arq = "colecoes.txt"
    t = src.ler(arq)
    if t is None:
        return
    ids: set[str] = set()
    usados: dict[str, int] = {}
    for i, l in linhas(t):
        if not l.strip() or l.startswith("#"):
            continue
        c = l.split("\t")
        if c[0] == "filtro":
            if len(c) < 4 or not re.match(r"^[a-z0-9]+$", c[1]):
                erro(arq, i, "esperado: filtro<TAB>id (minúsculas e números)<TAB>grupo<TAB>rótulo")
                continue
            if c[2] not in ("Franquias", "Estúdios e canais", "Temas"):
                aviso(arq, i, f"grupo '{c[2]}' (os apps separam em Franquias, Estúdios e canais, Temas)")
            ids.add(c[1])
            continue
        if len(c) < 3 or c[0] not in ("f", "s"):
            erro(arq, i, "esperado: f|s<TAB>título<TAB>ids")
            continue
        for x in c[2].split(","):
            x = x.strip()
            if x not in ids:
                erro(arq, i, f"coleção '{x}' sem linha 'filtro' antes")
            usados[x] = usados.get(x, 0) + 1
        _titulo_conhecido(arq, i, c[0], c[1], titulos)
    for x in sorted(ids):
        if usados.get(x, 0) < 4:
            aviso(arq, None, f"coleção '{x}' tem {usados.get(x, 0)} título(s); prefira 4 ou mais (item 5.11)")


def validar_novelinhas(src: Fonte, arq: str, minimo: int) -> None:
    t = src.ler(arq)
    if t is None:
        return
    base = None
    for i, l in linhas(t):
        if not l.strip() or l.startswith("#"):
            continue
        if l.startswith("base:"):
            base = l[5:].strip()
            if not url_ok(base) or not base.endswith("/"):
                erro(arq, i, "base: endereço completo terminado em /")
            continue
        c = l.split("\t")
        if len(c) < minimo or not c[0].isdigit() or not c[3].isdigit():
            erro(arq, i, "esperado: id<TAB>título<TAB>pasta<TAB>episódios<TAB>dub|leg<TAB>capa[<TAB>gêneros<TAB>sinopse]")
            continue
        if c[4] not in VERSOES:
            aviso(arq, i, f"áudio '{c[4]}' (use dub ou leg)")
        if not url_ok(c[5]):
            erro(arq, i, "capa: endereço completo")
    if base is None:
        erro(arq, None, "falta a linha 'base: <endereço>'")


def validar_roku(src: Fonte) -> None:
    ind = src.ler("roku/indice.txt")
    if ind is None:
        aviso("roku/indice.txt", None, "não encontrado: o On Demand fica vazio no Roku (item 5.12)")
        return
    categorias = {"filmes", "series", "animes", "doramas", "novelas", "kids"}
    for i, l in linhas(ind):
        if not l.strip() or l.startswith("# ") or l.startswith("capa:"):
            continue
        c = l.split("\t")
        if len(c) < 4 or c[0] not in categorias or c[1] not in LETRAS or not c[2].isdigit():
            erro("roku/indice.txt", i, "esperado: categoria<TAB>letra<TAB>páginas<TAB>quantidade")
            continue
        letra = "0" if c[1] == "#" else c[1]
        for pag in range(1, int(c[2]) + 1):
            arq = f"roku/{c[0]}-{letra}-{pag}.txt"
            t = src.ler(arq)
            if t is None:
                erro(arq, None, "página anunciada em roku/indice.txt não existe")
                continue
            minimo = 4 if c[0] in ("novelas", "kids") else 3
            for j, lp in linhas(t):
                if not lp.strip():
                    continue
                cp = lp.split("\t")
                if len(cp) < minimo or not cp[0].strip() or not cp[2].strip():
                    erro(arq, j, "esperado: título<TAB>ano<TAB>pôster" + ("<TAB>f|s" if minimo == 4 else ""))
    for cat in sorted(categorias):
        arq = f"roku/filtros-{cat}.txt"
        t = src.ler(arq)
        if t is None:
            continue
        ngen = ncol = 0
        for i, l in linhas(t):
            if not l.strip():
                continue
            if l.startswith("generos:"):
                ngen = len(l[8:].split(","))
                continue
            if l.startswith("colecoes:"):
                ncol = len(l[9:].split(","))
                continue
            c = l.split("\t")
            if len(c) < 7:
                erro(arq, i, "esperado: título<TAB>ano<TAB>pôster<TAB>gêneros<TAB>idade<TAB>nota<TAB>popularidade[<TAB>coleções]")
                continue
            for g in filter(None, c[3].split(",")):
                if not g.isdigit() or int(g) >= ngen:
                    erro(arq, i, f"gênero '{g}' fora da linha generos:")
            if len(c) > 7:
                for x in filter(None, c[7].split(",")):
                    if not x.isdigit() or int(x) >= ncol:
                        erro(arq, i, f"coleção '{x}' fora da linha colecoes:")
    validar_novelinhas(src, "roku/novelinhas.txt", 6)


def main() -> int:
    a = sys.argv[1:]
    if len(a) == 2 and a[0] == "canais":
        validar_canais(Fonte(a[1]))
    elif len(a) == 2 and a[0] == "filmes":
        validar_filmes(Fonte(a[1]))
    elif len(a) == 3 and a[0] == "tudo":
        validar_canais(Fonte(a[1]))
        validar_filmes(Fonte(a[2]))
    else:
        print(__doc__)
        return 2
    for m in avisos + erros:
        print(m)
    print(f"\n{len(erros)} erro(s), {len(avisos)} aviso(s)")
    return 1 if erros else 0


if __name__ == "__main__":
    sys.exit(main())
