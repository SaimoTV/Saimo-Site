import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { aplicarFiltro, campeonatosDos, escolherEsporte, esportesDos, filtroEventos } from '../utils/filtroEventos';
import './EventsModal.css';
import { cachedChannels, fetchChannels } from '../services/catalogService';
import { linkCanais } from '../services/listas';
import { canaisDasListas } from '../services/minhasListas';
import { locais } from '../services/canaisPersonalizados';
import { acabou, aoVivo, buscarJogos, type Jogo } from '../services/eventos';
import type { Channel } from '../types/channel';
import { diaBr, horaBr, semanaBr } from '../utils/horaBrasilia';

interface EventsModalProps {
  onClose: () => void;
  onWatch: (channelId: string) => void;
}

const HORA = 3_600_000;
/** O placar anda: com o painel aberto e a aba à vista, busca de novo a cada minuto. */
// Três minutos: a agenda do monitor é cobrada por pedido, e o placar não
// precisa de mais que isso.
const INTERVALO = 180_000;
const GRUPOS = ['Ao vivo agora', 'Começa em breve', 'Hoje mais tarde', 'Amanhã', 'Próximos dias'];

const diaDe = diaBr;

const hora = horaBr;

/** "21:30", "amanhã 16:00" ou "sáb 16:00". */
function quando(inicio: number, agora: number): string {
  const d = diaDe(inicio) - diaDe(agora);
  if (d <= 0) return hora(inicio);
  if (d === 1) return `amanhã ${hora(inicio)}`;
  const semana = semanaBr(inicio);
  return `${semana} ${hora(inicio)}`;
}

function grupoDe(j: Jogo, agora: number): number {
  if (aoVivo(j, agora)) return 0;
  if (j.inicio - agora <= 2 * HORA) return 1;
  const d = diaDe(j.inicio) - diaDe(agora);
  if (d <= 0) return 2;
  return d === 1 ? 3 : 4;
}

/** A lista de canais que o site já tem (catálogo + listas adicionadas pelo usuário). */
async function carregarCanais(): Promise<Channel[]> {
  const doCatalogo = linkCanais() ? (cachedChannels() ?? await fetchChannels() ?? []) : [];
  const minhas = await canaisDasListas(false);
  const custom = locais();
  const todos = [...doCatalogo, ...minhas, ...custom];
  // Canal adulto não entra na agenda.
  return todos.filter((c) => c.category !== 'Adulto' && c.category !== 'ADULTOS');
}

function Escudo({ src, nome }: { src: string; nome: string }) {
  const [falhou, setFalhou] = useState(false);
  if (!src || falhou) {
    return <div className="team-sem-escudo" aria-hidden="true">{nome.slice(0, 1)}</div>;
  }
  return <img src={src} alt={nome} referrerPolicy="no-referrer" onError={() => setFalhou(true)} />;
}

function CartaoJogo({ jogo, agora, onAbrir }: { jogo: Jogo; agora: number; onAbrir: (j: Jogo) => void }) {
  const vivo = aoVivo(jogo, agora);
  return (
    <button
      type="button"
      className={`event-card ${vivo ? 'is-live' : ''}`}
      onClick={() => jogo.canal && onAbrir(jogo)}
      disabled={!jogo.canal}
      aria-label={`${jogo.casa} x ${jogo.fora}, ${jogo.canal ? `no canal ${jogo.canal.name}` : 'sem canal'}`}
    >
      <div className="event-card-header">
        <div className="event-league">
          {jogo.ligaLogo && <img src={jogo.ligaLogo} alt="" referrerPolicy="no-referrer" />}
          <span>{jogo.liga}</span>
        </div>
        {vivo ? (
          <div className="event-badge live">
            <span className="pulse" />AO VIVO{jogo.tempo ? ` ${jogo.tempo}` : ''}
          </div>
        ) : (
          <div className="event-badge upnext">{quando(jogo.inicio, agora)}</div>
        )}
      </div>

      <div className="event-teams">
        <div className="team home">
          <Escudo src={jogo.casaLogo} nome={jogo.casa} />
          <span>{jogo.casa}</span>
        </div>
        {jogo.placar
          ? <div className={`team-placar ${vivo ? 'vivo' : ''}`}>{jogo.placar}</div>
          : <div className="team-vs">X</div>}
        <div className="team away">
          <Escudo src={jogo.foraLogo} nome={jogo.fora} />
          <span>{jogo.fora}</span>
        </div>
      </div>

      <div className="event-canal">
        {jogo.canal?.logo
          ? <img src={jogo.canal.logo} alt="" referrerPolicy="no-referrer" />
          : <span className="event-canal-sem-logo" aria-hidden="true" />}
        <span className="event-canal-nome">{jogo.canal ? jogo.canal.name : 'Sem canal'}</span>
        {jogo.canal && (
          <span className="btn-watch">
            <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M8 5v14l11-7z" /></svg>
            Assistir
          </span>
        )}
      </div>
    </button>
  );
}

