import type { BotStep } from "./bot-api";
import { newStepId } from "./bot-api";

/*
  Bot como grafo para o editor visual.
  Cartões = passos de `actions`, menos os "Ir para" (viram só a seta).
  Cada saída de um cartão aponta para outro cartão ou para null (o bot encerra).
  Ao salvar, os passos voltam para um array em que o executor (que roda em ordem,
  "destino vazio = próximo passo") faz exatamente o que as setas mostram.
*/

export interface FlowLink { target: string | null; implicit: boolean } // implicit: veio de "destino vazio"
export interface BotGraph {
  start: string | null; // primeiro cartão
  nodes: BotStep[]; // sempre com id; sem passos "goto"
  links: Record<string, FlowLink>; // chave `${id}|${saída}`
  gotoAfter: Record<string, string>; // id do "Ir para" que vinha depois do cartão (reaproveitado ao salvar)
}

export type OutKind = "next" | "reply" | "timeout" | "other" | "button";
export interface Output { handle: string; kind: OutKind; label: string }

const LINEAR = new Set<BotStep["type"]>(["wait", "send_text", "send_template", "move_stage", "add_tag", "notify", "set_origin"]);
export const isLinear = (s: BotStep) => LINEAR.has(s.type);

export const linkKey = (id: string, handle: string) => `${id}|${handle}`;
const NONE: FlowLink = { target: null, implicit: false };
export const linkOf = (g: BotGraph, id: string, handle: string) => g.links[linkKey(id, handle)] ?? NONE;

/** Saídas de um cartão, na ordem em que aparecem. */
export function outputsOf(s: BotStep): Output[] {
  if (isLinear(s)) return [{ handle: "next", kind: "next", label: "Depois" }];
  if (s.type === "wait_reply") return [
    ...(s.buttons ?? []).map((b, k) => ({ handle: `b${k}`, kind: "button" as const, label: b.title || `Botão ${k + 1}` })),
    { handle: "reply", kind: "reply", label: s.buttons?.length ? "Escreveu outra coisa" : "Respondeu" },
    { handle: "timeout", kind: "timeout", label: "Não respondeu" },
  ];
  if (s.type === "check_origin") return [
    { handle: "known", kind: "reply", label: "Sabemos a origem" },
    { handle: "unknown", kind: "other", label: "Não sabemos" },
  ];
  if (s.type === "check_instagram") return [
    { handle: "known", kind: "reply", label: "Já temos o @" },
    { handle: "unknown", kind: "other", label: "Não temos" },
  ];
  if (s.type === "check_name") return [
    { handle: "known", kind: "reply", label: "Sabemos o nome" },
    { handle: "unknown", kind: "other", label: "Não sabemos" },
  ];
  if (s.type === "ai_on") return [
    { handle: "off", kind: "timeout", label: "IA desligada no canal" },
  ];
  if (s.type === "wait_meeting") return [
    { handle: "time", kind: "next", label: "Na hora" },
    { handle: "late", kind: "other", label: "Horário já passou" },
  ];
  if (s.type === "meeting_status") return [
    { handle: "done", kind: "reply", label: "Realizada" },
    { handle: "noshow", kind: "other", label: "Não compareceu" },
    { handle: "timeout", kind: "timeout", label: "Ninguém marcou" },
  ];
  if (s.type === "wait_confirm") return [
    { handle: "confirm", kind: "reply", label: "Confirmou" },
    { handle: "decline", kind: "other", label: "Quer remarcar ou não vai" },
    { handle: "timeout", kind: "timeout", label: "Não confirmou" },
  ];
  if (s.type === "wait_booking") return [
    { handle: "booked", kind: "reply", label: "Agendou" },
    { handle: "reply", kind: "other", label: "Escreveu" },
    { handle: "timeout", kind: "timeout", label: "Não agendou" },
  ];
  if (s.type === "wait_payment") return [
    { handle: "paid", kind: "reply", label: "Pagou" },
    { handle: "reply", kind: "other", label: "Escreveu" },
    { handle: "timeout", kind: "timeout", label: "Não pagou" },
  ];
  if (s.type === "send_buttons") return [
    ...s.buttons.map((b, k) => ({ handle: `b${k}`, kind: "button" as const, label: b.title || `Botão ${k + 1}` })),
    { handle: "other", kind: "other", label: "Escreveu outra coisa" },
    { handle: "timeout", kind: "timeout", label: "Sem resposta" },
  ];
  return [];
}

