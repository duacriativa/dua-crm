"use client";
import { authFetch } from "@/lib/auth-fetch";

import { useState, useEffect, useCallback, useRef } from "react";
import { useParams, useRouter } from "next/navigation";
import {
  ArrowLeft, Phone, Mail, Instagram, Tag, Calendar,
  DollarSign, MessageCircle, Edit, MoreVertical, Trash2,
  User, Clock, Globe, Filter, Briefcase, Search,
  Save, ChevronRight, Sparkles, AlertTriangle, TrendingUp,
  Star, Zap, ChevronDown, Check, FileText, Plus, XCircle, CheckCircle2, Copy,
  Gift, ExternalLink, Eye, Download, Cake,
} from "lucide-react";
import api from "@/lib/api";

const API_URL = "";

function getToken() {
  return typeof window !== "undefined" ? localStorage.getItem("access_token") : "";
}

function authHeaders() {
  return { "Content-Type": "application/json", Authorization: `Bearer ${getToken()}` };
}

interface Contact {
  id: string;
  name: string;
  phone?: string | null;
  email?: string | null;
  instagramHandle?: string | null;
  birthday?: string | null; // "MM-DD"
  tags?: string[];
  notes?: string | null;
  analysisInstagram?: string | null;
  segment?: string;
  createdAt: string;
  updatedAt: string;
  pipelineLeads?: any[];
}

/** Análise para o cliente (página pública, PDF e texto de WhatsApp), ver POST /contacts/:id/diagnosis */
interface ClientDiagnosis {
  url: string;
  pdfUrl: string;
  instagramHandle: string;
  whatsappText: string;
  phone: string | null;
  score: number | null;
  viewCount: number;
  lastViewedAt: string | null;
  createdAt: string;
}

interface InstagramAnalysis {
  score?: number | null;
  resumo?: string;
  pontos_fortes?: string[];
  oportunidades?: string[];
  alertas?: string[];
  estrategia_recomendada?: string;
  mensagem_whatsapp?: string;
}

const LOADING_STEPS = [
  "Buscando perfil...",
  "Analisando conteúdo...",
  "Gerando estratégia...",
  "Escrevendo mensagem...",
];

const SEG_COLOR: Record<string, string> = {
  NEW: "bg-blue-500/15 text-blue-600 dark:text-blue-400 border-blue-500/30",
  ACTIVE: "bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 border-emerald-500/30",
  VIP: "bg-amber-500/15 text-amber-700 dark:text-amber-400 border-amber-500/30",
  AT_RISK: "bg-red-500/15 text-red-600 dark:text-red-400 border-red-500/30",
  DORMANT: "bg-slate-500/15 text-muted-foreground border-slate-500/30",
};
const SEG_LABEL: Record<string, string> = {
  NEW: "Novo", ACTIVE: "Ativo", VIP: "VIP", AT_RISK: "Em Risco", DORMANT: "Inativo",
};

