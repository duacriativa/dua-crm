"use client";

import { useState } from "react";
import {
  X, Timer, MessageSquare, MessageCircle, FileText, ArrowRightLeft, MousePointerClick, Tag, Bell, CornerDownRight, StopCircle, Compass, MapPin, Instagram, UserRound,
  CalendarClock, CalendarCheck, CalendarHeart, CalendarPlus, Wallet, Sparkles,
} from "lucide-react";
import type { WaTemplate } from "@/components/whatsapp/templates";
import { BotReminder, BotStep, LeadOrigin, ORIGIN_LABEL, fmtDuration, templateStep } from "./bot-api";

export interface Stage { id: string; name: string; position: number }
export type StepType = BotStep["type"];

export const STEP_META: Record<StepType, { label: string; icon: (cls?: string) => JSX.Element; color: string; head: string }> = {
  wait: { label: "Aguardar tempo", icon: (c = "w-3.5 h-3.5") => <Timer className={c} />, color: "bg-gray-100 text-gray-600", head: "bg-gray-500" },
  wait_reply: { label: "Aguardar resposta", icon: (c = "w-3.5 h-3.5") => <MessageSquare className={c} />, color: "bg-orange-50 text-orange-600", head: "bg-orange-500" },
  send_template: { label: "Enviar template (WhatsApp)", icon: (c = "w-3.5 h-3.5") => <FileText className={c} />, color: "bg-blue-50 text-blue-600", head: "bg-blue-500" },
  send_text: { label: "Enviar mensagem", icon: (c = "w-3.5 h-3.5") => <MessageCircle className={c} />, color: "bg-blue-50 text-blue-600", head: "bg-blue-500" },
  send_buttons: { label: "Mensagem com botões", icon: (c = "w-3.5 h-3.5") => <MousePointerClick className={c} />, color: "bg-indigo-50 text-indigo-600", head: "bg-indigo-500" },
  move_stage: { label: "Mover no funil", icon: (c = "w-3.5 h-3.5") => <ArrowRightLeft className={c} />, color: "bg-green-50 text-green-600", head: "bg-green-600" },
  add_tag: { label: "Adicionar etiqueta", icon: (c = "w-3.5 h-3.5") => <Tag className={c} />, color: "bg-green-50 text-green-600", head: "bg-green-600" },
  notify: { label: "Avisar o time", icon: (c = "w-3.5 h-3.5") => <Bell className={c} />, color: "bg-amber-50 text-amber-700", head: "bg-amber-500" },
  check_origin: { label: "Sabemos a origem?", icon: (c = "w-3.5 h-3.5") => <Compass className={c} />, color: "bg-teal-50 text-teal-700", head: "bg-teal-600" },
  check_instagram: { label: "Já temos o @ do Instagram?", icon: (c = "w-3.5 h-3.5") => <Instagram className={c} />, color: "bg-pink-50 text-pink-600", head: "bg-pink-500" },
  check_name: { label: "Já sabemos o nome?", icon: (c = "w-3.5 h-3.5") => <UserRound className={c} />, color: "bg-violet-50 text-violet-700", head: "bg-violet-500" },
  set_origin: { label: "Gravar origem", icon: (c = "w-3.5 h-3.5") => <MapPin className={c} />, color: "bg-teal-50 text-teal-700", head: "bg-teal-600" },
  ai_on: { label: "Ligar a IA", icon: (c = "w-3.5 h-3.5") => <Sparkles className={c} />, color: "bg-fuchsia-50 text-fuchsia-700", head: "bg-fuchsia-600" },
  goto: { label: "Ir para", icon: (c = "w-3.5 h-3.5") => <CornerDownRight className={c} />, color: "bg-purple-50 text-purple-600", head: "bg-purple-500" },
  end: { label: "Encerrar o bot", icon: (c = "w-3.5 h-3.5") => <StopCircle className={c} />, color: "bg-red-50 text-red-600", head: "bg-red-500" },
  wait_meeting: { label: "Esperar o horário da reunião", icon: (c = "w-3.5 h-3.5") => <CalendarClock className={c} />, color: "bg-sky-50 text-sky-700", head: "bg-sky-600" },
  meeting_status: { label: "Reunião aconteceu?", icon: (c = "w-3.5 h-3.5") => <CalendarCheck className={c} />, color: "bg-sky-50 text-sky-700", head: "bg-sky-600" },
  wait_confirm: { label: "Esperar confirmação", icon: (c = "w-3.5 h-3.5") => <CalendarHeart className={c} />, color: "bg-sky-50 text-sky-700", head: "bg-sky-600" },
  wait_booking: { label: "Esperar agendamento", icon: (c = "w-3.5 h-3.5") => <CalendarPlus className={c} />, color: "bg-sky-50 text-sky-700", head: "bg-sky-600" },
  wait_payment: { label: "Esperar pagamento do plano", icon: (c = "w-3.5 h-3.5") => <Wallet className={c} />, color: "bg-emerald-50 text-emerald-700", head: "bg-emerald-600" },
};