/** Índice do array → cartão em que o bot cai, atravessando os "Ir para" (null = encerra). */
export function landAt(steps: BotStep[], i: number): string | null {
  for (let n = 0; n <= steps.length; n++) {
    if (i < 0 || i >= steps.length) return null;
    const s = steps[i];
    if (s.type !== "goto") return s.id ?? null;
    i = !s.target ? i + 1 : s.target === "end" ? -1 : steps.findIndex((x) => x.id === s.target);
  }
  return null; // "Ir para" em círculo
}

/** Lê os passos salvos. Mesmo raciocínio de `indexOf` do AutomationRunner. */
export function toGraph(actions: BotStep[]): BotGraph {
  const steps = actions.map((s) => (s.id ? s : ({ ...s, id: newStepId() } as BotStep)));
  const idx = (id: string) => steps.findIndex((s) => s.id === id);
  const land = (i: number) => landAt(steps, i);
  const resolve = (t: string | undefined, i: number) => (!t ? land(i + 1) : t === "end" ? null : land(idx(t)));

  const links: Record<string, FlowLink> = {};
  const gotoAfter: Record<string, string> = {};
  const set = (id: string, handle: string, target: string | null, implicit: boolean) => { links[linkKey(id, handle)] = { target, implicit }; };

  steps.forEach((s, i) => {
    const id = s.id!;
    if (isLinear(s)) {
      set(id, "next", land(i + 1), true);
      if (steps[i + 1]?.type === "goto") gotoAfter[id] = steps[i + 1].id!;
    } else if (s.type === "wait_reply") {
      (s.buttons ?? []).forEach((b, k) => set(id, `b${k}`, resolve(b.goto, i), !b.goto));
      set(id, "reply", resolve(s.onReply, i), !s.onReply);
      set(id, "timeout", s.onTimeout ? resolve(s.onTimeout, i) : null, !s.onTimeout);
    } else if (s.type === "check_origin" || s.type === "check_instagram" || s.type === "check_name") {
      set(id, "known", resolve(s.onKnown, i), !s.onKnown);
      set(id, "unknown", resolve(s.onUnknown, i), !s.onUnknown);
    } else if (s.type === "ai_on") {
      set(id, "off", s.onOff ? resolve(s.onOff, i) : null, !s.onOff);
    } else if (s.type === "wait_meeting") {
      set(id, "time", resolve(s.onTime, i), !s.onTime);
      set(id, "late", resolve(s.onLate, i), !s.onLate);
    } else if (s.type === "meeting_status") {
      set(id, "done", resolve(s.onDone, i), !s.onDone);
      set(id, "noshow", resolve(s.onNoShow, i), !s.onNoShow);
      set(id, "timeout", s.onTimeout ? resolve(s.onTimeout, i) : null, !s.onTimeout);
    } else if (s.type === "wait_confirm") {
      set(id, "confirm", resolve(s.onConfirm, i), !s.onConfirm);
      set(id, "decline", resolve(s.onDecline, i), !s.onDecline);
      set(id, "timeout", s.onTimeout ? resolve(s.onTimeout, i) : null, !s.onTimeout);
    } else if (s.type === "wait_booking") {
      set(id, "booked", resolve(s.onBooked, i), !s.onBooked);
      set(id, "reply", s.onReply ? resolve(s.onReply, i) : null, !s.onReply);
      set(id, "timeout", s.onTimeout ? resolve(s.onTimeout, i) : null, !s.onTimeout);
    } else if (s.type === "wait_payment") {
      set(id, "paid", resolve(s.onPaid, i), !s.onPaid);
      set(id, "reply", s.onReply ? resolve(s.onReply, i) : null, !s.onReply);
      set(id, "timeout", s.onTimeout ? resolve(s.onTimeout, i) : null, !s.onTimeout);
    } else if (s.type === "send_buttons") {
      s.buttons.forEach((b, k) => set(id, `b${k}`, resolve(b.goto, i), !b.goto));
      set(id, "other", resolve(s.onOther, i), !s.onOther);
      set(id, "timeout", s.onTimeout ? resolve(s.onTimeout, i) : null, !s.onTimeout);
    }
  });
  return { start: land(0), nodes: steps.filter((s) => s.type !== "goto"), links, gotoAfter };
}

