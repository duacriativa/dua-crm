"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ArrowLeft, ArrowRight, Check, CheckCircle2, Loader2, Pencil, Plus, Save } from "lucide-react";
import {
  BLOCK_LABEL, BriefingAnswers, BriefingQuestion, BriefingService,
  formatAnswer, servicesFromAnswers, visibleQuestions, visibleScreens,
} from "@/lib/briefing-questions";
import { BrandSlot, Slot, emptySlot } from "../../plano-90-dias/questionario/brand-slot";

const LIME = "#B5FB3D";

interface PublicBriefing {
  status: string;
  services: BriefingService[];
  answers: BriefingAnswers;
  submittedAt: string | null;
  prefill: { name: string; brand: string; instagram: string; city: string; state: string };
}

function slotsFromAnswers(answers: BriefingAnswers, key: string): Slot[] {
  const value = answers[key];
  if (!Array.isArray(value)) return [emptySlot()];
  const slots = value.flatMap((item) => typeof item === "object" && item.handle
    ? [{ handle: item.handle, state: item.confirmed ? "confirmed" as const : "not_found" as const, profile: null }]
    : []);
  return slots.length ? slots : [emptySlot()];
}

export default function BriefingPage({ params }: { params: { token: string } }) {
  const [data, setData] = useState<PublicBriefing | null>(null);
  const [answers, setAnswers] = useState<BriefingAnswers>({});
  const [slots, setSlots] = useState<Record<string, Slot[]>>({});
  const [step, setStep] = useState(0);
  const [notFound, setNotFound] = useState(false);
  const [saving, setSaving] = useState(false);
  const [savedAt, setSavedAt] = useState("");
  const [sending, setSending] = useState(false);
  const [done, setDone] = useState(false);
  const [error, setError] = useState("");
  const loaded = useRef(false);
  const storageKey = `briefing-${params.token}`;

  useEffect(() => {
    fetch(`/api/v1/public/briefing/${encodeURIComponent(params.token)}`)
      .then((r) => (r.ok ? r.json() : Promise.reject()))
      .then((r: PublicBriefing) => {
        let local: BriefingAnswers = {};
        try { local = JSON.parse(localStorage.getItem(storageKey) ?? "{}"); } catch { local = {}; }
        const merged = { ...(r.answers ?? {}), ...local };
        if (!merged.servicos) {
          merged.servicos = r.services.map((service) => service === "SOCIAL_MEDIA" ? "Rede social" : "Tráfego pago");
        }
        setData(r);
        setAnswers(merged);
        setSlots({
          concorrentes: slotsFromAnswers(merged, "concorrentes"),
          referencias_marca: slotsFromAnswers(merged, "referencias_marca"),
          social_referencias: slotsFromAnswers(merged, "social_referencias"),
        });
        loaded.current = true;
      })
      .catch(() => setNotFound(true));
  }, [params.token, storageKey]);

  const services = useMemo(
    () => servicesFromAnswers(answers, data?.services ?? ["SOCIAL_MEDIA"]),
    [answers, data?.services],
  );
  const questions = useMemo(() => visibleQuestions(answers, services), [answers, services]);
  const screens = useMemo(() => visibleScreens(answers, services), [answers, services]);
  const review = step >= screens.length;
  const screen = screens[Math.min(step, Math.max(screens.length - 1, 0))];
  const screenOf = (key: string) => Math.max(0, screens.findIndex((item) => item.keys.includes(key)));

  const persist = useCallback(async (next: BriefingAnswers) => {
    try { localStorage.setItem(storageKey, JSON.stringify(next)); } catch { /* sem armazenamento */ }
    setSaving(true);
    try {
      const res = await fetch(`/api/v1/public/briefing/${encodeURIComponent(params.token)}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ answers: next, draft: true }),
      });
      if (res.ok) setSavedAt(new Date().toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" }));
    } catch { /* rascunho local continua salvo */ } finally {
      setSaving(false);
    }
  }, [params.token, storageKey]);

  useEffect(() => {
    if (!loaded.current || done) return;
    const timer = setTimeout(() => persist(answers), 900);
    return () => clearTimeout(timer);
  }, [answers, done, persist]);

  const setAnswer = (key: string, value: BriefingAnswers[string]) => {
    setAnswers((current) => ({ ...current, [key]: value }));
    setError("");
  };

  const setSlot = (key: string, index: number, patch: Partial<Slot>) => {
    setSlots((current) => {
      const list = [...(current[key] ?? [emptySlot()])];
      list[index] = { ...list[index], ...patch };
      const next = { ...current, [key]: list };
      setAnswers((answersNow) => ({
        ...answersNow,
        [key]: list.filter((slot) => slot.handle).map((slot) => ({ handle: slot.handle, confirmed: slot.state === "confirmed" })),
      }));
      return next;
    });
  };

  const valid = (q: BriefingQuestion) => {
    if (!q.required) return true;
    const value = answers[q.key];
    if (typeof value === "string") return value.trim().length > 1;
    if (Array.isArray(value)) return value.length > 0;
    return false;
  };

  const next = () => {
    const missing = screen?.questions.find((q) => !valid(q));
    if (missing) {
      setError(`Falta responder: ${missing.title} Se não souber, escreve o que você sabe hoje.`);
      return;
    }
    setError("");
    setStep((current) => Math.min(current + 1, screens.length));
    window.scrollTo({ top: 0, behavior: "smooth" });
  };

  const submit = async () => {
    const missing = questions.find((q) => !valid(q));
    if (missing) {
      setStep(screenOf(missing.key));
      setError("Falta responder essa pergunta antes de enviar.");
      return;
    }
    setSending(true);
    setError("");
    try {
      const res = await fetch(`/api/v1/public/briefing/${encodeURIComponent(params.token)}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ answers }),
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(body?.message || "Algo deu errado. Tente de novo.");
      try { localStorage.removeItem(storageKey); } catch { /* sem armazenamento */ }
      setDone(true);
      window.scrollTo({ top: 0, behavior: "smooth" });
    } catch (err: any) {
      setError(err.message || "Algo deu errado. Tente de novo.");
    } finally {
      setSending(false);
    }
  };

  const shell = (children: React.ReactNode) => (
    <main className="min-h-screen bg-[#f7f7f1] text-neutral-950">
      <header className="max-w-3xl mx-auto px-4 sm:px-6 pt-6">
        <div className="bg-white rounded-full border border-neutral-200 shadow-sm px-5 py-3 flex items-center justify-between gap-3">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/plano-90-dias/logo-dua-preta.png" alt="dua." className="h-7 w-auto" />
          <span className="text-sm text-neutral-500 truncate">Briefing da sua marca</span>
        </div>
      </header>
      {children}
      <footer className="text-center text-[11px] text-neutral-400 py-8 px-4">
        Dua Criativa · Marketing para marcas de moda · Fortaleza
      </footer>
    </main>
  );

  if (notFound) {
    return shell(
      <div className="max-w-md mx-auto px-4 pt-20 text-center">
        <p className="font-semibold">Link de briefing não encontrado.</p>
        <p className="text-sm text-neutral-500 mt-1">Confira o link que você recebeu ou fale com a gente pelo WhatsApp.</p>
      </div>,
    );
  }
  if (!data || !screen) {
    return shell(<div className="flex justify-center py-24"><Loader2 className="w-6 h-6 animate-spin text-neutral-400" /></div>);
  }
  if (done) {
    return shell(
      <div className="max-w-xl mx-auto px-4 pt-14">
        <div className="bg-white rounded-3xl border border-neutral-200 p-8 text-center">
          <CheckCircle2 className="w-14 h-14 mx-auto" style={{ color: "#65a30d" }} />
          <h1 className="mt-4 text-2xl font-black">Briefing recebido!</h1>
          <p className="text-sm text-neutral-500 mt-2">
            Obrigada{data.prefill.name ? `, ${data.prefill.name.split(" ")[0]}` : ""}. Agora a equipe da Dua usa suas respostas para montar a direção da marca.
          </p>
          <button onClick={() => { setDone(false); setStep(screens.length); }} className="mt-6 text-sm underline text-neutral-500">
            Corrigir alguma informação
          </button>
        </div>
      </div>,
    );
  }

  const progress = review ? 100 : Math.round((step / (screens.length + 1)) * 100);
  const inputClass = "w-full px-4 py-3.5 bg-white border border-neutral-300 rounded-xl focus:outline-none focus:ring-2 focus:ring-neutral-900/20 focus:border-neutral-900 placeholder:text-neutral-400";

  return shell(
    <div className="max-w-3xl mx-auto px-4 sm:px-6 pt-8 pb-4">
      <div className="flex items-center justify-between gap-3 text-xs text-neutral-500">
        <span>{review ? "Revisão final · 100%" : `${BLOCK_LABEL[screen.block]} · ${screen.title} · ${progress}%`}</span>
        <span className="inline-flex items-center gap-1">
          {saving ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Save className="w-3.5 h-3.5" />}
          {saving ? "Salvando rascunho" : savedAt ? `Rascunho salvo às ${savedAt}` : "Rascunho salva sozinho"}
        </span>
      </div>
      <div className="mt-2 h-2 rounded-full bg-neutral-200 overflow-hidden">
        <div className="h-full rounded-full transition-all" style={{ width: `${progress}%`, background: LIME }} />
      </div>

      {step === 0 && !review && (
        <div className="mt-8">
          <p className="inline-flex rounded-full bg-neutral-950 text-white text-[11px] font-bold tracking-wide px-3 py-1.5">ANTES DE COMEÇARMOS</p>
          <h1 className="mt-4 text-3xl sm:text-5xl font-black leading-tight">
            Vamos conhecer{data.prefill.brand ? ` a ${data.prefill.brand}` : " sua marca"} com calma.
          </h1>
          <p className="mt-3 text-neutral-600 max-w-xl">
            Pega um café, responde com o coração e sem pressa. O rascunho fica salvo neste link, então você pode parar e continuar depois.
          </p>
          {(data.prefill.instagram || data.prefill.city) && (
            <p className="mt-3 text-sm text-neutral-500">
              Já temos do seu cadastro: {[data.prefill.instagram && `@${data.prefill.instagram}`, [data.prefill.city, data.prefill.state].filter(Boolean).join(" / ")].filter(Boolean).join(" · ")}
            </p>
          )}
        </div>
      )}

      {!review ? (
        <section className="mt-8 bg-white rounded-3xl border border-neutral-200 p-5 sm:p-8">
          <h2 className="text-2xl sm:text-3xl font-black leading-tight">{screen.title}</h2>
          <p className="mt-2 text-sm text-neutral-500">{screen.hint}</p>

          <div className="mt-8 space-y-8">
            {screen.questions.map((q, questionIndex) => (
              <div key={q.key}>
                <h3 className="text-lg font-black leading-snug">{q.title}</h3>
                {q.hint && <p className="mt-1 text-sm text-neutral-500">{q.hint}</p>}
                <div className="mt-3">
                {q.kind === "text" && (
                  <input autoFocus={questionIndex === 0} className={inputClass} value={String(answers[q.key] ?? "")}
                    onChange={(e) => setAnswer(q.key, e.target.value)} />
                )}
                {q.kind === "textarea" && (
                  <textarea autoFocus={questionIndex === 0} rows={4} className={`${inputClass} resize-y`} value={String(answers[q.key] ?? "")}
                    onChange={(e) => setAnswer(q.key, e.target.value)} />
                )}
                {(q.kind === "single" || q.kind === "multi") && (
                  <div className="grid sm:grid-cols-2 gap-2">
                    {q.options?.map((option) => {
                      const value = answers[q.key];
                      const selected = q.kind === "single" ? value === option : Array.isArray(value) && value.some((item) => item === option);
                      return (
                        <button key={option} type="button"
                          onClick={() => {
                            if (q.kind === "single") return setAnswer(q.key, option);
                            const current = Array.isArray(value) ? value.filter((item): item is string => typeof item === "string") : [];
                            if (selected) return setAnswer(q.key, current.filter((item) => item !== option));
                            if (q.max && current.length >= q.max) {
                              setError(`Escolha no máximo ${q.max} opções nessa pergunta.`);
                              return;
                            }
                            const nextValue = option === "Nenhuma por enquanto" ? [option] : [...current.filter((item) => item !== "Nenhuma por enquanto"), option];
                            setAnswer(q.key, nextValue);
                          }}
                          className={`text-left rounded-xl border px-4 py-3.5 font-semibold flex items-center justify-between gap-3 ${selected ? "border-neutral-950 bg-neutral-950 text-white" : "border-neutral-300 bg-white hover:border-neutral-950"}`}>
                          <span>{option}</span>
                          {selected && <Check className="w-4 h-4 shrink-0" style={{ color: LIME }} />}
                        </button>
                      );
                    })}
                  </div>
                )}
                {q.kind === "brands" && (
                  <div className="space-y-3">
                    {(slots[q.key] ?? [emptySlot()]).map((slot, index) => (
                      <BrandSlot key={index} slot={slot} autoFocus={questionIndex === 0 && index === 0} placeholder={`marca ${index + 1}`}
                        onChange={(patch) => setSlot(q.key, index, patch)} />
                    ))}
                    {(slots[q.key]?.length ?? 1) < 5 && (
                      <button type="button"
                        onClick={() => setSlots((current) => ({ ...current, [q.key]: [...(current[q.key] ?? [emptySlot()]), emptySlot()] }))}
                        className="inline-flex items-center gap-1.5 text-sm font-semibold underline">
                        <Plus className="w-4 h-4" /> Adicionar outra marca
                      </button>
                    )}
                    <p className="text-xs text-neutral-500">Se não lembrar agora, pode continuar e a equipe revisa depois.</p>
                  </div>
                )}
              </div>

              </div>
            ))}
          </div>

          {error && <p className="mt-4 text-sm text-red-700">{error}</p>}
          <div className="mt-8 flex items-center justify-between gap-3">
            <button type="button" disabled={step === 0} onClick={() => setStep((current) => Math.max(0, current - 1))}
              className="inline-flex items-center gap-2 px-4 py-3 rounded-full border border-neutral-300 font-semibold disabled:opacity-40">
              <ArrowLeft className="w-4 h-4" /> Voltar
            </button>
            <button type="button" onClick={next}
              className="inline-flex items-center gap-2 px-6 py-3 rounded-full bg-neutral-950 text-white font-bold hover:bg-neutral-800">
              Continuar <ArrowRight className="w-4 h-4" style={{ color: LIME }} />
            </button>
          </div>
        </section>
      ) : (
        <section className="mt-8 bg-white rounded-3xl border border-neutral-200 p-5 sm:p-8">
          <h2 className="text-3xl font-black">Revisa antes de enviar</h2>
          <p className="mt-2 text-sm text-neutral-500">Você pode editar qualquer resposta. Depois do envio, o mesmo link continua servindo para corrigir.</p>
          {(["marca", "social", "trafego"] as const).map((block) => {
            const blockQuestions = questions.filter((q) => q.block === block);
            if (!blockQuestions.length) return null;
            return (
              <div key={block} className="mt-8">
                <h3 className="font-black text-lg">{BLOCK_LABEL[block]}</h3>
                <div className="mt-3 divide-y divide-neutral-200 border-y border-neutral-200">
                  {blockQuestions.map((q) => (
                    <div key={q.key} className="py-3 flex gap-3">
                      <div className="flex-1 min-w-0">
                        <p className="text-sm font-semibold">{q.title}</p>
                        <p className="text-sm text-neutral-600 whitespace-pre-wrap break-words mt-1">
                          {formatAnswer(answers[q.key]) || <span className="text-neutral-400">Sem resposta</span>}
                        </p>
                      </div>
                      <button type="button" onClick={() => setStep(screenOf(q.key))}
                        className="self-start inline-flex items-center gap-1 text-sm font-semibold underline shrink-0">
                        <Pencil className="w-3.5 h-3.5" /> Editar
                      </button>
                    </div>
                  ))}
                </div>
              </div>
            );
          })}
          {error && <p className="mt-4 text-sm text-red-700">{error}</p>}
          <div className="mt-8 flex items-center justify-between gap-3">
            <button type="button" onClick={() => setStep(Math.max(0, screens.length - 1))}
              className="inline-flex items-center gap-2 px-4 py-3 rounded-full border border-neutral-300 font-semibold">
              <ArrowLeft className="w-4 h-4" /> Voltar
            </button>
            <button type="button" disabled={sending} onClick={submit}
              className="inline-flex items-center gap-2 px-6 py-3 rounded-full bg-neutral-950 text-white font-bold disabled:opacity-60">
              {sending && <Loader2 className="w-4 h-4 animate-spin" />}
              Enviar briefing <Check className="w-4 h-4" style={{ color: LIME }} />
            </button>
          </div>
        </section>
      )}
    </div>,
  );
}
