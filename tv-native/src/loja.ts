/**
 * Versão das lojas oficiais (Samsung Apps TV, LG Content Store): ligada no
 * build com SAIMO_LOJA=1 (scripts/montar_tv.sh --loja). Como a versão da
 * Google Play: só as listas da própria pessoa, sem endereços do Saimo, addons,
 * Debrid, Eventos, Apoie (doação por fora da loja) nem aviso de versão nova
 * (a loja atualiza sozinha).
 */
declare const __LOJA__: boolean;
export const LOJA: boolean = typeof __LOJA__ !== 'undefined' && __LOJA__;