/** Passo sem os campos de desvio (eles são regravados a partir das setas). */
function bare(s: BotStep): BotStep {
  const c: any = { ...s };
  delete c.onReply; delete c.onTimeout; delete c.onOther; delete c.onKnown; delete c.onUnknown; delete c.target; delete c.pos;
  delete c.onTime; delete c.onLate; delete c.onDone; delete c.onNoShow; delete c.onBooked; delete c.onPaid; delete c.onConfirm; delete c.onDecline;
  if (s.type === "send_buttons" || (s.type === "wait_reply" && s.buttons)) c.buttons = s.buttons!.map((b) => ({ title: b.title }));
  return c as BotStep;
}

/**
 * Monta o array de passos a partir do grafo. Um cartão com "Depois" precisa do destino
 * logo em seguida no array; quando não dá (destino já usado), entra um "Ir para".
 */
export function toSteps(g: BotGraph, posOf: (id: string) => { x: number; y: number } | undefined = () => undefined): BotStep[] {
  if (!g.nodes.length) throw new Error("O bot precisa de pelo menos um passo.");
  if (!g.start || !g.nodes.some((n) => n.id === g.start)) throw new Error("Ligue o início do bot ao primeiro passo.");
  const byId = new Map(g.nodes.map((n) => [n.id!, n]));
  const link = (s: BotStep, h: string) => linkOf(g, s.id!, h);

  // Destinos de "Depois": esses precisam ficar colados no cartão de origem
  const mandatoryOf = new Map<string, string>();
  for (const s of g.nodes) {
    const t = isLinear(s) ? link(s, "next").target : null;
    if (t && byId.has(t) && !mandatoryOf.has(t)) mandatoryOf.set(t, s.id!);
  }
  // Quem deve vir depois do cartão: o "Depois" ou um desvio que era "próximo passo"
  const follower = (s: BotStep): string | null => {
    if (isLinear(s)) return link(s, "next").target;
    const t = outputsOf(s).map((o) => link(s, o.handle)).find((l) => l.implicit && l.target && l.target !== s.id)?.target ?? null;
    return t && (!mandatoryOf.has(t) || mandatoryOf.get(t) === s.id) ? t : null;
  };

  const order: BotStep[] = [];
  const placed = new Set<string>();
  for (const first of [byId.get(g.start)!, ...g.nodes]) {
    let cur: BotStep | undefined = first;
    while (cur && !placed.has(cur.id!)) {
      order.push(cur);
      placed.add(cur.id!);
      const f = follower(cur);
      const nxt: BotStep | undefined = f ? byId.get(f) : undefined;
      // Não puxa um cartão que é o "Depois" obrigatório de outro
      cur = nxt && (!mandatoryOf.has(nxt.id!) || mandatoryOf.get(nxt.id!) === cur.id) ? nxt : undefined;
    }
  }

  const out: BotStep[] = [];
  order.forEach((s, k) => {
    const nextId = order[k + 1]?.id;
    const pos = posOf(s.id!);
    const step: any = { ...bare(s), ...(pos ? { pos: { x: Math.round(pos.x), y: Math.round(pos.y) } } : {}) };
    // Desvio cujo vazio = próximo passo
    const branch = (h: string) => {
      const l = link(s, h);
      if (!l.target) return "end";
      return l.implicit && l.target === nextId ? undefined : l.target;
    };
    // Prazo de espera: vazio = encerra
    const timeout = (h: string) => link(s, h).target ?? undefined;
    const put = (key: string, v: string | undefined) => { if (v) step[key] = v; };

    if (s.type === "wait_reply") {
      if (s.buttons?.length) step.buttons = s.buttons.map((b, i) => { const t = branch(`b${i}`); return t ? { title: b.title, goto: t } : { title: b.title }; });
      put("onReply", branch("reply"));
      put("onTimeout", timeout("timeout"));
    } else if (s.type === "check_origin" || s.type === "check_instagram" || s.type === "check_name") {
      put("onKnown", branch("known"));
      put("onUnknown", branch("unknown"));
    } else if (s.type === "ai_on") {
      put("onOff", timeout("off")); // sem seta = o bot encerra
    } else if (s.type === "wait_meeting") {
      put("onTime", branch("time"));
      put("onLate", branch("late"));
    } else if (s.type === "meeting_status") {
      put("onDone", branch("done"));
      put("onNoShow", branch("noshow"));
      put("onTimeout", timeout("timeout"));
    } else if (s.type === "wait_confirm") {
      put("onConfirm", branch("confirm"));
      put("onDecline", branch("decline"));
      put("onTimeout", timeout("timeout"));
    } else if (s.type === "wait_booking") {
      put("onBooked", branch("booked"));
      put("onReply", timeout("reply")); // sem seta = continua esperando
      put("onTimeout", timeout("timeout"));
    } else if (s.type === "wait_payment") {
      put("onPaid", branch("paid"));
      put("onReply", timeout("reply")); // sem seta = continua esperando
      put("onTimeout", timeout("timeout"));
    } else if (s.type === "send_buttons") {
      step.buttons = s.buttons.map((b, i) => { const t = branch(`b${i}`); return t ? { title: b.title, goto: t } : { title: b.title }; });
      put("onOther", branch("other"));
      put("onTimeout", timeout("timeout"));
    }
    out.push(step as BotStep);

    if (isLinear(s)) {
      const t = link(s, "next").target;
      const last = k === order.length - 1;
      if (t ? t !== nextId : !last) {
        out.push({ id: g.gotoAfter[s.id!] ?? newStepId(), type: "goto", target: t ?? "end" });
      }
    }
  });
  return out;
}

