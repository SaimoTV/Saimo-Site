/// <reference types="vite/client" />

/** APIs que a própria TV põe na janela (Tizen e webOS). */
interface Window {
  tizen?: import('./core/json').Json;
  webOS?: import('./core/json').Json;
  PalmSystem?: import('./core/json').Json;
  webapis?: import('./core/json').Json;
  __saimoTVIniciado?: boolean;
}
