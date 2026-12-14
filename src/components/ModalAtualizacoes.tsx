import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import {
  casaBusca,
  contarItens,
  formatarDataCalVer,
  quebrarNotas,
  resumoCurto,
  tempoRelativo,
  type Atualizacao,
} from '../services/atualizacoes';

interface Props {
  lista: Atualizacao[];
  aoFechar: () => void;
}

const LOTE_INICIAL = 15;

/** Renderiza **negrito**, `código` e *itálico* simples de forma segura (sem HTML cru). */
function TextoFormatado({ texto }: { texto: string }) {
  const partes: ReactNode[] = [];
  const rx = /(\*\*[^*]+\*\*|`[^`]+`|\*[^*\n]+\*)/g;
  let ultimo = 0;
  let m: RegExpExecArray | null;
  let k = 0;

  while ((m = rx.exec(texto)) !== null) {
    if (m.index > ultimo) {
      partes.push(texto.slice(ultimo, m.index));
    }
    const token = m[0];
    if (token.startsWith('**')) {
      partes.push(<strong key={k++}>{token.slice(2, -2)}</strong>);
    } else if (token.startsWith('`')) {
      partes.push(<code key={k++}>{token.slice(1, -1)}</code>);
    } else {
      partes.push(<em key={k++}>{token.slice(1, -1)}</em>);
    }
    ultimo = m.index + token.length;
  }
  if (ultimo < texto.length) {
    partes.push(texto.slice(ultimo));
  }
  return <>{partes}</>;
}

function NotasRelease({ notas }: { notas: string }) {
  const secoes = useMemo(() => quebrarNotas(notas), [notas]);
  if (secoes.length === 0) {
    return <p className="atualizacoes-vazio-nota">Melhorias gerais e ajustes de estabilidade.</p>;
  }
  return (
    <div className="atualizacoes-secoes">
      {secoes.map((sec, idx) => (
        <div key={`${sec.titulo}-${idx}`} className={`atualizacoes-secao tipo-${sec.tipo}`}>
          {sec.titulo && (
            <div className="atualizacoes-secao-titulo">
              <span className="atualizacoes-secao-ponto" aria-hidden="true" />
              <span>{sec.titulo}</span>
            </div>
          )}
          <ul className="atualizacoes-itens">
            {sec.itens.map((item, i) => (
              <li key={i}>
                <TextoFormatado texto={item} />
              </li>
            ))}
          </ul>
        </div>
      ))}
    </div>
  );
}

