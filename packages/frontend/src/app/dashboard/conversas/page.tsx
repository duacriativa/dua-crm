"use client";
import { authFetch } from "@/lib/auth-fetch";

import { useState, useEffect, useLayoutEffect, useRef, useCallback, useMemo, useSyncExternalStore, Suspense, type ReactNode, type TouchEvent as ReactTouchEvent, type PointerEvent as ReactPointerEvent } from "react";
import { useSearchParams } from "next/navigation";

// Tela de computador (lg). O painel da conversa é montado em um layout só:
// montado nos dois (desktop + mobile escondido), os refs de rolagem apontavam
// para a cópia escondida e a conversa abria no topo em vez do fim.
const DESKTOP_QUERY = "(min-width: 1024px)";
function useIsDesktop() {
  return useSyncExternalStore(
    (cb) => { const mq = window.matchMedia(DESKTOP_QUERY); mq.addEventListener("change", cb); return () => mq.removeEventListener("change", cb); },
    () => window.matchMedia(DESKTOP_QUERY).matches,
    () => false,
  );
}

// Converte *negrito* do WhatsApp em <strong>
function formatWhatsApp(text?: string | null) {
  if (!text) return text;
  return text.split(/(\*[^*\n]+\*)/g).map((part, i) =>
    /^\*[^*\n]+\*$/.test(part) ? <strong key={i}>{part.slice(1, -1)}</strong> : part
  );
}
// Erros de entrega da Meta (WhatsApp Cloud API): rótulo curto no balão + explicação ao passar o mouse/tocar
const META_ERRORS: Record<string, { label: string; detail: string }> = {
  "131047": { label: "fora das 24h", detail: "O contato não falou com você nas últimas 24h. A Meta só permite enviar por template." },
  "470": { label: "fora das 24h", detail: "O contato não falou com você nas últimas 24h. A Meta só permite enviar por template." },
  "130472": { label: "bloqueado pela Meta", detail: "O número faz parte de um experimento da Meta que não recebe templates de marketing. Use outro canal (ex.: Instagram) ou espere o contato responder." },
  "131049": { label: "limite de marketing", detail: "A Meta segurou a mensagem para não saturar o contato com marketing. Tente mais tarde ou espere ele responder." },
  "131050": { label: "contato bloqueou marketing", detail: "O contato pediu para não receber mensagens de marketing da sua empresa." },
  "131026": { label: "número sem WhatsApp", detail: "Não foi possível entregar: o número pode não ter WhatsApp, estar com o app desatualizado ou ter bloqueado sua empresa." },
  "133010": { label: "número sem WhatsApp", detail: "O número não está registrado no WhatsApp." },
  "131056": { label: "muitas mensagens", detail: "Muitas mensagens para o mesmo contato em pouco tempo. Aguarde alguns minutos." },
  "131048": { label: "limite de spam", detail: "A Meta limitou os envios porque muitas mensagens foram bloqueadas ou denunciadas." },
  "130429": { label: "limite de envio", detail: "Limite de mensagens por segundo da conta atingido. Tente de novo em instantes." },
  "132000": { label: "erro no template", detail: "O número de variáveis enviadas não bate com o template aprovado." },
  "132001": { label: "template não existe", detail: "O template não existe ou não está aprovado nesse idioma." },
  "132005": { label: "template longo demais", detail: "O texto do template com as variáveis ficou longo demais." },
  "132007": { label: "template fora da política", detail: "O conteúdo do template viola a política da Meta." },
  "132015": { label: "template pausado", detail: "A Meta pausou o template por baixa qualidade." },
  "132016": { label: "template desativado", detail: "A Meta desativou o template por baixa qualidade." },
  "131008": { label: "faltou informação", detail: "Faltou um parâmetro obrigatório na mensagem." },
  "131009": { label: "dado inválido", detail: "Algum parâmetro da mensagem é inválido." },
  "131051": { label: "tipo não suportado", detail: "Esse tipo de mensagem não é suportado pelo WhatsApp." },
  "131053": { label: "erro na mídia", detail: "Não foi possível enviar a mídia (formato ou tamanho não aceito)." },
  "131042": { label: "problema de pagamento", detail: "Há uma pendência de pagamento na conta do WhatsApp Business." },
  "131031": { label: "conta bloqueada", detail: "A conta do WhatsApp Business está bloqueada pela Meta." },
  "368": { label: "conta restrita", detail: "A conta foi temporariamente restrita por violação de política." },
  "131000": { label: "erro da Meta", detail: "Erro desconhecido na Meta. Tente enviar de novo." },
};

function deliveryError(code: string, message?: string) {
  const known = META_ERRORS[code];
  if (known) return { label: `Não entregue · ${known.label}`, title: `Não entregue: ${known.detail} (erro ${code})` };
  return { label: "Não entregue", title: message ? `Não entregue: ${message}` : `Não entregue (erro ${code})` };
}

import {
  Search, Send, Phone, MoreVertical, Clock, CheckCheck, Check,
  Smile, Paperclip, MessageCircle, Instagram, Circle,
  ArrowLeft, RefreshCw, Plus, X, Trash2, AlertCircle, Sparkles, FileText, StickyNote,
  Mail, BadgeCheck, Megaphone, EyeOff, RotateCcw, Mic, Square,
  PanelRightClose, PanelRightOpen, ListFilter, ChevronDown, ChevronRight, ChevronLeft, ArrowDownUp, Layers, PenLine,
} from "lucide-react";
import Link from "next/link";
import { SendTemplateModal } from "@/components/whatsapp/templates";
import { ContactFunnel } from "@/components/conversations/contact-funnel";
import { playDing, soundEnabled, unlockAudio } from "@/lib/ding";

const API_URL = "";

type Channel = "WHATSAPP" | "INSTAGRAM" | "WEBCHAT";
type ConversationStatus = "OPEN" | "IN_PROGRESS" | "RESOLVED" | "ARCHIVED";
type MobileView = "list" | "chat" | "info";