/** Remove um cartão: as setas que chegavam nele passam a encerrar o bot. */
export function removeNode(g: BotGraph, id: string): BotGraph {
  const links: Record<string, FlowLink> = {};
  for (const [k, l] of Object.entries(g.links)) {
    if (k.startsWith(`${id}|`)) continue;
    links[k] = l.target === id ? { target: null, implicit: false } : l;
  }
  return { ...g, start: g.start === id ? null : g.start, nodes: g.nodes.filter((n) => n.id !== id), links };
}

/** Tira o botão `k` e renumera as saídas dos botões seguintes. */
export function removeButton(g: BotGraph, id: string, k: number): BotGraph {
  const links = { ...g.links };
  const nodes = g.nodes.map((n) => {
    if (n.id !== id || (n.type !== "send_buttons" && n.type !== "wait_reply") || !n.buttons) return n;
    for (let i = k; i < n.buttons.length; i++) {
      const nxt = links[linkKey(id, `b${i + 1}`)];
      if (nxt) links[linkKey(id, `b${i}`)] = nxt; else delete links[linkKey(id, `b${i}`)];
    }
    delete links[linkKey(id, `b${n.buttons.length - 1}`)];
    return { ...n, buttons: n.buttons.filter((_, i) => i !== k) };
  });
  return { ...g, nodes, links };
}

// ── Fluxo vertical (editor novo) ─────────────────────────────────────────────

/** Dá `id` a quem não tem (uma vez, ao abrir), para o grafo e o array salvo falarem dos mesmos passos. */
export const withIds = (actions: BotStep[]) => actions.map((s) => (s.id ? s : ({ ...s, id: newStepId() } as BotStep)));

/** Quantas saídas chegam em cada cartão (o início conta como uma). */
export function incomingOf(g: BotGraph): Record<string, number> {
  const inc: Record<string, number> = {};
  if (g.start) inc[g.start] = 1;
  for (const n of g.nodes) for (const o of outputsOf(n)) {
    const t = linkOf(g, n.id!, o.handle).target;
    if (t) inc[t] = (inc[t] ?? 0) + 1;
  }
  return inc;
}

