"use client";
import { authFetch } from "@/lib/auth-fetch";

import { useState, useCallback, useEffect } from "react";
import {
  User, Palette, RefreshCw, CreditCard, Smartphone, Bell,
  Zap, Puzzle, FileText, Plus, Trash2, Save, Check,
  ChevronRight, Globe, Building2, Phone, Hash,
  MapPin, Mail, AlertCircle, Upload, MessageCircle, CalendarClock, Sun, Moon,
} from "lucide-react";
import { aplicarTema, temaAtual, TEMA_EVENTO, type TemaId } from "@/lib/tema";
import { playDing, setSoundEnabled, soundEnabled } from "@/lib/ding";
import { useRouter } from "next/navigation";
import { TemplatesManager } from "@/components/whatsapp/templates";
import { BookingSettings, GoogleCalendarCard, startGoogleConnect } from "@/components/scheduling/booking-settings";
import { MetaAdsCard, startMetaConnect } from "@/components/integrations/meta-ads-card";
import { InstagramCard, startInstagramConnect } from "@/components/integrations/instagram-card";

const API_URL = "";
function getToken() { return typeof window !== "undefined" ? localStorage.getItem("access_token") : ""; }
function authHeaders() { return { "Content-Type": "application/json", Authorization: `Bearer ${getToken()}` }; }

const tabs = [
  { key: "Perfil",       icon: User },
  { key: "Aparência",    icon: Palette },
  { key: "Notificações", icon: Bell },
  { key: "Integrações",  icon: Puzzle },
  { key: "Agendamento",  icon: CalendarClock },
  { key: "Templates",    icon: FileText },
];

/* ── PERFIL ── */
function TabPerfil() {
  const [form, setForm] = useState({
    nome: "Daniel Wendell", empresa: "Dua Criativa",
    telefone: "+55 85 99999-9999", cpfCnpj: "12.345.678/0001-90",
    endereco: "Rua das Flores", numero: "123", bairro: "Meireles",
    cidade: "Fortaleza", estado: "CE", cep: "60165-120",
  });
  const [saved, setSaved] = useState(false);

  const inp = "w-full px-4 py-2.5 text-sm bg-muted/50 border border-border rounded-xl focus:outline-none focus:ring-2 focus:ring-primary/50 text-foreground placeholder:text-muted-foreground";

  const save = () => {
    localStorage.setItem("dua-crm-profile", JSON.stringify(form));
    setSaved(true);
    setTimeout(() => setSaved(false), 2000);
  };

  // Carregar ao montar
  useState(() => {
    if (typeof window === "undefined") return;
    const saved = localStorage.getItem("dua-crm-profile");
    if (saved) try { setForm(JSON.parse(saved)); } catch {}
  });

  return (
    <div className="space-y-6 max-w-2xl">
      <div>
        <h2 className="text-base font-bold text-foreground mb-4">Informações da Empresa</h2>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div>
            <label className="text-sm font-medium text-foreground block mb-1.5">Nome / Responsável</label>
            <input value={form.nome} onChange={e => setForm(f => ({...f, nome: e.target.value}))} className={inp} />
          </div>
          <div>
            <label className="text-sm font-medium text-foreground block mb-1.5">Empresa</label>
            <input value={form.empresa} onChange={e => setForm(f => ({...f, empresa: e.target.value}))} className={inp} />
          </div>
          <div>
            <label className="text-sm font-medium text-foreground block mb-1.5">Telefone</label>
            <input value={form.telefone} onChange={e => setForm(f => ({...f, telefone: e.target.value}))} className={inp} />
          </div>
          <div>
            <label className="text-sm font-medium text-foreground block mb-1.5">CPF / CNPJ</label>
            <input value={form.cpfCnpj} onChange={e => setForm(f => ({...f, cpfCnpj: e.target.value}))} className={inp} />
          </div>
        </div>
      </div>
      <div>
        <h2 className="text-base font-bold text-foreground mb-4">Endereço</h2>
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          <div className="sm:col-span-2">
            <label className="text-sm font-medium text-foreground block mb-1.5">Endereço</label>
            <input value={form.endereco} onChange={e => setForm(f => ({...f, endereco: e.target.value}))} className={inp} />
          </div>
          <div>
            <label className="text-sm font-medium text-foreground block mb-1.5">Número</label>
            <input value={form.numero} onChange={e => setForm(f => ({...f, numero: e.target.value}))} className={inp} />
          </div>
          <div>
            <label className="text-sm font-medium text-foreground block mb-1.5">Bairro</label>
            <input value={form.bairro} onChange={e => setForm(f => ({...f, bairro: e.target.value}))} className={inp} />
          </div>
          <div>
            <label className="text-sm font-medium text-foreground block mb-1.5">Cidade</label>
            <input value={form.cidade} onChange={e => setForm(f => ({...f, cidade: e.target.value}))} className={inp} />
          </div>
          <div>
            <label className="text-sm font-medium text-foreground block mb-1.5">CEP</label>
            <input value={form.cep} onChange={e => setForm(f => ({...f, cep: e.target.value}))} className={inp} />
          </div>
        </div>
      </div>
      <button onClick={save} className="flex items-center gap-2 px-5 py-2.5 text-sm font-semibold text-white bg-gradient-primary rounded-xl hover:opacity-90 transition-opacity">
        {saved ? <><Check className="w-4 h-4" />Salvo!</> : <><Save className="w-4 h-4" />Salvar Alterações</>}
      </button>
    </div>
  );
}

