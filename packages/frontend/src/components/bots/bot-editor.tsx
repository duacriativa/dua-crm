"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import {
  AlertTriangle, ArrowLeft, ChevronDown, CornerDownRight, Flag, FlaskConical, Loader2, MoreVertical, Plus, Repeat, Send, Settings, Trash2, X, Zap,
} from "lucide-react";
import { authFetch } from "@/lib/auth-fetch";
import { fetchTemplates, type WaTemplate } from "@/components/whatsapp/templates";
import { Bot, BotReminder, BotRun, BotStep, BotStepStat, BotStepStats, MEETING_STEP_TYPES, botsApi, newStepId } from "./bot-api";
import {
  BotGraph, OutKind, deleteStep, flowLayout, insertStep, isLinear, landAt, linkKey, linkOf, outputsOf, removeButton, toGraph, toSteps, toStepsStable, withIds,
} from "./bot-graph";
import { TRIGGER_OPTIONS, triggerLabelOf } from "./bot-templates";
import { NEW_STEP, RUN_STATUS, ReminderFields, STEP_META, Stage, StepFields, StepType, inp, stepSummary, stepTitle } from "./bot-fields";

/*
  Editor dos bots em fluxo vertical (como a "Nova automação" do Cashing): o gatilho no topo,
  os passos de cima para baixo com "+" entre eles e os desvios em abas dentro do fluxo.
  Passos em que chegam vários caminhos viram "caminhos compartilhados" no fim, com atalhos.
  O formato salvo (`actions`) é o mesmo de sempre; ver bot-graph.ts.
*/

const ACTIVE = ["RUNNING", "WAITING_REPLY"];
const RULE_STEPS: Record<string, string> = {
  pediu_link: "O bot pula para cá quando a pessoa pede o link de agendamento",
  recusou: "O bot pula para cá quando a pessoa recusa num lembrete",
};

const KIND_TONE: Record<OutKind, string> = {
  next: "text-gray-600", reply: "text-green-700", timeout: "text-orange-600", button: "text-indigo-700", other: "text-purple-700",
};

interface NodeStat { now: number; ended: number; by: Record<string, number> }

/** Sessões por passo a partir do passo atual de cada sessão (índice do array salvo). */
function statsByNode(saved: BotStep[], stats: BotStepStat[]) {
  const res: Record<string, NodeStat> = {};
  for (const g of stats) {
    if (!saved.length) break;
    let k = Math.min(g.stepIndex, saved.length - 1);
    // Numa espera de tempo a sessão já aponta para o passo seguinte
    if (g.status === "RUNNING" && g.stepIndex > 0 && saved[g.stepIndex - 1]?.type === "wait") k = g.stepIndex - 1;
    const id = saved[k]?.type === "goto" ? landAt(saved, k) : saved[k]?.id;
    if (!id) continue;
    const r = (res[id] ??= { now: 0, ended: 0, by: {} });
    if (ACTIVE.includes(g.status)) r.now += g.count; else r.ended += g.count;
    r.by[g.status] = (r.by[g.status] ?? 0) + g.count;
  }
  return res;
}

/** O que falta num passo para o bot poder ligar (null = completo). */
function missingOf(s: BotStep, stages: Stage[]): string | null {
  switch (s.type) {
    case "send_template": return s.templateName ? null : "escolher o template";
    case "send_text": return s.text?.trim() ? null : "escrever a mensagem";
    case "send_buttons":
      if (!s.text?.trim()) return "escrever a mensagem";
      return s.buttons.length && s.buttons.every((b) => b.title.trim()) ? null : "dar nome a todos os botões";
    case "wait_reply": return s.buttons && !s.buttons.every((b) => b.title.trim()) ? "dar nome a todos os botões" : null;
    case "move_stage": return s.stageId || s.stageName ? (stages.length && s.stageId && !stages.some((x) => x.id === s.stageId) ? "escolher a etapa de novo (a antiga sumiu)" : null) : "escolher a etapa do funil";
    case "add_tag": return s.tag?.trim() ? null : "escrever a etiqueta";
    case "notify": return s.text?.trim() ? null : "escrever o aviso";
    default: return null;
  }
}

function listLabel(s: BotStep) {
  if (s.name) return s.name;
  const sum = stepSummary(s).replace(/\s+/g, " ");
  return `${STEP_META[s.type].label}: ${sum.length > 40 ? `${sum.slice(0, 40)}…` : sum}`;
}

const shortTitle = (s: BotStep) => {
  if (s.name) return s.name;
  const sum = stepSummary(s).replace(/\s+/g, " ").trim();
  return sum ? (sum.length > 60 ? `${sum.slice(0, 60)}…` : sum) : STEP_META[s.type].label;
};

// ── Peças do fluxo ───────────────────────────────────────────────────────────

