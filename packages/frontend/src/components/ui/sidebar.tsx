"use client";

import { useState, useEffect, useRef, type ComponentType, type ReactNode } from "react";
import { usePathname, useRouter } from "next/navigation";
import { NotificationsBell } from "@/components/notifications/notifications-bell";
import api from "@/lib/api";
import { clearSessionCookie } from "@/lib/auth-fetch";
import { BrandLogo } from "@/components/ui/brand";
import { aplicarTema, temaAtual, TEMA_EVENTO, type TemaId } from "@/lib/tema";
import {
  LayoutDashboard, MessageCircle, Users,
  Settings, ChevronRight, LogOut, Kanban,
  Menu, X, DollarSign, FileText,
  Calendar, Bot, Megaphone, Workflow,
  ChevronDown, ClipboardList, ListChecks, Contact,
  Moon, PanelLeftClose, PanelLeftOpen,
} from "lucide-react";

type Icon = ComponentType<{ className?: string }>;
type SubItem = { label: string; href?: string; soon?: boolean };
type GroupItem = { icon: Icon; label: string; href?: string; children?: SubItem[] };
type NavItem = { icon: Icon; label: string; href?: string; badge?: number; group?: GroupItem[]; section?: string };

/* Automações no estilo do Kommo: Bots, Modelos (chat/email) e Transmissão */
const automationItems: GroupItem[] = [
  { icon: Bot,       label: "Bots",        href: "/dashboard/bots" },
  { icon: FileText,  label: "Modelos",     children: [
    { label: "Modelos de chat",  href: "/dashboard/modelos/chat" },
    { label: "Modelos de email", soon: true },
  ] },
  { icon: Megaphone, label: "Transmissão", href: "/dashboard/campanhas" },
];

const navItems: NavItem[] = [
  { icon: LayoutDashboard, label: "Dashboard",      href: "/dashboard",               section: "Vendas" },
  { icon: Users,           label: "Clientes",       href: "/dashboard/contatos",      section: "Vendas" },
  { icon: Contact,         label: "Cadastros",      href: "/dashboard/cadastros",     section: "Vendas" },
  { icon: FileText,    label: "Briefings",      href: "/dashboard/briefings",     section: "Vendas" },
  { icon: Kanban,          label: "Funil",          href: "/dashboard/funil",         section: "Vendas" },
  { icon: MessageCircle,   label: "Conversas",      href: "/dashboard/conversas",     section: "Vendas", badge: 12 },
  { icon: ListChecks,      label: "Tarefas",        href: "/dashboard/tarefas",       section: "Vendas" },
  { icon: Calendar,        label: "Agenda",         href: "/dashboard/agenda",        section: "Vendas" },
  { icon: Workflow,        label: "Automações",     group: automationItems,           section: "Gestão" },
  { icon: DollarSign,      label: "Financeiro",     href: "/dashboard/financeiro",    section: "Gestão" },
  { icon: ClipboardList,   label: "Planos 90 dias", href: "/dashboard/planos",        section: "Gestão" },
  { icon: Settings,        label: "Configurações",  href: "/dashboard/configuracoes", section: "Gestão" },
];

/* ── Quem está logado (nome, papel, empresa) ── */
type Usuario = { id: string; name: string; email: string; role: string; tenant?: { name: string; plan?: string } };
const ROLE_LABELS: Record<string, string> = { OWNER: "Dono", ADMIN: "Gestor", AGENT: "Atendente" };
let usuarioCache: Promise<Usuario | null> | null = null;

function useUsuario() {
  const [u, setU] = useState<Usuario | null>(null);
  useEffect(() => {
    usuarioCache ??= api.get<Usuario>("/users/me").then((r) => r.data).catch(() => { usuarioCache = null; return null; });
    usuarioCache.then(setU);
  }, []);
  return u;
}

const subtitulo = (u: Usuario | null) =>
  u ? [ROLE_LABELS[u.role] ?? u.role, u.tenant?.name].filter(Boolean).join(" · ") : "";

function logout(router: ReturnType<typeof useRouter>) {
  usuarioCache = null;
  localStorage.removeItem("access_token");
  localStorage.removeItem("refresh_token");
  clearSessionCookie();
  router.push("/login");
}