/* ── APARÊNCIA ── */
function TabAparencia() {
  const [tema, setTema] = useState<TemaId>("claro");
  const [fontSize, setFontSize] = useState(() => {
    if (typeof window !== "undefined") return localStorage.getItem("dua-crm-fontsize") ?? "normal";
    return "normal";
  });

  useEffect(() => {
    setTema(temaAtual());
    const on = (e: Event) => setTema((e as CustomEvent).detail);
    window.addEventListener(TEMA_EVENTO, on);
    return () => window.removeEventListener(TEMA_EVENTO, on);
  }, []);

  const selectFontSize = (size: string, px: number) => {
    setFontSize(size);
    document.documentElement.style.fontSize = `${px}px`;
    localStorage.setItem("dua-crm-fontsize", size);
  };

  const opcoes: { id: TemaId; label: string; desc: string; icon: typeof Sun; amostra: string[] }[] = [
    { id: "claro",  label: "Claro",  desc: "Fundo claro, o padrão do painel", icon: Sun,  amostra: ["#F7F7F4", "#FFFFFF", "#7C3AED"] },
    { id: "escuro", label: "Escuro", desc: "Fundo escuro, para usar à noite", icon: Moon, amostra: ["#0E0E13", "#16161D", "#8B5CF6"] },
  ];

  return (
    <div className="max-w-3xl space-y-6">
      <div>
        <p className="text-xs font-semibold text-muted-foreground uppercase tracking-wide mb-3">Tema</p>
        <div className="grid grid-cols-2 gap-3">
          {opcoes.map(o => {
            const ativo = tema === o.id;
            return (
              <button key={o.id} onClick={() => aplicarTema(o.id)}
                className={`surface-card p-4 text-left transition-colors relative ${ativo ? "border-primary ring-1 ring-primary/40" : "hover:border-primary/50"}`}>
                {ativo && (
                  <span className="absolute top-3 right-3 w-5 h-5 rounded-full bg-primary flex items-center justify-center">
                    <Check className="w-3 h-3 text-primary-foreground" />
                  </span>
                )}
                <div className="flex gap-1 mb-3">
                  {o.amostra.map((c, i) => <span key={i} className="w-5 h-5 rounded-full border border-border" style={{ backgroundColor: c }} />)}
                </div>
                <p className="text-sm font-semibold text-foreground flex items-center gap-2"><o.icon className="w-4 h-4 text-muted-foreground" />{o.label}</p>
                <p className="text-xs text-muted-foreground mt-0.5">{o.desc}</p>
              </button>
            );
          })}
        </div>
        <p className="text-xs text-muted-foreground mt-2">Fica salvo neste navegador. Também dá para trocar pelo menu do seu nome, no topo.</p>
      </div>

      {/* Tamanho da fonte */}
      <div>
        <p className="text-xs font-semibold text-muted-foreground uppercase tracking-wide mb-3">Tamanho da fonte</p>
        <p className="text-xs text-muted-foreground mb-3">Reduza o tamanho das fontes do sistema, incluindo menu e textos gerais.</p>
        <div className="grid grid-cols-3 gap-3">
          {[
            { key: "normal", label: "Aa — Normal", sub: "Tamanho padrão (16px)", px: 16 },
            { key: "reduzido", label: "Aa — Reduzido", sub: "Menor (14px)", px: 14 },
            { key: "compacto", label: "Aa — Compacto", sub: "Mais compacto (13px)", px: 13 },
          ].map(opt => (
            <button key={opt.key} onClick={() => selectFontSize(opt.key, opt.px)}
              className={`surface-card p-4 text-left hover:border-primary/50 transition-colors ${fontSize === opt.key ? "border-primary ring-1 ring-primary/40" : ""}`}>
              <p className="text-sm font-semibold text-foreground">{opt.label}</p>
              <p className="text-xs text-muted-foreground mt-0.5">{opt.sub}</p>
            </button>
          ))}
        </div>
      </div>

      <button onClick={() => { aplicarTema("claro"); selectFontSize("normal", 16); }}
        className="flex items-center gap-2 px-4 py-2 text-sm text-muted-foreground border border-border rounded-xl hover:bg-muted/50 transition-colors">
        <RefreshCw className="w-4 h-4" /> Restaurar padrão
      </button>
    </div>
  );
}

