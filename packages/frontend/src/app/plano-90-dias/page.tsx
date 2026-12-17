"use client";

import { Suspense, useEffect, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import {
  ArrowRight, CalendarDays, Camera, Check, ChevronDown, Clapperboard, Compass,
  Layers, Link2, MapPin, MessageSquareText, ShieldCheck, Sparkles, Target,
  Timer, Users, X, Zap,
} from "lucide-react";

interface Offer {
  price: number;
  fullPrice: number;
  expiresAt: string;
  active: boolean;
}

interface Info {
  productName: string;
  price: number;
  deliveryHours: number;
  offer?: Offer | null;
}

const LIME = "#B5FB3D";
const FALLBACK: Info = { productName: "Plano de Conteúdo 90 Dias", price: 297, deliveryHours: 24 };
const IMG = "/plano-90-dias";
const brl = (v: number) =>
  v.toLocaleString("pt-BR", { style: "currency", currency: "BRL", minimumFractionDigits: v % 1 ? 2 : 0 });
const brl2 = (v: number) =>
  v.toLocaleString("pt-BR", { style: "currency", currency: "BRL", minimumFractionDigits: 2 });

const LOGOS = [
  { src: "https://duacriativa.com/client-logo-1.png", alt: "Logo de marca cliente da Dua" },
  { src: "https://duacriativa.com/client-logo-2.png", alt: "Logo de marca cliente da Dua" },
  { src: "https://duacriativa.com/client-logo-3.png", alt: "Logo de marca cliente da Dua" },
  { src: "https://duacriativa.com/client-logo-4.png", alt: "Logo de marca cliente da Dua" },
  { src: "https://duacriativa.com/client-logo-5.png", alt: "Logo de marca cliente da Dua" },
  { src: "https://duacriativa.com/IMG_9361-removebg-preview.png", alt: "Logo de marca cliente da Dua" },
  { src: "https://duacriativa.com/images-removebg-preview.png", alt: "Logo de marca cliente da Dua" },
  { src: "https://duacriativa.com/MYSLA%20vinho.png", alt: "Logo da Mysla, cliente da Dua" },
  { src: "https://duacriativa.com/logo%20amofrozinha%20pink.png", alt: "Logo da Amo Frozinha, cliente da Dua" },
  { src: "https://duacriativa.com/ID%20VISUAL%20NARA%20PAIVA_LOGO%20PRINCIPAL%20FUNDO%20CLARO%20RETANGULAR_SEM%20FUNDO.png", alt: "Logo da Nara Paiva, cliente da Dua" },
  { src: "https://duacriativa.com/LOGO-AMICHE---2024---PNG---BLACK.png", alt: "Logo da Amiche, cliente da Dua" },
  { src: "https://duacriativa.com/NOVA%20MARCA-VERMELHA.png", alt: "Logo de marca cliente da Dua" },
];

const PAINS = [
  "Você abre o Instagram, olha para a tela e não sabe o que postar hoje",
  "Posta quando sobra tempo, e o feed fica semanas parado",
  "Copia o que a concorrente fez e a sua marca perde a cara própria",
  "Tem peça boa no estoque, mas ninguém vê porque o conteúdo não mostra",
  "Depende de data comemorativa para vender alguma coisa",
  "Stories só aparecem quando tem promoção, e a audiência esfria",
];

const PHASES = [
  {
    tag: "Mês 1 · Fundação",
    weeks: "Semanas 1 a 4",
    img: `${IMG}/andira-salina.jpg`,
    alt: "Campanha Salina da Andirá, cliente de social media da Dua",
    items: [
      "Posicionamento e bio pronta para publicar",
      "Pilares de conteúdo definidos para a sua marca",
      "Primeiros posts que apresentam a marca do jeito certo",
      "Lista de espera ou canal de venda organizado desde o início",
    ],
  },
  {
    tag: "Mês 2 · Desejo",
    weeks: "Semanas 5 a 8",
    img: `${IMG}/mare-azul.jpg`,
    alt: "Campanha da Maré Fitness, cliente de social media da Dua",
    items: [
      "Conteúdo que mostra caimento, tecido e uso real das peças",
      "Sequências de Stories que geram conversa no direct",
      "Prova social e bastidores na medida certa",
      "Criadoras pequenas e parcerias locais entrando no jogo",
    ],
  },
  {
    tag: "Mês 3 · Venda",
    weeks: "Semanas 9 a 12",
    img: `${IMG}/feja-vinho.jpg`,
    alt: "Look da Fêja, cliente de social media da Dua",
    items: [
      "Expectativa construída para coleção, reposição ou abertura",
      "Campanha de venda com palavra-chave e lista aquecida",
      "Ofertas apresentadas sem parecer liquidação desesperada",
      "Leitura dos números e ajuste do que funcionou",
    ],
  },
];

const INCLUDED = [
  { icon: Compass, t: "Estratégia e bio pronta", d: "Posicionamento, público e tom de voz, com a bio escrita para publicar." },
  { icon: Link2, t: "Referências com vídeos clicáveis", d: "Pesquisa de marcas do seu nicho com links reais para você gravar com segurança." },
  { icon: Layers, t: "Pilares de conteúdo", d: "Os assuntos da marca na proporção certa para engajar e vender." },
  { icon: CalendarDays, t: "Calendário de 12 semanas", d: "Feed e Stories semana a semana: o que postar, em que formato e em que dia." },
  { icon: Clapperboard, t: "Roteiros de Reels", d: "Roteiros prontos para gravar com o celular, com gancho, cenas e chamada." },
  { icon: MessageSquareText, t: "Legendas prontas", d: "Legendas no tom da sua marca, com chamada para ação." },
  { icon: Sparkles, t: "Sequências de Stories e TikTok", d: "Stories escritos tela a tela e o reaproveitamento dos vídeos no TikTok." },
  { icon: Users, t: "Além do feed", d: "Influenciadoras pequenas, parcerias locais e eventos para sair da bolha do feed." },
  { icon: Camera, t: "Checklists de execução", d: "Gravação, publicação e operação mínima antes de abrir a venda." },
  { icon: Target, t: "Metas mês a mês", d: "Metas de 90 dias com números para acompanhar toda semana." },
];

const FEEDS = [
  {
    img: `${IMG}/feed-amiche.jpg`,
    name: "Amiche",
    niche: "moda feminina",
    alt: "Feed completo da Amiche, grade de posts de moda feminina em vermelho e branco planejada pela Dua",
    d: "Grade em vermelho e branco, coleção apresentada com ritmo e identidade em cada post.",
  },
  {
    img: `${IMG}/feed-alit.jpg`,
    name: "Alit",
    niche: "moda fitness",
    alt: "Feed completo da Alit, grade de posts de moda fitness com produto, corpo e detalhe planejada pela Dua",
    d: "Produto, corpo e detalhe alternando na medida certa, sem feed repetido nem foto solta.",
  },
];

const WEEK = [
  ["Segunda", "Reel de bastidor", "A fundadora mostra a peça nova e conta por que ela existe."],
  ["Quarta", "Carrossel de caimento", "A mesma peça em corpos e tamanhos diferentes, com medidas na legenda."],
  ["Sexta", "Reel de venda", "Look completo com preço, tamanhos e palavra-chave para entrar na lista."],
  ["Todo dia", "Stories escritos", "Sequência pronta: enquete, provador, bastidor e chamada para o direct."],
];

const FAQS = [
  ["Estou começando do zero. Serve para mim?", "Serve. O plano foi feito para marca em lançamento ou com perfil parado: a primeira fase organiza bio, pilares e os primeiros posts, sem exigir audiência prévia."],
  ["Já vendo hoje. Ainda faz sentido?", "Faz. Se a venda depende de improviso e data comemorativa, o plano coloca sequência nos 90 dias e mostra onde o conteúdo está deixando dinheiro na mesa."],
  ["Preciso aparecer nos vídeos?", "Aparecer ajuda muito, e o plano traz roteiros pensados para a dona da marca. Se você não quer aparecer, há alternativas com provador, mãos, bastidor e criadoras pequenas."],
  ["Minha equipe é pequena, ou sou só eu. Dou conta?", "O ritmo é de 3 posts por semana e Stories quase todo dia, com roteiro e legenda prontos. A ideia é executar sem pensar no que postar, não virar refém do celular."],
  ["Em quanto tempo recebo?", "Em até 24h depois da confirmação do pagamento, em PDF no seu WhatsApp. O questionário leva cerca de 6 minutos."],
  ["Como é o pagamento?", "Pagamento único no Pix, sem mensalidade. O QR Code aparece no final do questionário e a confirmação é na hora."],
  ["O plano é personalizado mesmo?", "É feito a partir das suas respostas e do seu Instagram: suas peças, sua cidade, seus concorrentes e sua data de lançamento. Não é calendário genérico copiado para todo mundo."],
  ["Em que formato eu recebo?", "Um PDF completo e organizado, com calendário, roteiros, legendas, sequências de Stories, referências clicáveis e checklists para usar no dia a dia."],
];

function Phone({ src, alt, badge, className = "", badgeClassName = "" }: { src: string; alt: string; badge?: string; className?: string; badgeClassName?: string }) {
  return (
    <div className={`relative mx-auto w-full max-w-[260px] ${className}`}>
      {badge ? (
        <span className={`absolute -top-3 left-1/2 z-10 -translate-x-1/2 whitespace-nowrap rounded-full bg-neutral-950 px-2.5 py-1.5 text-[10px] font-bold text-white shadow-lg sm:px-3 sm:text-xs ${badgeClassName}`}>
          {badge}
        </span>
      ) : null}
      <div className="overflow-hidden rounded-[2rem] border-[6px] border-neutral-950 bg-neutral-950 shadow-2xl">
        <div className="aspect-[9/16] w-full overflow-hidden">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={src} alt={alt} className="h-full w-full object-cover" loading="lazy" />
        </div>
      </div>
    </div>
  );
}

/** Tempo que falta até o fim da oferta, atualizado a cada segundo. */
function useCountdown(until?: string) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!until) return;
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, [until]);
  if (!until) return null;
  const ms = new Date(until).getTime() - now;
  if (ms <= 0) return "";
  const h = Math.floor(ms / 3600_000);
  const m = Math.floor((ms % 3600_000) / 60_000);
  const sec = Math.floor((ms % 60_000) / 1000);
  const pad = (n: number) => String(n).padStart(2, "0");
  return h >= 48 ? `${Math.floor(h / 24)} dias` : `${pad(h)}h ${pad(m)}min ${pad(sec)}s`;
}