/** Tarefas abertas do comercial (contador do menu): a cada minuto e quando a tela Tarefas muda algo. */
function useTaskCount() {
  const [n, setN] = useState(0);
  useEffect(() => {
    const load = () => api.get("/sales-tasks/count").then((r) => setN(r.data?.all ?? 0)).catch(() => {});
    load();
    const t = setInterval(load, 60_000);
    window.addEventListener("sales-tasks-changed", load);
    return () => { clearInterval(t); window.removeEventListener("sales-tasks-changed", load); };
  }, []);
  return n;
}

/** Contador do item: o da tela Tarefas é real; os demais vêm fixos do menu. */
const badgeOf = (item: NavItem, tasks: number) => (item.href === "/dashboard/tarefas" ? tasks : item.badge ?? 0);

const isPathActive = (pathname: string, href?: string) =>
  !href ? false : href === "/dashboard" ? pathname === href : pathname.startsWith(href);

const groupActive = (pathname: string, group: GroupItem[]) =>
  group.some(g => isPathActive(pathname, g.href) || g.children?.some(c => isPathActive(pathname, c.href)));

/** Item ativo: fundo roxo com texto branco. */
const itemCls = (active: boolean, collapsed = false) =>
  `w-full flex items-center gap-3 ${collapsed ? "justify-center px-0 h-11" : "px-3.5 h-11"} rounded-xl text-[15px] transition-colors ${active ? "bg-primary text-primary-foreground font-semibold" : "font-medium text-sidebar-foreground hover:bg-sidebar-accent hover:text-foreground"}`;

const flyoutItemCls = (active: boolean) =>
  `w-full flex items-center gap-3 px-3 py-2 rounded-lg text-sm whitespace-nowrap transition-colors text-left ${active ? "bg-primary/15 text-foreground font-semibold" : "text-sidebar-foreground hover:bg-sidebar-accent hover:text-foreground"}`;

/** Contador do menu: grafite, para aparecer também sobre o item ativo roxo. */
const Badge = ({ n, small = false }: { n: number; small?: boolean }) => (
  <span className={`bg-[#121212] text-white dark:bg-white dark:text-[#121212] font-bold rounded-full text-center ${small ? "text-[9px] w-4 h-4 flex items-center justify-center" : "text-[10px] px-1.5 py-0.5 min-w-[18px]"}`}>{n}</span>
);

/** Título pequeno em caixa alta separando os grupos do menu. */
const SectionLabel = ({ label, collapsed }: { label: string; collapsed?: boolean }) =>
  collapsed
    ? <div className="h-6" />
    : <p className="px-3.5 pt-6 pb-2 text-[11px] font-semibold uppercase tracking-[0.08em] text-muted-foreground">{label}</p>;

/** Mostra o título da seção quando ela muda de um item para o próximo. */
const sectionStart = (items: NavItem[], i: number) =>
  items[i].section && items[i].section !== items[i - 1]?.section ? items[i].section : null;

const SoonTag = () => (
  <span className="ml-auto text-[10px] font-semibold uppercase tracking-wide text-muted-foreground bg-muted/60 rounded-full px-1.5 py-0.5">em breve</span>
);

/* Item com seta que abre um flyout ao lado (e um segundo nível para "Modelos").
   Usa posição fixa para não ser cortado pelo overflow da nav. */