/* ── NOTIFICAÇÕES ── */
type NotifChannel = "push" | "bell";
interface NotifPrefs {
  events: Record<string, Record<NotifChannel, boolean>>;
  quiet: { enabled: boolean; start: string; end: string };
}

function Switch({ on, onClick, label }: { on: boolean; onClick: () => void; label: string }) {
  return (
    <button onClick={onClick} aria-label={label} aria-pressed={on}
      className={`w-11 h-6 rounded-full transition-colors relative shrink-0 ${on ? "bg-primary" : "bg-muted"}`}>
      <span className={`absolute top-0.5 w-5 h-5 rounded-full bg-white shadow transition-all ${on ? "left-5" : "left-0.5"}`} />
    </button>
  );
}

function TabNotificacoes() {
  const [catalog, setCatalog] = useState<{ key: string; label: string; sub: string }[]>([]);
  const [sound, setSound] = useState(true);
  useEffect(() => { setSound(soundEnabled()); }, []);
  const [prefs, setPrefs] = useState<NotifPrefs | null>(null);
  const [error, setError] = useState("");
  const [saved, setSaved] = useState(false);
  const [testState, setTestState] = useState<"idle" | "sending" | "sent">("idle");

  useEffect(() => {
    authFetch(`${API_URL}/api/v1/notifications/preferences`, { headers: authHeaders() })
      .then((r) => r.ok ? r.json() : Promise.reject())
      .then((d) => { setCatalog(d.catalog ?? []); setPrefs(d.prefs); })
      .catch(() => setError("Não foi possível carregar as preferências."));
  }, []);

  const save = async (next: NotifPrefs) => {
    const prev = prefs;
    setPrefs(next);
    setError("");
    try {
      const r = await authFetch(`${API_URL}/api/v1/notifications/preferences`, { method: "PUT", headers: authHeaders(), body: JSON.stringify(next) });
      if (!r.ok) throw new Error();
      setPrefs(await r.json());
      setSaved(true);
      setTimeout(() => setSaved(false), 1500);
    } catch {
      setPrefs(prev);
      setError("Não foi possível salvar. Tente de novo.");
    }
  };

  const toggle = (key: string, ch: NotifChannel) => {
    if (!prefs) return;
    const cur = prefs.events[key] ?? { push: true, bell: true };
    save({ ...prefs, events: { ...prefs.events, [key]: { ...cur, [ch]: !cur[ch] } } });
  };

  const sendTest = async () => {
    setTestState("sending");
    try { await authFetch(`${API_URL}/api/v1/push/test`, { method: "POST", headers: authHeaders() }); } catch {}
    setTestState("sent");
    setTimeout(() => setTestState("idle"), 3000);
  };

  return (
    <div className="max-w-2xl space-y-3">
      <div className="flex items-center justify-between mb-1">
        <h2 className="text-base font-bold text-foreground">Notificações</h2>
        {saved && <span className="flex items-center gap-1 text-xs text-emerald-500"><Check className="w-3.5 h-3.5" /> Salvo</span>}
      </div>
      <p className="text-xs text-muted-foreground mb-4">
        Escolha o que avisa no celular/computador (push do app instalado) e o que entra no sino do CRM. Vale para toda a conta.
      </p>
      {error && <p className="flex items-center gap-1.5 text-xs text-red-500"><AlertCircle className="w-3.5 h-3.5" /> {error}</p>}
      {!prefs && !error && <p className="text-sm text-muted-foreground">Carregando…</p>}

      {prefs && (
        <>
          <div className="hidden sm:flex justify-end gap-6 pr-4 text-[11px] font-medium text-muted-foreground">
            <span className="w-11 text-center">Push</span>
            <span className="w-11 text-center">Sino</span>
          </div>
          {catalog.map(({ key, label, sub }) => {
            const e = prefs.events[key] ?? { push: true, bell: true };
            return (
              <div key={key} className="surface-card flex flex-col sm:flex-row sm:items-center justify-between gap-3 p-4">
                <div className="min-w-0">
                  <p className="text-sm font-medium text-foreground">{label}</p>
                  <p className="text-xs text-muted-foreground mt-0.5">{sub}</p>
                </div>
                <div className="flex items-center gap-6 shrink-0">
                  <label className="flex items-center gap-2 text-xs text-muted-foreground">
                    <span className="sm:hidden">Push</span>
                    <Switch on={e.push} onClick={() => toggle(key, "push")} label={`${label}: push`} />
                  </label>
                  <label className="flex items-center gap-2 text-xs text-muted-foreground">
                    <span className="sm:hidden">Sino</span>
                    <Switch on={e.bell} onClick={() => toggle(key, "bell")} label={`${label}: sino`} />
                  </label>
                </div>
              </div>
            );
          })}

          <h3 className="text-sm font-bold text-foreground pt-4">Neste navegador</h3>
          <div className="surface-card flex items-center justify-between gap-3 p-4">
            <div className="min-w-0">
              <p className="text-sm font-medium text-foreground">Som de mensagem nova</p>
              <p className="text-xs text-muted-foreground mt-0.5">Toca um aviso curto quando um cliente escreve, com a tela Conversas aberta. Vale só para este navegador.</p>
            </div>
            <div className="flex items-center gap-3 shrink-0">
              <button onClick={() => playDing()} className="text-xs font-medium text-brand-600 hover:underline">Testar</button>
              <Switch on={sound} onClick={() => { setSoundEnabled(!sound); setSound(!sound); }} label="Som de mensagem nova" />
            </div>
          </div>

          <h3 className="text-sm font-bold text-foreground pt-4">Horário de silêncio</h3>
          <div className="surface-card p-4 space-y-3">
            <div className="flex items-center justify-between gap-3">
              <div>
                <p className="text-sm font-medium text-foreground">Pausar push no celular/computador</p>
                <p className="text-xs text-muted-foreground mt-0.5">Os avisos continuam chegando no sino. Horário de Brasília.</p>
              </div>
              <Switch on={prefs.quiet.enabled} onClick={() => save({ ...prefs, quiet: { ...prefs.quiet, enabled: !prefs.quiet.enabled } })} label="Horário de silêncio" />
            </div>
            {prefs.quiet.enabled && (
              <div className="flex flex-wrap items-center gap-2 text-sm text-foreground">
                <span className="text-muted-foreground">Das</span>
                <input type="time" value={prefs.quiet.start}
                  onChange={(ev) => ev.target.value && save({ ...prefs, quiet: { ...prefs.quiet, start: ev.target.value } })}
                  className="bg-muted/40 border border-border rounded-lg px-2 py-1 text-sm" />
                <span className="text-muted-foreground">às</span>
                <input type="time" value={prefs.quiet.end}
                  onChange={(ev) => ev.target.value && save({ ...prefs, quiet: { ...prefs.quiet, end: ev.target.value } })}
                  className="bg-muted/40 border border-border rounded-lg px-2 py-1 text-sm" />
              </div>
            )}
          </div>

          <div className="surface-card flex items-center justify-between gap-3 p-4">
            <div>
              <p className="text-sm font-medium text-foreground">Testar push</p>
              <p className="text-xs text-muted-foreground mt-0.5">Manda um aviso para todos os aparelhos com notificações ativadas.</p>
            </div>
            <button onClick={sendTest} disabled={testState === "sending"}
              className="px-3 py-1.5 rounded-lg bg-primary/10 text-primary text-xs font-semibold hover:bg-primary/20 disabled:opacity-50 shrink-0">
              {testState === "sent" ? "Enviado" : testState === "sending" ? "Enviando…" : "Enviar teste"}
            </button>
          </div>
        </>
      )}
    </div>
  );
}

