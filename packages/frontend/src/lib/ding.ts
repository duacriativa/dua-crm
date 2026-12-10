// Som de mensagem nova nas Conversas (gerado na hora, sem arquivo de áudio).
// O navegador só toca som depois de algum clique ou tecla na página: unlockAudio() cuida disso.

const KEY = "dua.conversas.som";
let ctx: AudioContext | null = null;

function getCtx() {
  if (typeof window === "undefined") return null;
  const Ctx = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!Ctx) return null;
  if (!ctx) ctx = new Ctx();
  return ctx;
}

/** Som ligado neste navegador (padrão: ligado). */
export function soundEnabled() {
  if (typeof window === "undefined") return false;
  return localStorage.getItem(KEY) !== "0";
}

export function setSoundEnabled(on: boolean) {
  localStorage.setItem(KEY, on ? "1" : "0");
}

/** Chame em um clique/tecla: libera o áudio do navegador. */
export function unlockAudio() {
  const c = getCtx();
  if (c && c.state === "suspended") c.resume().catch(() => {});
}

/** "Plim" curto de duas notas. */
export function playDing() {
  try {
    const c = getCtx();
    if (!c) return;
    if (c.state === "suspended") c.resume().catch(() => {});
    const t = c.currentTime;
    [880, 1320].forEach((freq, i) => {
      const start = t + i * 0.12;
      const osc = c.createOscillator();
      const gain = c.createGain();
      osc.type = "sine";
      osc.frequency.value = freq;
      gain.gain.setValueAtTime(0.0001, start);
      gain.gain.exponentialRampToValueAtTime(0.25, start + 0.01);
      gain.gain.exponentialRampToValueAtTime(0.0001, start + 0.25);
      osc.connect(gain).connect(c.destination);
      osc.start(start);
      osc.stop(start + 0.3);
    });
  } catch {
    // sem som: não atrapalha a tela
  }
}
