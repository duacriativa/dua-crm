import { NextResponse, type NextRequest } from "next/server";

// Endereço público oficial do Plano 90 Dias: duacriativa.com/plano-90-dias.
// Quem chega pelo subdomínio do CRM é redirecionado para lá, preservando
// caminho e query (token ?d=, UTMs). O proxy do site oficial manda o header
// x-dua-public-proxy para esta regra não criar loop.
//
// Rotas do painel sem sessão vão para /login já no servidor. A sessão em si
// mora no localStorage (access/refresh token); o cookie dua_session é só um
// marcador de presença, sem token, gravado no login/refresh para o servidor
// não entregar tela branca esperando o JavaScript redirecionar.
export function middleware(request: NextRequest) {
  const { pathname, search } = request.nextUrl;

  if (pathname === "/dashboard" || pathname.startsWith("/dashboard/")) {
    if (request.cookies.get("dua_session")?.value !== "1") {
      const login = new URL("/login", request.url);
      login.searchParams.set("next", pathname + search);
      return NextResponse.redirect(login, 307);
    }
    return NextResponse.next();
  }

  const host = request.headers.get("host") ?? "";
  const viaProxy = request.headers.get("x-dua-public-proxy") === "1";
  if (host.startsWith("crm.") && !viaProxy) {
    const url = new URL(pathname + search, "https://duacriativa.com");
    return NextResponse.redirect(url, 308);
  }
  return NextResponse.next();
}

export const config = {
  matcher: [
    "/plano-90-dias",
    "/plano-90-dias/:path*",
    "/dashboard",
    "/dashboard/:path*",
  ],
};
