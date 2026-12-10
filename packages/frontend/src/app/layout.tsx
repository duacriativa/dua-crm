import type { Metadata, Viewport } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Dua CRM",
  description: "CRM inteligente para marcas de moda",
  icons: {
    icon: [
      { url: "/favicon.svg?v=2", type: "image/svg+xml" },
      { url: "/icons/favicon-64.png?v=2", sizes: "64x64", type: "image/png" },
    ],
    shortcut: "/favicon.ico?v=2",
    apple: "/icons/apple-touch-icon.png?v=2",
  },
  manifest: "/manifest.webmanifest",
  appleWebApp: { capable: true, title: "Dua CRM", statusBarStyle: "default" },
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  maximumScale: 1,
  viewportFit: "cover",
  themeColor: "#FFFFFF",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="pt-BR" suppressHydrationWarning>
      <head>
        {/* Tema antes do paint, para não piscar. Painel: claro, ou escuro se a pessoa escolheu.
            Páginas públicas (login, plano 90 dias...) seguem no escuro em que foram desenhadas. */}
        <script dangerouslySetInnerHTML={{ __html: `
(function() {
  try {
    var painel = location.pathname.indexOf("/dashboard") === 0;
    if (!painel || localStorage.getItem("dua-tema") === "escuro") document.documentElement.classList.add("dark");
    var fs = { reduzido: 14, compacto: 13 }[localStorage.getItem("dua-crm-fontsize") || ""];
    if (fs) document.documentElement.style.fontSize = fs + "px";
  } catch (e) {}
})();
`}} />
      </head>
      <body>{children}</body>
    </html>
  );
}
