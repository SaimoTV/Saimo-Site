/**
 * "Quem está assistindo?": a escolha de perfil ao abrir, e o lugar de criar,
 * editar e apagar perfis. Abre sozinha com 2 ou mais perfis (uma vez por aba)
 * e também pelo avatar da barra do topo e pelos Ajustes.
 *
 * Perfil Kids: sair dele (escolher outro) e gerenciar estando nele pedem o
 * código de 4 dígitos. Qualquer perfil com PIN pede o PIN para entrar, editar e
 * apagar. Kids escolhe a faixa etária (Livre, 10, 12, 14, 16).
 */
import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import {
  AVATARES, MAX_NOME, MAX_PERFIS, PRINCIPAL, apagar, assinar, ativo, avatarUrl, criar, deveEscolherAoAbrir, editar,
  entrar, idAtivo, marcarEscolhido, pedeCodigo, temPin, idadeMaxDe, IDADES_KIDS, perfis, versaoAtual, EVENTO_ABRIR, type Perfil,
} from './perfis';
import { PedirCodigo } from './PedirCodigo';
import './perfis.css';

export function Avatar({ perfil, tamanho = 96 }: { perfil: Pick<Perfil, 'nome' | 'avatar'>; tamanho?: number }) {
  const url = avatarUrl(perfil.avatar);
  return (
    <span className="perfil-avatar" style={{ width: tamanho, height: tamanho }}>
      {url
        ? <img src={url} alt="" width={tamanho} height={tamanho} draggable={false} />
        : <span className="perfil-avatar-letra" style={{ fontSize: tamanho * 0.45 }}>{(perfil.nome.trim()[0] ?? '?').toUpperCase()}</span>}
    </span>
  );
}

type Modo =
  | 'escolher'
  | 'gerenciar'
  | { editar: Perfil | null }
  | { codigo: Perfil; motivo: string; depois: () => void; voltar: Modo };

