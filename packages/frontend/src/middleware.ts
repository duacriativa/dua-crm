import { NextResponse, type NextRequest } from "next/server";

// Endereço público oficial do Plano 90 Dias: duacriativa.com/plano-90-dias.
// Quem chega pelo subdomínio do CRM é redirecionado para lá, preservando
// caminho e query (token ?d=, UTMs). O proxy do site oficial manda o header
// x-dua-public-proxy para esta regra não criar loop.
export function middleware(request: NextRequest) {
  const host = request.headers.get("host") ?? "";
  const viaProxy = request.headers.get("x-dua-public-proxy") === "1";
  if (host.startsWith("crm.") && !viaProxy) {
    const url = new URL(
      request.nextUrl.pathname + request.nextUrl.search,
      "https://duacriativa.com",
    );
    return NextResponse.redirect(url, 308);
  }
  return NextResponse.next();
}

export const config = {
  matcher: ["/plano-90-dias", "/plano-90-dias/:path*"],
};
