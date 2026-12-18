import { useState, useEffect } from 'react';
import {
  TITULOS, aoMudarRegionais, definirEscolhidosRegionais, definirModoRegional, escolhidosRegionais,
  modoRegional, nomesDasPracas, type ModoRegional,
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
