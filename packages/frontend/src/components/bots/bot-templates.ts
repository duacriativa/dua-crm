import { authFetch } from "@/lib/auth-fetch";
import { fetchTemplates } from "@/components/whatsapp/templates";
import {
  Bot, findFollowupTemplate, findFormTemplate, formAiPreset, formBotPreset, formQualifyPreset,
  meetingRemindersPreset, planoPreset, whatsappAiPreset, whatsappQualifyPreset,
} from "@/components/bots/bot-api";

/* Modelos prontos da gaveta "Novo bot" e os gatilhos que dá para escolher ao começar do zero. */

export type BotTemplateId = "form_ai" | "whatsapp_ai" | "form" | "qualify" | "whatsapp" | "meeting" | "plano";

export const TEMPLATE_GROUPS: { title: string; items: { id: BotTemplateId; name: string; description: string; icon: string }[] }[] = [
  {
    title: "Atendimento com IA",
    items: [
      { id: "form_ai", name: "LP + IA", description: "Quem preencheu o formulário recebe o template (e o follow-up). Respondeu: a IA assume e qualifica até a reunião.", icon: "✨" },
      { id: "whatsapp_ai", name: "WhatsApp + IA", description: "Quem chama direto no WhatsApp é atendido pela IA desde a 1ª mensagem.", icon: "🤖" },
    ],
  },
  {
    title: "Qualificação",
    items: [
      { id: "qualify", name: "Qualificação do cadastro no site", description: "1ª mensagem + follow-up, entende o momento da marca e convida para a call.", icon: "🎯" },
      { id: "whatsapp", name: "Pré-qualificação do WhatsApp", description: "Para quem chama direto: descobre de onde veio, entende o momento da marca e convida para a call.", icon: "💬" },
      { id: "form", name: "Cadastro no site", description: "Só a 1ª mensagem no WhatsApp para quem preencheu o formulário.", icon: "📝" },
    ],
  },
  {
    title: "Reunião e venda",
    items: [
      { id: "meeting", name: "Lembretes da reunião", description: "Pede confirmação 24h antes, te avisa quem não confirmou, manda o Meet 1h antes e chama quem faltou.", icon: "📅" },
      { id: "plano", name: "Plano de 90 dias", description: "Card arrastado para a etapa: apresenta o plano com botões, manda o link, confere o pagamento e te avisa.", icon: "🔄" },
    ],
  },
];

export const TEMPLATE_IDS = TEMPLATE_GROUPS.flatMap((g) => g.items.map((i) => i.id));

/** Gatilhos que já disparam bots (iguais aos do backend). */
export const TRIGGER_OPTIONS = [
  { id: "LEAD_FORM_SUBMITTED", label: "Formulário do site preenchido", hint: "Quem preenche o formulário da landing page." },
  { id: "WHATSAPP_FIRST_MESSAGE", label: "Primeira mensagem no WhatsApp", hint: "Contato novo que chama direto, sem formulário." },
  { id: "MEETING_SCHEDULED", label: "Reunião agendada", hint: "Quem marca horário pelo link de agendamento." },
  { id: "LEAD_STAGE_ENTERED", label: "Card entrou na etapa do funil", hint: "Quando alguém do time arrasta o card para a etapa escolhida." },
] as const;

export const triggerLabelOf = (id: string) => TRIGGER_OPTIONS.find((t) => t.id === id)?.label ?? "";

/** Etapa "Plano 90 dias" do funil principal, se já existir (o bot já nasce ligado a ela). */
async function planoStageId(): Promise<string | undefined> {
  const res = await authFetch("/api/v1/pipelines", { headers: { Authorization: `Bearer ${localStorage.getItem("access_token") ?? ""}` } }).catch(() => null);
  const pipes: any[] = res?.ok ? await res.json() : [];
  return (pipes[0]?.stages ?? []).find((s: any) => /plano/i.test(s.name))?.id;
}

/** Bot ainda não salvo: em branco ou montado a partir de um modelo. */
export async function draftBot(template?: string | null): Promise<Bot> {
  let preset: Partial<Bot> = {};
  if (template && (TEMPLATE_IDS as string[]).includes(template)) {
    const id = template as BotTemplateId;
    const templates = id === "whatsapp" || id === "whatsapp_ai" ? [] : await fetchTemplates().catch(() => []);
    preset = id === "whatsapp" ? whatsappQualifyPreset()
      : id === "whatsapp_ai" ? whatsappAiPreset()
      : id === "form_ai" ? formAiPreset(findFormTemplate(templates), findFollowupTemplate(templates))
      : id === "meeting" ? meetingRemindersPreset(templates)
      : id === "plano" ? planoPreset(templates, await planoStageId())
      : id === "form" ? formBotPreset(findFormTemplate(templates))
      : formQualifyPreset(findFormTemplate(templates), findFollowupTemplate(templates));
  }
  const trigger = preset.trigger ?? "";
  return {
    id: "",
    name: preset.name ?? "",
    description: preset.description ?? null,
    trigger,
    triggerLabel: triggerLabelOf(trigger),
    conditions: preset.conditions ?? {},
    actions: preset.actions ?? [],
    active: false,
    createdAt: new Date().toISOString(),
    stats: { sessions: 0, active: 0, completed: 0, failed: 0, sent: 0, replied: 0, lastRunAt: null, entered30d: 0 },
  };
}
