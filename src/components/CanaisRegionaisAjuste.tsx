import { useState, useEffect } from 'react';
import {
  TITULOS, aoMudarRegionais, definirEscolhidosRegionais, definirModoRegional, escolhidosRegionais,
  modoRegional, nomesDasPracas, regionaisPerguntado, type ModoRegional,
} from '../utils/canaisRegionais';

const MODOS: ModoRegional[] = ['agrupar', 'todos', 'escolher'];

function useRegionais() {
  const [, forcar] = useState(0);
  useEffect(() => aoMudarRegionais(() => forcar((n) => n + 1)), []);
}

function escolher(m: ModoRegional) {
  definirModoRegional(m);
  if (m === 'escolher' && escolhidosRegionais().length === 0) definirEscolhidosRegionais(nomesDasPracas());
}

/** Em Ajustes: como ver os canais regionais de Globo, SBT, Record e Band. */
export function CanaisRegionaisAjuste() {
  useRegionais();
  const modo = modoRegional();
  const marcados = new Set(escolhidosRegionais());
  return (
    <section className="ajustes-bloco">
      <h2>Canais regionais</h2>
      <p>Globo, SBT, Record e Band têm um canal para cada praça. {TITULOS[modo].detalhe}</p>
      <div className="pilulas">
        {MODOS.map((m) => (
          <button key={m} className={modo === m ? 'on' : ''} onClick={() => escolher(m)}>{TITULOS[m].titulo}</button>
        ))}
      </div>
      {modo === 'escolher' && (
        <div style={{ maxHeight: 260, overflowY: 'auto', marginTop: 12, display: 'grid', gap: 4 }}>
          {nomesDasPracas().map((n) => (
            <label key={n} style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
              <input
                type="checkbox"
                checked={marcados.has(n)}
                onChange={(e) => {
                  const novo = new Set(marcados);
                  if (e.target.checked) novo.add(n); else novo.delete(n);
                  definirEscolhidosRegionais([...novo]);
                }}
              />
              {n}
            </label>
          ))}
        </div>
      )}
    </section>
  );
}

/** Pergunta uma vez, quando a lista já chegou e tem praças. */
export function PerguntaRegionais({ temPracas }: { temPracas: boolean }) {
  useRegionais();
  if (regionaisPerguntado() || !temPracas) return null;
  return (
    <div role="dialog" aria-modal="true" aria-label="Canais regionais"
      style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,.7)', display: 'grid', placeItems: 'center', zIndex: 9999 }}>
      <div style={{ background: '#14151c', color: '#fff', borderRadius: 16, padding: 24, maxWidth: 440 }}>
        <h2 style={{ marginTop: 0 }}>Canais regionais</h2>
        <p>Globo, SBT, Record e Band têm um canal para cada praça. Como você prefere ver?</p>
        <div style={{ display: 'grid', gap: 8 }}>
          {MODOS.map((m) => (
            <button key={m} autoFocus={m === 'agrupar'} onClick={() => escolher(m)}
              style={{ padding: '12px 14px', borderRadius: 10, textAlign: 'left', cursor: 'pointer' }}>
              <strong>{TITULOS[m].titulo}</strong><br /><small>{TITULOS[m].detalhe}</small>
            </button>
          ))}
        </div>
        <p style={{ opacity: 0.7, fontSize: 13 }}>Dá para mudar depois em Ajustes.</p>
      </div>
    </div>
  );
}
