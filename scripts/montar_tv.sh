#!/bin/bash
#
# Monta os pacotes nativos do Saimo TV para Samsung (Tizen) e LG (webOS).
# 100% nativo, zero carregador remoto, zero dependência externa em runtime.
#
set -euo pipefail
cd "$(dirname "$0")/.."

VERSAO="$(python3 -c "import json;print(json.load(open('package.json'))['version'])")"
SAIDA="build/tv"
# --loja: versão das lojas oficiais (Samsung Apps TV, LG Content Store), sem
# endereços do Saimo, addons, Eventos, Apoie e aviso de versão (tv-native/src/loja.ts).
# Sai em build/tv-loja, com os mesmos nomes de arquivo.
if [ "${1:-}" = "--loja" ]; then
  export SAIMO_LOJA=1
  SAIDA="build/tv-loja"
fi
rm -rf "$SAIDA"; mkdir -p "$SAIDA"

echo "==> Compilando motor nativo Smart TV (tv-native)..."
(
  cd tv-native
  if [ ! -d "node_modules" ]; then
    npm install --silent
  fi
  # Chave das listas cifradas (tv-native/src/core/chavesListas.ts, fora do Git).
  node scripts/chaves.mjs tizen webos
  npm run build
)
echo "==> Transpilando bundle para ES5 (compatibilidade webOS 3/4 e Tizen antigo)..."
node scripts/tv_es5.mjs tv-native/dist/saimo-tv.js

preparar() { # preparar pasta
  local pasta="$1"
  mkdir -p "$pasta"
  cp tv-native/dist/index.html "$pasta/"
  cp tv-native/dist/saimo-tv.js "$pasta/"
  cp -R tv-native/dist/fonts tv-native/dist/img "$pasta/"
  [ -f tv-native/dist/saimo-tv.css ] && cp tv-native/dist/saimo-tv.css "$pasta/"
  # Transforma o script em defer comum para compatibilidade universal com TVs antigas (Chrome 53+) e modernas
  sed -i '' 's/type="module" crossorigin/defer/g' "$pasta/index.html" || sed -i 's/type="module" crossorigin/defer/g' "$pasta/index.html"
  if [ -d "public/icons" ]; then
    cp -R public/icons "$pasta/"
  fi
  if [ -f "public/favicon.png" ]; then
    cp public/favicon.png "$pasta/"
  fi
}

echo "==> Samsung (Tizen Nativo)"
T="$SAIDA/tizen"; preparar "$T"
sed "s/%VERSAO%/$VERSAO/" tv/tizen/config.xml > "$T/config.xml"
cp tv/tizen/icon.png "$T/"
if command -v tizen >/dev/null && [ -n "${SAIMO_TIZEN_PERFIL:-}" ]; then
  tizen package -t wgt -s "$SAIMO_TIZEN_PERFIL" -o "$SAIDA" -- "$T" >/dev/null
  mv "$SAIDA"/SaimoTV.wgt "$SAIDA/SaimoTV-Samsung.wgt"
  echo "    assinado com o perfil $SAIMO_TIZEN_PERFIL"
else
  ( cd "$T" && zip -qr "../SaimoTV-Samsung.wgt" . -x '.*' )
  echo "    Pacote Tizen (.wgt) gerado com sucesso."
fi

echo "==> LG (webOS Nativo)"
W="$SAIDA/webos"; preparar "$W"
sed "s/%VERSAO%/$VERSAO/" tv/webos/appinfo.json > "$W/appinfo.json"
# Ícones com fundo de cor sólida (exigência do QA da LG; mesma cor do iconColor) e splash.
cp tv/webos/icon.png tv/webos/largeIcon.png tv/webos/splash.png "$W/"
npx --yes -p @webosose/ares-cli ares-package "$W" -o "$SAIDA" --no-minify >/dev/null
mv "$SAIDA"/br.com.saimo.tv_*_all.ipk "$SAIDA/SaimoTV-LG.ipk"
echo "    Pacote webOS (.ipk) gerado com sucesso."

# LG 1280x720: TVs HD (sem ele a loja deixa as Full HD de fora). A interface é de 1920:
# o zoom no index.html encolhe tudo para a largura da janela.
W7="$SAIDA/webos-720"; rm -rf "$W7"; cp -R "$W" "$W7"
sed -i '' 's/"resolution": "1920x1080"/"resolution": "1280x720"/' "$W7/appinfo.json"
sips -z 720 1280 "$W7/splash.png" >/dev/null
sed -i '' 's#</head>#<script>(function(){function z(){var w=window.innerWidth||1920;if(w<1900){document.documentElement.style.zoom=String(w/1920);}}z();window.addEventListener("resize",z);})();</script></head>#' "$W7/index.html"
npx --yes -p @webosose/ares-cli ares-package "$W7" -o "$SAIDA" --no-minify >/dev/null
mv "$SAIDA"/br.com.saimo.tv_*_all.ipk "$SAIDA/SaimoTV-LG-720.ipk"
echo "    Pacote webOS 720p (.ipk) gerado com sucesso."

echo ""
echo "==> Pacotes Nativos Prontos em $SAIDA:"
ls -lh "$SAIDA"/*.wgt "$SAIDA"/*.ipk | awk '{print "  " $5 " " $9}'