/* ── INTEGRAÇÕES ── */
function TabIntegracoes() {
  const router = useRouter();
  const [waStatus, setWaStatus] = useState<"checking" | "connected" | "disconnected">("checking");

  const checkWaStatus = useCallback(async () => {
    try {
      const res = await authFetch(`${API_URL}/api/v1/whatsapp-cloud/status`, { headers: authHeaders() });
      if (!res.ok) { setWaStatus("disconnected"); return; }
      const data = await res.json();
      setWaStatus(data.connected ? "connected" : "disconnected");
    } catch {
      setWaStatus("disconnected");
    }
  }, []);

  useEffect(() => { checkWaStatus(); }, [checkWaStatus]);

  const [kommoStats, setKommoStats] = useState<{ total: number; entrada: number; qualificados: number; atendimento: number; clientes: number; won: number; lost: number; conversionRate: number } | null>(null);
  const [kommoCopied, setKommoCopied] = useState(false);
  const KOMMO_WEBHOOK_URL = `${typeof window !== "undefined" ? window.location.origin.replace(":3000", ":3001") : ""}/api/v1/webhooks/kommo`.replace("http://localhost:3001", "https://renewed-youth-production-7d32.up.railway.app");

  useEffect(() => {
    authFetch(`${API_URL}/api/v1/kommo/stats`, { headers: authHeaders() })
      .then(r => r.ok ? r.json() : null)
      .then(d => d && setKommoStats(d))
      .catch(() => {});
  }, []);

  // Ativas × Disponíveis: o que está desconectado desce para os cards pequenos com "Ativar"
  const [conn, setConn] = useState<{ google: boolean | null; meta: boolean | null; kommo: boolean | null; instagram: boolean | null }>({ google: null, meta: null, kommo: null, instagram: null });
  const [activating, setActivating] = useState("");
  const loadConn = useCallback(async () => {
    const get = (path: string) => authFetch(`${API_URL}/api/v1/${path}`, { headers: authHeaders() }).then(r => r.ok ? r.json() : null).catch(() => null);
    const [g, m, k, ig] = await Promise.all([get("google/status"), get("meta-ads/status"), get("kommo/status"), get("instagram/status")]);
    setConn({ google: !!g?.connected, meta: !!m?.connected, kommo: k ? !!k.active : true, instagram: !!ig?.connected });
  }, []);
  useEffect(() => { loadConn(); }, [loadConn]);

  const setKommo = async (active: boolean) => {
    if (!active && !confirm("Desativar o Kommo? O webhook passa a ser ignorado. Os leads já recebidos ficam guardados e dá para ativar de novo.")) return;
    setActivating("kommo");
    try {
      await authFetch(`${API_URL}/api/v1/kommo${active ? "/activate" : ""}`, { method: active ? "POST" : "DELETE", headers: authHeaders() });
      await loadConn();
    } finally { setActivating(""); }
  };
  const activateWith = (key: string, start: () => Promise<void>) => async () => {
    setActivating(key);
    try { await start(); } catch (e: any) {
      const m = e?.response?.data?.message;
      alert((Array.isArray(m) ? m[0] : m) || e?.message || "Não foi possível ativar.");
      setActivating("");
    }
  };

  const available = [
    waStatus === "disconnected" && { key: "wa", name: "WhatsApp", desc: "Atenda e automatize pelo WhatsApp", icon: "💬", onActivate: async () => router.push("/dashboard/whatsapp?config=1") },
    conn.google === false && { key: "google", name: "Google Agenda", desc: "Agendamentos com Google Meet", icon: "📅", onActivate: activateWith("google", startGoogleConnect) },
    conn.meta === false && { key: "meta", name: "Meta Ads", desc: "Investimento e leads dos anúncios", icon: "📣", onActivate: activateWith("meta", startMetaConnect) },
    conn.instagram === false && { key: "instagram", name: "Instagram", desc: "DMs, comentários e stories no CRM", icon: "📸", onActivate: async () => {
      // Sem token no servidor (ou token sem acesso): abre o card para colar o token do usuário de sistema
      setActivating("instagram");
      try { await startInstagramConnect(); await loadConn(); } catch { setConn((c) => ({ ...c, instagram: true })); } finally { setActivating(""); }
    } },
    conn.kommo === false && { key: "kommo", name: "Kommo CRM", desc: "Receba leads do funil do Kommo", icon: "🎯", onActivate: () => setKommo(true) },
  ].filter(Boolean) as { key: string; name: string; desc: string; icon: string; onActivate: () => void | Promise<void> }[];

  const copyWebhookUrl = () => {
    navigator.clipboard.writeText(KOMMO_WEBHOOK_URL);
    setKommoCopied(true);
    setTimeout(() => setKommoCopied(false), 2000);
  };

  const comingSoon = [
    { name: "OpenAI / IA", desc: "Potencialize bots e análises", icon: "✨" },
    { name: "Google Drive", desc: "Anexe arquivos da nuvem", icon: "📁" },
    { name: "Zapier", desc: "Conecte +5000 apps", icon: "⚡" },
    { name: "Nuvemshop", desc: "Sincronize pedidos e clientes", icon: "🛒" },
  ];

  return (
    <div className="max-w-3xl space-y-6">
      <div>
        <h2 className="text-base font-bold text-foreground mb-4">Integrações Ativas</h2>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4 items-start">
          
          {/* Card Especial do WhatsApp */}
          {waStatus !== "disconnected" && <div className="surface-card p-5 flex flex-col">
            <div className="flex items-start justify-between mb-3">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-xl bg-muted/50 flex items-center justify-center text-xl">💬</div>
                <div>
                  <p className="font-semibold text-foreground text-sm">WhatsApp</p>
                  <p className="text-xs text-muted-foreground mt-0.5">Conecte sua conta do WhatsApp</p>
                </div>
              </div>
              <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold border ${
                waStatus === "connected"
                  ? "bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 border-emerald-500/30"
                  : waStatus === "checking" ? "bg-muted text-muted-foreground" : "bg-amber-500/15 text-amber-700 dark:text-amber-400 border-amber-500/30"
              }`}>
                {waStatus === "connected" ? "Conectado" : waStatus === "checking" ? "Verificando..." : "Desconectado"}
              </span>
            </div>

            <button
              onClick={() => router.push("/dashboard/whatsapp?config=1")}
              className={`w-full py-2 mt-auto text-sm font-medium rounded-xl transition-colors ${
                waStatus === "connected"
                  ? "border border-border text-muted-foreground hover:bg-muted/50"
                  : "text-white bg-gradient-primary hover:opacity-90"
              }`}>
              {waStatus === "connected" ? "Gerenciar" : "Configurar"}
            </button>
          </div>}

          {/* Card do Asaas */}
          <div className="surface-card p-5 flex flex-col">
            <div className="flex items-start justify-between mb-3">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-xl bg-muted/50 flex items-center justify-center text-xl">💳</div>
                <div>
                  <p className="font-semibold text-foreground text-sm">Asaas</p>
                  <p className="text-xs text-muted-foreground mt-0.5">Cobranças e pagamentos automáticos</p>
                </div>
              </div>
              <span className="px-2 py-0.5 rounded-full text-[10px] font-bold border bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 border-emerald-500/30">
                Conectado
              </span>
            </div>
            <button className="w-full py-2 mt-auto text-sm font-medium rounded-xl transition-colors border border-border text-muted-foreground hover:bg-muted/50">
              Gerenciar
            </button>
          </div>

          {conn.google && <GoogleCalendarCard onChange={loadConn} />}

          {conn.meta && <MetaAdsCard onChange={loadConn} />}

          {conn.instagram && <InstagramCard onChange={loadConn} />}

          {/* Card do Kommo */}
          {conn.kommo && <div className="surface-card p-5 flex flex-col md:col-span-2">
            <div className="flex items-start justify-between mb-3">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-xl bg-muted/50 flex items-center justify-center text-xl">🎯</div>
                <div>
                  <p className="font-semibold text-foreground text-sm">Kommo CRM</p>
                  <p className="text-xs text-muted-foreground mt-0.5">Sincronize leads do funil de vendas</p>
                </div>
              </div>
              <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold border ${
                kommoStats && kommoStats.total > 0
                  ? "bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 border-emerald-500/30"
                  : "bg-amber-500/15 text-amber-700 dark:text-amber-400 border-amber-500/30"
              }`}>
                {kommoStats && kommoStats.total > 0 ? "Ativo" : "Aguardando setup"}
              </span>
            </div>

            {kommoStats && kommoStats.total > 0 && (
              <div className="space-y-3 mb-4">
                <div className="grid grid-cols-3 gap-2">
                  <div className="bg-muted/30 rounded-xl p-3 text-center">
                    <p className="text-lg font-bold text-foreground">{kommoStats.total}</p>
                    <p className="text-[10px] text-muted-foreground">Total</p>
                  </div>
                  <div className="bg-muted/30 rounded-xl p-3 text-center">
                    <p className="text-lg font-bold text-blue-600 dark:text-blue-400">{kommoStats.entrada}</p>
                    <p className="text-[10px] text-muted-foreground">Entrada</p>
                  </div>
                  <div className="bg-muted/30 rounded-xl p-3 text-center">
                    <p className="text-lg font-bold text-yellow-700 dark:text-yellow-400">{kommoStats.qualificados}</p>
                    <p className="text-[10px] text-muted-foreground">Qualificados</p>
                  </div>
                </div>
                <div className="grid grid-cols-4 gap-2">
                  <div className="bg-muted/30 rounded-xl p-3 text-center">
                    <p className="text-lg font-bold text-purple-600 dark:text-purple-400">{kommoStats.atendimento}</p>
                    <p className="text-[10px] text-muted-foreground">Em atendimento</p>
                  </div>
                  <div className="bg-muted/30 rounded-xl p-3 text-center">
                    <p className="text-lg font-bold text-emerald-600 dark:text-emerald-400">{kommoStats.won}</p>
                    <p className="text-[10px] text-muted-foreground">Fechados</p>
                  </div>
                  <div className="bg-muted/30 rounded-xl p-3 text-center">
                    <p className="text-lg font-bold text-red-600 dark:text-red-400">{kommoStats.lost}</p>
                    <p className="text-[10px] text-muted-foreground">Perdidos</p>
                  </div>
                  <div className="bg-muted/30 rounded-xl p-3 text-center">
                    <p className="text-lg font-bold text-primary">{kommoStats.conversionRate}%</p>
                    <p className="text-[10px] text-muted-foreground">Conversão</p>
                  </div>
                </div>
              </div>
            )}

            <div className="mb-3">
              <p className="text-xs text-muted-foreground mb-1.5">URL do Webhook — cole no Kommo em Configurações → Web Hooks:</p>
              <div className="flex gap-2">
                <code className="flex-1 text-[10px] bg-muted/50 border border-border rounded-lg px-3 py-2 text-muted-foreground truncate font-mono">
                  {KOMMO_WEBHOOK_URL}
                </code>
                <button onClick={copyWebhookUrl} className="px-3 py-2 text-xs font-medium border border-border rounded-lg hover:bg-muted/50 transition-colors shrink-0 flex items-center gap-1.5">
                  {kommoCopied ? <><Check className="w-3 h-3 text-emerald-600 dark:text-emerald-400" />Copiado!</> : <><Hash className="w-3 h-3" />Copiar</>}
                </button>
              </div>
              <p className="text-[10px] text-muted-foreground mt-2">Eventos: Adicionar lead, Atualizar lead, Mudar status</p>
            </div>
            <button onClick={() => setKommo(false)} disabled={activating === "kommo"}
              className="w-full py-2 mt-auto text-sm font-medium rounded-xl border border-border text-muted-foreground hover:bg-muted/50 hover:text-red-600 dark:hover:text-red-400 disabled:opacity-50">
              Desativar integração
            </button>
          </div>}

        </div>
      </div>

      {available.length > 0 && (
        <div>
          <h2 className="text-base font-bold text-foreground mb-1">Disponíveis</h2>
          <p className="text-xs text-muted-foreground mb-4">Integrações prontas para ativar</p>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            {available.map(intg => (
              <div key={intg.key} className="surface-card p-4 flex flex-col">
                <div className="flex items-center gap-3 mb-3">
                  <div className="w-9 h-9 rounded-xl bg-muted/50 flex items-center justify-center text-lg">{intg.icon}</div>
                  <div>
                    <p className="font-semibold text-foreground text-sm">{intg.name}</p>
                    <p className="text-xs text-muted-foreground">{intg.desc}</p>
                  </div>
                </div>
                <button onClick={intg.onActivate} disabled={activating === intg.key}
                  className="self-start mt-auto px-4 py-1.5 text-xs font-semibold rounded-full text-white bg-gradient-primary hover:opacity-90 disabled:opacity-50">
                  {activating === intg.key ? "Ativando..." : "Ativar"}
                </button>
              </div>
            ))}
          </div>
        </div>
      )}

      <div>
        <h2 className="text-base font-bold text-foreground mb-1">Em breve</h2>
        <p className="text-xs text-muted-foreground mb-4">Integrações que estamos desenvolvendo</p>
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          {comingSoon.map(intg => (
            <div key={intg.name} className="surface-card p-4 opacity-60">
              <div className="flex items-center gap-3 mb-3">
                <div className="w-9 h-9 rounded-xl bg-muted/50 flex items-center justify-center text-lg">{intg.icon}</div>
                <div>
                  <p className="font-semibold text-foreground text-sm">{intg.name}</p>
                  <p className="text-xs text-muted-foreground">{intg.desc}</p>
                </div>
              </div>
              <div className="w-full py-1.5 text-center text-xs font-medium text-muted-foreground border border-border rounded-xl">
                Em breve
              </div>
            </div>
          ))}
        </div>
      </div>

      <div className="surface-card p-4 flex items-center justify-between">
        <div>
          <p className="text-sm font-medium text-foreground">Não encontrou a integração que precisa?</p>
          <p className="text-xs text-muted-foreground mt-0.5">Envie sua sugestão e avaliaremos.</p>
        </div>
        <button className="px-4 py-2 text-sm font-semibold text-white bg-gradient-primary rounded-xl hover:opacity-90 transition-opacity shrink-0">
          Sugerir Integração
        </button>
      </div>
    </div>
  );
}

