import type { Metadata } from "next";

export const metadata: Metadata = {
  metadataBase: new URL("https://duacriativa.com"),
  alternates: { canonical: "/plano-90-dias" },
  icons: {
    icon: "/plano-90-dias/icone-dua.png",
    shortcut: "/plano-90-dias/icone-dua.png",
    apple: "/plano-90-dias/icone-dua.png",
  },
  title: "Plano de Conteúdo 90 Dias · Dua Criativa",
  description:
    "90 dias de conteúdo da sua marca de moda, prontos para executar: estratégia, calendário de 12 semanas, roteiros de Reels, legendas e Stories escritos. PDF em até 24h no seu WhatsApp.",
  openGraph: {
    title: "Plano de Conteúdo 90 Dias · Dua Criativa",
    description:
      "Você para de pensar no que postar. Direção, calendário, roteiros e legendas da sua marca, entregues em PDF em até 24h.",
    type: "website",
    locale: "pt_BR",
    images: [
      {
        url: "/plano-90-dias/mare-story2.jpg",
        alt: "Arte de Stories da Maré Fitness, cliente de social media da Dua Criativa",
      },
    ],
  },
  twitter: {
    card: "summary_large_image",
    title: "Plano de Conteúdo 90 Dias · Dua Criativa",
    description:
      "90 dias de conteúdo da sua marca, prontos para executar. PDF em até 24h no seu WhatsApp.",
    images: ["/plano-90-dias/mare-story2.jpg"],
  },
};

export default function PlanoLayout({ children }: { children: React.ReactNode }) {
  return children;
}