export function EventsModal({ onClose, onWatch }: EventsModalProps) {
  const [jogos, setJogos] = useState<Jogo[] | null>(null);
  const [erro, setErro] = useState(false);
  const [agora, setAgora] = useState(() => Date.now());
  const canaisRef = useRef<Channel[] | null>(null);
  const buscando = useRef(false);

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [onClose]);

  const carregar = useCallback(async () => {
    if (buscando.current) return;
    buscando.current = true;
    try {
      canaisRef.current ??= await carregarCanais();
      const lidos = await buscarJogos(canaisRef.current);
      setAgora(Date.now());
      if (lidos) {
        setJogos(lidos);
        setErro(false);
      } else {
        setErro(true);
      }
    } finally {
      buscando.current = false;
    }
  }, []);

  useEffect(() => {
    void carregar();
    const timer = window.setInterval(() => {
      if (document.visibilityState === 'visible') void carregar();
    }, INTERVALO);
    const aoVoltar = () => {
      if (document.visibilityState === 'visible') void carregar();
    };
    document.addEventListener('visibilitychange', aoVoltar);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', aoVoltar);
    };
  }, [carregar]);

  // Filtro por esporte e campeonato (as mesmas regras do TV Box e do celular).
  const [filtro, setFiltro] = useState(() => ({ ...filtroEventos }));
  const campos = (j: Jogo) => ({ liga: j.liga, casa: j.casa, fora: j.fora });
  const mudarFiltro = (esporte: string | null | undefined, campeonato: string | null | undefined) => {
    if (esporte !== undefined) escolherEsporte(esporte);
    if (campeonato !== undefined) filtroEventos.campeonato = campeonato;
    setFiltro({ ...filtroEventos });
  };

  const { grupos, total, vivos, todos } = useMemo(() => {
    const todos = (jogos ?? []).filter((j) => !acabou(j, agora));
    const restantes = aplicarFiltro(todos, campos, filtro).sort((a, b) => a.inicio - b.inicio);
    const porGrupo: Jogo[][] = GRUPOS.map(() => []);
    for (const j of restantes) porGrupo[grupoDe(j, agora)].push(j);
    return { grupos: porGrupo, total: restantes.length, vivos: porGrupo[0].length, todos };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [jogos, agora, filtro]);
  const esportes = useMemo(() => esportesDos(todos, campos), [todos]); // eslint-disable-line react-hooks/exhaustive-deps
  const campeonatos = useMemo(() => campeonatosDos(todos, campos, filtro), [todos, filtro]); // eslint-disable-line react-hooks/exhaustive-deps

  const abrir = useCallback((j: Jogo) => {
    if (!j.canal) return;
    onWatch(j.canal.id);
    onClose();
  }, [onWatch, onClose]);

  const carregando = jogos === null && !erro;

  return (
    <div className="events-modal-overlay" onClick={onClose}>
      <div className="events-modal-container" onClick={(e) => e.stopPropagation()}>
        <button className="events-close-btn" onClick={onClose} aria-label="Fechar">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M18 6L6 18M6 6l12 12" /></svg>
        </button>

        <div className="events-header">
          <h1>Eventos</h1>
          <p>
            {jogos === null
              ? 'Os jogos que passam nos canais da lista, com placar ao vivo.'
              : `${total} ${total === 1 ? 'jogo' : 'jogos'} nos canais da lista · ${vivos} ao vivo`}
          </p>
        </div>

        <div className="events-content">
          {carregando && <div className="events-loading">Carregando a agenda…</div>}
          {erro && jogos === null && (
            <div className="events-error">Não deu para carregar a agenda agora. Tentando de novo em um minuto.</div>
          )}
          {todos.length > 0 && (esportes.length > 1 || filtro.esporte) && (
            <div className="events-filtro" role="group" aria-label="Filtrar por esporte">
              <span className="events-filtro-rotulo">Esporte</span>
              <button className={!filtro.esporte ? 'ativo' : ''} onClick={() => mudarFiltro(null, undefined)}>Todos</button>
              {esportes.map(([e, n]) => (
                <button key={e} className={filtro.esporte === e ? 'ativo' : ''} onClick={() => mudarFiltro(e, undefined)}>{e} ({n})</button>
              ))}
            </div>
          )}
          {todos.length > 0 && (campeonatos.length > 1 || filtro.campeonato) && (
            <div className="events-filtro" role="group" aria-label="Filtrar por campeonato">
              <span className="events-filtro-rotulo">Campeonato</span>
              <button className={!filtro.campeonato ? 'ativo' : ''} onClick={() => mudarFiltro(undefined, null)}>Todos</button>
              {campeonatos.map(([c, n]) => (
                <button key={c} className={filtro.campeonato === c ? 'ativo' : ''} onClick={() => mudarFiltro(undefined, c)}>{c} ({n})</button>
              ))}
            </div>
          )}
          {jogos !== null && todos.length > 0 && total === 0 && (
            <div className="events-empty">Nenhum jogo neste filtro.</div>
          )}
          {jogos !== null && todos.length === 0 && (
            <div className="events-empty">
              {linkCanais()
                ? 'Nenhum jogo nos canais da lista agora. A agenda se atualiza sozinha.'
                : 'Nenhum jogo. Informe o endereço da lista de canais em Ajustes > Listas.'}
            </div>
          )}

          {grupos.map((lista, i) => lista.length > 0 && (
            <section key={GRUPOS[i]} className="events-grupo">
              <h2 className="events-grupo-titulo">
                {i === 0 && <span className="pulse" />}
                {GRUPOS[i]}
              </h2>
              <div className="events-grid">
                {lista.map((j) => (
                  <CartaoJogo key={`${j.casa}-${j.fora}-${j.inicio}`} jogo={j} agora={agora} onAbrir={abrir} />
                ))}
              </div>
            </section>
          ))}
        </div>
      </div>
    </div>
  );
}
