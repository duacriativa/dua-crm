"use client";
import { authFetch, markSessionCookie } from "@/lib/auth-fetch";

import { Sidebar, SidebarBrand, UserMenu } from "@/components/ui/sidebar";
import { pintarTema, temaSalvo } from "@/lib/tema";
import { PushPrompt } from "@/components/notifications/push-prompt";
import { NotificationsBell } from "@/components/notifications/notifications-bell";
import { Search, Trophy, X, TrendingUp, ChevronRight, Eye, EyeOff } from "lucide-react";
import { useState, useEffect, useRef, useCallback } from "react";
import { useRouter } from "next/navigation";

const API_URL = "";
function getToken() { return typeof window !== "undefined" ? localStorage.getItem("access_token") : ""; }
function authHeaders() { return { "Content-Type": "application/json", Authorization: `Bearer ${getToken()}` }; }

/* ── Busca Global ── */
function GlobalSearch() {
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<any[]>([]);
  const [loading, setLoading] = useState(false);
  const [open, setOpen] = useState(false);
  const router = useRouter();
  const ref = useRef<HTMLDivElement>(null);

  const search = useCallback(async (q: string) => {
    if (!q.trim()) { setResults([]); return; }
    setLoading(true);
    try {
      const [contacts, convs] = await Promise.all([
        authFetch(`${API_URL}/api/v1/contacts?search=${encodeURIComponent(q)}&limit=5`, { headers: authHeaders() }).then(r => r.json()).catch(() => ({})),
        authFetch(`${API_URL}/api/v1/conversations?search=${encodeURIComponent(q)}&limit=3`, { headers: authHeaders() }).then(r => r.json()).catch(() => ({})),
      ]);
      const items: any[] = [];
      (contacts.contacts ?? []).forEach((c: any) => items.push({ type: c.type === "CLIENT" ? "cliente" : "lead", id: c.id, name: c.name, sub: c.phone || c.email || "", href: `/dashboard/contatos/${c.id}` }));
      (convs.conversations ?? convs ?? []).forEach((c: any) => items.push({ type: "conversa", id: c.id, name: c.contactName, sub: c.lastMessage || "WhatsApp", href: `/dashboard/conversas` }));
      setResults(items);
    } finally { setLoading(false); }
  }, []);

  useEffect(() => {
    const t = setTimeout(() => search(query), 300);
    return () => clearTimeout(t);
  }, [query, search]);

  useEffect(() => {
    function handle(e: MouseEvent) { if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false); }
    document.addEventListener("mousedown", handle);
    return () => document.removeEventListener("mousedown", handle);
  }, []);

  const typeColor: Record<string, string> = { cliente: "text-emerald-700 dark:text-emerald-400", lead: "text-primary", conversa: "text-sky-700 dark:text-sky-400" };
  const typeLabel: Record<string, string> = { cliente: "Cliente", lead: "Lead", conversa: "Conversa" };

  return (
    <div ref={ref} className="relative flex-1 max-w-md">
      <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
      <input
        value={query}
        onChange={e => { setQuery(e.target.value); setOpen(true); }}
        onFocus={() => setOpen(true)}
        placeholder="Buscar clientes, leads, conversas…"
        className="w-full pl-9 pr-4 py-2 text-sm bg-background border border-border rounded-xl focus:outline-none focus:ring-2 focus:ring-primary/60 focus:bg-card text-foreground placeholder:text-muted-foreground"
      />
      {open && query && (
        <div className="absolute top-full mt-1 left-0 right-0 bg-popover border border-border rounded-2xl shadow-lg z-50 overflow-hidden">
          {loading && <div className="px-4 py-3 text-xs text-muted-foreground">Buscando...</div>}
          {!loading && results.length === 0 && <div className="px-4 py-3 text-xs text-muted-foreground">Nenhum resultado para "{query}"</div>}
          {results.map((r, i) => (
            <button key={i} onClick={() => { router.push(r.href); setOpen(false); setQuery(""); }}
              className="w-full flex items-center gap-3 px-4 py-3 hover:bg-muted/40 transition-colors border-b border-border/50 last:border-0 text-left">
              <span className={`text-[10px] font-bold uppercase px-2 py-0.5 rounded-full bg-muted/50 ${typeColor[r.type]}`}>{typeLabel[r.type]}</span>
              <div className="flex-1 min-w-0">
                <p className="text-sm font-medium text-foreground truncate">{r.name}</p>
                {r.sub && <p className="text-xs text-muted-foreground truncate">{r.sub}</p>}
              </div>
              <ChevronRight className="w-3.5 h-3.5 text-muted-foreground shrink-0" />
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

/* ── Troféu / Meta ── */
function TrophyWidget() {
  const [open, setOpen] = useState(false);
  const [meta, setMeta] = useState(() => {
    if (typeof window !== "undefined") return Number(localStorage.getItem("dua-crm-meta") || "54000");
    return 54000;
  });
  const [editMeta, setEditMeta] = useState(false);
  const [metaInput, setMetaInput] = useState("");
  const [atual, setAtual] = useState(0);
  // Esconde os valores em R$ (para tirar print da tela sem mostrar o faturamento)
  const [hidden, setHidden] = useState(() => {
    try { return typeof window !== "undefined" && localStorage.getItem("dua-crm-ocultar-valores") === "1"; } catch { return false; }
  });
  const toggleHidden = () => setHidden((h) => {
    try { localStorage.setItem("dua-crm-ocultar-valores", h ? "0" : "1"); } catch {}
    // Avisa as telas abertas (ex.: Dashboard) para mascararem os R$ também
    setTimeout(() => window.dispatchEvent(new CustomEvent("dua-crm-ocultar-valores", { detail: !h })), 0);
    return !h;
  });
  const ref = useRef<HTMLDivElement>(null);

  // Recebido total do mês (Asaas + manual/dinheiro), mesma definição do Financeiro
  useEffect(() => {
    authFetch(`${API_URL}/api/v1/financial/summary`, { headers: authHeaders() })
      .then(r => r.ok ? r.json() : null)
      .then(d => { if (d?.received) setAtual(d.received); })
      .catch(() => {});
  }, []);

  const percent = Math.min(100, (atual / meta) * 100);
  const brl = (v: number) => v.toLocaleString("pt-BR", { style: "currency", currency: "BRL", maximumFractionDigits: 0 });
  const fmtBR = (v: number) => (hidden ? "R$ •••••" : brl(v));

  const MARCOS = [1000,5000,10000,20000,30000,40000,50000,75000,100000];
  const PLACAS = [
    { label: "100K", valor: 100000, icon: "🏆" },
    { label: "250K", valor: 250000, icon: "👑" },
    { label: "500K", valor: 500000, icon: "👑" },
    { label: "1M", valor: 1000000, icon: "✨" },
  ];

  const MESES = ["jun/25","jul/25","ago/25","set/25","out/25","nov/25","dez/25","jan/26","fev/26","mar/26","abr/26","mai/26"];
  const HISTORICO = [0,0,0,0,0,0,0,0,0,0,atual,0];
  const maxVal = Math.max(...HISTORICO, 1);

  useEffect(() => {
    function handle(e: MouseEvent) { if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false); }
    document.addEventListener("mousedown", handle);
    return () => document.removeEventListener("mousedown", handle);
  }, []);

  return (
    <div ref={ref} className="relative hidden xl:flex items-center gap-1">
      <button onClick={() => setOpen(!open)} title="Recebido total do mês (Asaas + manual/dinheiro)"
        className={`flex items-center gap-3 px-4 py-2 rounded-xl border transition-all ${open ? "bg-primary/10 border-primary/40" : "bg-muted/40 border-border hover:border-primary/30"}`}>
        <Trophy className="h-4 w-4 text-warning shrink-0" />
        <div className="space-y-1">
          <div className="flex items-center gap-2 text-xs">
            <span className="font-bold text-foreground">{fmtBR(atual)}</span>
            <span className="text-muted-foreground">/ {fmtBR(meta)}</span>
          </div>
          <div className="h-1 w-32 rounded-full bg-muted overflow-hidden">
            <div className="h-full rounded-full bg-gradient-primary transition-all" style={{ width: `${percent}%` }} />
          </div>
        </div>
      </button>
      <button onClick={toggleHidden} title={hidden ? "Mostrar valores" : "Ocultar valores"} aria-label={hidden ? "Mostrar valores" : "Ocultar valores"}
        className="p-2 rounded-lg text-muted-foreground hover:text-foreground hover:bg-muted/60 transition-colors">
        {hidden ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
      </button>

      {open && (
        <div className="absolute right-0 top-full mt-2 w-96 bg-card border border-border rounded-2xl shadow-2xl z-50 overflow-hidden max-h-[85vh] overflow-y-auto scrollbar-none">
          {/* Header */}
          <div className="flex items-center gap-3 px-5 py-4 border-b border-border">
            <Trophy className="w-5 h-5 text-warning" />
            <h2 className="font-bold text-foreground">Suas Conquistas</h2>
            <button onClick={() => setOpen(false)} className="ml-auto p-1 rounded-lg hover:bg-muted/60 text-muted-foreground"><X className="w-4 h-4" /></button>
          </div>

          {/* Faturamento total */}
          <div className="mx-4 mt-4 p-4 rounded-2xl bg-primary/10 border border-primary/20 text-center">
            <p className="text-xs text-muted-foreground mb-1">Recebido total do mês</p>
            <p className="text-3xl font-black text-primary">{fmtBR(atual)}</p>
          </div>

          {/* Meta editável */}
          <div className="mx-4 mt-3 flex items-center justify-between">
            <p className="text-xs text-muted-foreground">Meta mensal</p>
            {editMeta ? (
              <div className="flex items-center gap-2">
                <input type="number" value={metaInput} onChange={e => setMetaInput(e.target.value)}
                  className="w-28 px-2 py-1 text-xs bg-muted/50 border border-border rounded-lg text-foreground" />
                <button onClick={() => { const v = Number(metaInput); if (v > 0) { setMeta(v); localStorage.setItem("dua-crm-meta", String(v)); } setEditMeta(false); }}
                  className="text-xs px-2 py-1 bg-primary text-white rounded-lg">OK</button>
                <button onClick={() => setEditMeta(false)} className="text-xs text-muted-foreground">✕</button>
              </div>
            ) : (
              <button onClick={() => { setMetaInput(String(meta)); setEditMeta(true); }}
                className="text-xs text-primary hover:underline flex items-center gap-1">
                {fmtBR(meta)} <span className="text-[10px]">✏️</span>
              </button>
            )}
          </div>

          {/* Barra de progresso */}
          <div className="mx-4 mt-2 mb-1">
            <div className="h-2 rounded-full bg-muted overflow-hidden">
              <div className="h-full rounded-full bg-gradient-primary transition-all" style={{ width: `${percent}%` }} />
            </div>
            <p className="text-[10px] text-muted-foreground mt-1 text-right">{percent.toFixed(0)}% da meta</p>
          </div>

          {/* Placas */}
          <div className="px-4 py-3 border-t border-border mt-2">
            <p className="text-xs font-semibold text-muted-foreground mb-2 flex items-center gap-1">👑 Placas de Conquista</p>
            <div className="grid grid-cols-4 gap-2">
              {PLACAS.map(p => {
                const unlocked = atual >= p.valor;
                return (
                  <div key={p.label} className={`flex flex-col items-center gap-1 p-2 rounded-xl border ${unlocked ? "border-primary/40 bg-primary/10" : "border-border bg-muted/20 opacity-50"}`}>
                    <span className="text-lg">{p.icon}</span>
                    {!unlocked && <span className="text-xs text-muted-foreground">🔒</span>}
                    <span className="text-[10px] font-bold text-foreground">{p.label}</span>
                  </div>
                );
              })}
            </div>
          </div>

          {/* Linha do tempo */}
          <div className="px-4 pb-2 border-t border-border">
            <p className="text-xs font-semibold text-muted-foreground mt-3 mb-2 flex items-center gap-1">🎯 Linha do Tempo</p>
            <div className="space-y-1">
              {MARCOS.map(marco => {
                const conquistado = atual >= marco;
                const falta = marco - atual;
                return (
                  <div key={marco} className={`flex items-center gap-3 px-3 py-2 rounded-xl border text-sm ${conquistado ? "border-emerald-500/30 bg-emerald-500/10" : "border-border bg-muted/20"}`}>
                    <div className={`w-7 h-7 rounded-full flex items-center justify-center text-xs shrink-0 ${conquistado ? "bg-emerald-500 text-white" : "bg-muted/50 text-muted-foreground border border-border"}`}>
                      {conquistado ? "✓" : "○"}
                    </div>
                    <span className={`flex-1 font-medium ${conquistado ? "text-foreground" : "text-muted-foreground"}`}>{brl(marco)}</span>
                    <span className={`text-xs ${conquistado ? "text-emerald-600 dark:text-emerald-400 font-semibold" : "text-muted-foreground"}`}>
                      {conquistado ? "✓ Conquistado" : `faltam ${fmtBR(falta)}`}
                    </span>
                  </div>
                );
              })}
            </div>
          </div>

          {/* Faturamento mensal */}
          <div className="px-4 pb-4 border-t border-border">
            <p className="text-xs font-semibold text-muted-foreground mt-3 mb-2 flex items-center gap-1"><TrendingUp className="w-3 h-3" /> Faturamento Mensal</p>
            <div className="space-y-1">
              {MESES.map((mes, i) => {
                const val = HISTORICO[i];
                const w = val > 0 ? Math.max(8, (val / maxVal) * 100) : 4;
                const isAtual = i === 10;
                return (
                  <div key={mes} className="flex items-center gap-2 text-xs">
                    <span className={`w-12 text-right shrink-0 ${isAtual ? "text-primary font-semibold" : "text-muted-foreground"}`}>{mes}</span>
                    <div className="flex-1 h-5 bg-muted/30 rounded overflow-hidden">
                      {val > 0 && (
                        <div className={`h-full rounded flex items-center justify-end pr-2 text-[10px] font-bold text-white ${isAtual ? "bg-primary" : "bg-muted-foreground/60"}`}
                          style={{ width: `${w}%` }}>
                          {fmtBR(val)}
                        </div>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

/**
 * iPhone: o teclado cobre a página em vez de encolher a tela, escondendo a caixa de texto.
 * A altura do app passa a seguir a área visível (visualViewport) e, com o teclado aberto,
 * a barra de navegação de baixo some para sobrar espaço.
 */
function useKeyboardAwareHeight() {
  useEffect(() => {
    const vv = window.visualViewport;
    if (!vv) return;
    const root = document.documentElement;
    const update = () => {
      root.style.setProperty("--app-h", `${vv.height}px`);
      root.toggleAttribute("data-keyboard", window.innerHeight - vv.height > 120);
      // O iOS rola o documento para mostrar o campo; com a altura ajustada isso só desalinha o layout
      if (window.scrollY !== 0) window.scrollTo(0, 0);
    };
    update();
    vv.addEventListener("resize", update);
    vv.addEventListener("scroll", update);
    return () => {
      vv.removeEventListener("resize", update);
      vv.removeEventListener("scroll", update);
      root.style.removeProperty("--app-h");
      root.removeAttribute("data-keyboard");
    };
  }, []);
}

export default function DashboardLayout({ children }: { children: React.ReactNode }) {
  const router = useRouter();
  const [authed, setAuthed] = useState(false);
  const [collapsed, setCollapsed] = useState(false);
  useKeyboardAwareHeight();

  // Painel no tema da pessoa (claro por padrão); ao sair para uma página pública, volta o escuro dela
  useEffect(() => {
    pintarTema(temaSalvo());
    return () => pintarTema("escuro");
  }, []);

  // Menu recolhido fica salvo neste navegador
  useEffect(() => { try { setCollapsed(localStorage.getItem("dua-menu-recolhido") === "1"); } catch {} }, []);
  const toggleMenu = () => setCollapsed((c) => {
    try { localStorage.setItem("dua-menu-recolhido", c ? "0" : "1"); } catch {}
    return !c;
  });

  // Toque na notificação com o app aberto: o service worker pede para abrir a conversa
  useEffect(() => {
    if (!("serviceWorker" in navigator)) return;
    const onMessage = (e: MessageEvent) => {
      if (e.data?.type !== "navigate" || typeof e.data.url !== "string") return;
      if (window.location.pathname + window.location.search !== e.data.url) window.location.assign(e.data.url);
    };
    navigator.serviceWorker.addEventListener("message", onMessage);
    return () => navigator.serviceWorker.removeEventListener("message", onMessage);
  }, []);

  useEffect(() => {
    const token = localStorage.getItem("access_token");
    if (!token) {
      router.replace("/login");
      return;
    }
    markSessionCookie();
    setAuthed(true);
  }, [router]);

  if (!authed) {
    return (
      <div className="flex h-screen items-center justify-center bg-background">
        <div className="w-8 h-8 rounded-full border-4 border-primary/20 border-t-primary animate-spin" />
      </div>
    );
  }

  return (
    <div className="app-shell flex flex-col overflow-hidden bg-background">
      {/* Topo — computador: logo e recolher à esquerda, busca, meta, sino e pessoa à direita */}
      <header className="hidden lg:flex h-16 shrink-0 items-center bg-sidebar border-b border-sidebar-border z-30">
        <SidebarBrand collapsed={collapsed} onToggle={toggleMenu} />
        <div className="flex flex-1 items-center gap-3 px-6 min-w-0">
          <GlobalSearch />
          <div className="ml-auto flex items-center gap-2">
            <TrophyWidget />
            <NotificationsBell />
            <div className="h-6 w-px bg-border" />
            <UserMenu />
          </div>
        </div>
      </header>
      <div className="flex flex-1 min-h-0">
        <Sidebar collapsed={collapsed} />
        <main className="app-main flex-1 min-w-0 overflow-auto flex flex-col pt-[calc(3.5rem+env(safe-area-inset-top))] pb-[calc(4rem+env(safe-area-inset-bottom))] lg:pt-0 lg:pb-0">
          <PushPrompt />
          {/* Telas de altura cheia (Conversas) ocupam só o que sobra; ver .app-content no globals.css */}
          <div className="app-content flex-1 flex flex-col">{children}</div>
        </main>
      </div>
    </div>
  );
}