export const NEW_STEP: Record<StepType, () => BotStep> = {
  wait_payment: () => ({ type: "wait_payment", timeoutSeconds: 3 * 86400, reminders: [] }),
  wait: () => ({ type: "wait", seconds: 60 }),
  wait_reply: () => ({ type: "wait_reply", timeoutSeconds: 4 * 3600 }),
  send_template: () => ({ type: "send_template", templateName: "", language: "pt_BR", params: [] }),
  send_text: () => ({ type: "send_text", text: "" }),
  send_buttons: () => ({ type: "send_buttons", text: "", buttons: [{ title: "" }, { title: "" }], timeoutSeconds: 4 * 3600 }),
  move_stage: () => ({ type: "move_stage" }),
  add_tag: () => ({ type: "add_tag", tag: "" }),
  notify: () => ({ type: "notify", to: "Daniel", text: "{{primeiro_nome}} respondeu o bot:\n{{respostas}}" }),
  check_origin: () => ({ type: "check_origin" }),
  check_instagram: () => ({ type: "check_instagram" }),
  check_name: () => ({ type: "check_name" }),
  set_origin: () => ({ type: "set_origin", origin: "ORGANIC" }),
  ai_on: () => ({ type: "ai_on" }),
  goto: () => ({ type: "goto" }),
  end: () => ({ type: "end" }),
  wait_meeting: () => ({ type: "wait_meeting", seconds: 3600, when: "before" }),
  meeting_status: () => ({ type: "meeting_status", timeoutSeconds: 24 * 3600 }),
  wait_confirm: () => ({ type: "wait_confirm", seconds: 2 * 3600 }),
  wait_booking: () => ({
    type: "wait_booking",
    timeoutSeconds: 2 * 86400,
    reminders: [{ afterSeconds: 3 * 3600, type: "send_text", text: "{{primeiro_nome}}, conseguiu escolher um horário? Se nenhum encaixar, me fala o melhor dia que eu vejo com o Daniel 😉" }],
  }),
};

export const RUN_STATUS: Record<string, { label: string; cls: string }> = {
  RUNNING: { label: "Em andamento", cls: "bg-blue-50 text-blue-700" },
  WAITING_REPLY: { label: "Aguardando resposta", cls: "bg-orange-50 text-orange-700" },
  COMPLETED: { label: "Concluído", cls: "bg-green-50 text-green-700" },
  EXPIRED: { label: "Sem resposta", cls: "bg-gray-100 text-gray-600" },
  HANDED_OFF: { label: "Assumido pelo time", cls: "bg-purple-50 text-purple-700" },
  CANCELLED: { label: "Cancelado", cls: "bg-gray-100 text-gray-600" },
  FAILED: { label: "Falhou", cls: "bg-red-50 text-red-700" },
};

export const VARS_HINT = "Use {{primeiro_nome}}, {{nome}}, {{canal_venda}} (ex.: \"pelo Instagram e WhatsApp\"), {{faturamento}}, {{origem}} ou {{respostas}}. Linha com variável vazia some da mensagem.";
export const MEETING_VARS_HINT = "Reunião: {{reuniao_data}} (ex.: \"quinta-feira, 30/10\"), {{reuniao_hora}}, {{meet}} (link do Google Meet), {{link_remarcar}} e {{link_agendamento}}. Nos avisos do time, {{telefone}} mostra o número do contato.";