export function EscolhaPerfil() {
  useSyncExternalStore(assinar, versaoAtual);
  const [aberto, setAberto] = useState(deveEscolherAoAbrir);
  const [modo, setModo] = useState<Modo>('escolher');
  // Aberta sozinha ao entrar: sem perfil escolhido, não dá para fechar sem escolher.
  const [obrigatoria, setObrigatoria] = useState(aberto);
  // Código do Kids ativo já digitado nesta abertura (vale para gerenciar e editar).
  const [destrancado, setDestrancado] = useState(false);
  const lista = perfis();
  const atual = idAtivo();
  const perfilAtual = ativo();

  /** Roda `acao` direto, ou depois do código do perfil `p` (Kids) ou do PIN (`qualquer`: perfil comum também). */
  const comCodigo = useCallback((p: Perfil, motivo: string, acao: () => void, voltar: Modo, qualquer = false) => {
    if (!(qualquer ? temPin(p) : pedeCodigo(p)) || (destrancado && p.id === atual)) { acao(); return; }
    setModo({ codigo: p, motivo, voltar, depois: () => { if (p.id === atual) setDestrancado(true); acao(); } });
  }, [destrancado, atual]);

  useEffect(() => {
    const abrir = (e: Event) => {
      const m = (e as CustomEvent<'escolher' | 'gerenciar'>).detail;
      setObrigatoria(false);
      setDestrancado(false);
      setAberto(true);
      if (m === 'gerenciar') {
        const a = ativo();
        if (pedeCodigo(a)) setModo({ codigo: a, motivo: 'Para gerenciar os perfis, digite o código deste perfil Kids.', voltar: 'escolher', depois: () => { setDestrancado(true); setModo('gerenciar'); } });
        else setModo('gerenciar');
      } else setModo('escolher');
    };
    window.addEventListener(EVENTO_ABRIR, abrir);
    return () => window.removeEventListener(EVENTO_ABRIR, abrir);
  }, []);

  const fechar = useCallback(() => {
    if (obrigatoria) return;
    setAberto(false);
    setModo('escolher');
  }, [obrigatoria]);

  useEffect(() => {
    if (!aberto) return;
    const tecla = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' && e.key !== 'Backspace' && e.keyCode !== 10009 && e.keyCode !== 461) return;
      const alvo = e.target as HTMLElement | null;
      if (e.key === 'Backspace' && alvo && (alvo.tagName === 'INPUT' || alvo.tagName === 'TEXTAREA')) return;
      e.preventDefault();
      e.stopPropagation();
      if (typeof modo === 'object') setModo('codigo' in modo ? modo.voltar : 'gerenciar');
      else if (modo === 'gerenciar') setModo('escolher');
      else fechar();
    };
    window.addEventListener('keydown', tecla, true);
    return () => window.removeEventListener('keydown', tecla, true);
  }, [aberto, modo, fechar]);

  // Trava a rolagem da página por baixo.
  useEffect(() => {
    if (!aberto) return;
    const antes = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => { document.body.style.overflow = antes; };
  }, [aberto]);

  if (!aberto) return null;

  const escolher = (p: Perfil) => {
    const ir = () => {
      setObrigatoria(false);
      marcarEscolhido();
      if (p.id === atual) { setAberto(false); setModo('escolher'); }
      entrar(p.id);
    };
    // Sair do Kids pede o código dele; entrar em perfil com PIN pede o PIN.
    const entrarNo = () => comCodigo(p, `Para entrar no perfil ${p.nome}, digite o PIN.`, ir, 'escolher', true);
    if (p.id !== atual) comCodigo(perfilAtual, `Para sair do perfil ${perfilAtual.nome}, digite o código.`, entrarNo, 'escolher');
    else ir();
  };

  const irGerenciar = () => comCodigo(perfilAtual, 'Para gerenciar os perfis, digite o código deste perfil Kids.', () => setModo('gerenciar'), 'escolher');
  const irEditar = (p: Perfil | null) => {
    if (p && temPin(p)) comCodigo(p, `Para editar o perfil ${p.nome}, digite o ${p.kids ? 'código' : 'PIN'} dele.`, () => setModo({ editar: p }), 'gerenciar', true);
    else setModo({ editar: p });
  };

  if (typeof modo === 'object' && 'codigo' in modo) {
    return (
      <div className="perfis-fundo" role="dialog" aria-modal="true" aria-labelledby="perfis-titulo">
        <PedirCodigo perfil={modo.codigo} motivo={modo.motivo} aoConfirmar={modo.depois} aoCancelar={() => setModo(modo.voltar)} />
      </div>
    );
  }

  return (
    <div className="perfis-fundo" role="dialog" aria-modal="true" aria-labelledby="perfis-titulo">
      {typeof modo === 'object' ? (
        <EditarPerfil
          perfil={modo.editar}
          aoVoltar={() => setModo('gerenciar')}
          aoSalvar={() => setModo('gerenciar')}
        />
      ) : (
        <div className="perfis-caixa">
          <h1 id="perfis-titulo">{modo === 'gerenciar' ? 'Gerenciar perfis' : 'Quem está assistindo?'}</h1>
          {modo === 'gerenciar' && <p className="perfis-sub">Escolha um perfil para mudar o nome, o avatar, o PIN ou o Kids.</p>}
          <ul className="perfis-grade">
            {lista.map((p, i) => (
              <li key={p.id}>
                <button
                  type="button"
                  className={`perfis-item ${p.id === atual ? 'atual' : ''} ${modo === 'gerenciar' ? 'editando' : ''}`}
                  data-focusable="true"
                  autoFocus={modo === 'escolher' ? p.id === atual : i === 0}
                  onClick={() => (modo === 'gerenciar' ? irEditar(p) : escolher(p))}
                >
                  <span className="perfis-moldura">
                    <Avatar perfil={p} tamanho={132} />
                    {p.kids && <span className="perfis-selo-kids">KIDS</span>}
                    {temPin(p) && !p.kids && <span className="perfis-selo-pin" aria-label="Com PIN">PIN</span>}
                    {modo === 'gerenciar' && (
                      <span className="perfis-lapis" aria-hidden="true">
                        <svg viewBox="0 0 24 24"><path d="M3 17.25V21h3.75L17.81 9.94l-3.75-3.75L3 17.25zM20.71 7.04a1 1 0 0 0 0-1.41l-2.34-2.34a1 1 0 0 0-1.41 0l-1.83 1.83 3.75 3.75 1.83-1.83z" /></svg>
                      </span>
                    )}
                  </span>
                  <span className="perfis-nome">{p.nome}</span>
                </button>
              </li>
            ))}
            {lista.length < MAX_PERFIS && (modo === 'gerenciar' || !perfilAtual.kids) && (
              <li>
                <button type="button" className="perfis-item perfis-novo" data-focusable="true"
                  onClick={() => (modo === 'gerenciar' ? irEditar(null) : comCodigo(perfilAtual, 'Para criar um perfil, digite o código deste perfil Kids.', () => setModo({ editar: null }), 'escolher'))}>
                  <span className="perfis-moldura">
                    <span className="perfis-mais" aria-hidden="true">
                      <svg viewBox="0 0 24 24"><path d="M19 13h-6v6h-2v-6H5v-2h6V5h2v6h6v2z" /></svg>
                    </span>
                  </span>
                  <span className="perfis-nome">Adicionar perfil</span>
                </button>
              </li>
            )}
          </ul>
          <div className="perfis-acoes">
            {modo === 'gerenciar' ? (
              <button type="button" className="perfis-botao principal" data-focusable="true" onClick={() => setModo('escolher')}>Pronto</button>
            ) : (
              <>
                <button type="button" className="perfis-botao" data-focusable="true" onClick={irGerenciar}>Gerenciar perfis</button>
                {!obrigatoria && <button type="button" className="perfis-botao" data-focusable="true" onClick={fechar}>Fechar</button>}
              </>
            )}
          </div>
          <p className="perfis-nota">
            Cada perfil tem os seus favoritos, o que está assistindo e os recentes. As listas e os ajustes valem para todos.
            Até {MAX_PERFIS} perfis. O perfil Kids só mostra filmes e séries classificados até a faixa escolhida (padrão 12 anos) e nada adulto.
          </p>
        </div>
      )}
    </div>
  );
}

