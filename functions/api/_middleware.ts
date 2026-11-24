import { origemPermitida, recusarOrigem } from '../_lib/origem';

/**
 * Todo /api/* (proxy de vídeo, resolução de filmes, eventos): site que copia o
 * Saimo não usa o nosso proxy. Só roda nas rotas /api, que já são funções: não
 * acrescenta invocação nenhuma.
 */
export const onRequest: PagesFunction = async ({ request, next }) =>
  origemPermitida(request) ? next() : recusarOrigem();
