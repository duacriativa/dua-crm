import { BadRequestException } from '@nestjs/common';
import { lookup } from 'dns/promises';
import { isIP } from 'net';

const MAX_PAGE_CHARS = 8_000;
const MAX_SITE_PAGES = 20;

function isPrivateIp(ip: string): boolean {
  if (ip.includes(':')) {
    const v = ip.toLowerCase();
    return v === '::1' || v.startsWith('fc') || v.startsWith('fd') || v.startsWith('fe80') || v.startsWith('::ffff:127.') || v === '::';
  }
  const [a, b] = ip.split('.').map(Number);
  return a === 10 || a === 127 || a === 0 || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || (a === 100 && b >= 64 && b <= 127);
}

/** Só endereços públicos http(s): evita que o servidor busque a rede interna. */
export async function assertPublicUrl(raw: string): Promise<URL> {
  let url: URL;
  try {
    url = new URL(raw.trim().match(/^https?:\/\//i) ? raw.trim() : `https://${raw.trim()}`);
  } catch {
    throw new BadRequestException('Endereço inválido.');
  }
  if (!['http:', 'https:'].includes(url.protocol)) throw new BadRequestException('Use um endereço http ou https.');
  const host = url.hostname;
  if (host === 'localhost' || host.endsWith('.local') || host.endsWith('.internal')) throw new BadRequestException('Endereço não permitido.');
  const ips = isIP(host) ? [host] : (await lookup(host, { all: true }).catch(() => [])).map((r) => r.address);
  if (ips.length === 0) throw new BadRequestException('Não encontrei esse site.');
  if (ips.some(isPrivateIp)) throw new BadRequestException('Endereço não permitido.');
  return url;
}

function decodeEntities(s: string): string {
  return s
    .replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"').replace(/&#39;|&apos;/g, "'")
    .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n)))
    .replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCodePoint(parseInt(n, 16)));
}

export function htmlToText(html: string): { title: string; text: string } {
  const title = decodeEntities((html.match(/<title[^>]*>([\s\S]*?)<\/title>/i)?.[1] ?? '').trim());
  const body = html
    .replace(/<(head|title|script|style|noscript|svg|iframe|template)[\s\S]*?<\/\1>/gi, ' ')
    .replace(/<!--[\s\S]*?-->/g, ' ')
    .replace(/<(br|\/p|\/div|\/li|\/h[1-6]|\/tr|\/section|\/article)[^>]*>/gi, '\n')
    .replace(/<[^>]+>/g, ' ');
  const text = decodeEntities(body)
    .split('\n')
    .map((l) => l.replace(/\s+/g, ' ').trim())
    .filter(Boolean)
    .join('\n');
  return { title, text: text.slice(0, MAX_PAGE_CHARS) };
}

async function fetchHtml(url: URL): Promise<string> {
  await assertPublicUrl(url.toString());
  const res = await fetch(url, {
    redirect: 'follow',
    headers: { 'user-agent': 'Mozilla/5.0 (compatible; DuaCRM-Agente/1.0)', accept: 'text/html' },
    signal: AbortSignal.timeout(12_000),
  });
  if (!res.ok) throw new BadRequestException(`O site respondeu ${res.status}.`);
  const type = res.headers.get('content-type') ?? '';
  if (!type.includes('html') && !type.includes('text')) throw new BadRequestException('Esse endereço não é uma página.');
  return (await res.text()).slice(0, 2_000_000);
}

/** Uma página: título e texto. */
export async function readPage(raw: string) {
  const url = await assertPublicUrl(raw);
  const { title, text } = htmlToText(await fetchHtml(url));
  if (!text) throw new BadRequestException('Não encontrei texto nessa página.');
  return { url: url.toString(), title: title || url.hostname, text };
}

/** Site: a página inicial e as páginas do mesmo domínio que ela linka, até 20. */
export async function readSite(raw: string) {
  const start = await assertPublicUrl(raw);
  const html = await fetchHtml(start);
  const home = htmlToText(html);
  const links = new Set<string>();
  for (const m of html.matchAll(/href=["']([^"'#]+)["']/gi)) {
    try {
      const u = new URL(m[1], start);
      if (u.hostname !== start.hostname || !/^https?:$/.test(u.protocol)) continue;
      if (/\.(jpg|jpeg|png|gif|webp|svg|pdf|zip|mp4|css|js)(\?|$)/i.test(u.pathname)) continue;
      u.hash = '';
      if (u.toString() !== start.toString()) links.add(u.toString());
    } catch { /* link quebrado */ }
  }
  const parts = [`# ${home.title || start.hostname}\n${home.text}`];
  for (const link of [...links].slice(0, MAX_SITE_PAGES - 1)) {
    try {
      const p = htmlToText(await fetchHtml(new URL(link)));
      if (p.text) parts.push(`# ${p.title || link} (${link})\n${p.text}`);
    } catch { /* pula a página que falhar */ }
  }
  return { url: start.toString(), title: home.title || start.hostname, text: parts.join('\n\n'), pages: parts.length };
}