function FlyoutGroup({ item, collapsed }: { item: NavItem; collapsed: boolean }) {
  const pathname = usePathname();
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [sub, setSub] = useState<string | null>(null);
  const [top, setTop] = useState(0);
  const [left, setLeft] = useState(0);
  const btnRef = useRef<HTMLButtonElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const group = item.group!;
  const active = groupActive(pathname, group);

  useEffect(() => { setOpen(false); setSub(null); }, [pathname]);
  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      const t = e.target as Node;
      if (!btnRef.current?.contains(t) && !panelRef.current?.contains(t)) { setOpen(false); setSub(null); }
    };
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") { setOpen(false); setSub(null); } };
    document.addEventListener("mousedown", onDown);
    document.addEventListener("keydown", onKey);
    return () => { document.removeEventListener("mousedown", onDown); document.removeEventListener("keydown", onKey); };
  }, [open]);

  const toggle = () => {
    const r = btnRef.current?.getBoundingClientRect();
    const aside = btnRef.current?.closest("aside")?.getBoundingClientRect();
    if (r) { setTop(r.top); setLeft((aside?.right ?? r.right) + 8); }
    setOpen(o => !o);
    setSub(null);
  };

  const go = (href: string) => { router.push(href); setOpen(false); setSub(null); };
  const subGroup = group.find(g => g.label === sub);

  return (
    <>
      <button ref={btnRef} onClick={toggle} title={collapsed ? item.label : undefined}
        aria-haspopup="menu" aria-expanded={open}
        className={itemCls(active, collapsed)}>
        <item.icon className="w-5 h-5 shrink-0" />
        {!collapsed && <span className="flex-1 text-left">{item.label}</span>}
        {!collapsed && <ChevronRight className={`w-4 h-4 transition-transform ${active ? "" : "text-muted-foreground"} ${open ? "translate-x-0.5" : ""}`} />}
      </button>

      {open && (
        <div ref={panelRef} role="menu" className="fixed z-50 flex items-start gap-2" style={{ top, left }}>
          <div className="w-56 bg-popover border border-border rounded-xl shadow-lg p-1.5">
            <p className="px-3 pt-1.5 pb-2 text-xs font-medium text-muted-foreground border-b border-border mb-1">{item.label}</p>
            {group.map(g => {
              const gActive = isPathActive(pathname, g.href) || !!g.children?.some(c => isPathActive(pathname, c.href));
              return (
                <button key={g.label} role="menuitem"
                  onClick={() => g.children ? setSub(g.label) : g.href && go(g.href)}
                  onMouseEnter={() => setSub(g.children ? g.label : null)}
                  className={flyoutItemCls(gActive || sub === g.label)}>
                  <g.icon className="w-4 h-4 shrink-0" />
                  <span className="flex-1">{g.label}</span>
                  {g.children && <ChevronRight className="w-3.5 h-3.5 text-muted-foreground" />}
                </button>
              );
            })}
          </div>
          {subGroup?.children && (
            <div className="w-56 bg-popover border border-border rounded-xl shadow-lg p-1.5" style={{ marginTop: 44 }}>
              <p className="px-3 pt-1.5 pb-2 text-xs font-medium text-muted-foreground border-b border-border mb-1">{subGroup.label}</p>
              {subGroup.children.map(c => (
                <button key={c.label} role="menuitem" disabled={c.soon}
                  onClick={() => c.href && go(c.href)}
                  className={c.soon ? `${flyoutItemCls(false)} opacity-60 cursor-not-allowed hover:bg-transparent hover:text-sidebar-foreground` : flyoutItemCls(isPathActive(pathname, c.href))}>
                  <span className="flex-1">{c.label}</span>
                  {c.soon && <SoonTag />}
                </button>
              ))}
            </div>
          )}
        </div>
      )}
    </>
  );
}

