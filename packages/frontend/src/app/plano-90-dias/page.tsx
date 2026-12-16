"use client";

import { Suspense, useEffect, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import {
  ArrowRight, CalendarDays, Camera, Check, ChevronDown, Clapperboard, Compass,
  Layers, Link2, MapPin, MessageSquareText, ShieldCheck, Sparkles, Target,
  Timer, Users, X, Zap,
} from "lucide-react";

interface Info {
  productName: string;
  price: number;
  deliveryHours: number;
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

const CASES = [
  { img: `${IMG}/mare-story3.jpg`, name: "Maré Fitness", niche: "moda fitness", d: "Arte de Stories feita para vender o look do dia." },
  { img: `${IMG}/feja-vinho.jpg`, name: "Fêja", niche: "moda feminina", d: "Look apresentado com intenção, pronto para o feed." },
  { img: `${IMG}/andira-story3.jpg`, name: "Andirá", niche: "coleção", d: "Sequência de Stories que apresenta a coleção peça a peça." },
  { img: `${IMG}/eloah-amarelo.jpg`, name: "Eloah", niche: "provador em loja", d: "Provador real, do jeito que a cliente se imagina usando." },
  { img: `${IMG}/francine-casal-crop.jpg`, name: "Francine Brand", niche: "campanha", d: "Campanha com cara de marca, sem produção gigante." },
  { img: `${IMG}/andira-lume.jpg`, name: "Andirá", niche: "coleção Lume", d: "Identidade de coleção aplicada em todas as peças de conteúdo." },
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

function Phone({ src, alt, badge, className = "" }: { src: string; alt: string; badge?: string; className?: string }) {
  return (
    <div className={`relative mx-auto w-full max-w-[260px] ${className}`}>
      {badge ? (
        <span className="absolute -top-3 left-1/2 z-10 -translate-x-1/2 whitespace-nowrap rounded-full bg-neutral-950 px-3 py-1.5 text-xs font-bold text-white shadow-lg">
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

function PlanoPage() {
  const diagnosisToken = useSearchParams().get("d") ?? "";
  const [info, setInfo] = useState<Info>(FALLBACK);
  const [withPlan, setWithPlan] = useState(true);
  const [openFaq, setOpenFaq] = useState<number | null>(0);
  const [showBar, setShowBar] = useState(false);
  const formUrl = `/plano-90-dias/questionario${diagnosisToken ? `?d=${encodeURIComponent(diagnosisToken)}` : ""}`;

  useEffect(() => {
    fetch("/api/v1/public/plano")
      .then((r) => (r.ok ? r.json() : Promise.reject()))
      .then((i: Info) => {
        if (i && typeof i.price === "number" && i.price > 0) setInfo({ ...FALLBACK, ...i });
      })
      .catch(() => undefined);
  }, []);

  useEffect(() => {
    const onScroll = () => setShowBar(window.scrollY > 640);
    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, []);

  const price = brl(info.price);
  const perDay = brl2(info.price / 90);
  const piece = brl(Math.ceil(info.price / 2));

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
      {/* Header pill flutuante */}
      <header className="fixed inset-x-0 top-3 z-40 px-3 sm:top-4 sm:px-6">
        <div className="mx-auto flex max-w-5xl items-center justify-between gap-3 rounded-full border border-neutral-200 bg-white/90 py-2 pl-5 pr-2 shadow-lg backdrop-blur">
          <div className="flex min-w-0 items-center gap-3">
            <span className="whitespace-nowrap font-black tracking-tight">Dua Criativa.</span>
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

          <div className="mt-14 grid grid-cols-3 items-end gap-3 sm:gap-8">
            <Phone src={`${IMG}/mare-story2.jpg`} alt="Arte de Stories da Maré Fitness" badge="12 semanas prontas" className="translate-y-4" />
            <Phone src={`${IMG}/feja-vestido.jpg`} alt="Look da Fêja em foto vertical" badge={`Até ${info.deliveryHours}h no WhatsApp`} className="max-w-[300px]" />
            <Phone src={`${IMG}/andira-story1.jpg`} alt="Arte de Stories da Andirá" badge="Feito para a sua marca" className="translate-y-4" />
          </div>
          <div className="mx-auto mt-6 grid max-w-3xl grid-cols-3 gap-3 text-center text-xs font-semibold text-neutral-500 sm:text-sm">
            <span>Maré Fitness</span>
            <span>Fêja</span>
            <span>Andirá</span>
          </div>
        </div>
      </section>

      {/* Faixa de logos de clientes */}
      <section className="bg-black px-4 py-14 sm:px-6">
        <div className="mx-auto max-w-6xl">
          <p className="text-center text-sm font-bold uppercase tracking-wider text-neutral-400">
            Marcas de moda que já cuidam do social com a Dua
          </p>
          <div className="mt-10 grid grid-cols-3 items-center gap-x-6 gap-y-8 sm:grid-cols-4 sm:gap-x-10 lg:grid-cols-6">
            {LOGOS.map((logo) => (
              <div key={logo.src} className="flex h-14 items-center justify-center sm:h-16">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={logo.src}
                  alt={logo.alt}
                  loading="lazy"
                  className="max-h-full w-auto max-w-[120px] object-contain opacity-60 brightness-0 invert transition-opacity hover:opacity-90 sm:max-w-[150px]"
                />
              </div>
            ))}
          </div>
          <p className="mx-auto mt-10 max-w-2xl text-center leading-relaxed text-neutral-400">
            O Plano 90 Dias coloca essa experiência de social media no seu PDF, feito para a sua marca,
            suas peças e a sua cidade.
          </p>
        </div>
      </section>

      {/* Dor */}
      <section className="px-4 py-10 sm:px-6 sm:py-16">
        <div className="mx-auto grid max-w-6xl items-center gap-10 lg:grid-cols-2">
          <div>
            <h2 className="text-3xl font-black tracking-tight sm:text-4xl">Isso é para você se o seu Instagram está assim</h2>
            <ul className="mt-8 space-y-3">
              {PAINS.map((p) => (
                <li key={p} className="flex gap-3 rounded-2xl bg-white p-4 shadow-sm">
                  <span className="mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-neutral-950">
                    <Check className="h-3.5 w-3.5" style={{ color: LIME }} />
                  </span>
                  <span className="leading-relaxed text-neutral-700">{p}</span>
                </li>
              ))}
            </ul>
          </div>
          <div className="grid grid-cols-2 gap-3 sm:gap-4">
            <div className="aspect-[4/5] overflow-hidden rounded-[1.5rem]">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={`${IMG}/eloah-amarelo.jpg`} alt="Provador em loja da Eloah" className="h-full w-full object-cover object-top" loading="lazy" />
            </div>
            <div className="mt-8 aspect-[4/5] overflow-hidden rounded-[1.5rem]">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={`${IMG}/feja-branco.jpg`} alt="Look branco da Fêja" className="h-full w-full object-cover object-top" loading="lazy" />
            </div>
          </div>
        </div>
      </section>

      {/* Inimigo */}
      <section className="px-4 py-10 sm:px-6">
        <div className="mx-auto max-w-6xl rounded-[2rem] bg-neutral-950 px-6 py-14 text-center text-white sm:px-12 sm:py-20">
          <p className="text-sm font-bold uppercase tracking-wider" style={{ color: LIME }}>O problema tem nome: improviso</p>
          <h2 className="mx-auto mt-4 max-w-3xl text-3xl font-black leading-tight tracking-tight sm:text-5xl">
            Sua marca não precisa de mais ideias de post. Precisa de direção.
          </h2>
          <p className="mx-auto mt-5 max-w-2xl text-lg leading-relaxed text-white/70">
            Ideia solta você já tem de sobra. O que falta é sequência: o que postar primeiro, o que vem
            depois e como cada post empurra a cliente para a conversa e para a venda.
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
          <Phone src={`${IMG}/andira-story6.jpg`} alt="Sequência de Stories da Andirá" badge="Stories escritos para você" />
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

      {/* Galeria de cases */}
      <section className="px-4 py-10 sm:px-6">
        <div className="mx-auto max-w-6xl">
          <h2 className="text-center text-3xl font-black tracking-tight sm:text-4xl">Quem já tem direção no conteúdo</h2>
          <p className="mx-auto mt-3 max-w-2xl text-center text-neutral-600">
            Cases reais de social media da Dua. É esse padrão de conteúdo que o plano desenha para a sua marca.
          </p>
          <div className="mt-10 grid grid-cols-2 gap-4 lg:grid-cols-3">
            {CASES.map((c) => (
              <article key={c.img} className="overflow-hidden rounded-[1.5rem] bg-white shadow-sm">
                <div className="aspect-[4/5] overflow-hidden bg-neutral-100">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={c.img} alt={`${c.name}, ${c.niche}`} className="h-full w-full object-cover object-top" loading="lazy" />
                </div>
                <div className="p-4 sm:p-5">
                  <p className="font-black">{c.name} <span className="font-semibold text-neutral-500">· {c.niche}</span></p>
                  <p className="mt-1 hidden text-sm leading-relaxed text-neutral-600 sm:block">{c.d}</p>
                </div>
              </article>
            ))}
          </div>
        </div>
      </section>

      {/* Comparação */}
      <section className="px-4 py-14 sm:px-6 sm:py-20">
        <div className="mx-auto max-w-6xl rounded-[2rem] bg-white p-6 shadow-sm sm:p-12">
          <h2 className="text-center text-3xl font-black tracking-tight sm:text-4xl">Sem plano versus com plano</h2>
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
            <p className="mt-2 text-6xl font-black tracking-tight" style={{ color: LIME }}>{price}</p>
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
          <h2 className="mx-auto max-w-3xl text-3xl font-black leading-tight tracking-tight sm:text-5xl">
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
        Dua Criativa · Marketing para marcas de moda · Fortaleza
      </footer>

      {/* Barra fixa mobile */}
      <div
        className={`fixed inset-x-0 bottom-0 z-40 border-t border-neutral-200 bg-white/95 px-4 py-3 backdrop-blur transition-transform sm:hidden ${
          showBar ? "translate-y-0" : "translate-y-full"
        }`}
      >
        <div className="flex items-center justify-between gap-3">
          <div>
            <p className="text-lg font-black leading-none">{price}</p>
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
