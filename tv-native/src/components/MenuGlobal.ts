import type { Json } from '../core/json';
import { LOJA } from '../loja';
/**
 * Menu Global do Topo do Saimo TV.
 * Abas: Buscar, Início, Ao Vivo, Eventos, On Demand, Favoritos, Rádios, Extras, Ajustes + Relógio.
 */

import { State, MenuTab } from '../core/State';
import { SpatialNav } from '../core/SpatialNav';
import { icone } from './Icones';
import { assinar as assinarPerfis, ativo as perfilAtivo } from '../../../src/perfis/perfis';
import { avatarHtml } from '../screens/PerfisScreen';

export class MenuGlobal {
  private element: HTMLElement;
  private clockElement: HTMLElement;
  private tabsContainer: HTMLElement;
  private clockTimer: ReturnType<typeof setTimeout> | undefined;

  constructor() {
    this.element = document.createElement('header');
    this.element.className = 'tv-menu-global';
    this.element.id = 'tv-menu-global';

    this.element.innerHTML = `
      <div class="tv-menu-logo">
        <img src="img/icone.png" alt="Saimo TV" />
      </div>
      <nav class="tv-menu-tabs" id="tv-menu-tabs"></nav>
      <div class="tv-menu-clock" id="tv-menu-clock">00:00</div>
    `;

    this.tabsContainer = this.element.querySelector('#tv-menu-tabs')!;
    this.clockElement = this.element.querySelector('#tv-menu-clock')!;

    this.renderTabs();
    this.startClock();

    State.on('screen-changed', () => this.updateActiveTab());
    State.on('extras-unlocked', () => this.renderTabs());
    // Nome ou avatar do perfil mudou: o avatar do menu acompanha.
    assinarPerfis(() => this.renderTabs());
  }

  getElement(): HTMLElement {
    return this.element;
  }

  private renderTabs() {
    this.tabsContainer.innerHTML = '';

    const todas: { id: MenuTab; label: string; icon: string; screen: Json }[] = [
      { id: 'buscar', label: 'Buscar', icon: 'search', screen: 'search' },
      { id: 'inicio', label: 'Início', icon: 'home', screen: 'home' },
      { id: 'ao_vivo', label: 'Ao vivo', icon: 'live_tv', screen: 'live' },
      { id: 'eventos', label: 'Eventos', icon: 'football', screen: 'events' },
      { id: 'on_demand', label: 'On Demand', icon: 'movie', screen: 'ondemand' },
      { id: 'favoritos', label: 'Favoritos', icon: 'star', screen: 'favorites' },
      { id: 'radios', label: 'Rádios', icon: 'radio', screen: 'radios' },
      { id: 'apoie', label: 'Apoie', icon: 'favorite', screen: 'doacao' },
      { id: 'perfil', label: '', icon: '', screen: 'perfis' },
      { id: 'ajustes', label: '', icon: 'settings', screen: 'settings' },
    ];
    // Versão das lojas: sem Eventos e sem Apoie.
    const tabs = todas.filter((t) => !(LOJA && (t.id === 'eventos' || t.id === 'apoie')));

    if (State.unlockedExtras) {
      tabs.splice(6, 0, { id: 'extras', label: 'Extras', icon: 'more', screen: 'ondemand' });
    }

    tabs.forEach((t) => {
      const btn = document.createElement('div');
      btn.className = `tv-menu-tab nav-focusable ${t.id === 'apoie' ? 'destaque' : ''} ${State.activeTab === t.id ? 'active' : ''}`;
      btn.setAttribute('data-nav', 'true');
      btn.setAttribute('data-tab-id', t.id);
      btn.id = `menu-tab-${t.id}`;
      btn.innerHTML = t.id === 'perfil'
        ? avatarHtml(perfilAtivo(), 'menu')
        : `${icone(t.icon)}${t.label ? `<span>${t.label}</span>` : ''}`;
      if (t.id === 'perfil') btn.className += ' tv-menu-perfil';

      btn.addEventListener('click', () => {
        if (t.id === 'perfil') State.emit('abrir-perfis', 'escolher');
        else State.setScreen(t.screen);
      });

      this.tabsContainer.appendChild(btn);
    });
  }

  private updateActiveTab() {
    const tabs = this.tabsContainer.querySelectorAll<HTMLElement>('.tv-menu-tab');
    tabs.forEach((tab) => {
      const id = tab.getAttribute('data-tab-id');
      if (id === State.activeTab) {
        tab.classList.add('active');
      } else {
        tab.classList.remove('active');
      }
    });
  }

  private startClock() {
    const update = () => {
      const now = new Date();
      const h = String(now.getHours()).padStart(2, '0');
      const m = String(now.getMinutes()).padStart(2, '0');
      this.clockElement.textContent = `${h}:${m}`;
    };
    update();
    this.clockTimer = setInterval(update, 20000);
  }

  focus() {
    const active = this.tabsContainer.querySelector<HTMLElement>(`.tv-menu-tab[data-tab-id="${State.activeTab}"]`);
    if (active) SpatialNav.focus(active);
    else {
      const first = this.tabsContainer.querySelector<HTMLElement>('.tv-menu-tab');
      if (first) SpatialNav.focus(first);
    }
  }
}