function PlanoPage() {
  const params = useSearchParams();
  const diagnosisToken = params.get("d") ?? "";
  const offerToken = params.get("oferta") ?? "";
  const [info, setInfo] = useState<Info>(FALLBACK);
  const [withPlan, setWithPlan] = useState(true);
  const [openFaq, setOpenFaq] = useState<number | null>(0);
  const [showBar, setShowBar] = useState(false);
  const query = new URLSearchParams({
    ...(diagnosisToken ? { d: diagnosisToken } : {}),
    ...(offerToken ? { oferta: offerToken } : {}),
  }).toString();
  const formUrl = `/plano-90-dias/questionario${query ? `?${query}` : ""}`;

  useEffect(() => {
    fetch(`/api/v1/public/plano${offerToken ? `?oferta=${encodeURIComponent(offerToken)}` : ""}`)
      .then((r) => (r.ok ? r.json() : Promise.reject()))
      .then((i: Info) => {
        if (i && typeof i.price === "number" && i.price > 0) setInfo({ ...FALLBACK, ...i });
      })
      .catch(() => undefined);
  }, [offerToken]);

  useEffect(() => {
    const onScroll = () => setShowBar(window.scrollY > 640);
    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, []);

  const offer = info.offer ?? null;
  const left = useCountdown(offer?.active ? offer.expiresAt : undefined);
  const onOffer = !!offer?.active && left !== "";
  const price = brl(onOffer ? offer!.price : offer ? offer.fullPrice : info.price);
  const fullPrice = offer ? brl(offer.fullPrice) : "";
  const priceValue = onOffer ? offer!.price : offer ? offer.fullPrice : info.price;
  const perDay = brl2(priceValue / 90);
  const piece = brl(Math.ceil(priceValue / 2));

  const cta = (label: string, dark = true) => (
    <Link
      href={formUrl}
      className={`inline-flex items-center justify-center gap-2 rounded-full px-7 py-4 font-bold transition-opacity hover:opacity-90 ${
        dark ? "bg-neutral-950 text-white" : "text-neutral-950"
      }`}
      style={dark ? undefined : { background: LIME }}
    >
      {label} <ArrowRight className="h-4 w-4" />
    </Link>
  );

  return (
    <main className="min-h-screen overflow-x-hidden bg-[#F7F7F1] pb-24 text-neutral-900 sm:pb-0">
      <style>{`@keyframes plano90-marquee { from { transform: translateX(0); } to { transform: translateX(-50%); } } .plano90-marquee { animation: plano90-marquee 36s linear infinite; } .plano90-marquee:hover { animation-play-state: paused; } @media (prefers-reduced-motion: reduce) { .plano90-marquee { animation: none; } }`}</style>
      {/* Header pill flutuante */}
      <header className="fixed inset-x-0 top-3 z-40 px-3 sm:top-4 sm:px-6">
        <div className="mx-auto flex max-w-5xl items-center justify-between gap-3 rounded-full border border-neutral-200 bg-white/90 py-2 pl-3 pr-2 shadow-lg backdrop-blur sm:pl-4">
          <div className="flex min-w-0 items-center gap-2.5">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <a href="https://duacriativa.com" aria-label="Dua Criativa, página principal" className="shrink-0">
              <img src={`${IMG}/logo-dua-preta.png`} alt="Dua Criativa" className="h-7 w-auto object-contain sm:h-8" />
            </a>
            <span className="hidden truncate text-sm text-neutral-500 md:block">
              Plano de Conteúdo 90 Dias para marcas de moda
            </span>
          </div>
          <Link
            href={formUrl}
            className="inline-flex shrink-0 items-center gap-2 rounded-full bg-neutral-950 py-2.5 pl-5 pr-2 text-sm font-bold text-white"
          >
            Começar
            <span className="flex h-7 w-7 items-center justify-center rounded-full text-neutral-950" style={{ background: LIME }}>
              <ArrowRight className="h-4 w-4" />
            </span>
          </Link>
        </div>
      </header>

      {/* Hero */}
      <section className="px-4 pt-28 sm:px-6 sm:pt-36">
        <div className="mx-auto max-w-6xl text-center">
          <p className="inline-flex items-center gap-1.5 rounded-full bg-neutral-950 px-3 py-1.5 text-xs font-bold uppercase tracking-wider text-white">
            <Zap className="h-3.5 w-3.5" style={{ color: LIME }} /> Entrega em até {info.deliveryHours}h no seu WhatsApp
          </p>
          {offer && (
            <div
              className={`mx-auto mt-5 flex max-w-xl flex-wrap items-center justify-center gap-x-2 gap-y-1 rounded-2xl px-4 py-3 text-sm font-semibold ${
                onOffer ? "text-neutral-950" : "bg-neutral-200 text-neutral-600"
              }`}
              style={onOffer ? { background: LIME } : undefined}
              role="status"
            >
              {onOffer ? (
                <>
                  <span>Oferta especial: de <s className="opacity-60">{fullPrice}</s> por <strong>{price}</strong></span>
                  <span className="inline-flex items-center gap-1 tabular-nums"><Timer className="h-4 w-4" /> termina em {left}</span>
                </>
              ) : (
                <span>Essa oferta terminou. O plano segue disponível por {price}.</span>
              )}
            </div>
          )}
          <h1 className="mx-auto mt-6 max-w-3xl text-4xl font-black leading-[1.05] tracking-tight sm:text-6xl">
            90 dias de conteúdo da sua marca, prontos para executar.
          </h1>
          <p className="mx-auto mt-5 max-w-2xl text-lg leading-relaxed text-neutral-600 sm:text-xl">
            Você para de pensar no que postar. A gente monta a direção, o calendário, os roteiros e as
            legendas da sua marca, e entrega em PDF em até {info.deliveryHours}h.
          </p>
          <div className="mt-8 flex flex-col items-center justify-center gap-3 sm:flex-row">
            {cta(`Quero meu plano por ${price}`)}
            <p className="text-sm text-neutral-500">Pagamento único no Pix · sem mensalidade</p>
          </div>

          <div className="mx-auto mt-14 grid max-w-4xl grid-cols-3 items-end gap-3 sm:gap-8">
            <div className="flex min-w-0 flex-col items-center justify-end">
              <Phone src={`${IMG}/mare-story2.jpg`} alt="Arte de Stories da Maré Fitness" badge="12 semanas prontas" badgeClassName="hidden sm:inline-flex" className="sm:translate-y-4" />
              <p className="mt-3 w-full text-center text-xs font-semibold text-neutral-500 sm:mt-7 sm:text-sm">Maré Fitness</p>
            </div>
            <div className="flex min-w-0 flex-col items-center justify-end">
              <Phone src={`${IMG}/feja-vestido.jpg`} alt="Look da Fêja em foto vertical" badge={`Até ${info.deliveryHours}h no WhatsApp`} className="max-w-[300px]" />
              <p className="mt-3 w-full text-center text-xs font-semibold text-neutral-500 sm:text-sm">Fêja</p>
            </div>
            <div className="flex min-w-0 flex-col items-center justify-end">
              <Phone src={`${IMG}/andira-story1.jpg`} alt="Arte de Stories da Andirá" badge="Feito para a sua marca" badgeClassName="hidden sm:inline-flex" className="sm:translate-y-4" />
              <p className="mt-3 w-full text-center text-xs font-semibold text-neutral-500 sm:mt-7 sm:text-sm">Andirá</p>
            </div>
          </div>
        </div>
      </section>

      {/* Faixa de logos de clientes */}
      <section className="px-4 pb-4 pt-12 sm:px-6 sm:pt-16">
        <div className="mx-auto max-w-6xl">
          <p className="text-center text-xs font-bold uppercase tracking-wider text-neutral-500 sm:text-sm">
            Marcas de moda que já cuidam do social com a Dua
          </p>
          <div
            className="relative mt-7 overflow-hidden"
            style={{
              maskImage: "linear-gradient(to right, transparent, black 12%, black 88%, transparent)",
              WebkitMaskImage: "linear-gradient(to right, transparent, black 12%, black 88%, transparent)",
            }}
          >
            <div className="plano90-marquee flex w-max items-center gap-10 pr-10 sm:gap-14 sm:pr-14">
              {[...LOGOS, ...LOGOS].map((logo, i) => (
                <div key={`${logo.src}-${i}`} className="flex h-10 w-[120px] shrink-0 items-center justify-center sm:w-[140px]" aria-hidden={i >= LOGOS.length}>
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    src={logo.src}
                    alt={i >= LOGOS.length ? "" : logo.alt}
                    loading="lazy"
                    className="h-8 w-auto max-w-full object-contain opacity-50 brightness-0 transition-opacity hover:opacity-80 sm:h-9"
                  />
                </div>
              ))}
            </div>
          </div>
          <p className="mx-auto mt-6 max-w-2xl text-center text-sm leading-relaxed text-neutral-600 sm:text-base">
            É esse olhar de social media que a gente coloca no seu plano, adaptado às suas peças, à
            sua cidade e ao momento da sua marca.
          </p>
        </div>
      </section>

      {/* Contraste: improviso hoje, direção com o plano */}
      <section className="px-4 py-10 sm:px-6 sm:py-16">
        <div className="mx-auto max-w-6xl">
          <h2 className="max-w-3xl text-3xl font-black tracking-tight sm:text-4xl">
            Hoje é improviso. Com direção, fica assim.
          </h2>
          <p className="mt-4 max-w-2xl leading-relaxed text-neutral-600">
            Se você se reconhece no primeiro lado, o problema não é a sua peça. É a falta de uma
            sequência pensada antes de postar.
          </p>

          <div className="mt-10 grid items-start gap-10 lg:grid-cols-2 lg:gap-12">
            <div>
              <p className="inline-flex items-center gap-2 rounded-full bg-neutral-200 px-3 py-1.5 text-xs font-black uppercase tracking-wider text-neutral-600">
                <X className="h-3.5 w-3.5" /> Hoje, no improviso
              </p>
              <ul className="mt-5 space-y-3">
                {PAINS.map((pain) => (
                  <li key={pain} className="flex gap-3 rounded-2xl bg-white p-4 shadow-sm">
                    <span className="mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-neutral-200">
                      <X className="h-3.5 w-3.5 text-neutral-500" />
                    </span>
                    <span className="leading-relaxed text-neutral-700">{pain}</span>
                  </li>
                ))}
              </ul>
            </div>

            <div>
              <p className="inline-flex items-center gap-2 rounded-full bg-neutral-950 px-3 py-1.5 text-xs font-black uppercase tracking-wider text-white">
                <Check className="h-3.5 w-3.5" style={{ color: LIME }} /> Com direção, grade planejada
              </p>
              <div className="mt-5 grid grid-cols-2 items-start gap-3 sm:gap-5">
                {FEEDS.map((f) => (
                  <article key={f.img} className="min-w-0 overflow-hidden rounded-[1.25rem] bg-white shadow-md ring-1 ring-neutral-200/70">
                    <div className="flex items-center gap-2 px-3 py-3 sm:gap-3 sm:px-4">
                      <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-neutral-950 text-xs font-black text-white sm:h-9 sm:w-9 sm:text-sm">
                        {f.name.charAt(0)}
                      </span>
                      <p className="min-w-0 text-sm font-black leading-tight sm:text-base">
                        {f.name}
                        <span className="block truncate text-xs font-semibold text-neutral-500">{f.niche}</span>
                      </p>
                    </div>
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img src={f.img} alt={f.alt} className="block aspect-[3/4] w-full object-cover" loading="lazy" />
                    <p className="hidden px-4 py-3 text-sm leading-relaxed text-neutral-600 sm:block">{f.d}</p>
                  </article>
                ))}
              </div>
              <p className="mt-4 text-sm leading-relaxed text-neutral-600">
                Feeds reais da Amiche e da Alit, clientes de social media da Dua. Não é post solto
                bonito, é grade planejada, com cada foto no lugar certo. O Plano 90 Dias desenha essa
                sequência para a sua marca.
              </p>
            </div>
          </div>
        </div>
      </section>

      {/* Inimigo */}
      <section className="px-4 py-10 sm:px-6">
        <div className="mx-auto max-w-6xl rounded-[2rem] bg-neutral-950 px-6 py-14 text-center text-white sm:px-12 sm:py-20">
          <p className="text-sm font-bold uppercase tracking-wider" style={{ color: LIME }}>Por que isso acontece</p>
          <h2 className="mx-auto mt-4 max-w-3xl text-3xl font-black leading-tight tracking-tight sm:text-5xl">
            Sua marca não precisa de mais ideias de post. Precisa de direção.
          </h2>
          <p className="mx-auto mt-5 max-w-2xl text-lg leading-relaxed text-white/70">
            Ideia solta você já tem de sobra. O que falta é ordem: o que postar primeiro, o que vem
            depois e como cada post empurra a cliente para a conversa e para a venda. É essa ordem que
            o plano entrega pronta.
          </p>
          <div className="mt-8">{cta(`Receber meu plano por ${price}`, false)}</div>
        </div>
      </section>

      {/* Mecanismo em 3 fases */}
      <section className="px-4 py-14 sm:px-6 sm:py-20">
        <div className="mx-auto max-w-6xl">
          <h2 className="text-center text-3xl font-black tracking-tight sm:text-4xl">Os 90 dias em 3 fases</h2>
          <p className="mx-auto mt-3 max-w-2xl text-center text-neutral-600">
            Nada de postar por postar. Cada mês tem um trabalho claro dentro do plano.
          </p>
          <div className="mt-10 grid gap-5 md:grid-cols-3">
            {PHASES.map((f) => (
              <article key={f.tag} className="overflow-hidden rounded-[1.5rem] bg-white shadow-sm">
                <div className="relative aspect-[4/5] overflow-hidden">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={f.img} alt={f.alt} className="h-full w-full object-cover object-top" loading="lazy" />
                  <span className="absolute bottom-3 left-3 rounded-full px-3 py-1.5 text-xs font-black text-neutral-950" style={{ background: LIME }}>
                    {f.tag}
                  </span>
                </div>
                <div className="p-6">
                  <p className="text-sm font-bold text-neutral-500">{f.weeks}</p>
                  <ul className="mt-4 space-y-3">
                    {f.items.map((i) => (
                      <li key={i} className="flex gap-2.5 text-sm leading-relaxed text-neutral-700">
                        <Check className="mt-0.5 h-4 w-4 shrink-0 text-neutral-950" /> {i}
                      </li>
                    ))}
                  </ul>
                </div>
              </article>
            ))}
          </div>
        </div>
      </section>

      {/* Por dentro do plano */}
      <section className="px-4 py-10 sm:px-6">
        <div className="mx-auto grid max-w-6xl items-center gap-10 rounded-[2rem] bg-white p-6 shadow-sm sm:p-12 lg:grid-cols-[1fr_300px]">
          <div>
            <h2 className="text-3xl font-black tracking-tight sm:text-4xl">Por dentro do plano: uma semana de exemplo</h2>
            <p className="mt-3 max-w-xl leading-relaxed text-neutral-600">
              Semana 6, dentro do mês Desejo. Você abre o PDF e o post do dia já está decidido, com
              roteiro, legenda e sequência de Stories escritos.
            </p>
            <div className="mt-8 space-y-3">
              {WEEK.map(([day, title, desc]) => (
                <div key={day} className="flex gap-4 rounded-2xl bg-[#F7F7F1] p-4">
                  <span className="w-20 shrink-0 text-sm font-black">{day}</span>
                  <div>
                    <p className="font-bold">{title}</p>
                    <p className="text-sm leading-relaxed text-neutral-600">{desc}</p>
                  </div>
                </div>
              ))}
            </div>
          </div>
          <Phone src={`${IMG}/mare-story3.jpg`} alt="Arte de Stories da Maré Fitness com peça, preço e detalhes escritos" badge="Stories escritos para você" />
        </div>
      </section>

      {/* O que vem */}
      <section className="px-4 py-14 sm:px-6 sm:py-20">
        <div className="mx-auto max-w-6xl">
          <h2 className="text-center text-3xl font-black tracking-tight sm:text-4xl">O que vem no plano</h2>
          <p className="mx-auto mt-3 max-w-2xl text-center text-neutral-600">
            Um PDF completo, feito para a sua marca, pronto para você ou sua equipe executar.
          </p>
          <div className="mt-10 grid gap-4 sm:grid-cols-2 lg:grid-cols-5">
            {INCLUDED.map(({ icon: I, t, d }) => (
              <div key={t} className="rounded-[1.5rem] bg-white p-5 shadow-sm">
                <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-neutral-950">
                  <I className="h-5 w-5" style={{ color: LIME }} />
                </span>
                <p className="mt-4 font-bold leading-snug">{t}</p>
                <p className="mt-1 text-sm leading-relaxed text-neutral-600">{d}</p>
              </div>
            ))}
          </div>
          <div className="relative mt-6 overflow-hidden rounded-[1.5rem]">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={`${IMG}/alit-tops.jpg`} alt="Tops da Alit fotografados para o feed" className="aspect-[16/7] w-full object-cover object-center sm:aspect-[16/5]" loading="lazy" />
            <span className="absolute bottom-3 left-3 rounded-full bg-white/90 px-3 py-1.5 text-xs font-bold">
              Alit · produto simples fotografado com intenção
            </span>
          </div>
        </div>
      </section>

      {/* Comparação */}
      <section className="px-4 py-14 sm:px-6 sm:py-20">
        <div className="mx-auto max-w-6xl rounded-[2rem] bg-white p-6 shadow-sm sm:p-12">
          <h2 className="text-center text-3xl font-black tracking-tight sm:text-4xl">O que muda quando você abre o PDF</h2>
          <div className="mx-auto mt-8 flex w-fit rounded-full bg-[#F7F7F1] p-1.5">
            <button
              type="button"
              onClick={() => setWithPlan(false)}
              className={`rounded-full px-5 py-2.5 text-sm font-bold transition-colors ${withPlan ? "text-neutral-500" : "bg-neutral-950 text-white"}`}
            >
              Sem plano
            </button>
            <button
              type="button"
              onClick={() => setWithPlan(true)}
              className={`rounded-full px-5 py-2.5 text-sm font-bold transition-colors ${withPlan ? "bg-neutral-950 text-white" : "text-neutral-500"}`}
            >
              Com o Plano 90 Dias
            </button>
          </div>
          <div className="mt-10 grid items-center gap-10 md:grid-cols-[300px_1fr]">
            <Phone
              src={withPlan ? `${IMG}/mare-story6.jpg` : `${IMG}/mare-azul.jpg`}
              alt={withPlan ? "Arte de Stories da Maré Fitness" : "Foto de campanha da Maré Fitness"}
              badge={withPlan ? "Post com pauta e roteiro" : "Post quando sobra tempo"}
            />
            <div>
              <h3 className="text-2xl font-black tracking-tight">
                {withPlan ? "Com o Plano 90 Dias na mão" : "Do jeito que está hoje"}
              </h3>
              <ul className="mt-6 space-y-3.5">
                {(withPlan
                  ? [
                      "Você abre o PDF e o post do dia já está decidido.",
                      "12 semanas em sequência: Fundação, Desejo e Venda.",
                      "Roteiro, legenda e Stories escritos para as suas peças.",
                      "Referências em vídeo para gravar com segurança.",
                      "Metas mês a mês para acompanhar o que funciona.",
                    ]
                  : [
                      "Você decide o post na hora, com a cabeça cansada.",
                      "Semana sim, semana não, sem sequência nenhuma.",
                      "Legenda improvisada e Stories só quando tem promoção.",
                      "Cópia do que a concorrente postou ontem.",
                      "Nenhuma meta, nenhum número para acompanhar.",
                    ]
                ).map((i) => (
                  <li key={i} className="flex gap-3 leading-relaxed text-neutral-700">
                    <span className="mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full" style={{ background: withPlan ? LIME : "#E5E5E0" }}>
                      {withPlan ? <Check className="h-3.5 w-3.5" /> : <X className="h-3.5 w-3.5 text-neutral-500" />}
                    </span>
                    {i}
                  </li>
                ))}
              </ul>
            </div>
          </div>
        </div>
      </section>

      {/* Como funciona */}
      <section className="px-4 py-10 sm:px-6">
        <div className="mx-auto max-w-6xl">
          <h2 className="text-center text-3xl font-black tracking-tight sm:text-4xl">Como funciona</h2>
          <ol className="mt-10 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            {[
              ["Conte sobre a marca", "Responda o questionário em cerca de 6 minutos, uma pergunta por vez."],
              ["Pague no Pix", `${price}, pagamento único, confirmação na hora.`],
              ["A equipe Dua monta", "Analisamos seu Instagram e montamos o plano no DUA LAB. A equipe revisa tudo antes de enviar."],
              ["Receba no WhatsApp", `O PDF chega em até ${info.deliveryHours}h depois do pagamento.`],
            ].map(([t, d], i) => (
              <li key={t} className="rounded-[1.5rem] bg-white p-6 shadow-sm">
                <span className="flex h-10 w-10 items-center justify-center rounded-full bg-neutral-950 font-black" style={{ color: LIME }}>
                  {i + 1}
                </span>
                <p className="mt-4 font-bold">{t}</p>
                <p className="mt-1 text-sm leading-relaxed text-neutral-600">{d}</p>
              </li>
            ))}
          </ol>
        </div>
      </section>

      {/* Payback e preço */}
      <section className="px-4 py-14 sm:px-6 sm:py-20">
        <div className="mx-auto grid max-w-6xl items-stretch gap-5 lg:grid-cols-2">
          <div className="rounded-[2rem] bg-white p-8 shadow-sm sm:p-12">
            <h2 className="text-3xl font-black leading-tight tracking-tight">A conta é simples</h2>
            <p className="mt-4 text-lg leading-relaxed text-neutral-600">
              O plano volta com <strong className="text-neutral-900">2 peças de {piece}</strong> vendidas.
              Nos 90 dias, sai por <strong className="text-neutral-900">{perDay} por dia</strong>, menos
              que uma peça parada no estoque esperando alguém ver.
            </p>
            <ul className="mt-8 space-y-3 text-neutral-700">
              <li className="flex gap-2.5"><Timer className="mt-0.5 h-5 w-5 shrink-0" /> Entrega em até {info.deliveryHours}h após a confirmação do pagamento</li>
              <li className="flex gap-2.5"><ShieldCheck className="mt-0.5 h-5 w-5 shrink-0" /> Revisado pela equipe da Dua antes de chegar em você</li>
              <li className="flex gap-2.5"><MessageSquareText className="mt-0.5 h-5 w-5 shrink-0" /> Enviado no seu WhatsApp, em PDF</li>
              <li className="flex gap-2.5"><MapPin className="mt-0.5 h-5 w-5 shrink-0" /> Feito para a sua marca, suas peças e a sua cidade</li>
            </ul>
          </div>
          <aside className="flex flex-col rounded-[2rem] bg-neutral-950 p-8 text-white sm:p-12">
            <p className="text-sm text-white/60">{info.productName}</p>
            {onOffer && <p className="mt-2 text-lg text-white/50 line-through">{fullPrice}</p>}
            <p className="mt-2 text-6xl font-black tracking-tight" style={{ color: LIME }}>{price}</p>
            {onOffer && <p className="mt-1 text-sm font-semibold tabular-nums" style={{ color: LIME }}>Oferta termina em {left}</p>}
            <p className="mt-1 text-white/60">pagamento único no Pix, sem mensalidade</p>
            <ul className="mt-8 flex-1 space-y-3 text-sm text-white/85">
              {[
                "Estratégia, bio pronta e pilares",
                "Calendário de 12 semanas com roteiros e legendas",
                "Sequências de Stories, TikTok e referências clicáveis",
                "Além do feed: influenciadoras, parcerias e eventos",
                "Checklists e metas mês a mês",
              ].map((i) => (
                <li key={i} className="flex gap-2.5">
                  <Check className="mt-0.5 h-4 w-4 shrink-0" style={{ color: LIME }} /> {i}
                </li>
              ))}
            </ul>
            <div className="mt-10 [&>a]:w-full">{cta("Começar o questionário", false)}</div>
            <p className="mt-3 text-center text-xs text-white/50">
              Leva cerca de 6 minutos. No final, você recebe o QR Code do Pix de {price}.
            </p>
          </aside>
        </div>
      </section>

      {/* FAQ */}
      <section className="px-4 py-10 sm:px-6">
        <div className="mx-auto max-w-3xl">
          <h2 className="text-center text-3xl font-black tracking-tight sm:text-4xl">Perguntas frequentes</h2>
          <div className="mt-10 space-y-3">
            {FAQS.map(([q, a], i) => (
              <div key={q} className="overflow-hidden rounded-[1.25rem] bg-white shadow-sm">
                <button
                  type="button"
                  onClick={() => setOpenFaq(openFaq === i ? null : i)}
                  className="flex w-full items-center justify-between gap-4 p-5 text-left font-bold"
                  aria-expanded={openFaq === i}
                >
                  {q}
                  <ChevronDown className={`h-5 w-5 shrink-0 transition-transform ${openFaq === i ? "rotate-180" : ""}`} />
                </button>
                {openFaq === i ? <p className="px-5 pb-5 leading-relaxed text-neutral-600">{a}</p> : null}
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* Fecho */}
      <section className="px-4 py-14 sm:px-6 sm:py-20">
        <div className="mx-auto max-w-6xl rounded-[2rem] bg-neutral-950 px-6 py-14 text-center text-white sm:px-12 sm:py-20">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={`${IMG}/logo-dua-branca.png`} alt="Dua Criativa" loading="lazy" className="mx-auto h-10 w-auto object-contain" />
          <h2 className="mx-auto mt-8 max-w-3xl text-3xl font-black leading-tight tracking-tight sm:text-5xl">
            Continuar improvisando ou receber o plano amanhã?
          </h2>
          <p className="mx-auto mt-5 max-w-2xl text-lg leading-relaxed text-white/70">
            Daqui a {info.deliveryHours}h você pode estar com os próximos 90 dias decididos, ou do mesmo
            jeito: olhando para a tela sem saber o que postar.
          </p>
          <div className="mt-8">{cta(`Quero meu plano por ${price}`, false)}</div>
          <p className="mt-4 text-sm text-white/50">Questionário de cerca de 6 minutos · Pix único · PDF no WhatsApp</p>
        </div>
      </section>

      <footer className="px-4 pb-10 text-center text-sm text-neutral-500">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <a href="https://duacriativa.com" aria-label="Dua Criativa, página principal">
          <img src={`${IMG}/logo-dua-preta.png`} alt="Dua Criativa" loading="lazy" className="mx-auto mb-3 h-6 w-auto object-contain opacity-80" />
        </a>
        Marketing para marcas de moda · Fortaleza
      </footer>

      {/* Barra fixa mobile */}
      <div
        className={`fixed inset-x-0 bottom-0 z-40 border-t border-neutral-200 bg-white/95 px-4 py-3 backdrop-blur transition-transform sm:hidden ${
          showBar ? "translate-y-0" : "translate-y-full"
        }`}
      >
        <div className="flex items-center justify-between gap-3">
          <div>
            <p className="text-lg font-black leading-none">
              {onOffer && <s className="mr-1.5 text-sm font-medium text-neutral-400">{fullPrice}</s>}
              {price}
            </p>
            <p className="mt-1 text-xs text-neutral-500">Pix único · até {info.deliveryHours}h</p>
          </div>
          <Link href={formUrl} className="inline-flex items-center gap-2 rounded-full bg-neutral-950 px-6 py-3.5 font-bold text-white">
            Começar <ArrowRight className="h-4 w-4" />
          </Link>
        </div>
      </div>
    </main>
  );
}

export default function Page() {
  return (
    <Suspense fallback={null}>
      <PlanoPage />
    </Suspense>
  );
}