/** "+" entre dois passos: abre a lista de tipos de passo. */
function AddButton({ onPick, meeting, label }: { onPick: (t: StepType) => void; meeting: boolean; label?: string }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent) => { if (!ref.current?.contains(e.target as Node)) setOpen(false); };
    document.addEventListener("mousedown", close);
    return () => document.removeEventListener("mousedown", close);
  }, [open]);
  return (
    <div ref={ref} className="relative flex flex-col items-center">
      <div className="w-px h-3 bg-gray-200" />
      {label ? (
        <button onClick={() => setOpen((v) => !v)} className="text-sm font-medium text-brand-600 hover:text-brand-700 px-2 py-1">{label}</button>
      ) : (
        <button onClick={() => setOpen((v) => !v)} title="Adicionar passo aqui"
          className="w-6 h-6 rounded-full border border-gray-200 bg-white text-gray-400 hover:text-brand-600 hover:border-brand-300 flex items-center justify-center">
          <Plus className="w-3.5 h-3.5" />
        </button>
      )}
      <div className="w-px h-3 bg-gray-200" />
      {open && (
        <div className="absolute top-9 z-30 bg-white border border-gray-200 rounded-xl shadow-lg py-1 w-64 max-h-80 overflow-y-auto">
          {(Object.keys(STEP_META) as StepType[]).filter((t) => t !== "goto" && (meeting || !MEETING_STEP_TYPES.includes(t))).map((t) => (
            <button key={t} onClick={() => { setOpen(false); onPick(t); }} className="w-full flex items-center gap-2 px-3 py-2 text-sm text-gray-700 hover:bg-gray-50 text-left">
              <span className={`w-6 h-6 rounded-lg flex items-center justify-center shrink-0 ${STEP_META[t].color}`}>{STEP_META[t].icon()}</span>
              {STEP_META[t].label}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

function StepCard({ step, missing, stat, visited, selected, onClick }: {
  step: BotStep; missing: string | null; stat?: NodeStat; visited: number; selected: boolean; onClick: () => void;
}) {
  const meta = STEP_META[step.type];
  const summary = stepSummary(step);
  return (
    <button id={`step-${step.id}`} onClick={onClick}
      className={`w-full text-left bg-white rounded-2xl border px-4 py-3 flex gap-3 transition-shadow hover:shadow-sm ${
        selected ? "border-brand-500 ring-2 ring-brand-200" : missing ? "border-amber-300" : "border-gray-200"}`}>
      <span className={`w-9 h-9 rounded-full flex items-center justify-center shrink-0 ${meta.color}`}>{meta.icon("w-4 h-4")}</span>
      <span className="min-w-0 flex-1">
        <span className="block text-[10px] font-semibold uppercase tracking-wide text-gray-400">{meta.label}</span>
        {step.name && <span className="block text-sm font-semibold text-gray-900">{step.name}</span>}
        {step.type !== "end" && summary && (
          <span className={`block text-xs whitespace-pre-wrap line-clamp-3 ${step.name ? "text-gray-500 mt-0.5" : "text-sm text-gray-800 font-medium"}`}>{summary}</span>
        )}
        {missing && <span className="flex items-center gap-1 text-[11px] text-amber-700 mt-1"><AlertTriangle className="w-3 h-3" /> Falta {missing}</span>}
        {(visited > 0 || stat) && (
          <span className="flex items-center gap-2 mt-1.5 text-[11px] text-gray-500">
            {stat?.now ? <span className="px-1.5 py-0.5 rounded-full bg-brand-50 text-brand-700 font-medium">{stat.now} aqui agora</span> : null}
            {visited > 0 && <span>{visited} passaram</span>}
            {stat?.ended ? <span>· {stat.ended} pararam aqui</span> : null}
          </span>
        )}
      </span>
      <MoreVertical className="w-4 h-4 text-gray-300 shrink-0" />
    </button>
  );
}

function JumpChip({ label, onGo }: { label: string; onGo: () => void }) {
  return (
    <button onClick={onGo} className="flex items-center gap-1.5 text-xs text-purple-700 bg-purple-50 hover:bg-purple-100 border border-purple-100 rounded-full px-3 py-1.5 max-w-full">
      <CornerDownRight className="w-3.5 h-3.5 shrink-0" />
      <span className="truncate">Segue para «{label}»</span>
    </button>
  );
}

const End = () => <p className="flex items-center gap-1 text-xs text-gray-400"><Flag className="w-3 h-3" /> Fim</p>;

// ── Editor ───────────────────────────────────────────────────────────────────

export function BotEditor({ bot, onSaved }: { bot: Bot; onSaved: () => Promise<Bot | null> }) {
  const router = useRouter();

  const [saved, setSaved] = useState<BotStep[]>(() => withIds(bot.actions));
  const [graph, setGraph] = useState<BotGraph>(() => toGraph(saved));
  const [selected, setSelected] = useState<string | null>(null);
  const [tabs, setTabs] = useState<Record<string, string>>({});
  const [flash, setFlash] = useState<string | null>(null);
  const [dirty, setDirty] = useState(false);

  const [name, setName] = useState(bot.name);
  const [description, setDescription] = useState(bot.description ?? "");
  const [descOpen, setDescOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [onlyPhones, setOnlyPhones] = useState((bot.conditions?.onlyPhones ?? []).join("\n"));
  const [reminders, setReminders] = useState<BotReminder[]>(bot.conditions?.reminders ?? []);
  const [giveUpSeconds, setGiveUpSeconds] = useState(bot.conditions?.giveUpSeconds);
  const [stageId, setStageId] = useState(bot.conditions?.stageId ?? "");
  const [activeOnSave, setActiveOnSave] = useState(bot.active);
  // Bot novo (ainda não salvo) e gatilho: dá para trocar enquanto ninguém está no meio do fluxo
  const isNew = !bot.id;
  const [trigger, setTrigger] = useState(bot.trigger);
  const canChangeTrigger = bot.stats.active === 0;
  const isMeetingBot = trigger === "MEETING_SCHEDULED";
  const isStageBot = trigger === "LEAD_STAGE_ENTERED";
  const [templates, setTemplates] = useState<WaTemplate[]>([]);
  const [tplError, setTplError] = useState("");
  const [stages, setStages] = useState<Stage[]>([]);
  const [runs, setRuns] = useState<BotRun[]>([]);
  const [stepStats, setStepStats] = useState<BotStepStats>({ runs: [], visited: {}, tracked: 0 });
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [testPhone, setTestPhone] = useState("");
  const [testMsg, setTestMsg] = useState("");

  const reset = useCallback((actions: BotStep[]) => {
    const s = withIds(actions);
    setSaved(s);
    setGraph(toGraph(s));
    setDirty(false);
  }, []);

  useEffect(() => { reset(bot.actions); setActiveOnSave(bot.active); }, [bot.id]); // eslint-disable-line react-hooks/exhaustive-deps

  const loadRuns = useCallback(() => {
    if (!bot.id) return;
    botsApi.runs(bot.id).then(setRuns).catch(() => {});
    botsApi.stepStats(bot.id).then(setStepStats).catch(() => {});
  }, [bot.id]);

  useEffect(() => {
    fetchTemplates().then((all) => setTemplates(all.filter((t) => t.status === "APPROVED"))).catch((e) => setTplError(e.message));
    authFetch("/api/v1/pipelines", { headers: { Authorization: `Bearer ${localStorage.getItem("access_token") ?? ""}` } })
      .then((r) => (r.ok ? r.json() : []))
      .then((pipes: any[]) => setStages((pipes[0]?.stages ?? []).map((s: any) => ({ id: s.id, name: s.name, position: s.position }))))
      .catch(() => {});
    loadRuns();
    const t = setInterval(loadRuns, 30000);
    return () => clearInterval(t);
  }, [loadRuns]);

  useEffect(() => {
    if (!dirty) return;
    const warn = (e: BeforeUnloadEvent) => { e.preventDefault(); e.returnValue = ""; };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty]);

  const change = (fn: (g: BotGraph) => BotGraph) => { setGraph(fn); setDirty(true); };
  const touch = () => setDirty(true);
  const setStep = (id: string, patch: Partial<BotStep>) =>
    change((g) => ({ ...g, nodes: g.nodes.map((n) => (n.id === id ? ({ ...n, ...patch } as BotStep) : n)) }));
  const setLink = (id: string, handle: string, target: string | null) =>
    change((g) => ({ ...g, links: { ...g.links, [linkKey(id, handle)]: { target, implicit: false } } }));

  const byId = useMemo(() => new Map(graph.nodes.map((n) => [n.id!, n])), [graph]);
  const layout = useMemo(() => {
    const l = flowLayout(graph);
    // Caminhos compartilhados na ordem em que estão no bot (os passos novos por último)
    const pos = new Map(saved.map((s, i) => [s.id, i]));
    const at = (id: string) => pos.get(id) ?? Infinity;
    return { ...l, blocks: [...l.blocks].sort((a, b) => at(a) - at(b)) };
  }, [graph, saved]);
  const nodeStats = useMemo(() => statsByNode(saved, stepStats.runs), [saved, stepStats]);
  const total = useMemo(() => stepStats.runs.reduce((a, s) => a + s.count, 0), [stepStats]);

  // O que falta para ligar
  const missing = useMemo(() => {
    const list: { text: string; id?: string }[] = [];
    if (!trigger) list.push({ text: "Escolha o que inicia o bot" });
    if (trigger && !isMeetingBot && graph.nodes.some((n) => MEETING_STEP_TYPES.includes(n.type)))
      list.push({ text: "Os passos de reunião só funcionam com o gatilho \"Reunião agendada\"" });
    if (isStageBot && !stageId) list.push({ text: "Escolha a etapa do funil que dispara o bot" });
    if (!graph.start) list.push({ text: "Adicione pelo menos um passo depois do gatilho" });
    for (const n of graph.nodes) {
      const m = missingOf(n, stages);
      if (m) list.push({ text: `${shortTitle(n)}: ${m}`, id: n.id });
    }
    return list;
  }, [graph, stages, isStageBot, isMeetingBot, stageId, trigger]);
  const complete = missing.length === 0;

  const goTo = (id: string) => {
    const el = document.getElementById(`step-${id}`) ?? document.getElementById(`bloco-${id}`);
    el?.scrollIntoView({ behavior: "smooth", block: "center" });
    setFlash(id);
    setTimeout(() => setFlash((f) => (f === id ? null : f)), 1600);
  };

  /** Abre o passo: mostra a aba do desvio em que ele está e rola até ele. */
  const openStep = (id: string) => {
    const opened: Record<string, string> = {};
    let cur = id;
    for (let k = 0; k < 50; k++) {
      const parent = graph.nodes.find((n) => outputsOf(n).some((o) => linkOf(graph, n.id!, o.handle).target === cur));
      if (!parent || layout.isJump(cur)) break;
      const h = outputsOf(parent).find((o) => linkOf(graph, parent.id!, o.handle).target === cur)!.handle;
      if (!isLinear(parent)) opened[parent.id!] = h;
      cur = parent.id!;
    }
    setTabs((t) => ({ ...t, ...opened }));
    setSelected(id);
    setTimeout(() => goTo(id), 50);
  };

  const add = (from: string | null, handle: string, type: StepType) => {
    const id = newStepId();
    change((g) => insertStep(g, from, handle, { ...NEW_STEP[type](), id } as BotStep));
    if (from && !isLinear(byId.get(from)!)) setTabs((t) => ({ ...t, [from]: handle }));
    setSelected(id);
  };

  const remove = (id: string) => {
    const n = byId.get(id);
    if (!n) return;
    const msg = isLinear(n) || n.type === "end"
      ? "Excluir este passo? Quem chegava nele segue para o passo seguinte."
      : "Excluir este passo? Os desvios dele somem, e quem chegava nele passa a encerrar o bot.";
    if (!confirm(msg)) return;
    change((g) => deleteStep(g, id));
    setSelected(null);
  };

  const save = async () => {
    setError("");
    if (!name.trim()) { setError("Dê um nome ao bot."); return; }
    if (!trigger) { setError("Escolha o que inicia o bot antes de salvar."); return; }
    const willBeActive = activeOnSave && complete;
    let actions: BotStep[];
    try {
      // Com sessões em andamento, cada passo salvo fica na mesma posição do array
      actions = bot.stats.active > 0 ? toStepsStable(graph, saved) : toSteps(graph);
    } catch (e: any) {
      setError(e.message);
      return;
    }
    if (bot.active && !willBeActive) {
      const why = activeOnSave ? "Ainda falta completar o fluxo, então o bot vai ser salvo desligado." : "O bot vai ser salvo desligado.";
      if (!confirm(`${why}${bot.stats.active ? ` Isso encerra ${bot.stats.active} sessão(ões) em andamento.` : ""} Continuar?`)) return;
    }
    setSaving(true);
    try {
      const body = {
        name, description, actions, active: willBeActive, trigger,
        conditions: { onlyPhones: onlyPhones.split(/[\n,;]+/).map((p) => p.trim()).filter(Boolean), reminders, giveUpSeconds, ...(isStageBot && stageId ? { stageId } : {}) },
      };
      if (isNew) {
        // Bot novo: cria e passa a editar o salvo
        const created = await botsApi.create(body);
        setDirty(false);
        router.replace(`/dashboard/bots/editor?id=${created.id}`);
        return;
      }
      await botsApi.update(bot.id, body);
      const fresh = await onSaved();
      reset(fresh?.actions ?? actions);
      setActiveOnSave(fresh?.active ?? willBeActive);
      loadRuns();
    } catch (e: any) {
      setError(e.message);
    } finally {
      setSaving(false);
    }
  };

  const runTest = async () => {
    setTestMsg("");
    if (dirty || isNew) { setTestMsg("Salve antes de testar: o teste roda os passos salvos."); return; }
    try {
      await botsApi.test(bot.id, testPhone);
      setTestMsg("Teste iniciado: acompanhe a conversa no WhatsApp do CRM.");
      setTimeout(loadRuns, 1500);
    } catch (e: any) {
      setTestMsg(e.message);
    }
  };

  const back = () => {
    if (dirty && !confirm("Sair sem salvar as mudanças?")) return;
    router.push("/dashboard/bots");
  };

  /** Nome de um caminho compartilhado: uma espera sem nome leva junto o passo seguinte ("Esperar 30 s e Momento da marca"). */
  const jumpLabel = (id: string) => {
    const n = byId.get(id);
    if (!n) return "";
    const next = n.type === "wait" && !n.name ? linkOf(graph, id, "next").target : null;
    const after = next ? byId.get(next) : undefined;
    return after ? `${shortTitle(n)}, depois ${shortTitle(after)}` : shortTitle(n);
  };

  // ── Desenho do fluxo ──
  const countInline = (id: string | null, seen = new Set<string>()): number => {
    if (!id || layout.isJump(id) || seen.has(id)) return 0;
    seen.add(id);
    const n = byId.get(id);
    if (!n) return 0;
    return 1 + outputsOf(n).reduce((a, o) => a + countInline(linkOf(graph, id, o.handle).target, seen), 0);
  };

  /** Desenha a partir da saída `handle` de `from` (null = gatilho) até o fim, um atalho ou os desvios. */
  const renderFrom = (from: string | null, handle: string, seen: Set<string>): JSX.Element => {
    const target = from === null ? graph.start : linkOf(graph, from, handle).target;
    const plus = <AddButton meeting={isMeetingBot} onPick={(t) => add(from, handle, t)} />;
    if (!target) {
      return <div className="flex flex-col items-center"><AddButton meeting={isMeetingBot} label="Adicionar passo" onPick={(t) => add(from, handle, t)} /><End /></div>;
    }
    const n = byId.get(target);
    if (!n) return <End />;
    if ((from !== null && layout.isJump(target)) || seen.has(target)) {
      return <div className="flex flex-col items-center">{plus}<JumpChip label={jumpLabel(target)} onGo={() => goTo(target)} /></div>;
    }
    return <>{plus}{renderNode(n, new Set(seen).add(target))}</>;
  };

  const renderNode = (n: BotStep, seen: Set<string>): JSX.Element => {
    const id = n.id!;
    const card = (
      <div className={`rounded-2xl ${flash === id ? "ring-4 ring-purple-200" : ""}`}>
        <StepCard step={n} missing={missingOf(n, stages)} stat={nodeStats[id]} visited={stepStats.visited[id] ?? 0}
          selected={selected === id} onClick={() => setSelected(id)} />
      </div>
    );
    if (n.type === "end") return <>{card}<div className="flex flex-col items-center mt-2"><End /></div></>;
    if (isLinear(n)) return <>{card}{renderFrom(id, "next", seen)}</>;

    const outs = outputsOf(n);
    const cur = tabs[id] && outs.some((o) => o.handle === tabs[id]) ? tabs[id] : outs[0]?.handle;
    return (
      <>
        {card}
        <div className="flex justify-center"><div className="w-px h-3 bg-gray-200" /></div>
        <div className="bg-gray-50 border border-gray-100 rounded-2xl p-3">
          <div className="flex flex-wrap justify-center gap-1 mb-1">
            {outs.map((o) => {
              const t = linkOf(graph, id, o.handle).target;
              const k = countInline(t);
              const suffix = !t ? "fim" : layout.isJump(t) && k === 0 ? "↪" : String(k);
              return (
                <button key={o.handle} onClick={() => setTabs((s) => ({ ...s, [id]: o.handle }))}
                  className={`text-xs px-2.5 py-1 rounded-full border ${cur === o.handle ? "bg-white border-gray-300 shadow-sm font-semibold " + KIND_TONE[o.kind] : "border-transparent text-gray-500 hover:bg-white/70"}`}>
                  {o.label} <span className="font-normal text-gray-400">· {suffix}</span>
                </button>
              );
            })}
          </div>
          {cur && <div key={cur}>{renderFrom(id, cur, seen)}</div>}
        </div>
      </>
    );
  };

  const sel = selected ? byId.get(selected) : undefined;
  const triggerMissing = !trigger || (isStageBot && !stageId);

  return (
    <div className="fixed inset-0 z-40 bg-gray-50 overflow-y-auto text-gray-900">
      <div className="max-w-6xl mx-auto px-4 sm:px-6 pt-5 pb-28">
        <button onClick={back} className="flex items-center gap-1 text-sm text-gray-500 hover:text-gray-800"><ArrowLeft className="w-4 h-4" /> Bots</button>
        <div className="flex items-center gap-3 mt-2 flex-wrap">
          <h1 className="text-2xl font-bold text-gray-900">{isNew ? "Novo bot" : "Editar bot"}</h1>
          {!isNew && <span className={`text-[11px] font-medium px-2 py-0.5 rounded-full ${bot.active ? "bg-green-100 text-green-700" : "bg-yellow-100 text-yellow-700"}`}>{bot.active ? "Ativo" : "Desligado"}</span>}
          {bot.stats.active > 0 && <span className="text-[11px] font-medium px-2 py-0.5 rounded-full bg-brand-50 text-brand-700">{bot.stats.active} agora no fluxo</span>}
        </div>
        <p className="text-sm text-gray-500 mt-1">O gatilho e o que acontece depois, de cima para baixo.</p>

        <div className="mt-5 grid grid-cols-1 lg:grid-cols-[340px_minmax(0,1fr)] gap-5 items-start">
          {/* Coluna da esquerda */}
          <div className="space-y-4 lg:sticky lg:top-5">
            <div className="bg-white border border-gray-200 rounded-2xl p-4 space-y-3">
              <label className="block text-sm font-semibold text-gray-800">Nome do bot</label>
              <input value={name} onChange={(e) => { setName(e.target.value); touch(); }} placeholder="Ex.: Boas-vindas de quem preencheu o site" className={inp} />
              <div className="border border-gray-200 rounded-xl">
                <button onClick={() => setDescOpen((v) => !v)} className="w-full flex items-center gap-2 px-3 py-2.5 text-left">
                  <span className="min-w-0 flex-1">
                    <span className="block text-sm font-semibold text-gray-800">Descrição</span>
                    <span className="block text-xs text-gray-500 truncate">{description || "Opcional: para que serve este bot"}</span>
                  </span>
                  <ChevronDown className={`w-4 h-4 text-gray-400 transition-transform ${descOpen ? "rotate-180" : ""}`} />
                </button>
                {descOpen && <div className="px-3 pb-3"><textarea rows={3} value={description} onChange={(e) => { setDescription(e.target.value); touch(); }} className={inp} /></div>}
              </div>
            </div>

            {bot.stats.active > 0 && (
              <div className="bg-amber-50 border border-amber-200 rounded-2xl p-4 flex gap-2.5">
                <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
                <div className="text-xs text-amber-900 space-y-1">
                  <p className="text-sm font-semibold">{bot.stats.active} pessoa(s) no meio deste fluxo agora</p>
                  <p>Ao salvar, cada passo fica na mesma posição: quem está num passo excluído sai do fluxo e um passo novo só vale para quem ainda vai passar por aquele ponto.</p>
                </div>
              </div>
            )}

            {!complete && (
              <div className="bg-amber-50 border border-amber-200 rounded-2xl p-4">
                <p className="text-sm font-semibold text-gray-900">Antes de ligar, falta:</p>
                <ul className="mt-2 space-y-1.5">
                  {missing.map((m, k) => (
                    <li key={k} className="flex gap-2 text-xs text-gray-800">
                      <span className="w-1.5 h-1.5 rounded-full bg-amber-500 shrink-0 mt-1.5" />
                      {m.id ? <button onClick={() => openStep(m.id!)} className="text-left hover:underline">{m.text}</button> : <span>{m.text}</span>}
                    </li>
                  ))}
                </ul>
                <p className="text-[11px] text-gray-500 mt-2">Dá para salvar assim: o bot fica desligado até ficar completo.</p>
              </div>
            )}

            <div className="bg-white border border-gray-200 rounded-2xl">
              <button onClick={() => setSettingsOpen((v) => !v)} className="w-full flex items-center gap-3 px-4 py-3 text-left">
                <span className="w-8 h-8 rounded-full bg-gray-100 flex items-center justify-center shrink-0"><Settings className="w-4 h-4 text-gray-500" /></span>
                <span className="min-w-0 flex-1">
                  <span className="block text-sm font-semibold text-gray-800">Configurações</span>
                  <span className="block text-xs text-gray-500 truncate">
                    {isMeetingBot ? "" : `${reminders.length ? `${reminders.length} lembrete(s) para quem não responde` : "Sem lembretes"} · `}
                    {onlyPhones.trim() ? "só números de teste" : "todos os leads do gatilho"}
                  </span>
                </span>
                <ChevronDown className={`w-4 h-4 text-gray-400 transition-transform ${settingsOpen ? "rotate-180" : ""}`} />
              </button>
              {settingsOpen && (
                <div className="px-4 pb-4 space-y-4">
                  {!isMeetingBot && (
                    <div className="space-y-2">
                      <p className="flex items-center gap-1.5 text-xs font-semibold text-gray-700"><Repeat className="w-3.5 h-3.5" /> Lembretes para quem não respondeu</p>
                      <p className="text-[11px] text-gray-500">
                        Valem para toda pergunta do bot, contando a partir dela. Numa pergunta com botões, o texto vai com os mesmos botões.
                        Lembrete não sai entre 21h e 9h (vai para as 9h). Se responder um template, o bot repete a pergunta.
                      </p>
                      <ReminderFields
                        reminders={reminders}
                        giveUpSeconds={giveUpSeconds}
                        onChange={(patch) => {
                          if (patch.reminders) setReminders(patch.reminders);
                          if (patch.giveUpSeconds !== undefined) setGiveUpSeconds(patch.giveUpSeconds);
                          touch();
                        }}
                        templates={templates}
                        tplError={tplError}
                      />
                    </div>
                  )}
                  <div className="space-y-1.5">
                    <p className="text-xs font-semibold text-gray-700">Só disparar para estes números</p>
                    <textarea rows={2} value={onlyPhones} onChange={(e) => { setOnlyPhones(e.target.value); touch(); }} placeholder="+55 85 99999-0000 (um por linha)" className={inp} />
                    <p className="text-[11px] text-gray-500">Vazio = todos os leads do gatilho. Se alguém do time escrever na conversa, o bot para.</p>
                  </div>
                </div>
              )}
            </div>

            <div className="bg-white border border-gray-200 rounded-2xl p-4 flex gap-3">
              <button role="switch" aria-checked={activeOnSave && complete} disabled={!complete}
                onClick={() => { setActiveOnSave((v) => !v); touch(); }}
                className={`relative w-10 h-6 rounded-full shrink-0 transition-colors disabled:opacity-40 ${activeOnSave && complete ? "bg-brand-600" : "bg-gray-200"}`}>
                <span className={`absolute top-0.5 w-5 h-5 rounded-full bg-white shadow transition-all ${activeOnSave && complete ? "left-[18px]" : "left-0.5"}`} />
              </button>
              <div>
                <p className="text-sm font-semibold text-gray-800">Ligar ao salvar</p>
                <p className="text-xs text-gray-500">
                  {!complete ? "Complete o fluxo para poder ligar. Até lá o bot fica salvo desligado."
                    : activeOnSave ? "Ligado: quem cair no gatilho depois de salvar entra no fluxo."
                    : "Desligado: ninguém novo entra no fluxo."}
                </p>
              </div>
            </div>

            <div className="bg-white border border-gray-200 rounded-2xl p-4 space-y-2">
              <p className="flex items-center gap-1.5 text-sm font-semibold text-gray-800"><FlaskConical className="w-4 h-4 text-amber-600" /> Testar</p>
              <div className="flex items-center gap-2">
                <input value={testPhone} onChange={(e) => setTestPhone(e.target.value)} placeholder="Rodar agora para o número…" className={inp} />
                <button onClick={runTest} disabled={!testPhone.trim()} className="flex items-center gap-1.5 px-3 py-2 text-sm font-medium text-white bg-amber-500 rounded-lg hover:bg-amber-600 disabled:opacity-40 shrink-0">
                  <Send className="w-3.5 h-3.5" /> Testar
                </button>
              </div>
              <p className="text-[11px] text-gray-500">O teste roda os passos salvos, mesmo com o bot desligado.{isMeetingBot && " Usa a próxima reunião marcada desse número (agende uma pelo link antes)."}</p>
              {testMsg && <p className="text-xs text-gray-700">{testMsg}</p>}
            </div>

            <div className="bg-white border border-gray-200 rounded-2xl p-4">
              <p className="text-sm font-semibold text-gray-800 mb-2">Últimas sessões <span className="font-normal text-xs text-gray-400">· {total} no total, sem testes</span></p>
              {runs.length === 0 ? (
                <p className="text-xs text-muted-foreground">Nenhuma ainda.</p>
              ) : (
                <ul className="divide-y divide-gray-50 text-xs max-h-72 overflow-y-auto">
                  {runs.map((r) => {
                    const st = RUN_STATUS[r.status] ?? { label: r.status, cls: "bg-gray-100 text-gray-600" };
                    const atId = saved[r.stepIndex]?.type === "goto" ? landAt(saved, r.stepIndex) : saved[r.stepIndex]?.id;
                    const at = atId ? byId.get(atId) : undefined;
                    return (
                      <li key={r.id} className="py-2 flex items-center gap-2 cursor-pointer hover:bg-gray-50" onClick={() => at && openStep(at.id!)}
                        title={r.lastError ?? (at ? `Passo: ${stepTitle(at)}` : "")}>
                        <span className="font-medium text-gray-800 truncate">{r.contact?.name ?? "Contato removido"}</span>
                        {r.isTest && <span className="text-[10px] px-1.5 py-0.5 rounded bg-amber-50 text-amber-700">teste</span>}
                        <span className="ml-auto text-muted-foreground shrink-0">{new Date(r.startedAt).toLocaleString("pt-BR", { dateStyle: "short", timeStyle: "short" })}</span>
                        <span className={`px-2 py-0.5 rounded-full shrink-0 ${st.cls}`}>{st.label}</span>
                      </li>
                    );
                  })}
                </ul>
              )}
            </div>
          </div>

          {/* Fluxo */}
          <div className="bg-white border border-gray-200 rounded-2xl p-4 sm:p-5 min-w-0">
            <div className="flex items-start gap-2">
              <div>
                <p className="text-base font-semibold text-gray-900">Fluxo</p>
                <p className="text-xs text-gray-500 mt-0.5">Clique num passo para mudar, ou no + para pôr outro ali. Nas perguntas, cada resposta abre um caminho nas abas.</p>
              </div>
              {complete && <span className="ml-auto shrink-0 text-[11px] font-medium px-2 py-0.5 rounded-full border border-green-200 text-green-700 bg-green-50">Fluxo completo</span>}
            </div>

            <div className="mt-4 max-w-xl mx-auto">
              <div className={`rounded-2xl border px-4 py-3 flex gap-3 ${triggerMissing ? "border-amber-300 bg-amber-50/40" : "border-gray-200"}`}>
                <span className="w-9 h-9 rounded-full bg-purple-50 text-purple-600 flex items-center justify-center shrink-0"><Zap className="w-4 h-4" /></span>
                <div className="min-w-0 flex-1">
                  <p className="text-[10px] font-semibold uppercase tracking-wide text-gray-400">Quando</p>
                  {canChangeTrigger ? (
                    <>
                      <select value={trigger} onChange={(e) => { setTrigger(e.target.value); touch(); }}
                        className={`${inp} mt-1 font-semibold`}>
                        <option value="">Escolha o que inicia o bot…</option>
                        {TRIGGER_OPTIONS.map((t) => <option key={t.id} value={t.id}>{t.label}</option>)}
                      </select>
                      <p className="text-[11px] text-gray-500 mt-1">
                        {TRIGGER_OPTIONS.find((t) => t.id === trigger)?.hint ?? "Só entra quem fizer o gatilho com o bot ligado."}
                      </p>
                    </>
                  ) : (
                    <p className="text-sm font-semibold text-gray-900" title="Com gente no meio do fluxo, o gatilho não muda">{triggerLabelOf(trigger) || bot.triggerLabel}</p>
                  )}
                  {isStageBot && (
                    <>
                      <select value={stageId} onChange={(e) => { setStageId(e.target.value); touch(); }} className={`${inp} mt-2`}>
                        <option value="">Escolha a etapa…</option>
                        {stages.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
                      </select>
                      <p className="text-[11px] text-gray-500 mt-1">Dispara quando alguém do time arrasta um card para esta etapa (uma vez a cada 24h por contato).</p>
                    </>
                  )}
                </div>
              </div>

              {renderFrom(null, "start", new Set())}

              {layout.blocks.length > 0 && (
                <div className="mt-8 space-y-6">
                  <div>
                    <p className="text-sm font-semibold text-gray-900">Caminhos compartilhados</p>
                    <p className="text-xs text-gray-500">Passos em que chegam vários caminhos do fluxo (os atalhos «Segue para» levam até aqui).</p>
                  </div>
                  {layout.blocks.map((h) => {
                    const n = byId.get(h);
                    if (!n) return null;
                    const inc = layout.inc[h] ?? 0;
                    return (
                      <div key={h} id={`bloco-${h}`} className={`bg-gray-50 border border-gray-100 rounded-2xl p-3 ${flash === h ? "ring-4 ring-purple-200" : ""}`}>
                        <p className="text-xs font-semibold text-gray-700 px-1">{jumpLabel(h)}</p>
                        <p className="text-[11px] text-gray-500 px-1 mb-2">
                          {inc === 0 ? RULE_STEPS[h] ?? "Nenhum caminho do fluxo chega aqui" : `${inc} caminhos chegam aqui`}
                        </p>
                        {renderNode(n, new Set([h]))}
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </div>
        </div>
      </div>

      {/* Salvar */}
      <div className="fixed bottom-4 right-4 sm:right-6 z-40 flex items-center gap-2 bg-white border border-gray-200 rounded-2xl shadow-lg p-2">
        {error && <p className="text-xs text-red-600 max-w-xs px-2" title={error}>{error}</p>}
        {dirty && !error && <span className="text-xs text-amber-600 px-2 whitespace-nowrap">Mudanças não salvas</span>}
        <button onClick={back} className="px-4 py-2 text-sm font-medium text-gray-700 rounded-xl hover:bg-gray-100">Cancelar</button>
        <button onClick={save} disabled={saving || (!isNew && !dirty && activeOnSave === bot.active)}
          className="flex items-center gap-2 px-4 py-2 text-sm font-semibold text-white bg-brand-600 rounded-xl hover:bg-brand-700 disabled:opacity-50">
          {saving && <Loader2 className="w-4 h-4 animate-spin" />} {activeOnSave && complete ? "Salvar bot" : "Salvar desligado"}
        </button>
      </div>

      {/* Painel do passo */}
      {sel && (
        <div className="fixed inset-0 z-50 flex justify-end bg-black/20" onMouseDown={(e) => { if (e.target === e.currentTarget) setSelected(null); }}>
          <aside className="w-full max-w-[440px] h-full bg-white shadow-xl flex flex-col">
            <div className="flex items-start gap-3 px-5 pt-5 pb-3 border-b border-gray-100">
              <span className={`w-9 h-9 rounded-full flex items-center justify-center shrink-0 ${STEP_META[sel.type].color}`}>{STEP_META[sel.type].icon("w-4 h-4")}</span>
              <div className="min-w-0 flex-1">
                <p className="text-base font-semibold text-gray-900">{STEP_META[sel.type].label}</p>
                <p className="text-xs text-gray-500">{stepStats.visited[sel.id!] ?? 0} sessões passaram por aqui{nodeStats[sel.id!]?.now ? ` · ${nodeStats[sel.id!].now} aqui agora` : ""}</p>
              </div>
              <button onClick={() => setSelected(null)} className="p-1.5 rounded-lg hover:bg-gray-100" title="Fechar"><X className="w-4 h-4 text-gray-500" /></button>
            </div>
            <div className="flex-1 overflow-y-auto px-5 py-4 space-y-4">
              <div className="space-y-1">
                <label className="text-xs font-semibold text-gray-600">Nome do passo (opcional)</label>
                <input value={sel.name ?? ""} onChange={(e) => setStep(sel.id!, { name: e.target.value })} placeholder="Ex.: Pergunta do momento da marca" className={inp} />
              </div>
              <StepFields
                step={sel}
                set={(patch) => setStep(sel.id!, patch)}
                templates={templates}
                tplError={tplError}
                stages={stages}
                onAddButton={() => (sel.type === "send_buttons" || sel.type === "wait_reply") && setStep(sel.id!, { buttons: [...(sel.buttons ?? []), { title: "" }] })}
                onRemoveButton={(k) => change((g) => removeButton(g, sel.id!, k))}
                meeting={isMeetingBot}
              />

              {outputsOf(sel).length > 0 && (
                <div className="space-y-2 pt-1">
                  <p className="text-xs font-semibold text-gray-600">{isLinear(sel) ? "Depois deste passo" : "Para onde vai cada resposta"}</p>
                  {outputsOf(sel).map((o) => (
                    <label key={o.handle} className="flex items-center gap-2 text-xs text-gray-600">
                      <span className={`w-32 shrink-0 truncate font-medium ${KIND_TONE[o.kind]}`} title={o.label}>{o.label}</span>
                      <select value={linkOf(graph, sel.id!, o.handle).target ?? ""} onChange={(e) => setLink(sel.id!, o.handle, e.target.value || null)}
                        className="flex-1 min-w-0 px-2 py-1.5 text-sm text-gray-900 border border-gray-200 rounded-lg bg-white">
                        <option value="">Encerrar o bot</option>
                        {graph.nodes.filter((n) => n.id !== sel.id).map((n) => <option key={n.id} value={n.id}>{listLabel(n)}</option>)}
                      </select>
                    </label>
                  ))}
                  <p className="text-[11px] text-gray-500">Para pôr um passo novo num caminho, use o + no fluxo.</p>
                </div>
              )}

              {Object.keys(nodeStats[sel.id!]?.by ?? {}).length > 0 && (
                <div className="text-xs text-gray-500 space-y-0.5">
                  <p className="font-semibold text-gray-600">Sessões neste passo</p>
                  {Object.entries(nodeStats[sel.id!]!.by).map(([s, k]) => <p key={s}>{RUN_STATUS[s]?.label ?? s}: {k}</p>)}
                </div>
              )}
            </div>
            <div className="flex items-center gap-2 px-5 py-3 border-t border-gray-100">
              <button onClick={() => remove(sel.id!)} className="flex items-center gap-1.5 text-sm text-red-600 px-2 py-1.5 rounded-lg hover:bg-red-50">
                <Trash2 className="w-4 h-4" /> Excluir passo
              </button>
              <button onClick={() => setSelected(null)} className="ml-auto px-4 py-2 text-sm font-semibold text-white bg-brand-600 rounded-xl hover:bg-brand-700">Pronto</button>
            </div>
          </aside>
        </div>
      )}
    </div>
  );
}