/**
 * Como o fluxo vira tela: o caminho principal sai do início; cada cartão com uma única chegada
 * fica logo depois de quem chega nele (dentro do desvio). Cartões com várias chegadas (ou nenhuma,
 * acionados por regra do bot) viram "caminhos compartilhados", e quem chega neles mostra um atalho.
 */
export function flowLayout(g: BotGraph) {
  const inc = incomingOf(g);
  const isHead = (id: string) => id !== g.start && (inc[id] ?? 0) !== 1;
  const inline = new Set<string>();
  const blocks: string[] = [];
  const walk = (id: string | null) => {
    while (id && !inline.has(id)) {
      inline.add(id);
      const n = g.nodes.find((x) => x.id === id);
      if (!n) return;
      const outs = outputsOf(n).map((o) => linkOf(g, id!, o.handle).target);
      for (const t of outs) if (t && isHead(t) && !blocks.includes(t)) blocks.push(t);
      const inl = outs.filter((t): t is string => !!t && !isHead(t) && !inline.has(t));
      inl.slice(1).forEach((t) => walk(t));
      id = inl[0] ?? null;
    }
  };
  walk(g.start);
  for (let k = 0; k < blocks.length; k++) walk(blocks[k]);
  // O que sobrou (ciclos sem entrada pelo início): vira caminho também
  for (const n of g.nodes) if (!inline.has(n.id!)) { blocks.push(n.id!); walk(n.id!); for (let k = 0; k < blocks.length; k++) walk(blocks[k]); }
  const head = new Set(blocks);
  return { inc, blocks, isJump: (id: string) => head.has(id) || id === g.start };
}

/** Saída principal de um passo novo (é por ela que o fluxo continua). */
const mainHandle = (s: BotStep) => outputsOf(s)[0]?.handle;

/** Põe `step` entre a saída `handle` de `from` (ou o início) e o destino atual dela. */
export function insertStep(g: BotGraph, from: string | null, handle: string, step: BotStep): BotGraph {
  const old = from === null ? g.start : linkOf(g, from, handle).target;
  const links = { ...g.links };
  if (from !== null) links[linkKey(from, handle)] = { target: step.id!, implicit: false };
  const h = mainHandle(step);
  if (h) links[linkKey(step.id!, h)] = { target: old, implicit: false };
  return { ...g, nodes: [...g.nodes, step], links, start: from === null ? step.id! : g.start };
}

/** Exclui um passo: quem chegava nele segue para o próximo (passo simples) ou encerra (passo com desvios). */
export function deleteStep(g: BotGraph, id: string): BotGraph {
  const n = g.nodes.find((x) => x.id === id);
  const next = n && isLinear(n) ? linkOf(g, id, "next").target : null;
  const to = next === id ? null : next;
  const links: Record<string, FlowLink> = {};
  for (const [k, l] of Object.entries(g.links)) {
    if (k.startsWith(`${id}|`)) continue;
    links[k] = l.target === id ? { target: to, implicit: false } : l;
  }
  return { ...g, start: g.start === id ? to : g.start, nodes: g.nodes.filter((x) => x.id !== id), links };
}

/**
 * Monta o array mantendo a posição de cada passo já salvo (as sessões em andamento guardam o índice):
 * passo excluído vira um "Ir para" que encerra, passo novo entra no fim, desvios apontam sempre pelo id.
 * Quando um passo simples precisa de outro destino e não há um "Ir para" logo depois dele, o lugar dele
 * vira um "Ir para" e o passo vai para o fim (quem estava parado ali o executa normalmente).
 */
