#!/bin/bash
#
# Publica o site no Cloudflare Pages sem passar pelo GitHub (upload direto).
#
# Desde 14/11/2026 o site fica na conta Cloudflare gabrielsaimo97@gmail.com,
# por upload direto (sem Git), no projeto saimo-tv. Os espelhos saimo-tv2 e
# saimo-tv-f2w não existem mais nessa conta e saíram daqui (01/12/2026).
# Publicar no GitHub não publica o site: rode este script.
# A variável CATALOGO_FILMES (secreta) de cada projeto aponta para
# https://filmes-saimo.pages.dev. Para voltar a publicar sozinho a cada push, é
# preciso conectar o GitHub ao projeto na conta nova (exige a verificação do
# GitHub, que só o dono faz).
#
#   ./scripts/publicar_site.sh
#
# Faz o build (bun, por causa do bun.lock) e envia dist/ com a pasta functions/
# (Pages Functions: /api/* e os atalhos /tvbox, /celular, /mac, /windows).
# Autenticação: CLOUDFLARE_API_TOKEN (permissão "Cloudflare Pages: Edit") ou o
# `wrangler login` desta máquina. Passos da troca de GitHub: docs/TROCA-DO-SITE.md
set -euo pipefail
cd "$(dirname "$0")/.."

# O site publicado tem de abrir os endereços cifrados (mix): sem chave não publica.
export SAIMO_CHAVES_OBRIGATORIAS=1

export CLOUDFLARE_ACCOUNT_ID="${CLOUDFLARE_ACCOUNT_ID:-968be6f37516925498f07fe527c0f42d}"
export XDG_CONFIG_HOME="${SAIMO_CF_CONFIG:-$HOME/Library/Application Support/SaimoTV/wrangler-97}"
PROJETOS="${SAIMO_PROJETO_SITE:-saimo-tv}"

achar_wrangler() {
  if command -v wrangler >/dev/null 2>&1; then command -v wrangler; return; fi
  # Fora do terminal o PATH não tem o nvm: procura onde ele costuma deixar.
  local c
  for c in "$HOME"/.nvm/versions/node/*/bin/wrangler /opt/homebrew/bin/wrangler /usr/local/bin/wrangler; do
    [ -x "$c" ] && { echo "$c"; return; }
  done
  return 1
}

WRANGLER="$(achar_wrangler)" || { echo "wrangler não encontrado (npm i -g wrangler)" >&2; exit 1; }
# O wrangler vive no nvm: precisa do node dele no PATH.
export PATH="$(dirname "$WRANGLER"):$PATH"

if command -v bun >/dev/null 2>&1; then
  # copyfile: no disco externo o bun não consegue clonar/ligar os arquivos do cache.
  bun install --frozen-lockfile --backend=copyfile
  bun run build
else
  npm ci
  npm run build
fi

for PROJETO in $PROJETOS; do
  "$WRANGLER" pages deploy dist --project-name "$PROJETO" --branch main --commit-dirty=true < /dev/null
done
