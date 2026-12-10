/**
 * Tema do painel: claro é o padrão; escuro só se a pessoa escolher. Fica salvo neste navegador.
 * As páginas públicas (login, plano 90 dias, diagnóstico...) continuam no visual escuro delas:
 * o layout do painel aplica o tema ao entrar e devolve o escuro ao sair.
 */
export type TemaId = "claro" | "escuro";
export const TEMA_EVENTO = "dua-tema";
const CHAVE = "dua-tema";

export function temaSalvo(): TemaId {
  try { return localStorage.getItem(CHAVE) === "escuro" ? "escuro" : "claro"; } catch { return "claro"; }
}

export function temaAtual(): TemaId {
  return typeof document !== "undefined" && document.documentElement.classList.contains("dark") ? "escuro" : "claro";
}

/** Só pinta a tela, sem salvar. */
export function pintarTema(id: TemaId) {
  document.documentElement.classList.toggle("dark", id === "escuro");
}

export function aplicarTema(id: TemaId) {
  pintarTema(id);
  try { localStorage.setItem(CHAVE, id); } catch {}
  window.dispatchEvent(new CustomEvent(TEMA_EVENTO, { detail: id }));
}
