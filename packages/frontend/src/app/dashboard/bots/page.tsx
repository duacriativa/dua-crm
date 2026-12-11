"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { Plus, Bot, MoreHorizontal, X, Copy, Trash2, Pencil, FlaskConical, Loader2, Search, ChevronRight, ArrowUpDown, Zap } from "lucide-react";
import { InstagramRules } from "@/components/instagram/instagram-rules";
import { Bot as BotFlow, botsApi } from "@/components/bots/bot-api";
import { TEMPLATE_GROUPS } from "@/components/bots/bot-templates";

type Filter = "all" | "on" | "off";
type Sort = "recent" | "name" | "entered";

const SORT_LABEL: Record<Sort, string> = { recent: "Criados por último", name: "Nome (A–Z)", entered: "Mais entradas" };

const fmtWhen = (iso: string | null) =>
  iso ? new Date(iso).toLocaleString("pt-BR", { day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit" }).replace(",", "") : "Ainda não rodou";

function Switch({ on, onClick, busy }: { on: boolean; onClick: () => void; busy?: boolean }) {
  return (
    <button
      role="switch"
      aria-checked={on}
      disabled={busy}
      onClick={(e) => { e.stopPropagation(); onClick(); }}
      className={`relative w-10 h-6 rounded-full transition-colors shrink-0 disabled:opacity-60 ${on ? "bg-brand-600" : "bg-gray-200"}`}
    >
      <span className={`absolute top-0.5 left-0.5 w-5 h-5 rounded-full bg-white shadow transition-transform ${on ? "translate-x-4" : ""}`} />
    </button>
  );
}

export default function BotsPage() {
  const [bots, setBots] = useState<BotFlow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [showNew, setShowNew] = useState(false);
  const [tplQuery, setTplQuery] = useState("");
  const [openMenu, setOpenMenu] = useState<string | null>(null);
  const [toggling, setToggling] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState<Filter>("all");
  const [sort, setSort] = useState<Sort>("recent");
  const router = useRouter();
  const openEditor = (id: string) => router.push(`/dashboard/bots/editor?id=${id}`);
  const startNew = (tpl: string) => router.push(`/dashboard/bots/editor?novo=${tpl}`);

  const load = useCallback(() => {
    botsApi.list()
      .then((data) => { setBots(data); setError(""); })
      .catch((e) => setError(e.message))
      .finally(() => setLoading(false));
  }, []);

  // Contadores mudam sozinhos enquanto os bots rodam
  useEffect(() => {
    load();
    const t = setInterval(load, 20000);
    return () => clearInterval(t);
  }, [load]);

  useEffect(() => {
    if (!openMenu) return;
    const close = () => setOpenMenu(null);
    window.addEventListener("click", close);
    return () => window.removeEventListener("click", close);
  }, [openMenu]);

  const toggleStatus = async (bot: BotFlow) => {
    if (bot.active && bot.stats.active > 0 && !confirm(`Desligar encerra ${bot.stats.active} sessão(ões) em andamento. Continuar?`)) return;
    setToggling(bot.id);
    try {
      await botsApi.update(bot.id, { active: !bot.active });
      load();
    } catch (e: any) {
      // Ligar falha quando o fluxo está incompleto: o editor mostra o que falta
      if (!bot.active && confirm(`${e.message}\n\nAbrir o bot para completar?`)) openEditor(bot.id);
      else if (bot.active) alert(e.message);
    } finally {
      setToggling(null);
    }
  };

  const deleteBot = async (bot: BotFlow) => {
    if (!confirm(`Excluir o bot "${bot.name}" e o histórico de sessões?`)) return;
    await botsApi.remove(bot.id).catch((e) => alert(e.message));
    load();
  };

  const duplicateBot = async (bot: BotFlow) => {
    await botsApi.create({ name: `${bot.name} (cópia)`, description: bot.description, trigger: bot.trigger, conditions: bot.conditions, actions: bot.actions, active: false })
      .catch((e) => alert(e.message));
    load();
  };

  const shown = useMemo(() => {
    const q = query.trim().toLowerCase();
    const list = bots.filter((b) =>
      (filter === "all" || (filter === "on" ? b.active : !b.active)) &&
      (!q || `${b.name} ${b.description ?? ""} ${b.triggerLabel}`.toLowerCase().includes(q)));
    return list.sort((a, b) =>
      sort === "name" ? a.name.localeCompare(b.name, "pt-BR")
        : sort === "entered" ? (b.stats.entered30d ?? 0) - (a.stats.entered30d ?? 0)
        : b.createdAt.localeCompare(a.createdAt));
  }, [bots, query, filter, sort]);

  const counts = { all: bots.length, on: bots.filter((b) => b.active).length, off: bots.filter((b) => !b.active).length };

  const tplGroups = useMemo(() => {
    const q = tplQuery.trim().toLowerCase();
    return TEMPLATE_GROUPS
      .map((g) => ({ ...g, items: g.items.filter((i) => !q || `${i.name} ${i.description}`.toLowerCase().includes(q)) }))
      .filter((g) => g.items.length);
  }, [tplQuery]);

  const cols = "md:grid md:grid-cols-[minmax(0,1fr)_110px_190px_150px_130px_36px] md:items-center md:gap-4";

  return (
    <div className="h-full bg-gray-50 overflow-y-auto">
      <div className="p-4 sm:p-6 max-w-6xl">
        <div className="flex items-start justify-between gap-4 mb-5">
          <div>
            <h1 className="text-2xl font-bold text-gray-900">Bots & Automações</h1>
            <p className="text-sm text-muted-foreground mt-0.5">Os fluxos automáticos de atendimento e vendas no WhatsApp, num só lugar.</p>
          </div>
          <button
            onClick={() => { setTplQuery(""); setShowNew(true); }}
            className="flex items-center gap-2 px-4 py-2.5 text-sm font-semibold text-white bg-brand-600 rounded-xl hover:bg-brand-700 transition-colors shrink-0"
          >
            <Plus className="w-4 h-4" /> Criar bot
          </button>
        </div>

        {/* Busca, filtro e ordem */}
        <div className="flex flex-wrap items-center gap-2 mb-4">
          <div className="relative flex-1 min-w-[200px] max-w-sm">
            <Search className="w-4 h-4 text-gray-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
            <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Buscar bot"
              className="w-full pl-10 pr-3 py-2.5 text-sm bg-white border border-gray-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-brand-200" />
          </div>
          <div className="flex bg-white border border-gray-200 rounded-xl p-1">
            {(["all", "on", "off"] as Filter[]).map((f) => (
              <button key={f} onClick={() => setFilter(f)}
                className={`px-3 py-1.5 text-xs font-medium rounded-lg ${filter === f ? "bg-gray-900 text-white" : "text-gray-600 hover:bg-gray-50"}`}>
                {f === "all" ? "Todos" : f === "on" ? "Ligados" : "Desligados"} <span className="opacity-60">{counts[f]}</span>
              </button>
            ))}
          </div>
          <label className="ml-auto flex items-center gap-1.5 bg-white border border-gray-200 rounded-xl pl-3 text-sm font-medium text-gray-700">
            <ArrowUpDown className="w-4 h-4 text-gray-400" />
            <select value={sort} onChange={(e) => setSort(e.target.value as Sort)} className="bg-transparent py-2.5 pr-3 focus:outline-none">
              {(Object.keys(SORT_LABEL) as Sort[]).map((k) => <option key={k} value={k}>{SORT_LABEL[k]}</option>)}
            </select>
          </label>
        </div>

        {/* Tabela */}
        <div className="bg-white rounded-2xl border border-gray-100">
          <p className="px-5 py-4 text-sm text-gray-500 border-b border-gray-100">
            {shown.length} {shown.length === 1 ? "bot" : "bots"}
          </p>
          <div className={`hidden ${cols} px-5 py-3 text-xs font-semibold text-gray-500 border-b border-gray-100`}>
            <span>Bot</span>
            <span className="text-right">Entraram (30 dias)</span>
            <span>Gatilho</span>
            <span>Última execução</span>
            <span>Situação</span>
            <span />
          </div>

          {shown.map((bot) => {
            const testOnly = (bot.conditions?.onlyPhones ?? []).length > 0;
            return (
              <div key={bot.id} onClick={() => openEditor(bot.id)}
                className={`${cols} px-5 py-4 border-b border-gray-50 last:border-0 hover:bg-gray-50/70 cursor-pointer`}>
                <div className="min-w-0">
                  <p className="text-sm font-semibold text-gray-900 truncate">{bot.name}</p>
                  {bot.stats.active > 0 ? (
                    <p className="text-xs font-medium text-brand-600 mt-0.5">{bot.stats.active} agora no fluxo</p>
                  ) : (
                    <p className="text-xs text-gray-500 mt-0.5 truncate">{bot.description || "Sem descrição"}</p>
                  )}
                  {(testOnly || bot.stats.failed > 0) && (
                    <div className="flex gap-1.5 mt-1">
                      {testOnly && (
                        <span className="text-[11px] font-medium px-2 py-0.5 rounded-full inline-flex items-center gap-1 bg-amber-50 text-amber-700" title={bot.conditions.onlyPhones!.join(", ")}>
                          <FlaskConical className="w-3 h-3" /> Só números de teste
                        </span>
                      )}
                      {bot.stats.failed > 0 && <span className="text-[11px] font-medium px-2 py-0.5 rounded-full bg-red-50 text-red-600">{bot.stats.failed} com falha</span>}
                    </div>
                  )}
                </div>

                <p className="hidden md:block text-sm font-semibold text-gray-900 text-right tabular-nums">{bot.stats.entered30d ?? 0}</p>

                <div className="mt-2 md:mt-0 min-w-0">
                  <span className="inline-flex max-w-full items-center gap-1.5 text-xs font-medium text-gray-700 border border-gray-200 rounded-full px-2.5 py-1">
                    <Zap className="w-3 h-3 text-gray-400 shrink-0" /><span className="truncate">{bot.triggerLabel}</span>
                  </span>
                </div>

                <p className="hidden md:block text-sm text-gray-600">{fmtWhen(bot.stats.lastRunAt)}</p>

                <div className="flex items-center gap-2 mt-3 md:mt-0">
                  <Switch on={bot.active} busy={toggling === bot.id} onClick={() => toggleStatus(bot)} />
                  <span className={`text-sm ${bot.active ? "text-gray-900" : "text-gray-500"}`}>{bot.active ? "Ligado" : "Desligado"}</span>
                  <span className="md:hidden ml-auto text-xs text-gray-500">{bot.stats.entered30d ?? 0} em 30 dias · {fmtWhen(bot.stats.lastRunAt)}</span>
                </div>

                <div className="relative hidden md:block" onClick={(e) => e.stopPropagation()}>
                  <button onClick={() => setOpenMenu(openMenu === bot.id ? null : bot.id)} className="p-1.5 rounded-lg text-gray-500 hover:bg-gray-100">
                    <MoreHorizontal className="w-4 h-4" />
                  </button>
                  {openMenu === bot.id && (
                    <div className="absolute right-0 top-8 z-20 bg-white border border-gray-200 rounded-xl shadow-lg py-1 min-w-[150px]">
                      <button onClick={() => openEditor(bot.id)} className="w-full flex items-center gap-2 px-3 py-2 text-sm text-gray-700 hover:bg-gray-50"><Pencil className="w-3.5 h-3.5" /> Editar</button>
                      <button onClick={() => { setOpenMenu(null); duplicateBot(bot); }} className="w-full flex items-center gap-2 px-3 py-2 text-sm text-gray-700 hover:bg-gray-50"><Copy className="w-3.5 h-3.5" /> Duplicar</button>
                      <button onClick={() => { setOpenMenu(null); deleteBot(bot); }} className="w-full flex items-center gap-2 px-3 py-2 text-sm text-red-600 hover:bg-red-50"><Trash2 className="w-3.5 h-3.5" /> Excluir</button>
                    </div>
                  )}
                </div>
              </div>
            );
          })}

          {loading && <div className="flex justify-center py-16 text-muted-foreground"><Loader2 className="w-5 h-5 animate-spin" /></div>}
          {!loading && shown.length === 0 && (
            <div className="flex flex-col items-center justify-center py-16 text-muted-foreground">
              <Bot className="w-10 h-10 mb-3 opacity-30" />
              <p className="text-sm font-medium">{bots.length ? "Nenhum bot com esse filtro" : "Nenhum bot criado ainda"}</p>
              {!bots.length && (
                <button onClick={() => setShowNew(true)} className="mt-4 flex items-center gap-2 px-4 py-2 text-sm font-semibold text-white bg-brand-600 rounded-xl hover:bg-brand-700">
                  <Plus className="w-4 h-4" /> Criar bot
                </button>
              )}
            </div>
          )}
        </div>
        {error && <p className="text-sm text-red-600 mt-3">{error}</p>}

        <InstagramRules />
      </div>

      {/* Gaveta: como começar */}
      {showNew && (
        <div className="fixed inset-0 z-50 flex justify-end bg-black/30" onMouseDown={(e) => { if (e.target === e.currentTarget) setShowNew(false); }}>
          <aside className="w-full max-w-[480px] h-full sm:h-[calc(100%-2rem)] sm:my-4 sm:mr-4 bg-white sm:rounded-3xl shadow-2xl flex flex-col">
            <div className="flex items-start justify-between gap-3 px-6 pt-6 pb-4">
              <div>
                <h2 className="text-lg font-bold text-gray-900">Novo bot</h2>
                <p className="text-sm text-gray-500">Como você quer começar?</p>
              </div>
              <button onClick={() => setShowNew(false)} className="p-2 rounded-full bg-gray-100 hover:bg-gray-200"><X className="w-4 h-4 text-gray-600" /></button>
            </div>

            <div className="flex-1 overflow-y-auto px-6 pb-6">
              <button onClick={() => startNew("1")} className="w-full flex items-center gap-4 p-4 rounded-2xl text-left hover:bg-gray-50 group">
                <span className="w-12 h-12 rounded-full bg-brand-50 text-brand-600 flex items-center justify-center shrink-0"><Plus className="w-5 h-5" /></span>
                <span className="flex-1 min-w-0">
                  <span className="block text-sm font-semibold text-gray-900">Começar do zero</span>
                  <span className="block text-xs text-gray-500 mt-0.5">Você escolhe o gatilho e monta os passos, um embaixo do outro.</span>
                </span>
                <ChevronRight className="w-4 h-4 text-gray-400 group-hover:text-gray-700" />
              </button>

              <div className="border-t border-gray-100 my-4" />
              <p className="text-[11px] font-semibold uppercase tracking-wide text-gray-500 mb-3">Ou comece por um modelo pronto</p>
              <div className="relative mb-2">
                <Search className="w-4 h-4 text-gray-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                <input value={tplQuery} onChange={(e) => setTplQuery(e.target.value)} placeholder="Buscar modelo: IA, reunião, plano…"
                  className="w-full pl-10 pr-3 py-2.5 text-sm bg-gray-50 border border-gray-100 rounded-xl focus:outline-none focus:ring-2 focus:ring-brand-200" />
              </div>

              {tplGroups.map((g) => (
                <div key={g.title} className="mt-4">
                  <p className="text-xs font-semibold text-gray-600 mb-1 px-1">{g.title}</p>
                  {g.items.map((t) => (
                    <button key={t.id} onClick={() => startNew(t.id)} className="w-full flex items-start gap-3 p-3 rounded-2xl text-left hover:bg-gray-50 group">
                      <span className="w-10 h-10 rounded-full bg-gray-50 border border-gray-100 flex items-center justify-center text-lg shrink-0">{t.icon}</span>
                      <span className="flex-1 min-w-0">
                        <span className="block text-sm font-semibold text-gray-900">{t.name}</span>
                        <span className="block text-xs text-gray-500 mt-0.5 leading-relaxed">{t.description}</span>
                      </span>
                      <ChevronRight className="w-4 h-4 text-gray-300 group-hover:text-gray-600 mt-3" />
                    </button>
                  ))}
                </div>
              ))}
              {tplGroups.length === 0 && <p className="text-xs text-gray-500 mt-4 px-1">Nenhum modelo com esse nome.</p>}
              <p className="text-[11px] text-gray-400 mt-6 px-1">O bot só é criado quando você salva, e nasce desligado.</p>
            </div>
          </aside>
        </div>
      )}
    </div>
  );
}