export function ModalAtualizacoes({ lista, aoFechar }: Props) {
  const [busca, setBusca] = useState('');
  const [abertas, setAbertas] = useState<Record<string, boolean>>({});
  const [limite, setLimite] = useState(LOTE_INICIAL);
  const fecharRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    const anterior = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') aoFechar();
    };
    window.addEventListener('keydown', onKey);
    fecharRef.current?.focus();
    return () => {
      document.body.style.overflow = anterior;
      window.removeEventListener('keydown', onKey);
    };
  }, [aoFechar]);

  const filtradas = useMemo(
    () => lista.filter((a) => casaBusca(a, busca)),
    [lista, busca],
  );

  const buscando = busca.trim().length > 0;
  const visiveis = buscando ? filtradas : filtradas.slice(0, limite);
  const restantes = filtradas.length - visiveis.length;
  const maisRecenteTag = lista[0]?.tag ?? '';

  const alternar = (tag: string) => {
    setAbertas((prev) => ({ ...prev, [tag]: !prev[tag] }));
  };

  const totalMudancas = useMemo(
    () => lista.reduce((acc, a) => acc + Math.max(1, contarItens(a.notas)), 0),
    [lista],
  );

  return createPortal(
    <div
      className="atualizacoes-backdrop"
      role="presentation"
      onClick={(e) => {
        if (e.target === e.currentTarget) aoFechar();
      }}
    >
      <div
        className="atualizacoes-modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby="atualizacoes-titulo"
      >
        <div className="atualizacoes-topo">
          <div className="atualizacoes-cabecalho">
            <div>
              <div className="atualizacoes-titulo-linha">
                <h2 id="atualizacoes-titulo">Atualizações do Saimo TV</h2>
                <span className="atualizacoes-badge-calver" title="Versionamento por data (Ano.Mês.Dia)">
                  CalVer
                </span>
              </div>
              <p className="atualizacoes-subtitulo">
                {buscando
                  ? `${filtradas.length} ${filtradas.length === 1 ? 'versão encontrada' : 'versões encontradas'} de ${lista.length}`
                  : `${lista.length} atualizações publicadas · mais de ${totalMudancas} novidades e correções · clique em uma versão para abrir`}
              </p>
            </div>
            <button
              ref={fecharRef}
              type="button"
              className="atualizacoes-fechar"
              onClick={aoFechar}
              aria-label="Fechar histórico de atualizações"
              data-focusable="true"
            >
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" aria-hidden="true">
                <path d="M18 6 6 18M6 6l12 12" />
              </svg>
            </button>
          </div>

          <div className="atualizacoes-controles">
            <label className="atualizacoes-busca">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
                <circle cx="11" cy="11" r="7" />
                <path d="m20 20-3.5-3.5" strokeLinecap="round" />
              </svg>
              <input
                type="search"
                value={busca}
                onChange={(e) => setBusca(e.target.value)}
                placeholder="Buscar novidade, correção ou versão (ex.: Chromecast, 2026.12)…"
                aria-label="Buscar nas atualizações"
              />
              {busca && (
                <button
                  type="button"
                  className="atualizacoes-busca-limpar"
                  onClick={() => setBusca('')}
                  aria-label="Limpar busca"
                >
                  ×
                </button>
              )}
            </label>
          </div>
        </div>

        <div className="atualizacoes-corpo">
          {filtradas.length === 0 ? (
            <div className="atualizacoes-vazio">
              <p>Nenhuma atualização encontrada para “{busca.trim()}”.</p>
              <button type="button" className="atualizacoes-btn-secundario" onClick={() => setBusca('')}>
                Limpar busca
              </button>
            </div>
          ) : (
            <>
              <ol className="atualizacoes-timeline">
                {visiveis.map((item) => {
                  const ehRecente = item.tag === maisRecenteTag;
                  const aberto = Boolean(abertas[item.tag]);
                  const qtd = contarItens(item.notas);
                  const previa = resumoCurto(item.notas);
                  const rel = tempoRelativo(item.publicadoEm);

                  return (
                    <li
                      key={item.tag}
                      className={`atualizacoes-no ${ehRecente ? 'recente' : ''} ${aberto ? 'aberto' : ''}`}
                    >
                      <span className="atualizacoes-no-ponto" aria-hidden="true" />
                      <div className="atualizacoes-card">
                        <button
                          type="button"
                          className="atualizacoes-card-cab"
                          aria-expanded={aberto}
                          onClick={() => alternar(item.tag)}
                          data-focusable="true"
                        >
                          <div className="atualizacoes-card-meta">
                            {ehRecente && (
                              <span className="atualizacoes-selo-recente">
                                <i aria-hidden="true" />
                                Mais recente
                              </span>
                            )}
                            <span className={`atualizacoes-calver ${ehRecente ? 'destaque' : ''}`}>
                              {item.calver}
                            </span>
                            <span className="atualizacoes-versao">v{item.versao}</span>
                            <time className="atualizacoes-data" dateTime={item.publicadoEm}>
                              {formatarDataCalVer(item.data)}
                              {rel && <> · {rel}</>}
                            </time>
                          </div>
                          <div className="atualizacoes-card-dir">
                            {qtd > 0 && (
                              <span className="atualizacoes-qtd">
                                {qtd} {qtd === 1 ? 'item' : 'itens'}
                              </span>
                            )}
                            <svg
                              className="atualizacoes-chevron"
                              viewBox="0 0 24 24"
                              fill="none"
                              stroke="currentColor"
                              strokeWidth="2.2"
                              strokeLinecap="round"
                              strokeLinejoin="round"
                              aria-hidden="true"
                            >
                              <path d="m6 9 6 6 6-6" />
                            </svg>
                          </div>
                        </button>

                        {!aberto && previa && (
                          <p className="atualizacoes-previa" onClick={() => alternar(item.tag)}>
                            {previa}
                          </p>
                        )}

                        {aberto && (
                          <div className="atualizacoes-card-conteudo">
                            <NotasRelease notas={item.notas} />
                          </div>
                        )}
                      </div>
                    </li>
                  );
                })}
              </ol>

              {restantes > 0 && (
                <div className="atualizacoes-mais">
                  <button
                    type="button"
                    className="atualizacoes-btn-secundario"
                    onClick={() => setLimite((n) => n + 15)}
                    data-focusable="true"
                  >
                    Mostrar mais {Math.min(15, restantes)}
                  </button>
                  {restantes > 15 && (
                    <button
                      type="button"
                      className="atualizacoes-btn-link"
                      onClick={() => setLimite(filtradas.length)}
                      data-focusable="true"
                    >
                      Ver todas as {filtradas.length} versões
                    </button>
                  )}
                </div>
              )}
            </>
          )}
        </div>
      </div>
    </div>,
    document.body,
  );
}
