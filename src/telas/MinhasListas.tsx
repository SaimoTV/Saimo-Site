import { useEffect, useRef, useState } from 'react';
import {
  adicionarLista, aoMudar, atualizarLista, baixarLista, definirAtiva, editarLista, ErroDeLista,
  garantirListasMigradas, linkDoFormulario, lerListaBaixada, listas, MAXIMO_LISTAS,
  removerLista, resumoContagemLista, type MinhaLista,
} from '../services/minhasListas';
import '../components/Listas.css';
import './MinhasListas.css';

function haQuanto(quando: number): string {
  const min = Math.floor((Date.now() - quando) / 60000);
  if (min < 1) return 'atualizada agora';
  if (min < 60) return `atualizada há ${min} min`;
  const h = Math.floor(min / 60);
  if (h < 48) return `atualizada há ${h} h`;
  return `atualizada há ${Math.floor(h / 24)} dias`;
}

/** Ajustes → Minhas listas: o usuário cola o link de uma lista .m3u (ou escolhe um arquivo). */
export function MinhasListas({ aviso }: { aviso: (msg: string) => void }) {
  const [itens, setItens] = useState<MinhaLista[]>(listas);
  const [link, setLink] = useState('');
  const [nome, setNome] = useState('');
  const [usuario, setUsuario] = useState('');
  const [senha, setSenha] = useState('');
  const [ocupado, setOcupado] = useState<string | null>(null); // 'novo' ou o id da lista
  const [erro, setErro] = useState('');
  const [confirmando, setConfirmando] = useState<string | null>(null);
  /** Lista sendo editada: o formulário mostra o nome e o link dela para trocar. */
  const [editando, setEditando] = useState<MinhaLista | null>(null);
  const arquivo = useRef<HTMLInputElement>(null);

  useEffect(() => {
    void garantirListasMigradas().then(() => setItens(listas()));
    return aoMudar(() => setItens(listas()));
  }, []);
  // Veio da tela vazia ("Adicionar lista"): rola até aqui e põe o cursor no link.
  useEffect(() => {
    if (window.location.hash !== '#minhas-listas') return;
    const t = window.setTimeout(() => {
      const campo = document.getElementById('minha-lista-link') as HTMLInputElement | null;
      campo?.scrollIntoView({ block: 'center' });
      campo?.focus();
    }, 250);
    return () => window.clearTimeout(t);
  }, []);
  useEffect(() => {
    if (!confirmando) return;
    const t = window.setTimeout(() => setConfirmando(null), 4000);
    return () => window.clearTimeout(t);
  }, [confirmando]);

  const mensagem = (e: unknown) => (e instanceof ErroDeLista ? e.message : 'Não consegui baixar essa lista');

  const limparFormulario = () => { setLink(''); setNome(''); setUsuario(''); setSenha(''); };

  const editar = (l: MinhaLista) => {
    setErro('');
    setEditando(l);
    setLink(l.link ?? '');
    setNome(l.nome);
    setUsuario('');
    setSenha('');
    window.setTimeout(() => {
      const campo = document.getElementById(l.link ? 'minha-lista-link' : 'minha-lista-nome') as HTMLInputElement | null;
      campo?.scrollIntoView({ block: 'center' });
      campo?.focus();
    }, 50);
  };

  const cancelarEdicao = () => { setEditando(null); setErro(''); limparFormulario(); };

  const salvarEdicao = async (l: MinhaLista) => {
    setErro('');
    let novoLink: string | null = null;
    if (l.link) {
      if (!link.trim()) { setErro('Cole o link da lista'); return; }
      const f = linkDoFormulario(link, usuario, senha);
      if ('erro' in f) { setErro(f.erro); return; }
      novoLink = f.link;
    }
    setOcupado(l.id);
    try {
      await editarLista(l.id, nome, novoLink);
      setEditando(null);
      limparFormulario();
      aviso('Lista salva');
    } catch (e) {
      setErro(mensagem(e));
    } finally {
      setOcupado(null);
    }
  };

  const adicionar = async () => {
    setErro('');
    if (editando) { await salvarEdicao(editando); return; }
    if (!link.trim()) { setErro('Cole o link da lista'); return; }
    // Com usuário e senha, o campo de cima é o servidor; sem eles, é o link da lista.
    const f = linkDoFormulario(link, usuario, senha);
    if ('erro' in f) { setErro(f.erro); return; }
    setOcupado('novo');
    try {
      const conteudo = await baixarLista(f.link);
      const criada = await adicionarLista(nome, f.link, conteudo);
      setLink(''); setNome(''); setUsuario(''); setSenha('');
      aviso(`Adicionado: ${resumoContagemLista(criada)}`);
    } catch (e) {
      setErro(mensagem(e));
    } finally {
      setOcupado(null);
    }
  };

  const doArquivo = (e: React.ChangeEvent<HTMLInputElement>) => {
    const f = e.target.files?.[0];
    e.target.value = '';
    if (!f) return;
    setErro('');
    setOcupado('novo');
    const leitor = new FileReader();
    leitor.onload = async () => {
      try {
        const conteudo = lerListaBaixada(String(leitor.result ?? ''));
        const criada = await adicionarLista(nome || f.name.replace(/\.[^.]+$/, ''), null, conteudo);
        setNome('');
        aviso(`Adicionado: ${resumoContagemLista(criada)}`);
      } catch (x) {
        setErro(mensagem(x));
      } finally {
        setOcupado(null);
      }
    };
    leitor.onerror = () => { setErro('Não consegui ler esse arquivo'); setOcupado(null); };
    leitor.readAsText(f);
  };

  const atualizar = async (l: MinhaLista) => {
    setErro('');
    setOcupado(l.id);
    try { await atualizarLista(l.id); aviso('Lista atualizada'); } catch (e) { setErro(mensagem(e)); } finally { setOcupado(null); }
  };

  const remover = async (l: MinhaLista) => {
    if (confirmando !== l.id) { setConfirmando(l.id); return; }
    setConfirmando(null);
    await removerLista(l.id);
    aviso('Lista removida');
  };

  return (
    <section className="ajustes-bloco" id="minhas-listas">
      <h2>Minhas listas</h2>
      <p>Cole o link de uma lista .m3u ou escolha um arquivo. Os canais entram nas categorias certas e os filmes e séries vão para Filmes e Séries.</p>

      {itens.length > 0 && (
        <ul className="minhas-listas-itens">
          {itens.map((l) => (
            <li key={l.id} className={l.ativa ? undefined : 'desativada'}>
              <div className="minhas-listas-nome">
                <strong>{l.nome}</strong>
                <small>{resumoContagemLista(l)} · {haQuanto(l.atualizadaEm)}{l.ativa ? '' : ' · desativada'}</small>
                <small className="minhas-listas-link" title={l.link ?? ''}>{l.link ?? 'Veio de um arquivo'}</small>
              </div>
              <div className="minhas-listas-acoes">
                <button type="button" className="listas-botao" disabled={ocupado !== null} onClick={() => editar(l)}>
                  Editar
                </button>
                {l.link && (
                  <button type="button" className="listas-botao" disabled={ocupado !== null} onClick={() => void atualizar(l)}>
                    {ocupado === l.id ? 'Atualizando…' : 'Atualizar'}
                  </button>
                )}
                <button type="button" className="listas-botao" onClick={() => definirAtiva(l.id, !l.ativa)}>
                  {l.ativa ? 'Desativar' : 'Ativar'}
                </button>
                <button type="button" className="listas-botao perigo" onClick={() => void remover(l)}>
                  {confirmando === l.id ? 'Confirmar' : 'Remover'}
                </button>
              </div>
            </li>
          ))}
        </ul>
      )}

      {itens.length < MAXIMO_LISTAS || editando ? (
        <form className="listas-form" onSubmit={(e) => { e.preventDefault(); void adicionar(); }} noValidate>
          <div className="listas-campo">
            <p className="listas-ajuda">
              {editando
                ? `Editando ${editando.nome}: troque o nome ou o link e salve. Link novo é baixado antes; se não abrir, fica a lista de agora.`
                : 'Cole o link da sua lista M3U: só isso já basta. Usuário e senha são opcionais, para listas que pedem login.'}
            </p>
            <label htmlFor="minha-lista-link">Link da lista (M3U) ou servidor</label>
            <input
              id="minha-lista-link" type="text" inputMode="url" autoComplete="off" spellCheck={false}
              placeholder="https://…/lista.m3u" value={link} onChange={(e) => setLink(e.target.value)}
              disabled={ocupado !== null || (!!editando && !editando.link)} className={erro ? 'invalido' : ''}
            />
          </div>
          <div className="listas-campo">
            <label htmlFor="minha-lista-usuario">Usuário (opcional: deixe em branco se a lista é só um link)</label>
            <input
              id="minha-lista-usuario" type="text" autoComplete="off" autoCapitalize="none" spellCheck={false}
              value={usuario} onChange={(e) => setUsuario(e.target.value)} disabled={ocupado !== null}
            />
          </div>
          <div className="listas-campo">
            <label htmlFor="minha-lista-senha">Senha (opcional)</label>
            <input
              id="minha-lista-senha" type="password" autoComplete="off"
              value={senha} onChange={(e) => setSenha(e.target.value)} disabled={ocupado !== null}
            />
          </div>
          <div className="listas-campo">
            <label htmlFor="minha-lista-nome">Nome (opcional)</label>
            <input
              id="minha-lista-nome" type="text" autoComplete="off" placeholder={`Lista ${itens.length + 1}`}
              value={nome} onChange={(e) => setNome(e.target.value)} disabled={ocupado !== null}
            />
          </div>
          {erro && <div className="listas-erro" role="alert">{erro}</div>}
          <div className="listas-botoes">
            <button type="submit" className="listas-botao principal" disabled={ocupado !== null}>
              {editando
                ? (ocupado === editando.id ? 'Baixando…' : 'Salvar alterações')
                : (ocupado === 'novo' ? 'Baixando…' : 'Adicionar lista')}
            </button>
            {editando ? (
              <button type="button" className="listas-botao" disabled={ocupado !== null} onClick={cancelarEdicao}>
                Cancelar
              </button>
            ) : (
              <button type="button" className="listas-botao" disabled={ocupado !== null} onClick={() => arquivo.current?.click()}>
                Escolher arquivo
              </button>
            )}
            <input ref={arquivo} type="file" accept=".m3u,.m3u8,.txt" style={{ display: 'none' }} onChange={doArquivo} />
          </div>
        </form>
      ) : (
        <p>Você já tem {MAXIMO_LISTAS} listas. Remova uma para adicionar outra.</p>
      )}
    </section>
  );
}
