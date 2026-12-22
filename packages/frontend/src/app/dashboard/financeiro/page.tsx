"use client";

import { useEffect, useState, useCallback, useMemo } from "react";
import api from "@/lib/api";
import { LoaderOne } from "@/components/ui/loader-one";
import {
  TrendingUp, TrendingDown, AlertCircle, ShieldCheck,
  CheckCircle2, Clock, RefreshCw, ChevronDown, ChevronUp,
  Users, BarChart3, Plus, Link2, X, Search, MessageCircle,
  PauseCircle, PlayCircle, Banknote, UserX, UserCheck, Send,
  ExternalLink, FileText, Eye, EyeOff, AlertTriangle,
} from "lucide-react";

// ─── Helpers ─────────────────────────────────────────────────────────────────

function fmt(val: number) {
  return new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" }).format(val ?? 0);
}
function money(val: number | null | undefined, hide: boolean) {
  return hide ? "R$ •••" : fmt(val ?? 0);
}
function maskMoney(text: string, hide: boolean) {
  if (!hide || !text) return text;
  return text.replace(/R\$\s?[\d.,]+/g, "R$ •••");
}

function monthLabel(month: string) {
  if (!month) return "Este mês";
  const [y, m] = month.split("-");
  const months = ["Jan", "Fev", "Mar", "Abr", "Mai", "Jun", "Jul", "Ago", "Set", "Out", "Nov", "Dez"];
  return `${months[parseInt(m) - 1]}/${y}`;
}
function prevMonth(m: string) {
  const [y, mo] = m.split("-").map(Number);
  const d = new Date(y, mo - 2, 1);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
}
function nextMonth(m: string) {
  const [y, mo] = m.split("-").map(Number);
  const d = new Date(y, mo, 1);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
}
function currentYM() {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}`;
}
function todayISO() {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
}

// Vencimento vem como "YYYY-MM-DD": monta na mão para o fuso não voltar um dia.
function fmtDue(iso?: string | null) {
  if (!iso) return "sem data";
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso);
  if (!m) return iso;
  return `${m[3]}/${m[2]}/${m[1]}`;
}
function fmtDateTime(iso?: string | null) {
  if (!iso) return "";
  if (/^\d{4}-\d{2}-\d{2}$/.test(iso)) return fmtDue(iso);
  const d = new Date(iso);
  if (isNaN(d.getTime())) return fmtDue(iso);
  return d.toLocaleString("pt-BR", { day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit" });
}
function errMsg(e: any, fallback: string) {
  const m = e?.response?.data?.message ?? e?.response?.data?.error ?? e?.message;
  return (Array.isArray(m) ? m.join(" ") : m) || fallback;
}
const up = (s?: string | null) => (s ?? "").toUpperCase();

const ENTRY_STATUS: Record<string, string> = {
  PENDING: "Pendente", OVERDUE: "Vencida", PAID: "Pago", RECEIVED: "Recebido",
  CONFIRMED: "Confirmado", CANCELLED: "Cancelada", REFUNDED: "Estornada",
};
const NOTICE_STATUS: Record<string, string> = {
  DRAFT: "Rascunho", PENDING: "Aguardando aprovação", PENDING_APPROVAL: "Aguardando aprovação",
  WAITING_APPROVAL: "Aguardando aprovação", READY: "Aguardando aprovação", SCHEDULED: "Agendado",
  APPROVED: "Aprovado, pronto para enviar", SENT: "Enviado", PAUSED: "Pausado",
  CANCELLED: "Cancelado", REPLIED: "Cliente respondeu", FAILED: "Falhou", SKIPPED: "Ignorado",
};
function stageLabel(stage?: string | null) {
  const s = up(stage);
  if (!s) return "Aviso";
  if (s.includes("HUMAN")) return "Tarefa humana";
  if (s.includes("BEFORE") || s.includes("PRE")) return "Aviso leve (antes do vencimento)";
  if (s.includes("AFTER") || s.includes("OVERDUE") || s.includes("LATE")) return "Cobrança educada (depois do vencimento)";
  if (s.includes("DUE")) return "Lembrete de vencimento";
  return stage as string;
}
function payLabel(e: QueueEntry) {
  const v = up(e.paymentMethod || e.billingType || e.source);
  if (v.includes("PIX")) return "Pix";
  if (v.includes("CASH") || v.includes("DINHEIRO") || v.includes("MANUAL")) return "Dinheiro";
  if (v.includes("BOLETO")) return "Boleto";
  if (v.includes("CREDIT") || v.includes("CARD")) return "Cartão";
  if (v.includes("ASAAS")) return "Asaas";
  return e.paymentMethod || e.billingType || "";
}
const isPaidEntry = (e: QueueEntry) => ["PAID", "RECEIVED", "CONFIRMED"].includes(up(e.status));
const isOpenEntry = (e: QueueEntry) => !isPaidEntry(e) && up(e.status) !== "CANCELLED";
const canApprove = (n: QueueNotice) => ["DRAFT", "PENDING", "PENDING_APPROVAL", "WAITING_APPROVAL", "READY", "SCHEDULED"].includes(up(n.status));
const canSend = (n: QueueNotice) => up(n.status) === "APPROVED";
const canPauseNotice = (n: QueueNotice) => !["SENT", "PAUSED", "CANCELLED", "REPLIED", "SKIPPED"].includes(up(n.status));

// ─── Types: fila (GET /financial/queue) ──────────────────────────────────────

interface QueueContract {
  id: string; serviceType: string; serviceLabel: string; monthlyValue: number;
  status?: string | null; active: boolean; linked: boolean;
  asaasCustomerId?: string | null; contactId?: string | null; phone?: string | null;
  billingPaused?: boolean; inactiveAt?: string | null; inactiveReason?: string | null;
  dueDay?: number | null; expectedDueDate?: string | null;
  startsAt?: string | null;
  schedule?: {
    termMonths: number; autoRenew: boolean;
    renewalAt: string | null; nextAdjustmentAt: string | null;
    adjustmentIndex: string; adjustmentFloorPercent: number | null;
    lastAdjustmentAt: string | null; listValue: number | null;
    currentValue: number; estimatedValue: number | null;
    renewalDays: number | null; adjustmentDays: number | null;
    renewalAlert: number | null; adjustmentAlert: number | null;
    missingDates: boolean;
  } | null;
}
interface QueueEntry {
  id: string; contractId?: string | null; asaasPaymentId?: string | null;
  invoiceUrl?: string | null; billingType?: string | null; paymentMethod?: string | null;
  description?: string | null; value: number; status: string; dueDate: string;
  paidAt?: string | null; source?: string | null; divergent?: boolean;
}
interface QueueNotice {
  id: string; stage?: string | null; status: string; scheduledFor?: string | null;
  dueDate?: string | null; amount?: number | null; entryIds?: string[];
  templateName?: string | null; messagePreview?: string | null;
  recipientName?: string | null; phone?: string | null; approvedAt?: string | null;
  sentAt?: string | null; repliedAt?: string | null; pausedReason?: string | null;
  conversationId?: string | null; lastError?: string | null;
}
type InconsistencyKind =
  | "CONTRACT_WITHOUT_CLIENT" | "ACTIVE_CLIENT_WITHOUT_CONTRACT"
  | "INACTIVE_WITH_OPEN_CHARGE" | "INACTIVE_PAID_IN_MONTH" | "DUE_DAY_MISMATCH" | "RENEWAL_SOON" | "ADJUSTMENT_SOON"
  | "ACTIVE_WITHOUT_CHARGE" | "INVALID_PHONE" | "ASAAS_CHARGE_WITHOUT_CONTRACT" | "ASAAS_DIVERGENCE" | "CONTRACT_MISSING_DATES"
  | "PROFILE_ACTIVE_CONTRACT_INACTIVE";
interface QueueInconsistency {
  kind: InconsistencyKind | string; label?: string | null; detail?: string | null;
}
interface ClientGroup {
  key: string; clientName: string; contactName?: string | null; contactId?: string | null;
  linkCandidates?: { contactId: string; name: string; reason: string }[];
  inconsistencies?: QueueInconsistency[];
  phone?: string | null; email?: string | null; active: boolean;
  profileId?: string | null; profileStatus?: string | null; contactType?: string | null;
  inactiveAt?: string | null; inactiveReason?: string | null;
  billingPaused?: boolean; billingPauseReason?: string | null;
  services?: string[]; contracts: QueueContract[]; entries: QueueEntry[];
  notices: QueueNotice[]; lastNotice?: QueueNotice | null; lastNoticeAt?: string | null;
  nextAction?: { kind: string; label: string; dueAt?: string | null; noticeId?: string | null } | null;
  urgency?: string | number | null;
  totals: { contracted: number; billed: number; received: number; open: number; overdue: number; upcoming: number;
    openMonth?: number; overdueMonth?: number; upcomingMonth?: number; openOld?: number;
    monthDue?: string | null; oldDue?: string | null };
}
interface QueueData {
  month: string; generatedAt?: string; mode: string; autoSend: boolean;
  cards: {
    contracted: number; billedAsaas: number; received: number; receivedPix: number;
    receivedCash: number; receivedOther: number; openOverdue: number; openUpcoming: number;
    unlaunchedCount: number; unlaunchedValue: number;
    inactiveOpenCount: number; inactiveOpenValue: number;
    inconsistencyCount?: number | null; inconsistencyClientCount?: number | null;
  };
  sections: {
    actionToday: string[]; inconsistencies: string[]; thisWeek: string[]; unlaunched: string[]; missing: string[];
    inactiveExceptions: string[]; inactive: string[]; paid: string[];
  };
  clients: ClientGroup[];
  templates: { name: string; stage?: string; category?: string; language?: string; body: string; variables?: string[] }[];
}
interface LinksData {
  customers: { id: string; name: string; cpfCnpj: string | null }[];
  contracts: {
    id: string; clientName: string; serviceType: string; monthlyValue: number;
    asaasCustomerId: string | null; suggestedCustomerId: string | null;
  }[];
}
interface Dashboard {
  month: string; received: number; receivedCount: number; pending: number;
  pendingCount: number; overdue: number; overdueCount: number; total: number;
  inadimplencyRate: number; commissions: { total: number };
  pendingByClient: { name: string; total: number; items: { dueDate: string; value: number; description?: string }[] }[];
  paidItems: any[]; overdueItems: any[];
  ticketMedio?: number; ltv?: number; cac?: number; ltvCacRatio?: number;
}

// ─── Inconsistências de cadastro, contrato e cobrança ────────────────────────
// Defensivo: o backend pode ainda não devolver inconsistencies/inconsistencyCount.
// Nesse caso nada quebra e a seção simplesmente não aparece.

const INCONSISTENCY_FALLBACK: Record<string, { label: string; detail: string; next: string }> = {
  CONTRACT_WITHOUT_CLIENT: {
    label: "Contrato sem cliente",
    detail: "Contrato sem cliente vinculado. Revisar o cadastro antes de cobrar.",
    next: "Revisar cadastro: vincular o contrato ao cliente",
  },
  ACTIVE_CLIENT_WITHOUT_CONTRACT: {
    label: "Cliente ativo sem contrato",
    detail: "Cliente ativo sem contrato. Revisar o cadastro antes de cobrar.",
    next: "Revisar cadastro: criar ou vincular um contrato",
  },
  INACTIVE_WITH_OPEN_CHARGE: {
    label: "Inativo com cobrança aberta",
    detail: "Cliente inativo com cobrança em aberto. Decisão humana, sem aviso automático.",
    next: "Decidir a cobrança em aberto, sem régua automática",
  },
  INACTIVE_PAID_IN_MONTH: {
    label: "Encerrado no mês",
    detail: "Pagou neste mês e depois ficou inativo. A receita do mês continua contando.",
    next: "Conferir o encerramento, receita do mês preservada",
  },
  ACTIVE_WITHOUT_CHARGE: {
    label: "Ativo sem cobrança no mês",
    detail: "Cliente ativo sem cobrança lançada neste mês.",
    next: "Lançar ou conferir a cobrança do mês",
  },
  INVALID_PHONE: {
    label: "Telefone inválido",
    detail: "WhatsApp ausente ou inválido: a régua não alcança este cliente.",
    next: "Corrigir o WhatsApp do contato antes de enviar aviso",
  },
  RENEWAL_SOON: {
    label: "Renovação próxima",
    detail: "Contrato perto da renovação. Conferir com o cliente antes.",
    next: "Confirmar renovação com o cliente",
  },
  ADJUSTMENT_SOON: {
    label: "Reajuste anual próximo",
    detail: "Reajuste anual perto. O valor no Asaas não muda sozinho.",
    next: "Combinar o reajuste e ajustar manualmente no Asaas",
  },
  DUE_DAY_MISMATCH: {
    label: "Vencimento diferente do dia combinado",
    detail: "A cobrança em aberto vence em dia diferente do combinado no contrato. Fevereiro cai no último dia do mês e o mês seguinte retoma o dia combinado.",
    next: "Ajustar o vencimento no Asaas ou corrigir o dia combinado no contrato",
  },
  CONTRACT_MISSING_DATES: {
    label: "Renovação/reajuste sem data",
    detail: "Contrato ativo sem data de renovação ou de reajuste anual gravada.",
    next: "Completar em Prazo e reajuste com a data real de início",
  },
  PROFILE_ACTIVE_CONTRACT_INACTIVE: {
    label: "Cadastro ativo com contrato encerrado",
    detail: "O contrato está encerrado e o cliente está inativo, mas a ficha do cadastro segue ativa.",
    next: "Marcar o cadastro como inativo na fila ou reativar o contrato se ele voltou",
  },
  ASAAS_CHARGE_WITHOUT_CONTRACT: {
    label: "Cobrança do Asaas sem contrato",
    detail: "Cobrança do Asaas sem contrato correspondente no CRM.",
    next: "Vincular a cobrança a um contrato ou revisar o lançamento",
  },
  ASAAS_DIVERGENCE: {
    label: "Divergência CRM x Asaas",
    detail: "Lançamento manual sem confirmação no Asaas, fora de aberto, ação de hoje e régua. Cobrar só pela cobrança do Asaas.",
    next: "Conferir e cancelar o lançamento manual, sem cobrar",
  },
};

function inconsistenciesOf(c: ClientGroup): QueueInconsistency[] {
  const seen = new Set<string>();
  return (Array.isArray(c.inconsistencies) ? c.inconsistencies : []).filter((i) => {
    if (!i || typeof i.kind !== "string" || !i.kind) return false;
    const k = `${i.kind}|${i.label ?? ""}|${i.detail ?? ""}`;
    if (seen.has(k)) return false;
    seen.add(k);
    return true;
  });
}
const inconsistencyLabel = (i: QueueInconsistency) =>
  i.label?.trim() || INCONSISTENCY_FALLBACK[up(i.kind)]?.label || "Inconsistência para revisar";
const inconsistencyDetail = (i: QueueInconsistency) =>
  i.detail?.trim() || INCONSISTENCY_FALLBACK[up(i.kind)]?.detail || "";
const inconsistencyNext = (i: QueueInconsistency) =>
  INCONSISTENCY_FALLBACK[up(i.kind)]?.next || "Revisar cadastro, contrato e cobrança";
const hasInconsistency = (c: ClientGroup, kind: InconsistencyKind) =>
  inconsistenciesOf(c).some((i) => up(i.kind) === kind);
// Sem contrato ou sem cliente, a próxima ação é revisão, nunca cobrança.
const needsRegistrationReview = (c: ClientGroup) =>
  hasInconsistency(c, "CONTRACT_WITHOUT_CLIENT") || hasInconsistency(c, "ACTIVE_CLIENT_WITHOUT_CONTRACT");
// Telefone válido: o backend manda (INVALID_PHONE); sem o campo, só uma
// checagem básica de tamanho para não abrir conversa nem régua no número errado.
function hasValidPhone(c: ClientGroup, phone?: string | null) {
  if (!phone || hasInconsistency(c, "INVALID_PHONE")) return false;
  const digits = phone.replace(/\D/g, "");
  return digits.length >= 10 && digits.length <= 13;
}

// ─── Aba Métricas Asaas (mantida) ────────────────────────────────────────────

function DashboardTab({ hideValues }: { hideValues: boolean }) {
  const [data, setData] = useState<Dashboard | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [expanded, setExpanded] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const res = await api.get("/financial/dashboard");
      setData(res.data);
    } catch (e: any) {
      setError(errMsg(e, "Erro ao carregar dados"));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { load(); }, [load]);

  if (loading) return <div className="flex items-center justify-center h-64"><LoaderOne /></div>;
  if (error) return (
    <div className="p-6">
      <div className="bg-red-50 border border-red-200 rounded-xl p-4 text-red-700 text-sm">{error}</div>
      <button onClick={load} className="mt-3 text-sm text-brand-600 hover:underline">Tentar novamente</button>
    </div>
  );
  if (!data) return null;

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <p className="text-sm text-muted-foreground">{monthLabel(data.month)} · recebido total do mês (Asaas + manual/dinheiro)</p>
        <button onClick={load} className="flex items-center gap-2 text-sm text-muted-foreground hover:text-foreground/80 border border-border rounded-lg px-3 py-1.5 transition-colors">
          <RefreshCw className="w-4 h-4" /> Atualizar
        </button>
      </div>

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        {[
          { label: "Total contratado", val: data.total, sub: `${(data.receivedCount ?? 0) + (data.pendingCount ?? 0)} clientes`, color: "text-foreground", icon: null as React.ReactNode },
          { label: "Já recebido", val: data.received, sub: `${data.receivedCount ?? 0} pagamentos`, color: "text-green-600", icon: <CheckCircle2 className="w-3 h-3 text-green-500" /> },
          { label: "Pendente", val: data.pending, sub: `${data.pendingCount ?? 0} cobranças`, color: "text-amber-600", icon: <Clock className="w-3 h-3 text-amber-500" /> },
          { label: "Em atraso", val: data.overdue, sub: `${data.overdueCount ?? 0} cobranças`, color: "text-red-600", icon: <AlertCircle className="w-3 h-3 text-red-500" /> },
        ].map((c) => (
          <div key={c.label} className="bg-card rounded-xl border border-border p-4">
            <p className="text-xs text-muted-foreground mb-1">{c.label}</p>
            <p className={`text-2xl font-semibold ${c.color}`}>{money(c.val, hideValues)}</p>
            <div className="flex items-center gap-1 mt-1">{c.icon}<p className="text-xs text-muted-foreground">{c.sub}</p></div>
          </div>
        ))}
      </div>

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        {[
          { label: "Ticket médio", val: money(data.ticketMedio ?? 0, hideValues), sub: "por cliente/mês" },
          { label: "LTV estimado", val: money(data.ltv ?? 0, hideValues), sub: "por cliente (~8 meses)" },
          { label: "CAC", val: money(data.cac ?? 0, hideValues), sub: "custo de aquisição" },
        ].map((c) => (
          <div key={c.label} className="bg-card rounded-xl border border-border p-4">
            <p className="text-xs text-muted-foreground mb-1">{c.label}</p>
            <p className="text-xl font-semibold text-foreground">{c.val}</p>
            <p className="text-xs text-muted-foreground mt-1">{c.sub}</p>
          </div>
        ))}
        <div className="bg-card rounded-xl border border-border p-4">
          <p className="text-xs text-muted-foreground mb-1">LTV / CAC</p>
          <p className="text-xl font-semibold text-foreground">{data.ltvCacRatio ?? 0}x</p>
          <div className="flex items-center gap-1 mt-1">
            {(data.ltvCacRatio ?? 0) >= 3
              ? <TrendingUp className="w-3 h-3 text-green-500" />
              : <TrendingDown className="w-3 h-3 text-red-500" />}
            <p className="text-xs text-muted-foreground">meta: acima de 3x</p>
          </div>
        </div>
      </div>

      <div className="bg-card rounded-xl border border-border p-4">
        <div className="flex items-center justify-between mb-2">
          <p className="text-sm font-medium text-foreground/80">Taxa de inadimplência do mês</p>
          <span className={`text-sm font-semibold ${(data.inadimplencyRate ?? 0) > 20 ? "text-red-600" : (data.inadimplencyRate ?? 0) > 10 ? "text-amber-600" : "text-green-600"}`}>
            {Math.round(data.inadimplencyRate ?? 0)}%
          </span>
        </div>
        <div className="w-full bg-muted/40 rounded-full h-2">
          <div
            className={`h-2 rounded-full transition-all ${(data.inadimplencyRate ?? 0) > 20 ? "bg-red-500" : (data.inadimplencyRate ?? 0) > 10 ? "bg-amber-400" : "bg-green-500"}`}
            style={{ width: `${Math.min(data.inadimplencyRate ?? 0, 100)}%` }}
          />
        </div>
        <p className="text-xs text-muted-foreground mt-1.5">Meta saudável: abaixo de 15%</p>
      </div>

      {(data.pendingByClient?.length ?? 0) > 0 && (
        <div className="bg-card rounded-xl border border-border overflow-x-auto">
          <div className="px-4 py-3 border-b border-border">
            <h2 className="text-sm font-semibold text-foreground">Cobranças pendentes por cliente</h2>
          </div>
          <div className="divide-y divide-gray-50">
            {data.pendingByClient.map((client, i) => (
              <div key={i}>
                <button
                  className="w-full flex items-center justify-between px-4 py-3 hover:bg-muted/20 transition-colors text-left"
                  onClick={() => setExpanded(expanded === client.name ? null : client.name)}
                  aria-expanded={expanded === client.name}
                >
                  <div className="flex items-center gap-3">
                    <div className="w-8 h-8 rounded-full bg-amber-50 border border-amber-200 flex items-center justify-center text-xs font-semibold text-amber-700">
                      {client.name.charAt(0).toUpperCase()}
                    </div>
                    <div>
                      <p className="text-sm font-medium text-foreground">{client.name}</p>
                      <p className="text-xs text-muted-foreground">{client.items.length} cobrança{client.items.length > 1 ? "s" : ""}</p>
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    <span className="text-sm font-semibold text-amber-600">{money(client.total, hideValues)}</span>
                    {expanded === client.name ? <ChevronUp className="w-4 h-4 text-muted-foreground" /> : <ChevronDown className="w-4 h-4 text-muted-foreground" />}
                  </div>
                </button>
                {expanded === client.name && (
                  <div className="px-4 pb-3 bg-muted/20">
                    {client.items.map((item, j) => (
                      <div key={j} className="flex items-center justify-between py-1.5 text-xs text-muted-foreground">
                        <span>{item.description || "Cobrança"}</span>
                        <div className="flex items-center gap-3">
                          <span>vence {fmtDue(item.dueDate)}</span>
                          <span className="font-medium">{money(item.value, hideValues)}</span>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            ))}
          </div>
        </div>
      )}

      {(data.overdueItems?.length ?? 0) > 0 && (
        <div className="bg-card rounded-xl border border-red-500/20 overflow-x-auto">
          <div className="px-4 py-3 border-b border-red-100 bg-red-50">
            <h2 className="text-sm font-semibold text-red-700 flex items-center gap-2">
              <AlertCircle className="w-4 h-4" /> Em atraso, ação necessária
            </h2>
          </div>
          <div className="divide-y divide-gray-50">
            {data.overdueItems.map((item: any, i: number) => (
              <div key={i} className="flex items-center justify-between px-4 py-3">
                <div>
                  <p className="text-sm font-medium text-foreground">{item.customerName || item.customer}</p>
                  <p className="text-xs text-muted-foreground">{item.description || "Cobrança"} · venceu {fmtDue(item.dueDate)}</p>
                </div>
                <span className="text-sm font-semibold text-red-600">{money(item.value, hideValues)}</span>
              </div>
            ))}
          </div>
        </div>
      )}

      {(data.commissions?.total ?? 0) > 0 && (
        <div className="bg-card rounded-xl border border-border p-4">
          <p className="text-xs text-muted-foreground mb-1">Comissões do mês</p>
          <p className="text-xl font-semibold text-violet-600">{money(data.commissions.total, hideValues)}</p>
          <p className="text-xs text-muted-foreground mt-1">ex: comissão Kommo, não incluso no faturamento principal</p>
        </div>
      )}
    </div>
  );
}

// ─── Fila de trabalho do Financeiro ──────────────────────────────────────────

type StatusScope = "active" | "inactive" | "all";
type SectionKey = keyof QueueData["sections"];
type ModalKind = "send" | "pauseNotice" | "pauseClient" | "cash" | "cancelEntry" | "inactive" | "reactivate" | "launch" | "dueDay" | "terms" | "linkContact";
interface ModalState { kind: ModalKind; client: ClientGroup; notice?: QueueNotice; contract?: QueueContract; entry?: QueueEntry }

const SECTIONS: { key: SectionKey; label: string; desc: string; head: string; badge: string }[] = [
  { key: "actionToday", label: "Precisa de ação hoje", desc: "Vencidos, vencendo, aviso aguardando aprovação ou cliente que respondeu.", head: "bg-red-50 border-red-100", badge: "bg-red-100 text-red-700" },
  { key: "inconsistencies", label: "Inconsistências", desc: "Revisar cadastro, contrato ou cobrança antes de cobrar. Sem régua até resolver.", head: "bg-rose-50 border-rose-100", badge: "bg-rose-100 text-rose-700" },
  { key: "thisWeek", label: "Esta semana", desc: "Próximos vencimentos, com o aviso da régua já calculado.", head: "bg-amber-50 border-amber-100", badge: "bg-amber-100 text-amber-700" },
  { key: "unlaunched", label: "Sem cobrança lançada", desc: "Contrato ativo sem cobrança no mês. Não entra como pendente, é lançamento faltando.", head: "bg-violet-50 border-violet-100", badge: "bg-violet-100 text-violet-700" },
  { key: "missing", label: "Sem vínculo ou telefone", desc: "Sem cliente do Asaas vinculado ou sem WhatsApp conferido: a régua não alcança.", head: "bg-orange-50 border-orange-100", badge: "bg-orange-100 text-orange-700" },
  { key: "inactiveExceptions", label: "Exceções de inativos", desc: "Cliente inativo com cobrança em aberto. Decisão humana, sem aviso automático.", head: "bg-gray-100 border-gray-200", badge: "bg-gray-200 text-gray-700" },
  { key: "inactive", label: "Inativos", desc: "Fora do contratado, da fila e da régua. Histórico preservado.", head: "bg-muted/30 border-border", badge: "bg-muted text-muted-foreground" },
  { key: "paid", label: "Pagos no mês", desc: "Para conferência, sem ocupar a fila principal.", head: "bg-green-50 border-green-100", badge: "bg-green-100 text-green-700" },
];

const URGENCY_ORDER: Record<string, number> = {
  REPLIED: 0, HUMAN: 1, OVERDUE: 2, TODAY: 3, MISSING: 4, UNLAUNCHED: 5,
  WEEK: 6, PAUSED: 7, OK: 8, PAID: 9, INACTIVE_EXCEPTION: 10, INACTIVE: 11,
};
function urgencyRank(c: ClientGroup) {
  if (typeof c.urgency === "number") return -c.urgency;
  return URGENCY_ORDER[up(typeof c.urgency === "string" ? c.urgency : "")] ?? 8;
}
function earliestOpenDue(c: ClientGroup) {
  const dues = (c.entries ?? []).filter(isOpenEntry).map((e) => e.dueDate).filter(Boolean).sort();
  return dues[0] ?? null;
}
// Vencimento do mês manda no cabeçalho e na ordenação; resíduo antigo vai à parte.
function monthDueOf(c: ClientGroup, month: string) {
  if (c.totals.monthDue !== undefined) return c.totals.monthDue;
  const dues = (c.entries ?? []).filter((e) => isOpenEntry(e) && e.dueDate?.startsWith(month)).map((e) => e.dueDate).sort();
  return dues[0] ?? null;
}
function oldDueOf(c: ClientGroup, month: string) {
  if (c.totals.oldDue !== undefined) return c.totals.oldDue;
  const dues = (c.entries ?? []).filter((e) => isOpenEntry(e) && e.dueDate < `${month}-01`).map((e) => e.dueDate).sort();
  return dues[0] ?? null;
}
function openMonthOf(c: ClientGroup, month: string) {
  if (c.totals.openMonth !== undefined) return c.totals.openMonth;
  return (c.entries ?? []).filter((e) => isOpenEntry(e) && e.dueDate?.startsWith(month)).reduce((sum, e) => sum + e.value, 0);
}
function openOldOf(c: ClientGroup, month: string) {
  if (c.totals.openOld !== undefined) return c.totals.openOld;
  return (c.entries ?? []).filter((e) => isOpenEntry(e) && e.dueDate < `${month}-01`).reduce((sum, e) => sum + e.value, 0);
}
function conversationHref(c: ClientGroup) {
  const phone = c.phone || c.contracts?.find((x) => x.phone)?.phone || "";
  const name = c.contactName || c.clientName || "";
  return `/dashboard/conversas?phone=${encodeURIComponent(phone)}&name=${encodeURIComponent(name)}&signature=Financeiro&financeiro=1`;
}

function QueueTab({ hideValues }: { hideValues: boolean }) {
  const [data, setData] = useState<QueueData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [month, setMonth] = useState(currentYM());
  const [scope, setScope] = useState<StatusScope>("active");
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState("all");
  const [serviceFilter, setServiceFilter] = useState("all");
  const [sort, setSort] = useState("urgency");
  const [expanded, setExpanded] = useState<Set<string>>(new Set());
  const [openSections, setOpenSections] = useState<Record<string, boolean>>({ inactive: false, paid: false });
  const [templatesOpen, setTemplatesOpen] = useState(false);
  const [showLinks, setShowLinks] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{ type: "ok" | "err"; msg: string } | null>(null);
  const [modal, setModal] = useState<ModalState | null>(null);
  const [modalError, setModalError] = useState("");
  const [reason, setReason] = useState("");
  const [dateField, setDateField] = useState(todayISO());
  const [valueField, setValueField] = useState("");
  const [termsForm, setTermsForm] = useState({ startsAt: "", termMonths: "6", autoRenew: true, renewalAt: "", nextAdjustmentAt: "", adjustmentIndex: "IPCA", adjustmentFloorPercent: "", lastAdjustmentAt: "", listValue: "" });
  const [contractField, setContractField] = useState("");
  const [contactField, setContactField] = useState("");
  const [entryField, setEntryField] = useState("");

  const load = useCallback(async (m: string, s: StatusScope) => {
    setLoading(true);
    setError("");
    try {
      const res = await api.get(`/financial/queue?month=${m}&status=${s}`);
      const d = res.data as QueueData;
      d.clients = (d.clients ?? []).map((c) => ({
        ...c, contracts: c.contracts ?? [], entries: c.entries ?? [], notices: c.notices ?? [],
        inconsistencies: Array.isArray(c.inconsistencies) ? c.inconsistencies : [],
        totals: c.totals ?? { contracted: 0, billed: 0, received: 0, open: 0, overdue: 0, upcoming: 0 },
      }));
      d.sections = d.sections ?? { actionToday: [], inconsistencies: [], thisWeek: [], unlaunched: [], missing: [], inactiveExceptions: [], inactive: [], paid: [] };
      // Backend antigo pode não mandar a seção: deriva dos selos por cliente.
      if (!Array.isArray(d.sections.inconsistencies) || d.sections.inconsistencies.length === 0)
        d.sections.inconsistencies = d.clients.filter((c) => inconsistenciesOf(c).length > 0).map((c) => c.key);
      d.cards = d.cards ?? ({} as QueueData["cards"]);
      d.templates = d.templates ?? [];
      setData(d);
    } catch (e: any) {
      setError(errMsg(e, "Erro ao carregar a fila do Financeiro"));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { load(month, scope); }, [month, scope, load]);
  const reload = () => load(month, scope);

  const run = async (key: string, fn: () => Promise<void>, okMsg: string) => {
    setBusy(key);
    setFeedback(null);
    try {
      await fn();
      setFeedback({ type: "ok", msg: okMsg });
      await reload();
      return true;
    } catch (e: any) {
      setFeedback({ type: "err", msg: errMsg(e, "Não foi possível concluir. Tente de novo.") });
      return false;
    } finally {
      setBusy(null);
    }
  };

  const refreshQueue = () => run("refresh",
    async () => { await api.post("/financial/notices/refresh", { month }); },
    "Fila atualizada. Nenhum aviso foi enviado: tudo segue aguardando aprovação.");
  const syncAsaas = () => run("sync",
    async () => { await api.post("/financial/asaas/sync"); },
    "Asaas sincronizado e fila recarregada.");
  const approveNotice = (n: QueueNotice) => run(`approve-${n.id}`,
    async () => { await api.post(`/financial/notices/${n.id}/approve`); },
    "Aviso aprovado. Ele ainda não foi enviado: use Enviar quando estiver pronto.");
  const resumeClient = (c: ClientGroup) => run(`resume-${c.key}`,
    async () => {
      for (const ct of c.contracts.filter((x) => x.billingPaused))
        await api.patch(`/financial/contracts/${ct.id}/billing-pause`, { paused: false, reason: null });
    },
    `Régua retomada para ${c.clientName}. Os avisos voltam para a fila em modo de aprovação.`);

  const openModal = (m: ModalState) => {
    setModal(m);
    setModalError("");
    setReason("");
    setDateField(todayISO());
    if (m.kind === "cancelEntry") {
      setEntryField(m.entry?.id ?? "");
      setReason("Lançamento velho cancelado");
    }
    if (m.kind === "cash") {
      const open = m.client.entries.filter(isOpenEntry);
      setEntryField(open[0]?.id ?? "");
      setValueField(open[0] ? String(open[0].value) : "");
    }
    if (m.kind === "terms" && m.contract) {
      const s = m.contract.schedule;
      setTermsForm({
        startsAt: m.contract.startsAt ?? "",
        termMonths: String(s?.termMonths ?? 6),
        autoRenew: s?.autoRenew ?? true,
        renewalAt: s?.renewalAt ?? "",
        nextAdjustmentAt: s?.nextAdjustmentAt ?? "",
        adjustmentIndex: s?.adjustmentIndex ?? "IPCA",
        adjustmentFloorPercent: s?.adjustmentFloorPercent != null ? String(s.adjustmentFloorPercent) : "",
        lastAdjustmentAt: s?.lastAdjustmentAt ?? "",
        listValue: s?.listValue != null ? String(s.listValue) : "",
      });
    }
    if (m.kind === "dueDay") {
      setValueField(m.contract?.dueDay ? String(m.contract.dueDay) : "");
    }
    if (m.kind === "linkContact") {
      const orphan = m.client.contracts.find((ct) => ct.active && !ct.contactId);
      setContractField(m.contract?.id ?? orphan?.id ?? "");
      setContactField(m.client.linkCandidates?.[0]?.contactId ?? m.client.contactId ?? "");
    }
    if (m.kind === "launch") {
      const withEntry = new Set(m.client.entries.map((e) => e.contractId));
      const target = m.contract ?? m.client.contracts.find((ct) => ct.active && !withEntry.has(ct.id)) ?? m.client.contracts[0];
      setContractField(target?.id ?? "");
      setValueField(target ? String(target.monthlyValue) : "");
      if (target?.expectedDueDate) setDateField(target.expectedDueDate);
    }
  };

  const submitModal = async () => {
    if (!modal) return;
    const { kind, client, notice, contract } = modal;
    const value = parseFloat(valueField.replace(",", "."));
    setBusy("modal");
    setModalError("");
    try {
      if (kind === "send" && notice) {
        await api.post(`/financial/notices/${notice.id}/send`);
        setFeedback({ type: "ok", msg: `Aviso enviado para ${notice.recipientName || client.contactName || client.clientName} com assinatura Financeiro. IA e bot não foram ativados.` });
      } else if (kind === "pauseNotice" && notice) {
        await api.post(`/financial/notices/${notice.id}/pause`, { reason: reason.trim() || null });
        setFeedback({ type: "ok", msg: "Aviso pausado. Ele não será enviado enquanto estiver pausado." });
      } else if (kind === "pauseClient") {
        const targets = contract ? [contract] : client.contracts.filter((ct) => ct.active && !ct.billingPaused);
        if (!targets.length) throw new Error("Nenhum contrato ativo para pausar neste cliente.");
        for (const ct of targets)
          await api.patch(`/financial/contracts/${ct.id}/billing-pause`, { paused: true, reason: reason.trim() || null });
        setFeedback({ type: "ok", msg: `Régua pausada para ${client.clientName}. Nenhum aviso novo entra na fila até retomar.` });
      } else if (kind === "cancelEntry") {
        const entryId = modal.entry?.id || entryField;
        if (!entryId) throw new Error("Escolha o lançamento manual para cancelar.");
        if (!reason.trim()) throw new Error("Informe o motivo do cancelamento.");
        await api.post(`/financial/entries/${entryId}/cancel`, { reason: reason.trim() });
        setFeedback({ type: "ok", msg: `Lançamento de ${client.clientName} cancelado sem marcar como recebido. Ele saiu de aberto, vencido, fila e régua, e ficou no histórico.` });
      } else if (kind === "cash") {
        if (!entryField) throw new Error("Escolha a cobrança que foi paga em dinheiro.");
        if (!dateField) throw new Error("Informe a data em que o dinheiro foi recebido.");
        if (!value || value <= 0) throw new Error("Informe o valor recebido em dinheiro.");
        await api.post(`/financial/entries/${entryField}/cash-receipt`, { paidAt: dateField, value });
        setFeedback({ type: "ok", msg: `Baixa em dinheiro registrada para ${client.clientName} em ${fmtDue(dateField)}. A régua para para essa cobrança.` });
      } else if (kind === "inactive") {
        const targets = contract ? [contract] : client.contracts.filter((ct) => ct.active);
        const hasCadastro = !!(client.contactId || client.profileId);
        if (!targets.length && !hasCadastro) throw new Error("Este cliente já está inativo e sem cadastro para ajustar.");
        for (const ct of targets)
          await api.patch(`/financial/contracts/${ct.id}/active`, { active: false, inactiveAt: dateField || todayISO(), reason: reason.trim() || null });
        if (hasCadastro)
          await api.patch("/financial/client-status", { contactId: client.contactId ?? null, profileId: client.profileId ?? null, active: false, reason: reason.trim() || null });
        setFeedback({ type: "ok", msg: targets.length
          ? `${client.clientName} marcado como inativo. Sai do contratado, da fila e da régua, sem apagar o histórico.`
          : `Cadastro de ${client.clientName} marcado como inativo. Sai das inconsistências de cliente ativo, sem apagar o histórico.` });
      } else if (kind === "reactivate") {
        const targets = contract ? [contract] : client.contracts.filter((ct) => !ct.active);
        const hasCadastro = !!(client.contactId || client.profileId);
        if (!targets.length && !hasCadastro) throw new Error("Este cliente já está ativo.");
        for (const ct of targets)
          await api.patch(`/financial/contracts/${ct.id}/active`, { active: true, inactiveAt: null, reason: reason.trim() || null });
        if (hasCadastro)
          await api.patch("/financial/client-status", { contactId: client.contactId ?? null, profileId: client.profileId ?? null, active: true, reason: reason.trim() || null });
        setFeedback({ type: "ok", msg: `${client.clientName} reativado. Volta para o contratado e para a fila, em modo de aprovação.` });
      } else if (kind === "dueDay") {
        if (!contract) throw new Error("Escolha o contrato.");
        const day = valueField.trim() === "" ? null : parseInt(valueField, 10);
        if (day !== null && (!Number.isInteger(day) || day < 1 || day > 31)) throw new Error("Informe um dia de 1 a 31, ou deixe vazio para limpar.");
        await api.patch(`/financial/contracts/${contract.id}/due-day`, { dueDay: day });
        setFeedback({ type: "ok", msg: day
          ? `Vencimento de ${client.clientName} combinado para o dia ${day}. Em fevereiro cai no último dia do mês e em março volta ao dia ${day}. Ajuste também a assinatura no Asaas para as próximas cobranças.`
          : `Dia de vencimento de ${client.clientName} limpo.` });
      } else if (kind === "terms") {
        if (!contract) throw new Error("Escolha o contrato.");
        const termMonths = parseInt(termsForm.termMonths, 10);
        if (!Number.isInteger(termMonths) || termMonths < 1 || termMonths > 60) throw new Error("Informe o prazo em meses, de 1 a 60.");
        await api.patch(`/financial/contracts/${contract.id}/terms`, {
          startsAt: termsForm.startsAt || null,
          termMonths,
          autoRenew: termsForm.autoRenew,
          renewalAt: termsForm.renewalAt || (termsForm.startsAt ? undefined : null),
          nextAdjustmentAt: termsForm.nextAdjustmentAt || (termsForm.startsAt ? undefined : null),
          adjustmentIndex: termsForm.adjustmentIndex || "IPCA",
          adjustmentFloorPercent: termsForm.adjustmentFloorPercent.trim() === "" ? null : parseFloat(termsForm.adjustmentFloorPercent.replace(",", ".")),
          lastAdjustmentAt: termsForm.lastAdjustmentAt || null,
          listValue: termsForm.listValue.trim() === "" ? null : parseFloat(termsForm.listValue.replace(",", ".")),
        });
        setFeedback({ type: "ok", msg: `Prazo e reajuste de ${client.clientName} salvos. Nenhum valor foi alterado no Asaas.` });
      } else if (kind === "linkContact") {
        if (!contractField) throw new Error("Escolha o contrato sem cadastro.");
        if (!contactField) throw new Error("Escolha o cadastro para vincular.");
        await api.patch(`/contracts/${contractField}`, { contactId: contactField });
        setFeedback({ type: "ok", msg: `Contrato de ${client.clientName} vinculado ao cadastro escolhido. Nada foi enviado e nenhum valor mudou.` });
      } else if (kind === "launch") {
        if (!contractField) throw new Error("Escolha o contrato da cobrança.");
        if (!value || value <= 0) throw new Error("Informe o valor da cobrança.");
        if (!dateField) throw new Error("Informe a data de vencimento.");
        await api.post("/financial/entries", { contractId: contractField, value, dueDate: dateField, description: "Mensalidade" });
        setFeedback({ type: "ok", msg: `Cobrança lançada para ${client.clientName}, vencimento em ${fmtDue(dateField)}.` });
      }
      setModal(null);
      await reload();
    } catch (e: any) {
      setModalError(errMsg(e, "Não foi possível concluir. Nada foi alterado, confira e tente de novo."));
    } finally {
      setBusy(null);
    }
  };

  const services = useMemo(() => {
    const set = new Map<string, string>();
    data?.clients.forEach((c) => c.contracts.forEach((ct) => set.set(ct.serviceType, ct.serviceLabel || ct.serviceType)));
    return Array.from(set.entries());
  }, [data]);

  const sectionSets = useMemo(() => {
    const out = {} as Record<SectionKey, Set<string>>;
    SECTIONS.forEach(({ key }) => { out[key] = new Set(data?.sections?.[key] ?? []); });
    return out;
  }, [data]);

  const isFiltering = search.trim() !== "" || statusFilter !== "all" || serviceFilter !== "all";

  const matches = useCallback((c: ClientGroup) => {
    const q = search.trim().toLowerCase();
    if (q) {
      const hay = [c.clientName, c.contactName, c.phone, c.email, ...(c.services ?? []),
        ...c.contracts.map((ct) => ct.serviceLabel),
        ...inconsistenciesOf(c).flatMap((i) => [i.kind, inconsistencyLabel(i), inconsistencyDetail(i)])]
        .filter(Boolean).join(" ").toLowerCase();
      const qDigits = q.replace(/\D/g, "");
      if (!hay.includes(q) && !(qDigits && hay.replace(/\D/g, "").includes(qDigits))) return false;
    }
    if (serviceFilter !== "all" && !c.contracts.some((ct) => ct.serviceType === serviceFilter)) return false;
    switch (statusFilter) {
      case "action": return sectionSets.actionToday.has(c.key);
      case "inconsistencies": return sectionSets.inconsistencies.has(c.key) || inconsistenciesOf(c).length > 0;
      case "overdue": return (c.totals.overdue ?? 0) > 0 || c.entries.some((e) => up(e.status) === "OVERDUE");
      case "upcoming": return (c.totals.upcoming ?? 0) > 0;
      case "unlaunched": return sectionSets.unlaunched.has(c.key);
      case "missing": return sectionSets.missing.has(c.key);
      case "paused": return !!c.billingPaused || c.contracts.some((ct) => ct.billingPaused);
      case "replied": return c.notices.some((n) => n.repliedAt || up(n.status) === "REPLIED");
      case "paid": return sectionSets.paid.has(c.key);
      default: return true;
    }
  }, [search, serviceFilter, statusFilter, sectionSets]);

  const sortClients = useCallback((list: ClientGroup[]) => {
    const arr = [...list];
    if (sort === "name") arr.sort((a, b) => a.clientName.localeCompare(b.clientName, "pt-BR"));
    else if (sort === "value") arr.sort((a, b) => (b.totals.open || b.totals.contracted) - (a.totals.open || a.totals.contracted));
    else if (sort === "due") arr.sort((a, b) =>
      (monthDueOf(a, month) ?? "9999").localeCompare(monthDueOf(b, month) ?? "9999") ||
      (oldDueOf(a, month) ?? "9999").localeCompare(oldDueOf(b, month) ?? "9999"));
    else arr.sort((a, b) =>
      urgencyRank(a) - urgencyRank(b) ||
      (monthDueOf(a, month) ?? a.nextAction?.dueAt ?? "9999").localeCompare(monthDueOf(b, month) ?? b.nextAction?.dueAt ?? "9999") ||
      (b.totals.overdueMonth ?? 0) - (a.totals.overdueMonth ?? 0) ||
      openOldOf(b, month) - openOldOf(a, month));
    return arr;
  }, [sort, month]);

  if (loading && !data) return <div className="flex items-center justify-center h-64"><LoaderOne /></div>;
  if (error && !data) return (
    <div className="p-2">
      <div className="bg-red-50 border border-red-200 rounded-xl p-4 text-red-700 text-sm">{error}</div>
      <button onClick={reload} className="mt-3 text-sm text-brand-600 hover:underline">Tentar novamente</button>
    </div>
  );
  if (!data) return null;

  const byKey = new Map(data.clients.map((c) => [c.key, c]));
  const inAnySection = new Set(SECTIONS.flatMap(({ key }) => data.sections[key] ?? []));
  const leftover = sortClients(data.clients.filter((c) => !inAnySection.has(c.key) && matches(c)));
  const cards = data.cards;
  // Cabeçalho conta só as flags visíveis na lista carregada, deduplicadas.
  const inconsistencyClientCount = data.clients.filter((c) => inconsistenciesOf(c).length > 0).length;
  const inconsistencyCount = data.clients.reduce((s, c) => s + inconsistenciesOf(c).length, 0);
  const btn = "flex items-center gap-2 text-sm text-muted-foreground hover:text-foreground/80 border border-border rounded-lg px-3 py-1.5 transition-colors disabled:opacity-50";
  const inputCls = "px-3 py-2 rounded-lg border border-border bg-background text-sm focus:outline-none focus:ring-2 focus:ring-violet-500/40";
  const toggleExpanded = (key: string) =>
    setExpanded((prev) => { const next = new Set(prev); if (next.has(key)) next.delete(key); else next.add(key); return next; });

  const renderClient = (c: ClientGroup) => {
    const isOpen = expanded.has(c.key);
    const due = monthDueOf(c, month);
    const oldDue = oldDueOf(c, month);
    const openMonth = openMonthOf(c, month);
    const openOld = openOldOf(c, month);
    const paused = !!c.billingPaused || c.contracts.some((ct) => ct.billingPaused);
    const phone = c.phone || c.contracts.find((x) => x.phone)?.phone;
    const unlinked = c.contracts.some((ct) => ct.active && !ct.linked);
    const last = c.lastNotice ?? c.notices[c.notices.length - 1];
    const nextNotice = c.nextAction?.noticeId ? c.notices.find((n) => n.id === c.nextAction?.noticeId) : undefined;
    const serviceText = (c.services?.length ? c.services : Array.from(new Set(c.contracts.map((ct) => ct.serviceLabel)))).join(" · ");
    const smallBtn = "flex items-center gap-1.5 text-xs font-medium px-2.5 py-1.5 rounded-lg border transition-colors disabled:opacity-50";
    const inconsistencies = inconsistenciesOf(c);
    const closedInMonth = hasInconsistency(c, "INACTIVE_PAID_IN_MONTH");
    const registrationReview = needsRegistrationReview(c);
    const validPhone = hasValidPhone(c, phone);
    const hasActiveContract = c.contracts.some((ct) => ct.active);
    // Cobrança e régua só com contrato ativo, telefone válido e cadastro
    // resolvido. Sem isso, a ação é revisar, e os botões nem aparecem.
    const canChargeOrRegua = c.active && hasActiveContract && validPhone && !registrationReview;
    const reviewAction = inconsistencies.find((i) =>
      ["CONTRACT_WITHOUT_CLIENT", "ACTIVE_CLIENT_WITHOUT_CONTRACT"].includes(up(i.kind)));
    const nextActionText = reviewAction
      ? inconsistencyNext(reviewAction)
      : c.nextAction?.label || (inconsistencies[0] ? inconsistencyNext(inconsistencies[0]) : null);

    return (
      <div key={c.key} className="border-b border-border last:border-b-0">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-2 px-4 py-3">
          <button onClick={() => toggleExpanded(c.key)} aria-expanded={isOpen}
            aria-label={`${isOpen ? "Recolher" : "Expandir"} ${c.clientName}`}
            className="flex items-center gap-3 flex-1 min-w-[220px] text-left">
            <span className={`w-8 h-8 shrink-0 rounded-full border flex items-center justify-center text-xs font-semibold ${c.active ? "bg-violet-50 border-violet-200 text-violet-700" : "bg-gray-100 border-gray-200 text-gray-500"}`}>
              {(c.clientName || "?").charAt(0).toUpperCase()}
            </span>
            <span className="min-w-0">
              <span className="flex flex-wrap items-center gap-1.5">
                <span className="text-sm font-medium text-foreground">{c.clientName}</span>
                <span className={`text-[10px] font-semibold px-1.5 py-0.5 rounded-full ${c.active ? "bg-green-100 text-green-700" : closedInMonth ? "bg-teal-100 text-teal-700" : "bg-gray-200 text-gray-600"}`}>
                  {c.active ? "Ativo" : closedInMonth ? "Encerrado no mês" : "Inativo"}
                </span>
                {paused && <span className="text-[10px] font-semibold px-1.5 py-0.5 rounded-full bg-amber-100 text-amber-700">Régua pausada</span>}
                {unlinked && c.active && <span className="text-[10px] font-semibold px-1.5 py-0.5 rounded-full bg-orange-100 text-orange-700">sem vínculo Asaas</span>}
                {!phone && c.active && !hasInconsistency(c, "INVALID_PHONE") && <span className="text-[10px] font-semibold px-1.5 py-0.5 rounded-full bg-orange-100 text-orange-700">sem telefone</span>}
                {phone && !validPhone && c.active && !hasInconsistency(c, "INVALID_PHONE") && <span className="text-[10px] font-semibold px-1.5 py-0.5 rounded-full bg-rose-100 text-rose-700">telefone inválido</span>}
                {inconsistencies
                  .filter((i) => !(up(i.kind) === "INACTIVE_PAID_IN_MONTH" && !c.active))
                  .map((i, idx) => (
                  <span key={`${i.kind}-${idx}`} title={inconsistencyDetail(i)}
                    className={`text-[10px] font-semibold px-1.5 py-0.5 rounded-full ${up(i.kind) === "INACTIVE_PAID_IN_MONTH" ? "bg-teal-100 text-teal-700" : "bg-rose-100 text-rose-700"}`}>
                    {inconsistencyLabel(i)}
                  </span>
                ))}
              </span>
              <span className="block text-xs text-muted-foreground truncate">
                {[c.contactName, serviceText].filter(Boolean).join(" · ") || "sem contato informado"}
              </span>
              <span className="block text-xs text-muted-foreground">
                {due ? <>vence {fmtDue(due)} neste mês</> : openOld > 0 ? "sem cobrança em aberto neste mês" : c.active ? "sem cobrança em aberto" : "fora da régua"}
                {openOld > 0 && <> · <span className="text-red-600 font-medium">vencido antigo {money(openOld, hideValues)}{oldDue ? ` desde ${fmtDue(oldDue)}` : ""}</span></>}
                {last ? <> · último aviso: {stageLabel(last.stage).toLowerCase()}, {(NOTICE_STATUS[up(last.status)] ?? last.status).toLowerCase()}{last.sentAt ? ` em ${fmtDateTime(last.sentAt)}` : ""}</> : c.active ? " · nenhum aviso ainda" : ""}
              </span>
              {inconsistencies.map((i, idx) => inconsistencyDetail(i) && (
                <span key={`detail-${i.kind}-${idx}`}
                  className={`block text-xs ${up(i.kind) === "INACTIVE_PAID_IN_MONTH" ? "text-teal-700" : "text-rose-700"}`}>
                  {inconsistencyLabel(i)}: {maskMoney(inconsistencyDetail(i), hideValues)}
                </span>
              ))}
              {nextActionText && (
                <span className={`block text-xs font-medium ${reviewAction ? "text-rose-700" : "text-violet-700"}`}>
                  Próxima ação: {nextActionText}
                  {!reviewAction && c.nextAction?.dueAt ? ` · ${fmtDateTime(c.nextAction.dueAt)}` : ""}
                </span>
              )}
              {closedInMonth && (c.totals.received ?? 0) > 0 && (
                <span className="block text-xs font-medium text-teal-700">
                  Recebido neste mês: {money(c.totals.received, hideValues)} (continua na receita)
                </span>
              )}
              {!c.active && (c.inactiveAt || c.inactiveReason) && (
                <span className="block text-xs text-muted-foreground">
                  {closedInMonth ? "Encerrado" : "Inativo"}{c.inactiveAt ? ` desde ${fmtDue(c.inactiveAt)}` : ""}{c.inactiveReason ? `: ${c.inactiveReason}` : ""}
                </span>
              )}
            </span>
            {isOpen ? <ChevronUp className="w-4 h-4 text-muted-foreground shrink-0" /> : <ChevronDown className="w-4 h-4 text-muted-foreground shrink-0" />}
          </button>

          <div className="text-right shrink-0">
            <p className={`text-sm font-semibold ${(c.totals.overdueMonth ?? 0) > 0 ? "text-red-600" : "text-foreground"}`}>
              {money(openMonth > 0 ? openMonth : c.totals.contracted, hideValues)}
            </p>
            <p className="text-[11px] text-muted-foreground">
              {openMonth > 0 ? "em aberto no mês" : c.totals.received > 0 ? `${money(c.totals.received, hideValues)} recebido` : "contratado"}
            </p>
            {openOld > 0 && (
              <p className="text-[11px] font-medium text-red-600">+ {money(openOld, hideValues)} vencido antigo</p>
            )}
          </div>

          {canChargeOrRegua && nextNotice && canApprove(nextNotice) && (
            <button onClick={() => approveNotice(nextNotice)} disabled={busy === `approve-${nextNotice.id}`}
              className={`${smallBtn} bg-violet-600 border-violet-600 text-white hover:bg-violet-500`}>
              <CheckCircle2 className="w-3.5 h-3.5" />{busy === `approve-${nextNotice.id}` ? "Aprovando..." : "Aprovar aviso"}
            </button>
          )}
          {canChargeOrRegua && nextNotice && canSend(nextNotice) && (
            <button onClick={() => openModal({ kind: "send", client: c, notice: nextNotice })}
              className={`${smallBtn} bg-green-600 border-green-600 text-white hover:bg-green-500`}>
              <Send className="w-3.5 h-3.5" />Enviar aviso
            </button>
          )}
        </div>

        {isOpen && (
          <div className="px-4 pb-4 space-y-4 bg-muted/10">
            <div className="flex flex-wrap gap-2 pt-3">
              {validPhone && !hasInconsistency(c, "CONTRACT_WITHOUT_CLIENT") ? (
                <a href={conversationHref(c)} className={`${smallBtn} border-border text-foreground hover:bg-muted/40`}>
                  <MessageCircle className="w-3.5 h-3.5" />Abrir conversa (Financeiro, IA desligada)
                </a>
              ) : (
                <span className={`${smallBtn} border-border text-muted-foreground opacity-60`} title="Corrija o cadastro e o WhatsApp do contato para abrir a conversa">
                  <MessageCircle className="w-3.5 h-3.5" />{phone ? "Telefone inválido para conversa" : "Sem telefone para conversa"}
                </span>
              )}
              {canChargeOrRegua && !paused && (
                <button onClick={() => openModal({ kind: "pauseClient", client: c })} className={`${smallBtn} border-amber-300 text-amber-700 hover:bg-amber-50`}>
                  <PauseCircle className="w-3.5 h-3.5" />Pausar régua
                </button>
              )}
              {canChargeOrRegua && paused && (
                <button onClick={() => resumeClient(c)} disabled={busy === `resume-${c.key}`} className={`${smallBtn} border-green-300 text-green-700 hover:bg-green-50`}>
                  <PlayCircle className="w-3.5 h-3.5" />{busy === `resume-${c.key}` ? "Retomando..." : "Retomar régua"}
                </button>
              )}
              {canChargeOrRegua && (
                <button onClick={() => openModal({ kind: "launch", client: c })} className={`${smallBtn} border-border text-foreground hover:bg-muted/40`}>
                  <Plus className="w-3.5 h-3.5" />Lançar cobrança
                </button>
              )}
              {c.entries.some(isOpenEntry) && (
                <button onClick={() => openModal({ kind: "cash", client: c })} className={`${smallBtn} border-border text-foreground hover:bg-muted/40`}>
                  <Banknote className="w-3.5 h-3.5" />Baixa em dinheiro
                </button>
              )}
              {unlinked && (
                <button onClick={() => setShowLinks(true)} className={`${smallBtn} border-orange-300 text-orange-700 hover:bg-orange-50`}>
                  <Link2 className="w-3.5 h-3.5" />Vincular Asaas
                </button>
              )}
              {c.contracts.some((ct) => ct.active && !ct.contactId) && (
                <button onClick={() => openModal({ kind: "linkContact", client: c })} className={`${smallBtn} border-rose-300 text-rose-700 hover:bg-rose-50`}>
                  <Link2 className="w-3.5 h-3.5" />Vincular contrato ao cadastro
                </button>
              )}
              {(c.active || up(c.profileStatus) === "ACTIVE") && (c.contactId || c.profileId || hasActiveContract) && (
                <button onClick={() => openModal({ kind: "inactive", client: c })} className={`${smallBtn} border-border text-muted-foreground hover:bg-muted/40`}>
                  <UserX className="w-3.5 h-3.5" />{hasActiveContract ? "Marcar inativo" : "Marcar cadastro inativo"}
                </button>
              )}
              {!c.active && up(c.profileStatus) !== "ACTIVE" && (c.contracts.some((ct) => !ct.active) || c.contactId || c.profileId) && (
                <button onClick={() => openModal({ kind: "reactivate", client: c })} className={`${smallBtn} border-green-300 text-green-700 hover:bg-green-50`}>
                  <UserCheck className="w-3.5 h-3.5" />Reativar cliente
                </button>
              )}
            </div>
            {paused && (
              <p className="text-xs text-amber-700">Régua pausada{c.billingPauseReason ? `: ${c.billingPauseReason}` : ""}. Nenhum aviso novo é gerado até retomar.</p>
            )}
            {inconsistencies.length > 0 && (
              <div className="rounded-xl border border-rose-200 bg-rose-50 px-3 py-2.5 space-y-1.5">
                <p className="flex items-center gap-1.5 text-xs font-semibold text-rose-800">
                  <AlertTriangle className="w-3.5 h-3.5" />Inconsistências para revisar
                </p>
                {inconsistencies.map((i, idx) => (
                  <p key={`box-${i.kind}-${idx}`} className="text-xs text-rose-800">
                    <strong>{inconsistencyLabel(i)}.</strong>{" "}
                    {maskMoney(inconsistencyDetail(i), hideValues)}{" "}
                    <span className="font-medium">Próxima ação: {inconsistencyNext(i)}.</span>
                  </p>
                ))}
                {!canChargeOrRegua && c.active && (
                  <p className="text-xs text-rose-700">Cobrança e régua ficam ocultas até haver contrato ativo e telefone válido.</p>
                )}
              </div>
            )}

            <div>
              <h4 className="text-xs font-semibold text-muted-foreground uppercase tracking-wide mb-1.5">Contratos</h4>
              <div className="divide-y divide-border rounded-xl border border-border bg-card">
                {c.contracts.length === 0 && <p className="px-3 py-2 text-sm text-muted-foreground">Nenhum contrato.</p>}
                {c.contracts.map((ct) => (
                  <div key={ct.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 px-3 py-2 text-sm">
                    <span className="font-medium text-foreground">{ct.serviceLabel || ct.serviceType}</span>
                    <span className="text-muted-foreground">{money(ct.monthlyValue, hideValues)}/mês</span>
                    <span className={`text-[10px] font-semibold px-1.5 py-0.5 rounded-full ${ct.active ? "bg-green-100 text-green-700" : "bg-gray-200 text-gray-600"}`}>{ct.active ? "Ativo" : "Inativo"}</span>
                    <span className={`text-[10px] font-semibold px-1.5 py-0.5 rounded-full ${ct.linked ? "bg-blue-100 text-blue-700" : "bg-orange-100 text-orange-700"}`}>{ct.linked ? "Asaas vinculado" : "sem vínculo Asaas"}</span>
                    {ct.billingPaused && <span className="text-[10px] font-semibold px-1.5 py-0.5 rounded-full bg-amber-100 text-amber-700">régua pausada</span>}
                    <span className="text-xs text-muted-foreground">
                      {ct.dueDay ? `vence dia ${ct.dueDay}${ct.expectedDueDate ? ` (neste mês, ${fmtDue(ct.expectedDueDate)})` : ""}` : "sem dia de vencimento definido"}
                    </span>
                    {!ct.active && ct.inactiveAt && <span className="text-xs text-muted-foreground">desde {fmtDue(ct.inactiveAt)}{ct.inactiveReason ? `: ${ct.inactiveReason}` : ""}</span>}
                    {ct.schedule && (
                      <span className="text-xs text-muted-foreground">
                        {ct.schedule.missingDates
                          ? "renovação/reajuste: sem data, completar"
                          : `renova ${fmtDue(ct.schedule.renewalAt)}${ct.schedule.autoRenew ? " (automática)" : ""} · reajuste ${fmtDue(ct.schedule.nextAdjustmentAt)} por ${ct.schedule.adjustmentIndex}${ct.schedule.adjustmentFloorPercent != null ? `, piso ${ct.schedule.adjustmentFloorPercent}%` : ""}${ct.schedule.estimatedValue != null ? `, estimado ${money(ct.schedule.estimatedValue, hideValues)}` : ""}`}
                        {ct.schedule.listValue != null && ` · tabela ${money(ct.schedule.listValue, hideValues)}`}
                      </span>
                    )}
                    <span className="ml-auto flex gap-2">
                      {canChargeOrRegua && ct.active && !ct.billingPaused && (
                        <button onClick={() => openModal({ kind: "pauseClient", client: c, contract: ct })} className="text-xs text-amber-700 hover:underline">Pausar</button>
                      )}
                      <button onClick={() => openModal({ kind: "dueDay", client: c, contract: ct })} className="text-xs text-violet-700 hover:underline">Dia de vencimento</button>
                      <button onClick={() => openModal({ kind: "terms", client: c, contract: ct })} className="text-xs text-violet-700 hover:underline">Prazo e reajuste</button>
                      {ct.active
                        ? <button onClick={() => openModal({ kind: "inactive", client: c, contract: ct })} className="text-xs text-muted-foreground hover:underline">Inativar</button>
                        : <button onClick={() => openModal({ kind: "reactivate", client: c, contract: ct })} className="text-xs text-green-700 hover:underline">Reativar</button>}
                    </span>
                  </div>
                ))}
              </div>
            </div>

            <div>
              <h4 className="text-xs font-semibold text-muted-foreground uppercase tracking-wide mb-1.5">Cobranças e histórico</h4>
              <div className="divide-y divide-border rounded-xl border border-border bg-card">
                {c.entries.length === 0 && <p className="px-3 py-2 text-sm text-muted-foreground">Nenhuma cobrança lançada neste mês.</p>}
                {[...c.entries].sort((a, b) => a.dueDate.localeCompare(b.dueDate)).map((e) => (
                  <div key={e.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 px-3 py-2 text-sm">
                    <span className="text-foreground">{e.description || "Mensalidade"}</span>
                    <span className="text-muted-foreground">vence {fmtDue(e.dueDate)}</span>
                    {payLabel(e) && <span className="text-xs text-muted-foreground">{payLabel(e)}</span>}
                    <span className={`text-[10px] font-semibold px-1.5 py-0.5 rounded-full ${isPaidEntry(e) ? "bg-green-100 text-green-700" : up(e.status) === "CANCELLED" ? "bg-gray-200 text-gray-600" : up(e.status) === "OVERDUE" ? "bg-red-100 text-red-700" : "bg-amber-100 text-amber-700"}`}>
                      {ENTRY_STATUS[up(e.status)] ?? e.status}
                    </span>
                    {e.paidAt && <span className="text-xs text-muted-foreground">pago em {fmtDue(e.paidAt)}</span>}
                    <span className="ml-auto flex items-center gap-3">
                      <span className="font-medium text-foreground">{money(e.value, hideValues)}</span>
                      {e.invoiceUrl && up(e.status) !== "CANCELLED" && (
                        <a href={e.invoiceUrl} target="_blank" rel="noopener noreferrer" className="flex items-center gap-1 text-xs font-medium text-violet-700 hover:underline">
                          Ver fatura <ExternalLink className="w-3 h-3" />
                        </a>
                      )}
                      {isOpenEntry(e) && !e.asaasPaymentId && (
                        <button onClick={() => openModal({ kind: "cancelEntry", client: c, entry: e })}
                          className="text-xs font-medium text-red-700 hover:underline">
                          Cancelar lançamento
                        </button>
                      )}
                      {isOpenEntry(e) && e.asaasPaymentId && (
                        <span className="text-xs text-muted-foreground" title="Cobrança vinculada ao Asaas não é cancelada no CRM. Remova no Asaas, sem notificar o cliente, e sincronize.">
                          Cancelar só no Asaas
                        </span>
                      )}
                    </span>
                  </div>
                ))}
              </div>
            </div>

            <div>
              <h4 className="text-xs font-semibold text-muted-foreground uppercase tracking-wide mb-1.5">Avisos da régua</h4>
              {c.notices.length === 0 ? (
                <p className="text-sm text-muted-foreground">{canChargeOrRegua
                  ? "Nenhum aviso gerado ainda. Use Atualizar fila para montar os avisos do mês."
                  : "Nenhum aviso da régua: primeiro resolva contrato, cadastro e telefone válido."}</p>
              ) : (
                <div className="space-y-2">
                  {[...c.notices].reverse().map((n) => (
                    <div key={n.id} className="rounded-xl border border-border bg-card px-3 py-2.5">
                      <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-sm">
                        <span className="font-medium text-foreground">{stageLabel(n.stage)}</span>
                        <span className={`text-[10px] font-semibold px-1.5 py-0.5 rounded-full ${up(n.status) === "SENT" ? "bg-green-100 text-green-700" : up(n.status) === "APPROVED" ? "bg-blue-100 text-blue-700" : up(n.status) === "PAUSED" || up(n.status) === "FAILED" ? "bg-red-100 text-red-700" : "bg-amber-100 text-amber-700"}`}>
                          {NOTICE_STATUS[up(n.status)] ?? n.status}
                        </span>
                        {n.scheduledFor && <span className="text-xs text-muted-foreground">programado para {fmtDateTime(n.scheduledFor)}</span>}
                        {n.amount != null && <span className="text-xs text-muted-foreground">{money(n.amount, hideValues)}</span>}
                        {n.sentAt && <span className="text-xs text-muted-foreground">enviado em {fmtDateTime(n.sentAt)}</span>}
                        {n.repliedAt && <span className="text-xs font-medium text-violet-700">cliente respondeu em {fmtDateTime(n.repliedAt)}, régua pausada para humano</span>}
                        <span className="ml-auto flex gap-1.5">
                          {canChargeOrRegua && canApprove(n) && (
                            <button onClick={() => approveNotice(n)} disabled={busy === `approve-${n.id}`}
                              className={`${smallBtn} bg-violet-600 border-violet-600 text-white hover:bg-violet-500`}>
                              {busy === `approve-${n.id}` ? "Aprovando..." : "Aprovar"}
                            </button>
                          )}
                          {canChargeOrRegua && canSend(n) && (
                            <button onClick={() => openModal({ kind: "send", client: c, notice: n })}
                              className={`${smallBtn} bg-green-600 border-green-600 text-white hover:bg-green-500`}>
                              <Send className="w-3.5 h-3.5" />Enviar
                            </button>
                          )}
                          {canChargeOrRegua && canPauseNotice(n) && (
                            <button onClick={() => openModal({ kind: "pauseNotice", client: c, notice: n })}
                              className={`${smallBtn} border-amber-300 text-amber-700 hover:bg-amber-50`}>Pausar</button>
                          )}
                        </span>
                      </div>
                      {n.messagePreview && (
                        <pre className="mt-2 whitespace-pre-wrap break-words rounded-lg bg-muted/30 px-3 py-2 text-xs text-foreground/80 font-sans">{maskMoney(n.messagePreview, hideValues)}</pre>
                      )}
                      {n.pausedReason && <p className="mt-1 text-xs text-amber-700">Pausado: {n.pausedReason}</p>}
                      {n.lastError && <p className="mt-1 text-xs text-red-600">Último erro: {n.lastError}</p>}
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        )}
      </div>
    );
  };

  const cardDefs = [
    { label: "Contratado (só ativos)", val: cards.contracted, sub: "contratos ativos do mês", color: "text-foreground" },
    { label: "Cobrado no Asaas", val: cards.billedAsaas, sub: "cobranças emitidas", color: "text-foreground" },
    { label: "Recebido", val: cards.received, sub: `Pix ${money(cards.receivedPix, hideValues)} · dinheiro ${money(cards.receivedCash, hideValues)}${cards.receivedOther ? ` · outros ${money(cards.receivedOther, hideValues)}` : ""}`, color: "text-green-600" },
    { label: "Em aberto", val: (cards.openOverdue ?? 0) + (cards.openUpcoming ?? 0), sub: `vencido ${money(cards.openOverdue, hideValues)} · a vencer ${money(cards.openUpcoming, hideValues)}`, color: (cards.openOverdue ?? 0) > 0 ? "text-red-600" : "text-amber-600" },
    { label: "Sem lançamento", val: cards.unlaunchedValue, sub: `${cards.unlaunchedCount ?? 0} contrato(s) ativo(s) sem cobrança`, color: "text-violet-600" },
    { label: "Inativos com cobrança aberta", val: cards.inactiveOpenValue, sub: `${cards.inactiveOpenCount ?? 0} exceção(ões), decisão humana`, color: "text-gray-600" },
  ];

  const modalTitle: Record<ModalKind, string> = {
    send: "Enviar aviso aprovado", pauseNotice: "Pausar aviso", pauseClient: "Pausar régua",
    cash: "Baixa em dinheiro", cancelEntry: "Cancelar lançamento", inactive: "Marcar como inativo", reactivate: "Reativar cliente",
    launch: "Lançar cobrança", dueDay: "Dia de vencimento", terms: "Prazo, renovação e reajuste", linkContact: "Vincular contrato ao cadastro",
  };

  return (
    <div className="space-y-5">
      {/* Banner do modo de aprovação */}
      <div className={`flex items-start gap-3 rounded-xl border px-4 py-3 ${data.autoSend ? "bg-red-50 border-red-200" : "bg-amber-50 border-amber-200"}`} role="status">
        <ShieldCheck className={`w-5 h-5 shrink-0 mt-0.5 ${data.autoSend ? "text-red-600" : "text-amber-600"}`} />
        <div className="text-sm">
          <p className={`font-semibold ${data.autoSend ? "text-red-800" : "text-amber-800"}`}>
            {data.autoSend ? "Envio automático ligado" : "Modo de aprovação: sem envio automático"}
          </p>
          <p className={data.autoSend ? "text-red-700" : "text-amber-700"}>
            {data.autoSend
              ? "Atenção: a API informou envio automático ativo. Confira antes de atualizar a fila."
              : "Nenhum aviso sai sozinho. A fila monta os avisos, você aprova e envia um a um, sempre com assinatura Financeiro e sem ativar IA ou bot."}
            {data.generatedAt ? ` Fila gerada em ${fmtDateTime(data.generatedAt)}.` : ""}
          </p>
        </div>
      </div>

      {feedback && (
        <div className={`flex items-start justify-between gap-3 rounded-xl border px-4 py-3 text-sm ${feedback.type === "ok" ? "bg-green-50 border-green-200 text-green-800" : "bg-red-50 border-red-200 text-red-800"}`} role="alert">
          <span>{feedback.msg}</span>
          <button onClick={() => setFeedback(null)} aria-label="Fechar aviso" className="shrink-0 opacity-70 hover:opacity-100"><X className="w-4 h-4" /></button>
        </div>
      )}
      {error && (
        <div className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700" role="alert">
          {error} <button onClick={reload} className="font-medium underline">Tentar novamente</button>
        </div>
      )}

      {/* Mês e ações gerais */}
      <div className="flex flex-wrap items-center gap-2">
        <div className="flex items-center gap-2">
          <button onClick={() => setMonth(prevMonth(month))} aria-label="Mês anterior" className="text-muted-foreground hover:text-foreground px-2 py-1 rounded-lg border border-border text-sm">‹</button>
          <span className="text-sm font-medium text-foreground min-w-[80px] text-center">{monthLabel(month)}</span>
          <button onClick={() => setMonth(nextMonth(month))} aria-label="Próximo mês" className="text-muted-foreground hover:text-foreground px-2 py-1 rounded-lg border border-border text-sm">›</button>
        </div>
        <div className="flex flex-wrap gap-2 ml-auto">
          <button onClick={refreshQueue} disabled={busy === "refresh"} className={btn} title="Remonta os avisos da régua do mês, sem enviar nada">
            <RefreshCw className={`w-4 h-4 ${busy === "refresh" ? "animate-spin" : ""}`} />{busy === "refresh" ? "Atualizando..." : "Atualizar fila"}
          </button>
          <button onClick={syncAsaas} disabled={busy === "sync"} className={btn} title="Puxa as cobranças do Asaas">
            <RefreshCw className={`w-4 h-4 ${busy === "sync" ? "animate-spin" : ""}`} />{busy === "sync" ? "Sincronizando..." : "Sincronizar Asaas"}
          </button>
          <button onClick={() => setShowLinks(true)} className={btn}>
            <Link2 className="w-4 h-4" />Vincular Asaas
          </button>
        </div>
      </div>

      {/* Filtros */}
      <div className="flex flex-wrap items-end gap-3">
        <div>
          <span className="text-xs text-muted-foreground block mb-1" id="scope-label">Clientes</span>
          <div className="flex rounded-lg border border-border overflow-hidden" role="group" aria-labelledby="scope-label">
            {([["active", "Ativos"], ["inactive", "Inativos"], ["all", "Todos"]] as [StatusScope, string][]).map(([v, label]) => (
              <button key={v} onClick={() => setScope(v)} aria-pressed={scope === v}
                className={`px-3 py-2 text-sm font-medium transition-colors ${scope === v ? "bg-violet-600 text-white" : "bg-background text-muted-foreground hover:text-foreground"}`}>
                {label}
              </button>
            ))}
          </div>
        </div>
        <div className="flex-1 min-w-[180px]">
          <label htmlFor="fin-search" className="text-xs text-muted-foreground block mb-1">Buscar</label>
          <div className="relative">
            <Search className="w-4 h-4 absolute left-2.5 top-1/2 -translate-y-1/2 text-muted-foreground" />
            <input id="fin-search" value={search} onChange={(e) => setSearch(e.target.value)}
              placeholder="Cliente, contato, telefone ou serviço" className={`${inputCls} w-full pl-8`} />
          </div>
        </div>
        <div>
          <label htmlFor="fin-status" className="text-xs text-muted-foreground block mb-1">Situação</label>
          <select id="fin-status" value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)} className={inputCls}>
            <option value="all">Todas</option>
            <option value="action">Precisa de ação hoje</option>
            <option value="inconsistencies">Inconsistências{inconsistencyCount > 0 ? ` (${inconsistencyCount})` : ""}</option>
            <option value="overdue">Vencido</option>
            <option value="upcoming">A vencer</option>
            <option value="unlaunched">Sem cobrança lançada</option>
            <option value="missing">Sem vínculo ou telefone</option>
            <option value="paused">Régua pausada</option>
            <option value="replied">Cliente respondeu</option>
            <option value="paid">Pago</option>
          </select>
        </div>
        <div>
          <label htmlFor="fin-service" className="text-xs text-muted-foreground block mb-1">Serviço</label>
          <select id="fin-service" value={serviceFilter} onChange={(e) => setServiceFilter(e.target.value)} className={inputCls}>
            <option value="all">Todos</option>
            {services.map(([v, label]) => <option key={v} value={v}>{label}</option>)}
          </select>
        </div>
        <div>
          <label htmlFor="fin-sort" className="text-xs text-muted-foreground block mb-1">Ordenar</label>
          <select id="fin-sort" value={sort} onChange={(e) => setSort(e.target.value)} className={inputCls}>
            <option value="urgency">Urgência</option>
            <option value="due">Vencimento</option>
            <option value="value">Maior valor</option>
            <option value="name">Nome</option>
          </select>
        </div>
      </div>

      {/* Alerta de inconsistências: some quando não há nada para revisar */}
      {inconsistencyCount > 0 && (
        <div className="flex flex-wrap items-center gap-3 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3" role="alert">
          <AlertTriangle className="w-5 h-5 shrink-0 text-rose-600" />
          <div className="flex-1 min-w-[220px] text-sm">
            <p className="font-semibold text-rose-800">
              {inconsistencyCount} inconsistência{inconsistencyCount === 1 ? "" : "s"} para revisar
              {inconsistencyClientCount > 0 && <> em {inconsistencyClientCount} cliente{inconsistencyClientCount === 1 ? "" : "s"}</>}
            </p>
            <p className="text-rose-700">Cadastro, contrato ou cobrança divergente. Revisar antes de cobrar: sem contrato ou telefone válido, a régua não entra.</p>
          </div>
          <button
            onClick={() => {
              if (statusFilter === "inconsistencies") setStatusFilter("all");
              else { setStatusFilter("inconsistencies"); setOpenSections((p) => ({ ...p, inconsistencies: true })); }
            }}
            aria-pressed={statusFilter === "inconsistencies"}
            className="text-sm font-medium px-3 py-1.5 rounded-lg bg-rose-600 hover:bg-rose-500 text-white transition-colors">
            {statusFilter === "inconsistencies" ? "Limpar filtro" : "Ver inconsistências"}
          </button>
        </div>
      )}

      {/* Cartões reconciliados */}
      <div className="grid grid-cols-2 lg:grid-cols-3 xl:grid-cols-6 gap-3">
        {cardDefs.map((c) => (
          <div key={c.label} className="bg-card rounded-xl border border-border p-3.5">
            <p className="text-xs text-muted-foreground mb-1">{c.label}</p>
            <p className={`text-lg sm:text-xl font-semibold ${c.color}`}>{money(c.val, hideValues)}</p>
            <p className="text-[11px] text-muted-foreground mt-1">{c.sub}</p>
          </div>
        ))}
      </div>

      {loading && <p className="text-sm text-muted-foreground flex items-center gap-2"><RefreshCw className="w-4 h-4 animate-spin" />Atualizando a fila...</p>}

      {data.clients.length === 0 && !loading ? (
        <div className="text-center py-16 text-muted-foreground text-sm bg-card rounded-xl border border-border">
          Nenhum cliente {scope === "active" ? "ativo" : scope === "inactive" ? "inativo" : ""} em {monthLabel(month)}.
          {scope === "active" && <> Veja a aba <button onClick={() => setScope("all")} className="text-violet-700 font-medium hover:underline">Todos</button> ou sincronize o Asaas.</>}
        </div>
      ) : (
        <>
          {SECTIONS.map((sec) => {
            const list = sortClients((data.sections[sec.key] ?? [])
              .map((k) => byKey.get(k)).filter((c): c is ClientGroup => !!c && matches(c)));
            if (isFiltering && list.length === 0) return null;
            // Inconsistências vazia some da tela, não vira seção morta.
            if (sec.key === "inconsistencies" && list.length === 0) return null;
            const open = isFiltering || (openSections[sec.key] ?? true);
            const openTotal = list.reduce((s, c) => s + (c.totals.open ?? 0), 0);
            return (
              <section key={sec.key} className="bg-card rounded-xl border border-border overflow-hidden" aria-label={sec.label}>
                <button onClick={() => setOpenSections((p) => ({ ...p, [sec.key]: !open }))}
                  aria-expanded={open}
                  className={`w-full flex flex-wrap items-center gap-x-3 gap-y-1 px-4 py-3 border-b text-left ${sec.head}`}>
                  <span className="text-sm font-semibold text-foreground">{sec.label}</span>
                  <span className={`text-[11px] font-semibold px-2 py-0.5 rounded-full ${sec.badge}`}>{list.length}</span>
                  {openTotal > 0 && <span className="text-xs text-muted-foreground">{money(openTotal, hideValues)} em aberto</span>}
                  <span className="hidden md:inline text-xs text-muted-foreground">{sec.desc}</span>
                  <span className="ml-auto">{open ? <ChevronUp className="w-4 h-4 text-muted-foreground" /> : <ChevronDown className="w-4 h-4 text-muted-foreground" />}</span>
                </button>
                {open && (list.length === 0
                  ? <p className="px-4 py-4 text-sm text-muted-foreground">Nada aqui em {monthLabel(month)}. Bom sinal.</p>
                  : <div>{list.map(renderClient)}</div>)}
              </section>
            );
          })}

          {leftover.length > 0 && (
            <section className="bg-card rounded-xl border border-border overflow-hidden" aria-label="Outros clientes">
              <div className="px-4 py-3 border-b border-border bg-muted/30 flex items-center gap-3">
                <span className="text-sm font-semibold text-foreground">Outros clientes</span>
                <span className="text-[11px] font-semibold px-2 py-0.5 rounded-full bg-muted text-muted-foreground">{leftover.length}</span>
                <span className="hidden md:inline text-xs text-muted-foreground">Sem ação prevista neste mês.</span>
              </div>
              <div>{leftover.map(renderClient)}</div>
            </section>
          )}

          {isFiltering && SECTIONS.every((sec) => (data.sections[sec.key] ?? []).every((k) => { const c = byKey.get(k); return !c || !matches(c); })) && leftover.length === 0 && (
            <div className="text-center py-12 text-muted-foreground text-sm bg-card rounded-xl border border-border">
              Nenhum cliente bate com a busca e os filtros. <button onClick={() => { setSearch(""); setStatusFilter("all"); setServiceFilter("all"); }} className="text-violet-700 font-medium hover:underline">Limpar filtros</button>
            </div>
          )}
        </>
      )}

      {/* Templates da régua */}
      <section className="bg-card rounded-xl border border-border overflow-hidden" aria-label="Templates da régua">
        <button onClick={() => setTemplatesOpen((v) => !v)} aria-expanded={templatesOpen}
          className="w-full flex flex-wrap items-center gap-x-3 gap-y-1 px-4 py-3 text-left">
          <FileText className="w-4 h-4 text-muted-foreground" />
          <span className="text-sm font-semibold text-foreground">Templates da régua</span>
          <span className="text-[11px] font-semibold px-2 py-0.5 rounded-full bg-amber-100 text-amber-700">definidos, ainda não submetidos à Meta</span>
          <span className="ml-auto">{templatesOpen ? <ChevronUp className="w-4 h-4 text-muted-foreground" /> : <ChevronDown className="w-4 h-4 text-muted-foreground" />}</span>
        </button>
        {templatesOpen && (
          <div className="border-t border-border px-4 py-3 space-y-3">
            <p className="text-xs text-muted-foreground">
              Textos definidos para a régua, ainda não submetidos nem aprovados pela Meta. Enquanto isso, o envio segue em modo de aprovação, um a um.
            </p>
            {data.templates.length === 0 && <p className="text-sm text-muted-foreground">Nenhum template definido na API ainda.</p>}
            {data.templates.map((t) => (
              <div key={t.name} className="rounded-xl border border-border px-3 py-2.5">
                <div className="flex flex-wrap items-center gap-2 text-sm">
                  <span className="font-medium text-foreground">{t.name}</span>
                  {t.stage && <span className="text-[10px] font-semibold px-1.5 py-0.5 rounded-full bg-violet-100 text-violet-700">{stageLabel(t.stage)}</span>}
                  {t.category && <span className="text-xs text-muted-foreground">{t.category}</span>}
                  {t.language && <span className="text-xs text-muted-foreground">{t.language}</span>}
                  <span className="text-[10px] font-semibold px-1.5 py-0.5 rounded-full bg-amber-100 text-amber-700">não submetido à Meta</span>
                </div>
                <pre className="mt-2 whitespace-pre-wrap break-words rounded-lg bg-muted/30 px-3 py-2 text-xs text-foreground/80 font-sans">{t.body}</pre>
                {!!t.variables?.length && <p className="mt-1 text-[11px] text-muted-foreground">Variáveis: {t.variables.join(", ")}</p>}
              </div>
            ))}
          </div>
        )}
      </section>

      {showLinks && <LinksModal onClose={() => { setShowLinks(false); reload(); }} />}

      {/* Modal de ação */}
      {modal && (
        <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/40 p-0 sm:p-4"
          onMouseDown={(e) => { if (e.target === e.currentTarget && busy !== "modal") setModal(null); }}>
          <div role="dialog" aria-modal="true" aria-label={modalTitle[modal.kind]}
            className="bg-card border border-border rounded-t-2xl sm:rounded-2xl p-5 w-full max-w-md shadow-xl max-h-[90vh] overflow-y-auto">
            <div className="flex items-start justify-between gap-3">
              <div>
                <h3 className="text-base font-semibold text-foreground">{modalTitle[modal.kind]}</h3>
                <p className="text-sm text-muted-foreground">
                  {modal.client.clientName}{modal.contract ? ` · ${modal.contract.serviceLabel || modal.contract.serviceType}` : ""}
                  {modal.client.contactName ? ` · contato ${modal.client.contactName}` : ""}
                </p>
              </div>
              <button onClick={() => setModal(null)} disabled={busy === "modal"} aria-label="Fechar" className="text-muted-foreground hover:text-foreground disabled:opacity-50"><X className="w-5 h-5" /></button>
            </div>

            <div className="space-y-3 mt-4">
              {modal.kind === "send" && modal.notice && (
                <>
                  <p className="text-sm text-muted-foreground">
                    Enviar agora para <strong className="text-foreground">{modal.notice.recipientName || modal.client.contactName || modal.client.clientName}</strong>
                    {modal.notice.phone || modal.client.phone ? <> no WhatsApp {modal.notice.phone || modal.client.phone}</> : null}?
                    A mensagem sai com assinatura Financeiro e não ativa IA, bot nem fluxo de vendas.
                  </p>
                  {modal.notice.messagePreview && (
                    <pre className="whitespace-pre-wrap break-words rounded-lg bg-muted/30 px-3 py-2 text-xs text-foreground/80 font-sans">{maskMoney(modal.notice.messagePreview, hideValues)}</pre>
                  )}
                </>
              )}
              {(modal.kind === "pauseNotice" || modal.kind === "pauseClient") && (
                <>
                  <p className="text-sm text-muted-foreground">
                    {modal.kind === "pauseNotice"
                      ? "Este aviso não será enviado enquanto estiver pausado."
                      : "Nenhum aviso novo da régua entra na fila para este cliente até você retomar. Cobranças e histórico continuam."}
                  </p>
                  <div>
                    <label htmlFor="fin-reason" className="text-xs text-muted-foreground block mb-1">Motivo (opcional)</label>
                    <input id="fin-reason" value={reason} onChange={(e) => setReason(e.target.value)}
                      placeholder="Ex: negociação aberta, troca de vencimento" className={`${inputCls} w-full`} />
                  </div>
                </>
              )}
              {modal.kind === "cancelEntry" && modal.entry && (
                <>
                  <p className="text-sm text-muted-foreground">
                    Cancelar o lançamento manual de <strong className="text-foreground">{fmt(modal.entry.value)}</strong>,
                    vencimento em {fmtDue(modal.entry.dueDate)}, sem marcar como recebido.
                    Ele sai de aberto, vencido, fila de ação e régua, e fica visível no histórico do cliente.
                  </p>
                  <div>
                    <label htmlFor="fin-cancel-reason" className="text-xs text-muted-foreground block mb-1">Motivo do cancelamento</label>
                    <input id="fin-cancel-reason" value={reason} onChange={(e) => setReason(e.target.value)}
                      placeholder="Ex: lançamento velho cancelado" className={`${inputCls} w-full`} />
                  </div>
                  <p className="text-xs text-muted-foreground">Cobrança vinculada ao Asaas não entra aqui: ela precisa ser removida no Asaas, sem notificar o cliente.</p>
                </>
              )}
              {modal.kind === "cash" && (
                <>
                  <div>
                    <label htmlFor="fin-entry" className="text-xs text-muted-foreground block mb-1">Cobrança paga em dinheiro</label>
                    <select id="fin-entry" value={entryField}
                      onChange={(e) => { setEntryField(e.target.value); const en = modal.client.entries.find((x) => x.id === e.target.value); if (en) setValueField(String(en.value)); }}
                      className={`${inputCls} w-full`}>
                      {modal.client.entries.filter(isOpenEntry).map((e) => (
                        <option key={e.id} value={e.id}>{e.description || "Mensalidade"} · vence {fmtDue(e.dueDate)} · {fmt(e.value)}</option>
                      ))}
                    </select>
                  </div>
                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <label htmlFor="fin-cash-value" className="text-xs text-muted-foreground block mb-1">Valor recebido (R$)</label>
                      <input id="fin-cash-value" type="number" step="0.01" min="0" value={valueField} onChange={(e) => setValueField(e.target.value)} className={`${inputCls} w-full`} />
                    </div>
                    <div>
                      <label htmlFor="fin-cash-date" className="text-xs text-muted-foreground block mb-1">Data do recebimento</label>
                      <input id="fin-cash-date" type="date" value={dateField} onChange={(e) => setDateField(e.target.value)} className={`${inputCls} w-full`} />
                    </div>
                  </div>
                  <p className="text-xs text-muted-foreground">Dinheiro não gera saldo no Asaas. A baixa aqui para a régua dessa cobrança e entra no recebido como dinheiro.</p>
                </>
              )}
              {modal.kind === "inactive" && (
                <>
                  <p className="text-sm text-muted-foreground">
                    Sai do contratado do mês, da fila de ação e da régua. O histórico de contratos, cobranças e avisos fica preservado e dá para reativar depois.
                    Cobrança em aberto no Asaas vira exceção para decisão humana, sem aviso automático.
                  </p>
                  <div>
                    <label htmlFor="fin-inactive-date" className="text-xs text-muted-foreground block mb-1">Data em que ficou inativo</label>
                    <input id="fin-inactive-date" type="date" value={dateField} onChange={(e) => setDateField(e.target.value)} className={`${inputCls} w-full`} />
                  </div>
                  <div>
                    <label htmlFor="fin-inactive-reason" className="text-xs text-muted-foreground block mb-1">Motivo (opcional)</label>
                    <input id="fin-inactive-reason" value={reason} onChange={(e) => setReason(e.target.value)}
                      placeholder="Ex: encerrou o contrato, pausou o negócio" className={`${inputCls} w-full`} />
                  </div>
                </>
              )}
              {modal.kind === "reactivate" && (
                <p className="text-sm text-muted-foreground">
                  Volta para o contratado, para a fila e para a régua em modo de aprovação. Nada é enviado automaticamente ao reativar.
                </p>
              )}
              {modal.kind === "dueDay" && (
                <>
                  <p className="text-sm text-muted-foreground">
                    Dia combinado de vencimento deste contrato. Em fevereiro, que não tem dia 29, 30 ou 31,
                    a cobrança cai no último dia do mês e no mês seguinte volta ao dia combinado.
                    Para valer nas próximas cobranças, ajuste também a assinatura no Asaas: a fila reflete a troca sozinha na próxima leitura.
                  </p>
                  <div>
                    <label htmlFor="fin-due-day" className="text-xs text-muted-foreground block mb-1">Dia de vencimento (1 a 31, vazio limpa)</label>
                    <input id="fin-due-day" type="number" min="1" max="31" step="1" value={valueField}
                      onChange={(e) => setValueField(e.target.value)} placeholder="Ex: 30" className={`${inputCls} w-full`} />
                  </div>
                </>
              )}
              {modal.kind === "terms" && (
                <>
                  <p className="text-sm text-muted-foreground">
                    Assinatura geralmente de 6 meses, reajuste a cada 12 meses. Informando o início,
                    a renovação e o próximo reajuste são calculados se ficarem vazios.
                    Contrato antigo sem início conhecido: deixe sem data até confirmar.
                    Nada aqui altera o valor no Asaas.
                  </p>
                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <label htmlFor="fin-terms-start" className="text-xs text-muted-foreground block mb-1">Início do contrato</label>
                      <input id="fin-terms-start" type="date" value={termsForm.startsAt} onChange={(e) => setTermsForm((f) => ({ ...f, startsAt: e.target.value }))} className={`${inputCls} w-full`} />
                    </div>
                    <div>
                      <label htmlFor="fin-terms-months" className="text-xs text-muted-foreground block mb-1">Prazo (meses)</label>
                      <input id="fin-terms-months" type="number" min="1" max="60" value={termsForm.termMonths} onChange={(e) => setTermsForm((f) => ({ ...f, termMonths: e.target.value }))} className={`${inputCls} w-full`} />
                    </div>
                    <div>
                      <label htmlFor="fin-terms-renewal" className="text-xs text-muted-foreground block mb-1">Renovação (vazio calcula)</label>
                      <input id="fin-terms-renewal" type="date" value={termsForm.renewalAt} onChange={(e) => setTermsForm((f) => ({ ...f, renewalAt: e.target.value }))} className={`${inputCls} w-full`} />
                    </div>
                    <div>
                      <label htmlFor="fin-terms-adjust" className="text-xs text-muted-foreground block mb-1">Próximo reajuste (vazio calcula)</label>
                      <input id="fin-terms-adjust" type="date" value={termsForm.nextAdjustmentAt} onChange={(e) => setTermsForm((f) => ({ ...f, nextAdjustmentAt: e.target.value }))} className={`${inputCls} w-full`} />
                    </div>
                    <div>
                      <label htmlFor="fin-terms-index" className="text-xs text-muted-foreground block mb-1">Índice</label>
                      <input id="fin-terms-index" value={termsForm.adjustmentIndex} onChange={(e) => setTermsForm((f) => ({ ...f, adjustmentIndex: e.target.value }))} className={`${inputCls} w-full`} />
                    </div>
                    <div>
                      <label htmlFor="fin-terms-floor" className="text-xs text-muted-foreground block mb-1">Piso do reajuste (%)</label>
                      <input id="fin-terms-floor" type="number" min="0" max="100" step="0.1" value={termsForm.adjustmentFloorPercent} onChange={(e) => setTermsForm((f) => ({ ...f, adjustmentFloorPercent: e.target.value }))} placeholder="Ex: 5" className={`${inputCls} w-full`} />
                    </div>
                    <div>
                      <label htmlFor="fin-terms-last" className="text-xs text-muted-foreground block mb-1">Último reajuste</label>
                      <input id="fin-terms-last" type="date" value={termsForm.lastAdjustmentAt} onChange={(e) => setTermsForm((f) => ({ ...f, lastAdjustmentAt: e.target.value }))} className={`${inputCls} w-full`} />
                    </div>
                    <div>
                      <label htmlFor="fin-terms-list" className="text-xs text-muted-foreground block mb-1">Valor de tabela (R$)</label>
                      <input id="fin-terms-list" type="number" min="0" step="0.01" value={termsForm.listValue} onChange={(e) => setTermsForm((f) => ({ ...f, listValue: e.target.value }))} className={`${inputCls} w-full`} />
                    </div>
                  </div>
                  <label className="flex items-center gap-2 text-sm text-foreground">
                    <input type="checkbox" checked={termsForm.autoRenew} onChange={(e) => setTermsForm((f) => ({ ...f, autoRenew: e.target.checked }))} />
                    Renovação automática
                  </label>
                </>
              )}
              {modal.kind === "launch" && (
                <>
                  <div>
                    <label htmlFor="fin-contract" className="text-xs text-muted-foreground block mb-1">Contrato</label>
                    <select id="fin-contract" value={contractField}
                      onChange={(e) => { setContractField(e.target.value); const ct = modal.client.contracts.find((x) => x.id === e.target.value); if (ct) setValueField(String(ct.monthlyValue)); }}
                      className={`${inputCls} w-full`}>
                      {modal.client.contracts.filter((ct) => ct.active).map((ct) => (
                        <option key={ct.id} value={ct.id}>{ct.serviceLabel || ct.serviceType} · {fmt(ct.monthlyValue)}/mês</option>
                      ))}
                    </select>
                  </div>
                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <label htmlFor="fin-launch-value" className="text-xs text-muted-foreground block mb-1">Valor (R$)</label>
                      <input id="fin-launch-value" type="number" step="0.01" min="0" value={valueField} onChange={(e) => setValueField(e.target.value)} className={`${inputCls} w-full`} />
                    </div>
                    <div>
                      <label htmlFor="fin-launch-date" className="text-xs text-muted-foreground block mb-1">Vencimento</label>
                      <input id="fin-launch-date" type="date" value={dateField} onChange={(e) => setDateField(e.target.value)} className={`${inputCls} w-full`} />
                    </div>
                  </div>
                </>
              )}
              {modal.kind === "linkContact" && (
                <>
                  <p className="text-sm text-muted-foreground">
                    Vínculo assistido: confira o par antes de confirmar. Um cadastro pode receber vários contratos,
                    como G. Redes e G. Anúncios. Nada é vinculado automaticamente,
                    nenhum valor muda e nenhuma mensagem é enviada.
                    {modal.client.linkCandidates?.length ? <> Sugestão por nome parecido: <strong className="text-foreground">{modal.client.linkCandidates[0].name}</strong> ({modal.client.linkCandidates[0].reason}).</> : null}
                  </p>
                  <div>
                    <label htmlFor="fin-link-contract" className="text-xs text-muted-foreground block mb-1">Contrato sem cadastro</label>
                    <select id="fin-link-contract" value={contractField} onChange={(e) => setContractField(e.target.value)} className={`${inputCls} w-full`}>
                      <option value="">Escolha o contrato</option>
                      {data.clients.flatMap((cl) => cl.contracts.filter((ct) => ct.active && !ct.contactId).map((ct) => (
                        <option key={ct.id} value={ct.id}>{cl.clientName} · {ct.serviceLabel || ct.serviceType} · {fmt(ct.monthlyValue)}/mês</option>
                      )))}
                    </select>
                  </div>
                  <div>
                    <label htmlFor="fin-link-contact" className="text-xs text-muted-foreground block mb-1">Cadastro ativo, com ou sem contrato</label>
                    <select id="fin-link-contact" value={contactField} onChange={(e) => setContactField(e.target.value)} className={`${inputCls} w-full`}>
                      <option value="">Escolha o cadastro</option>
                      {Array.from(new Map(data.clients.filter((cl) => cl.contactId && cl.active).map((cl) => [cl.contactId, cl])).values()).map((cl) => (
                        <option key={cl.contactId} value={cl.contactId ?? ""}>
                          {cl.clientName}{cl.contactName ? ` · ${cl.contactName}` : ""}
                          {cl.contracts.some((ct) => ct.active) ? ` · já tem ${cl.contracts.filter((ct) => ct.active).map((ct) => ct.serviceLabel || ct.serviceType).join(" + ")}` : " · sem contrato ativo"}
                        </option>
                      ))}
                    </select>
                  </div>
                </>
              )}
              {modalError && (
                <div className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700" role="alert">{modalError}</div>
              )}
            </div>

            <div className="flex gap-2 mt-5">
              <button onClick={() => setModal(null)} disabled={busy === "modal"}
                className="flex-1 py-2 text-sm rounded-lg border border-border text-muted-foreground hover:bg-muted/30 transition-colors disabled:opacity-50">
                Cancelar
              </button>
              <button onClick={submitModal} disabled={busy === "modal"}
                className={`flex-1 py-2 text-sm rounded-lg text-white font-medium transition-colors disabled:opacity-50 ${modal.kind === "send" ? "bg-green-600 hover:bg-green-500" : "bg-violet-600 hover:bg-violet-500"}`}>
                {busy === "modal" ? "Aguarde..." :
                  modal.kind === "send" ? "Enviar agora" :
                  modal.kind === "cash" ? "Confirmar baixa" :
                  modal.kind === "cancelEntry" ? "Cancelar lançamento" :
                  modal.kind === "inactive" ? "Marcar inativo" :
                  modal.kind === "reactivate" ? "Reativar" :
                  modal.kind === "launch" ? "Lançar" :
                  modal.kind === "dueDay" ? "Salvar dia" :
                  modal.kind === "terms" ? "Salvar prazo" : modal.kind === "linkContact" ? "Confirmar vínculo" : "Pausar"}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

// ─── Vínculo contrato ↔ cliente do Asaas ─────────────────────────────────────

function LinksModal({ onClose }: { onClose: () => void }) {
  const [data, setData] = useState<LinksData | null>(null);
  const [error, setError] = useState("");
  const [choice, setChoice] = useState<Record<string, string>>({});
  const [savingId, setSavingId] = useState<string | null>(null);
  const [savingAll, setSavingAll] = useState(false);

  const load = useCallback(async () => {
    setError("");
    try {
      const res = await api.get<LinksData>("/financial/asaas/vinculos");
      setData(res.data);
      setChoice(Object.fromEntries(res.data.contracts.map((c) => [c.id, c.asaasCustomerId ?? c.suggestedCustomerId ?? ""])));
    } catch (e: any) {
      setError(errMsg(e, "Erro ao carregar clientes do Asaas"));
    }
  }, []);

  useEffect(() => { load(); }, [load]);

  const save = async (contractId: string) => {
    setSavingId(contractId);
    try {
      await api.patch(`/financial/asaas/vinculos/${contractId}`, { asaasCustomerId: choice[contractId] || null });
      setData((d) => d && {
        ...d,
        contracts: d.contracts.map((c) => c.id === contractId ? { ...c, asaasCustomerId: choice[contractId] || null } : c),
      });
    } catch (e: any) {
      setError(errMsg(e, "Não foi possível salvar o vínculo"));
    } finally {
      setSavingId(null);
    }
  };

  const pending = data?.contracts.filter((c) => (choice[c.id] || null) !== c.asaasCustomerId) ?? [];

  const saveAll = async () => {
    setSavingAll(true);
    try {
      for (const c of pending) await save(c.id);
    } finally {
      setSavingAll(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4">
      <div role="dialog" aria-modal="true" aria-label="Vincular contratos ao Asaas"
        className="bg-card border border-border rounded-2xl w-full max-w-3xl max-h-[85vh] flex flex-col shadow-xl">
        <div className="flex items-start justify-between p-5 border-b border-border">
          <div>
            <h3 className="text-base font-semibold text-foreground">Vincular contratos ao Asaas</h3>
            <p className="text-sm text-muted-foreground mt-1">
              Com o vínculo, toda cobrança do cliente no Asaas entra sozinha no contrato. Cliente com Redes e Anúncios:
              vincule os dois contratos ao mesmo cliente, cada cobrança vai para o contrato de mesmo valor.
            </p>
          </div>
          <button onClick={onClose} aria-label="Fechar" className="text-muted-foreground hover:text-foreground"><X className="w-5 h-5" /></button>
        </div>

        <div className="flex-1 overflow-y-auto">
          {error ? (
            <div className="m-5 bg-red-50 border border-red-200 rounded-xl p-4 text-red-700 text-sm">{error}</div>
          ) : !data ? (
            <div className="flex items-center justify-center h-40"><LoaderOne /></div>
          ) : (
            <div className="divide-y divide-border">
              {data.contracts.map((c) => {
                const value = choice[c.id] ?? "";
                const dirty = (value || null) !== c.asaasCustomerId;
                const isSuggestion = !c.asaasCustomerId && !!value && value === c.suggestedCustomerId;
                return (
                  <div key={c.id} className="flex items-center gap-3 px-5 py-2.5">
                    <div className="flex-1 min-w-0">
                      <p className="text-sm font-medium text-foreground truncate">{c.clientName}</p>
                      <p className="text-xs text-muted-foreground">
                        {c.serviceType === "SOCIAL_MEDIA" ? "G. Redes" : c.serviceType === "PAID_TRAFFIC" ? "G. Anúncios" : c.serviceType} · {fmt(c.monthlyValue)}
                      </p>
                    </div>
                    <label className="sr-only" htmlFor={`link-${c.id}`}>Cliente do Asaas para {c.clientName}</label>
                    <select
                      id={`link-${c.id}`}
                      value={value}
                      onChange={(e) => setChoice((s) => ({ ...s, [c.id]: e.target.value }))}
                      className={`w-40 sm:w-64 px-2 py-1.5 rounded-lg border bg-background text-sm focus:outline-none focus:ring-2 focus:ring-violet-500/40 ${
                        isSuggestion ? "border-violet-400" : "border-border"
                      }`}
                    >
                      <option value="">sem vínculo</option>
                      {data.customers.map((cu) => (
                        <option key={cu.id} value={cu.id}>{cu.name}</option>
                      ))}
                    </select>
                    <div className="w-20 text-right">
                      {dirty ? (
                        <button
                          onClick={() => save(c.id)}
                          disabled={savingId === c.id || savingAll}
                          className="text-xs font-medium px-2.5 py-1.5 rounded-lg bg-violet-600 hover:bg-violet-500 text-white disabled:opacity-50"
                        >{savingId === c.id ? "..." : isSuggestion ? "Aceitar" : "Salvar"}</button>
                      ) : c.asaasCustomerId ? (
                        <span className="text-xs text-green-600 flex items-center justify-end gap-1"><CheckCircle2 className="w-3 h-3" /> ok</span>
                      ) : null}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        <div className="flex items-center justify-between gap-2 p-4 border-t border-border">
          <p className="text-xs text-muted-foreground">
            {data ? `${data.contracts.filter((c) => c.asaasCustomerId).length} de ${data.contracts.length} contratos vinculados` : ""}
          </p>
          <div className="flex gap-2">
            {pending.length > 0 && (
              <button
                onClick={saveAll}
                disabled={savingAll}
                className="py-2 px-4 text-sm rounded-lg bg-violet-600 hover:bg-violet-500 text-white font-medium disabled:opacity-50"
              >{savingAll ? "Salvando..." : `Salvar ${pending.length} alteraç${pending.length === 1 ? "ão" : "ões"}`}</button>
            )}
            <button onClick={onClose} className="py-2 px-4 text-sm rounded-lg border border-border text-muted-foreground hover:bg-muted/30">Fechar</button>
          </div>
        </div>
      </div>
    </div>
  );
}

// ─── Página ──────────────────────────────────────────────────────────────────

type Tab = "fila" | "dashboard";

export default function FinanceiroPage() {
  const [tab, setTab] = useState<Tab>("fila");
  const [hideValues, setHideValues] = useState(false);

  return (
    <div className="p-4 sm:p-6 space-y-5 max-w-6xl">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h1 className="text-xl font-semibold text-foreground">Financeiro</h1>
          <p className="text-sm text-muted-foreground">Fila de trabalho da régua de cobrança, em modo de aprovação.</p>
        </div>
        <button
          onClick={() => setHideValues((v) => !v)}
          aria-pressed={hideValues}
          className="flex items-center gap-1.5 text-xs text-muted-foreground hover:text-foreground border border-border rounded-lg px-3 py-1.5 transition-colors"
        >
          {hideValues ? <Eye className="w-3.5 h-3.5" /> : <EyeOff className="w-3.5 h-3.5" />}
          {hideValues ? "Mostrar valores" : "Ocultar valores"}
        </button>
      </div>

      <div className="flex gap-1 border-b border-border" role="tablist" aria-label="Financeiro">
        {([
          { key: "fila", label: "Fila de cobrança", icon: <Users className="w-4 h-4" /> },
          { key: "dashboard", label: "Métricas Asaas", icon: <BarChart3 className="w-4 h-4" /> },
        ] as { key: Tab; label: string; icon: React.ReactNode }[]).map((t) => (
          <button
            key={t.key}
            role="tab"
            aria-selected={tab === t.key}
            onClick={() => setTab(t.key)}
            className={`flex items-center gap-2 px-4 py-2.5 text-sm font-medium border-b-2 transition-colors -mb-px ${
              tab === t.key
                ? "border-violet-600 text-violet-600"
                : "border-transparent text-muted-foreground hover:text-foreground"
            }`}
          >
            {t.icon}{t.label}
          </button>
        ))}
      </div>

      {tab === "fila" ? <QueueTab hideValues={hideValues} /> : <DashboardTab hideValues={hideValues} />}
    </div>
  );
}
