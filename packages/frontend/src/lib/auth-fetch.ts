/**
 * Sessão do CRM no navegador: access token curto + refresh token rotativo.
 * O backend troca o refresh token a cada uso, então várias requisições que
 * recebem 401 ao mesmo tempo precisam esperar UM único refresh.
 */
let refreshing: Promise<string | null> | null = null;

/**
 * Marcador de presença da sessão para o middleware redirecionar /dashboard
 * sem sessão para /login no servidor. Não carrega token nem dado pessoal.
 */
export function markSessionCookie() {
  if (typeof document === "undefined") return;
  const secure = window.location.protocol === "https:" ? "; Secure" : "";
  document.cookie = `dua_session=1; Path=/; Max-Age=${60 * 60 * 24 * 30}; SameSite=Lax${secure}`;
}

export function clearSessionCookie() {
  if (typeof document === "undefined") return;
  document.cookie = "dua_session=; Path=/; Max-Age=0; SameSite=Lax";
}

export function refreshAccessToken(): Promise<string | null> {
  if (!refreshing) {
    refreshing = (async () => {
      try {
        const refreshToken = localStorage.getItem("refresh_token");
        if (!refreshToken) return null;
        const res = await fetch("/api/v1/auth/refresh", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ refreshToken }),
        });
        if (!res.ok) return null;
        const data = await res.json();
        if (!data?.accessToken) return null;
        localStorage.setItem("access_token", data.accessToken);
        if (data.refreshToken) localStorage.setItem("refresh_token", data.refreshToken);
        markSessionCookie();
        return data.accessToken as string;
      } catch {
        return null;
      }
    })().finally(() => { refreshing = null; });
  }
  return refreshing;
}

export function endSession() {
  localStorage.removeItem("access_token");
  localStorage.removeItem("refresh_token");
  clearSessionCookie();
  if (typeof window !== "undefined" && window.location.pathname !== "/login") window.location.href = "/login";
}

/**
 * fetch para a API com o token atual; se vier 401 (token vencido),
 * renova a sessão e repete a requisição uma vez.
 */
export async function authFetch(input: string, init: RequestInit = {}): Promise<Response> {
  const withToken = (token: string | null): RequestInit => {
    const headers = new Headers(init.headers);
    if (token) headers.set("Authorization", `Bearer ${token}`);
    return { ...init, headers };
  };

  const res = await fetch(input, withToken(localStorage.getItem("access_token")));
  if (res.status !== 401) return res;

  const token = await refreshAccessToken();
  if (!token) { endSession(); return res; }
  return fetch(input, withToken(token));
}