export const inp = "w-full px-3 py-2 text-sm text-gray-900 bg-white placeholder:text-muted-foreground border border-gray-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-brand-200";

/** Nome curto do passo para listas e títulos. */
export function stepTitle(s: BotStep) {
  return s.name || STEP_META[s.type].label;
}

/** Texto que o cartão mostra (mensagem, template, tempo…). */
export function stepSummary(s: BotStep): string {
  const al = (a?: string, w?: boolean) => (a ? ` e depois o próximo ${w ? "dia" : "dia útil"} às ${a}` : "");
  switch (s.type) {
    case "wait": return `Esperar ${fmtDuration(s.seconds)}${al(s.alignTo, s.alignWeekends)}`;
    case "wait_reply": return `Esperar a resposta por até ${fmtDuration(s.timeoutSeconds || 7 * 86400)}${al(s.alignTo, s.alignWeekends)}`;
    case "send_text": return s.text;
    case "send_buttons": return s.text;
    case "send_template": {
      if (!s.templateName) return "Template não escolhido";
      const vals = Object.fromEntries((s.params ?? []).map((p) => [p.key, p.value]));
      return s.bodyText ? s.bodyText.replace(/\{\{\s*(\w+)\s*\}\}/g, (all, k) => vals[k] || all) : s.templateName;
    }
    case "move_stage": return s.stageName ? `Etapa: ${s.stageName}` : "Etapa não escolhida";
    case "add_tag": return s.tag ? `Etiqueta: ${s.tag}` : "Etiqueta vazia";
    case "notify": return `${s.to ? `Para ${s.to}: ` : ""}${s.text}`;
    case "check_origin": return "Anúncio, texto pronto do link ou origem já gravada no contato";
    case "check_instagram": return "Desvia quem já tem o @ gravado no contato, para não perguntar de novo";
    case "check_name": return "Nome do formulário ou já perguntado segue direto; nome do perfil do WhatsApp vai para a pergunta";
    case "set_origin": return `Origem: ${ORIGIN_LABEL[s.origin]}${s.source ? ` (${s.source})` : ""}`;
    case "ai_on": return "A IA assume a conversa e o bot sai. Se a IA não estiver no Responde sozinha, segue pela saída \"IA desligada\"";
    case "end": return "O bot termina aqui";
    case "wait_meeting": return `Até ${fmtDuration(s.seconds)} ${s.when === "before" ? "antes" : "depois"} do início da reunião`;
    case "meeting_status": return `Espera o time marcar em Agenda → Reuniões (até ${fmtDuration(s.timeoutSeconds || 24 * 3600)} depois do fim)`;
    case "wait_confirm": return `Espera a pessoa confirmar até ${fmtDuration(s.seconds)} antes da reunião`;
    case "wait_booking": {
      const n = s.reminders?.length ?? 0;
      return `Espera a pessoa agendar por até ${fmtDuration(s.timeoutSeconds || 2 * 86400)}${n ? ` (${n} lembrete${n > 1 ? "s" : ""})` : ""}`;
    }
    case "wait_payment": {
      const n = s.reminders?.length ?? 0;
      return `Espera o pagamento do plano por até ${fmtDuration(s.timeoutSeconds || 2 * 86400)}${n ? ` (${n} lembrete${n > 1 ? "s" : ""})` : ""}`;
    }
    default: return "";
  }
}

const UNITS = [{ s: 1, label: "seg" }, { s: 60, label: "min" }, { s: 3600, label: "horas" }, { s: 86400, label: "dias" }];
const bestUnit = (s: number) => [...UNITS].reverse().find((u) => s >= u.s && s % u.s === 0) ?? UNITS[0];