/* ── SegmentBadge ── clickable segment selector */
function SegmentBadge({ contactId, segment, onChange }: { contactId: string; segment?: string; onChange: (s: string) => void }) {
  const [open, setOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const handler = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("click", handler);
    return () => document.removeEventListener("click", handler);
  }, []);

  const select = async (val: string) => {
    setOpen(false);
    setSaving(true);
    onChange(val);
    try {
      await authFetch(`${API_URL}/api/v1/contacts/${contactId}`, {
        method: "PATCH", headers: authHeaders(),
        body: JSON.stringify({ segment: val }),
      });
    } finally { setSaving(false); }
  };

  const seg = segment || "NEW";
  return (
    <div className="relative" ref={ref}>
      <button
        onClick={e => { e.stopPropagation(); setOpen(v => !v); }}
        className={`flex items-center gap-1 text-xs font-semibold px-2 py-0.5 rounded-full border cursor-pointer hover:opacity-80 transition-opacity ${SEG_COLOR[seg] ?? SEG_COLOR.NEW}`}
      >
        {saving ? "..." : (SEG_LABEL[seg] ?? seg)}
        <ChevronDown size={11} className="opacity-70" />
      </button>
      {open && (
        <div className="absolute left-0 top-7 bg-card border border-border rounded-xl shadow-elegant z-50 w-36 py-1 overflow-hidden">
          {Object.entries(SEG_LABEL).map(([val, label]) => (
            <button key={val} onClick={() => select(val)}
              className={`w-full flex items-center gap-2 px-3 py-2 text-xs font-semibold hover:bg-muted/60 transition-colors text-left ${seg === val ? "text-primary" : "text-foreground"}`}>
              <span className={`w-2 h-2 rounded-full shrink-0 ${val === "NEW" ? "bg-blue-400" : val === "ACTIVE" ? "bg-emerald-400" : val === "VIP" ? "bg-amber-400" : val === "AT_RISK" ? "bg-red-400" : "bg-slate-400"}`} />
              {label}
              {seg === val && <Check size={12} className="ml-auto text-primary" />}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}


/* ── NotesEditor ── */
function NotesEditor({ contactId, initialNotes, onSaved }: { contactId: string; initialNotes: string; onSaved: (notes: string) => void }) {
  const [notes, setNotes] = useState(initialNotes);
  const [editing, setEditing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState("");

  // Sincroniza quando initialNotes mudar (ex: BusinessProfileEditor salva e altera as notes)
  useEffect(() => { if (!editing) setNotes(initialNotes); }, [initialNotes, editing]);

  const save = async () => {
    setSaving(true);
    setSaveError("");
    try {
      const res = await authFetch(`${API_URL}/api/v1/contacts/${contactId}`, {
        method: "PATCH", headers: authHeaders(), body: JSON.stringify({ notes }),
      });
      if (!res.ok) { setSaveError("Erro ao salvar. Tente novamente."); return; }
      // Atualiza o contato da página: sem isso a sincronização acima trazia o texto antigo de volta
      onSaved(notes);
      setEditing(false);
    } catch { setSaveError("Erro de conexão."); }
    finally { setSaving(false); }
  };
  if (editing) return (
    <div className="space-y-2">
      <textarea rows={5} value={notes} onChange={e => setNotes(e.target.value)} autoFocus
        className="w-full px-4 py-3 text-sm bg-muted/50 border border-primary/50 rounded-xl focus:outline-none focus:ring-2 focus:ring-primary/50 text-foreground resize-none" />
      {saveError && <p className="text-xs text-red-500 font-medium">{saveError}</p>}
      <div className="flex gap-2">
        <button onClick={save} disabled={saving} className="px-4 py-2 text-xs font-semibold text-white bg-gradient-primary rounded-xl hover:opacity-90 disabled:opacity-50">
          {saving ? "Salvando..." : "Salvar"}
        </button>
        <button onClick={() => { setEditing(false); setSaveError(""); }} className="px-4 py-2 text-xs text-muted-foreground border border-border rounded-xl hover:bg-muted/50">Cancelar</button>
      </div>
    </div>
  );
  return (
    <div className="bg-muted/30 rounded-2xl p-5 border border-border cursor-pointer hover:border-primary/30 transition-colors" onClick={() => setEditing(true)}>
      <p className="text-sm text-foreground leading-relaxed whitespace-pre-wrap">
        {notes || <span className="text-muted-foreground italic">Clique para adicionar uma nota...</span>}
      </p>
    </div>
  );
}

/** "MM-DD" (banco) → "dd/mm" (tela). */
function birthdayToForm(b?: string | null) {
  return b && /^\d{2}-\d{2}$/.test(b) ? `${b.slice(3)}/${b.slice(0, 2)}` : "";
}

/** "dd/mm" → "MM-DD"; vazio → null; inválido → undefined. */
function birthdayFromForm(v: string): string | null | undefined {
  const t = v.trim();
  if (!t) return null;
  const m = t.match(/^(\d{1,2})\s*[/.-]\s*(\d{1,2})$/);
  if (!m) return undefined;
  const d = Number(m[1]), mo = Number(m[2]);
  if (mo < 1 || mo > 12 || d < 1 || d > new Date(Date.UTC(2024, mo, 0)).getUTCDate()) return undefined;
  return `${String(mo).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
}

/* ── ContactInfoEditor ── */
function ContactInfoEditor({ contact, onSave }: { contact: any; onSave: (f: any) => void }) {
  const [editing, setEditing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState("");
  const [form, setForm] = useState({ phone: contact.phone || "", email: contact.email || "", instagramHandle: contact.instagramHandle || "", birthday: birthdayToForm(contact.birthday) });

  // Sincroniza o formulário sempre que o contato mudar (ex: após salvar ou recarregar)
  useEffect(() => {
    setForm({
      phone: contact.phone || "",
      email: contact.email || "",
      instagramHandle: contact.instagramHandle || "",
      birthday: birthdayToForm(contact.birthday),
    });
  }, [contact.phone, contact.email, contact.instagramHandle, contact.birthday]);

  const save = async () => {
    setSaving(true);
    setSaveError("");
    try {
      const phone = form.phone.trim() || null;
      const email = form.email.trim() || null;
      const instagramHandle = form.instagramHandle.trim().replace("@", "") || null;
      const birthday = birthdayFromForm(form.birthday);
      if (birthday === undefined) { setSaveError("Aniversário inválido. Use dia/mês, ex: 05/11."); return; }
      const res = await authFetch(`${API_URL}/api/v1/contacts/${contact.id}`, {
        method: "PATCH", headers: authHeaders(),
        body: JSON.stringify({ phone, email, instagramHandle, birthday }),
      });
      if (!res.ok) { setSaveError("Erro ao salvar. Tente novamente."); return; }
      onSave({ phone, email, instagramHandle, birthday });
      setEditing(false);
    } catch { setSaveError("Erro de conexão. Tente novamente."); }
    finally { setSaving(false); }
  };

  const inp = "w-full px-3 py-2 text-sm bg-muted/50 border border-border rounded-xl focus:outline-none focus:ring-2 focus:ring-primary/50 text-foreground placeholder:text-muted-foreground";

  return (
    <div className="bg-card surface-card p-5 shadow-none border border-border">
      <div className="flex items-center justify-between mb-5 px-1">
        <h3 className="text-xs font-bold text-muted-foreground uppercase tracking-widest">Informações de Contato</h3>
        {!editing && (
          <button onClick={() => setEditing(true)} className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-primary border border-primary/30 rounded-xl hover:bg-primary/5 transition-colors">
            <Edit size={12} /> Editar
          </button>
        )}
      </div>

      {editing ? (
        <div className="space-y-3">
          <div>
            <label className="text-[10px] font-bold text-muted-foreground uppercase tracking-tighter block mb-1">WhatsApp</label>
            <input value={form.phone} onChange={e => setForm(f => ({ ...f, phone: e.target.value }))}
              placeholder="+5511999999999" className={inp} />
          </div>
          <div>
            <label className="text-[10px] font-bold text-muted-foreground uppercase tracking-tighter block mb-1">E-mail</label>
            <input value={form.email} onChange={e => setForm(f => ({ ...f, email: e.target.value }))}
              placeholder="email@exemplo.com" type="email" className={inp} />
          </div>
          <div>
            <label className="text-[10px] font-bold text-muted-foreground uppercase tracking-tighter block mb-1">Instagram</label>
            <input value={form.instagramHandle} onChange={e => setForm(f => ({ ...f, instagramHandle: e.target.value }))}
              placeholder="@suamarca" className={inp} />
          </div>
          <div>
            <label className="text-[10px] font-bold text-muted-foreground uppercase tracking-tighter block mb-1">Aniversário</label>
            <input value={form.birthday} onChange={e => setForm(f => ({ ...f, birthday: e.target.value }))}
              placeholder="dd/mm" inputMode="numeric" maxLength={5} className={inp} />
          </div>
          {saveError && <p className="text-xs text-red-500 font-medium">{saveError}</p>}
          <div className="flex gap-2 pt-1">
            <button onClick={save} disabled={saving}
              className="flex-1 py-2 text-xs font-semibold text-white bg-gradient-primary rounded-xl hover:opacity-90 disabled:opacity-50">
              {saving ? "Salvando..." : "Salvar"}
            </button>
            <button onClick={() => { setEditing(false); setSaveError(""); }} className="px-3 py-2 text-xs text-muted-foreground border border-border rounded-xl hover:bg-muted/50">
              Cancelar
            </button>
          </div>
        </div>
      ) : (
        <div className="space-y-3">
          {[
            { label: "WhatsApp", value: contact.phone, icon: <Phone size={18} />, color: "bg-green-500/10 text-green-600" },
            { label: "E-mail", value: contact.email, icon: <Mail size={18} />, color: "bg-blue-500/10 text-blue-600" },
            { label: "Instagram", value: contact.instagramHandle ? `@${contact.instagramHandle.replace("@", "")}` : null, icon: <Instagram size={18} />, color: "bg-pink-500/10 text-pink-500" },
            { label: "Aniversário", value: birthdayToForm(contact.birthday) || null, icon: <Cake size={18} />, color: "bg-rose-500/10 text-rose-500" },
          ].map(({ label, value, icon, color }) => (
            <div key={label} className="flex items-center gap-3 p-3 rounded-2xl hover:bg-muted/30 transition-colors">
              <div className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 ${color}`}>{icon}</div>
              <div className="min-w-0">
                <p className="text-[10px] text-muted-foreground font-bold uppercase tracking-tighter leading-none mb-1">{label}</p>
                <p className="text-sm font-semibold text-foreground truncate">{value || "—"}</p>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

/* ── BusinessProfileEditor ── */
const FATURAMENTO_OPTIONS = ["Menos de R$ 50k/mês","R$ 50k – R$ 100k/mês","R$ 100k – R$ 150k/mês","Acima de R$ 150k/mês"];
const MODELO_VENDA_OPTIONS = ["E-commerce próprio","Instagram/WhatsApp","Marketplace (Shopee, Mercado Livre)","Loja física + online","Atacado"];

function BusinessProfileEditor({ contact, onSave, onSaved }: { contact: any; onSave: (f: any) => void; onSaved: (patch: { notes: string; instagramHandle: string | null }) => void }) {
  const [open, setOpen] = useState(false);
  const [form, setForm] = useState({ faturamento: "", investimento: "", modelo: "", interesse: "", instagram: contact.instagramHandle || "" });
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState("");

  // Sincroniza quando o contato mudar (dados do banco ou de outro editor)
  useEffect(() => {
    const n = contact.notes || "";
    setForm(f => ({
      ...f,
      instagram: contact.instagramHandle || f.instagram,
      faturamento: n.includes("Faturamento:") ? n.split("Faturamento:")[1].split("\n")[0].trim() : f.faturamento,
      investimento: n.includes("Investimento atual:") ? n.split("Investimento atual:")[1].split("\n")[0].trim() : f.investimento,
      modelo: n.includes("Modelo de venda:") ? n.split("Modelo de venda:")[1].split("\n")[0].trim() : f.modelo,
      interesse: n.includes("Interesse:") ? n.split("Interesse:")[1].split("\n")[0].trim() : f.interesse,
    }));
  }, [contact.notes, contact.instagramHandle]);

  const save = async () => {
    setSaving(true);
    setSaveError("");
    try {
      const profileBlock = [
        form.faturamento && `Faturamento: ${form.faturamento}`,
        form.investimento && `Investimento atual: ${form.investimento}`,
        form.modelo && `Modelo de venda: ${form.modelo}`,
        form.interesse && `Interesse: ${form.interesse}`,
      ].filter(Boolean).join("\n");
      const cleanNotes = (contact.notes || "").split("\n")
        .filter((l: string) => !l.startsWith("Faturamento:") && !l.startsWith("Investimento atual:") && !l.startsWith("Modelo de venda:") && !l.startsWith("Interesse:"))
        .join("\n").trim();
      const body: any = { instagramHandle: form.instagram || null, notes: [profileBlock, cleanNotes].filter(Boolean).join("\n") };
      const res = await authFetch(`${API_URL}/api/v1/contacts/${contact.id}`, { method: "PATCH", headers: authHeaders(), body: JSON.stringify(body) });
      if (!res.ok) { setSaveError("Erro ao salvar. Tente novamente."); return; }
      onSave({ faturamento: form.faturamento, investimento: form.investimento, interesse: form.interesse });
      onSaved({ notes: body.notes, instagramHandle: body.instagramHandle });
      setOpen(false);
    } catch { setSaveError("Erro de conexão."); }
    finally { setSaving(false); }
  };
  const inp = "w-full px-3 py-2 text-sm bg-muted/50 border border-border rounded-xl focus:outline-none focus:ring-2 focus:ring-primary/50 text-foreground placeholder:text-muted-foreground";
  return (
    <>
      <button onClick={() => setOpen(true)} className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-primary border border-primary/30 rounded-xl hover:bg-primary/5 transition-colors ml-auto">
        <Edit size={12} /> Editar
      </button>
      {open && (
        <div className="fixed inset-0 bg-black/60 backdrop-blur-sm z-50 flex items-center justify-center p-4">
          <div className="bg-card border border-border rounded-3xl shadow-2xl w-full max-w-md p-6 max-h-[85vh] overflow-y-auto scrollbar-none">
            <h3 className="text-lg font-bold text-foreground mb-4">Editar Perfil do Negócio</h3>
            <div className="space-y-3">
              <div><label className="text-xs font-medium text-muted-foreground block mb-1">@Instagram</label>
                <input value={form.instagram} onChange={e => setForm(f => ({...f, instagram: e.target.value}))} placeholder="@suamarca" className={inp} /></div>
              <div><label className="text-xs font-medium text-muted-foreground block mb-1">Faturamento Mensal</label>
                <select value={form.faturamento} onChange={e => setForm(f => ({...f, faturamento: e.target.value}))} className={`${inp} appearance-none`}>
                  <option value="">Selecione...</option>{FATURAMENTO_OPTIONS.map(o => <option key={o}>{o}</option>)}
                </select></div>
              <div><label className="text-xs font-medium text-muted-foreground block mb-1">Modelo de Venda</label>
                <select value={form.modelo} onChange={e => setForm(f => ({...f, modelo: e.target.value}))} className={`${inp} appearance-none`}>
                  <option value="">Selecione...</option>{MODELO_VENDA_OPTIONS.map(o => <option key={o}>{o}</option>)}
                </select></div>
              <div><label className="text-xs font-medium text-muted-foreground block mb-1">Investimento Atual em Marketing</label>
                <input value={form.investimento} onChange={e => setForm(f => ({...f, investimento: e.target.value}))} placeholder="Ex: R$ 1.000/mês em ads" className={inp} /></div>
              <div><label className="text-xs font-medium text-muted-foreground block mb-1">Interesse / Serviço</label>
                <input value={form.interesse} onChange={e => setForm(f => ({...f, interesse: e.target.value}))} placeholder="Ex: Social Media, Tráfego" className={inp} /></div>
            </div>
            {saveError && <p className="text-xs text-red-500 font-medium mt-3">{saveError}</p>}
            <div className="flex gap-3 mt-3">
              <button onClick={() => { setOpen(false); setSaveError(""); }} className="flex-1 py-2.5 text-sm text-muted-foreground border border-border rounded-xl hover:bg-muted/50">Cancelar</button>
              <button onClick={save} disabled={saving} className="flex-1 py-2.5 text-sm font-semibold text-white bg-gradient-primary rounded-xl hover:opacity-90 disabled:opacity-50">
                {saving ? "Salvando..." : "Salvar"}
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}

const SERVICE_CONFIG: Record<string, { short: string; color: string }> = {
  SOCIAL_MEDIA: { short: "G. Redes",    color: "bg-violet-100 text-violet-700" },
  PAID_TRAFFIC:  { short: "G. Anúncios", color: "bg-blue-100 text-blue-700" },
  CRM_SETUP:     { short: "CRM",         color: "bg-emerald-100 text-emerald-700" },
  CONSULTING:    { short: "Consultoria", color: "bg-amber-100 text-amber-700" },
  OTHER:         { short: "Outro",       color: "bg-gray-100 text-gray-600" },
};

function fmtVal(v: number) {
  return new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" }).format(v);
}

/* ── Histórico de compras: vendas ganhas no funil, contratos e planos pagos ── */
type Purchase = {
  kind: "SALE" | "CONTRACT" | "PLAN"; id: string; date: string; title: string; serviceType?: string;
  detail: string; value: number; estimated: boolean; status: string;
};
const PURCHASE_KIND: Record<Purchase["kind"], { label: string; color: string }> = {
  SALE:     { label: "Venda",    color: "bg-green-500/10 text-green-700" },
  CONTRACT: { label: "Contrato", color: "bg-blue-500/10 text-blue-700" },
  PLAN:     { label: "Plano",    color: "bg-purple-500/10 text-purple-700" },
};
const CONTRACT_STATUS: Record<string, string> = { ACTIVE: "ativo", FINISHED: "encerrado", CANCELLED: "cancelado" };

function PurchaseHistory({ contactId }: { contactId: string }) {
  const [data, setData] = useState<{ total: number; count: number; hasEstimate: boolean; items: Purchase[] } | null>(null);
  const [error, setError] = useState(false);
  const [expanded, setExpanded] = useState(false);

  useEffect(() => {
    setData(null); setError(false);
    authFetch(`${API_URL}/api/v1/contacts/${contactId}/purchases`, { headers: authHeaders() })
      .then(async (res) => { if (!res.ok) throw new Error(); setData(await res.json()); })
      .catch(() => setError(true));
  }, [contactId]);

  const items = data?.items ?? [];
  const visible = expanded ? items : items.slice(0, 5);
  return (
    <div className="bg-card surface-card p-6 shadow-none border border-border">
      <div className="flex items-center gap-3 mb-5">
        <div className="w-10 h-10 rounded-xl bg-green-500/10 flex items-center justify-center text-green-600">
          <DollarSign size={20} />
        </div>
        <div className="flex-1 min-w-0">
          <h2 className="text-lg font-bold text-foreground">Histórico de compras</h2>
          {data && data.count > 0 && (
            <p className="text-xs text-muted-foreground">{data.count} {data.count === 1 ? "compra" : "compras"} com a Dua</p>
          )}
        </div>
        {data && data.count > 0 && (
          <div className="text-right">
            <p className="text-[10px] font-bold text-muted-foreground uppercase tracking-wider">Total</p>
            <p className="text-xl font-bold text-green-600">{fmtVal(data.total)}</p>
          </div>
        )}
      </div>

      {error ? (
        <p className="text-sm text-red-500">Não foi possível carregar o histórico.</p>
      ) : !data ? (
        <p className="text-sm text-muted-foreground">Carregando…</p>
      ) : items.length === 0 ? (
        <p className="text-sm text-muted-foreground italic">
          Nenhuma compra ainda. Vendas pontuais entram aqui quando o card vai para a etapa de ganho no funil; serviços mensais, pelos contratos.
        </p>
      ) : (
        <>
          <ul className="divide-y divide-border">
            {visible.map((p) => (
              <li key={`${p.kind}-${p.id}`} className="flex items-center gap-3 py-3">
                <span className={`shrink-0 px-2 py-0.5 rounded-lg text-[10px] font-bold uppercase ${PURCHASE_KIND[p.kind].color}`}>{PURCHASE_KIND[p.kind].label}</span>
                <div className="flex-1 min-w-0">
                  <p className="text-sm font-semibold text-foreground truncate">
                    {p.kind === "CONTRACT" && p.title === p.serviceType ? (SERVICE_CONFIG[p.title]?.short ?? p.title) : p.title}
                  </p>
                  <p className="text-xs text-muted-foreground">
                    {new Date(p.date).toLocaleDateString("pt-BR")} · {p.detail}
                    {p.kind === "CONTRACT" && CONTRACT_STATUS[p.status] ? ` · ${CONTRACT_STATUS[p.status]}` : ""}
                  </p>
                </div>
                <p className="shrink-0 text-sm font-bold text-foreground" title={p.estimated ? "Estimado: mensalidade × meses ativos (contrato sem cobranças registradas)" : undefined}>
                  {p.estimated && <span className="text-muted-foreground font-normal">~ </span>}{fmtVal(p.value)}
                </p>
              </li>
            ))}
          </ul>
          {items.length > 5 && (
            <button onClick={() => setExpanded((v) => !v)} className="mt-2 text-xs font-semibold text-primary hover:underline">
              {expanded ? "Mostrar menos" : `Ver todas (${items.length})`}
            </button>
          )}
          {data.hasEstimate && (
            <p className="mt-3 text-[11px] text-muted-foreground">~ estimado: contrato sem cobranças registradas, calculado pela mensalidade × meses ativos.</p>
          )}
        </>
      )}
    </div>
  );
}

function ContractsSection({ contactId, contactName }: { contactId: string; contactName: string }) {
  const [contracts, setContracts] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [showForm, setShowForm] = useState(false);
  const [cancelId, setCancelId] = useState<string | null>(null);
  const [cancelReason, setCancelReason] = useState("");
  const [cancelling, setCancelling] = useState(false);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [reactivatingId, setReactivatingId] = useState<string | null>(null);
  const [form, setForm] = useState({
    serviceType: "SOCIAL_MEDIA", monthlyValue: "", signedAt: "", startsAt: "",
  });

  const load = async () => {
    setLoading(true);
    try {
      const res = await api.get("/contracts");
      const all: any[] = Array.isArray(res.data) ? res.data : [];
      const normalize = (s: string) =>
        s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[^a-z0-9\s]/g, "").replace(/\s+/g, " ").trim();
      const target = normalize(contactName);
      setContracts(all.filter((c) => {
        const key = normalize(c.clientName);
        return key === target || (key.length >= 3 && target.length >= 3 && (key.includes(target) || target.includes(key)));
      }));
    } catch { } finally { setLoading(false); }
  };

  useEffect(() => { load(); }, [contactName]);

  const save = async () => {
    setSaving(true);
    setSaveError(null);
    try {
      await api.post("/contracts", {
        clientName: contactName,
        contactId,
        serviceType: form.serviceType,
        monthlyValue: parseFloat(form.monthlyValue),
        totalValue: parseFloat(form.monthlyValue),
        installments: 1,
        signedAt: form.signedAt,
        startsAt: form.startsAt || form.signedAt,
      });
      setShowForm(false);
      setForm({ serviceType: "SOCIAL_MEDIA", monthlyValue: "", signedAt: "", startsAt: "" });
      load();
    } catch (err: any) {
      const msg = err?.response?.data?.message;
      setSaveError(Array.isArray(msg) ? msg.join(", ") : msg || "Não foi possível salvar o contrato.");
    } finally { setSaving(false); }
  };

  const cancelContract = async () => {
    if (!cancelId || !cancelReason.trim()) return;
    setCancelling(true);
    try {
      await api.patch(`/contracts/${cancelId}/cancel`, { reason: cancelReason });
      setCancelId(null);
      setCancelReason("");
      load();
    } catch { } finally { setCancelling(false); }
  };

  const reactivateContract = async (id: string) => {
    setReactivatingId(id);
    try {
      await api.patch(`/contracts/${id}`, { status: "ACTIVE" });
      load();
    } catch { } finally { setReactivatingId(null); }
  };

  const active = contracts.filter((c) => c.status === "ACTIVE");
  const inactive = contracts.filter((c) => c.status !== "ACTIVE");

  return (
    <div className="bg-card surface-card p-5 shadow-none border border-border">
      <div className="flex items-center justify-between mb-4 px-1">
        <h3 className="text-xs font-bold text-muted-foreground uppercase tracking-widest">Contratos</h3>
        <button
          onClick={() => setShowForm((v) => !v)}
          className="flex items-center gap-1 text-xs text-primary border border-primary/30 rounded-lg px-2 py-1 hover:bg-primary/5 transition-colors"
        >
          <Plus size={12} /> Novo
        </button>
      </div>

      {showForm && (
        <div className="mb-4 p-3 border border-border rounded-xl space-y-2 bg-muted/20">
          <div>
            <label className="text-[10px] text-muted-foreground font-bold uppercase tracking-wide block mb-1">Serviço</label>
            <select
              className="w-full border border-border bg-background text-foreground rounded-lg px-2 py-1.5 text-xs focus:outline-none"
              value={form.serviceType}
              onChange={(e) => setForm((p) => ({ ...p, serviceType: e.target.value }))}
            >
              {Object.entries(SERVICE_CONFIG).map(([k, v]) => (
                <option key={k} value={k}>{v.short}</option>
              ))}
            </select>
          </div>
          <div>
            <label className="text-[10px] text-muted-foreground font-bold uppercase tracking-wide block mb-1">Valor mensal (R$)</label>
            <input
              type="number"
              className="w-full border border-border bg-background text-foreground rounded-lg px-2 py-1.5 text-xs focus:outline-none"
              placeholder="2500"
              value={form.monthlyValue}
              onChange={(e) => setForm((p) => ({ ...p, monthlyValue: e.target.value }))}
            />
          </div>
          <div>
            <label className="text-[10px] text-muted-foreground font-bold uppercase tracking-wide block mb-1">Data de assinatura</label>
            <input
              type="date"
              className="w-full border border-border bg-background text-foreground rounded-lg px-2 py-1.5 text-xs focus:outline-none"
              value={form.signedAt}
              onChange={(e) => setForm((p) => ({ ...p, signedAt: e.target.value }))}
            />
          </div>
          {saveError && <p className="text-[11px] text-red-500">{saveError}</p>}
          <div className="flex gap-2 pt-1">
            <button
              onClick={save}
              disabled={saving || !form.monthlyValue || !form.signedAt}
              className="flex-1 py-1.5 text-xs font-semibold text-white bg-primary rounded-lg hover:opacity-90 disabled:opacity-50"
            >
              {saving ? "Salvando..." : "Salvar"}
            </button>
            <button onClick={() => setShowForm(false)} className="px-3 py-1.5 text-xs text-muted-foreground border border-border rounded-lg hover:bg-muted/30">
              Cancelar
            </button>
          </div>
        </div>
      )}

      {loading ? (
        <p className="text-xs text-muted-foreground text-center py-4">Carregando...</p>
      ) : contracts.length === 0 ? (
        <p className="text-xs text-muted-foreground italic px-1">Nenhum contrato cadastrado.</p>
      ) : (
        <div className="space-y-2">
          {active.map((c) => {
            const svc = SERVICE_CONFIG[c.serviceType] ?? SERVICE_CONFIG.OTHER;
            return (
              <div key={c.id} className="flex items-center justify-between rounded-xl p-3 bg-muted/20 border border-border group">
                <div>
                  <div className="flex items-center gap-2 mb-0.5">
                    <span className={`text-[10px] font-bold px-2 py-0.5 rounded-full ${svc.color}`}>{svc.short}</span>
                    <span className="flex items-center gap-1 text-[10px] text-green-600"><CheckCircle2 size={10} /> Ativo</span>
                  </div>
                  <p className="text-sm font-semibold text-foreground">{fmtVal(c.monthlyValue)}<span className="text-xs text-muted-foreground font-normal">/mês</span></p>
                  <p className="text-[10px] text-muted-foreground">desde {new Date(c.signedAt).toLocaleDateString("pt-BR")}</p>
                </div>
                <button
                  onClick={() => setCancelId(c.id)}
                  className="text-[10px] text-red-600 dark:text-red-400 hover:text-red-600 opacity-0 group-hover:opacity-100 transition-all"
                >
                  Cancelar
                </button>
              </div>
            );
          })}
          {inactive.map((c) => {
            const svc = SERVICE_CONFIG[c.serviceType] ?? SERVICE_CONFIG.OTHER;
            return (
              <div key={c.id} className="flex items-center justify-between rounded-xl p-3 bg-muted/10 border border-border/50 opacity-50 hover:opacity-100 transition-opacity group">
                <div>
                  <div className="flex items-center gap-2 mb-0.5">
                    <span className={`text-[10px] font-bold px-2 py-0.5 rounded-full ${svc.color}`}>{svc.short}</span>
                    <span className="flex items-center gap-1 text-[10px] text-red-500"><XCircle size={10} /> Cancelado</span>
                  </div>
                  <p className="text-sm font-semibold text-foreground">{fmtVal(c.monthlyValue)}<span className="text-xs text-muted-foreground font-normal">/mês</span></p>
                </div>
                <button
                  onClick={() => reactivateContract(c.id)}
                  disabled={reactivatingId === c.id}
                  className="text-[10px] text-green-600 hover:text-green-700 opacity-0 group-hover:opacity-100 transition-all disabled:opacity-50"
                >
                  {reactivatingId === c.id ? "Reativando..." : "Reativar"}
                </button>
              </div>
            );
          })}
        </div>
      )}

      {/* Modal cancelamento */}
      {cancelId && (
        <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4">
          <div className="bg-card border border-border rounded-2xl p-6 w-full max-w-sm shadow-2xl">
            <h3 className="text-sm font-semibold text-foreground mb-1">Cancelar contrato</h3>
            <p className="text-xs text-muted-foreground mb-3">{contactName}</p>
            <label className="text-xs text-muted-foreground block mb-1.5">Motivo</label>
            <textarea
              className="w-full border border-border bg-background text-foreground rounded-lg px-3 py-2 text-sm mb-4 focus:outline-none focus:ring-2 focus:ring-red-500/30"
              rows={3}
              placeholder="Ex: rescisão, inadimplência..."
              value={cancelReason}
              onChange={(e) => setCancelReason(e.target.value)}
              autoFocus
            />
            <div className="flex gap-2">
              <button
                onClick={cancelContract}
                disabled={!cancelReason.trim() || cancelling}
                className="flex-1 bg-red-600 text-white text-sm font-medium py-2 rounded-lg hover:bg-red-700 disabled:opacity-40"
              >
                {cancelling ? "Cancelando..." : "Confirmar"}
              </button>
              <button onClick={() => { setCancelId(null); setCancelReason(""); }} className="text-sm text-muted-foreground px-4 py-2 rounded-lg border border-border hover:bg-muted/20">
                Voltar
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}


/* ── Resumo do cliente: ciclo de vida, financeiro, conversa e próxima ação ──
   Consome GET /financial/contacts/:contactId/summary de forma defensiva:
   se o backend ainda não tiver a rota (404), a página segue normal. */

interface SummaryContract {
  id: string; serviceType?: string; serviceLabel?: string; monthlyValue?: number;
  status?: string; active?: boolean; linked?: boolean; billingPaused?: boolean;
  signedAt?: string | null; startsAt?: string | null;
  inactiveAt?: string | null; inactiveReason?: string | null; dueDay?: number | null;
  schedule?: {
    termMonths: number; autoRenew: boolean; renewalAt: string | null;
    nextAdjustmentAt: string | null; adjustmentIndex: string;
    adjustmentFloorPercent: number | null; lastAdjustmentAt: string | null;
    listValue: number | null; currentValue: number; estimatedValue: number | null;
    renewalDays: number | null; adjustmentDays: number | null; missingDates: boolean;
  } | null;
}
interface SummaryEntry {
  id: string; description?: string | null; value?: number; status?: string;
  dueDate?: string | null; paidAt?: string | null; invoiceUrl?: string | null;
  paymentMethod?: string | null; billingType?: string | null; createdAt?: string | null;
}
interface SummaryNotice {
  id: string; stage?: string | null; status?: string; scheduledFor?: string | null;
  sentAt?: string | null; repliedAt?: string | null; amount?: number | null;
  messagePreview?: string | null; pausedReason?: string | null;
}
interface ContactSummary {
  contactId: string;
  lifecycle: "LEAD" | "ACTIVE_CLIENT" | "INACTIVE_CLIENT" | string;
  responsible?: string | { name?: string } | null;
  contracts?: SummaryContract[]; entries?: SummaryEntry[]; notices?: SummaryNotice[];
  billingPaused?: boolean; billingPauseReason?: string | null;
  nextAction?: { kind?: string; label?: string; dueAt?: string | null; noticeId?: string | null } | null;
  totals?: { contracted?: number; billed?: number; received?: number; open?: number; overdue?: number; upcoming?: number } | null;
  conversation?: { id: string; lastInteractionAt?: string | null; aiActive?: boolean } | null;
}

const LIFECYCLE: Record<string, { label: string; color: string }> = {
  LEAD: { label: "Lead / Novo", color: "bg-blue-500/15 text-blue-600 border-blue-500/30" },
  ACTIVE_CLIENT: { label: "Cliente ativo", color: "bg-emerald-500/15 text-emerald-600 border-emerald-500/30" },
  INACTIVE_CLIENT: { label: "Cliente inativo", color: "bg-slate-500/15 text-muted-foreground border-slate-500/30" },
};

// Vencimento "YYYY-MM-DD" montado na mão: o fuso não volta um dia.
function fmtDueC(iso?: string | null) {
  if (!iso) return "sem data";
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso);
  return m ? `${m[3]}/${m[2]}/${m[1]}` : iso;
}
function fmtDTC(iso?: string | null) {
  if (!iso) return "";
  if (/^\d{4}-\d{2}-\d{2}$/.test(iso)) return fmtDueC(iso);
  const d = new Date(iso);
  return isNaN(d.getTime()) ? fmtDueC(iso)
    : d.toLocaleString("pt-BR", { day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit" });
}
const upC = (s?: string | null) => (s ?? "").toUpperCase();
const entryPaid = (e: SummaryEntry) => ["PAID", "RECEIVED", "CONFIRMED"].includes(upC(e.status));
const entryOpen = (e: SummaryEntry) => !entryPaid(e) && upC(e.status) !== "CANCELLED";
function stageLabelC(stage?: string | null) {
  const s = upC(stage);
  if (s.includes("HUMAN")) return "Tarefa humana";
  if (s.includes("BEFORE") || s.includes("PRE")) return "Aviso leve";
  if (s.includes("AFTER") || s.includes("OVERDUE") || s.includes("LATE")) return "Cobrança educada";
  if (s.includes("DUE")) return "Lembrete de vencimento";
  return "Aviso de cobrança";
}
function responsibleName(r: ContactSummary["responsible"]) {
  if (!r) return null;
  return typeof r === "string" ? r : r.name || null;
}

function ClientSummaryCard({ contact, summary, state, briefings, onReload, onContactPatch }: {
  contact: Contact;
  summary: ContactSummary | null;
  state: "loading" | "ok" | "unavailable";
  briefings: { id: string; status: string; submittedAt?: string | null; createdAt?: string }[];
  onReload: () => void;
  onContactPatch: (patch: Partial<Contact>) => void;
}) {
  const [busy, setBusy] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{ type: "ok" | "err"; msg: string } | null>(null);
  const [quick, setQuick] = useState({ phone: "", email: "", instagramHandle: "" });

  const contracts = summary?.contracts ?? [];
  const entries = summary?.entries ?? [];
  const notices = summary?.notices ?? [];
  const activeContracts = contracts.filter((c) => c.active !== false && upC(c.status) !== "CANCELLED" && upC(c.status) !== "FINISHED");
  const openEntries = entries.filter(entryOpen);
  const overdueEntries = openEntries.filter((e) => upC(e.status) === "OVERDUE");
  const nextDue = [...openEntries].sort((a, b) => (a.dueDate ?? "9999").localeCompare(b.dueDate ?? "9999"))[0];
  const totals = summary?.totals ?? {};
  const openValue = totals.open ?? openEntries.reduce((s, e) => s + (e.value ?? 0), 0);
  const overdueValue = totals.overdue ?? overdueEntries.reduce((s, e) => s + (e.value ?? 0), 0);
  const monthlyTotal = totals.contracted ?? activeContracts.reduce((s, c) => s + (c.monthlyValue ?? 0), 0);
  const paused = !!summary?.billingPaused || contracts.some((c) => c.billingPaused);
  const hasBilling = openEntries.length > 0 || notices.length > 0;
  const lifecycle = summary ? (LIFECYCLE[summary.lifecycle] ?? LIFECYCLE.LEAD) : null;
  const chatHref = summary?.conversation?.id
    ? `/dashboard/conversas?conv=${encodeURIComponent(summary.conversation.id)}${hasBilling ? "&signature=Financeiro&financeiro=1" : ""}`
    : `/dashboard/conversas?phone=${encodeURIComponent(contact.phone || "")}&name=${encodeURIComponent(contact.name || "")}${hasBilling ? "&signature=Financeiro&financeiro=1" : ""}`;

  const missing = [
    !contact.phone && { key: "phone" as const, label: "WhatsApp", placeholder: "+55 85 90000-0000" },
    !contact.email && { key: "email" as const, label: "E-mail", placeholder: "email@exemplo.com" },
    !contact.instagramHandle && { key: "instagramHandle" as const, label: "Instagram", placeholder: "@suamarca" },
  ].filter(Boolean) as { key: "phone" | "email" | "instagramHandle"; label: string; placeholder: string }[];

  const act = async (key: string, fn: () => Promise<void>, ok: string) => {
    setBusy(key); setFeedback(null);
    try { await fn(); setFeedback({ type: "ok", msg: ok }); onReload(); }
    catch (e: any) {
      const m = e?.response?.data?.message ?? e?.message;
      setFeedback({ type: "err", msg: (Array.isArray(m) ? m.join(" ") : m) || "Não foi possível concluir. Tente de novo." });
    } finally { setBusy(null); }
  };

  const togglePause = () => {
    if (!paused && !confirm(`Pausar a régua de cobrança de ${contact.name}? Nenhum aviso novo entra na fila até retomar.`)) return;
    const reason = paused ? null : (prompt("Motivo da pausa (opcional):") || null);
    const targets = paused ? contracts.filter((c) => c.billingPaused) : activeContracts.filter((c) => !c.billingPaused);
    if (!targets.length) { setFeedback({ type: "err", msg: "Nenhum contrato para pausar ou retomar." }); return; }
    act("pause", async () => {
      for (const c of targets) await api.patch(`/financial/contracts/${c.id}/billing-pause`, { paused: !paused, reason });
    }, paused ? "Régua retomada, em modo de aprovação." : "Régua pausada. Nenhum aviso novo será gerado.");
  };

  const toggleActive = () => {
    const isActive = summary?.lifecycle === "ACTIVE_CLIENT";
    if (isActive && !confirm(`Marcar ${contact.name} como inativo? Sai do contratado, da fila e da régua, sem apagar o histórico.`)) return;
    const reason = isActive ? (prompt("Motivo (opcional):") || null) : null;
    const targets = isActive ? activeContracts : contracts.filter((c) => c.active === false || upC(c.status) === "CANCELLED" || upC(c.status) === "FINISHED");
    if (!targets.length) { setFeedback({ type: "err", msg: "Nenhum contrato para alterar." }); return; }
    const today = new Date();
    const todayISO = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, "0")}-${String(today.getDate()).padStart(2, "0")}`;
    act("active", async () => {
      for (const c of targets)
        await api.patch(`/financial/contracts/${c.id}/active`, { active: !isActive, inactiveAt: isActive ? todayISO : null, reason });
    }, isActive ? "Cliente marcado como inativo, histórico preservado." : "Cliente reativado, em modo de aprovação.");
  };

  const editDueDay = () => {
    const target = activeContracts[0] ?? contracts[0];
    if (!target) { setFeedback({ type: "err", msg: "Nenhum contrato para definir o dia de vencimento." }); return; }
    const current = target.dueDay ? String(target.dueDay) : "";
    const answer = prompt(
      `Dia de vencimento combinado (1 a 31). Em fevereiro cai no último dia do mês e em março volta ao dia combinado. Deixe vazio para limpar. Ajuste também a assinatura no Asaas.`,
      current,
    );
    if (answer === null) return;
    const day = answer.trim() === "" ? null : parseInt(answer, 10);
    if (day !== null && (!Number.isInteger(day) || day < 1 || day > 31)) {
      setFeedback({ type: "err", msg: "Informe um dia de 1 a 31." }); return;
    }
    act("dueDay", async () => {
      for (const c of activeContracts.length ? activeContracts : [target])
        await api.patch(`/financial/contracts/${c.id}/due-day`, { dueDay: day });
    }, day ? `Vencimento combinado para o dia ${day}. Fevereiro cai no último dia e março volta ao dia ${day}.` : "Dia de vencimento limpo.");
  };

  const saveQuick = async () => {
    const patch: Record<string, string> = {};
    missing.forEach(({ key }) => { const v = quick[key].trim(); if (v) patch[key] = key === "instagramHandle" ? v.replace("@", "") : v; });
    if (!Object.keys(patch).length) return;
    setBusy("quick"); setFeedback(null);
    try {
      const res = await authFetch(`${API_URL}/api/v1/contacts/${contact.id}`, {
        method: "PATCH", headers: authHeaders(), body: JSON.stringify(patch),
      });
      if (!res.ok) throw new Error("Erro ao salvar. Tente novamente.");
      onContactPatch(patch as Partial<Contact>);
      setQuick({ phone: "", email: "", instagramHandle: "" });
      setFeedback({ type: "ok", msg: "Cadastro completado." });
    } catch (e: any) { setFeedback({ type: "err", msg: e.message || "Erro de conexão." }); }
    finally { setBusy(null); }
  };

  const btn = "flex items-center gap-1.5 px-3 py-2 text-xs font-semibold rounded-xl border transition-colors disabled:opacity-50";

  return (
    <div className="bg-card surface-card p-6 shadow-none border border-border">
      <div className="flex flex-wrap items-center gap-3 mb-4">
        <div className="w-10 h-10 rounded-xl bg-violet-500/10 flex items-center justify-center text-violet-600">
          <DollarSign size={20} />
        </div>
        <div className="flex-1 min-w-[160px]">
          <h2 className="text-lg font-bold text-foreground">Resumo do cliente</h2>
          <p className="text-xs text-muted-foreground">
            {state === "loading" ? "Carregando contrato, cobrança e conversa..."
              : state === "unavailable" ? "Resumo financeiro ainda não disponível para este contato."
              : [lifecycle?.label, responsibleName(summary?.responsible) ? `responsável: ${responsibleName(summary?.responsible)}` : null].filter(Boolean).join(" · ")}
          </p>
        </div>
        {lifecycle && (
          <span className={`text-xs font-semibold px-2.5 py-1 rounded-full border ${lifecycle.color}`}>{lifecycle.label}</span>
        )}
      </div>

      {feedback && (
        <div role="alert" className={`mb-4 rounded-xl border px-3 py-2 text-sm ${feedback.type === "ok" ? "bg-green-500/10 border-green-500/30 text-green-700" : "bg-red-500/10 border-red-500/30 text-red-600"}`}>
          {feedback.msg}
        </div>
      )}

      {state === "ok" && summary && (
        <>
          <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
            <div className="rounded-2xl bg-muted/30 border border-border p-3.5">
              <p className="text-[11px] font-bold text-muted-foreground uppercase tracking-wider">Contrato</p>
              <p className="text-sm font-semibold text-foreground mt-1">
                {activeContracts.length
                  ? activeContracts.map((c) => c.serviceLabel || SERVICE_CONFIG[c.serviceType ?? ""]?.short || c.serviceType).join(" · ")
                  : contracts.length ? "sem contrato ativo" : "nenhum contrato"}
              </p>
              {monthlyTotal > 0 && <p className="text-xs text-muted-foreground">{fmtVal(monthlyTotal)}/mês</p>}
              {contracts.length > 0 && (activeContracts[0]?.schedule || contracts[0]?.schedule) && (
                <p className="text-xs text-muted-foreground">
                  {(() => { const s = (activeContracts[0]?.schedule ?? contracts[0]?.schedule)!; return s.missingDates
                    ? "renovação/reajuste: sem data, completar no Financeiro"
                    : `renova ${fmtDueC(s.renewalAt)}${s.autoRenew ? " (automática)" : ""} · reajuste ${fmtDueC(s.nextAdjustmentAt)} por ${s.adjustmentIndex}${s.adjustmentFloorPercent != null ? `, piso ${s.adjustmentFloorPercent}%` : ""}${s.estimatedValue != null ? `, estimado ${fmtVal(s.estimatedValue)}` : ""}${s.listValue != null ? ` · tabela ${fmtVal(s.listValue)}` : ""}`; })()}
                </p>
              )}
              {contracts.length > 0 && (
                <p className="text-xs text-muted-foreground">
                  {activeContracts[0]?.dueDay || contracts[0]?.dueDay
                    ? `vence dia ${activeContracts[0]?.dueDay ?? contracts[0]?.dueDay} (fevereiro no último dia)`
                    : "sem dia de vencimento definido"}{" "}
                  <button onClick={editDueDay} disabled={busy === "dueDay"} className="font-semibold text-violet-600 hover:underline disabled:opacity-50">editar</button>
                </p>
              )}
            </div>
            <div className="rounded-2xl bg-muted/30 border border-border p-3.5">
              <p className="text-[11px] font-bold text-muted-foreground uppercase tracking-wider">Próximo vencimento</p>
              <p className="text-sm font-semibold text-foreground mt-1">{nextDue ? fmtDueC(nextDue.dueDate) : "nada em aberto"}</p>
              {nextDue?.invoiceUrl && (
                <a href={nextDue.invoiceUrl} target="_blank" rel="noopener noreferrer" className="text-xs font-semibold text-violet-600 hover:underline inline-flex items-center gap-1">
                  Ver fatura no Asaas <ExternalLink size={11} />
                </a>
              )}
            </div>
            <div className="rounded-2xl bg-muted/30 border border-border p-3.5">
              <p className="text-[11px] font-bold text-muted-foreground uppercase tracking-wider">Em aberto</p>
              <p className={`text-sm font-semibold mt-1 ${overdueValue > 0 ? "text-red-600" : "text-foreground"}`}>{fmtVal(openValue)}</p>
              <p className="text-xs text-muted-foreground">{overdueValue > 0 ? `${fmtVal(overdueValue)} vencido` : "nada vencido"}</p>
            </div>
            <div className="rounded-2xl bg-muted/30 border border-border p-3.5">
              <p className="text-[11px] font-bold text-muted-foreground uppercase tracking-wider">Régua de cobrança</p>
              <p className="text-sm font-semibold text-foreground mt-1">
                {!contracts.length ? "sem contrato" : paused ? "Pausada" : "Ativa, modo de aprovação"}
              </p>
              {paused && summary.billingPauseReason && <p className="text-xs text-muted-foreground">{summary.billingPauseReason}</p>}
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-3 mt-3">
            <div className="rounded-2xl border border-border p-3.5">
              <p className="text-[11px] font-bold text-muted-foreground uppercase tracking-wider flex items-center gap-1.5"><MessageCircle size={12} /> Conversa</p>
              {summary.conversation ? (
                <p className="text-sm text-foreground mt-1">
                  Última interação {summary.conversation.lastInteractionAt ? fmtDTC(summary.conversation.lastInteractionAt) : "sem registro"}
                  {" · "}IA {summary.conversation.aiActive ? <strong className="text-emerald-600">ligada</strong> : <strong>desligada</strong>}
                  {hasBilling && summary.conversation.aiActive && <span className="block text-xs text-red-600 mt-0.5">Cobrança com IA ligada: pare a IA na conversa antes de cobrar.</span>}
                </p>
              ) : (
                <p className="text-sm text-muted-foreground mt-1">Nenhuma conversa ainda.</p>
              )}
            </div>
            <div className="rounded-2xl border border-border p-3.5">
              <p className="text-[11px] font-bold text-muted-foreground uppercase tracking-wider flex items-center gap-1.5"><Clock size={12} /> Próxima ação</p>
              {summary.nextAction?.label ? (
                <p className="text-sm text-foreground mt-1">
                  {summary.nextAction.label}
                  {summary.nextAction.dueAt && <span className="text-muted-foreground"> · {fmtDTC(summary.nextAction.dueAt)}</span>}
                </p>
              ) : (
                <p className="text-sm text-muted-foreground mt-1">Nenhuma ação prevista.</p>
              )}
              {briefings.length > 0 && (
                <p className="text-xs text-muted-foreground mt-1.5">
                  Briefing: {briefings.map((b) => (
                    <a key={b.id} href={`/dashboard/briefings?id=${b.id}`} className="font-semibold text-violet-600 hover:underline mr-2">
                      {b.status === "COMPLETE" ? "respondido" : "aguardando resposta"}
                    </a>
                  ))}
                </p>
              )}
            </div>
          </div>
        </>
      )}

      {missing.length > 0 && (
        <div className="mt-4 rounded-2xl border border-amber-500/40 bg-amber-500/10 p-4">
          <p className="text-sm font-semibold text-amber-700 flex items-center gap-2">
            <AlertTriangle size={15} /> Cadastro incompleto: falta {missing.map((m) => m.label).join(", ")}
          </p>
          {!contact.phone && <p className="text-xs text-amber-700 mt-1">Sem WhatsApp, a régua de cobrança não alcança este cliente.</p>}
          <div className="flex flex-wrap gap-2 mt-3">
            {missing.map(({ key, label, placeholder }) => (
              <label key={key} className="flex-1 min-w-[160px]">
                <span className="sr-only">{label}</span>
                <input value={quick[key]} onChange={(e) => setQuick((q) => ({ ...q, [key]: e.target.value }))}
                  placeholder={`${label}: ${placeholder}`}
                  className="w-full px-3 py-2 text-sm bg-card border border-border rounded-xl focus:outline-none focus:ring-2 focus:ring-amber-500/40 text-foreground placeholder:text-muted-foreground" />
              </label>
            ))}
            <button onClick={saveQuick} disabled={busy === "quick" || !missing.some(({ key }) => quick[key].trim())}
              className="px-4 py-2 text-xs font-semibold text-white bg-amber-600 rounded-xl hover:bg-amber-500 disabled:opacity-50">
              {busy === "quick" ? "Salvando..." : "Completar cadastro"}
            </button>
          </div>
        </div>
      )}

      <div className="flex flex-wrap gap-2 mt-4">
        <a href={chatHref} className={`${btn} bg-gradient-primary text-white border-transparent hover:opacity-90`}>
          <MessageCircle size={14} /> Abrir chat{hasBilling ? " (Financeiro)" : ""}
        </a>
        <a href="/dashboard/financeiro" className={`${btn} border-border text-foreground hover:bg-muted/40`}>
          <DollarSign size={14} /> Cobrar / avisar na fila
        </a>
        {state === "ok" && contracts.length > 0 && (
          <>
            <button onClick={togglePause} disabled={busy === "pause"} className={`${btn} ${paused ? "border-green-500/40 text-green-700 hover:bg-green-500/10" : "border-amber-500/40 text-amber-700 hover:bg-amber-500/10"}`}>
              {busy === "pause" ? "Aguarde..." : paused ? "Retomar régua" : "Pausar régua"}
            </button>
            <button onClick={toggleActive} disabled={busy === "active"} className={`${btn} border-border text-muted-foreground hover:bg-muted/40`}>
              {busy === "active" ? "Aguarde..." : summary?.lifecycle === "ACTIVE_CLIENT" ? "Marcar inativo" : "Marcar ativo"}
            </button>
          </>
        )}
      </div>
    </div>
  );
}

/* ── Linha do tempo única ── */
function ContactTimeline({ contact, summary }: { contact: Contact; summary: ContactSummary | null }) {
  const [expanded, setExpanded] = useState(false);
  type Ev = { at: string; title: string; detail?: string; color: string };
  const events: Ev[] = [
    { at: contact.createdAt, title: "Primeiro cadastro", color: "border-brand-500" },
  ];
  if (contact.updatedAt && contact.updatedAt !== contact.createdAt)
    events.push({ at: contact.updatedAt, title: "Cadastro atualizado", color: "border-border" });
  (summary?.contracts ?? []).forEach((c) => {
    const label = c.serviceLabel || SERVICE_CONFIG[c.serviceType ?? ""]?.short || c.serviceType || "Contrato";
    if (c.signedAt || c.startsAt)
      events.push({ at: (c.signedAt || c.startsAt) as string, title: `Contrato ${label}`, detail: c.monthlyValue ? `${fmtVal(c.monthlyValue)}/mês` : undefined, color: "border-blue-500" });
    if (c.inactiveAt)
      events.push({ at: c.inactiveAt, title: `Cliente inativo (${label})`, detail: c.inactiveReason || undefined, color: "border-slate-400" });
  });
  (summary?.entries ?? []).forEach((e) => {
    if (e.dueDate)
      events.push({ at: e.dueDate, title: entryPaid(e) ? "Cobrança com vencimento" : upC(e.status) === "OVERDUE" ? "Cobrança vencida" : "Cobrança a vencer",
        detail: `${e.description || "Mensalidade"} · ${fmtVal(e.value ?? 0)}`, color: upC(e.status) === "OVERDUE" && !entryPaid(e) ? "border-red-500" : "border-amber-500" });
    if (e.paidAt)
      events.push({ at: e.paidAt, title: "Pagamento recebido", detail: `${fmtVal(e.value ?? 0)}${e.paymentMethod || e.billingType ? ` · ${e.paymentMethod || e.billingType}` : ""}`, color: "border-green-500" });
  });
  (summary?.notices ?? []).forEach((n) => {
    if (n.sentAt) events.push({ at: n.sentAt, title: `${stageLabelC(n.stage)} enviado`, detail: n.amount != null ? fmtVal(n.amount) : undefined, color: "border-violet-500" });
    else if (n.scheduledFor) events.push({ at: n.scheduledFor, title: `${stageLabelC(n.stage)} programado`, detail: "aguardando aprovação, nada sai sozinho", color: "border-violet-300" });
    if (n.repliedAt) events.push({ at: n.repliedAt, title: "Cliente respondeu ao aviso", detail: "régua pausada para humano", color: "border-emerald-500" });
  });
  if (summary?.conversation?.lastInteractionAt)
    events.push({ at: summary.conversation.lastInteractionAt, title: "Última interação na conversa", detail: summary.conversation.aiActive ? "IA ligada" : "IA desligada", color: "border-emerald-400" });
  if (summary?.nextAction?.dueAt && summary.nextAction.label)
    events.push({ at: summary.nextAction.dueAt, title: `Próxima ação: ${summary.nextAction.label}`, color: "border-violet-600" });

  const sorted = events.filter((e) => e.at).sort((a, b) => b.at.localeCompare(a.at));
  const visible = expanded ? sorted : sorted.slice(0, 8);

  return (
    <div className="bg-card surface-card p-5 shadow-none border border-border">
      <h3 className="text-xs font-bold text-muted-foreground uppercase tracking-widest mb-6 px-1">Linha do tempo</h3>
      <div className="space-y-5">
        {visible.map((e, i) => (
          <div key={i} className="relative pl-6 border-l-2 border-border pb-1">
            <div className={`absolute -left-[9px] top-0 w-4 h-4 rounded-full bg-card border-2 ${e.color}`} />
            <p className="text-xs font-bold text-foreground">{e.title}</p>
            {e.detail && <p className="text-xs text-muted-foreground mt-0.5">{e.detail}</p>}
            <p className="text-xs text-muted-foreground mt-1 flex items-center gap-1">
              <Calendar size={10} /> {fmtDTC(e.at)}
            </p>
          </div>
        ))}
      </div>
      {sorted.length > 8 && (
        <button onClick={() => setExpanded((v) => !v)} className="mt-4 text-xs font-semibold text-primary hover:underline">
          {expanded ? "Mostrar menos" : `Ver tudo (${sorted.length})`}
        </button>
      )}
    </div>
  );
}

export default function ContactProfilePage() {
  const { id } = useParams();
  const router = useRouter();
  const [contact, setContact] = useState<Contact | null>(null);
  const [loading, setLoading] = useState(true);
  // 404 é contato inexistente; qualquer outra falha é erro de carregamento
  // (ex.: API fora ou coluna ainda não aplicada) e merece tentar de novo.
  const [error, setError] = useState<{ kind: "not-found" | "load"; message: string } | null>(null);

  // Instagram analysis state
  const [analysisText, setAnalysisText] = useState("");
  const [analysisLoading, setAnalysisLoading] = useState(false);
  const [analysisStep, setAnalysisStep] = useState(0);
  const [analysisSaving, setAnalysisSaving] = useState(false);
  const [analysisSaved, setAnalysisSaved] = useState(false);
  const [parsedAnalysis, setParsedAnalysis] = useState<InstagramAnalysis | null>(null);
  const [messageCopied, setMessageCopied] = useState(false);
  const [diagnosis, setDiagnosis] = useState<ClientDiagnosis | null>(null);
  const [diagnosisLoading, setDiagnosisLoading] = useState(false);
  const [diagnosisError, setDiagnosisError] = useState("");
  const [diagnosisCopied, setDiagnosisCopied] = useState<"" | "link" | "text">("");
  const [pdfLoading, setPdfLoading] = useState(false);

  // Additional fields parsed from notes — must be declared at top level (Rules of Hooks)
  const [aditionalFields, setAditionalFields] = useState<any>({});
  const [showMenu, setShowMenu] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);
  const [contactSegment, setContactSegment] = useState<string>("NEW");
  const [summary, setSummary] = useState<ContactSummary | null>(null);
  const [summaryState, setSummaryState] = useState<"loading" | "ok" | "unavailable">("loading");
  const [contactBriefings, setContactBriefings] = useState<{ id: string; status: string; submittedAt?: string | null; createdAt?: string }[]>([]);

  useEffect(() => {
    const handler = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) setShowMenu(false);
    };
    document.addEventListener("click", handler);
    return () => document.removeEventListener("click", handler);
  }, []);

  const fetchContact = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await authFetch(`${API_URL}/api/v1/contacts/${id}`, { headers: authHeaders() });
      if (res.status === 404) {
        setError({ kind: "not-found", message: "O perfil solicitado não está disponível ou foi removido." });
        return;
      }
      if (!res.ok) throw new Error("Não foi possível carregar os dados do contato.");
      const data = await res.json();
      setContact(data);
      if (data.analysisInstagram) {
        setAnalysisText(data.analysisInstagram);
        tryParseAnalysis(data.analysisInstagram);
      }
    } catch {
      setError({ kind: "load", message: "Não foi possível carregar os dados do contato agora. Confira a conexão e tente de novo." });
    } finally {
      setLoading(false);
    }
  }, [id]);

  useEffect(() => {
    if (id) fetchContact();
  }, [id, fetchContact]);

  useEffect(() => {
    if (!id) return;
    authFetch(`${API_URL}/api/v1/contacts/${id}/diagnosis`, { headers: authHeaders() })
      .then((r) => (r.ok ? r.text() : ""))
      .then((t) => { if (t) setDiagnosis(JSON.parse(t)); })
      .catch(() => {});
  }, [id]);

  const fetchSummary = useCallback(async () => {
    if (!id) return;
    try {
      const res = await api.get(`/financial/contacts/${id}/summary`);
      setSummary(res.data);
      setSummaryState("ok");
    } catch {
      setSummary(null);
      setSummaryState("unavailable");
    }
  }, [id]);

  useEffect(() => { fetchSummary(); }, [fetchSummary]);

  useEffect(() => {
    if (!id) return;
    api.get("/briefings")
      .then((r) => {
        const rows = Array.isArray(r.data) ? r.data : [];
        setContactBriefings(rows.filter((b: any) => b.contactId === id || b.contact?.id === id));
      })
      .catch(() => setContactBriefings([]));
  }, [id]);

  useEffect(() => {
    if (contact) {
      const notes = contact.notes || "";
      const fields: any = {};
      if (notes.includes("Investimento atual:")) fields.investimento = notes.split("Investimento atual:")[1].split("\n")[0].trim();
      if (notes.includes("Faturamento:")) fields.faturamento = notes.split("Faturamento:")[1].split("\n")[0].trim();
      if (notes.includes("Atendimento de leads:")) fields.atendimento = notes.split("Atendimento de leads:")[1].split("\n")[0].trim();
      if (notes.includes("Interesse:")) fields.interesse = notes.split("Interesse:")[1].split("\n")[0].trim();
      if (notes.includes("Modelo de venda:")) fields.modelo = notes.split("Modelo de venda:")[1].split("\n")[0].trim();
      setAditionalFields(fields);
      setContactSegment(contact.segment || "NEW");
    }
  }, [contact]);

  async function handleDeleteContact() {
    if (!contact) return;
    if (!confirm(`Excluir "${contact.name}" permanentemente? Esta ação não pode ser desfeita.`)) return;
    setShowMenu(false);
    await authFetch(`${API_URL}/api/v1/contacts/${contact.id}`, { method: "DELETE", headers: authHeaders() });
    router.push("/dashboard/contatos");
  }

  function tryParseAnalysis(text: string) {
    try {
      const match = text.match(/\{[\s\S]*\}/);
      if (match) {
        const parsed = JSON.parse(match[0]);
        setParsedAnalysis(parsed);
      }
    } catch {
      // keep raw text if parse fails
    }
  }

  async function handleGenerateAnalysis() {
    if (!contact?.instagramHandle) return;
    setAnalysisLoading(true);
    setAnalysisStep(0);
    setAnalysisText("");
    setParsedAnalysis(null);
    setAnalysisSaved(false);

    // Animate loading steps
    let step = 0;
    const stepInterval = setInterval(() => {
      step = (step + 1) % LOADING_STEPS.length;
      setAnalysisStep(step);
    }, 1800);

    try {
      const res = await authFetch(`${API_URL}/api/v1/contacts/${id}/analyze-instagram`, {
        method: "POST",
        headers: authHeaders(),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.message || "Erro ao gerar análise.");
      setAnalysisText(data.analysis || "");
      setDiagnosis(null); // análise nova: a versão para o cliente precisa ser preparada de novo
      if (data.parsed) setParsedAnalysis(data.parsed);
      else tryParseAnalysis(data.analysis || "");
    } catch (err: any) {
      setAnalysisText(`Erro: ${err.message}`);
    } finally {
      clearInterval(stepInterval);
      setAnalysisLoading(false);
    }
  }

  /** Gera (ou reaproveita, se a análise não mudou) a análise no tom do cliente. */
  async function ensureDiagnosis(force = false): Promise<ClientDiagnosis | null> {
    setDiagnosisLoading(true);
    setDiagnosisError("");
    try {
      const res = await authFetch(`${API_URL}/api/v1/contacts/${id}/diagnosis`, {
        method: "POST",
        headers: authHeaders(),
        body: JSON.stringify({ analysis: analysisText, force }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.message || "Erro ao preparar a análise para o cliente.");
      setDiagnosis(data);
      return data;
    } catch (err: any) {
      setDiagnosisError(err.message);
      return null;
    } finally {
      setDiagnosisLoading(false);
    }
  }

  async function handleDownloadPdf() {
    setPdfLoading(true);
    try {
      const d = await ensureDiagnosis();
      if (!d) return;
      const a = document.createElement("a");
      a.href = d.pdfUrl;
      a.download = `analise-perfil-${d.instagramHandle.toLowerCase()}.pdf`;
      document.body.appendChild(a);
      a.click();
      a.remove();
    } finally {
      setPdfLoading(false);
    }
  }

  function copyDiagnosis(kind: "link" | "text") {
    if (!diagnosis) return;
    navigator.clipboard.writeText(kind === "link" ? diagnosis.url : diagnosis.whatsappText);
    setDiagnosisCopied(kind);
    setTimeout(() => setDiagnosisCopied(""), 2000);
  }

  /** wa.me abre o WhatsApp (Business, no celular) já com o texto; sem telefone, a pessoa escolhe o contato. */
  function whatsappLink(d: ClientDiagnosis) {
    const digits = (d.phone || "").replace(/\D/g, "");
    return `https://wa.me/${digits}?text=${encodeURIComponent(d.whatsappText)}`;
  }

  async function handleSaveAnalysis() {
    setAnalysisSaving(true);
    try {
      await authFetch(`${API_URL}/api/v1/contacts/${id}`, {
        method: "PATCH",
        headers: authHeaders(),
        body: JSON.stringify({ analysisInstagram: analysisText }),
      });
      setAnalysisSaved(true);
      setTimeout(() => setAnalysisSaved(false), 3000);
    } catch {
      // silent fail
    } finally {
      setAnalysisSaving(false);
    }
  }

  if (loading) {
    return (
      <div className="h-full flex items-center justify-center bg-muted/30/50">
        <div className="flex flex-col items-center gap-3">
          <div className="w-12 h-12 border-4 border-brand-200 border-t-brand-600 rounded-full animate-spin" />
          <p className="text-sm text-muted-foreground font-medium">Carregando perfil...</p>
        </div>
      </div>
    );
  }

  if (error || !contact) {
    const loadError = error?.kind === "load";
    return (
      <div className="h-full flex flex-col items-center justify-center bg-muted/30 text-muted-foreground">
        <User className="w-16 h-16 mb-4 opacity-20" />
        <h2 className="text-xl font-bold text-foreground mb-2">{loadError ? "Não foi possível carregar o contato" : "Contato não encontrado"}</h2>
        <p className="max-w-xs text-center text-sm mb-6">{error?.message || "O perfil solicitado não está disponível ou foi removido."}</p>
        <div className="flex items-center gap-3">
          {loadError && (
            <button
              onClick={fetchContact}
              className="flex items-center gap-2 px-6 py-2.5 bg-brand-600 rounded-xl font-semibold text-white hover:bg-brand-700 transition-all"
            >
              Tentar de novo
            </button>
          )}
          <button
            onClick={() => router.back()}
            className="flex items-center gap-2 px-6 py-2.5 bg-card border border-border rounded-xl font-semibold text-foreground/80 hover:bg-muted/30 transition-all shadow-none"
          >
            <ArrowLeft className="w-4 h-4" />
            Voltar
          </button>
        </div>
      </div>
    );
  }


  return (
    <div className="h-full flex flex-col bg-background">
      {/* ── Header ── */}
      <header className="bg-card border-b border-border px-6 py-4 sticky top-0 z-10">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-4">
            <button
              onClick={() => router.back()}
              className="p-2.5 rounded-xl hover:bg-muted/50 text-muted-foreground transition-colors bg-muted/30 border border-border"
            >
              <ArrowLeft className="w-5 h-5" />
            </button>
            <div>
              <h1 className="text-xl font-bold text-foreground">{contact.name}</h1>
              <div className="flex items-center gap-2 mt-0.5">
                <span className="text-xs text-muted-foreground flex items-center gap-1">
                  <User size={12} /> Perfil do Contato
                </span>
                <span className="w-1 h-1 rounded-full bg-border" />
                {summary && (
                  <span className={`text-xs font-semibold px-2 py-0.5 rounded-full border ${(LIFECYCLE[summary.lifecycle] ?? LIFECYCLE.LEAD).color}`}>
                    {(LIFECYCLE[summary.lifecycle] ?? LIFECYCLE.LEAD).label}
                  </span>
                )}
                {responsibleName(summary?.responsible) && (
                  <span className="text-xs text-muted-foreground">responsável: {responsibleName(summary?.responsible)}</span>
                )}
                <SegmentBadge
                  contactId={contact.id}
                  segment={contactSegment}
                  onChange={setContactSegment}
                />
              </div>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <button
              onClick={() => {
                const hasBilling = (summary?.entries ?? []).some(entryOpen) || (summary?.notices ?? []).length > 0;
                router.push(summary?.conversation?.id
                  ? `/dashboard/conversas?conv=${encodeURIComponent(summary.conversation.id)}${hasBilling ? "&signature=Financeiro&financeiro=1" : ""}`
                  : `/dashboard/conversas?phone=${encodeURIComponent(contact.phone || "")}&name=${encodeURIComponent(contact.name || "")}${hasBilling ? "&signature=Financeiro&financeiro=1" : ""}`);
              }}
              className="flex items-center gap-2 px-5 py-2.5 bg-gradient-primary text-white rounded-xl font-bold text-sm hover:opacity-90 transition-all"
            >
              <MessageCircle className="w-4 h-4" />
              Abrir Chat
            </button>
            <div className="relative" ref={menuRef}>
              <button
                onClick={(e) => { e.stopPropagation(); setShowMenu(v => !v); }}
                className="p-2.5 rounded-xl border border-border hover:bg-muted/40 text-muted-foreground transition-colors"
              >
                <MoreVertical className="w-5 h-5" />
              </button>
              {showMenu && (
                <div className="absolute right-0 top-12 bg-card border border-border rounded-2xl shadow-elegant z-50 w-48 py-1 overflow-hidden">
                  <button
                    onClick={handleDeleteContact}
                    className="w-full flex items-center gap-2 px-4 py-2.5 text-sm text-red-500 hover:bg-red-500/10 transition-colors"
                  >
                    <Trash2 size={14} /> Excluir contato
                  </button>
                </div>
              )}
            </div>
          </div>
        </div>
      </header>

      {/* ── Main Content ── */}
      <main className="flex-1 overflow-y-auto p-6 bg-muted/20">
        <div className="max-w-6xl mx-auto grid grid-cols-1 lg:grid-cols-3 gap-6">

          {/* Coluna Esquerda */}
          <div className="lg:col-span-2 space-y-6">

            <ClientSummaryCard
              contact={contact}
              summary={summary}
              state={summaryState}
              briefings={contactBriefings}
              onReload={fetchSummary}
              onContactPatch={(patch) => setContact((c) => c ? { ...c, ...patch } : c)}
            />

            {/* Card: Dados do Perfil */}
            <div className="bg-card surface-card p-6 shadow-none border border-border relative overflow-hidden">
              <div className="absolute top-0 right-0 p-8 opacity-[0.03] pointer-events-none">
                <User size={120} />
              </div>

              <div className="flex items-start gap-3 mb-8">
                <div className="w-12 h-12 rounded-2xl bg-primary/10 flex items-center justify-center text-primary">
                  <Briefcase size={24} />
                </div>
                <div className="flex-1">
                  <h2 className="text-lg font-bold text-foreground">Perfil do Negócio</h2>
                  <p className="text-sm text-muted-foreground">Informações coletadas durante o cadastro</p>
                </div>
                <BusinessProfileEditor contact={contact} onSave={(fields) => setAditionalFields(fields)}
                  onSaved={(patch) => setContact((c) => c ? { ...c, ...patch } : c)} />
              </div>

              {(() => {
                const fields = [
                  { label: "Faturamento Mensal", value: aditionalFields.faturamento, icon: <DollarSign size={20} />, color: "text-green-600" },
                  { label: "Modelo de Venda", value: aditionalFields.modelo, icon: <Tag size={20} />, color: "text-purple-600" },
                  { label: "Investimento Atual", value: aditionalFields.investimento, icon: <Filter size={20} />, color: "text-blue-600" },
                  { label: "Interesse", value: aditionalFields.interesse, icon: <ArrowLeft size={20} className="rotate-180" />, color: "text-orange-600" },
                ].filter((f) => f.value);
                if (!fields.length) return (
                  <p className="text-sm text-muted-foreground italic">
                    Perfil do negócio ainda não preenchido. Use Editar para registrar faturamento, modelo de venda e interesse.
                  </p>
                );
                return (
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    {fields.map((f) => (
                      <div key={f.label} className="flex items-center gap-4 p-4 rounded-2xl bg-muted/30 border border-border">
                        <div className={`w-10 h-10 rounded-xl bg-card flex items-center justify-center shadow-none border border-border ${f.color}`}>{f.icon}</div>
                        <div>
                          <p className="text-[11px] font-bold text-muted-foreground uppercase tracking-wider">{f.label}</p>
                          <p className="text-sm font-semibold text-foreground">{f.value}</p>
                        </div>
                      </div>
                    ))}
                  </div>
                );
              })()}
            </div>

            {/* Card: Notas e Observações */}
            <div className="bg-card surface-card p-6 shadow-none border border-border">
              <div className="flex items-center gap-3 mb-6">
                <div className="w-10 h-10 rounded-xl bg-amber-500/10 flex items-center justify-center text-amber-600">
                  <Filter size={20} />
                </div>
                <h2 className="text-lg font-bold text-foreground">Notas e Observações</h2>
              </div>
              <NotesEditor contactId={contact.id} initialNotes={contact.notes || ""}
                onSaved={(notes) => setContact((c) => c ? { ...c, notes } : c)} />
            </div>

            <PurchaseHistory contactId={contact.id} />

            {/* ── Card: Análise de Perfil Instagram ── */}
            <div className="bg-card surface-card p-6 shadow-none border border-border">
              <div className="flex items-center gap-3 mb-6">
                <div className="w-10 h-10 rounded-xl bg-gradient-to-br from-pink-500 to-purple-600 flex items-center justify-center text-white">
                  <Instagram size={20} />
                </div>
                <div>
                  <h2 className="text-lg font-bold text-foreground">Análise de Perfil Instagram</h2>
                  <p className="text-xs text-muted-foreground">
                    {contact.instagramHandle
                      ? `@${contact.instagramHandle.replace("@", "")}`
                      : "Nenhum Instagram cadastrado"}
                  </p>
                </div>
                {parsedAnalysis?.score != null && (
                  <div className="ml-auto flex items-center gap-2 px-4 py-2 rounded-xl bg-primary/10 border border-primary/20">
                    <Sparkles size={14} className="text-purple-600" />
                    <span className="text-sm font-bold text-primary">Score</span>
                    <span className="text-xl font-black text-purple-600">{parsedAnalysis.score}</span>
                    <span className="text-xs text-muted-foreground">/100</span>
                  </div>
                )}
              </div>

              {/* Trigger button */}
              {!analysisLoading && !analysisText && (
                <button
                  onClick={handleGenerateAnalysis}
                  disabled={!contact.instagramHandle}
                  className="flex items-center gap-2 px-5 py-3 rounded-xl font-bold text-sm text-white bg-gradient-to-r from-pink-500 to-purple-600 hover:opacity-90 transition-opacity disabled:opacity-40 disabled:cursor-not-allowed shadow-md"
                >
                  <Search size={16} /> 🔍 Gerar análise
                </button>
              )}

              {/* Loading state */}
              {analysisLoading && (
                <div className="flex flex-col items-center gap-6 py-8">
                  <div className="relative w-16 h-16">
                    <div className="absolute inset-0 rounded-full border-4 border-primary/20" />
                    <div className="absolute inset-0 rounded-full border-4 border-t-purple-600 animate-spin" />
                    <div className="absolute inset-0 flex items-center justify-center">
                      <Instagram size={20} className="text-purple-600" />
                    </div>
                  </div>
                  <div className="text-center space-y-2">
                    {LOADING_STEPS.map((step, i) => (
                      <div
                        key={step}
                        className={`flex items-center gap-2 text-sm transition-all duration-500 ${
                          i === analysisStep
                            ? "text-primary font-bold scale-105"
                            : i < analysisStep
                            ? "text-green-500 line-through opacity-60"
                            : "text-muted-foreground"
                        }`}
                      >
                        <span className={`w-2 h-2 rounded-full ${
                          i === analysisStep ? "bg-purple-500 animate-pulse" :
                          i < analysisStep ? "bg-green-400" : "bg-gray-200"
                        }`} />
                        {step}
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* Result — parsed view */}
              {!analysisLoading && parsedAnalysis && (
                <div className="space-y-5 mt-2">
                  {parsedAnalysis.resumo && (
                    <div className="bg-primary/10 rounded-2xl p-4 border border-primary/20">
                      <p className="text-sm text-foreground leading-relaxed">{parsedAnalysis.resumo}</p>
                    </div>
                  )}

                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    {parsedAnalysis.pontos_fortes && parsedAnalysis.pontos_fortes.length > 0 && (
                      <div className="bg-green-500/10 rounded-2xl p-4 border border-green-500/20">
                        <div className="flex items-center gap-2 mb-3">
                          <Star size={14} className="text-green-600 dark:text-green-400" />
                          <span className="text-xs font-bold text-green-600 dark:text-green-400 uppercase tracking-wider">Pontos Fortes</span>
                        </div>
                        <ul className="space-y-1.5">
                          {parsedAnalysis.pontos_fortes.map((p, i) => (
                            <li key={i} className="text-xs text-foreground flex gap-2">
                              <span className="text-green-600 dark:text-green-400 mt-0.5 shrink-0">•</span>{p}
                            </li>
                          ))}
                        </ul>
                      </div>
                    )}

                    {parsedAnalysis.oportunidades && parsedAnalysis.oportunidades.length > 0 && (
                      <div className="bg-blue-500/10 rounded-2xl p-4 border border-blue-500/20">
                        <div className="flex items-center gap-2 mb-3">
                          <TrendingUp size={14} className="text-blue-600 dark:text-blue-400" />
                          <span className="text-xs font-bold text-blue-600 dark:text-blue-400 uppercase tracking-wider">Oportunidades</span>
                        </div>
                        <ul className="space-y-1.5">
                          {parsedAnalysis.oportunidades.map((o, i) => (
                            <li key={i} className="text-xs text-foreground flex gap-2">
                              <span className="text-blue-600 dark:text-blue-400 mt-0.5 shrink-0">•</span>{o}
                            </li>
                          ))}
                        </ul>
                      </div>
                    )}

                    {parsedAnalysis.alertas && parsedAnalysis.alertas.length > 0 && (
                      <div className="bg-amber-500/10 rounded-2xl p-4 border border-amber-500/20">
                        <div className="flex items-center gap-2 mb-3">
                          <AlertTriangle size={14} className="text-amber-700 dark:text-amber-400" />
                          <span className="text-xs font-bold text-amber-700 dark:text-amber-400 uppercase tracking-wider">Alertas</span>
                        </div>
                        <ul className="space-y-1.5">
                          {parsedAnalysis.alertas.map((a, i) => (
                            <li key={i} className="text-xs text-foreground flex gap-2">
                              <span className="text-amber-700 dark:text-amber-400 mt-0.5 shrink-0">•</span>{a}
                            </li>
                          ))}
                        </ul>
                      </div>
                    )}

                    {parsedAnalysis.estrategia_recomendada && (
                      <div className="bg-violet-500/10 rounded-2xl p-4 border border-violet-500/20">
                        <div className="flex items-center gap-2 mb-3">
                          <Zap size={14} className="text-violet-600 dark:text-violet-400" />
                          <span className="text-xs font-bold text-violet-600 dark:text-violet-400 uppercase tracking-wider">Estratégia</span>
                        </div>
                        <p className="text-xs text-foreground leading-relaxed">{parsedAnalysis.estrategia_recomendada}</p>
                      </div>
                    )}
                  </div>

                  {parsedAnalysis.mensagem_whatsapp && (
                    <div className="bg-emerald-500/10 rounded-2xl p-4 border border-emerald-500/20">
                      <div className="flex items-center gap-2 mb-3">
                        <MessageCircle size={14} className="text-emerald-600 dark:text-emerald-400" />
                        <span className="text-xs font-bold text-emerald-600 dark:text-emerald-400 uppercase tracking-wider">Mensagem WhatsApp Pronta</span>
                      </div>
                      <p className="text-sm text-foreground leading-relaxed whitespace-pre-wrap">{parsedAnalysis.mensagem_whatsapp}</p>
                    </div>
                  )}
                </div>
              )}

              {!analysisLoading && analysisText && (
                <div className="mt-4 space-y-3">
                  {/* Texto bruto: aberto só quando não deu para montar os cards (ex.: erro) */}
                  <details open={!parsedAnalysis} className="group">
                    <summary className="cursor-pointer text-xs font-bold text-muted-foreground uppercase tracking-wider select-none">
                      {parsedAnalysis ? "Editar texto da análise" : "Texto da análise"}
                    </summary>
                    <textarea
                      value={analysisText}
                      onChange={(e) => {
                        setAnalysisText(e.target.value);
                        tryParseAnalysis(e.target.value);
                      }}
                      rows={6}
                      className="mt-3 w-full bg-muted/50 border border-border rounded-2xl p-4 text-sm text-foreground leading-relaxed resize-y focus:outline-none focus:border-purple-400 focus:ring-2 focus:ring-purple-500/20 transition-all"
                    />
                  </details>
                  <div className="flex flex-wrap items-center gap-3">
                    <button
                      onClick={handleSaveAnalysis}
                      disabled={analysisSaving}
                      className="flex items-center gap-2 px-5 py-2.5 rounded-xl font-bold text-sm text-white bg-purple-600 hover:bg-purple-700 transition-colors disabled:opacity-50"
                    >
                      <Save size={14} />
                      {analysisSaving ? "Salvando..." : analysisSaved ? "✓ Salvo!" : "Salvar análise"}
                    </button>
                    {parsedAnalysis?.mensagem_whatsapp && (
                      <button
                        onClick={() => {
                          navigator.clipboard.writeText(parsedAnalysis.mensagem_whatsapp!);
                          setMessageCopied(true);
                          setTimeout(() => setMessageCopied(false), 2000);
                        }}
                        className="flex items-center gap-2 px-4 py-2.5 rounded-xl font-semibold text-sm text-emerald-600 dark:text-emerald-400 bg-emerald-500/10 hover:bg-emerald-500/20 transition-colors border border-emerald-500/20"
                      >
                        <Copy size={14} /> {messageCopied ? "✓ Copiada!" : "Copiar mensagem curta"}
                      </button>
                    )}
                    {typeof parsedAnalysis?.score === "number" && (
                      <button
                        onClick={handleDownloadPdf}
                        disabled={pdfLoading}
                        title="PDF com a marca da Dua, no tom do cliente (sem os alertas internos)"
                        className="flex items-center gap-2 px-4 py-2.5 rounded-xl font-bold text-sm bg-[#B5FB3D] text-black hover:opacity-90 transition-opacity disabled:opacity-60"
                      >
                        {pdfLoading ? <div className="w-3.5 h-3.5 border-2 border-black/30 border-t-black rounded-full animate-spin" /> : <Download size={14} />}
                        {pdfLoading ? "Preparando PDF..." : "Baixar PDF da análise"}
                      </button>
                    )}
                    <button
                      onClick={handleGenerateAnalysis}
                      className="flex items-center gap-2 px-4 py-2.5 rounded-xl font-semibold text-sm text-muted-foreground hover:text-foreground transition-colors"
                    >
                      <Search size={14} /> Gerar de novo
                    </button>
                  </div>

                  {parsedAnalysis && typeof parsedAnalysis.score !== "number" && (
                    <p className="text-xs text-amber-700 dark:text-amber-400 flex items-center gap-1.5">
                      <AlertTriangle size={12} /> Sem dados reais do perfil: o PDF e a análise para o cliente ficariam genéricos, por isso não aparecem.
                    </p>
                  )}

                  {/* Análise para o cliente: enviada à mão pelo WhatsApp Business (PDF ou texto) */}
                  {typeof parsedAnalysis?.score === "number" && (
                    <div className="rounded-2xl border border-lime-500/30 bg-lime-500/5 p-4 space-y-3">
                      <div className="flex flex-wrap items-center justify-between gap-3">
                        <div className="flex items-center gap-2">
                          <Gift size={16} className="text-lime-500" />
                          <span className="text-sm font-bold text-foreground">Análise para o cliente</span>
                        </div>
                        {diagnosis && (
                          <button
                            onClick={() => ensureDiagnosis(true)}
                            disabled={diagnosisLoading}
                            className="flex items-center gap-1.5 text-xs font-semibold text-muted-foreground hover:text-foreground disabled:opacity-50"
                          >
                            <Sparkles size={12} /> {diagnosisLoading ? "Reescrevendo..." : "Reescrever texto"}
                          </button>
                        )}
                      </div>
                      <p className="text-xs text-muted-foreground">
                        1) Mande a mensagem curta. 2) Se o cliente topar, envie o PDF ou o diagnóstico em texto pelo WhatsApp Business.
                        Os alertas internos não aparecem: o texto é reescrito no tom do cliente.
                      </p>
                      {diagnosisError && <p className="text-xs text-red-600 dark:text-red-400">{diagnosisError}</p>}
                      {!diagnosis && (
                        <button
                          onClick={() => ensureDiagnosis()}
                          disabled={diagnosisLoading}
                          className="flex items-center gap-2 px-4 py-2 rounded-xl font-bold text-sm bg-[#B5FB3D] text-black hover:opacity-90 transition-opacity disabled:opacity-60"
                        >
                          {diagnosisLoading ? <div className="w-3.5 h-3.5 border-2 border-black/30 border-t-black rounded-full animate-spin" /> : <Sparkles size={14} />}
                          {diagnosisLoading ? "Preparando..." : "Preparar diagnóstico para WhatsApp"}
                        </button>
                      )}
                      {diagnosis && (
                        <>
                          <div className="flex flex-wrap items-center gap-2">
                            <button
                              onClick={() => copyDiagnosis("text")}
                              className="flex items-center gap-2 px-4 py-2 rounded-xl font-bold text-sm bg-[#B5FB3D] text-black hover:opacity-90 transition-opacity"
                            >
                              <Copy size={14} /> {diagnosisCopied === "text" ? "✓ Copiado!" : "Copiar diagnóstico para WhatsApp"}
                            </button>
                            <a
                              href={whatsappLink(diagnosis)}
                              target="_blank"
                              rel="noreferrer"
                              className="flex items-center gap-2 px-4 py-2 rounded-xl font-semibold text-sm text-emerald-600 dark:text-emerald-400 bg-emerald-500/10 hover:bg-emerald-500/20 transition-colors border border-emerald-500/20"
                            >
                              <MessageCircle size={14} /> Abrir no WhatsApp
                            </a>
                          </div>
                          <details>
                            <summary className="cursor-pointer text-xs font-bold text-muted-foreground uppercase tracking-wider select-none">Ver texto</summary>
                            <p className="mt-2 text-sm text-foreground leading-relaxed whitespace-pre-wrap bg-muted/30 rounded-xl p-3 border border-border">{diagnosis.whatsappText}</p>
                          </details>
                          <div className="flex items-center gap-2 bg-muted/50 border border-border rounded-xl px-3 py-2">
                            <span className="text-xs text-foreground truncate flex-1">{diagnosis.url}</span>
                            <a href={`${diagnosis.url.replace(/^https?:\/\/[^/]+/, "")}?preview=1`} target="_blank" rel="noreferrer"
                              className="text-muted-foreground hover:text-foreground" title="Ver página (não conta como aberto)">
                              <ExternalLink size={14} />
                            </a>
                            <button onClick={() => copyDiagnosis("link")} className="text-muted-foreground hover:text-foreground" title="Copiar link da página">
                              {diagnosisCopied === "link" ? <Check size={14} /> : <Copy size={14} />}
                            </button>
                          </div>
                          <p className="flex items-center gap-1.5 text-xs text-muted-foreground">
                            <Eye size={12} />
                            {diagnosis.viewCount > 0
                              ? `Cliente abriu a página ou o PDF ${diagnosis.viewCount}× · última em ${new Date(diagnosis.lastViewedAt!).toLocaleString("pt-BR", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" })}`
                              : `Página ainda não aberta pelo cliente · preparado em ${new Date(diagnosis.createdAt).toLocaleDateString("pt-BR")}`}
                          </p>
                        </>
                      )}
                    </div>
                  )}
                </div>
              )}
            </div>

          </div>

          {/* Coluna Direita */}
          <div className="space-y-6">

            {/* Informações de Contato */}
            <ContactInfoEditor contact={contact} onSave={(updated) => setContact(c => c ? { ...c, ...updated } : c)} />

            <ContactTimeline contact={contact} summary={summary} />

            {/* Tags */}
            <div className="bg-card surface-card p-5 shadow-none border border-border">
              <h3 className="text-xs font-bold text-muted-foreground uppercase tracking-widest mb-4 px-1">Tags</h3>
              <div className="flex flex-wrap gap-2">
                {contact.tags && contact.tags.length > 0 ? (
                  contact.tags.map(tag => (
                    <span key={tag} className="px-3 py-1.5 bg-muted/30 border border-border text-muted-foreground text-[11px] font-bold rounded-xl whitespace-nowrap">
                      {tag}
                    </span>
                  ))
                ) : (
                  <p className="text-xs text-muted-foreground px-1 italic">Nenhuma tag</p>
                )}
              </div>
            </div>

            {/* Contratos */}
            <ContractsSection contactId={contact.id} contactName={contact.name} />

          </div>
        </div>
      </main>
    </div>
  );
}