/* No celular o grupo abre em lista, dentro da gaveta */
function MobileGroup({ item }: { item: NavItem }) {
  const pathname = usePathname();
  const router = useRouter();
  const group = item.group!;
  const [open, setOpen] = useState(() => groupActive(pathname, group));
  const active = groupActive(pathname, group);

  return (
    <div>
      <button onClick={() => setOpen(o => !o)}
        className={`w-full flex items-center gap-3 px-4 py-3 rounded-xl text-sm transition-colors text-left ${active ? "text-foreground font-semibold" : "font-medium text-sidebar-foreground hover:bg-sidebar-accent hover:text-foreground"}`}>
        <item.icon className="w-5 h-5 shrink-0" />
        <span className="flex-1">{item.label}</span>
        <ChevronDown className={`w-4 h-4 text-muted-foreground transition-transform ${open ? "rotate-180" : ""}`} />
      </button>
      {open && (
        <div className="ml-6 pl-3 border-l border-sidebar-border space-y-0.5 py-1">
          {group.map(g => g.children ? (
            <div key={g.label}>
              <p className="flex items-center gap-3 px-3 pt-2 pb-1 text-xs font-medium text-muted-foreground">
                <g.icon className="w-4 h-4 shrink-0" />{g.label}
              </p>
              {g.children.map(c => (
                <button key={c.label} disabled={c.soon} onClick={() => c.href && router.push(c.href)}
                  className={`${flyoutItemCls(isPathActive(pathname, c.href))} pl-10 ${c.soon ? "opacity-60 cursor-not-allowed" : ""}`}>
                  <span className="flex-1">{c.label}</span>
                  {c.soon && <SoonTag />}
                </button>
              ))}
            </div>
          ) : (
            <button key={g.label} onClick={() => g.href && router.push(g.href)}
              className={flyoutItemCls(isPathActive(pathname, g.href))}>
              <g.icon className="w-4 h-4 shrink-0" />
              <span className="flex-1">{g.label}</span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

/** Avatar com nome no topo, à direita: configurações, tema escuro e sair. */
export function UserMenu() {
  const [open, setOpen] = useState(false);
  const router = useRouter();
  const me = useUsuario();
  const ref = useRef<HTMLDivElement>(null);
  const go = (href: string) => { router.push(href); setOpen(false); };
  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => { if (!ref.current?.contains(e.target as Node)) setOpen(false); };
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") setOpen(false); };
    document.addEventListener("mousedown", onDown);
    document.addEventListener("keydown", onKey);
    return () => { document.removeEventListener("mousedown", onDown); document.removeEventListener("keydown", onKey); };
  }, [open]);

  return (
    <div ref={ref} className="relative">
      <button onClick={() => setOpen(o => !o)} aria-haspopup="menu" aria-expanded={open}
        className="flex items-center gap-2.5 pl-1.5 pr-2 py-1.5 rounded-xl hover:bg-muted transition-colors">
        <Avatar name={me?.name} />
        <span className="hidden md:block text-left min-w-0 max-w-[11rem]">
          <span className="block text-sm font-semibold text-foreground leading-tight truncate">{me?.name}</span>
          <span className="block text-[11px] text-muted-foreground leading-tight truncate">{subtitulo(me)}</span>
        </span>
        <ChevronDown className={`hidden md:block w-4 h-4 text-muted-foreground transition-transform ${open ? "rotate-180" : ""}`} />
      </button>

      {open && (
        <div role="menu" className="absolute right-0 top-full mt-2 w-64 bg-popover border border-border rounded-xl shadow-lg overflow-hidden z-50 py-1.5">
          <div className="md:hidden px-4 py-2.5 mb-1 border-b border-border">
            <p className="text-sm font-semibold text-foreground truncate">{me?.name}</p>
            <p className="text-xs text-muted-foreground truncate">{subtitulo(me)}</p>
          </div>
          <MenuItem icon={Settings} onClick={() => go("/dashboard/configuracoes")}>Configurações</MenuItem>
          <TemaEscuroItem />
          <div className="h-px bg-border my-1.5" />
          <MenuItem icon={LogOut} danger onClick={() => logout(router)}>Sair</MenuItem>
        </div>
      )}
    </div>
  );
}

function MenuItem({ icon: Icon, children, onClick, danger }: { icon: Icon; children: ReactNode; onClick: () => void; danger?: boolean }) {
  return (
    <button role="menuitem" onClick={onClick}
      className={`w-full flex items-center gap-3 px-4 py-2.5 text-sm transition-colors ${danger ? "text-destructive hover:bg-destructive/10" : "text-foreground hover:bg-muted"}`}>
      <Icon className={`w-4 h-4 shrink-0 ${danger ? "" : "text-muted-foreground"}`} />
      <span>{children}</span>
    </button>
  );
}

/** Liga e desliga o tema escuro sem sair da tela. */
function TemaEscuroItem() {
  const [tema, setTema] = useState<TemaId>("claro");
  useEffect(() => {
    setTema(temaAtual());
    const on = (e: Event) => setTema((e as CustomEvent).detail);
    window.addEventListener(TEMA_EVENTO, on);
    return () => window.removeEventListener(TEMA_EVENTO, on);
  }, []);
  const escuro = tema === "escuro";
  return (
    <button role="menuitemcheckbox" aria-checked={escuro} onClick={() => aplicarTema(escuro ? "claro" : "escuro")}
      className="w-full flex items-center gap-3 px-4 py-2.5 text-sm text-foreground hover:bg-muted transition-colors">
      <Moon className="w-4 h-4 shrink-0 text-muted-foreground" />
      <span className="flex-1 text-left">Tema escuro</span>
      <span className={`relative inline-flex h-5 w-9 shrink-0 rounded-full transition-colors ${escuro ? "bg-primary" : "bg-muted-foreground/30"}`}>
        <span className={`absolute top-0.5 left-0.5 h-4 w-4 rounded-full bg-white shadow transition-transform ${escuro ? "translate-x-4" : ""}`} />
      </span>
    </button>
  );
}

function Avatar({ name }: { name?: string }) {
  return (
    <span className="w-8 h-8 rounded-full bg-primary text-primary-foreground flex items-center justify-center text-sm font-bold shrink-0">
      {name?.[0]?.toUpperCase() ?? ""}
    </span>
  );
}

/** Logo + botão de recolher o menu (fica no topo, acima do menu lateral). */
export function SidebarBrand({ collapsed, onToggle }: { collapsed: boolean; onToggle: () => void }) {
  return (
    <div className={`flex items-center h-full shrink-0 border-r border-sidebar-border transition-all duration-300 ${collapsed ? "w-20 justify-center" : "w-64 justify-between pl-6 pr-4"}`}>
      {!collapsed && <BrandLogo />}
      <button onClick={onToggle} aria-label={collapsed ? "Abrir menu" : "Recolher menu"} title={collapsed ? "Abrir menu" : "Recolher menu"}
        className="p-2 rounded-lg text-muted-foreground hover:bg-muted hover:text-foreground transition-colors">
        {collapsed ? <PanelLeftOpen className="w-[18px] h-[18px]" /> : <PanelLeftClose className="w-[18px] h-[18px]" />}
      </button>
    </div>
  );
}

function DesktopSidebar({ tasks, collapsed }: { tasks: number; collapsed: boolean }) {
  const pathname = usePathname();
  const router = useRouter();
  const isActive = (href?: string) => isPathActive(pathname, href);

  return (
    <aside className={`hidden lg:flex flex-col bg-sidebar text-sidebar-foreground border-r border-sidebar-border transition-all duration-300 shrink-0 ${collapsed ? "w-20" : "w-64"}`}>
      <nav className={`flex-1 pt-1 pb-4 space-y-1 overflow-y-auto scrollbar-none ${collapsed ? "px-3" : "px-4"}`}>
        {navItems.map((item, i) => {
          const section = sectionStart(navItems, i);
          const head = section && <SectionLabel label={section} collapsed={collapsed} />;
          if (item.group) return <div key={item.label}>{head}<FlyoutGroup item={item} collapsed={collapsed} /></div>;
          const active = isActive(item.href);
          return (
            <div key={item.href}>
              {head}
              <button onClick={() => item.href && router.push(item.href)} title={collapsed ? item.label : undefined}
                aria-current={active ? "page" : undefined}
                className={`${itemCls(active, collapsed)} relative`}>
                <item.icon className="w-5 h-5 shrink-0" />
                {!collapsed && <span className="flex-1 text-left">{item.label}</span>}
                {badgeOf(item, tasks) > 0 && (collapsed
                  ? <span className="absolute top-1 right-1.5"><Badge n={badgeOf(item, tasks)} small /></span>
                  : <Badge n={badgeOf(item, tasks)} />)}
              </button>
            </div>
          );
        })}
      </nav>
    </aside>
  );
}

function MobileNav({ tasks }: { tasks: number }) {
  const [open, setOpen] = useState(false);
  const me = useUsuario();
  const pathname = usePathname();
  const router = useRouter();

  useEffect(() => { setOpen(false); }, [pathname]);
  useEffect(() => {
    document.body.style.overflow = open ? "hidden" : "";
    return () => { document.body.style.overflow = ""; };
  }, [open]);

  const isActive = (href?: string) => isPathActive(pathname, href);

  return (
    <>
      <header className="lg:hidden fixed top-0 left-0 right-0 z-40 flex items-center justify-between px-4 h-[calc(3.5rem+env(safe-area-inset-top))] pt-[env(safe-area-inset-top)] bg-sidebar border-b border-sidebar-border">
        <div className="flex items-center gap-2">
          <BrandLogo />
        </div>
        <div className="flex items-center gap-1">
          <NotificationsBell />
          <button onClick={() => setOpen(true)} aria-label="Abrir menu" className="p-2 rounded-xl hover:bg-sidebar-accent transition-colors">
            <Menu className="w-5 h-5 text-foreground" />
          </button>
        </div>
      </header>

      {open && <div className="lg:hidden fixed inset-0 z-50 bg-black/40 backdrop-blur-[2px]" onClick={() => setOpen(false)} />}

      <aside className={`lg:hidden fixed top-0 right-0 bottom-0 z-50 w-72 bg-sidebar text-sidebar-foreground flex flex-col shadow-2xl transition-transform duration-300 ease-in-out ${open ? "translate-x-0" : "translate-x-full"}`}>
        <div className="flex items-center justify-between px-5 py-4 pt-[calc(1rem+env(safe-area-inset-top))] border-b border-sidebar-border">
          <div className="flex items-center gap-3 min-w-0">
            <Avatar name={me?.name} />
            <div className="min-w-0">
              <p className="text-sm font-semibold text-foreground truncate">{me?.name}</p>
              <p className="text-xs text-muted-foreground truncate">{subtitulo(me)}</p>
            </div>
          </div>
          <button onClick={() => setOpen(false)} aria-label="Fechar menu" className="p-2 rounded-xl hover:bg-sidebar-accent transition-colors">
            <X className="w-4 h-4 text-muted-foreground" />
          </button>
        </div>

        <nav className="flex-1 pb-4 px-3 space-y-0.5 overflow-y-auto scrollbar-none">
          {navItems.map((item, i) => {
            const section = sectionStart(navItems, i);
            const head = section && <SectionLabel label={section} />;
            if (item.group) return <div key={item.label}>{head}<MobileGroup item={item} /></div>;
            const active = isActive(item.href);
            return (
              <div key={item.href}>
                {head}
                <button onClick={() => item.href && router.push(item.href)} aria-current={active ? "page" : undefined}
                  className={`w-full flex items-center gap-3 px-4 py-3 rounded-xl text-sm transition-colors text-left ${active ? "bg-primary text-primary-foreground font-semibold" : "font-medium text-sidebar-foreground hover:bg-sidebar-accent hover:text-foreground"}`}>
                  <item.icon className="w-5 h-5 shrink-0" />
                  <span className="flex-1">{item.label}</span>
                  {badgeOf(item, tasks) > 0 && <Badge n={badgeOf(item, tasks)} />}
                </button>
              </div>
            );
          })}
        </nav>

        <div className="px-3 pb-[calc(1.5rem+env(safe-area-inset-bottom))] pt-3 border-t border-sidebar-border space-y-0.5">
          <div className="rounded-xl overflow-hidden"><TemaEscuroItem /></div>
          <button onClick={() => logout(router)}
            className="w-full flex items-center gap-3 px-4 py-3 rounded-xl text-sm font-medium text-destructive hover:bg-destructive/10 transition-colors">
            <LogOut className="w-5 h-5 shrink-0" />
            <span>Sair</span>
          </button>
        </div>
      </aside>

      <nav className="mobile-bottom-nav lg:hidden fixed bottom-0 left-0 right-0 z-40 bg-sidebar border-t border-sidebar-border flex items-center pb-[env(safe-area-inset-bottom)]">
        {navItems.slice(0, 4).map((item) => {
          const active = isActive(item.href);
          return (
            <button key={item.href} onClick={() => item.href && router.push(item.href)} aria-current={active ? "page" : undefined}
              className={`flex-1 flex flex-col items-center gap-1 pt-2 pb-2.5 relative transition-colors ${active ? "text-foreground" : "text-muted-foreground hover:text-foreground"}`}>
              <span className={`px-4 py-1 rounded-full transition-colors ${active ? "bg-primary text-primary-foreground" : ""}`}>
                <item.icon className="w-5 h-5" />
              </span>
              <span className={`text-[10px] ${active ? "font-semibold" : "font-medium"}`}>{item.label}</span>
              {badgeOf(item, tasks) > 0 && (
                <span className="absolute top-1 right-[calc(50%-22px)]"><Badge n={badgeOf(item, tasks)} small /></span>
              )}
            </button>
          );
        })}
        <button onClick={() => setOpen(true)} className="flex-1 flex flex-col items-center gap-1 pt-2 pb-2.5 text-muted-foreground hover:text-foreground transition-colors">
          <span className="px-4 py-1"><Menu className="w-5 h-5" /></span>
          <span className="text-[10px] font-medium">Mais</span>
        </button>
      </nav>
    </>
  );
}

export function Sidebar({ collapsed = false }: { collapsed?: boolean }) {
  const tasks = useTaskCount();
  return (
    <>
      <DesktopSidebar tasks={tasks} collapsed={collapsed} />
      <MobileNav tasks={tasks} />
    </>
  );
}
