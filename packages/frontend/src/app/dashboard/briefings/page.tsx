"use client";

import { Suspense, useCallback, useEffect, useMemo, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import {
  Check, ClipboardList, Copy, Download, ExternalLink, Link2, Loader2,
  MessageCircle, Plus, Search, User, X,
} from "lucide-react";
import api from "@/lib/api";
import {
  BLOCK_LABEL, BRIEFING_QUESTIONS, SERVICE_LABEL, formatAnswer, visibleQuestions,
  type BriefingAnswers, type BriefingBlock, type BriefingService,
} from "@/lib/briefing-questions";

interface Briefing {
  id: string; token: string; url: string; message: string; phone: string | null;
  services: BriefingService[]; answers: BriefingAnswers;
  status: "PENDING" | "COMPLETE";
  linkSentAt: string | null; submittedAt: string | null;
  createdAt: string; updatedAt: string;
  contactId: string | null; clientProfileId: string | null; contractId: string | null;
  contact: { id: string; name: string; phone: string | null; email?: string | null; instagramHandle?: string | null } | null;
  clientProfile: { id: string; name: string; brand: string | null; phone: string | null; email?: string | null; instagram?: string | null; contactId?: string | null } | null;
  contract: { id: string; clientName: string; serviceType: string } | null;
}

interface ProfileOption {
  id: string; name: string; brand: string | null; phone: string | null;
  clientStatus?: "ACTIVE" | "INACTIVE";
}

const FILTERS = [
  { key: "ALL", label: "Todos" },
  { key: "PENDING", label: "Aguardando resposta" },
  { key: "COMPLETE", label: "Respondidos" },
] as const;

const BLOCKS: BriefingBlock[] = ["marca", "social", "trafego"];
const SERVICES: BriefingService[] = ["SOCIAL_MEDIA", "PAID_TRAFFIC"];

const errMsg = (e: any) => e?.response?.data?.message ?? e?.message ?? "Algo deu errado.";
const fmtDate = (d: string | null) => (d ? new Date(d).toLocaleDateString("pt-BR") : "");
const fmtPhone = (p: string | null) => {
  const d = (p ?? "").replace(/\D/g, "").replace(/^55(?=\d{10,11}$)/, "");
  if (d.length === 11) return `(${d.slice(0, 2)}) ${d.slice(2, 7)}-${d.slice(7)}`;
  if (d.length === 10) return `(${d.slice(0, 2)}) ${d.slice(2, 6)}-${d.slice(6)}`;
  return p ?? "";
};
/** Link do WhatsApp com a mensagem pronta (sem número: o WhatsApp pergunta para quem mandar). */
const waLink = (phone: string | null, text: string) => {
  const d = (phone ?? "").replace(/\D/g, "");
  return `https://wa.me/${d.length >= 12 ? d : ""}?text=${encodeURIComponent(text)}`;
};
const norm = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
const brandOf = (b: Briefing) => b.clientProfile?.brand || b.contract?.clientName || b.clientProfile?.name || b.contact?.name || "Cliente";
const personOf = (b: Briefing) => b.clientProfile?.name || b.contact?.name || "";
const servicesOf = (b: Briefing): BriefingService[] =>
  (Array.isArray(b.services) ? b.services : []).filter((s): s is BriefingService => SERVICES.includes(s as BriefingService));

function useCopy() {
  const [copied, setCopied] = useState("");
  const copy = (key: string, text: string) => {
    navigator.clipboard.writeText(text).then(() => { setCopied(key); setTimeout(() => setCopied(""), 1800); }).catch(() => {});
  };
  return { copied, copy };
}

function Badge({ tone, children }: { tone: "green" | "slate" | "amber" | "blue"; children: React.ReactNode }) {
  const cls = {
    green: "bg-emerald-500/15 text-emerald-500 border-emerald-500/30",
    slate: "bg-slate-500/15 text-muted-foreground border-slate-500/30",
    amber: "bg-amber-500/15 text-amber-500 border-amber-500/30",
    blue: "bg-blue-500/15 text-blue-600 dark:text-blue-400 border-blue-500/30",
  }[tone];
  return <span className={`inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-semibold border ${cls}`}>{children}</span>;
}

/** Resumo em texto puro, para copiar ou baixar e colar onde a equipe trabalha. */
function summaryText(b: Briefing) {
  const answers = b.answers ?? {};
  const lines = [
    `Briefing: ${brandOf(b)}`,
    personOf(b) && personOf(b) !== brandOf(b) ? `Responsável: ${personOf(b)}` : "",
    `Serviços: ${servicesOf(b).map((s) => SERVICE_LABEL[s]).join(", ") || "Não informado"}`,
    `Situação: ${b.status === "COMPLETE" ? "Respondido" : "Aguardando resposta"}`,
    b.submittedAt ? `Respondido em: ${fmtDate(b.submittedAt)}` : `Criado em: ${fmtDate(b.createdAt)}`,
    `Link: ${b.url}`,
  ].filter(Boolean);
  for (const block of BLOCKS) {
    const qs = BRIEFING_QUESTIONS.filter((q) => q.block === block && formatAnswer(answers[q.key]).trim());
    if (!qs.length) continue;
    lines.push("", BLOCK_LABEL[block].toUpperCase(), "");
    for (const q of qs) lines.push(q.title, formatAnswer(answers[q.key]), "");
  }
  return lines.join("\n").trim() + "\n";
}

/** Tela "Briefings": gera o link, acompanha quem respondeu e mostra as respostas por bloco. */
export default function BriefingsPage() {
  return (
    <Suspense fallback={<div className="flex justify-center py-20"><Loader2 className="w-6 h-6 animate-spin text-muted-foreground" /></div>}>
      <Briefings />
    </Suspense>
  );
}

function Briefings() {
  const router = useRouter();
  const params = useSearchParams();
  const [rows, setRows] = useState<Briefing[] | null>(null);
  const [error, setError] = useState("");
  const [filter, setFilter] = useState<(typeof FILTERS)[number]["key"]>("ALL");
  const [search, setSearch] = useState("");
  const [showNew, setShowNew] = useState(false);
  const openId = params.get("id");
  const { copied, copy } = useCopy();

  const load = useCallback(() => {
    api.get("/briefings").then((r) => setRows(Array.isArray(r.data) ? r.data : [])).catch((e) => setError(errMsg(e)));
  }, []);
  useEffect(load, [load]);

  const counts = useMemo(() => {
    const r = rows ?? [];
    return {
      ALL: r.length,
      PENDING: r.filter((b) => b.status === "PENDING").length,
      COMPLETE: r.filter((b) => b.status === "COMPLETE").length,
    };
  }, [rows]);

  const visible = useMemo(() => {
    const q = norm(search.trim());
    return (rows ?? [])
      .filter((b) => filter === "ALL" || b.status === filter)
      .filter((b) => !q || norm([
        brandOf(b), personOf(b), b.phone, b.contact?.email, b.clientProfile?.email,
        b.contact?.instagramHandle, b.clientProfile?.instagram,
        servicesOf(b).map((s) => SERVICE_LABEL[s]).join(" "),
      ].filter(Boolean).join(" ")).includes(q));
  }, [rows, filter, search]);

  const selected = rows?.find((b) => b.id === openId) ?? null;
  const open = (id: string | null) => router.replace(id ? `/dashboard/briefings?id=${id}` : "/dashboard/briefings", { scroll: false });

  const markSent = (b: Briefing) => {
    api.patch(`/briefings/${b.id}`, { linkSent: true }).then(load).catch(() => {});
  };

  return (
    <div className="p-4 sm:p-6 max-w-7xl mx-auto space-y-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold flex items-center gap-2"><ClipboardList className="w-6 h-6" /> Briefings</h1>
          <p className="text-sm text-muted-foreground mt-1">Mande o link para o cliente preencher. As respostas de marca, rede social e tráfego caem aqui.</p>
        </div>
        <button onClick={() => setShowNew(true)}
          className="flex items-center gap-2 px-4 py-2.5 rounded-xl bg-primary text-primary-foreground text-sm font-semibold hover:opacity-90">
          <Plus className="w-4 h-4" /> Novo briefing
        </button>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        {FILTERS.map((f) => (
          <button key={f.key} onClick={() => setFilter(f.key)}
            className={`px-3 py-1.5 rounded-full text-sm border ${filter === f.key ? "bg-primary text-primary-foreground border-primary" : "border-border text-muted-foreground hover:text-foreground"}`}>
            {f.label} <span className="opacity-70">{counts[f.key]}</span>
          </button>
        ))}
        <div className="relative ml-auto w-full sm:w-72">
          <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
          <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Marca, nome, telefone..."
            className="w-full pl-9 pr-3 py-2 text-sm bg-muted/50 border border-border rounded-xl focus:outline-none focus:ring-2 focus:ring-primary/50" />
        </div>
      </div>

      {error && <p className="text-sm text-red-500">{error}</p>}
      {!rows && !error && <div className="flex justify-center py-20"><Loader2 className="w-6 h-6 animate-spin text-muted-foreground" /></div>}

      {rows && (
        <div className="bg-card border border-border rounded-2xl overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="text-xs text-muted-foreground border-b border-border">
                <tr>
                  <th className="text-left font-medium px-4 py-3">Marca / responsável</th>
                  <th className="text-left font-medium px-4 py-3 hidden md:table-cell">Serviços</th>
                  <th className="text-left font-medium px-4 py-3 hidden lg:table-cell">Contato</th>
                  <th className="text-left font-medium px-4 py-3">Situação</th>
                  <th className="text-right font-medium px-4 py-3">Link</th>
                </tr>
              </thead>
              <tbody>
                {visible.map((b) => (
                  <tr key={b.id} onClick={() => open(b.id)} className="border-b border-border/60 last:border-0 hover:bg-muted/40 cursor-pointer">
                    <td className="px-4 py-3">
                      <p className="font-semibold">{brandOf(b)}</p>
                      {personOf(b) && personOf(b) !== brandOf(b) && <p className="text-xs text-muted-foreground">{personOf(b)}</p>}
                    </td>
                    <td className="px-4 py-3 hidden md:table-cell">
                      <div className="flex flex-wrap gap-1">
                        {servicesOf(b).map((s) => <Badge key={s} tone="blue">{SERVICE_LABEL[s]}</Badge>)}
                      </div>
                    </td>
                    <td className="px-4 py-3 hidden lg:table-cell text-muted-foreground">{fmtPhone(b.phone) || "Não informado"}</td>
                    <td className="px-4 py-3">
                      <div className="flex flex-wrap gap-1">
                        {b.status === "COMPLETE"
                          ? <Badge tone="green">Respondido{b.submittedAt ? ` em ${fmtDate(b.submittedAt)}` : ""}</Badge>
                          : <Badge tone="amber">{b.linkSentAt ? "Link enviado" : "Aguardando resposta"}</Badge>}
                      </div>
                    </td>
                    <td className="px-4 py-3 text-right whitespace-nowrap" onClick={(e) => e.stopPropagation()}>
                      <button title="Copiar link" onClick={() => { copy(b.id, b.url); markSent(b); }}
                        className="p-2 rounded-lg hover:bg-muted text-muted-foreground hover:text-foreground">
                        {copied === b.id ? <Check className="w-4 h-4 text-emerald-500" /> : <Copy className="w-4 h-4" />}
                      </button>
                      <a title="Mandar pelo WhatsApp" href={waLink(b.phone, b.message)} target="_blank" rel="noreferrer" onClick={() => markSent(b)}
                        className="inline-flex p-2 rounded-lg hover:bg-muted text-muted-foreground hover:text-emerald-500">
                        <MessageCircle className="w-4 h-4" />
                      </a>
                      <a title="Abrir link do briefing" href={b.url} target="_blank" rel="noreferrer"
                        className="inline-flex p-2 rounded-lg hover:bg-muted text-muted-foreground hover:text-foreground">
                        <ExternalLink className="w-4 h-4" />
                      </a>
                    </td>
                  </tr>
                ))}
                {visible.length === 0 && (
                  <tr><td colSpan={5} className="px-4 py-12 text-center text-muted-foreground">
                    {rows.length === 0 ? "Nenhum briefing ainda. Crie o primeiro para mandar ao cliente." : "Nenhum briefing aqui."}
                  </td></tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {showNew && <NewBriefingModal onClose={() => setShowNew(false)} onCreated={load} />}
      {openId && (selected || rows) && (
        <BriefingDrawer key={openId} id={openId} initial={selected} onClose={() => open(null)} onSaved={load} />
      )}
    </div>
  );
}

/** Gera o link: para um cliente já cadastrado ou para um contato do CRM, com os serviços fechados. */
function NewBriefingModal({ onClose, onCreated }: { onClose: () => void; onCreated: () => void }) {
  const [mode, setMode] = useState<"profile" | "contact">("profile");
  const [services, setServices] = useState<BriefingService[]>([]);
  const [profiles, setProfiles] = useState<ProfileOption[] | null>(null);
  const [profileQ, setProfileQ] = useState("");
  const [profileId, setProfileId] = useState("");
  const [q, setQ] = useState("");
  const [found, setFound] = useState<{ id: string; name: string; phone?: string }[]>([]);
  const [contactId, setContactId] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [created, setCreated] = useState<Briefing | null>(null);
  const { copied, copy } = useCopy();

  useEffect(() => {
    api.get("/client-profiles").then((r) => setProfiles(Array.isArray(r.data) ? r.data : [])).catch((e) => setError(errMsg(e)));
  }, []);

  useEffect(() => {
    if (mode !== "contact" || q.trim().length < 2) { setFound([]); return; }
    const t = setTimeout(() => {
      api.get("/contacts", { params: { search: q.trim(), limit: 8 } }).then((r) => setFound(r.data?.contacts ?? [])).catch(() => {});
    }, 300);
    return () => clearTimeout(t);
  }, [q, mode]);

  const visibleProfiles = useMemo(() => {
    const term = norm(profileQ.trim());
    return (profiles ?? [])
      .filter((p) => !term || norm([p.brand, p.name, p.phone].filter(Boolean).join(" ")).includes(term))
      .sort((a, b) => (a.brand || a.name).localeCompare(b.brand || b.name, "pt-BR"));
  }, [profiles, profileQ]);

  const toggleService = (s: BriefingService) =>
    setServices((prev) => (prev.includes(s) ? prev.filter((x) => x !== s) : [...prev, s]));

  const chosenId = mode === "profile" ? profileId : contactId;
  const canCreate = !!chosenId && services.length > 0 && !saving;

  const create = async () => {
    if (!canCreate) return;
    setSaving(true);
    setError("");
    try {
      const body = mode === "profile" ? { clientProfileId: profileId, services } : { contactId, services };
      const r = await api.post("/briefings", body);
      setCreated(r.data);
      onCreated();
    } catch (e) {
      setError(errMsg(e));
    } finally {
      setSaving(false);
    }
  };

  const markSent = (b: Briefing) => {
    api.patch(`/briefings/${b.id}`, { linkSent: true }).then(onCreated).catch(() => {});
  };

  const inp = "w-full px-3 py-2.5 text-sm bg-muted/50 border border-border rounded-xl focus:outline-none focus:ring-2 focus:ring-primary/50";
  const rowCls = (active: boolean) =>
    `w-full text-left px-3 py-2.5 rounded-lg flex items-center gap-2 border ${active ? "border-primary bg-primary/5" : "border-transparent hover:bg-muted"}`;

  return (
    <div className="fixed inset-0 z-50 bg-black/60 flex items-center justify-center p-4" onClick={onClose}>
      <div className="bg-card border border-border rounded-2xl w-full max-w-lg p-6 space-y-4 max-h-[90vh] overflow-y-auto" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-center justify-between">
          <h2 className="text-lg font-bold flex items-center gap-2"><Link2 className="w-5 h-5" /> Novo briefing</h2>
          <button onClick={onClose} className="p-1 rounded-lg hover:bg-muted"><X className="w-5 h-5" /></button>
        </div>

        {created ? (
          <div className="space-y-4">
            <p className="text-sm text-muted-foreground">Pronto! Mande para <b className="text-foreground">{brandOf(created)}</b>:</p>
            <pre className="whitespace-pre-wrap text-sm bg-muted/50 border border-border rounded-xl p-3 font-sans">{created.message}</pre>
            <div className="flex flex-wrap gap-2">
              <a href={waLink(created.phone, created.message)} target="_blank" rel="noreferrer" onClick={() => markSent(created)}
                className="flex items-center gap-2 px-4 py-2.5 rounded-xl bg-emerald-600 text-white text-sm font-semibold hover:opacity-90">
                <MessageCircle className="w-4 h-4" /> Abrir no WhatsApp
              </a>
              <button onClick={() => { copy("msg", created.message); markSent(created); }} className="flex items-center gap-2 px-4 py-2.5 rounded-xl border border-border text-sm hover:bg-muted">
                {copied === "msg" ? <Check className="w-4 h-4 text-emerald-500" /> : <Copy className="w-4 h-4" />} Copiar mensagem
              </button>
              <button onClick={() => { copy("url", created.url); markSent(created); }} className="flex items-center gap-2 px-4 py-2.5 rounded-xl border border-border text-sm hover:bg-muted">
                {copied === "url" ? <Check className="w-4 h-4 text-emerald-500" /> : <Link2 className="w-4 h-4" />} Só o link
              </button>
              <a href={created.url} target="_blank" rel="noreferrer" className="flex items-center gap-2 px-4 py-2.5 rounded-xl border border-border text-sm hover:bg-muted">
                <ExternalLink className="w-4 h-4" /> Abrir link
              </a>
            </div>
          </div>
        ) : (
          <>
            <div>
              <p className="text-sm font-medium mb-2">Serviços fechados</p>
              <div className="flex flex-wrap gap-2">
                {SERVICES.map((s) => (
                  <label key={s} className={`flex items-center gap-2 px-3 py-2.5 rounded-xl border text-sm cursor-pointer ${services.includes(s) ? "border-primary bg-primary/5 font-semibold" : "border-border text-muted-foreground hover:text-foreground"}`}>
                    <input type="checkbox" checked={services.includes(s)} onChange={() => toggleService(s)} className="accent-primary w-4 h-4" />
                    {SERVICE_LABEL[s]}
                  </label>
                ))}
              </div>
              <p className="text-xs text-muted-foreground mt-1.5">O formulário mostra só os blocos dos serviços escolhidos. O cliente pode ajustar na primeira pergunta.</p>
            </div>

            <div className="flex gap-1 p-1 bg-muted/50 rounded-xl text-sm">
              {([["profile", "Cliente cadastrado"], ["contact", "Contato do CRM"]] as const).map(([k, l]) => (
                <button key={k} onClick={() => setMode(k)} className={`flex-1 py-2 rounded-lg ${mode === k ? "bg-card shadow font-semibold" : "text-muted-foreground"}`}>{l}</button>
              ))}
            </div>

            {mode === "profile" ? (
              <div className="space-y-2">
                <input className={inp} placeholder="Buscar cliente cadastrado" value={profileQ} onChange={(e) => setProfileQ(e.target.value)} autoFocus />
                <div className="max-h-64 overflow-y-auto space-y-1">
                  {!profiles && <div className="flex justify-center py-6"><Loader2 className="w-5 h-5 animate-spin text-muted-foreground" /></div>}
                  {profiles && visibleProfiles.map((p) => (
                    <button key={p.id} onClick={() => setProfileId(p.id)} className={rowCls(profileId === p.id)}>
                      <User className="w-4 h-4 text-muted-foreground shrink-0" />
                      <span className="flex-1 min-w-0">
                        <span className="block truncate text-sm font-medium">{p.brand || p.name}</span>
                        {p.brand && <span className="block truncate text-xs text-muted-foreground">{p.name}</span>}
                      </span>
                      {p.clientStatus === "INACTIVE" && <Badge tone="slate">Inativo</Badge>}
                      <span className="text-xs text-muted-foreground">{fmtPhone(p.phone)}</span>
                      {profileId === p.id && <Check className="w-4 h-4 text-emerald-500 shrink-0" />}
                    </button>
                  ))}
                  {profiles && visibleProfiles.length === 0 && (
                    <p className="text-sm text-muted-foreground text-center py-6">Nenhum cliente cadastrado aqui. Cadastre em Cadastros ou escolha um contato do CRM.</p>
                  )}
                </div>
              </div>
            ) : (
              <div className="space-y-2">
                <input className={inp} placeholder="Buscar contato por nome ou telefone" value={q} onChange={(e) => setQ(e.target.value)} autoFocus />
                <div className="max-h-64 overflow-y-auto space-y-1">
                  {found.map((c) => (
                    <button key={c.id} onClick={() => setContactId(c.id)} className={rowCls(contactId === c.id)}>
                      <User className="w-4 h-4 text-muted-foreground shrink-0" />
                      <span className="flex-1 min-w-0 truncate text-sm">{c.name}</span>
                      <span className="text-xs text-muted-foreground">{fmtPhone(c.phone ?? null)}</span>
                      {contactId === c.id && <Check className="w-4 h-4 text-emerald-500 shrink-0" />}
                    </button>
                  ))}
                  {q.trim().length >= 2 && found.length === 0 && (
                    <p className="text-sm text-muted-foreground text-center py-6">Nenhum contato encontrado.</p>
                  )}
                </div>
              </div>
            )}

            {error && <p className="text-sm text-red-500">{error}</p>}
            {!chosenId && <p className="text-xs text-muted-foreground">Escolha o cliente para gerar o link.</p>}
            {chosenId && services.length === 0 && <p className="text-xs text-muted-foreground">Escolha pelo menos um serviço.</p>}
            <button disabled={!canCreate} onClick={create}
              className="w-full py-2.5 rounded-xl bg-primary text-primary-foreground text-sm font-semibold disabled:opacity-60 flex items-center justify-center gap-2">
              {saving && <Loader2 className="w-4 h-4 animate-spin" />} Gerar link do briefing
            </button>
          </>
        )}
      </div>
    </div>
  );
}

/** Respostas completas por bloco, com resumo para copiar ou baixar e marcação de situação. */
function BriefingDrawer({ id, initial, onClose, onSaved }: {
  id: string; initial: Briefing | null; onClose: () => void; onSaved: () => void;
}) {
  const [b, setB] = useState<Briefing | null>(initial);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const { copied, copy } = useCopy();

  useEffect(() => {
    api.get(`/briefings/${id}`).then((r) => setB(r.data)).catch((e) => { if (!initial) setError(errMsg(e)); });
    // Busca o detalhe uma vez ao abrir, para pegar respostas novas.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id]);

  if (!b) {
    return (
      <div className="fixed inset-0 z-50 bg-black/50 flex justify-end" onClick={onClose}>
        <aside className="bg-card border-l border-border w-full max-w-xl h-full overflow-y-auto p-5" onClick={(e) => e.stopPropagation()}>
          <div className="flex items-center justify-between">
            <h2 className="text-lg font-bold">Briefing</h2>
            <button onClick={onClose} className="p-1 rounded-lg hover:bg-muted"><X className="w-5 h-5" /></button>
          </div>
          {error
            ? <p className="text-sm text-red-500 mt-6">{error}</p>
            : <div className="flex justify-center py-20"><Loader2 className="w-6 h-6 animate-spin text-muted-foreground" /></div>}
        </aside>
      </div>
    );
  }

  const answers = b.answers ?? {};
  const services = servicesOf(b);
  const visible = visibleQuestions(answers, services);
  const answeredCount = visible.filter((q) => formatAnswer(answers[q.key]).trim()).length;
  const summary = summaryText(b);

  const patch = async (body: Record<string, unknown>) => {
    setSaving(true);
    setError("");
    try {
      const r = await api.patch(`/briefings/${b.id}`, body);
      setB(r.data);
      onSaved();
    } catch (e) {
      setError(errMsg(e));
    } finally {
      setSaving(false);
    }
  };

  const download = () => {
    const slug = norm(brandOf(b)).replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "cliente";
    const url = URL.createObjectURL(new Blob([summary], { type: "text/plain;charset=utf-8" }));
    const a = document.createElement("a");
    a.href = url;
    a.download = `briefing-${slug}.txt`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/50 flex justify-end" onClick={onClose}>
      <aside className="bg-card border-l border-border w-full max-w-xl h-full overflow-y-auto" onClick={(e) => e.stopPropagation()}>
        <div className="sticky top-0 bg-card border-b border-border px-5 py-4 flex items-start gap-3 z-10">
          <div className="flex-1 min-w-0">
            <h2 className="text-lg font-bold truncate">{brandOf(b)}</h2>
            <div className="flex flex-wrap items-center gap-1.5 mt-1">
              {b.status === "COMPLETE" ? <Badge tone="green">Respondido</Badge> : <Badge tone="amber">Aguardando resposta</Badge>}
              {services.map((s) => <Badge key={s} tone="blue">{SERVICE_LABEL[s]}</Badge>)}
              <span className="text-[11px] text-muted-foreground">
                {personOf(b) && personOf(b) !== brandOf(b) ? `${personOf(b)} · ` : ""}
                {b.submittedAt ? `respondido em ${fmtDate(b.submittedAt)}` : b.linkSentAt ? `link enviado em ${fmtDate(b.linkSentAt)}` : `criado em ${fmtDate(b.createdAt)}`}
                {` · ${answeredCount} de ${visible.length} perguntas respondidas`}
              </span>
            </div>
          </div>
          <button onClick={onClose} className="p-1 rounded-lg hover:bg-muted"><X className="w-5 h-5" /></button>
        </div>

        <div className="p-5 space-y-5">
          <div className="flex flex-wrap gap-2">
            <a href={waLink(b.phone, b.message)} target="_blank" rel="noreferrer" onClick={() => patch({ linkSent: true })}
              className="flex items-center gap-1.5 px-3 py-2 rounded-lg bg-emerald-600 text-white text-sm font-semibold hover:opacity-90">
              <MessageCircle className="w-4 h-4" /> {b.status === "COMPLETE" ? "Pedir atualização" : "Mandar link"}
            </a>
            <button onClick={() => copy("msg", b.message)} className="flex items-center gap-1.5 px-3 py-2 rounded-lg border border-border text-sm hover:bg-muted">
              {copied === "msg" ? <Check className="w-4 h-4 text-emerald-500" /> : <Copy className="w-4 h-4" />} Copiar mensagem
            </button>
            <button onClick={() => copy("url", b.url)} className="flex items-center gap-1.5 px-3 py-2 rounded-lg border border-border text-sm hover:bg-muted">
              {copied === "url" ? <Check className="w-4 h-4 text-emerald-500" /> : <Link2 className="w-4 h-4" />} Copiar link
            </button>
            <a href={b.url} target="_blank" rel="noreferrer" className="flex items-center gap-1.5 px-3 py-2 rounded-lg border border-border text-sm hover:bg-muted">
              <ExternalLink className="w-4 h-4" /> Abrir link
            </a>
            {b.contactId && (
              <a href={`/dashboard/contatos/${b.contactId}`} className="flex items-center gap-1.5 px-3 py-2 rounded-lg border border-border text-sm hover:bg-muted">
                <User className="w-4 h-4" /> Contato
              </a>
            )}
            {b.clientProfileId && (
              <a href={`/dashboard/cadastros?id=${b.clientProfileId}`} className="flex items-center gap-1.5 px-3 py-2 rounded-lg border border-border text-sm hover:bg-muted">
                <ClipboardList className="w-4 h-4" /> Cadastro
              </a>
            )}
          </div>

          <div className="flex flex-wrap gap-2">
            <button onClick={() => copy("summary", summary)} className="flex items-center gap-1.5 px-3 py-2 rounded-lg border border-border text-sm hover:bg-muted">
              {copied === "summary" ? <Check className="w-4 h-4 text-emerald-500" /> : <Copy className="w-4 h-4" />} Copiar resumo
            </button>
            <button onClick={download} className="flex items-center gap-1.5 px-3 py-2 rounded-lg border border-border text-sm hover:bg-muted">
              <Download className="w-4 h-4" /> Baixar resumo em txt
            </button>
            <button disabled={saving} onClick={() => patch({ status: b.status === "COMPLETE" ? "PENDING" : "COMPLETE" })}
              className="flex items-center gap-1.5 px-3 py-2 rounded-lg border border-border text-sm hover:bg-muted disabled:opacity-60">
              {saving && <Loader2 className="w-4 h-4 animate-spin" />}
              Marcar como {b.status === "COMPLETE" ? "aguardando resposta" : "respondido"}
            </button>
          </div>

          {error && <p className="text-sm text-red-500">{error}</p>}

          {answeredCount === 0 ? (
            <p className="text-sm text-muted-foreground text-center py-10">
              O cliente ainda não respondeu. Mande o link pelo WhatsApp ou copie a mensagem pronta.
            </p>
          ) : (
            BLOCKS.map((block) => {
              const qs = BRIEFING_QUESTIONS.filter((q) => q.block === block && formatAnswer(answers[q.key]).trim());
              if (!qs.length) return null;
              return (
                <section key={block} className="space-y-3">
                  <h3 className="text-sm font-bold uppercase tracking-wide text-muted-foreground">{BLOCK_LABEL[block]}</h3>
                  <div className="space-y-3">
                    {qs.map((q) => (
                      <div key={q.key} className="bg-muted/40 border border-border rounded-xl px-4 py-3">
                        <p className="text-xs font-semibold text-muted-foreground">{q.title}</p>
                        <p className="text-sm mt-1 whitespace-pre-wrap break-words">{formatAnswer(answers[q.key])}</p>
                      </div>
                    ))}
                  </div>
                </section>
              );
            })
          )}
        </div>
      </aside>
    </div>
  );
}