export function DurationInput({ seconds, onChange }: { seconds: number; onChange: (s: number) => void }) {
  const [unit, setUnit] = useState(bestUnit(seconds || 60).s);
  return (
    <div className="flex items-center gap-2">
      <input
        type="number" min={0} value={Math.round((seconds || 0) / unit)}
        onChange={(e) => onChange(Math.max(0, Number(e.target.value) || 0) * unit)}
        className="w-24 px-3 py-1.5 text-sm text-gray-900 bg-white border border-gray-200 rounded-lg"
      />
      <select value={unit} onChange={(e) => { const u = Number(e.target.value); setUnit(u); onChange(Math.round((seconds || 0) / unit) * u); }}
        className="px-2 py-1.5 text-sm text-gray-900 border border-gray-200 rounded-lg bg-white">
        {UNITS.map((u) => <option key={u.s} value={u.s}>{u.label}</option>)}
      </select>
    </div>
  );
}

/** "e depois esperar o próximo dia útil às 10:00" (vazio = sem ajuste de horário); `weekends` conta sábado e domingo. */
export function AlignInput({ value, weekends, onChange }: {
  value?: string;
  weekends?: boolean;
  onChange: (patch: { alignTo?: string; alignWeekends?: boolean }) => void;
}) {
  return (
    <div className="space-y-1">
      <label className="flex items-center gap-2 text-xs text-gray-500 flex-wrap">
        <input type="checkbox" checked={!!value} onChange={(e) => onChange(e.target.checked ? { alignTo: "10:00" } : { alignTo: undefined, alignWeekends: undefined })} />
        <span>e depois esperar o próximo {weekends ? "dia" : "dia útil"} às</span>
        <input type="time" value={value ?? "10:00"} disabled={!value} onChange={(e) => onChange({ alignTo: e.target.value || undefined })}
          className="px-2 py-1 text-sm text-gray-900 bg-white border border-gray-200 rounded-lg disabled:opacity-40" />
      </label>
      {value && (
        <label className="flex items-center gap-2 text-xs text-gray-500 pl-5">
          <input type="checkbox" checked={!!weekends} onChange={(e) => onChange({ alignWeekends: e.target.checked || undefined })} />
          <span>inclusive sábado e domingo</span>
        </label>
      )}
    </div>
  );
}

/**
 * Campos de um passo (texto, template, tempos, etapa, etiqueta, aviso).
 * Os destinos dos desvios ficam nas setas do canvas, não aqui.
 */
