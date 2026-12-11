"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import {
  ArrowLeft, BookOpen, Check, ChevronDown, FileText, Globe, GraduationCap, HelpCircle, Instagram, Link2, Loader2, MessageCircle,
  MessageSquareText, Pencil, Plus, RefreshCw, RotateCcw, Send, Sparkles, Trash2, Type, UserRound, X,
} from "lucide-react";
import api from "@/lib/api";

type Mode = "off" | "suggest" | "auto";
type Tone = "proximo" | "profissional" | "descontraido";
type Kind = "TEXT" | "QA" | "PAGE" | "SITE";
type Model = "claude-haiku-5-5" | "claude-sonnet-5-5";

interface Config {
  name: string; tone: Tone; revealAi: boolean; instructions: string;
  channels: { whatsapp: Mode; instagram: Mode };
  model: Model;
  followUp: { enabled: boolean; firstMinutes: number; secondHours: number };
}
interface Usage {
  model: string; inputTokens: number; cacheReadTokens: number; cacheWriteTokens: number; outputTokens: number; costUsd: number;
}
interface MonthUsage { replies: number; costUsd: number; byFeature: Record<string, { replies: number; costUsd: number }> }
interface Channel { key: "whatsapp" | "instagram"; label: string; detail: string; connected: boolean; mode: Mode }
interface Source {
  id: string; kind: Kind; title: string; url: string | null; pages: number; status: string;
  error: string | null; content: string; createdAt: string; updatedAt: string;
}
interface ChatMsg { from: "client" | "agent"; text: string; usage?: Usage }
// Pergunta que a IA não soube responder (a equipe ensina a resposta)
interface Gap { id: string; question: string; contactName: string | null; conversationId: string | null; createdAt: string }
type EditorValue = { kind: Kind; id?: string; title: string; content: string; url: string; gapId?: string };

const ago = (iso: string) => {
  const days = Math.floor((Date.now() - new Date(iso).getTime()) / 86_400_000);
  return days <= 0 ? "hoje" : days === 1 ? "ontem" : days === 2 ? "anteontem" : `há ${days} dias`;
};

const DOLAR = 5.5; // conversão aproximada para mostrar em reais
const brl = (usd: number) => (usd * DOLAR).toLocaleString("pt-BR", { style: "currency", currency: "BRL", minimumFractionDigits: 2, maximumFractionDigits: usd * DOLAR < 0.1 ? 4 : 2 });
const MODELS: { value: Model; label: string; hint: string }[] = [
  { value: "claude-haiku-5-5", label: "Haiku", hint: "Mais barato. Cerca de R$ 0,01 por resposta." },
  { value: "claude-sonnet-5-5", label: "Sonnet", hint: "Mais caprichado. Cerca de R$ 0,05 a 0,17 por resposta." },
];
const modelLabel = (m: string) => (m.includes("sonnet") ? "Sonnet" : m.includes("haiku") ? "Haiku" : m);

const TONES: { value: Tone; label: string }[] = [
  { value: "proximo", label: "Próximo" },
  { value: "profissional", label: "Profissional" },
  { value: "descontraido", label: "Descontraído" },
];

const MODES: { value: Mode; label: string; hint: string; soon?: boolean }[] = [
  { value: "off", label: "Desligada", hint: "A IA não participa desse canal." },
  { value: "suggest", label: "Sugere respostas", hint: "O botão Sugerir resposta usa o roteiro e a base." },
  { value: "auto", label: "Responde sozinha", hint: "Ela atende sozinha quem chama direto e assume o lead do formulário quando ele responde o template. Quem já é cliente ou já falou com a equipe fica de fora. Sai da conversa quando alguém da equipe escreve." },
];

const KINDS: { kind: Kind; label: string; icon: typeof Type; hint: string }[] = [
  { kind: "TEXT", label: "Texto", icon: Type, hint: "Sobre a Dua, serviços, regras" },
  { kind: "QA", label: "Pergunta e resposta", icon: MessageSquareText, hint: "Uma dúvida que sempre aparece" },
  { kind: "PAGE", label: "Página", icon: Link2, hint: "Uma página de um site" },
  { kind: "SITE", label: "Site", icon: Globe, hint: "O site inteiro, até 20 páginas" },
];
const kindInfo = (k: Kind) => KINDS.find((x) => x.kind === k)!;

const errMsg = (e: any, fallback: string) => {
  const m = e?.response?.data?.message;
  return Array.isArray(m) ? m.join(" ") : m || fallback;
};