export function toStepsStable(g: BotGraph, saved: BotStep[]): BotStep[] {
  if (!g.nodes.length) throw new Error("O bot precisa de pelo menos um passo.");
  if (!g.start) throw new Error("Escolha o primeiro passo do bot.");
  const byId = new Map(g.nodes.map((n) => [n.id!, n]));
  const t = (s: BotStep, h: string) => linkOf(g, s.id!, h).target;
  const branch = (s: BotStep, h: string) => t(s, h) ?? "end";
  const opt = (s: BotStep, h: string) => t(s, h) ?? undefined;

  const fields = (s: BotStep): BotStep => {
    const c: any = { ...s };
    for (const k of ["onReply", "onTimeout", "onOther", "onKnown", "onUnknown", "target", "pos", "onTime", "onLate", "onDone", "onNoShow", "onBooked", "onPaid", "onOff", "onConfirm", "onDecline"]) delete c[k];
    const put = (k: string, v: string | undefined) => { if (v) c[k] = v; };
    const btns = (bs: { title: string }[]) => bs.map((b, i) => ({ title: b.title, goto: branch(s, `b${i}`) }));
    if (s.type === "wait_reply") {
      if (s.buttons?.length) c.buttons = btns(s.buttons);
      put("onReply", branch(s, "reply"));
      put("onTimeout", opt(s, "timeout"));
    } else if (s.type === "check_origin" || s.type === "check_instagram" || s.type === "check_name") {
      put("onKnown", branch(s, "known"));
      put("onUnknown", branch(s, "unknown"));
    } else if (s.type === "ai_on") put("onOff", opt(s, "off"));
    else if (s.type === "wait_meeting") { put("onTime", branch(s, "time")); put("onLate", branch(s, "late")); }
    else if (s.type === "meeting_status") { put("onDone", branch(s, "done")); put("onNoShow", branch(s, "noshow")); put("onTimeout", opt(s, "timeout")); }
    else if (s.type === "wait_confirm") { put("onConfirm", branch(s, "confirm")); put("onDecline", branch(s, "decline")); put("onTimeout", opt(s, "timeout")); }
    else if (s.type === "wait_booking") { put("onBooked", branch(s, "booked")); put("onReply", opt(s, "reply")); put("onTimeout", opt(s, "timeout")); }
    else if (s.type === "wait_payment") { put("onPaid", branch(s, "paid")); put("onReply", opt(s, "reply")); put("onTimeout", opt(s, "timeout")); }
    else if (s.type === "send_buttons") { c.buttons = btns(s.buttons); put("onOther", branch(s, "other")); put("onTimeout", opt(s, "timeout")); }
    return c as BotStep;
  };

  // Os "Ir para" antigos passam a apontar direto para onde levavam (assim dá para mexer em um sem afetar outro)
  const out: any[] = saved.map((s, i) => (s.type === "goto" ? { ...s, target: landAt(saved, i) ?? "end" } : null));
  const tomb = new Set<number>();
  const placed = new Set<string>();
  saved.forEach((s, i) => {
    if (s.type === "goto") return;
    const n = byId.get(s.id!);
    if (n) { out[i] = fields(n); placed.add(n.id!); } else { out[i] = { id: s.id ?? newStepId(), type: "goto", target: "end" }; tomb.add(i); }
  });
  const push = (n: BotStep) => {
    out.push(fields(n));
    if (isLinear(n)) out.push({ id: newStepId(), type: "goto", target: t(n, "next") ?? "end" });
  };
  for (const n of g.nodes) if (!placed.has(n.id!)) push(n);

  // O início é o primeiro passo do array
  if (landAt(out, 0) !== g.start) {
    if (out[0]?.type === "goto" && !tomb.has(0)) out[0].target = g.start;
    else {
      const first = out[0];
      out[0] = { id: newStepId(), type: "goto", target: g.start };
      if (first && first.type !== "goto") { out.push(first); if (isLinear(first)) out.push({ id: newStepId(), type: "goto", target: t(first, "next") ?? "end" }); }
    }
  }

  for (let k = 0; k < out.length; k++) {
    const s = out[k];
    if (s.type === "goto" || !isLinear(s)) continue;
    const want = t(s, "next");
    if (landAt(out, k + 1) === want) continue;
    const after = out[k + 1];
    if (after?.type === "goto" && !tomb.has(k + 1)) { after.target = want ?? "end"; continue; }
    out[k] = { id: newStepId(), type: "goto", target: s.id };
    out.push(s, { id: newStepId(), type: "goto", target: want ?? "end" });
  }
  return out as BotStep[];
}