interface Contact {
  id: string; name: string; phone?: string; email?: string; instagramHandle?: string | null;
  tags?: string[]; segment?: string;
}
interface Message {
  id: string; externalId?: string | null; content: string; direction: "INBOUND" | "OUTBOUND";
  type: string; sentAt: string; mediaUrl?: string | null; transcription?: string | null;
  quotedContent?: string | null; quotedExternalId?: string | null; quotedType?: string | null;
  deliveredAt?: string | null; readAt?: string | null; errorCode?: string | null; errorMessage?: string; quotedFromMe?: boolean;
  senderName?: string | null;
}
// IA respondendo sozinha nesta conversa (GET /ai-agent/conversations/:id)
interface AiState { active: boolean; replies: number; stopReason: string | null }
// Nota interna da linha do tempo (fica no contato, não vai para o WhatsApp)
interface Activity {
  id: string; type: "NOTE"; content: string; conversationId?: string | null;
  authorName?: string | null; recipientName?: string | null; author?: { name: string } | null; createdAt: string;
}
type TimelineItem = { kind: "msg"; at: string; msg: Message } | { kind: "note"; at: string; note: Activity };
// Ficha completa do contato (GET /contacts/:id) para a lateral
interface ContactDetails {
  id: string; type: "LEAD" | "CLIENT"; clientSince?: string | null; tags: string[];
  email?: string | null; instagramHandle?: string | null;
  monthlyRevenue?: string | null; saleModel?: string | null;
  utmSource?: string | null; utmMedium?: string | null; utmCampaign?: string | null;
  adHeadline?: string | null; adSourceUrl?: string | null;
  contracts?: { id: string; clientName: string; serviceType: string; monthlyValue: number }[];
}
const SERVICE_LABEL: Record<string, string> = {
  SOCIAL_MEDIA: "Social media", PAID_TRAFFIC: "Tráfego pago", CRM_SETUP: "CRM", CONSULTING: "Consultoria", OTHER: "Outro",
};
// Player de áudio no estilo do WhatsApp: play/pause, barra de progresso e velocidade
function AudioPlayer({ src, isOut }: { src: string; isOut: boolean }) {
  const ref = useRef<HTMLAudioElement>(null);
  const [playing, setPlaying] = useState(false);
  const [time, setTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [rate, setRate] = useState(1);
  const fmt = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, "0")}`;
  const toggle = () => { const a = ref.current; if (!a) return; if (a.paused) a.play(); else a.pause(); };
  const cycleRate = () => {
    const next = rate === 1 ? 1.5 : rate === 1.5 ? 2 : 1;
    setRate(next);
    if (ref.current) ref.current.playbackRate = next;
  };
  return (
    <div className={`flex items-center gap-2 w-60 ${isOut ? "text-white" : "text-gray-600"}`}>
      <audio ref={ref} src={src} preload="metadata"
        onPlay={() => setPlaying(true)} onPause={() => setPlaying(false)} onEnded={() => { setPlaying(false); setTime(0); }}
        onTimeUpdate={(e) => setTime(e.currentTarget.currentTime)}
        // webm gravado no navegador vem com duração Infinity até ser lido inteiro
        onLoadedMetadata={(e) => { const d = e.currentTarget.duration; if (Number.isFinite(d)) setDuration(d); }}
        onDurationChange={(e) => { const d = e.currentTarget.duration; if (Number.isFinite(d)) setDuration(d); }} />
      <button type="button" onClick={toggle} title={playing ? "Pausar" : "Ouvir"}
        className={`w-8 h-8 shrink-0 rounded-full flex items-center justify-center ${isOut ? "bg-white/20 hover:bg-white/30" : "bg-brand-50 text-brand-600 hover:bg-brand-100"}`}>
        {playing ? <Square className="w-3 h-3 fill-current" /> : <svg className="w-3.5 h-3.5 ml-0.5" viewBox="0 0 24 24" fill="currentColor"><path d="M6 4l14 8-14 8z" /></svg>}
      </button>
      <input type="range" min={0} max={duration || 1} step={0.1} value={Math.min(time, duration || 1)}
        onChange={(e) => { const a = ref.current; if (a) a.currentTime = Number(e.target.value); }}
        className={`flex-1 h-1 cursor-pointer ${isOut ? "accent-white" : "accent-brand-600"}`} />
      <span className="text-[10px] tabular-nums w-8 text-right">{fmt(playing || time ? time : duration)}</span>
      <button type="button" onClick={cycleRate} title="Velocidade"
        className={`text-[10px] font-bold px-1.5 py-0.5 rounded-full ${isOut ? "bg-white/20" : "bg-gray-100"}`}>{rate}x</button>
    </div>
  );
}
// "@lsfbrand_", "lsfbrand_" ou a URL do perfil → "lsfbrand_"
function igHandle(raw: string) {
  return raw.trim().replace(/^https?:\/\/(www\.)?instagram\.com\//i, "").replace(/^@/, "").replace(/[/?#].*$/, "");
}
interface Conversation {
  id: string; channel: Channel; status: ConversationStatus;
  externalId: string; createdAt: string; updatedAt: string;
  contact: Contact; lastMessage?: string; unreadCount?: number; profilePicUrl?: string | null;
  /** Desde quando o cliente espera resposta (null = a última mensagem é nossa) */
  waitingSince?: string | null;
}

// ── helpers ──────────────────────────────────────────────────────────────────
function getToken() {
  return typeof window !== "undefined" ? localStorage.getItem("access_token") : "";
}
function authHeaders() {
  return { "Content-Type": "application/json", Authorization: `Bearer ${getToken()}` };
}
// Etiquetas de urgência: cliente esperando resposta há 15 min ("Atenção") ou 1 h ("Atrasado")
const URGENT_ATTENTION_MIN = 15;
const URGENT_LATE_MIN = 60;
function urgency(conv: Conversation) {
  if (!conv.waitingSince || conv.status === "RESOLVED" || conv.status === "ARCHIVED" || conv.externalId?.endsWith("@g.us")) return null;
  const min = (Date.now() - new Date(conv.waitingSince).getTime()) / 60000;
  if (min >= URGENT_LATE_MIN) return { label: "Atrasado", cls: "bg-red-100 text-red-700 dark:bg-red-500/15 dark:text-red-400", min };
  if (min >= URGENT_ATTENTION_MIN) return { label: "Atenção", cls: "bg-amber-100 text-amber-700 dark:bg-amber-500/15 dark:text-amber-400", min };
  return null;
}
function waitLabel(min: number) {
  if (min < 60) return `${Math.floor(min)}min`;
  if (min < 1440) return `${Math.floor(min / 60)}h`;
  return `${Math.floor(min / 1440)}d`;
}
function timeAgo(dateStr: string) {
  const diff = (Date.now() - new Date(dateStr).getTime()) / 1000;
  if (diff < 60) return "agora";
  if (diff < 3600) return `${Math.floor(diff / 60)}min`;
  if (diff < 86400) return `${Math.floor(diff / 3600)}h`;
  return new Date(dateStr).toLocaleDateString("pt-BR", { day: "2-digit", month: "2-digit" });
}
// Separador de dia da linha do tempo: "Hoje", "Ontem" ou "20 de outubro"
function dayLabel(dateStr: string) {
  const d = new Date(dateStr);
  const today = new Date();
  const yesterday = new Date(); yesterday.setDate(today.getDate() - 1);
  if (d.toDateString() === today.toDateString()) return "Hoje";
  if (d.toDateString() === yesterday.toDateString()) return "Ontem";
  return d.toLocaleDateString("pt-BR", d.getFullYear() === today.getFullYear()
    ? { day: "2-digit", month: "long" } : { day: "2-digit", month: "long", year: "numeric" });
}
function channelIcon(channel: Channel) {
  if (channel === "WHATSAPP") return <MessageCircle className="w-3.5 h-3.5 text-green-500" />;
  if (channel === "INSTAGRAM") return <Instagram className="w-3.5 h-3.5 text-pink-500" />;
  return <Circle className="w-3.5 h-3.5 text-muted-foreground" />;
}
// Aberta: precisa de resposta nossa · Aguardando: esperando pagamento/retorno ·
// Concluída: assunto encerrado · Ignorada: spam/grupo, some da lista.
// Aguardando e Concluída voltam para Aberta quando o cliente escreve.
const STATUS_META: Record<ConversationStatus, { label: string; action: string; dot: string; badge: string; item: string }> = {
  OPEN: { label: "Aberta", action: "Reabrir", dot: "bg-green-500", badge: "bg-green-100 text-green-700", item: "text-blue-700 hover:bg-blue-50" },
  IN_PROGRESS: { label: "Aguardando", action: "Aguardando", dot: "bg-yellow-400", badge: "bg-yellow-100 text-yellow-700", item: "text-yellow-700 hover:bg-yellow-50" },
  RESOLVED: { label: "Concluída", action: "Concluir", dot: "bg-gray-400", badge: "bg-gray-100 text-gray-500", item: "text-green-700 hover:bg-green-50" },
  ARCHIVED: { label: "Ignorada", action: "Ignorar", dot: "bg-gray-300", badge: "bg-gray-100 text-muted-foreground", item: "text-gray-600 hover:bg-gray-50" },
};
const STATUS_ICON: Record<ConversationStatus, typeof Clock> = { OPEN: RotateCcw, IN_PROGRESS: Clock, RESOLVED: CheckCheck, ARCHIVED: EyeOff };
// Abas em cima da lista. UNREAD não é status: vira ?unread=1. Ignoradas fica na setinha ao lado.
const tabs: { label: string; value: string }[] = [
  { label: "Todas", value: "ALL" },
  { label: "Não lidas", value: "UNREAD" },
  { label: "Esperando", value: "WAITING" },
  { label: "Abertas", value: "OPEN" },
  { label: "Aguardando", value: "IN_PROGRESS" },
  { label: "Concluídas", value: "RESOLVED" },
];
type ChannelFilter = "" | "WHATSAPP" | "INSTAGRAM";
type SortOrder = "recent" | "oldest";
const CHANNEL_OPTIONS: { value: ChannelFilter; label: string }[] = [
  { value: "", label: "Todos os canais" },
  { value: "WHATSAPP", label: "WhatsApp" },
  { value: "INSTAGRAM", label: "Instagram" },
];
const SORT_OPTIONS: { value: SortOrder; label: string }[] = [
  { value: "recent", label: "Mais recentes" },
  { value: "oldest", label: "Mais antigas" },
];
// Selo redondo do canal no canto da foto (verde WhatsApp, colorido Instagram)
function ChannelBadge({ channel, size = "sm" }: { channel: Channel; size?: "sm" | "md" }) {
  const box = size === "md" ? "w-7 h-7" : "w-[18px] h-[18px]";
  const icon = size === "md" ? "w-4 h-4" : "w-2.5 h-2.5";
  if (channel === "INSTAGRAM")
    return <span className={`${box} rounded-full flex items-center justify-center text-white bg-gradient-to-tr from-amber-400 via-pink-500 to-purple-600`}><Instagram className={icon} /></span>;
  if (channel === "WHATSAPP")
    return <span className={`${box} rounded-full flex items-center justify-center text-white bg-green-500`}><MessageCircle className={icon} /></span>;
  return <span className={`${box} rounded-full flex items-center justify-center text-white bg-gray-400`}><Circle className={icon} /></span>;
}

const QUOTED_LABEL: Record<string, string> = { IMAGE: "📷 Imagem", VIDEO: "🎥 Vídeo", AUDIO: "🎵 Áudio", DOCUMENT: "📄 Documento" };

function ConversasInner() {
  const searchParams = useSearchParams();
  const phoneParam = searchParams.get("phone");
  const convParam = searchParams.get("conv");
  // Vindo do Financeiro: ?signature=Financeiro&financeiro=1 seleciona a assinatura
  // Financeiro (sem apagar as outras) e marca a conversa como cobrança, IA desligada.
  const signatureParam = searchParams.get("signature");
  const financeiroMode = searchParams.get("financeiro") === "1" || signatureParam === "Financeiro";

  const [activeTab, setActiveTab] = useState("ALL");
  const [search, setSearch] = useState("");
  const [channelFilter, setChannelFilter] = useState<ChannelFilter>("");
  const [sortOrder, setSortOrder] = useState<SortOrder>("recent");
  const [unreadTotal, setUnreadTotal] = useState(0);
  const [filterMenu, setFilterMenu] = useState<null | "root" | "sort" | "channel">(null);
  const [moreTabsOpen, setMoreTabsOpen] = useState(false);
  // Painel da direita (dados do contato) aberto ou recolhido; fica salvo neste navegador
  const [infoOpen, setInfoOpen] = useState(true);
  useEffect(() => { try { setInfoOpen(localStorage.getItem("dua-conversas-painel") !== "0"); } catch {} }, []);
  const toggleInfo = () => setInfoOpen((v) => {
    try { localStorage.setItem("dua-conversas-painel", v ? "0" : "1"); } catch {}
    return !v;
  });
  const [conversations, setConversations] = useState<Conversation[]>([]);
  const [loading, setLoading] = useState(true);
  const [selected, setSelected] = useState<Conversation | null>(null);
  const [messages, setMessages] = useState<Message[]>([]);
  const [loadingMsgs, setLoadingMsgs] = useState(false);
  const [newMessage, setNewMessage] = useState("");
  // Campo de mensagem cresce até mostrar o texto todo (limite max-h-60)
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  // O painel da conversa é montado duas vezes (computador e celular) e a ref fica com a última:
  // ajusta a altura de todos os campos marcados, não só o da ref
  useLayoutEffect(() => {
    document.querySelectorAll<HTMLTextAreaElement>("textarea[data-autogrow]").forEach((el) => {
      el.style.height = "auto";
      el.style.height = `${el.scrollHeight}px`;
    });
  }, [newMessage]);
  // Foca o campo que está na tela (o da ref pode ser o da versão escondida)
  const focusInput = () =>
    Array.from(document.querySelectorAll<HTMLTextAreaElement>("textarea[data-autogrow]")).find((el) => el.offsetParent)?.focus();
  // Assinatura: nome que aparece em negrito acima da mensagem (ex: "Financeiro")
  const [signatures, setSignatures] = useState<string[]>([]);
  const [signature, setSignature] = useState("");
  // Ficam salvas no usuário (servidor), para aparecerem em qualquer aparelho
  const persistSignatures = (list: string[], current: string) =>
    authFetch(`${API_URL}/api/v1/users/me/signatures`, {
      method: "PUT", headers: authHeaders(),
      body: JSON.stringify({ signatures: list, signature: current }),
    }).catch(() => {});
  useEffect(() => {
    (async () => {
      try {
        const res = await authFetch(`${API_URL}/api/v1/users/me/signatures`, { headers: authHeaders() });
        if (!res.ok) return;
        const data: { signatures: string[]; signature: string } = await res.json();
        // Assinaturas antigas, salvas só neste navegador: sobem para o servidor uma vez
        let local: string[] = [];
        try { local = JSON.parse(localStorage.getItem("crm_signatures") || "[]"); } catch {}
        let list: string[] = data.signatures;
        let current = data.signature || "";
        if (!data.signatures.length && local.length) {
          list = local;
          const saved = localStorage.getItem("crm_signature") || "";
          current = local.includes(saved) ? saved : "";
        }
        if (signatureParam) {
          if (!list.includes(signatureParam)) list = [...list, signatureParam];
          current = signatureParam;
        }
        setSignatures(list); setSignature(current);
        if (signatureParam || (!data.signatures.length && local.length)) await persistSignatures(list, current);
        try { localStorage.removeItem("crm_signatures"); localStorage.removeItem("crm_signature"); } catch {}
      } catch {}
    })();
  }, []);
  const saveSignatures = (list: string[], current: string) => {
    setSignatures(list); setSignature(current);
    persistSignatures(list, current);
  };
  const handleSignatureChange = (value: string) => {
    if (value === "__add") {
      const name = window.prompt("Nome da assinatura (ex: Financeiro, Daniel):")?.trim();
      if (name) saveSignatures(signatures.includes(name) ? signatures : [...signatures, name], name);
    } else if (value === "__remove") {
      if (signature && window.confirm(`Remover a assinatura "${signature}"?`)) saveSignatures(signatures.filter(s => s !== signature), "");
    } else {
      saveSignatures(signatures, value);
    }
  };
  const [sending, setSending] = useState(false);
  const [mobileView, setMobileView] = useState<MobileView>("list");
  const isDesktop = useIsDesktop();
  // Celular: arrastar o dedo para a direita volta uma tela (chat → lista, info → chat)
  const swipeStart = useRef<{ x: number; y: number } | null>(null);
  const onSwipeStart = (e: ReactTouchEvent) => {
    const t = e.touches[0];
    const el = e.target as HTMLElement;
    swipeStart.current = el.closest("input, textarea, select, [data-no-swipe]") ? null : { x: t.clientX, y: t.clientY };
  };
  const onSwipeEnd = (e: ReactTouchEvent) => {
    const start = swipeStart.current;
    swipeStart.current = null;
    if (!start) return;
    const t = e.changedTouches[0];
    const dx = t.clientX - start.x;
    const dy = Math.abs(t.clientY - start.y);
    if (dx < 80 || dy > dx / 2) return;
    if (mobileView === "chat") setMobileView("list");
    else if (mobileView === "info") setMobileView("chat");
  };
  const messagesContainerRef = useRef<HTMLDivElement>(null);
  const isInitialLoadRef = useRef(false);
  const forceScrollRef = useRef(false);   // rola até o fim após enviar
  const pinnedToBottomRef = useRef(true); // a pessoa está acompanhando o fim; rolou para cima = solta
  // Vai até o fim real (com o padding da lista): parar antes pareceria um gesto de subir
  const scrollToBottom = () => requestAnimationFrame(() => {
    const c = messagesContainerRef.current;
    if (c) c.scrollTop = c.scrollHeight;
  });
  const pollRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const selectedRef = useRef<Conversation | null>(null);
  selectedRef.current = selected;

  // Reply / citação de mensagem
  const [replyingTo, setReplyingTo] = useState<Message | null>(null);

  // Notas internas: o campo vira "Nota interna" e salva no CRM em vez de enviar
  const [notes, setNotes] = useState<Activity[]>([]);
  const [noteMode, setNoteMode] = useState(false);
  const [savingNote, setSavingNote] = useState(false);
  const [noteRecipient, setNoteRecipient] = useState(""); // "" = toda a equipe; senão, a assinatura do colega

  // Lightbox
  const [lightboxUrl, setLightboxUrl] = useState<string | null>(null);

  // Emoji picker
  const [showEmojiPicker, setShowEmojiPicker] = useState(false);
  const emojiPickerRef = useRef<HTMLDivElement>(null);

  // File attachment
  const [sendingMedia, setSendingMedia] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);
  // Anexo escolhido fica aqui até apertar enviar (dá para trocar, remover e escrever legenda)
  const [pendingFile, setPendingFile] = useState<{ file: File; previewUrl: string | null } | null>(null);

  // Menu ⋮ do header do chat
  const [showChatMenu, setShowChatMenu] = useState(false);

  // O chat é montado duas vezes (desktop e celular), então um ref só apontaria
  // para uma das cópias e o clique num item do menu fecharia o menu antes de agir
  useEffect(() => {
    const handler = (e: MouseEvent) => {
      const t = e.target as Element;
      if (!t.closest?.("[data-chat-menu]")) setShowChatMenu(false);
      if (!t.closest?.("[data-filter-menu]")) setFilterMenu(null);
      if (!t.closest?.("[data-more-tabs]")) setMoreTabsOpen(false);
    };
    document.addEventListener("mousedown", handler);
    return () => document.removeEventListener("mousedown", handler);
  }, []);

  useEffect(() => {
    const handler = (e: MouseEvent) => {
      if (emojiPickerRef.current && !emojiPickerRef.current.contains(e.target as Node)) {
        setShowEmojiPicker(false);
      }
    };
    document.addEventListener("mousedown", handler);
    return () => document.removeEventListener("mousedown", handler);
  }, []);

  // Nova conversa outbound
  const [showNewConv, setShowNewConv] = useState(false);
  const [newConvPhone, setNewConvPhone] = useState("");
  const [newConvName, setNewConvName] = useState("");
  const [newConvMessage, setNewConvMessage] = useState("");
  const [startingConv, setStartingConv] = useState(false);
  const [editingContact, setEditingContact] = useState(false);
  const [editName, setEditName] = useState("");
  const [editPhone, setEditPhone] = useState("");
  const [editInstagram, setEditInstagram] = useState("");
  const [savingContact, setSavingContact] = useState(false);

  // Limpa LID e formatos estranhos para exibição
  const displayPhone = (phone?: string | null) => {
    if (!phone) return "";
    if (phone.startsWith("ig:")) return "Instagram";
    if (phone.startsWith("lid:")) return "LID: " + phone.replace("lid:", "").substring(0, 8) + "…";
    if (phone.includes("@lid")) return "LID";
    // Formata número BR: +55 (DD) 9XXXX-XXXX
    const digits = phone.replace(/\D/g, "");
    if (digits.startsWith("55") && digits.length === 12) {
      // Faltou o 9 do celular — insere após o DDD
      const fixed = digits.slice(0, 4) + "9" + digits.slice(4);
      return `+${fixed.slice(0,2)} (${fixed.slice(2,4)}) ${fixed.slice(4,9)}-${fixed.slice(9)}`;
    }
    if (digits.startsWith("55") && digits.length === 13) {
      return `+${digits.slice(0,2)} (${digits.slice(2,4)}) ${digits.slice(4,9)}-${digits.slice(9)}`;
    }
    return phone;
  };

  const saveContact = async () => {
    if (!selected) return;
    setSavingContact(true);
    const instagramHandle = igHandle(editInstagram) || null;
    try {
      await authFetch(`${API_URL}/api/v1/contacts/${selected.contact.id}`, {
        method: "PATCH",
        headers: { ...authHeaders(), "Content-Type": "application/json" },
        body: JSON.stringify({ name: editName, phone: editPhone, instagramHandle }),
      });
      // Atualiza local
      setConversations((prev) => prev.map((c) =>
        c.id === selected.id
          ? { ...c, contact: { ...c.contact, name: editName, phone: editPhone, instagramHandle }, externalId: editPhone }
          : c
      ));
      setSelected((prev) => prev ? { ...prev, contact: { ...prev.contact, name: editName, phone: editPhone, instagramHandle }, externalId: editPhone } : prev);
      setContactInfo((prev) => prev ? { ...prev, instagramHandle } : prev);
      setEditingContact(false);
    } finally {
      setSavingContact(false);
    }
  };

  // ── Ficha do contato na lateral (cliente/lead, dados do formulário, tags) ──
  const [contactInfo, setContactInfo] = useState<ContactDetails | null>(null);
  const [newTag, setNewTag] = useState("");
  const selectedContactId = selected?.contact.id;
  useEffect(() => {
    setContactInfo(null);
    setNewTag("");
    if (!selectedContactId) return;
    let alive = true;
    authFetch(`${API_URL}/api/v1/contacts/${selectedContactId}`, { headers: authHeaders() })
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => { if (alive && data) setContactInfo(data); })
      .catch(() => {});
    return () => { alive = false; };
  }, [selectedContactId]);
  // Card movido para etapa de ganho vira cliente: recarrega o contato
  const reloadContact = () => {
    if (!selectedContactId) return;
    authFetch(`${API_URL}/api/v1/contacts/${selectedContactId}`, { headers: authHeaders() })
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => { if (data && data.id === selectedRef.current?.contact.id) setContactInfo(data); })
      .catch(() => {});
  };

  const patchContact = async (data: Partial<Pick<ContactDetails, "type" | "tags">>) => {
    if (!selected || !contactInfo) return;
    const prev = contactInfo;
    const next = { ...contactInfo, ...data };
    if (data.type === "CLIENT" && !contactInfo.clientSince) next.clientSince = new Date().toISOString();
    setContactInfo(next);
    // Tags também aparecem na lista de conversas
    if (data.tags) {
      const contactId = selected.contact.id;
      setConversations((list) => list.map((c) => c.contact.id === contactId ? { ...c, contact: { ...c.contact, tags: data.tags } } : c));
      setSelected((s) => s ? { ...s, contact: { ...s.contact, tags: data.tags } } : s);
    }
    try {
      const res = await authFetch(`${API_URL}/api/v1/contacts/${contactInfo.id}`, {
        method: "PATCH", headers: authHeaders(), body: JSON.stringify(data),
      });
      if (!res.ok) throw new Error();
    } catch {
      setContactInfo(prev);
    }
  };
  const addTag = () => {
    const tag = newTag.trim();
    setNewTag("");
    if (!tag || !contactInfo || contactInfo.tags.includes(tag)) return;
    patchContact({ tags: [...contactInfo.tags, tag] });
  };
  const phoneParamUsed = useRef(false);

  // ── Som e contador no título quando chega mensagem de cliente ──────────────
  const seenRef = useRef<Map<string, string> | null>(null);
  const hiddenCountRef = useRef(0);
  const notifyNewMessages = useCallback((list: Conversation[]) => {
    const prev = seenRef.current;
    const next = new Map<string, string>();
    let fresh = 0;
    for (const c of list) {
      const key = `${c.waitingSince ?? ""}|${c.lastMessage ?? ""}`;
      next.set(c.id, key);
      if (!prev || !c.waitingSince) continue; // 1ª carga não toca
      const old = prev.get(c.id);
      const isNew = old === undefined ? Date.now() - new Date(c.waitingSince).getTime() < 30_000 : old !== key;
      if (!isNew) continue;
      if (selectedRef.current?.id === c.id && !document.hidden) continue; // conversa aberta na tela
      fresh++;
    }
    seenRef.current = prev ? new Map([...prev, ...next]) : next;
    if (!fresh) return;
    if (soundEnabled()) playDing();
    if (document.hidden) {
      hiddenCountRef.current += fresh;
      document.title = `(${hiddenCountRef.current}) ${document.title.replace(/^\(\d+\) /, "")}`;
    }
  }, []);
  useEffect(() => {
    const onVisible = () => {
      if (document.hidden) return;
      hiddenCountRef.current = 0;
      document.title = document.title.replace(/^\(\d+\) /, "");
    };
    const unlock = () => unlockAudio();
    document.addEventListener("visibilitychange", onVisible);
    window.addEventListener("pointerdown", unlock);
    window.addEventListener("keydown", unlock);
    return () => {
      document.removeEventListener("visibilitychange", onVisible);
      window.removeEventListener("pointerdown", unlock);
      window.removeEventListener("keydown", unlock);
    };
  }, []);

  // ── Busca lista de conversas ──────────────────────────────────────────────
  const fetchConversations = useCallback(async () => {
    try {
      const params = new URLSearchParams();
      if (activeTab === "UNREAD") params.set("unread", "1");
      else if (activeTab === "WAITING") params.set("waiting", "1");
      else if (activeTab !== "ALL") params.set("status", activeTab);
      if (search) params.set("search", search);
      if (channelFilter) params.set("channel", channelFilter);
      if (sortOrder !== "recent") params.set("sort", sortOrder);
      params.set("limit", "50");

      const res = await authFetch(`${API_URL}/api/v1/conversations?${params}`, { headers: authHeaders() });
      if (!res.ok) return;
      const data = await res.json();
      notifyNewMessages(data.conversations ?? []);
      setConversations(data.conversations ?? []);
      setUnreadTotal(data.unreadTotal ?? 0);
    } catch {
      // silently fail — backend pode estar subindo
    } finally {
      setLoading(false);
    }
  }, [activeTab, search, channelFilter, sortOrder, notifyNewMessages]);

  useEffect(() => {
    setLoading(true);
    fetchConversations();
  }, [fetchConversations]);

  // ── Polling de conversas a cada 5s ───────────────────────────────────────
  useEffect(() => {
    const interval = setInterval(fetchConversations, 5000);
    return () => clearInterval(interval);
  }, [fetchConversations]);

  // ── Auto-seleciona conversa pelo ?conv= (notificação push) ou ?phone= ──────
  useEffect(() => {
    if ((!phoneParam && !convParam) || loading || phoneParamUsed.current) return;
    const nameParam = searchParams.get("name");
    const digits = phoneParam?.replace(/\D/g, "");
    const match = conversations.find((c) =>
      (convParam && c.id === convParam) || (digits && c.contact.phone?.replace(/\D/g, "") === digits)
    );
    if (match) {
      phoneParamUsed.current = true;
      selectConversation(match);
    } else if (convParam) {
      // Fora das 50 mais recentes (ex.: link da tela Tarefas): busca a conversa direto
      phoneParamUsed.current = true;
      authFetch(`${API_URL}/api/v1/conversations/${convParam}`, { headers: authHeaders() })
        .then((r) => (r.ok ? r.json() : null))
        .then((conv: Conversation | null) => {
          if (!conv) return;
          setConversations((prev) => (prev.some((c) => c.id === conv.id) ? prev : [conv, ...prev]));
          selectConversation(conv);
        })
        .catch(() => {});
    } else if (!phoneParam) {
      phoneParamUsed.current = true;
    } else {
      phoneParamUsed.current = true;
      setNewConvPhone(phoneParam);
      if (nameParam) setNewConvName(nameParam);
      setShowNewConv(true);
    }
  }, [phoneParam, convParam, conversations, loading, searchParams]);

  // ── Inicia conversa outbound ──────────────────────────────────────────────
  const startConversation = async () => {
    if (!newConvPhone.trim() || startingConv) return;
    setStartingConv(true);
    try {
      const res = await authFetch(`${API_URL}/api/v1/conversations/start`, {
        method: "POST",
        headers: authHeaders(),
        body: JSON.stringify({
          phone: newConvPhone.trim(),
          name: newConvName.trim() || undefined,
          message: newConvMessage.trim()
            ? (signature ? `*${signature}*:\n${newConvMessage.trim()}` : newConvMessage.trim())
            : undefined,
        }),
      });
      if (!res.ok) return;
      const conv = await res.json();
      setConversations((prev) => {
        const exists = prev.find((c) => c.id === conv.id);
        return exists ? prev : [{ ...conv, lastMessage: newConvMessage || null, unreadCount: 0 }, ...prev];
      });
      selectConversation({ ...conv, lastMessage: newConvMessage || null, unreadCount: 0 });
      setShowNewConv(false);
      setNewConvPhone(""); setNewConvName(""); setNewConvMessage("");
    } finally {
      setStartingConv(false);
    }
  };

  // ── Busca mensagens da conversa selecionada ───────────────────────────────
  const fetchMessages = useCallback(async (convId: string) => {
    setLoadingMsgs(true);
    try {
      const res = await authFetch(`${API_URL}/api/v1/conversations/${convId}/messages`, { headers: authHeaders() });
      if (!res.ok) return;
      const data = await res.json();
      const raw: Message[] = Array.isArray(data) ? data : [];
      // Completa citações antigas (só com id) a partir das mensagens carregadas
      const byExt = new Map(raw.filter((m) => m.externalId).map((m) => [m.externalId!, m]));
      const list = raw.map((m) => {
        const q = m.quotedExternalId ? byExt.get(m.quotedExternalId) : undefined;
        return q ? { ...m, quotedContent: m.quotedContent || q.content, quotedType: m.quotedType || q.type, quotedFromMe: q.direction === "OUTBOUND" } : m;
      });
      // Mantém mensagens otimistas até o servidor devolvê-las (evita a "piscada")
      setMessages((prev) => [
        ...list,
        ...prev.filter((m) => m.id.startsWith("opt-") && (m.errorCode || (Date.now() - new Date(m.sentAt).getTime() < 15000
          && !list.some((d) => d.direction === "OUTBOUND" && d.content === m.content)))),
      ]);
    } finally {
      setLoadingMsgs(false);
    }
  }, []);

  const [aiState, setAiState] = useState<AiState | null>(null);
  const [aiBusy, setAiBusy] = useState(false);
  const [aiConfirm, setAiConfirm] = useState(false);
  const fetchAi = useCallback(async (convId: string) => {
    try {
      const res = await authFetch(`${API_URL}/api/v1/ai-agent/conversations/${convId}`, { headers: authHeaders() });
      if (!res.ok) return;
      const data: AiState = await res.json();
      if (selectedRef.current?.id === convId) setAiState(data);
    } catch { /* mantém o último estado */ }
  }, []);
  const toggleAi = async (confirmed = false) => {
    if (!selected || aiBusy) return;
    const turnOn = !aiState?.active;
    // Cobrança não mistura com atendimento automático: aqui a IA só desliga.
    if (turnOn && financeiroMode) {
      alert("Conversa do Financeiro: a IA fica desligada para não misturar cobrança com atendimento automático.");
      return;
    }
    // Ligar pede confirmação na janela do CRM; desligar é direto
    if (turnOn && !confirmed) { setAiConfirm(true); return; }
    setAiConfirm(false);
    setAiBusy(true);
    try {
      const res = await authFetch(`${API_URL}/api/v1/ai-agent/conversations/${selected.id}`, {
        method: "PUT", headers: authHeaders(), body: JSON.stringify({ active: turnOn }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) { alert(data?.message || "Não foi possível mudar a IA desta conversa."); return; }
      setAiState(data);
    } finally {
      setAiBusy(false);
    }
  };

  const fetchActivities = useCallback(async (convId: string) => {
    try {
      const res = await authFetch(`${API_URL}/api/v1/conversations/${convId}/activities`, { headers: authHeaders() });
      if (!res.ok) return;
      const data = await res.json();
      // Ignora resposta atrasada de outra conversa
      if (selectedRef.current?.id === convId) setNotes(Array.isArray(data) ? data : []);
    } catch {}
  }, []);

  const selectConversation = (conv: Conversation) => {
    isInitialLoadRef.current = true;
    setMessages([]);
    setNotes([]);
    setNoteMode(false);
    setSelected(conv);
    selectedRef.current = conv;
    setMobileView("chat");
    fetchMessages(conv.id);
    fetchActivities(conv.id);
    setAiState(null);
    fetchAi(conv.id);
    // Zero unread localmente
    setConversations((prev) => prev.map((c) => c.id === conv.id ? { ...c, unreadCount: 0 } : c));
  };

  // ── Polling de mensagens a cada 3s quando conversa aberta ────────────────
  useEffect(() => {
    if (pollRef.current) clearInterval(pollRef.current);
    if (!selected) return;
    pollRef.current = setInterval(() => {
      if (selectedRef.current) { fetchMessages(selectedRef.current.id); fetchActivities(selectedRef.current.id); fetchAi(selectedRef.current.id); }
    }, 3000);
    return () => { if (pollRef.current) clearInterval(pollRef.current); };
  }, [selected, fetchMessages, fetchActivities, fetchAi]);

  // ── Linha do tempo: mensagens + notas internas, em ordem de horário ──────
  const timeline = useMemo<TimelineItem[]>(() => {
    // Só 50 mensagens são carregadas: notas mais antigas que elas ficariam fora de ordem no topo
    const oldest = messages.length >= 50 ? new Date(messages[0].sentAt).getTime() : -Infinity;
    const items: TimelineItem[] = [
      ...messages.map((msg) => ({ kind: "msg" as const, at: msg.sentAt, msg })),
      ...notes.filter((n) => new Date(n.createdAt).getTime() >= oldest).map((note) => ({ kind: "note" as const, at: note.createdAt, note })),
    ];
    return items.sort((a, b) => new Date(a.at).getTime() - new Date(b.at).getTime());
  }, [messages, notes]);

  // ── Auto scroll ───────────────────────────────────────────────────────────
  useEffect(() => {
    if (timeline.length === 0) return;

    if (isInitialLoadRef.current) {
      isInitialLoadRef.current = false;
      pinnedToBottomRef.current = true;
      // setTimeout garante que o browser terminou o layout antes de scrollar
      setTimeout(() => {
        const container = messagesContainerRef.current;
        if (container) container.scrollTop = container.scrollHeight;
      }, 50);
      return;
    }

    // O polling recria a lista a cada 3s: só desce se a pessoa estiver acompanhando o fim.
    // Mensagem longa não cabe em "perto do fim" por distância, por isso vale o gesto dela
    if (forceScrollRef.current) pinnedToBottomRef.current = true;
    forceScrollRef.current = false;
    if (pinnedToBottomRef.current) scrollToBottom();
  }, [timeline]);

  // Quem decide se a tela fica presa no fim é a rolagem da pessoa (roda, dedo, barra, teclado).
  // Fotos e vídeos carregam depois e empurram o fim para baixo: só acompanha se estiver presa
  useEffect(() => {
    const container = messagesContainerRef.current;
    if (!container) return;
    let lastTop = container.scrollTop;
    const onScroll = () => {
      const top = container.scrollTop;
      const distance = container.scrollHeight - top - container.clientHeight;
      // distance <= 2 vem antes: o campo de texto encolhendo também reduz o scrollTop, sem gesto
      if (distance <= 2) pinnedToBottomRef.current = true;
      else if (top < lastTop) pinnedToBottomRef.current = false;
      else if (distance < 40) pinnedToBottomRef.current = true;
      lastTop = top;
    };
    const onMediaLoad = () => {
      if (pinnedToBottomRef.current) container.scrollTop = container.scrollHeight;
    };
    container.addEventListener("scroll", onScroll, { passive: true });
    container.addEventListener("load", onMediaLoad, true);
    container.addEventListener("loadedmetadata", onMediaLoad, true);
    return () => {
      container.removeEventListener("scroll", onScroll);
      container.removeEventListener("load", onMediaLoad, true);
      container.removeEventListener("loadedmetadata", onMediaLoad, true);
    };
  }, [selected?.id, isDesktop, mobileView]);

  // ── Enviar mensagem ───────────────────────────────────────────────────────
  const sendMessage = useCallback(async () => {
    if (!newMessage.trim() || !selected || sending) return;
    setSending(true);
    const content = signature ? `*${signature}*:\n${newMessage.trim()}` : newMessage.trim();
    const quoted = replyingTo;
    setNewMessage("");
    setReplyingTo(null);

    // Otimista
    const optimistic: Message = {
      id: `opt-${Date.now()}`, content, direction: "OUTBOUND",
      type: "TEXT", sentAt: new Date().toISOString(),
      quotedContent: quoted?.content ?? null,
      quotedExternalId: quoted?.externalId ?? null,
      quotedType: quoted?.type ?? null,
    };
    forceScrollRef.current = true;
    setMessages((prev) => [...prev, optimistic]);
    try {
      const res = await authFetch(`${API_URL}/api/v1/conversations/${selected.id}/messages`, {
        method: "POST",
        headers: authHeaders(),
        body: JSON.stringify({
          content,
          quotedExternalId: quoted?.externalId ?? undefined,
          quotedContent: quoted?.content ?? undefined,
          quotedType: quoted?.type ?? undefined,
        }),
      });
      const saved = await res.json().catch(() => null);
      setMessages((prev) => prev.map((m) => m.id !== optimistic.id ? m
        : res.ok && saved?.id ? saved
        : { ...m, errorCode: "send_failed", errorMessage: [].concat(saved?.message ?? `Erro ${res.status}`).join(" ") }));
    } catch {
      setMessages((prev) => prev.map((m) => m.id === optimistic.id ? { ...m, errorCode: "send_failed", errorMessage: "Sem conexão com o servidor." } : m));
    } finally {
      setSending(false);
    }
  }, [newMessage, selected, sending, replyingTo, signature]);

  // Baixa documento: usa mediaUrl salvo ou busca na API oficial sob demanda
  const [downloadingId, setDownloadingId] = useState<string | null>(null);
  // Busca a mídia na API oficial (o webhook só traz o id) e guarda na mensagem
  const fetchMediaUrl = async (convId: string, msgId: string): Promise<{ url?: string; error?: string }> => {
    const res = await authFetch(`${API_URL}/api/v1/conversations/${convId}/messages/${msgId}/remedia`, { method: "POST", headers: authHeaders() });
    const data = await res.json().catch(() => ({}));
    if (!res.ok || !data.mediaUrl) return { error: data.message };
    setMessages((prev) => prev.map((m) => m.id === msgId ? { ...m, mediaUrl: data.mediaUrl } : m));
    return { url: data.mediaUrl };
  };

  // Carrega automaticamente imagens/figurinhas/áudios que ainda não têm arquivo
  const triedMediaRef = useRef(new Set<string>());
  useEffect(() => {
    if (!selected) return;
    messages
      .filter((m) => (m.type === "IMAGE" || m.type === "AUDIO") && !m.mediaUrl && !m.id.startsWith("opt-") && !triedMediaRef.current.has(m.id))
      .slice(-20)
      .forEach((m) => { triedMediaRef.current.add(m.id); fetchMediaUrl(selected.id, m.id).catch(() => {}); });
  }, [messages, selected]);

  const downloadDocument = async (msg: Message) => {
    if (!selected || downloadingId) return;
    let url = msg.mediaUrl;
    if (!url) {
      setDownloadingId(msg.id);
      try {
        const r = await fetchMediaUrl(selected.id, msg.id);
        if (!r.url) { alert(r.error || "Não foi possível baixar o arquivo."); return; }
        url = r.url;
      } finally {
        setDownloadingId(null);
      }
    }
    const a = document.createElement("a");
    a.href = url!;
    a.download = msg.content && msg.content !== "[documento]" ? msg.content.split("\n")[0] : "documento";
    a.click();
  };

  // ── Áudio: transcrição e gravação ─────────────────────────────────────────
  const [transcribingId, setTranscribingId] = useState<string | null>(null);
  const transcribe = async (msg: Message) => {
    if (!selected || transcribingId) return;
    setTranscribingId(msg.id);
    try {
      const res = await authFetch(`${API_URL}/api/v1/conversations/${selected.id}/messages/${msg.id}/transcribe`, { method: "POST", headers: authHeaders() });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.transcription) { alert(data.message || "Não foi possível transcrever o áudio."); return; }
      setMessages((prev) => prev.map((m) => m.id === msg.id ? { ...m, transcription: data.transcription } : m));
    } finally {
      setTranscribingId(null);
    }
  };

  const [recording, setRecording] = useState(false);
  const [recordSeconds, setRecordSeconds] = useState(0);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const recordChunksRef = useRef<Blob[]>([]);
  const recordCancelRef = useRef(false);
  // Igual ao WhatsApp: tocar no microfone grava até tocar em enviar; segurar grava e envia ao soltar
  const micHeldRef = useRef(false);
  const holdModeRef = useRef(false);
  const recordStartRef = useRef(0);
  const [holdMode, setHoldModeState] = useState(false);
  const setHoldMode = (v: boolean) => { holdModeRef.current = v; setHoldModeState(v); };
  // Segurando: arrastar para a esquerda cancela (igual ao WhatsApp)
  const [dragX, setDragX] = useState(0);
  const CANCEL_DRAG_PX = 110;
  // O mesmo botão vira "enviar" ao começar a gravar: ignora o clique do toque que iniciou a gravação
  const ignoreMicClickRef = useRef(false);
  useEffect(() => {
    if (!recording) return;
    const t = setInterval(() => setRecordSeconds((s) => s + 1), 1000);
    return () => clearInterval(t);
  }, [recording]);
  // Trocar de conversa no meio da gravação descarta o áudio
  useEffect(() => () => { if (recorderRef.current?.state === "recording") { recordCancelRef.current = true; recorderRef.current.stop(); } }, [selected?.id]);

  const startRecording = async () => {
    if (!selected || recording || sendingMedia) return;
    let stream: MediaStream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    } catch {
      alert("Não foi possível acessar o microfone. Libere o acesso no navegador.");
      return;
    }
    // O servidor converte para ogg/opus (mensagem de voz); aqui vale o que o navegador gravar
    const mimeType = ["audio/ogg;codecs=opus", "audio/webm;codecs=opus", "audio/mp4"].find((t) => MediaRecorder.isTypeSupported(t));
    const rec = new MediaRecorder(stream, mimeType ? { mimeType } : undefined);
    const convId = selected.id;
    recordChunksRef.current = [];
    recordCancelRef.current = false;
    rec.ondataavailable = (e) => { if (e.data.size) recordChunksRef.current.push(e.data); };
    rec.onstop = () => {
      stream.getTracks().forEach((t) => t.stop());
      setRecording(false);
      if (recordCancelRef.current || !recordChunksRef.current.length) return;
      sendAudio(convId, new Blob(recordChunksRef.current, { type: rec.mimeType || "audio/webm" }));
    };
    recorderRef.current = rec;
    rec.start();
    setRecordSeconds(0);
    setRecording(true);
    recordStartRef.current = Date.now();
    // Ainda segurando quando a gravação começou: soltar envia
    setHoldMode(micHeldRef.current);
  };
  const handleMicPointerDown = (e: ReactPointerEvent<HTMLButtonElement>) => {
    if (e.button !== 0 || sendingMedia) return;
    if (recording) { ignoreMicClickRef.current = false; return; } // toque em "enviar": o clique cuida
    e.preventDefault();
    try { e.currentTarget.setPointerCapture(e.pointerId); } catch { /* sem captura, segue pela janela */ }
    ignoreMicClickRef.current = true;
    micHeldRef.current = true;
    const startX = e.clientX;
    const cleanup = () => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      window.removeEventListener("pointercancel", onUp);
      micHeldRef.current = false;
      setDragX(0);
    };
    const onMove = (ev: PointerEvent) => {
      if (!holdModeRef.current) return;
      const dx = Math.min(0, ev.clientX - startX);
      setDragX(dx);
      if (dx <= -CANCEL_DRAG_PX) { cleanup(); stopRecording(true); }
    };
    const onUp = () => {
      cleanup();
      // Segurou por mais de meio segundo depois de começar a gravar: envia. Toque rápido: continua gravando.
      const held = holdModeRef.current;
      setHoldMode(false);
      if (held && recorderRef.current?.state === "recording" && Date.now() - recordStartRef.current > 500) stopRecording(false);
    };
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
    window.addEventListener("pointercancel", onUp);
    startRecording();
  };
  const handleMicClick = () => {
    if (ignoreMicClickRef.current) { ignoreMicClickRef.current = false; return; }
    if (recording) stopRecording(false);
  };
  const stopRecording = (cancel: boolean) => {
    setHoldMode(false);
    setDragX(0);
    recordCancelRef.current = cancel;
    if (recorderRef.current?.state === "recording") recorderRef.current.stop();
  };

  const sendAudio = (convId: string, blob: Blob) => {
    setSendingMedia(true);
    const reader = new FileReader();
    reader.onload = async () => {
      const dataUri = reader.result as string;
      const optId = `opt-${Date.now()}`;
      forceScrollRef.current = true;
      setMessages((prev) => [...prev, { id: optId, content: "[áudio]", direction: "OUTBOUND", type: "AUDIO", sentAt: new Date().toISOString(), mediaUrl: dataUri }]);
      try {
        const res = await authFetch(`${API_URL}/api/v1/conversations/${convId}/media`, {
          method: "POST",
          headers: authHeaders(),
          body: JSON.stringify({ base64: dataUri, mediatype: "audio", filename: "audio", caption: "" }),
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok) {
          setMessages((prev) => prev.filter((m) => m.id !== optId));
          alert(data.message || "Não foi possível enviar o áudio.");
          return;
        }
        setMessages((prev) => prev.map((m) => m.id === optId ? { ...m, ...data } : m));
      } finally {
        setSendingMedia(false);
      }
    };
    reader.readAsDataURL(blob);
  };

  // ── Sugestão de resposta (IA) ─────────────────────────────────────────────
  // Janela de 24h da Meta: sem mensagem do contato nesse período, só template aprovado
  const [showTemplate, setShowTemplate] = useState(false);
  const [writeAnyway, setWriteAnyway] = useState(false);
  // Instagram: sem template; até 7 dias vai com a tag de atendimento humano, depois só quando o contato escrever
  const isInstagram = selected?.channel === "INSTAGRAM";
  const sinceInbound = useMemo(() => {
    const last = messages.reduce((max, m) => (m.direction === "INBOUND" ? Math.max(max, new Date(m.sentAt).getTime()) : max), 0);
    return Date.now() - last;
  }, [messages]);
  const windowClosed = isInstagram ? sinceInbound > 7 * 24 * 60 * 60 * 1000 : sinceInbound > 24 * 60 * 60 * 1000;
  const humanAgentWindow = isInstagram && !windowClosed && sinceInbound > 24 * 60 * 60 * 1000;
  useEffect(() => { setWriteAnyway(false); setShowTemplate(false); }, [selected?.id]);

  const [suggestion, setSuggestion] = useState<string | null>(null);
  const [suggesting, setSuggesting] = useState(false);
  const [suggestError, setSuggestError] = useState("");
  const requestSuggestion = async (previous?: string) => {
    if (!selected || suggesting) return;
    setSuggesting(true); setSuggestError("");
    if (suggestion === null) setSuggestion("");
    try {
      const res = await authFetch(`${API_URL}/api/v1/conversations/${selected.id}/suggest-reply`, {
        method: "POST", headers: authHeaders(),
        body: JSON.stringify({ previous, draft: previous ? undefined : newMessage }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) setSuggestError([].concat(data.message ?? "Não foi possível gerar a sugestão.").join(" "));
      else setSuggestion(data.suggestion || "");
    } catch {
      setSuggestError("Sem conexão com o servidor.");
    } finally {
      setSuggesting(false);
    }
  };
  const applySuggestion = () => {
    if (!suggestion) return;
    setNewMessage(suggestion);
    setSuggestion(null);
    requestAnimationFrame(() => focusInput());
  };

  // ── Notas internas ────────────────────────────────────────────────────────
  const saveNote = useCallback(async () => {
    if (!newMessage.trim() || !selected || savingNote) return;
    setSavingNote(true);
    try {
      const res = await authFetch(`${API_URL}/api/v1/conversations/${selected.id}/notes`, {
        method: "POST", headers: authHeaders(),
        body: JSON.stringify({ content: newMessage.trim(), authorName: signature || undefined, recipientName: noteRecipient || undefined }),
      });
      if (!res.ok) { alert("Não foi possível salvar a nota. Tente de novo."); return; }
      const note: Activity = await res.json();
      forceScrollRef.current = true;
      setNotes((prev) => [...prev.filter((n) => n.id !== note.id), note]);
      setNewMessage("");
      setNoteMode(false); // nota salva: volta para o modo mensagem
    } catch {
      alert("Sem conexão com o servidor. A nota não foi salva.");
    } finally {
      setSavingNote(false);
    }
  }, [newMessage, selected, savingNote, signature, noteRecipient]);

  const deleteNote = async (note: Activity) => {
    if (!selected || !window.confirm("Excluir esta nota?")) return;
    const res = await authFetch(`${API_URL}/api/v1/conversations/${selected.id}/activities/${note.id}`, { method: "DELETE", headers: authHeaders() });
    if (res.ok) setNotes((prev) => prev.filter((n) => n.id !== note.id));
  };

  // "digitando…" para o cliente enquanto alguém da equipe escreve (WhatsApp oficial; no máximo a cada 20 s)
  const noteModeRef = useRef(noteMode);
  noteModeRef.current = noteMode;
  const typingSentRef = useRef({ id: "", at: 0 });
  const handleMessageChange = useCallback((e: React.ChangeEvent<HTMLTextAreaElement>) => {
    setNewMessage(e.target.value);
    const conv = selectedRef.current;
    if (!conv || conv.channel !== "WHATSAPP" || noteModeRef.current || !e.target.value.trim()) return;
    const last = typingSentRef.current;
    if (last.id === conv.id && Date.now() - last.at < 20_000) return;
    typingSentRef.current = { id: conv.id, at: Date.now() };
    authFetch(`${API_URL}/api/v1/conversations/${conv.id}/typing`, { method: "POST", headers: authHeaders() }).catch(() => {});
  }, []);

  const COMMON_EMOJIS = [
    '😀','😂','🥰','😍','😎','🤔','😅','😭','😱','🥳',
    '👍','👎','❤️','🔥','✨','🎉','🙏','💯','😊','😢',
    '😡','🤣','😴','🤗','😬','🤩','🥺','😤','🤯','😇',
    '👋','🤝','💪','🙌','👏','🫶','❤️‍🔥','💔','💬','📸',
  ];

  const attachFile = (file: File) => {
    // Limites do WhatsApp: imagem 5 MB, vídeo 16 MB, documento 100 MB (aqui 75 MB por causa do base64)
    const mb = file.size / 1024 / 1024;
    const max = file.type.startsWith("image/") ? 5 : file.type.startsWith("video/") ? 16 : 75;
    if (mb > max) {
      alert(`Arquivo de ${mb.toFixed(1).replace(".", ",")} MB: o limite para ${file.type.startsWith("image/") ? "imagem" : file.type.startsWith("video/") ? "vídeo" : "documento"} é ${max} MB.${max < 75 ? " Mande como documento ou comprima." : " Comprima o arquivo ou mande um link."}`);
      return;
    }
    setPendingFile((prev) => {
      if (prev?.previewUrl) URL.revokeObjectURL(prev.previewUrl);
      return { file, previewUrl: file.type.startsWith("image/") || file.type.startsWith("video/") ? URL.createObjectURL(file) : null };
    });
    textareaRef.current?.focus();
  };
  const clearPendingFile = () => {
    setPendingFile((prev) => { if (prev?.previewUrl) URL.revokeObjectURL(prev.previewUrl); return null; });
  };
  // Trocar de conversa descarta o anexo que não foi enviado
  useEffect(() => { clearPendingFile(); }, [selected?.id]);

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) attachFile(file);
    e.target.value = ""; // permite escolher o mesmo arquivo de novo
  };

  // Ctrl+V com imagem (print) no campo de mensagem anexa a imagem
  const handlePaste = (e: React.ClipboardEvent<HTMLTextAreaElement>) => {
    const item = Array.from(e.clipboardData.items).find((i) => i.type.startsWith("image/"));
    const blob = item?.getAsFile();
    if (!blob || !selected) return;
    e.preventDefault();
    const ext = blob.type.split("/")[1] || "png";
    attachFile(new File([blob], `print-${Date.now()}.${ext}`, { type: blob.type }));
  };

  // Arrastar arquivo do computador para a conversa anexa, como no WhatsApp Web
  const [dragOver, setDragOver] = useState(false);
  const dragDepth = useRef(0);
  const isFileDrag = (e: React.DragEvent) => Array.from(e.dataTransfer.types).includes("Files");
  // Soltar fora da área da conversa não pode abrir o arquivo numa aba nova
  useEffect(() => {
    const block = (e: DragEvent) => {
      if (e.dataTransfer && Array.from(e.dataTransfer.types).includes("Files")) e.preventDefault();
    };
    window.addEventListener("dragover", block);
    window.addEventListener("drop", block);
    return () => { window.removeEventListener("dragover", block); window.removeEventListener("drop", block); };
  }, []);
  const handleDragEnter = (e: React.DragEvent) => {
    if (!isFileDrag(e)) return;
    e.preventDefault();
    dragDepth.current += 1;
    setDragOver(true);
  };
  const handleDragOver = (e: React.DragEvent) => {
    if (!isFileDrag(e)) return;
    e.preventDefault();
    e.dataTransfer.dropEffect = "copy";
  };
  const handleDragLeave = (e: React.DragEvent) => {
    if (!isFileDrag(e)) return;
    dragDepth.current = Math.max(0, dragDepth.current - 1);
    if (dragDepth.current === 0) setDragOver(false);
  };
  const handleDrop = (e: React.DragEvent) => {
    if (!isFileDrag(e)) return;
    e.preventDefault();
    dragDepth.current = 0;
    setDragOver(false);
    if (!selected) return;
    if (selected.channel === "INSTAGRAM") {
      alert("Envio de arquivos pelo Instagram ainda não está disponível no CRM.");
      return;
    }
    const files = Array.from(e.dataTransfer.files);
    if (!files.length) return;
    if (files.length > 1) alert(`Você soltou ${files.length} arquivos. Por enquanto vai um por vez: anexei "${files[0].name}".`);
    setNoteMode(false);
    attachFile(files[0]);
  };

  // Envia o anexo pendente com o texto digitado como legenda
  const sendPendingFile = () => {
    if (!selected || !pendingFile || sendingMedia) return;
    const { file, previewUrl } = pendingFile;
    const convId = selected.id;
    const text = newMessage.trim();
    const caption = text && signature ? `*${signature}*:\n${text}` : text;
    const mediatype = file.type.startsWith("image/") ? "image" : file.type.startsWith("video/") ? "video" : "document";
    setSendingMedia(true);
    setPendingFile(null);
    setNewMessage("");

    const reader = new FileReader();
    reader.onload = async () => {
      const dataUri = reader.result as string;
      const optimistic: Message = {
        id: `opt-${Date.now()}`,
        content: mediatype === "document" ? (caption ? `${file.name}\n${caption}` : file.name) : caption || (mediatype === "image" ? "[imagem]" : "[vídeo]"),
        direction: "OUTBOUND",
        type: mediatype === "image" ? "IMAGE" : mediatype === "video" ? "VIDEO" : "DOCUMENT",
        sentAt: new Date().toISOString(),
        mediaUrl: mediatype === "document" ? null : dataUri,
      };
      if (previewUrl) URL.revokeObjectURL(previewUrl);
      forceScrollRef.current = true;
      setMessages((prev) => [...prev, optimistic]);
      try {
        const res = await authFetch(`${API_URL}/api/v1/conversations/${convId}/media`, {
          method: "POST",
          headers: authHeaders(),
          body: JSON.stringify({ base64: dataUri, mediatype, filename: file.name, caption }),
        });
        const saved = await res.json().catch(() => null);
        setMessages((prev) => prev.map((m) => m.id !== optimistic.id ? m
          : res.ok && saved?.id ? { ...saved, mediaUrl: saved.mediaUrl ?? m.mediaUrl }
          : { ...m, errorCode: "send_failed", errorMessage: res.status === 413 ? "arquivo grande demais para enviar." : [].concat(saved?.message ?? `Erro ${res.status}`).join(" ") }));
      } catch {
        setMessages((prev) => prev.map((m) => m.id === optimistic.id ? { ...m, errorCode: "send_failed", errorMessage: "Sem conexão com o servidor." } : m));
      } finally {
        setSendingMedia(false);
      }
    };
    reader.readAsDataURL(file);
  };

  const handleKeyDown = useCallback((e: React.KeyboardEvent) => {
    if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) {
      // Ctrl+Enter quebra a linha na posição do cursor
      e.preventDefault();
      const el = e.currentTarget as HTMLTextAreaElement;
      const { selectionStart: start, selectionEnd: end, value } = el;
      setNewMessage(value.slice(0, start) + "\n" + value.slice(end));
      requestAnimationFrame(() => { el.selectionStart = el.selectionEnd = start + 1; });
      return;
    }
    if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); if (noteMode) saveNote(); else if (pendingFile) sendPendingFile(); else sendMessage(); }
  }, [sendMessage, saveNote, noteMode, pendingFile, sendPendingFile]);

  const updateStatus = async (status: ConversationStatus) => {
    if (!selected) return;
    const res = await authFetch(`${API_URL}/api/v1/conversations/${selected.id}/status`, {
      method: "PATCH", headers: authHeaders(), body: JSON.stringify({ status }),
    });
    if (!res.ok) { alert("Não foi possível mudar o status da conversa."); return; }
    setSelected((prev) => prev ? { ...prev, status } : prev);
    // Sai da aba atual se não pertence mais a ela ("Todas" não mostra ignoradas)
    const fits = activeTab === "ALL" ? status !== "ARCHIVED"
      : activeTab === "WAITING" ? status === "OPEN" || status === "IN_PROGRESS"
      : activeTab === status;
    setConversations((prev) => fits
      ? prev.map((c) => c.id === selected.id ? { ...c, status } : c)
      : prev.filter((c) => c.id !== selected.id));
  };

  const deleteConversation = async () => {
    if (!selected) return;
    if (!confirm(`Excluir conversa com ${selected.contact.name}? Todo o histórico será apagado.`)) return;
    await authFetch(`${API_URL}/api/v1/conversations/${selected.id}`, { method: "DELETE", headers: authHeaders() });
    setConversations((prev) => prev.filter((c) => c.id !== selected.id));
    setSelected(null);
    setMessages([]);
    setMobileView("list");
  };

  // ── Conversation List ─────────────────────────────────────────────────────
  const filterCount = (channelFilter ? 1 : 0) + (sortOrder !== "recent" ? 1 : 0);
  const menuRow = "w-full flex items-center gap-3 px-3 py-2.5 text-sm text-gray-800 hover:bg-gray-50 rounded-xl text-left";
  const pick = (fn: () => void) => { fn(); setFilterMenu(null); };
  const chip = (on: boolean) =>
    `shrink-0 inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-semibold whitespace-nowrap transition-colors ${on ? "bg-brand-100 text-brand-700" : "bg-gray-100 text-gray-600 hover:bg-gray-200"}`;

  const ConvList = (
    <aside className="w-full lg:w-80 2xl:w-96 flex flex-col border-r border-gray-200 bg-white shrink-0 h-full">
      <div className="px-4 pt-4 pb-3 border-b border-gray-100">
        <div className="flex items-center justify-between mb-3">
          <h1 className="text-xl font-bold text-gray-900">Conversas</h1>
          <div className="flex items-center gap-1">
            <Link href="/dashboard/conversas/agente-ia" title="Agente de IA" aria-label="Agente de IA"
              className="p-2 rounded-full text-gray-500 hover:text-brand-700 hover:bg-brand-50 transition-colors">
              <Sparkles className="w-[18px] h-[18px]" />
            </Link>
            {/* Filtrar e ordenar */}
            <div className="relative" data-filter-menu>
              <button onClick={() => setFilterMenu(filterMenu ? null : "root")} title="Filtrar e ordenar"
                className={`relative p-2 rounded-full transition-colors ${filterMenu || filterCount ? "bg-gray-100 text-gray-900" : "text-gray-500 hover:text-gray-900 hover:bg-gray-100"}`}>
                <ListFilter className="w-[18px] h-[18px]" />
                {filterCount > 0 && <span className="absolute -top-0.5 -right-0.5 bg-brand-600 text-white text-[9px] font-bold rounded-full w-4 h-4 flex items-center justify-center">{filterCount}</span>}
              </button>
              {filterMenu && (
                <div className="absolute right-0 lg:left-0 lg:right-auto top-full mt-2 w-72 bg-white border border-gray-200 rounded-2xl shadow-xl z-30 p-1.5">
                  {filterMenu === "root" ? (
                    <>
                      <p className="px-3 pt-2 pb-1.5 text-sm font-semibold text-gray-900">Filtrar e ordenar</p>
                      <button className={menuRow} onClick={() => setFilterMenu("sort")}>
                        <ArrowDownUp className="w-4 h-4 text-gray-500" /><span className="flex-1">Ordenar por</span>
                        <span className="text-xs text-muted-foreground">{SORT_OPTIONS.find((o) => o.value === sortOrder)?.label}</span><ChevronRight className="w-4 h-4 text-gray-300" />
                      </button>
                      <div className="my-1 border-t border-gray-100" />
                      <button className={menuRow} onClick={() => setFilterMenu("channel")}>
                        <Layers className="w-4 h-4 text-gray-500" /><span className="flex-1">Canal</span>
                        <span className="text-xs text-muted-foreground">{CHANNEL_OPTIONS.find((o) => o.value === channelFilter)?.label}</span><ChevronRight className="w-4 h-4 text-gray-300" />
                      </button>
                      {filterCount > 0 && (
                        <>
                          <div className="my-1 border-t border-gray-100" />
                          <button className={`${menuRow} text-gray-500`} onClick={() => pick(() => { setChannelFilter(""); setSortOrder("recent"); })}>
                            <X className="w-4 h-4" />Limpar filtros
                          </button>
                        </>
                      )}
                    </>
                  ) : (
                    <>
                      <button onClick={() => setFilterMenu("root")} className="w-full flex items-center gap-2 px-3 pt-2 pb-1.5 text-sm font-semibold text-gray-900">
                        <ChevronLeft className="w-4 h-4 text-gray-500" />
                        {filterMenu === "sort" ? "Ordenar por" : "Canal"}
                      </button>
                      {filterMenu === "sort" && SORT_OPTIONS.map((o) => (
                        <button key={o.value} className={menuRow} onClick={() => pick(() => setSortOrder(o.value))}>
                          <span className="flex-1">{o.label}</span>{sortOrder === o.value && <Check className="w-4 h-4 text-brand-600" />}
                        </button>
                      ))}
                      {filterMenu === "channel" && CHANNEL_OPTIONS.map((o) => (
                        <button key={o.value} className={menuRow} onClick={() => pick(() => setChannelFilter(o.value))}>
                          {o.value ? <ChannelBadge channel={o.value} size="md" /> : <span className="w-7 h-7 rounded-full bg-gray-100 flex items-center justify-center"><MessageCircle className="w-4 h-4 text-gray-500" /></span>}
                          <span className={`flex-1 ${o.value ? "" : "font-semibold"}`}>{o.label}</span>{channelFilter === o.value && <Check className="w-4 h-4 text-brand-600" />}
                        </button>
                      ))}
                    </>
                  )}
                </div>
              )}
            </div>
            <button onClick={fetchConversations} className="p-2 text-gray-500 hover:text-gray-900 rounded-full hover:bg-gray-100" title="Atualizar">
              <RefreshCw className="w-4 h-4" />
            </button>
            <button onClick={() => { setNewConvPhone(""); setNewConvName(""); setNewConvMessage(""); setShowNewConv(true); }}
              className="ml-1 w-9 h-9 flex items-center justify-center bg-gray-900 text-white hover:bg-gray-700 dark:bg-white dark:text-gray-900 dark:hover:bg-gray-200 rounded-full" title="Nova conversa">
              <Plus className="w-5 h-5" />
            </button>
          </div>
        </div>
        <div className="relative">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" />
          <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Buscar conversa..." className="w-full pl-9 pr-4 py-2 text-sm text-gray-900 bg-gray-100 border border-transparent rounded-full focus:outline-none focus:ring-2 focus:ring-brand-500 focus:bg-white" />
        </div>
      </div>

      {/* Abas em formato de pílula + setinha com Ignoradas e atalhos de canal */}
      <div className="flex items-center gap-1.5 px-3 py-2.5 border-b border-gray-100">
        <div className="flex-1 flex gap-1.5 overflow-x-auto" style={{ scrollbarWidth: "none" }}>
          {tabs.map((tab) => (
            <button key={tab.value} onClick={() => setActiveTab(tab.value)} className={chip(activeTab === tab.value)}>
              {tab.label}
              {tab.value === "UNREAD" && unreadTotal > 0 && (
                <span className="bg-brand-600 text-white text-[10px] font-bold rounded-full px-1.5 min-w-[18px] text-center">{unreadTotal > 99 ? "99+" : unreadTotal}</span>
              )}
            </button>
          ))}
          {activeTab === "ARCHIVED" && <button className={chip(true)}>Ignoradas</button>}
        </div>
        <div className="relative shrink-0" data-more-tabs>
          <button onClick={() => setMoreTabsOpen((v) => !v)} title="Mais filtros"
            className={`w-8 h-8 rounded-full flex items-center justify-center transition-colors ${moreTabsOpen ? "bg-gray-200 text-gray-900" : "bg-gray-100 text-gray-500 hover:bg-gray-200"}`}>
            <ChevronDown className="w-4 h-4" />
          </button>
          {moreTabsOpen && (
            <div className="absolute right-0 top-full mt-2 w-52 bg-white border border-gray-200 rounded-2xl shadow-xl z-30 p-1.5">
              <button className={menuRow} onClick={() => { setActiveTab("ARCHIVED"); setMoreTabsOpen(false); }}>
                <EyeOff className="w-4 h-4 text-gray-500" /><span className="flex-1">Ignoradas</span>{activeTab === "ARCHIVED" && <Check className="w-4 h-4 text-brand-600" />}
              </button>
              <div className="my-1 border-t border-gray-100" />
              {(["INSTAGRAM", "WHATSAPP"] as const).map((ch) => (
                <button key={ch} className={menuRow} onClick={() => { setChannelFilter(channelFilter === ch ? "" : ch); setMoreTabsOpen(false); }}>
                  <ChannelBadge channel={ch} /><span className="flex-1">{ch === "INSTAGRAM" ? "Instagram" : "WhatsApp"}</span>
                  {channelFilter === ch && <Check className="w-4 h-4 text-brand-600" />}
                </button>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Filtros ligados, com X para tirar */}
      {filterCount > 0 && (
        <div className="flex flex-wrap gap-1.5 px-3 py-2 border-b border-gray-100 bg-gray-50/60">
          {channelFilter && (
            <button onClick={() => setChannelFilter("")} className="inline-flex items-center gap-1 pl-1 pr-2 py-0.5 rounded-full bg-white border border-gray-200 text-[11px] font-medium text-gray-700 hover:border-gray-300">
              <ChannelBadge channel={channelFilter} />{channelFilter === "INSTAGRAM" ? "Instagram" : "WhatsApp"}<X className="w-3 h-3 text-muted-foreground" />
            </button>
          )}
          {sortOrder !== "recent" && (
            <button onClick={() => setSortOrder("recent")} className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-white border border-gray-200 text-[11px] font-medium text-gray-700 hover:border-gray-300">
              <ArrowDownUp className="w-3 h-3 text-muted-foreground" />Mais antigas<X className="w-3 h-3 text-muted-foreground" />
            </button>
          )}
        </div>
      )}

      <div className="flex-1 overflow-y-auto">
        {loading ? (
          <div className="flex flex-col items-center justify-center h-40 text-muted-foreground">
            <RefreshCw className="w-6 h-6 animate-spin mb-2 opacity-40" />
            <p className="text-xs">Carregando...</p>
          </div>
        ) : conversations.length === 0 ? (
          <div className="flex flex-col items-center justify-center h-40 text-muted-foreground px-6 text-center">
            <MessageCircle className="w-8 h-8 mb-2 opacity-30" />
            <p className="text-sm">Nenhuma conversa</p>
            <p className="text-xs mt-1 opacity-60">{filterCount > 0 || activeTab !== "ALL" ? "Nada com esses filtros. Tente outra aba ou limpe os filtros." : "As mensagens do WhatsApp e do Instagram aparecem aqui."}</p>
          </div>
        ) : (
          conversations.map((conv) => (
            <button key={conv.id} onClick={() => selectConversation(conv)} className={`w-full flex items-start gap-3 px-4 py-3.5 text-left border-b border-gray-50 hover:bg-gray-50 transition-colors ${selected?.id === conv.id ? "bg-brand-50 border-l-2 border-l-brand-500" : ""}`}>
              <div className="relative shrink-0">
                {conv.profilePicUrl ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={conv.profilePicUrl} alt="" className="w-11 h-11 rounded-full object-cover bg-gray-100"
                    onError={(e) => { (e.currentTarget as HTMLImageElement).style.display = "none"; (e.currentTarget.nextElementSibling as HTMLElement | null)?.classList.remove("hidden"); }} />
                ) : null}
                <div className={`${conv.profilePicUrl ? "hidden " : ""}w-11 h-11 rounded-full bg-brand-100 text-brand-600 font-bold text-sm flex items-center justify-center`}>{conv.contact.name.charAt(0).toUpperCase()}</div>
                <span className="absolute -bottom-0.5 -right-0.5 rounded-full ring-2 ring-white"><ChannelBadge channel={conv.channel} /></span>
              </div>
              <div className="flex-1 min-w-0">
                <div className="flex items-center justify-between gap-1">
                  <span className={`text-sm truncate text-gray-900 ${(conv.unreadCount || 0) > 0 ? "font-bold" : "font-semibold"}`}>{conv.contact.name}</span>
                  <span className={`flex items-center gap-1 text-xs shrink-0 ${(conv.unreadCount || 0) > 0 ? "text-brand-600 font-semibold" : "text-muted-foreground"}`}>
                    <span title={STATUS_META[conv.status].label} className={`w-1.5 h-1.5 rounded-full ${STATUS_META[conv.status].dot}`} />
                    {timeAgo(conv.updatedAt)}
                  </span>
                </div>
                <div className="flex items-center gap-1 mt-0.5">
                  <p className="text-xs text-gray-500 truncate flex-1">{conv.lastMessage ?? "Sem mensagens"}</p>
                  {(() => {
                    const u = urgency(conv);
                    return u ? (
                      <span title={`Cliente esperando resposta há ${waitLabel(u.min)}`} className={`text-[10px] font-semibold px-1.5 py-0.5 rounded-full shrink-0 ${u.cls}`}>
                        {u.label}
                      </span>
                    ) : null;
                  })()}
                  {(conv.unreadCount || 0) > 0 && (
                    <span className="bg-brand-600 text-white text-[10px] font-bold rounded-full px-1.5 py-0.5 min-w-[18px] text-center shrink-0">{conv.unreadCount}</span>
                  )}
                </div>
                {(conv.contact.tags?.length ?? 0) > 0 && (
                  <div className="flex gap-1 mt-1.5">
                    {conv.contact.tags!.slice(0, 2).map((tag) => <span key={tag} className="text-[10px] bg-gray-100 text-gray-500 px-1.5 py-0.5 rounded-full">{tag}</span>)}
                  </div>
                )}
              </div>
            </button>
          ))
        )}
      </div>
    </aside>
  );

  // ── Chat Panel ────────────────────────────────────────────────────────────
  const ChatPanel = selected ? (
    <div className="relative flex-1 flex flex-col min-w-0 bg-gray-50 h-full"
      onDragEnter={handleDragEnter} onDragOver={handleDragOver} onDragLeave={handleDragLeave} onDrop={handleDrop}>
      {dragOver && (
        <div className="pointer-events-none absolute inset-2 z-40 flex flex-col items-center justify-center gap-2 rounded-2xl border-2 border-dashed border-brand-400 bg-white/90 text-brand-700">
          <Paperclip className="w-8 h-8" />
          <p className="text-sm font-semibold">{isInstagram ? "Instagram ainda não aceita arquivos pelo CRM" : "Solte aqui para anexar"}</p>
          {!isInstagram && <p className="text-xs text-gray-500">depois é só escrever a legenda (se quiser) e enviar</p>}
        </div>
      )}
      <div className="flex items-center justify-between px-4 py-3 bg-white border-b border-gray-200 shrink-0">
        <div className="flex items-center gap-2">
          <button onClick={() => setMobileView("list")} className="lg:hidden p-1.5 -ml-1 rounded-xl hover:bg-gray-100 text-gray-500">
            <ArrowLeft className="w-5 h-5" />
          </button>
          <Link href={`/dashboard/contatos/${selected.contact.id}`} title="Abrir o card do cliente para editar" className="flex items-center gap-2 hover:opacity-80">
            <div className="w-8 h-8 rounded-full bg-brand-100 text-brand-600 font-bold text-sm flex items-center justify-center">{selected.contact.name.charAt(0)}</div>
            <div className="text-left">
              <p className="font-semibold text-gray-900 text-sm leading-tight">{selected.contact.name}</p>
              <div className="flex items-center gap-1">
                {channelIcon(selected.channel)}
                <span className="text-xs text-muted-foreground">{selected.channel === "INSTAGRAM" && selected.contact.instagramHandle ? `@${selected.contact.instagramHandle}` : displayPhone(selected.contact.phone) || displayPhone(selected.externalId)}</span>
              </div>
            </div>
          </Link>
        </div>
        <div className="flex items-center gap-1.5">
          {/* IA respondendo sozinha nesta conversa */}
          {aiState && !(selected.externalId || "").endsWith("@g.us") && (
            <button onClick={() => toggleAi()} disabled={aiBusy} role="switch" aria-checked={aiState.active} aria-label="IA respondendo esta conversa"
              title={aiState.active ? "A IA está respondendo esta conversa. Toque para desligar." : "Ligar a IA para responder esta conversa sozinha"}
              className="flex items-center gap-1.5 pl-2 pr-1 py-1 rounded-full hover:bg-gray-100 disabled:opacity-60">
              <span className={`flex items-center gap-1 text-xs font-semibold ${aiState.active ? "text-emerald-600" : "text-gray-500"}`}>
                <Sparkles className="w-3.5 h-3.5" />IA
              </span>
              <span className={`relative inline-flex w-10 h-6 rounded-full transition-colors ${aiState.active ? "bg-emerald-500" : "bg-gray-300"}`}>
                <span className={`absolute top-0.5 left-0.5 w-5 h-5 rounded-full bg-white shadow transition-transform ${aiState.active ? "translate-x-4" : ""}`} />
              </span>
            </button>
          )}
          {/* Status rápido */}
          {selected.status === "OPEN" ? (
            <button onClick={() => updateStatus("RESOLVED")} title="Assunto encerrado; volta para Aberta se o cliente escrever"
              className="text-xs px-2.5 py-1.5 rounded-xl bg-green-50 text-green-700 font-medium hover:bg-green-100 hidden sm:flex items-center gap-1">
              <CheckCheck className="w-3.5 h-3.5" />Concluir
            </button>
          ) : (
            <button onClick={() => updateStatus("OPEN")} className="text-xs px-2.5 py-1.5 rounded-xl bg-blue-50 text-blue-700 font-medium hover:bg-blue-100 hidden sm:flex items-center gap-1">
              <RotateCcw className="w-3.5 h-3.5" />Reabrir
            </button>
          )}
          <span className={`text-xs px-2 py-1 rounded-full font-medium ${STATUS_META[selected.status]?.badge ?? ""}`}>
            {STATUS_META[selected.status]?.label ?? selected.status}
          </span>
          <div className="relative" data-chat-menu>
            <button onClick={() => setShowChatMenu((v) => !v)} className="p-2 rounded-xl hover:bg-gray-100 text-muted-foreground">
              <MoreVertical className="w-4 h-4" />
            </button>
            {showChatMenu && (
              <div className="absolute right-0 top-9 bg-white rounded-xl shadow-lg border border-gray-100 z-30 w-44 py-1">
                {(["OPEN", "IN_PROGRESS", "RESOLVED", "ARCHIVED"] as ConversationStatus[]).filter((st) => st !== selected.status).map((st) => {
                  const Icon = STATUS_ICON[st];
                  return (
                    <button key={st} onClick={() => { updateStatus(st); setShowChatMenu(false); }}
                      className={`w-full text-left px-4 py-2.5 text-sm flex items-center gap-2 ${STATUS_META[st].item}`}>
                      <Icon className="w-3.5 h-3.5" />{STATUS_META[st].action}
                    </button>
                  );
                })}
                {contactInfo && (<>
                  <div className="border-t border-gray-100 my-1" />
                  <button onClick={() => { patchContact({ type: contactInfo.type === "CLIENT" ? "LEAD" : "CLIENT" }); setShowChatMenu(false); }}
                    className="w-full text-left px-4 py-2.5 text-sm text-gray-700 hover:bg-gray-50 flex items-center gap-2">
                    <BadgeCheck className="w-3.5 h-3.5" />{contactInfo.type === "CLIENT" ? "Marcar como lead" : "Marcar como cliente"}
                  </button>
                </>)}
                <div className="border-t border-gray-100 my-1" />
                <button onClick={() => { deleteConversation(); setShowChatMenu(false); }}
                  className="w-full text-left px-4 py-2.5 text-sm text-red-600 hover:bg-red-50 flex items-center gap-2">
                  <Trash2 className="w-3.5 h-3.5" />Excluir conversa
                </button>
              </div>
            )}
          </div>
          <button onClick={toggleInfo} title={infoOpen ? "Recolher dados do contato" : "Mostrar dados do contato"}
            aria-label={infoOpen ? "Recolher dados do contato" : "Mostrar dados do contato"} aria-pressed={infoOpen}
            className="hidden lg:flex p-2 rounded-xl hover:bg-gray-100 text-gray-500">
            {infoOpen ? <PanelRightClose className="w-[18px] h-[18px]" /> : <PanelRightOpen className="w-[18px] h-[18px]" />}
          </button>
        </div>
      </div>

      <div ref={messagesContainerRef} className="flex-1 min-h-0 overflow-y-auto px-4 py-4 space-y-2">
        {loadingMsgs && messages.length === 0 ? (
          <div className="flex justify-center py-10"><RefreshCw className="w-5 h-5 animate-spin text-muted-foreground" /></div>
        ) : timeline.length === 0 ? (
          <div className="flex flex-col items-center justify-center py-16 text-muted-foreground">
            <MessageCircle className="w-8 h-8 mb-2 opacity-30" />
            <p className="text-sm">Nenhuma mensagem ainda</p>
          </div>
        ) : (
          timeline.map((item, i) => {
            const showDate = i === 0 || new Date(timeline[i - 1].at).toDateString() !== new Date(item.at).toDateString();
            const dateSeparator = showDate && (
              <div className="flex justify-center my-3">
                <span className="text-[11px] text-muted-foreground bg-white px-3 py-1 rounded-full border border-gray-200">
                  {dayLabel(item.at)}
                </span>
              </div>
            );
            if (item.kind === "note") {
              const note = item.note;
              const forMe = !!note.recipientName && note.recipientName === signature;
              return (
                <div key={`note-${note.id}`}>
                  {dateSeparator}
                  <div className="flex justify-center group">
                    <div className={`w-full max-w-[85%] rounded-2xl border bg-amber-50 px-4 py-2.5 text-sm text-amber-950 shadow-sm ${forMe ? "border-amber-400 ring-2 ring-amber-300" : "border-amber-200"}`}>
                      <div className="flex flex-wrap items-center gap-1.5 mb-1 text-[11px] text-amber-700">
                        <StickyNote className="w-3.5 h-3.5" />
                        {note.recipientName ? (<>
                          <span className="font-semibold">Mensagem interna</span>
                          <span>· de: <b>{note.authorName || note.author?.name || "Equipe"}</b> para: <b>{forMe ? "você" : note.recipientName}</b></span>
                        </>) : (<>
                          <span className="font-semibold">Nota interna</span>
                          <span>· {note.authorName || note.author?.name || "Equipe"}</span>
                        </>)}
                        <span>· {new Date(note.createdAt).toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" })}</span>
                        <button onClick={() => deleteNote(note)} title="Excluir nota"
                          className="ml-auto opacity-0 group-hover:opacity-100 transition-opacity p-0.5 rounded text-amber-600 hover:text-red-600">
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                      <p className="leading-relaxed whitespace-pre-wrap">{note.content}</p>
                    </div>
                  </div>
                </div>
              );
            }
            const msg = item.msg;
            const isOut = msg.direction === "OUTBOUND";
            return (
              <div key={msg.id}>
                {dateSeparator}
                <div className={`flex items-end gap-1 group ${isOut ? "justify-end" : "justify-start"}`}>
                  {/* Botão reply — aparece no hover */}
                  {!isOut && (
                    <button onClick={() => setReplyingTo(msg)}
                      className="opacity-0 group-hover:opacity-100 transition-opacity p-1 rounded-full bg-gray-100 hover:bg-gray-200 shrink-0 mb-1">
                      <svg className="w-3.5 h-3.5 text-gray-500" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M3 10h10a8 8 0 018 8v2M3 10l6 6m-6-6l6-6" />
                      </svg>
                    </button>
                  )}
                  <div className={`max-w-[75%] rounded-2xl text-sm shadow-sm overflow-hidden ${isOut ? "bg-brand-600 text-white rounded-br-md" : "bg-white text-gray-800 rounded-bl-md border border-gray-100"}`}>
                    {/* Citação (quoted reply) */}
                    {msg.quotedContent && (
                      <div className={`mx-2 mt-2 px-3 py-2 rounded-xl text-xs border-l-4 ${isOut ? "bg-white/20 border-white/60 text-white/90" : "bg-gray-50 border-brand-400 text-gray-600"}`}>
                        <p className={`font-semibold mb-0.5 text-[11px] ${isOut ? "text-white" : "text-brand-600"}`}>
                          {msg.quotedFromMe === undefined ? "Mensagem" : msg.quotedFromMe ? "Você" : selected.contact.name}
                          {msg.quotedType && QUOTED_LABEL[msg.quotedType] && <span className="font-normal opacity-80"> · {QUOTED_LABEL[msg.quotedType]}</span>}
                        </p>
                        <p className="line-clamp-3 whitespace-pre-wrap">{formatWhatsApp(msg.quotedContent)}</p>
                      </div>
                    )}
                    {/* Thumbnail de imagem/vídeo */}
                    {msg.type === "IMAGE" && msg.mediaUrl && (
                      <img
                        src={msg.mediaUrl} alt="mídia"
                        className="w-full max-w-[280px] object-cover rounded-t-2xl cursor-pointer hover:opacity-90 transition-opacity"
                        style={{ maxHeight: 200 }}
                        onClick={() => setLightboxUrl(msg.mediaUrl!)}
                      />
                    )}
                    {/* Vídeo toca no próprio balão (reel compartilhado no Instagram, vídeo do WhatsApp) */}
                    {msg.type === "VIDEO" && msg.mediaUrl && (
                      <video
                        src={msg.mediaUrl} controls playsInline preload="metadata"
                        className="w-full max-w-[280px] rounded-t-2xl bg-black"
                        style={{ maxHeight: 360 }}
                      />
                    )}
                    {/* Ícone para tipos sem thumbnail */}
                    {(msg.type === "IMAGE" || msg.type === "VIDEO") && !msg.mediaUrl && (
                      <div className={`flex items-center gap-2 px-4 pt-3 ${isOut ? "text-white/80" : "text-muted-foreground"}`}>
                        {msg.type === "IMAGE" ? <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24"><rect x="3" y="3" width="18" height="18" rx="2"/><circle cx="8.5" cy="8.5" r="1.5"/><path d="m21 15-5-5L5 21"/></svg>
                          : <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path d="m15 10 5-3v10l-5-3M3 6h9a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H3a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2z"/></svg>}
                        <span className="text-xs font-medium">{msg.type === "IMAGE" ? "Imagem" : "Vídeo"}</span>
                      </div>
                    )}
                    {msg.type === "AUDIO" && (
                      <div className="px-3 pt-3">
                        {msg.mediaUrl ? (
                          <AudioPlayer src={msg.mediaUrl} isOut={isOut} />
                        ) : (
                          <button type="button" onClick={() => selected && fetchMediaUrl(selected.id, msg.id).then((r) => { if (r.error) alert(r.error); })}
                            className={`flex items-center gap-2 ${isOut ? "text-white/80" : "text-muted-foreground hover:text-brand-600"}`}>
                            <Mic className="w-5 h-5" />
                            <span className="text-xs font-medium">Áudio · carregar</span>
                          </button>
                        )}
                        {msg.transcription ? (
                          <p className={`mt-2 text-xs leading-relaxed whitespace-pre-wrap italic ${isOut ? "text-white/90" : "text-gray-600"}`}>{msg.transcription}</p>
                        ) : !msg.id.startsWith("opt-") && (
                          <button type="button" onClick={() => transcribe(msg)} disabled={transcribingId === msg.id}
                            className={`mt-1.5 flex items-center gap-1 text-[11px] font-semibold ${isOut ? "text-white/80 hover:text-white" : "text-brand-600 hover:text-brand-700"}`}>
                            {transcribingId === msg.id ? <><RefreshCw className="w-3 h-3 animate-spin" />Transcrevendo…</> : <><FileText className="w-3 h-3" />Transcrever</>}
                          </button>
                        )}
                      </div>
                    )}
                    {msg.type === "DOCUMENT" && (
                      <button type="button" onClick={() => downloadDocument(msg)} title="Baixar arquivo"
                        className={`flex items-center gap-2 px-4 pt-3 hover:underline ${isOut ? "text-white/80" : "text-gray-500 hover:text-brand-600"}`}>
                        <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><polyline points="14 2 14 8 20 8"/></svg>
                        <span className="text-xs font-medium truncate max-w-[180px]">{msg.content !== "[documento]" ? msg.content.split("\n")[0] : "Documento"}</span>
                        {downloadingId === msg.id ? <RefreshCw className="w-3.5 h-3.5 animate-spin" /> : <span className="text-[10px] font-semibold">Baixar</span>}
                      </button>
                    )}
                    {/* Conteúdo/legenda */}
                    <div className="px-4 py-2.5">
                      {msg.type === "TEXT" && <p className="leading-relaxed whitespace-pre-wrap">{formatWhatsApp(msg.content)}</p>}
                      {/* Documento: a 1ª linha é o nome do arquivo; o resto é a legenda */}
                      {msg.type === "DOCUMENT" && msg.content.includes("\n") && (
                        <p className="leading-relaxed whitespace-pre-wrap">{formatWhatsApp(msg.content.slice(msg.content.indexOf("\n") + 1))}</p>
                      )}
                      {msg.type === "INTERACTIVE" && (() => {
                        // Bot: "texto\n\n[ Botão 1 ]  [ Botão 2 ]" · Cliente: título do botão que tocou
                        const m = msg.content.match(/^([\s\S]*?)\n*((?:\[ [^\]]+ \]\s*)+)$/);
                        const body = m ? m[1] : msg.content;
                        const buttons = m ? [...m[2].matchAll(/\[ ([^\]]+) \]/g)].map((b) => b[1]) : [];
                        return (
                          <>
                            {!isOut && <p className="text-[10px] font-semibold uppercase tracking-wide mb-1 text-muted-foreground">Tocou no botão</p>}
                            {body && <p className="leading-relaxed whitespace-pre-wrap">{formatWhatsApp(body)}</p>}
                            {buttons.length > 0 && (
                              <div className="flex flex-col gap-1 mt-2">
                                {buttons.map((b) => (
                                  <span key={b} className={`text-center text-xs font-medium rounded-lg py-1.5 ${isOut ? "bg-white/15" : "bg-gray-100"}`}>{b}</span>
                                ))}
                              </div>
                            )}
                          </>
                        );
                      })()}
                      {msg.type === "TEMPLATE" && (
                        <>
                          <p className={`text-[10px] font-semibold uppercase tracking-wide mb-1 ${isOut ? "text-white/70" : "text-muted-foreground"}`}>Template</p>
                          <p className="leading-relaxed whitespace-pre-wrap">{formatWhatsApp(msg.content)}</p>
                        </>
                      )}
                      {(msg.type === "IMAGE" || msg.type === "VIDEO") && msg.content && msg.content !== "[imagem]" && msg.content !== "[vídeo]" && !(msg.mediaUrl && msg.content === "[figurinha]") && (
                        <p className="leading-relaxed whitespace-pre-wrap text-xs mt-1 opacity-90">{formatWhatsApp(msg.content)}</p>
                      )}
                      <div className={`flex items-center justify-end gap-1 mt-0.5 ${isOut ? "text-white/70" : "text-muted-foreground"}`}>
                        {isOut && (msg.senderName === "IA" || msg.senderName === "IA·lembrete") && <span className="flex items-center gap-0.5 text-[10px] font-semibold" title={msg.senderName === "IA" ? "Respondida pela IA" : "Lembrete da IA: o cliente tinha parado de responder"}><Sparkles className="w-2.5 h-2.5" />{msg.senderName === "IA" ? "IA" : "IA · lembrete"}</span>}
                        <span className="text-[10px]">{new Date(msg.sentAt).toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" })}</span>
                        {isOut && (msg.errorCode ? (() => { const err = deliveryError(msg.errorCode, msg.errorMessage); return <span className="flex items-center gap-0.5 text-red-200 font-semibold cursor-help" title={err.title} onClick={(e) => { e.stopPropagation(); alert(err.title); }}><AlertCircle className="w-3 h-3" />{err.label}</span>; })() : msg.readAt ? <CheckCheck className="w-3 h-3 text-blue-700 dark:text-blue-300" /> : msg.deliveredAt ? <CheckCheck className="w-3 h-3" /> : <Check className="w-3 h-3" />)}
                      </div>
                    </div>
                  </div>
                  {/* Botão reply para mensagens outbound */}
                  {isOut && (
                    <button onClick={() => setReplyingTo(msg)}
                      className="opacity-0 group-hover:opacity-100 transition-opacity p-1 rounded-full bg-gray-100 hover:bg-gray-200 shrink-0 mb-1">
                      <svg className="w-3.5 h-3.5 text-gray-500" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M3 10h10a8 8 0 018 8v2M3 10l6 6m-6-6l6-6" />
                      </svg>
                    </button>
                  )}
                </div>
              </div>
            );
          })
        )}
      </div>

      <div className="bg-white border-t border-gray-200 px-3 py-3 shrink-0">
        {/* Preview de reply */}
        {replyingTo && (
          <div className="flex items-center gap-2 mb-2 px-3 py-2 bg-brand-50 border-l-4 border-brand-500 rounded-xl">
            <div className="flex-1 min-w-0">
              <p className="text-[10px] font-semibold text-brand-600 uppercase tracking-wide mb-0.5">
                {replyingTo.type === "IMAGE" ? "📷 Imagem" : replyingTo.type === "VIDEO" ? "🎥 Vídeo" : replyingTo.type === "AUDIO" ? "🎵 Áudio" : replyingTo.type === "DOCUMENT" ? "📄 Documento" : "Responder"}
              </p>
              <p className="text-xs text-gray-600 truncate">{replyingTo.content}</p>
            </div>
            <button onClick={() => setReplyingTo(null)} className="shrink-0 p-0.5 text-muted-foreground hover:text-gray-600">
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        )}
        {financeiroMode && (
          <div className={`mb-2 flex flex-wrap items-center gap-2 px-3 py-2 rounded-xl border text-xs ${aiState?.active ? "bg-red-50 border-red-300 text-red-800" : "bg-amber-50 border-amber-200 text-amber-800"}`} role="status">
            <span className="flex-1 min-w-[200px]">
              <strong>Conversa do Financeiro.</strong>{" "}
              {aiState?.active
                ? "A IA está ativa nesta conversa: pare a IA antes de falar de cobrança, para não misturar com atendimento automático."
                : "IA desligada para cobrança, do jeito certo. Não ligue IA nem bot nesta conversa."}
              {signature !== "Financeiro" && <> A assinatura atual não é Financeiro: troque antes de enviar.</>}
            </span>
            {signature !== "Financeiro" && (
              <button onClick={() => saveSignatures(signatures.includes("Financeiro") ? signatures : [...signatures, "Financeiro"], "Financeiro")}
                className="shrink-0 font-semibold px-2.5 py-1 rounded-full bg-amber-600 text-white hover:bg-amber-500">
                Usar assinatura Financeiro
              </button>
            )}
            {aiState?.active && (
              <button onClick={() => toggleAi()} disabled={aiBusy}
                className="shrink-0 font-bold px-3 py-1.5 rounded-full bg-red-600 text-white hover:bg-red-500 disabled:opacity-60">
                Parar a IA
              </button>
            )}
          </div>
        )}
        {aiState?.active && (
          <div className="mb-2 flex items-center gap-2 px-3 py-2 rounded-xl bg-brand-50 border border-brand-200 text-xs text-brand-800">
            <Sparkles className="w-3.5 h-3.5 shrink-0 text-brand-600" />
            <span className="flex-1 min-w-0">A IA está respondendo esta conversa. Se você escrever, ela para.</span>
            <button onClick={() => toggleAi()} disabled={aiBusy}
              className={financeiroMode
                ? "shrink-0 font-bold px-3 py-1.5 rounded-full bg-red-600 text-white hover:bg-red-500 disabled:opacity-60"
                : "shrink-0 font-semibold text-brand-700 hover:underline disabled:opacity-60"}>Parar</button>
          </div>
        )}
        {suggestion !== null && (
          <div className="mb-2 rounded-2xl border border-brand-200 bg-brand-50/60 p-3">
            <div className="flex items-center justify-between mb-1">
              <p className="flex items-center gap-1.5 text-sm font-semibold text-gray-800"><Sparkles className="w-4 h-4 text-brand-600" />Sugestão de resposta</p>
              <button onClick={() => { setSuggestion(null); setSuggestError(""); }} className="p-1 text-muted-foreground hover:text-gray-600"><X className="w-4 h-4" /></button>
            </div>
            <p className="text-[11px] text-gray-500 mb-2">Revise e clique em "Usar esta resposta". Nada é enviado sem você.</p>
            {suggesting ? (
              <div className="flex items-center gap-2 text-sm text-gray-500 py-3"><RefreshCw className="w-4 h-4 animate-spin" />Pensando…</div>
            ) : suggestError ? (
              <p className="text-sm text-red-600 py-2">{suggestError}</p>
            ) : (
              <textarea value={suggestion} onChange={(e) => setSuggestion(e.target.value)} rows={3}
                className="w-full resize-none bg-white text-gray-900 border border-gray-200 rounded-xl px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-brand-500" />
            )}
            <div className="flex gap-2 mt-2">
              <button onClick={applySuggestion} disabled={suggesting || !suggestion}
                className="px-3 py-1.5 text-xs font-semibold text-white bg-brand-600 rounded-xl hover:bg-brand-700 disabled:opacity-40">Usar esta resposta</button>
              <button onClick={() => requestSuggestion(suggestion || undefined)} disabled={suggesting}
                className="px-3 py-1.5 text-xs font-semibold text-brand-700 bg-white border border-brand-200 rounded-xl hover:bg-brand-50 disabled:opacity-40">Outra opção</button>
            </div>
          </div>
        )}
        {suggestion === null && (
          <div className="flex flex-wrap items-center gap-1 mb-2 text-xs font-semibold">
            {/* Sugerir resposta no lugar da antiga aba "Mensagem"; a nota interna liga e desliga no próprio botão */}
            {!noteMode && <button onClick={() => requestSuggestion()} title="A IA lê a conversa e sugere uma resposta (usa o que você já digitou)"
              className="flex items-center gap-1 px-3 py-1 text-brand-700 bg-brand-50 border border-brand-200 rounded-full hover:bg-brand-100">
              <Sparkles className="w-3.5 h-3.5" />Sugerir resposta
            </button>}
            <button onClick={() => { if (noteMode) { setNoteMode(false); } else { setNoteMode(true); setReplyingTo(null); } focusInput(); }}
              title={noteMode ? "Voltar a escrever para o cliente" : "Só a equipe vê. Não vai para o WhatsApp."}
              aria-pressed={noteMode}
              className={`flex items-center gap-1 px-3 py-1 rounded-full ${noteMode ? "bg-amber-50 text-amber-800 border border-amber-200 hover:bg-amber-100" : "text-gray-500 hover:bg-gray-100 border border-transparent"}`}>
              <StickyNote className="w-3.5 h-3.5" />Nota interna{noteMode && <X className="w-3.5 h-3.5 ml-0.5" />}
            </button>
            <div className="ml-auto flex flex-wrap items-center justify-end gap-1 sm:gap-1.5">
            {/* Assinatura: fica aqui em cima (como no Dobrei) para a caixa de texto ter a largura toda */}
            {/* O select fica invisível por cima: no celular ele tem fonte de 16px (evita o zoom do iPhone),
                então o que aparece é este botão pequeno — iniciais no celular, nome no computador */}
            <label title={signature ? `Assinatura: ${signature}` : "Assinatura: nome que aparece em negrito acima da mensagem"}
              className="relative flex items-center gap-1 rounded-full text-gray-600 hover:bg-gray-100 cursor-pointer focus-within:ring-2 focus-within:ring-brand-500 sm:pl-2.5 sm:pr-2 sm:py-1">
              <span className="sm:hidden w-7 h-7 rounded-full bg-gray-100 border border-gray-200 flex items-center justify-center text-[10px] font-bold text-gray-700">
                {signature ? signature.split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]).join("").toUpperCase() : <PenLine className="w-3.5 h-3.5" />}
              </span>
              <PenLine className="hidden sm:block w-3.5 h-3.5 shrink-0" />
              <span className="hidden sm:block max-w-[120px] truncate text-gray-700">{signature || "Sem assinatura"}</span>
              <ChevronDown className="hidden sm:block w-3 h-3 shrink-0 text-gray-400" />
              <select value={signature} onChange={(e) => handleSignatureChange(e.target.value)} aria-label="Assinatura"
                className="absolute inset-0 w-full h-full opacity-0 cursor-pointer">
                <option value="">Sem assinatura</option>
                {signatures.map((s) => <option key={s} value={s}>{s}</option>)}
                <option value="__add">+ Novo nome…</option>
                {signature && <option value="__remove">Remover "{signature}"</option>}
              </select>
            </label>
            {noteMode && (
              <label className="flex items-center gap-1 font-normal text-gray-500">
                Para:
                <span title="Escolha um colega para avisar no celular dele. O cliente não vê."
                  className="relative flex items-center gap-0.5 bg-amber-50 border border-amber-200 rounded-full pl-2 pr-1.5 py-0.5 text-xs font-semibold text-amber-800 focus-within:ring-2 focus-within:ring-amber-400">
                <span className="max-w-[110px] truncate">{noteRecipient || "Toda a equipe"}</span>
                <ChevronDown className="w-3 h-3 shrink-0" />
                <select value={noteRecipient} onChange={(e) => setNoteRecipient(e.target.value)} aria-label="Avisar quem"
                  className="absolute inset-0 w-full h-full opacity-0 cursor-pointer">
                  <option value="">Toda a equipe</option>
                  {signatures.filter((s) => s !== signature || s === noteRecipient).map((s) => <option key={s} value={s}>{s}</option>)}
                </select>
                </span>
              </label>
            )}
            {!noteMode && !isInstagram && <button onClick={() => setShowTemplate(true)} title="Enviar um template aprovado pela Meta"
              className="flex items-center gap-1 p-1.5 sm:px-2.5 sm:py-1 text-gray-600 bg-gray-50 border border-gray-200 rounded-full hover:bg-gray-100">
              <FileText className="w-3.5 h-3.5" /><span className="hidden sm:inline">Template</span>
            </button>}
            </div>
          </div>
        )}
        {!noteMode && isInstagram && windowClosed && (messages.length > 0 || !loadingMsgs) ? (
          <div className="rounded-2xl border border-amber-200 bg-amber-50 p-3 flex items-center gap-2">
            <Clock className="w-4 h-4 text-amber-600 shrink-0" />
            <p className="flex-1 text-sm text-amber-900">
              Passaram mais de 7 dias desde a última mensagem do contato no Direct. O Instagram só deixa responder depois que ele escrever de novo.
            </p>
          </div>
        ) : !noteMode && windowClosed && !writeAnyway && (messages.length > 0 || !loadingMsgs) ? (
          <div className="rounded-2xl border border-amber-200 bg-amber-50 p-3 flex flex-wrap items-center gap-2">
            <Clock className="w-4 h-4 text-amber-600 shrink-0" />
            <p className="flex-1 min-w-[180px] text-sm text-amber-900">
              Fora da janela de 24h: o contato não falou com você nesse período. O WhatsApp só permite enviar um template aprovado.
            </p>
            <button onClick={() => setShowTemplate(true)}
              className="flex items-center gap-1.5 px-3 py-2 text-sm font-semibold text-white bg-brand-600 rounded-xl hover:bg-brand-700">
              <FileText className="w-4 h-4" />Enviar template
            </button>
            <button onClick={() => setWriteAnyway(true)} className="text-xs text-amber-800 underline">Escrever mesmo assim</button>
          </div>
        ) : (<>
        {humanAgentWindow && !noteMode && (
          <p className="text-[11px] text-amber-700 bg-amber-50 border border-amber-200 rounded-xl px-3 py-1.5 mb-1.5">
            Fora das 24h: a resposta vai com a tag de atendimento humano do Instagram (vale até 7 dias depois da última mensagem do contato).
          </p>
        )}
        {pendingFile && !noteMode && (
          <div className="flex items-center gap-3 mb-2 p-2 pr-3 bg-gray-50 border border-gray-200 rounded-2xl">
            {pendingFile.previewUrl && pendingFile.file.type.startsWith("image/") ? (
              <img src={pendingFile.previewUrl} alt="" className="w-14 h-14 rounded-xl object-cover shrink-0" />
            ) : pendingFile.previewUrl ? (
              <video src={pendingFile.previewUrl} className="w-14 h-14 rounded-xl object-cover shrink-0 bg-black" muted />
            ) : (
              <div className="w-14 h-14 rounded-xl bg-white border border-gray-200 flex items-center justify-center text-muted-foreground shrink-0">
                <FileText className="w-6 h-6" />
              </div>
            )}
            <div className="flex-1 min-w-0">
              <p className="text-sm font-semibold text-gray-800 truncate">{pendingFile.file.name}</p>
              <p className="text-xs text-gray-500">
                {pendingFile.file.size < 1024 * 1024 ? `${Math.max(1, Math.round(pendingFile.file.size / 1024))} KB` : `${(pendingFile.file.size / 1024 / 1024).toFixed(1)} MB`}
                {" · "}escreva uma legenda (opcional) e envie
              </p>
            </div>
            <button onClick={clearPendingFile} title="Remover anexo" className="p-1.5 text-muted-foreground hover:text-red-500 rounded-full hover:bg-white">
              <X className="w-4 h-4" />
            </button>
          </div>
        )}
        <div className="flex items-end gap-2">
          <input
            ref={fileInputRef}
            type="file"
            accept="image/*,video/*,application/pdf,.doc,.docx,.xls,.xlsx"
            className="hidden"
            onChange={handleFileChange}
          />
          {recording ? (
            <div className="flex-1 min-w-0 flex items-center gap-3 h-[42px] bg-red-50 border border-red-200 rounded-2xl px-4 text-sm text-red-700">
              <span className="w-2.5 h-2.5 rounded-full bg-red-500 animate-pulse" />
              <span className="font-semibold tabular-nums">{Math.floor(recordSeconds / 60)}:{String(recordSeconds % 60).padStart(2, "0")}</span>
              {holdMode ? (
                <span className="text-xs text-red-500 truncate select-none transition-opacity"
                  style={{ transform: `translateX(${dragX}px)`, opacity: 1 - Math.min(0.7, -dragX / CANCEL_DRAG_PX) }}>
                  ‹ Arraste para cancelar
                </span>
              ) : (
                <span className="text-xs text-red-500 truncate">Gravando áudio…</span>
              )}
              <button onClick={() => stopRecording(true)} title="Descartar áudio" className="ml-auto shrink-0 p-1 text-red-600 dark:text-red-400 hover:text-red-600">
                <Trash2 className="w-4 h-4" />
              </button>
            </div>
          ) : (
          <div className={`flex-1 min-w-0 flex items-end border rounded-3xl focus-within:ring-2 ${noteMode ? "bg-amber-50 border-amber-200 focus-within:ring-amber-400" : "bg-gray-50 border-gray-200 focus-within:ring-brand-500"}`}>
          {/* Emoji só no computador: no celular o teclado já tem */}
          <div className="relative hidden sm:block" ref={emojiPickerRef}>
            <button
              onClick={() => setShowEmojiPicker(v => !v)} title="Emoji"
              className="p-2.5 text-muted-foreground hover:text-gray-600"
            >
              <Smile className="w-5 h-5" />
            </button>
            {showEmojiPicker && (
              <div className="absolute bottom-12 left-0 bg-white rounded-2xl shadow-xl border border-gray-100 p-3 z-20 w-64">
                <div className="grid grid-cols-8 gap-1">
                  {COMMON_EMOJIS.map((emoji) => (
                    <button
                      key={emoji}
                      onClick={() => { setNewMessage(prev => prev + emoji); setShowEmojiPicker(false); }}
                      className="text-xl hover:bg-gray-100 rounded-lg p-1 transition-colors"
                    >
                      {emoji}
                    </button>
                  ))}
                </div>
              </div>
            )}
          </div>
          <textarea value={newMessage} onChange={handleMessageChange} onKeyDown={handleKeyDown} onPaste={handlePaste}
            placeholder={noteMode ? (noteRecipient ? `Para ${noteRecipient}: o cliente não vê` : "Nota: só a equipe vê") : pendingFile ? "Adicione uma legenda..." : replyingTo ? "Digite sua resposta..." : "Digite uma mensagem..."}
            ref={textareaRef} data-autogrow rows={1} className="flex-1 min-w-0 resize-none bg-transparent text-gray-900 placeholder:text-muted-foreground pl-4 sm:pl-1 pr-1 py-2.5 text-sm focus:outline-none max-h-60 overflow-y-auto" style={{ minHeight: "40px" }} />
          {!noteMode && (
            <button
              onClick={() => fileInputRef.current?.click()}
              disabled={sendingMedia || isInstagram}
              title={isInstagram ? "Envio de arquivos pelo Instagram ainda não está disponível no CRM" : "Anexar arquivo"}
              className="shrink-0 p-2.5 text-muted-foreground hover:text-gray-600 disabled:opacity-40"
            >
              <Paperclip className="w-5 h-5" />
            </button>
          )}
          </div>
          )}
          {noteMode ? (
            <button onClick={saveNote} disabled={!newMessage.trim() || savingNote} title={noteRecipient ? `Avisar ${noteRecipient}` : "Salvar nota"}
              className="flex items-center gap-1.5 px-3 py-2.5 bg-amber-500 text-white text-xs font-semibold rounded-2xl hover:bg-amber-600 disabled:opacity-40 transition-colors">
              {savingNote ? <RefreshCw className="w-4 h-4 animate-spin" /> : <StickyNote className="w-4 h-4" />}{noteRecipient ? "Enviar" : "Salvar nota"}
            </button>
          ) : recording ? (
            <button key="mic" onPointerDown={handleMicPointerDown} onClick={handleMicClick} onContextMenu={(e) => e.preventDefault()}
              title={holdMode ? "Solte para enviar" : "Parar e enviar áudio"}
              style={{ touchAction: "none", WebkitTouchCallout: "none", WebkitUserSelect: "none", userSelect: "none" }}
              className={`shrink-0 p-2.5 bg-brand-600 text-white rounded-full hover:bg-brand-700 transition-all ${holdMode ? "scale-125" : ""}`}>
              <Send className="w-4 h-4" />
            </button>
          ) : pendingFile ? (
            <button onClick={sendPendingFile} disabled={sendingMedia} title="Enviar anexo" className="p-2.5 bg-brand-600 text-white rounded-full hover:bg-brand-700 disabled:opacity-40 transition-colors">
              <Send className="w-4 h-4" />
            </button>
          ) : !newMessage.trim() ? (
            <button key="mic" onPointerDown={handleMicPointerDown} onClick={handleMicClick} onContextMenu={(e) => e.preventDefault()} disabled={sendingMedia}
              title="Toque para gravar ou segure e solte para enviar"
              style={{ touchAction: "none", WebkitTouchCallout: "none", WebkitUserSelect: "none", userSelect: "none" }}
              className="shrink-0 p-2.5 bg-brand-600 text-white rounded-full hover:bg-brand-700 disabled:opacity-40 transition-colors">
              {sendingMedia ? <RefreshCw className="w-4 h-4 animate-spin" /> : <Mic className="w-4 h-4" />}
            </button>
          ) : (
            <button onClick={sendMessage} disabled={sending} className="p-2.5 bg-brand-600 text-white rounded-full hover:bg-brand-700 disabled:opacity-40 transition-colors">
              <Send className="w-4 h-4" />
            </button>
          )}
        </div>
        </>)}
      </div>
      {showTemplate && (
        <SendTemplateModal conversationId={selected.id} contactName={selected.contact?.name}
          onClose={() => setShowTemplate(false)}
          onSent={(msg) => { forceScrollRef.current = true; setMessages((prev) => [...prev, msg]); }} />
      )}
    </div>
  ) : (
    <div className="flex-1 hidden lg:flex flex-col items-center justify-center bg-gray-50 text-muted-foreground">
      <MessageCircle className="w-12 h-12 mb-3 opacity-30" />
      <p className="text-sm font-medium">Selecione uma conversa</p>
      <p className="text-xs mt-1 opacity-70">Mensagens do WhatsApp aparecem aqui automaticamente</p>
    </div>
  );

  // ── Info Panel ────────────────────────────────────────────────────────────
  const openEditContact = () => {
    if (!selected) return;
    setEditName(selected.contact.name);
    setEditPhone(selected.contact.phone ?? "");
    setEditInstagram(selected.contact.instagramHandle ?? "");
    setEditingContact(true);
  };

  const InfoPanel = selected ? (
    <aside className="w-full lg:w-64 flex flex-col bg-white h-full border-l border-gray-200 overflow-y-auto shrink-0">
      <div className="flex items-center gap-3 px-4 py-3 border-b border-gray-100 lg:hidden">
        <button onClick={() => setMobileView("chat")} className="p-1.5 -ml-1 rounded-xl hover:bg-gray-100 text-gray-500"><ArrowLeft className="w-5 h-5" /></button>
        <span className="font-semibold text-gray-800 text-sm">Info do contato</span>
      </div>
      <div className="p-4 border-b border-gray-100 text-center">
        <div className="w-12 h-12 rounded-full bg-brand-100 text-brand-600 font-bold text-lg flex items-center justify-center mx-auto mb-2">{selected.contact.name.charAt(0)}</div>
        <h2 className="font-bold text-gray-900 text-sm">{selected.contact.name}</h2>
        {selected.contact.phone && <p className="text-xs text-muted-foreground mt-0.5">{displayPhone(selected.contact.phone)}</p>}
        {selected.contact.instagramHandle && (
          <a href={`https://instagram.com/${selected.contact.instagramHandle}`} target="_blank" rel="noreferrer" className="text-xs text-pink-600 hover:underline mt-0.5 block">@{selected.contact.instagramHandle}</a>
        )}
        {contactInfo && (
          <div className="mt-3">
            {/* Lead ↔ Cliente: um clique troca o tipo do contato */}
            <div className="inline-flex rounded-full bg-gray-100 p-0.5 text-xs font-semibold">
              <button onClick={() => contactInfo.type !== "LEAD" && patchContact({ type: "LEAD" })}
                className={`px-3 py-1 rounded-full transition-colors ${contactInfo.type === "LEAD" ? "bg-white text-gray-800 shadow-sm" : "text-muted-foreground hover:text-gray-600"}`}>Lead</button>
              <button onClick={() => contactInfo.type !== "CLIENT" && patchContact({ type: "CLIENT" })}
                className={`px-3 py-1 rounded-full transition-colors flex items-center gap-1 ${contactInfo.type === "CLIENT" ? "bg-green-500 text-white shadow-sm" : "text-muted-foreground hover:text-gray-600"}`}>
                <BadgeCheck className="w-3.5 h-3.5" />Cliente
              </button>
            </div>
            {contactInfo.type === "CLIENT" && (
              <div className="mt-2 space-y-1">
                {contactInfo.contracts?.map((ct) => (
                  <p key={ct.id} className="text-xs text-gray-700"><span className="font-semibold">{ct.clientName}</span> · {SERVICE_LABEL[ct.serviceType] ?? ct.serviceType}</p>
                ))}
                {contactInfo.clientSince && <p className="text-[11px] text-muted-foreground">Cliente desde {new Date(contactInfo.clientSince).toLocaleDateString("pt-BR")}</p>}
              </div>
            )}
          </div>
        )}
        <div className="flex gap-2 mt-3">
          <Link href={`/dashboard/contatos/${selected.contact.id}`} className="flex-1 py-1.5 text-xs font-semibold text-brand-600 border border-brand-200 rounded-lg hover:bg-brand-50">Ver Perfil</Link>
          <button
            onClick={openEditContact}
            className="flex-1 py-1.5 text-xs font-semibold text-gray-600 border border-gray-200 rounded-lg hover:bg-gray-50"
          >Editar</button>
        </div>
      </div>
      <ContactFunnel key={selected.contact.id} contactId={selected.contact.id} onChanged={reloadContact} />
      {contactInfo && (() => {
        const ig = contactInfo.instagramHandle ? igHandle(contactInfo.instagramHandle) : "";
        const utms = [contactInfo.utmSource, contactInfo.utmMedium, contactInfo.utmCampaign].filter((v) => v && v !== "-");
        const rows: { label: string; value: ReactNode }[] = [];
        if (ig) rows.push({ label: "Instagram", value: (
          <a href={`https://instagram.com/${ig}`} target="_blank" rel="noopener noreferrer" className="text-pink-600 hover:underline flex items-center gap-1 min-w-0">
            <Instagram className="w-3.5 h-3.5 shrink-0" /><span className="truncate">@{ig}</span>
          </a>) });
        else rows.push({ label: "Instagram", value: (
          <button onClick={openEditContact} className="text-muted-foreground hover:text-pink-600 flex items-center gap-1">
            <Instagram className="w-3.5 h-3.5 shrink-0" />Adicionar @
          </button>) });
        if (contactInfo.email) rows.push({ label: "E-mail", value: (
          <a href={`mailto:${contactInfo.email}`} className="text-brand-600 hover:underline flex items-center gap-1 min-w-0">
            <Mail className="w-3.5 h-3.5 shrink-0" /><span className="truncate">{contactInfo.email}</span>
          </a>) });
        if (contactInfo.monthlyRevenue) rows.push({ label: "Faturamento", value: contactInfo.monthlyRevenue });
        if (contactInfo.saleModel) rows.push({ label: "Modelo de venda", value: contactInfo.saleModel });
        if (utms.length) rows.push({ label: "Origem", value: utms.join(" / ") });
        if (contactInfo.adHeadline) rows.push({ label: "Anúncio", value: contactInfo.adSourceUrl
          ? <a href={contactInfo.adSourceUrl} target="_blank" rel="noopener noreferrer" className="text-brand-600 hover:underline flex items-center gap-1 min-w-0"><Megaphone className="w-3.5 h-3.5 shrink-0" /><span className="truncate">{contactInfo.adHeadline}</span></a>
          : contactInfo.adHeadline });
        return rows.length > 0 && (
          <div className="p-4 border-b border-gray-100 space-y-2.5">
            <p className="text-xs font-semibold text-gray-500 uppercase tracking-wide">Dados do lead</p>
            {rows.map((r) => (
              <div key={r.label} className="min-w-0">
                <p className="text-[11px] text-muted-foreground">{r.label}</p>
                <div className="text-xs font-medium text-gray-700 break-words">{r.value}</div>
              </div>
            ))}
          </div>
        );
      })()}
      <div className="p-4 border-b border-gray-100">
        <p className="text-xs font-semibold text-gray-500 uppercase tracking-wide mb-2">Tags</p>
        <div className="flex flex-wrap gap-1.5">
          {(contactInfo?.tags ?? selected.contact.tags ?? []).map((tag) => (
            <span key={tag} className="group text-xs bg-brand-50 text-brand-700 border border-brand-100 pl-2 pr-1 py-1 rounded-full flex items-center gap-0.5">
              {tag}
              {contactInfo && (
                <button onClick={() => patchContact({ tags: contactInfo.tags.filter((t) => t !== tag) })} title="Remover tag"
                  className="p-0.5 rounded-full text-brand-300 hover:text-brand-700 hover:bg-brand-100"><X className="w-3 h-3" /></button>
              )}
            </span>
          ))}
          {contactInfo && (
            <input value={newTag} onChange={(e) => setNewTag(e.target.value)}
              onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); addTag(); } if (e.key === "Escape") setNewTag(""); }}
              onBlur={addTag} placeholder="+ tag"
              className="text-xs text-gray-900 placeholder:text-muted-foreground w-20 focus:w-full px-2 py-1 rounded-full border border-dashed border-gray-200 focus:border-brand-300 focus:outline-none bg-transparent transition-all" />
          )}
        </div>
      </div>
      <div className="p-4 space-y-2.5">
        <p className="text-xs font-semibold text-gray-500 uppercase tracking-wide">Conversa</p>
        <div className="flex justify-between"><span className="text-xs text-muted-foreground">Canal</span><div className="flex items-center gap-1">{channelIcon(selected.channel)}<span className="text-xs font-medium text-gray-700">{selected.channel}</span></div></div>
        <div className="flex justify-between"><span className="text-xs text-muted-foreground">Iniciada</span><span className="text-xs font-medium text-gray-700">{new Date(selected.createdAt).toLocaleDateString("pt-BR")}</span></div>
      </div>
    </aside>
  ) : null;

  return (
    <div className="flex h-full overflow-hidden">
      {/* Desktop: 3 colunas */}
      {isDesktop ? (
        <div className="flex w-full h-full">
          {ConvList}
          {ChatPanel}
          {selected && infoOpen && InfoPanel}
        </div>
      ) : (
        /* Mobile: 1 coluna por vez */
        <div className="flex flex-col w-full h-full" onTouchStart={onSwipeStart} onTouchEnd={onSwipeEnd}>
          {mobileView === "list" && ConvList}
          {mobileView === "chat" && ChatPanel}
          {mobileView === "info" && InfoPanel}
        </div>
      )}

      {/* Confirmar: IA responde sozinha nesta conversa */}
      {aiConfirm && selected && (
        <div className="fixed inset-0 bg-black/40 backdrop-blur-sm z-50 flex items-end sm:items-center justify-center sm:p-4"
          onMouseDown={(e) => { if (e.target === e.currentTarget) setAiConfirm(false); }}
          onKeyDown={(e) => { if (e.key === "Escape") setAiConfirm(false); }}>
          <div role="dialog" aria-modal="true" aria-labelledby="ai-confirm-title"
            className="bg-white w-full sm:max-w-sm rounded-t-3xl sm:rounded-3xl shadow-2xl p-6">
            <div className="w-12 h-12 rounded-2xl bg-brand-50 text-brand-600 flex items-center justify-center">
              <Sparkles className="w-6 h-6" />
            </div>
            <h2 id="ai-confirm-title" className="mt-4 text-base font-bold text-gray-900">
              Ligar a IA com {selected.contact?.name?.split(" ")[0] || "este contato"}?
            </h2>
            <p className="mt-1 text-sm text-gray-500">Ela responde sozinha nesta conversa, seguindo o roteiro e a base do Agente de IA.</p>
            <ul className="mt-4 space-y-2.5 text-sm text-gray-700">
              <li className="flex gap-2.5"><Clock className="w-4 h-4 mt-0.5 text-brand-500 shrink-0" />Responde em poucos segundos, em mensagens curtas.</li>
              <li className="flex gap-2.5"><X className="w-4 h-4 mt-0.5 text-brand-500 shrink-0" />Para na hora quando alguém da equipe escrever.</li>
              <li className="flex gap-2.5"><StickyNote className="w-4 h-4 mt-0.5 text-brand-500 shrink-0" />Quando precisar da equipe, sai e deixa uma nota com o resumo.</li>
            </ul>
            <div className="mt-6 flex gap-2">
              <button onClick={() => setAiConfirm(false)} className="flex-1 px-4 py-2.5 rounded-full text-sm font-semibold text-gray-600 bg-gray-100 hover:bg-gray-200">Cancelar</button>
              <button autoFocus onClick={() => toggleAi(true)} disabled={aiBusy}
                className="flex-1 px-4 py-2.5 rounded-full text-sm font-semibold text-white bg-brand-600 hover:bg-brand-700 disabled:opacity-50 inline-flex items-center justify-center gap-1.5">
                <Sparkles className="w-4 h-4" />Ligar a IA
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Modal Editar Contato */}
      {editingContact && selected && (
        <div className="fixed inset-0 bg-black/40 backdrop-blur-sm z-50 flex items-center justify-center p-4">
          <div className="bg-white rounded-3xl shadow-2xl w-full max-w-sm p-6">
            <h2 className="text-base font-bold text-gray-900 mb-4">Editar contato</h2>
            <div className="space-y-3">
              <div>
                <label className="block text-xs font-medium text-gray-700 mb-1">Nome</label>
                <input
                  type="text"
                  value={editName}
                  onChange={(e) => setEditName(e.target.value)}
                  className="w-full text-sm text-gray-900 bg-white border border-gray-200 rounded-xl px-3 py-2 focus:outline-none focus:ring-2 focus:ring-brand-500"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-gray-700 mb-1">Telefone (com DDI, ex: +5592985672491)</label>
                <input
                  type="text"
                  value={editPhone}
                  onChange={(e) => setEditPhone(e.target.value)}
                  placeholder="+5585989011558"
                  className="w-full text-sm text-gray-900 bg-white border border-gray-200 rounded-xl px-3 py-2 focus:outline-none focus:ring-2 focus:ring-brand-500"
                />
                {(editPhone.startsWith("lid:") || editPhone.includes("@lid")) && (
                  <p className="text-xs text-orange-600 mt-1">⚠️ Digite o número real para poder enviar mensagens</p>
                )}
              </div>
              <div>
                <label className="block text-xs font-medium text-gray-700 mb-1">Instagram</label>
                <input
                  type="text"
                  value={editInstagram}
                  onChange={(e) => setEditInstagram(e.target.value)}
                  placeholder="@marca"
                  className="w-full text-sm text-gray-900 bg-white border border-gray-200 rounded-xl px-3 py-2 focus:outline-none focus:ring-2 focus:ring-brand-500"
                />
              </div>
            </div>
            <div className="flex gap-2 mt-5">
              <button onClick={() => setEditingContact(false)} className="flex-1 py-2 text-sm text-gray-600 border border-gray-200 rounded-xl hover:bg-gray-50">Cancelar</button>
              <button
                onClick={saveContact}
                disabled={savingContact || !editName.trim()}
                className="flex-1 py-2 text-sm font-semibold text-white bg-brand-600 rounded-xl hover:bg-brand-700 disabled:opacity-50"
              >{savingContact ? "Salvando..." : "Salvar"}</button>
            </div>
          </div>
        </div>
      )}

      {/* Lightbox */}
      {lightboxUrl && (
        <div
          className="fixed inset-0 bg-black/95 z-50 flex items-center justify-center p-4"
          onClick={() => setLightboxUrl(null)}
        >
          <button className="absolute top-4 right-4 text-white/70 hover:text-white p-2" onClick={() => setLightboxUrl(null)}>
            <X className="w-6 h-6" />
          </button>
          <img
            src={lightboxUrl}
            alt="imagem"
            className="max-w-full max-h-full object-contain rounded-xl"
            onClick={(e) => e.stopPropagation()}
          />
        </div>
      )}

      {/* Modal Nova Conversa */}
      {showNewConv && (
        <div className="fixed inset-0 bg-black/40 backdrop-blur-sm z-50 flex items-center justify-center p-4">
          <div className="bg-white rounded-3xl shadow-2xl w-full max-w-sm p-6">
            <div className="flex items-center justify-between mb-5">
              <h2 className="text-base font-bold text-gray-900">Nova Conversa</h2>
              <button onClick={() => setShowNewConv(false)} className="p-1.5 rounded-xl hover:bg-gray-100">
                <X className="w-4 h-4 text-muted-foreground" />
              </button>
            </div>
            <div className="space-y-3">
              <div>
                <label className="text-xs font-medium text-gray-600 block mb-1">WhatsApp *</label>
                <input value={newConvPhone} onChange={(e) => setNewConvPhone(e.target.value)}
                  placeholder="+55 85 99999-9999"
                  className="w-full px-3 py-2.5 text-sm text-gray-900 bg-white border border-gray-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-brand-500" />
              </div>
              <div>
                <label className="text-xs font-medium text-gray-600 block mb-1">Nome (opcional)</label>
                <input value={newConvName} onChange={(e) => setNewConvName(e.target.value)}
                  placeholder="Nome do contato"
                  className="w-full px-3 py-2.5 text-sm text-gray-900 bg-white border border-gray-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-brand-500" />
              </div>
              <div>
                <label className="text-xs font-medium text-gray-600 block mb-1">Primeira mensagem (opcional)</label>
                <textarea value={newConvMessage} onChange={(e) => setNewConvMessage(e.target.value)}
                  placeholder="Olá! Vi seu cadastro em nosso site..."
                  rows={3}
                  className="w-full px-3 py-2.5 text-sm text-gray-900 bg-white border border-gray-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-brand-500 resize-none" />
              </div>
            </div>
            <div className="flex gap-3 mt-5">
              <button onClick={() => setShowNewConv(false)}
                className="flex-1 py-2.5 text-sm font-medium text-gray-600 border border-gray-200 rounded-xl hover:bg-gray-50">
                Cancelar
              </button>
              <button onClick={startConversation} disabled={!newConvPhone.trim() || startingConv}
                className="flex-1 py-2.5 text-sm font-semibold text-white bg-brand-600 rounded-xl hover:bg-brand-700 disabled:opacity-50">
                {startingConv ? "Iniciando..." : "Iniciar"}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

export default function ConversasPage() {
  return (
    <Suspense fallback={
      <div className="flex items-center justify-center h-full text-muted-foreground">
        <RefreshCw className="w-6 h-6 animate-spin" />
      </div>
    }>
      <ConversasInner />
    </Suspense>
  );
}