export function StepFields({ step, set, templates, tplError, stages, onAddButton, onRemoveButton, meeting = false }: {
  step: BotStep;
  meeting?: boolean; // bot com o gatilho "Reunião agendada" (mostra as variáveis da reunião)
  set: (patch: Partial<BotStep>) => void;
  templates: WaTemplate[];
  tplError: string;
  stages: Stage[];
  onAddButton: () => void;
  onRemoveButton: (k: number) => void;
}) {
  return (
    <div className="space-y-2">
      {step.type === "wait" && (
        <>
          <DurationInput seconds={step.seconds} onChange={(seconds) => set({ seconds })} />
          <AlignInput value={step.alignTo} weekends={step.alignWeekends} onChange={(patch) => set(patch)} />
        </>
      )}

      {step.type === "wait_reply" && (
        <>
          <div className="flex items-center gap-2 text-xs text-gray-500 flex-wrap">
            <span>Esperar até</span>
            <DurationInput seconds={step.timeoutSeconds ?? 7 * 86400} onChange={(timeoutSeconds) => set({ timeoutSeconds })} />
          </div>
          <AlignInput value={step.alignTo} weekends={step.alignWeekends} onChange={(patch) => set(patch)} />
          <label className="flex items-center gap-2 text-xs text-gray-600">
            <input type="checkbox" checked={!!step.captureInstagram} onChange={(e) => set({ captureInstagram: e.target.checked || undefined })} />
            Gravar a resposta como @ do Instagram do contato
          </label>
          <label className="flex items-center gap-2 text-xs text-gray-600">
            <input type="checkbox" checked={!!step.captureName} onChange={(e) => set({ captureName: e.target.checked || undefined })} />
            Gravar a resposta como nome do contato (como posso te chamar?)
          </label>
          <label className="flex items-center gap-2 text-xs text-gray-600">
            <input type="checkbox" checked={!!step.classifyOrigin} onChange={(e) => set({ classifyOrigin: e.target.checked || undefined })} />
            Descobrir a origem pela resposta (como conheceu a Dua)
          </label>
          {(step.buttons ?? []).map((b, k) => (
            <div key={k} className="flex items-center gap-2">
              <input
                value={b.title} maxLength={20} placeholder="Texto igual ao botão do template"
                onChange={(e) => set({ buttons: (step.buttons ?? []).map((x, m) => (m === k ? { ...x, title: e.target.value } : x)) })}
                className={inp}
              />
              <button onClick={() => onRemoveButton(k)} className="p-1 rounded hover:bg-red-50 text-red-600 dark:text-red-400 shrink-0"><X className="w-3.5 h-3.5" /></button>
            </div>
          ))}
          <button onClick={onAddButton} className="text-xs text-brand-600 font-medium">+ botão do template</button>
          <p className="text-[11px] text-muted-foreground">Se o template anterior tem botões de resposta rápida, adicione aqui com o mesmo texto para cada um ter o seu caminho.</p>
        </>
      )}

      {step.type === "send_text" && (
        <>
          <textarea rows={8} value={step.text} onChange={(e) => set({ text: e.target.value })} className={inp} />
          <p className="text-[11px] text-muted-foreground">{VARS_HINT}{meeting && ` ${MEETING_VARS_HINT}`} Texto livre só chega se o contato falou com a gente nas últimas 24h.</p>
        </>
      )}

      {step.type === "send_buttons" && (
        <>
          <textarea rows={5} value={step.text} onChange={(e) => set({ text: e.target.value })} className={inp} />
          {step.buttons.map((b, k) => (
            <div key={k} className="flex items-center gap-2">
              <input
                value={b.title} maxLength={20} placeholder={`Botão ${k + 1} (até 20 letras)`}
                onChange={(e) => set({ buttons: step.buttons.map((x, m) => (m === k ? { ...x, title: e.target.value } : x)) })}
                className={inp}
              />
              <span className="text-[11px] text-muted-foreground w-8 shrink-0 text-right">{b.title.length}/20</span>
              <button onClick={() => onRemoveButton(k)} className="p-1 rounded hover:bg-red-50 text-red-600 dark:text-red-400 shrink-0"><X className="w-3.5 h-3.5" /></button>
            </div>
          ))}
          {step.buttons.length < 3 && <button onClick={onAddButton} className="text-xs text-brand-600 font-medium">+ botão</button>}
          <div className="flex items-center gap-2 text-xs text-gray-500 flex-wrap">
            <span>Esperar a escolha até</span>
            <DurationInput seconds={step.timeoutSeconds ?? 7 * 86400} onChange={(timeoutSeconds) => set({ timeoutSeconds })} />
          </div>
          <AlignInput value={step.alignTo} weekends={step.alignWeekends} onChange={(patch) => set(patch)} />
          <p className="text-[11px] text-muted-foreground">{VARS_HINT}{meeting && ` ${MEETING_VARS_HINT}`} Só chega dentro das 24h depois da última mensagem do contato.</p>
        </>
      )}

      {step.type === "send_template" && (
        <>
          <select
            value={step.templateName}
            onChange={(e) => { const t = templates.find((x) => x.name === e.target.value); if (t) set(templateStep(t)); }}
            className={inp}
          >
            <option value="">{tplError ? `Erro ao carregar templates: ${tplError}` : "Escolha um template aprovado…"}</option>
            {step.templateName && !templates.some((t) => t.name === step.templateName) && <option value={step.templateName}>{step.templateName} (ainda não aprovado)</option>}
            {templates.map((t) => <option key={t.id} value={t.name}>{t.name} ({t.language})</option>)}
          </select>
          {step.bodyText && <p className="text-xs text-gray-600 whitespace-pre-wrap bg-gray-50 rounded-lg p-2">{step.bodyText}</p>}
          {(step.params ?? []).map((p, k) => (
            <div key={p.key} className="flex items-center gap-2">
              <span className="text-xs text-gray-500 w-16 shrink-0">{`{{${p.key}}}`}</span>
              <input
                value={p.value}
                onChange={(e) => set({ params: (step.params ?? []).map((q, m) => (m === k ? { ...q, value: e.target.value } : q)) })}
                placeholder="{{primeiro_nome}}"
                className={inp}
              />
            </div>
          ))}
          {meeting && <p className="text-[11px] text-muted-foreground">{MEETING_VARS_HINT}</p>}
        </>
      )}

      {step.type === "move_stage" && (
        <select
          value={step.stageId ?? stages.find((s) => s.name.toLowerCase() === step.stageName?.toLowerCase())?.id ?? ""}
          onChange={(e) => set({ stageId: e.target.value, stageName: stages.find((s) => s.id === e.target.value)?.name })}
          className={inp}
        >
          <option value="">{step.stageName ? `${step.stageName} (não encontrada)` : "Escolha a etapa…"}</option>
          {stages.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
        </select>
      )}

      {step.type === "add_tag" && (
        <input value={step.tag} onChange={(e) => set({ tag: e.target.value })} placeholder="ex.: marca nova" className={inp} />
      )}

      {step.type === "notify" && (
        <>
          <input value={step.to ?? ""} onChange={(e) => set({ to: e.target.value })} placeholder="Para (ex.: Daniel)" className={inp} />
          <textarea rows={5} value={step.text} onChange={(e) => set({ text: e.target.value })} className={inp} />
          <p className="text-[11px] text-muted-foreground">Vira uma nota interna na conversa e uma notificação nos aparelhos com o CRM instalado. {"{{respostas}}"} lista o que o contato escreveu.</p>
        </>
      )}

      {step.type === "check_origin" && (
        <p className="text-xs text-gray-500">
          Segue por "Sabemos a origem" quando o contato veio de anúncio de clique para WhatsApp, mandou o texto pronto de um link
          ("Vim pelo Instagram", "Vim pelo site", "Vi o anúncio", "Fui indicado") ou já tem origem gravada.
        </p>
      )}

      {step.type === "check_instagram" && (
        <p className="text-xs text-gray-500">
          Segue por "Já temos o @" quando o contato já tem Instagram gravado (formulário, agendamento ou edição manual).
        </p>
      )}

      {step.type === "check_name" && (
        <p className="text-xs text-gray-500">
          Segue por "Sabemos o nome" quando o contato veio do formulário do site ou o bot já perguntou o nome antes.
          Nome do perfil do WhatsApp não conta (costuma ser apelido, marca ou @). Enquanto o nome não for confirmado,
          as mensagens deste bot saem sem ele ("Oi, {"{{primeiro_nome}}"}!" vira "Oi!").
        </p>
      )}

      {step.type === "set_origin" && (
        <>
          <select value={step.origin} onChange={(e) => set({ origin: e.target.value as LeadOrigin })} className={inp}>
            {(Object.keys(ORIGIN_LABEL) as LeadOrigin[]).map((o) => <option key={o} value={o}>{ORIGIN_LABEL[o]}</option>)}
          </select>
          <input value={step.source ?? ""} onChange={(e) => set({ source: e.target.value })} placeholder="Fonte (opcional, ex.: instagram, google)" className={inp} />
          <p className="text-[11px] text-muted-foreground">Grava a origem no contato (relatórios). A fonte só entra se o contato ainda não tiver UTM.</p>
        </>
      )}

      {step.type === "wait_meeting" && (
        <>
          <div className="flex items-center gap-2 text-xs text-gray-500 flex-wrap">
            <span>Até</span>
            <DurationInput seconds={step.seconds} onChange={(seconds) => set({ seconds })} />
            <select value={step.when} onChange={(e) => set({ when: e.target.value as "before" | "after" })}
              className="px-2 py-1.5 text-sm text-gray-900 border border-gray-200 rounded-lg bg-white">
              <option value="before">antes</option>
              <option value="after">depois</option>
            </select>
            <span>do início da reunião</span>
          </div>
          <p className="text-[11px] text-muted-foreground">
            Se a reunião for remarcada, a espera passa a valer para o novo horário; se for cancelada, o bot para.
            Quando o horário já passou ao chegar aqui (reunião marcada em cima da hora), segue por "Horário já passou" e pula o lembrete.
          </p>
        </>
      )}

      {step.type === "wait_confirm" && (
        <>
          <div className="flex items-center gap-2 text-xs text-gray-500 flex-wrap">
            <span>Esperar a confirmação até</span>
            <DurationInput seconds={step.seconds} onChange={(seconds) => set({ seconds })} />
            <span>antes da reunião</span>
          </div>
          <p className="text-[11px] text-muted-foreground">
            Use logo depois da mensagem que pede a confirmação. Entende os botões e respostas como &quot;sim&quot;, &quot;confirmo&quot; ou &quot;preciso remarcar&quot;;
            qualquer outra mensagem continua esperando. Se ninguém confirmar no prazo, segue por &quot;Não confirmou&quot; (ligue a um aviso para o time).
          </p>
        </>
      )}

      {step.type === "meeting_status" && (
        <>
          <div className="flex items-center gap-2 text-xs text-gray-500 flex-wrap">
            <span>Esperar a marcação até</span>
            <DurationInput seconds={step.timeoutSeconds ?? 24 * 3600} onChange={(timeoutSeconds) => set({ timeoutSeconds })} />
            <span>depois do fim</span>
          </div>
          <p className="text-[11px] text-muted-foreground">
            Segue quando alguém marca a reunião como "Realizada" ou "Não compareceu" em Agenda → Reuniões (se já estiver marcada, segue na hora).
          </p>
        </>
      )}

      {step.type === "wait_booking" && (
        <>
          <div className="flex items-center gap-2 text-xs text-gray-500 flex-wrap">
            <span>Esperar a reunião ser marcada por até</span>
            <DurationInput seconds={step.timeoutSeconds ?? 2 * 86400} onChange={(timeoutSeconds) => set({ timeoutSeconds })} />
          </div>
          <p className="text-[11px] text-muted-foreground">
            Use logo depois da mensagem com o link de agendamento. Segue por &quot;Agendou&quot; assim que a pessoa marca;
            por &quot;Escreveu&quot; se ela mandar mensagem (ligue a seta para avisar o time; sem seta, continua esperando);
            e por &quot;Não agendou&quot; quando o prazo e os lembretes acabam. Lembretes não saem entre 21h e 9h.
          </p>
          <ReminderFields
            reminders={step.reminders ?? []}
            giveUpSeconds={step.giveUpSeconds}
            onChange={(patch) => set(patch)}
            templates={templates}
            tplError={tplError}
          />
        </>
      )}

      {step.type === "wait_payment" && (
        <>
          <div className="flex items-center gap-2 text-xs text-gray-500 flex-wrap">
            <span>Esperar o pagamento por até</span>
            <DurationInput seconds={step.timeoutSeconds ?? 2 * 86400} onChange={(timeoutSeconds) => set({ timeoutSeconds })} />
          </div>
          <p className="text-[11px] text-muted-foreground">
            Use logo depois da mensagem com o link do plano. Segue por &quot;Pagou&quot; assim que o Pix confirma;
            por &quot;Escreveu&quot; se a pessoa mandar mensagem (sem seta, continua esperando);
            e por &quot;Não pagou&quot; quando o prazo e os lembretes acabam. Aqui os lembretes saem a qualquer hora.
          </p>
          <ReminderFields
            reminders={step.reminders ?? []}
            giveUpSeconds={step.giveUpSeconds}
            onChange={(patch) => set(patch)}
            templates={templates}
            tplError={tplError}
          />
        </>
      )}

      {step.type === "end" && <p className="text-xs text-gray-500">O bot termina aqui.</p>}
    </div>
  );
}

const NEW_REMINDER: Record<"send_text" | "send_template", (afterSeconds: number) => BotReminder> = {
  send_text: (afterSeconds) => ({ afterSeconds, type: "send_text", text: "Oi, {{primeiro_nome}}! Conseguiu ver minha mensagem? É só me responder por aqui 😉" }),
  send_template: (afterSeconds) => ({ afterSeconds, type: "send_template", templateName: "", language: "pt_BR", params: [] }),
};

/**
 * Lembretes para quem não respondeu: valem para toda espera por resposta do bot, contados a partir
 * da pergunta. Texto só chega dentro das 24h; depois disso, só template aprovado.
 */
export function ReminderFields({ reminders, giveUpSeconds, onChange, templates, tplError }: {
  reminders: BotReminder[];
  giveUpSeconds?: number;
  onChange: (patch: { reminders?: BotReminder[]; giveUpSeconds?: number }) => void;
  templates: WaTemplate[];
  tplError: string;
}) {
  const set = (k: number, patch: Partial<BotReminder>) =>
    onChange({ reminders: reminders.map((r, m) => (m === k ? ({ ...r, ...patch } as BotReminder) : r)) });
  const add = () => {
    const last = reminders[reminders.length - 1]?.afterSeconds ?? 0;
    onChange({ reminders: [...reminders, NEW_REMINDER[last >= 20 * 3600 ? "send_template" : "send_text"](last ? last * 2 : 3 * 3600)] });
  };
  return (
    <div className="space-y-3">
      {reminders.map((r, k) => (
        <div key={k} className="border border-gray-100 rounded-lg p-2.5 space-y-2">
          <div className="flex items-center gap-2 text-xs text-gray-500 flex-wrap">
            <span className="font-semibold text-gray-700">{k + 1}º</span>
            <DurationInput seconds={r.afterSeconds} onChange={(afterSeconds) => set(k, { afterSeconds })} />
            <span>sem resposta</span>
            <button onClick={() => onChange({ reminders: reminders.filter((_, m) => m !== k) })} className="ml-auto p-1 rounded hover:bg-red-50 text-red-600 dark:text-red-400" title="Tirar lembrete">
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
          <select value={r.type} onChange={(e) => onChange({ reminders: reminders.map((x, m) => (m === k ? NEW_REMINDER[e.target.value as "send_text" | "send_template"](x.afterSeconds) : x)) })} className={inp}>
            <option value="send_text">Texto (só dentro das 24h)</option>
            <option value="send_template">Template aprovado (depois das 24h)</option>
          </select>
          <StepFields
            step={r as BotStep}
            set={(patch) => set(k, patch as Partial<BotReminder>)}
            templates={templates}
            tplError={tplError}
            stages={[]}
            onAddButton={() => {}}
            onRemoveButton={() => {}}
          />
          {r.type === "send_text" && (
            <div className="space-y-1">
              <label className="text-[11px] font-medium text-gray-500">Quando a pergunta tem botões (opcional)</label>
              <textarea
                rows={3}
                value={r.buttonsText ?? ""}
                onChange={(e) => set(k, { buttonsText: e.target.value } as Partial<BotReminder>)}
                placeholder="Ex.: Oi, {{primeiro_nome}}! Conseguiu ver minha mensagem? É só tocar numa das opções 👇"
                className={inp}
              />
              <p className="text-[11px] text-muted-foreground">Vai junto com os botões da pergunta. Em pergunta aberta (sem botões) sai o texto de cima, então não fale em &quot;tocar&quot; nele.</p>
            </div>
          )}
        </div>
      ))}
      {reminders.length < 5 && <button onClick={add} className="text-xs text-brand-600 font-medium">+ lembrete</button>}
      {reminders.length > 0 && (
        <div className="flex items-center gap-2 text-xs text-gray-500 flex-wrap">
          <span>Depois do último, esperar</span>
          <DurationInput seconds={giveUpSeconds ?? 2 * 86400} onChange={(s) => onChange({ giveUpSeconds: s })} />
          <span>e seguir pelo &quot;sem resposta&quot;</span>
        </div>
      )}
    </div>
  );
}