export default function AgenteIaPage() {
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState("");
  const [config, setConfig] = useState<Config | null>(null);
  const [saved, setSaved] = useState<Config | null>(null);
  const [channels, setChannels] = useState<Channel[]>([]);
  const [sources, setSources] = useState<Source[]>([]);
  const [usage, setUsage] = useState<MonthUsage | null>(null);
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState("");
  const [editor, setEditor] = useState<EditorValue | null>(null);
  const [gaps, setGaps] = useState<Gap[]>([]);

  const load = useCallback(async () => {
    try {
      const { data } = await api.get("/ai-agent");
      setConfig(data.config); setSaved(data.config); setChannels(data.channels); setSources(data.knowledge); setUsage(data.usage ?? null); setGaps(data.gaps ?? []);
      setLoadError("");
    } catch (e) {
      setLoadError(errMsg(e, "Não consegui carregar o Agente de IA."));
    } finally {
      setLoading(false);
    }
  }, []);
  useEffect(() => { load(); }, [load]);

  const flash = (msg: string) => { setNotice(msg); setTimeout(() => setNotice(""), 2500); };

  const dirty = !!config && !!saved && JSON.stringify({ ...config, channels: null }) !== JSON.stringify({ ...saved, channels: null });

  const saveConfig = async (patch?: Partial<Config>) => {
    if (!config) return;
    setSaving(true);
    try {
      const body = patch ?? { name: config.name, tone: config.tone, revealAi: config.revealAi, instructions: config.instructions, model: config.model, followUp: config.followUp };
      const { data } = await api.put("/ai-agent/config", body);
      setSaved(data);
      setConfig((c) => (c ? { ...c, ...(patch ?? {}), channels: data.channels } : data));
      flash("Salvo");
    } catch (e) {
      flash(errMsg(e, "Não consegui salvar."));
    } finally {
      setSaving(false);
    }
  };

  const setMode = async (key: Channel["key"], mode: Mode) => {
    if (!config) return;
    if (mode === "auto" && !confirm("Ligar a IA para responder sozinha os contatos novos desse canal? No WhatsApp ela entra no lugar do bot de pré-qualificação e assume o lead do formulário quando ele responde o template. Quem já é cliente ou já falou com a equipe fica de fora.")) return;
    const channelsNext = { ...config.channels, [key]: mode };
    setChannels((cs) => cs.map((c) => (c.key === key ? { ...c, mode } : c)));
    await saveConfig({ channels: channelsNext } as Partial<Config>);
  };

  const removeSource = async (s: Source) => {
    if (!confirm(`Remover "${s.title}" da base? A IA deixa de consultar essa fonte.`)) return;
    try {
      await api.delete(`/ai-agent/knowledge/${s.id}`);
      setSources((xs) => xs.filter((x) => x.id !== s.id));
    } catch (e) { flash(errMsg(e, "Não consegui remover.")); }
  };

  const refreshSource = async (s: Source) => {
    try {
      flash("Lendo de novo…");
      const { data } = await api.post(`/ai-agent/knowledge/${s.id}/refresh`);
      setSources((xs) => xs.map((x) => (x.id === s.id ? { ...x, ...data } : x)));
      flash("Atualizado");
    } catch (e) { flash(errMsg(e, "Não consegui ler o endereço.")); }
  };

  const dismissGap = async (g: Gap) => {
    setGaps((xs) => xs.filter((x) => x.id !== g.id));
    try { await api.post(`/ai-agent/gaps/${g.id}/dismiss`); }
    catch (e) { setGaps((xs) => [g, ...xs]); flash(errMsg(e, "Não consegui dispensar.")); }
  };

  if (loading) {
    return <div className="h-full flex items-center justify-center text-gray-400"><Loader2 className="w-6 h-6 animate-spin" /></div>;
  }
  if (loadError || !config) {
    return (
      <div className="h-full flex flex-col items-center justify-center gap-3 p-6 text-center">
        <p className="text-sm text-gray-600">{loadError}</p>
        <button onClick={() => { setLoading(true); load(); }} className="px-4 py-2 rounded-full bg-brand-600 text-white text-sm font-semibold">Tentar de novo</button>
      </div>
    );
  }

  const activeChannels = channels.filter((c) => c.mode !== "off").length;

  return (
    <div className="h-full overflow-y-auto bg-gray-50">
      <header className="sticky top-0 z-10 bg-white border-b border-gray-200 px-4 py-3 flex items-center gap-3">
        <Link href="/dashboard/conversas" className="p-2 -ml-2 rounded-full hover:bg-gray-100 text-gray-700" aria-label="Voltar para Conversas">
          <ArrowLeft className="w-5 h-5" />
        </Link>
        <h1 className="text-lg font-bold text-gray-900 flex-1">Agente de IA</h1>
        {notice && <span className="text-xs font-semibold text-brand-700 bg-brand-50 px-3 py-1 rounded-full">{notice}</span>}
      </header>

      <div className="max-w-6xl mx-auto p-4 lg:p-6 grid gap-6 lg:grid-cols-[minmax(0,1fr)_400px] items-start">
        <div className="space-y-6 min-w-0">
          <div className="flex gap-3 items-start bg-brand-50 border border-brand-100 rounded-2xl p-4">
            <span className="w-9 h-9 rounded-xl bg-white flex items-center justify-center shrink-0"><Sparkles className="w-5 h-5 text-brand-600" /></span>
            <p className="text-sm text-gray-700">
              Escolha em quais canais a IA ajuda, como ela fala e o que ela sabe. Teste ao lado antes de ligar.
              Para ela <b>responder sozinha</b>, abra a conversa e toque em <b>✨ IA</b> no topo: ela atende só ali e para quando alguém da equipe escrever.
            </p>
          </div>

          {usage && (
            <div className="bg-white border border-gray-200 rounded-2xl p-4 flex items-center gap-4">
              <div className="flex-1 min-w-0">
                <p className="text-xs font-bold tracking-wide text-gray-500 uppercase">Gasto de IA neste mês</p>
                <p className="text-xl font-bold text-gray-900 mt-0.5">{brl(usage.costUsd)}</p>
                <p className="text-xs text-gray-500">
                  {usage.replies} {usage.replies === 1 ? "resposta" : "respostas"}
                  {usage.byFeature.test ? ` · ${usage.byFeature.test.replies} no teste` : ""}
                  {usage.byFeature.suggest ? ` · ${usage.byFeature.suggest.replies} sugestões` : ""}
                </p>
              </div>
              <p className="text-[11px] text-gray-400 text-right max-w-[140px]">US$ {usage.costUsd.toFixed(4)} · dólar a R$ {DOLAR.toFixed(2).replace(".", ",")}</p>
            </div>
          )}

          {/* Onde a IA atende */}
          <section>
            <h2 className="text-xs font-bold tracking-wide text-gray-500 uppercase mb-2">Onde a IA atende</h2>
            <div className="space-y-2">
              {channels.map((c) => (
                <ChannelCard key={c.key} channel={c} onMode={(m) => setMode(c.key, m)} disabled={saving} />
              ))}
            </div>
            {activeChannels === 0 && <p className="text-xs text-gray-500 mt-2">A IA ainda não está ligada em nenhum canal.</p>}
          </section>

          {/* Jeito de falar */}
          <section className="bg-white border border-gray-200 rounded-2xl p-4 space-y-4">
            <div>
              <h2 className="text-base font-bold text-gray-900">Quem ela é</h2>
              <p className="text-xs text-gray-500">Vale para o teste ao lado e para o Sugerir resposta.</p>
            </div>
            <div>
              <span className="text-xs font-semibold text-gray-600">Modelo</span>
              <div className="mt-1 grid grid-cols-2 gap-2">
                {MODELS.map((m) => (
                  <button key={m.value} onClick={() => setConfig({ ...config, model: m.value })}
                    className={`text-left px-3 py-2 rounded-xl border ${config.model === m.value ? "border-brand-500 bg-brand-50" : "border-gray-200 hover:bg-gray-50"}`}>
                    <span className={`block text-sm font-semibold ${config.model === m.value ? "text-brand-700" : "text-gray-800"}`}>{m.label}</span>
                    <span className="block text-xs text-gray-500">{m.hint}</span>
                  </button>
                ))}
              </div>
            </div>
            <label className="block">
              <span className="text-xs font-semibold text-gray-600">Nome na conversa</span>
              <input value={config.name} maxLength={40} onChange={(e) => setConfig({ ...config, name: e.target.value })}
                className="mt-1 w-full border border-gray-200 rounded-xl px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-brand-500" />
            </label>
            <div>
              <span className="text-xs font-semibold text-gray-600">Tom</span>
              <div className="mt-1 flex flex-wrap gap-2">
                {TONES.map((t) => (
                  <button key={t.value} onClick={() => setConfig({ ...config, tone: t.value })}
                    className={`px-3 py-1.5 rounded-full text-sm border ${config.tone === t.value ? "border-brand-500 bg-brand-50 text-brand-700 font-semibold" : "border-gray-200 text-gray-600 hover:bg-gray-50"}`}>
                    {t.label}
                  </button>
                ))}
              </div>
            </div>
            <label className="flex items-start gap-3 cursor-pointer">
              <input type="checkbox" checked={config.revealAi} onChange={(e) => setConfig({ ...config, revealAi: e.target.checked })}
                className="mt-0.5 w-4 h-4 accent-brand-600" />
              <span className="text-sm text-gray-700">
                Se perguntarem, diz que é uma assistente virtual
                <span className="block text-xs text-gray-500">Desligado: não se apresenta como IA, mas nunca nega se perguntarem.</span>
              </span>
            </label>
            {config.followUp && (
              <div className="rounded-xl border border-gray-200 p-3 space-y-2">
                <label className="flex items-start gap-3 cursor-pointer">
                  <input type="checkbox" checked={config.followUp.enabled}
                    onChange={(e) => setConfig({ ...config, followUp: { ...config.followUp, enabled: e.target.checked } })}
                    className="mt-0.5 w-4 h-4 accent-brand-600" />
                  <span className="text-sm text-gray-700">
                    Lembrete quando o cliente para de responder
                    <span className="block text-xs text-gray-500">No máximo 2 lembretes, só entre 8h e 21h e dentro das 24h do WhatsApp. Se o cliente responder, a conversa segue normal.</span>
                  </span>
                </label>
                {config.followUp.enabled && (
                  <div className="flex flex-wrap items-center gap-2 pl-7 text-sm text-gray-700">
                    <span>1º depois de</span>
                    <select value={config.followUp.firstMinutes}
                      onChange={(e) => setConfig({ ...config, followUp: { ...config.followUp, firstMinutes: Number(e.target.value) } })}
                      className="border border-gray-200 rounded-lg px-2 py-1 text-sm">
                      {[15, 30, 60, 120, 240].map((m) => <option key={m} value={m}>{m < 60 ? `${m} min` : `${m / 60} h`}</option>)}
                    </select>
                    <span>· 2º depois de</span>
                    <select value={config.followUp.secondHours}
                      onChange={(e) => setConfig({ ...config, followUp: { ...config.followUp, secondHours: Number(e.target.value) } })}
                      className="border border-gray-200 rounded-lg px-2 py-1 text-sm">
                      {[3, 6, 12, 20].map((h) => <option key={h} value={h}>{h} h</option>)}
                    </select>
                  </div>
                )}
              </div>
            )}
            <label className="block">
              <span className="text-xs font-semibold text-gray-600">Roteiro: o que perguntar e quando chamar a equipe</span>
              <textarea value={config.instructions} onChange={(e) => setConfig({ ...config, instructions: e.target.value })} rows={9}
                className="mt-1 w-full border border-gray-200 rounded-xl px-3 py-2 text-sm leading-relaxed focus:outline-none focus:ring-2 focus:ring-brand-500" />
            </label>
            <div className="flex justify-end gap-2">
              {dirty && <button onClick={() => setConfig({ ...saved!, channels: config.channels })} className="px-4 py-2 rounded-full text-sm text-gray-600 hover:bg-gray-100">Desfazer</button>}
              <button onClick={() => saveConfig()} disabled={!dirty || saving}
                className="px-4 py-2 rounded-full bg-brand-600 text-white text-sm font-semibold disabled:opacity-40 inline-flex items-center gap-2">
                {saving && <Loader2 className="w-4 h-4 animate-spin" />}Salvar
              </button>
            </div>
          </section>

          {/* O que a IA sabe */}
          <section>
            <div className="flex items-center justify-between mb-2">
              <h2 className="text-xs font-bold tracking-wide text-gray-500 uppercase">O que a IA sabe</h2>
              <AddMenu onPick={(kind) => setEditor({ kind, title: "", content: "", url: "" })} />
            </div>
            {gaps.length > 0 && (
              <GapsCard gaps={gaps} onDismiss={dismissGap}
                onTeach={(g) => setEditor({ kind: "QA", title: g.question, content: "", url: "", gapId: g.id })} />
            )}
            {sources.length === 0 ? (
              <div className="bg-white border border-dashed border-gray-300 rounded-2xl p-6 text-center">
                <BookOpen className="w-6 h-6 text-brand-500 mx-auto" />
                <p className="text-sm font-semibold text-gray-800 mt-2">A base está vazia</p>
                <p className="text-xs text-gray-500 mt-1">Adicione o site da Dua, os serviços e as dúvidas que sempre aparecem. A IA só responde com o que está aqui.</p>
              </div>
            ) : (
              <div className="space-y-2">
                {sources.map((s) => (
                  <SourceCard key={s.id} source={s}
                    onEdit={() => setEditor({ kind: s.kind, id: s.id, title: s.title, content: s.content, url: s.url ?? "" })}
                    onRefresh={() => refreshSource(s)} onRemove={() => removeSource(s)} />
                ))}
              </div>
            )}
          </section>
        </div>

        <TestChat config={config} onGap={(g) => setGaps((xs) => [g, ...xs.filter((x) => x.id !== g.id)])} onSpent={(u) => setUsage((cur) => {
          const base = cur ?? { replies: 0, costUsd: 0, byFeature: {} };
          const t = base.byFeature.test ?? { replies: 0, costUsd: 0 };
          return { replies: base.replies + 1, costUsd: base.costUsd + u.costUsd, byFeature: { ...base.byFeature, test: { replies: t.replies + 1, costUsd: t.costUsd + u.costUsd } } };
        })} />
      </div>

      {editor && (
        <SourceEditor
          value={editor}
          onClose={() => setEditor(null)}
          onSaved={(s, isNew) => {
            setSources((xs) => (isNew ? [s, ...xs] : xs.map((x) => (x.id === s.id ? { ...x, ...s } : x))));
            if (editor.gapId) setGaps((xs) => xs.filter((x) => x.id !== editor.gapId));
            setEditor(null);
            flash(editor.gapId ? "Ensinado: a IA já usa essa resposta" : isNew ? "Fonte adicionada" : "Fonte salva");
          }}
        />
      )}
    </div>
  );
}

