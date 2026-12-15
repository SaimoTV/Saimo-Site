/**
 * Listas cifradas no site: os pedidos de lista passam por aqui. Endereço sem
 * `c/k` e pedido de fora das listas seguem pelo `fetch` comum.
 */
import { chaveDoApp, criarCofre } from '../../tv-native/src/core/cofreCifra';
import { CHAVE_DO_SITE } from './chavesListas';

const lerCifrado = criarCofre(() => (CHAVE_DO_SITE ? { id: CHAVE_DO_SITE.id, chave: chaveDoApp(CHAVE_DO_SITE) } : null));

type Resposta = Pick<Response, 'ok' | 'status' | 'text' | 'json'>;

/** `bases`: os endereços de listas (com barra no fim) a que o pedido pode pertencer. */
export async function fetchDeLista(url: string, bases: string[], init?: RequestInit): Promise<Resposta> {
  return (await lerCifrado(url, bases)) || fetch(url, init);
}