function EditarPerfil({ perfil, aoVoltar, aoSalvar }: { perfil: Perfil | null; aoVoltar: () => void; aoSalvar: () => void }) {
  const [nome, setNome] = useState(perfil?.nome ?? '');
  const [avatar, setAvatar] = useState(perfil?.avatar ?? sugestao());
  const [kids, setKids] = useState(perfil?.kids === true);
  const [idade, setIdade] = useState(perfil?.kids ? idadeMaxDe(perfil) : 12);
  const [codigo, setCodigo] = useState('');
  const [codigo2, setCodigo2] = useState('');
  const [tirar, setTirar] = useState(false);
  const [aviso, setAviso] = useState('');
  const [confirmar, setConfirmar] = useState(false);
  const campo = useRef<HTMLInputElement>(null);
  const valido = nome.trim().length > 0;
  const podeKids = perfil?.id !== PRINCIPAL;
  const temCodigo = !!perfil?.codigo;
  // Kids sem código ainda precisa de um; quem já tem (Kids ou PIN) pode manter o dele.
  const precisaCodigo = kids && !temCodigo;
  const podeTirar = temCodigo && !kids;

  useEffect(() => { if (!perfil) campo.current?.focus(); }, [perfil]);

  const salvar = () => {
    if (!valido) { campo.current?.focus(); return; }
    let novoCodigo: string | null | undefined;
    if (codigo || codigo2 || precisaCodigo) {
      if (!/^\d{4}$/.test(codigo)) { setAviso(kids ? 'O código do Kids tem 4 números.' : 'O PIN tem 4 números.'); return; }
      if (codigo !== codigo2) { setAviso('Os dois números não são iguais.'); return; }
      novoCodigo = codigo;
    } else if (tirar && podeTirar) novoCodigo = null;
    const opcoes = { kids, idadeMax: idade, codigo: novoCodigo };
    if (perfil) editar(perfil.id, nome, avatar, opcoes);
    else criar(nome, avatar, opcoes);
    aoSalvar();
  };

  const so4 = (v: string) => v.replace(/\D/g, '').slice(0, 4);
  const rotuloIdade = (n: number) => (n === 0 ? 'Livre' : `${n} anos`);

  return (
    <div className="perfis-caixa perfis-editar">
      <h1 id="perfis-titulo">{perfil ? 'Editar perfil' : 'Novo perfil'}</h1>
      <div className="perfis-editar-topo">
        <Avatar perfil={{ nome: nome || '?', avatar }} tamanho={120} />
        <label className="perfis-campo">
          <span>Nome</span>
          <input
            ref={campo}
            value={nome}
            maxLength={MAX_NOME}
            placeholder="Como chamar este perfil"
            data-focusable="true"
            onChange={(e) => setNome(e.target.value)}
            onKeyDown={(e) => { if (e.key === 'Enter') salvar(); }}
          />
        </label>
      </div>
      <p className="perfis-sub">Escolha um avatar</p>
      <div className="perfis-avatares" role="radiogroup" aria-label="Avatar">
        {AVATARES.map((a) => (
          <button
            key={a}
            type="button"
            role="radio"
            aria-checked={a === avatar}
            aria-label={a}
            className={a === avatar ? 'on' : ''}
            data-focusable="true"
            onClick={() => setAvatar(a)}
          >
            <img src={avatarUrl(a)} alt="" width={64} height={64} draggable={false} />
          </button>
        ))}
      </div>
      {podeKids && (
        <>
          <button type="button" className={`perfis-kids-opcao ${kids ? 'on' : ''}`} data-focusable="true" aria-pressed={kids}
            onClick={() => { setKids(!kids); setTirar(false); setAviso(''); }}>
            <span className="marca" aria-hidden="true" />
            <span>
              <strong>Perfil Kids</strong>
              <span>Só filmes e séries na faixa etária escolhida, nada adulto. Sair dele pede o código de 4 números.</span>
            </span>
          </button>
          {kids && (
            <>
              <p className="perfis-sub">Faixa etária</p>
              <div className="perfis-idades" role="radiogroup" aria-label="Faixa etária">
                {IDADES_KIDS.map((n) => (
                  <button key={n} type="button" role="radio" aria-checked={n === idade} className={n === idade ? 'on' : ''}
                    data-focusable="true" onClick={() => setIdade(n)}>{rotuloIdade(n)}</button>
                ))}
              </div>
            </>
          )}
        </>
      )}
      <p className="perfis-sub">{kids ? 'Código do Kids' : 'PIN do perfil (opcional)'}</p>
      {tirar ? (
        <p className="perfis-sub">O PIN sai ao salvar.</p>
      ) : (
        <div className="perfis-kids-codigos">
          <label className="perfis-campo">
            <span>{temCodigo ? 'Novo número (opcional)' : kids ? 'Código (4 números)' : 'PIN (4 números)'}</span>
            <input type="password" inputMode="numeric" maxLength={4} value={codigo} placeholder="••••" data-focusable="true"
              onChange={(e) => { setCodigo(so4(e.target.value)); setAviso(''); }} />
          </label>
          <label className="perfis-campo">
            <span>Repita</span>
            <input type="password" inputMode="numeric" maxLength={4} value={codigo2} placeholder="••••" data-focusable="true"
              onChange={(e) => { setCodigo2(so4(e.target.value)); setAviso(''); }} />
          </label>
        </div>
      )}
      {podeTirar && (
        <button type="button" className="perfis-botao" data-focusable="true" onClick={() => { setTirar(!tirar); setCodigo(''); setCodigo2(''); setAviso(''); }}>
          {tirar ? 'Manter o PIN' : 'Tirar o PIN'}
        </button>
      )}
      <p className="perfis-aviso" role="alert">{aviso}</p>
      <div className="perfis-acoes">
        <button type="button" className="perfis-botao principal" data-focusable="true" disabled={!valido} onClick={salvar}>Salvar</button>
        <button type="button" className="perfis-botao" data-focusable="true" onClick={aoVoltar}>Cancelar</button>
        {perfil && perfil.id !== PRINCIPAL && (
          confirmar ? (
            <button type="button" className="perfis-botao perigo" data-focusable="true" autoFocus
              onClick={() => { apagar(perfil.id); aoSalvar(); }}>
              Apagar mesmo (favoritos e progresso somem)
            </button>
          ) : (
            <button type="button" className="perfis-botao perigo" data-focusable="true" onClick={() => setConfirmar(true)}>Apagar perfil</button>
          )
        )}
      </div>
    </div>
  );
}

/** Um avatar que ninguém usa ainda, para o perfil novo já começar diferente. */
function sugestao(): string {
  const usados = new Set(perfis().map((p) => p.avatar));
  return AVATARES.find((a) => !usados.has(a)) ?? AVATARES[0];
}