function ChannelCard({ channel, onMode, disabled }: { channel: Channel; onMode: (m: Mode) => void; disabled: boolean }) {
  const Icon = channel.key === "whatsapp" ? MessageCircle : Instagram;
  const current = MODES.find((m) => m.value === channel.mode) ?? MODES[0];
  return (
    <div className="bg-white border border-gray-200 rounded-2xl p-4">
      <div className="flex items-center gap-3">
        <span className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 ${channel.key === "whatsapp" ? "bg-green-50 text-green-600" : "bg-pink-50 text-pink-600"}`}>
          <Icon className="w-5 h-5" />
        </span>
        <div className="flex-1 min-w-0">
          <p className="text-sm font-semibold text-gray-900">{channel.label}</p>
          <p className="text-xs text-gray-500 truncate">{channel.detail}</p>
        </div>
        {channel.mode !== "off" && <span className="text-[11px] font-semibold text-green-700 bg-green-50 px-2 py-0.5 rounded-full">Ligada</span>}
      </div>
      {channel.connected ? (
        <div className="mt-3 grid grid-cols-3 gap-1 bg-gray-100 rounded-xl p-1" role="radiogroup" aria-label={`IA no ${channel.label}`}>
          {MODES.map((m) => (
            <button key={m.value} role="radio" aria-checked={channel.mode === m.value} disabled={disabled || m.soon}
              onClick={() => onMode(m.value)}
              className={`px-2 py-1.5 rounded-lg text-xs font-semibold leading-tight ${channel.mode === m.value ? "bg-white text-gray-900 shadow-sm" : "text-gray-500 hover:text-gray-800"} disabled:cursor-not-allowed ${m.soon ? "opacity-50" : ""}`}>
              {m.label}{m.soon && <span className="block text-[10px] font-normal">em breve</span>}
            </button>
          ))}
        </div>
      ) : (
        <p className="mt-3 text-xs text-gray-500">Conecte o canal primeiro para ligar a IA nele.</p>
      )}
      {channel.connected && <p className="mt-2 text-xs text-gray-500">{current.hint}</p>}
    </div>
  );
}

function GapsCard({ gaps, onTeach, onDismiss }: { gaps: Gap[]; onTeach: (g: Gap) => void; onDismiss: (g: Gap) => void }) {
  const [all, setAll] = useState(false);
  const shown = all ? gaps : gaps.slice(0, 3);
  return (
    <div className="bg-white border border-amber-200 rounded-2xl p-4 mb-3">
      <p className="flex items-center gap-2 text-sm font-bold text-gray-900">
        <HelpCircle className="w-4 h-4 text-amber-600" />A IA não soube responder
        <span className="text-[11px] font-semibold text-amber-800 bg-amber-100 px-2 py-0.5 rounded-full">{gaps.length}</span>
      </p>
      <p className="text-xs text-gray-500 mt-0.5">Perguntas dos últimos 30 dias em que a IA chamou a equipe por não saber. Ensine a resposta e ela passa a responder sozinha.</p>
      <div className="mt-3 space-y-2">
        {shown.map((g) => (
          <div key={g.id} className="bg-gray-50 rounded-xl p-3">
            <p className="text-sm text-gray-800 whitespace-pre-wrap break-words">{g.question}</p>
            <p className="text-[11px] text-gray-500 mt-1">{g.contactName || "Cliente"}, {ago(g.createdAt)}</p>
            <div className="flex justify-end gap-2 mt-2">
              <button onClick={() => onDismiss(g)} className="px-3 py-1.5 rounded-full text-xs font-semibold text-gray-600 hover:bg-gray-200">Dispensar</button>
              <button onClick={() => onTeach(g)} className="px-3 py-1.5 rounded-full text-xs font-semibold bg-brand-600 text-white hover:bg-brand-700 inline-flex items-center gap-1">
                <GraduationCap className="w-3.5 h-3.5" />Ensinar resposta
              </button>
            </div>
          </div>
        ))}
      </div>
      {gaps.length > 3 && (
        <button onClick={() => setAll(!all)} className="mt-2 text-xs font-semibold text-brand-700 hover:underline">
          {all ? "Mostrar menos" : `Ver todas (${gaps.length})`}
        </button>
      )}
    </div>
  );
}

function AddMenu({ onPick }: { onPick: (k: Kind) => void }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent) => { if (!ref.current?.contains(e.target as Node)) setOpen(false); };
    document.addEventListener("mousedown", close);
    return () => document.removeEventListener("mousedown", close);
  }, [open]);
  return (
    <div className="relative" ref={ref}>
      <button onClick={() => setOpen(!open)} className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-white border border-gray-200 text-sm font-semibold text-gray-800 hover:bg-gray-50">
        <Plus className="w-4 h-4" />Adicionar<ChevronDown className="w-3.5 h-3.5 text-gray-400" />
      </button>
      {open && (
        <div className="absolute right-0 top-full mt-2 w-72 bg-white border border-gray-200 rounded-2xl shadow-xl z-20 p-1.5">
          {KINDS.map(({ kind, label, icon: Icon, hint }) => (
            <button key={kind} onClick={() => { setOpen(false); onPick(kind); }}
              className="w-full flex items-center gap-3 px-3 py-2.5 rounded-xl hover:bg-gray-50 text-left">
              <Icon className="w-4 h-4 text-gray-500 shrink-0" />
              <span className="min-w-0"><span className="block text-sm text-gray-900">{label}</span><span className="block text-xs text-gray-500">{hint}</span></span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

function SourceCard({ source, onEdit, onRefresh, onRemove }: { source: Source; onEdit: () => void; onRefresh: () => void; onRemove: () => void }) {
  const info = kindInfo(source.kind);
  const Icon = source.kind === "QA" ? MessageSquareText : source.kind === "TEXT" ? FileText : info.icon;
  const isWeb = source.kind === "PAGE" || source.kind === "SITE";
  const detail = isWeb
    ? `${source.url?.replace(/^https?:\/\//, "").replace(/\/$/, "")}${source.kind === "SITE" ? ` · ${source.pages} ${source.pages === 1 ? "página" : "páginas"}` : ""}`
    : source.kind === "QA" ? source.content : `${source.content.length.toLocaleString("pt-BR")} caracteres`;
  return (
    <div className="bg-white border border-gray-200 rounded-2xl p-4 flex items-start gap-3">
      <span className="w-9 h-9 rounded-xl bg-brand-50 text-brand-600 flex items-center justify-center shrink-0"><Icon className="w-4 h-4" /></span>
      <div className="flex-1 min-w-0">
        <p className="text-sm font-semibold text-gray-900 truncate">{source.title}</p>
        <p className="text-xs text-gray-500 line-clamp-2 break-words">{detail}</p>
        <span className="inline-flex items-center gap-1 mt-1.5 text-[11px] font-semibold text-green-700 bg-green-50 px-2 py-0.5 rounded-full">
          <Check className="w-3 h-3" />{info.label} · Pronta
        </span>
      </div>
      <div className="flex items-center gap-0.5 shrink-0">
        {isWeb
          ? <IconBtn title="Ler de novo" onClick={onRefresh}><RefreshCw className="w-4 h-4" /></IconBtn>
          : <IconBtn title="Editar" onClick={onEdit}><Pencil className="w-4 h-4" /></IconBtn>}
        <IconBtn title="Remover" onClick={onRemove}><Trash2 className="w-4 h-4" /></IconBtn>
      </div>
    </div>
  );
}

function IconBtn({ title, onClick, children }: { title: string; onClick: () => void; children: React.ReactNode }) {
  return <button title={title} aria-label={title} onClick={onClick} className="p-2 rounded-full text-gray-400 hover:text-gray-800 hover:bg-gray-100">{children}</button>;
}

function SourceEditor({ value, onClose, onSaved }: {
  value: EditorValue;
  onClose: () => void;
  onSaved: (s: Source, isNew: boolean) => void;
}) {
  const [v, setV] = useState(value);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const info = kindInfo(v.kind);
  const isWeb = v.kind === "PAGE" || v.kind === "SITE";

  const submit = async () => {
    setBusy(true); setError("");
    try {
      const { data } = v.gapId
        ? await api.post(`/ai-agent/gaps/${v.gapId}/teach`, { question: v.title, answer: v.content })
        : v.id
        ? await api.patch(`/ai-agent/knowledge/${v.id}`, { title: v.title, content: v.content })
        : await api.post("/ai-agent/knowledge", { kind: v.kind, title: v.title, content: v.content, url: v.url });
      onSaved(data, !v.id);
    } catch (e) {
      setError(errMsg(e, "Não consegui salvar."));
    } finally {
      setBusy(false);
    }
  };

  const canSave = isWeb ? !!v.url.trim() : !!v.title.trim() && !!v.content.trim();

  return (
    <div className="fixed inset-0 z-50 bg-black/30 flex items-end sm:items-center justify-center p-0 sm:p-4" onMouseDown={(e) => { if (e.target === e.currentTarget && !busy) onClose(); }}>
      <div className="bg-white w-full sm:max-w-lg rounded-t-3xl sm:rounded-3xl p-5 space-y-4 max-h-[90vh] overflow-y-auto">
        <div className="flex items-center justify-between">
          <h3 className="text-base font-bold text-gray-900">{v.gapId ? "Ensinar resposta" : `${v.id ? "Editar" : "Adicionar"} · ${info.label}`}</h3>
          <button onClick={onClose} disabled={busy} className="p-2 -mr-2 rounded-full hover:bg-gray-100 text-gray-500" aria-label="Fechar"><X className="w-5 h-5" /></button>
        </div>
        {isWeb ? (
          <>
            <label className="block">
              <span className="text-xs font-semibold text-gray-600">Endereço</span>
              <input value={v.url} onChange={(e) => setV({ ...v, url: e.target.value })} placeholder={v.kind === "SITE" ? "duacriativa.com.br" : "duacriativa.com.br/servicos"} inputMode="url"
                className="mt-1 w-full border border-gray-200 rounded-xl px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-brand-500" />
            </label>
            <label className="block">
              <span className="text-xs font-semibold text-gray-600">Nome (opcional)</span>
              <input value={v.title} onChange={(e) => setV({ ...v, title: e.target.value })} placeholder="Usa o título da página"
                className="mt-1 w-full border border-gray-200 rounded-xl px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-brand-500" />
            </label>
            <p className="text-xs text-gray-500">{v.kind === "SITE" ? "Lê a página inicial e até 19 páginas linkadas nela. Pode levar alguns segundos." : "Lê o texto dessa página."}</p>
          </>
        ) : (
          <>
            <label className="block">
              <span className="text-xs font-semibold text-gray-600">{v.kind === "QA" ? "Pergunta" : "Título"}</span>
              <input value={v.title} onChange={(e) => setV({ ...v, title: e.target.value })}
                placeholder={v.kind === "QA" ? "Vocês atendem marcas de fora de Fortaleza?" : "Serviços e como trabalhamos"}
                className="mt-1 w-full border border-gray-200 rounded-xl px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-brand-500" />
            </label>
            <label className="block">
              <span className="text-xs font-semibold text-gray-600">{v.kind === "QA" ? "Resposta" : "Texto"}</span>
              <textarea value={v.content} onChange={(e) => setV({ ...v, content: e.target.value })} rows={v.kind === "QA" ? 4 : 10}
                placeholder={v.kind === "QA" ? "Sim, atendemos marcas do Brasil todo, com reuniões on-line." : "Cole aqui o que a IA precisa saber."}
                className="mt-1 w-full border border-gray-200 rounded-xl px-3 py-2 text-sm leading-relaxed focus:outline-none focus:ring-2 focus:ring-brand-500" />
            </label>
          </>
        )}
        {v.gapId && <p className="text-xs text-gray-500">Ajuste a pergunta se quiser deixar mais geral. A resposta entra na base como Pergunta e resposta.</p>}
        {error && <p className="text-sm text-red-600">{error}</p>}
        <div className="flex justify-end gap-2">
          <button onClick={onClose} disabled={busy} className="px-4 py-2 rounded-full text-sm text-gray-600 hover:bg-gray-100">Cancelar</button>
          <button onClick={submit} disabled={!canSave || busy} className="px-4 py-2 rounded-full bg-brand-600 text-white text-sm font-semibold disabled:opacity-40 inline-flex items-center gap-2">
            {busy && <Loader2 className="w-4 h-4 animate-spin" />}{busy && isWeb ? "Lendo…" : v.gapId ? "Ensinar" : v.id ? "Salvar" : "Adicionar"}
          </button>
        </div>
      </div>
    </div>
  );
}

function TestChat({ config, onSpent, onGap }: { config: Config; onSpent: (u: Usage) => void; onGap: (g: Gap) => void }) {
  const [msgs, setMsgs] = useState<ChatMsg[]>([]);
  const [model, setModel] = useState<Model>(config.model);
  useEffect(() => { setModel(config.model); }, [config.model]);
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [handoff, setHandoff] = useState<"" | "team" | "unknown">("");
  const [error, setError] = useState("");
  const end = useRef<HTMLDivElement>(null);
  useEffect(() => { end.current?.scrollIntoView({ block: "end" }); }, [msgs, busy]);

  const send = async () => {
    const t = text.trim();
    if (!t || busy) return;
    const next = [...msgs, { from: "client" as const, text: t }];
    setMsgs(next); setText(""); setBusy(true); setError("");
    try {
      // Usa o que está na tela, mesmo antes de salvar
      const { data } = await api.post("/ai-agent/test", {
        messages: next,
        config: { name: config.name, tone: config.tone, revealAi: config.revealAi, instructions: config.instructions, model },
      });
      const bubbles: string[] = data.bubbles ?? [];
      // Balões chegam um de cada vez, como no WhatsApp
      for (let i = 0; i < bubbles.length; i++) {
        if (i > 0) await new Promise((r) => setTimeout(r, 700));
        const last = i === bubbles.length - 1;
        setMsgs((m) => [...m, { from: "agent", text: bubbles[i], usage: last ? data.usage : undefined }]);
      }
      setHandoff(data.unknown ? "unknown" : data.handoff ? "team" : "");
      if (data.gap) onGap(data.gap);
      if (data.usage) onSpent(data.usage);
    } catch (e) {
      setError(errMsg(e, "A IA não respondeu."));
    } finally {
      setBusy(false);
    }
  };

  const reset = () => { setMsgs([]); setHandoff(""); setError(""); };
  const spent = msgs.reduce((a, m) => a + (m.usage?.costUsd ?? 0), 0);

  return (
    <section className="bg-white border border-gray-200 rounded-2xl flex flex-col h-[560px] lg:h-[calc(100vh-120px)] lg:sticky lg:top-[76px] overflow-hidden">
      <div className="px-4 py-3 border-b border-gray-100 flex items-center gap-3">
        <span className="w-9 h-9 rounded-full bg-brand-100 text-brand-700 flex items-center justify-center"><Sparkles className="w-4 h-4" /></span>
        <div className="flex-1 min-w-0">
          <p className="text-sm font-semibold text-gray-900 truncate">Teste</p>
          <p className="text-xs text-gray-500 truncate">{spent > 0 ? `Custou ${brl(spent)}` : "Nada é enviado."}</p>
        </div>
        <div className="flex bg-gray-100 rounded-full p-0.5" role="radiogroup" aria-label="Modelo do teste">
          {MODELS.map((m) => (
            <button key={m.value} role="radio" aria-checked={model === m.value} onClick={() => setModel(m.value)}
              className={`px-2.5 py-1 rounded-full text-xs font-semibold ${model === m.value ? "bg-white text-gray-900 shadow-sm" : "text-gray-500"}`}>{m.label}</button>
          ))}
        </div>
        {msgs.length > 0 && <IconBtn title="Recomeçar" onClick={reset}><RotateCcw className="w-4 h-4" /></IconBtn>}
      </div>
      <div className="flex-1 overflow-y-auto px-3 py-4 space-y-1.5 bg-[#efeae2]">
        {msgs.length === 0 && (
          <div className="text-center text-xs text-gray-600 bg-white/80 rounded-xl px-3 py-2 mx-auto max-w-[260px]">
            Escreva como se fosse um cliente chegando pelo anúncio. Ex.: &ldquo;Oi, vi o anúncio de vocês&rdquo;
          </div>
        )}
        {msgs.map((m, i) => (
          <div key={i} className={`flex flex-wrap ${m.from === "client" ? "justify-end" : "justify-start"}`}>
            <div className={`max-w-[85%] px-3 py-1.5 rounded-xl text-sm whitespace-pre-wrap shadow-sm ${m.from === "client" ? "bg-[#d9fdd3] text-gray-900 rounded-tr-sm" : "bg-white text-gray-900 rounded-tl-sm"}`}>
              {m.from === "agent" && i > 0 && msgs[i - 1].from !== "agent" && <span className="block text-[11px] font-semibold text-brand-600">{config.name}</span>}
              {m.text}
            </div>
            {m.usage && (
              <p className="basis-full text-[10px] text-gray-500 mt-0.5 ml-1" title={`Entrada ${m.usage.inputTokens} · cache ${m.usage.cacheReadTokens} lidos / ${m.usage.cacheWriteTokens} gravados · saída ${m.usage.outputTokens}`}>
                {modelLabel(m.usage.model)} · {(m.usage.inputTokens + m.usage.cacheReadTokens + m.usage.cacheWriteTokens + m.usage.outputTokens).toLocaleString("pt-BR")} tokens
                {m.usage.cacheReadTokens > 0 ? " (com cache)" : ""} · {brl(m.usage.costUsd)}
              </p>
            )}
          </div>
        ))}
        {busy && (
          <div className="flex justify-start"><div className="bg-white px-3 py-2 rounded-xl text-xs text-gray-500 shadow-sm">digitando…</div></div>
        )}
        {handoff && !busy && (
          <div className="flex items-center gap-2 text-xs text-amber-800 bg-amber-50 border border-amber-200 rounded-xl px-3 py-2 mx-auto max-w-[300px]">
            <UserRound className="w-4 h-4 shrink-0" />
            {handoff === "unknown"
              ? <span>A IA não soube responder e chamaria a equipe. A pergunta foi para <b>A IA não soube responder</b>.</span>
              : "Aqui a IA chamaria alguém da equipe."}
          </div>
        )}
        {error && <p className="text-xs text-red-600 text-center">{error}</p>}
        <div ref={end} />
      </div>
      <div className="p-2 border-t border-gray-100 flex items-end gap-2">
        <textarea value={text} onChange={(e) => setText(e.target.value)} rows={1} placeholder="Mensagem do cliente"
          onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); send(); } }}
          className="flex-1 min-w-0 resize-none border border-gray-200 rounded-3xl px-4 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-brand-500" style={{ minHeight: 40, maxHeight: 120 }} />
        <button onClick={send} disabled={!text.trim() || busy} aria-label="Enviar como cliente"
          className="w-10 h-10 rounded-full bg-brand-600 text-white flex items-center justify-center disabled:opacity-40 shrink-0">
          {busy ? <Loader2 className="w-4 h-4 animate-spin" /> : <Send className="w-4 h-4" />}
        </button>
      </div>
    </section>
  );
}