/* ── PÁGINA PRINCIPAL ── */
export default function ConfiguracoesPage() {
  const [activeTab, setActiveTab] = useState("Perfil");

  // ?tab=Integrações (volta do "Conectar Google" / "Conectar Meta Ads")
  useEffect(() => {
    const t = new URLSearchParams(window.location.search).get("tab");
    if (t && tabs.some((x) => x.key === t)) setActiveTab(t);
  }, []);


  return (
    <div className="h-full flex flex-col bg-background">
      <div className="border-b border-border bg-background/80 backdrop-blur-xl px-6 py-5 shrink-0">
        <h1 className="text-2xl font-bold text-foreground">Configurações</h1>
        <p className="text-sm text-muted-foreground mt-0.5">Personalize sua experiência no Dua CRM</p>
        <div className="flex gap-1 mt-4 overflow-x-auto scrollbar-none">
          {tabs.map(({ key, icon: Icon }) => (
            <button key={key} onClick={() => setActiveTab(key)}
              className={`flex items-center gap-1.5 px-4 py-2 text-sm font-medium rounded-xl transition-colors whitespace-nowrap ${
                activeTab === key ? "bg-primary/10 text-primary" : "text-muted-foreground hover:bg-muted/50 hover:text-foreground"
              }`}>
              <Icon className="w-4 h-4" />{key}
            </button>
          ))}
        </div>
      </div>
      <div className="flex-1 overflow-auto scrollbar-none p-6">
        {activeTab === "Perfil" && <TabPerfil />}
        {activeTab === "Aparência" && <TabAparencia />}
        {activeTab === "Notificações" && <TabNotificacoes />}
        {activeTab === "Integrações" && <TabIntegracoes />}
        {activeTab === "Agendamento" && <BookingSettings />}
        {activeTab === "Templates" && <TemplatesManager />}
      </div>
    </div>
  );
}
