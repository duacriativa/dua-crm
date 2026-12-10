import { Injectable, Logger, BadRequestException, NotFoundException } from '@nestjs/common';
import axios from 'axios';
import * as crypto from 'crypto';
import { spawn } from 'child_process';
import { PrismaService } from '../../prisma/prisma.service';
import { EncryptionService } from '../../common/services/encryption.service';
import { FunnelService } from '../pipelines/funnel.service';
import { NotifyService } from '../notifications/notify.service';
import { EventEmitter2 } from '@nestjs/event-emitter';
import { phoneVariants, toBrDigits } from '../../common/phone.util';
import { CANDIDATE_TAG, NEW_CONTACT_MS, looksLikeCandidate, originFromText, originLabel } from '../automations/automation-steps';

/** Texto gravado quando a API não entrega o conteúdo da mensagem (tipo "unsupported"). */
const UNSUPPORTED_TEXT = 'Mensagem que o WhatsApp não mostra aqui (enquete, visualização única ou propaganda). Veja no celular.';

type MsgType = 'TEXT' | 'IMAGE' | 'VIDEO' | 'AUDIO' | 'DOCUMENT' | 'INTERACTIVE';

interface ParsedMessage {
  type: MsgType;
  content: string;
  mediaId: string | null;
  quotedExternalId: string | null;
}

/**
 * WhatsApp Cloud API oficial (Meta), com suporte a Coexistência:
 * o número continua no app WhatsApp Business do celular e as mensagens
 * enviadas pelo app chegam aqui como "smb_message_echoes".
 *
 * Credenciais por tenant ficam em MetaCredential (token criptografado).
 * Variáveis de ambiente do app Meta: META_APP_ID, META_APP_SECRET,
 * META_CONFIG_ID (Embedded Signup), WA_WEBHOOK_VERIFY_TOKEN, GRAPH_API_VERSION.
 */
@Injectable()
export class WhatsAppCloudService {
  private readonly logger = new Logger(WhatsAppCloudService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly encryption: EncryptionService,
    private readonly funnel: FunnelService,
    private readonly notify: NotifyService,
    private readonly events: EventEmitter2,
  ) {}

  // Lê sempre do process.env em cada chamada (evita problema de inicialização)
  private get graphUrl() {
    return `https://graph.facebook.com/${process.env.GRAPH_API_VERSION || 'v23.0'}`;
  }

  // ── Credenciais ────────────────────────────────────────────────────────────

  async getCredential(tenantId: string) {
    const cred = await this.prisma.metaCredential.findUnique({ where: { tenantId } });
    if (!cred) return null;
    return { ...cred, accessToken: this.encryption.decrypt(cred.accessToken) };
  }

  async isConnected(tenantId: string) {
    const cred = await this.prisma.metaCredential.findUnique({ where: { tenantId }, select: { id: true } });
    return !!cred;
  }

  private async saveCredential(tenantId: string, phoneNumberId: string, wabaId: string, accessToken: string) {
    const data = {
      phoneNumberId,
      wabaId,
      accessToken: this.encryption.encrypt(accessToken),
      verifyToken: process.env.WA_WEBHOOK_VERIFY_TOKEN || crypto.randomBytes(16).toString('hex'),
    };
    await this.prisma.metaCredential.upsert({
      where: { tenantId },
      create: { tenantId, ...data },
      update: data,
    });
  }

  /** Config pública para o Embedded Signup no frontend (sem segredos). */
  publicConfig() {
    return {
      appId: process.env.META_APP_ID || null,
      configId: process.env.META_CONFIG_ID || null,
      graphVersion: process.env.GRAPH_API_VERSION || 'v23.0',
      ready: !!(process.env.META_APP_ID && process.env.META_CONFIG_ID && process.env.META_APP_SECRET),
    };
  }

  async getStatus(tenantId: string) {
    const cred = await this.getCredential(tenantId);
    if (!cred) return { connected: false, provider: 'cloud' };
    try {
      const res = await axios.get(`${this.graphUrl}/${cred.phoneNumberId}`, {
        params: { fields: 'display_phone_number,verified_name,quality_rating,platform_type,status' },
        headers: { Authorization: `Bearer ${cred.accessToken}` },
        timeout: 10000,
      });
      return { connected: true, provider: 'cloud', phoneNumberId: cred.phoneNumberId, wabaId: cred.wabaId, ...res.data };
    } catch (err: any) {
      const error = err?.response?.data?.error?.message ?? err.message;
      this.logger.warn(`[Cloud] Status falhou para tenant ${tenantId}: ${error}`);
      return { connected: true, provider: 'cloud', phoneNumberId: cred.phoneNumberId, wabaId: cred.wabaId, healthy: false, error };
    }
  }

  async disconnect(tenantId: string) {
    await this.prisma.metaCredential.deleteMany({ where: { tenantId } });
    return { success: true };
  }

  // ── Onboarding ─────────────────────────────────────────────────────────────

  /**
   * Finaliza o Embedded Signup (inclusive Coexistência):
   * troca o `code` por um token de negócio, inscreve o app na WABA
   * e pede a sincronização de contatos e histórico do app.
   */
  async completeEmbeddedSignup(tenantId: string, code: string, wabaId: string | undefined, phoneNumberId: string | undefined, coexistence: boolean, redirectUri?: string) {
    const appId = process.env.META_APP_ID;
    const appSecret = process.env.META_APP_SECRET;
    if (!appId || !appSecret) throw new BadRequestException('META_APP_ID/META_APP_SECRET não configurados no backend.');
    if (!code) throw new BadRequestException('code é obrigatório.');

    // O code do SDK JS pode ficar amarrado à URL da página onde o login abriu:
    // tenta sem redirect_uri e, se a Meta reclamar, com as variações da URL.
    const candidates: (string | undefined)[] = [undefined];
    if (redirectUri) {
      const base = redirectUri.split('#')[0].split('?')[0];
      candidates.push(base, base.endsWith('/') ? base.slice(0, -1) : `${base}/`, new URL(base).origin + '/');
    }
    candidates.push('');

    let accessToken: string | undefined;
    let lastError = '';
    for (const redirect_uri of candidates) {
      try {
        const params: any = { client_id: appId, client_secret: appSecret, code };
        if (redirect_uri !== undefined) params.redirect_uri = redirect_uri;
        const res = await axios.get(`${this.graphUrl}/oauth/access_token`, { params, timeout: 15000 });
        accessToken = res.data?.access_token;
        if (accessToken) {
          this.logger.log(`[Cloud] Code trocado (redirect_uri=${redirect_uri === undefined ? 'omitido' : JSON.stringify(redirect_uri)})`);
          break;
        }
      } catch (err: any) {
        lastError = err?.response?.data?.error?.message ?? err.message;
        if (!/redirect_uri/i.test(lastError)) break; // erro de outro tipo: não adianta tentar outra URL
      }
    }
    if (!accessToken && lastError) throw new BadRequestException(`Falha ao trocar code por token: ${lastError}`);
    if (!accessToken) throw new BadRequestException('Meta não retornou access_token.');

    // O Embedded Signup às vezes não devolve os IDs (ex.: conta já autorizada antes):
    // descobre a WABA pelo token e o número pela WABA.
    if (!wabaId || !phoneNumberId) {
      const found = await this.discoverAssets(accessToken, wabaId);
      wabaId = found.wabaId;
      phoneNumberId = found.phoneNumberId;
    }

    await this.subscribeApp(wabaId, accessToken);
    await this.saveCredential(tenantId, phoneNumberId, wabaId, accessToken);

    if (coexistence) {
      // Precisa ser chamado em até 24h após o onboarding (falha sem efeito se o número não for coexistência)
      await this.requestSmbSync(phoneNumberId, accessToken, 'smb_app_state_sync');
      await this.requestSmbSync(phoneNumberId, accessToken, 'history');
    }

    this.logger.log(`[Cloud] Tenant ${tenantId} conectado (phone ${phoneNumberId}, coexistence=${coexistence})`);
    return this.getStatus(tenantId);
  }

  private async discoverAssets(accessToken: string, wabaId?: string) {
    const auth = { Authorization: `Bearer ${accessToken}` };
    if (!wabaId) {
      const dbg = await axios.get(`${this.graphUrl}/debug_token`, {
        params: { input_token: accessToken, access_token: `${process.env.META_APP_ID}|${process.env.META_APP_SECRET}` },
        timeout: 15000,
      });
      const scopes: any[] = dbg.data?.data?.granular_scopes ?? [];
      wabaId = scopes.find((s) => s.scope === 'whatsapp_business_management')?.target_ids?.[0]
        ?? scopes.find((s) => s.scope === 'whatsapp_business_messaging')?.target_ids?.[0];
    }
    if (!wabaId) throw new BadRequestException('Nenhuma conta do WhatsApp Business foi compartilhada com o app.');

    const phones = await axios.get(`${this.graphUrl}/${wabaId}/phone_numbers`, {
      params: { fields: 'id,display_phone_number,verified_name,platform_type' },
      headers: auth,
      timeout: 15000,
    });
    const list: any[] = phones.data?.data ?? [];
    this.logger.log(`[Cloud] WABA ${wabaId} números: ${list.map((p) => `${p.display_phone_number}(${p.platform_type})`).join(', ')}`);
    const phone = list.find((p) => p.platform_type === 'CLOUD_API') ?? list[0];
    if (!phone) throw new BadRequestException('A conta do WhatsApp Business não tem número cadastrado.');
    return { wabaId, phoneNumberId: phone.id as string };
  }

  /** Conexão manual com token de System User (alternativa ao Embedded Signup). */
  async connectManual(tenantId: string, phoneNumberId: string | undefined, wabaId: string, accessToken: string) {
    accessToken = (accessToken || '').trim();
    wabaId = (wabaId || '').trim();
    if (!wabaId || !accessToken) throw new BadRequestException('ID da conta do WhatsApp (WABA) e token são obrigatórios.');
    try {
      // Sem o phoneNumberId, usa o número da WABA (também valida o token)
      if (!phoneNumberId) phoneNumberId = (await this.discoverAssets(accessToken, wabaId)).phoneNumberId;
      await axios.get(`${this.graphUrl}/${phoneNumberId}`, {
        headers: { Authorization: `Bearer ${accessToken}` },
        timeout: 10000,
      });
    } catch (err: any) {
      if (err instanceof BadRequestException) throw err;
      throw new BadRequestException(`Token ou conta inválidos: ${err?.response?.data?.error?.message ?? err.message}`);
    }
    await this.subscribeApp(wabaId, accessToken);
    await this.saveCredential(tenantId, phoneNumberId, wabaId, accessToken);
    return this.getStatus(tenantId);
  }

  private async subscribeApp(wabaId: string, accessToken: string) {
    try {
      await axios.post(`${this.graphUrl}/${wabaId}/subscribed_apps`, {}, {
        headers: { Authorization: `Bearer ${accessToken}` },
        timeout: 15000,
      });
    } catch (err: any) {
      throw new BadRequestException(`Falha ao inscrever app na WABA: ${err?.response?.data?.error?.message ?? err.message}`);
    }
  }

  private async requestSmbSync(phoneNumberId: string, accessToken: string, syncType: 'smb_app_state_sync' | 'history') {
    try {
      await axios.post(
        `${this.graphUrl}/${phoneNumberId}/smb_app_data`,
        { messaging_product: 'whatsapp', sync_type: syncType },
        { headers: { Authorization: `Bearer ${accessToken}` }, timeout: 15000 },
      );
      this.logger.log(`[Cloud] Sync ${syncType} solicitado para ${phoneNumberId}`);
    } catch (err: any) {
      this.logger.warn(`[Cloud] Sync ${syncType} falhou: ${err?.response?.data?.error?.message ?? err.message}`);
    }
  }

  // ── Envio ──────────────────────────────────────────────────────────────────

  private toWaId(phone: string) {
    return toBrDigits(phone);
  }

  private async post(tenantId: string, path: string, body: any) {
    const cred = await this.getCredential(tenantId);
    if (!cred) throw new NotFoundException('WhatsApp oficial não conectado.');
    try {
      const res = await axios.post(`${this.graphUrl}/${cred.phoneNumberId}/${path}`, body, {
        headers: { Authorization: `Bearer ${cred.accessToken}` },
        timeout: 30000,
      });
      return res.data;
    } catch (err: any) {
      const e = err?.response?.data?.error;
      // 131047 = fora da janela de 24h (precisa de template)
      const msg = e?.code === 131047
        ? 'Fora da janela de 24h: o contato precisa mandar mensagem antes, ou use um template aprovado.'
        : (e?.message ?? err.message);
      throw new BadRequestException(msg);
    }
  }

  /**
   * Marca como lida (check azul) a última mensagem do cliente nesta conversa e, com `typing`,
   * mostra "digitando…" para ele (some quando a resposta chega ou em até 25 s).
   * Nunca derruba o envio: se a Meta recusar, só registra.
   */
  async markRead(tenantId: string, conversationId: string, typing = false) {
    const last = await this.prisma.message.findFirst({
      where: { conversationId, direction: 'INBOUND', externalId: { startsWith: 'wamid.' } },
      orderBy: { sentAt: 'desc' },
      select: { externalId: true },
    });
    if (!last?.externalId) return false;
    try {
      await this.post(tenantId, 'messages', {
        messaging_product: 'whatsapp',
        status: 'read',
        message_id: last.externalId,
        ...(typing ? { typing_indicator: { type: 'text' } } : {}),
      });
      return true;
    } catch (err: any) {
      this.logger.warn(`[WA Cloud] Não marcou como lida / digitando (${conversationId}): ${err.message}`);
      return false;
    }
  }

  async sendText(tenantId: string, to: string, text: string, replyToExternalId?: string) {
    const body: any = {
      messaging_product: 'whatsapp',
      recipient_type: 'individual',
      to: this.toWaId(to),
      type: 'text',
      text: { body: text, preview_url: true },
    };
    if (replyToExternalId) body.context = { message_id: replyToExternalId };
    const data = await this.post(tenantId, 'messages', body);
    return { externalId: data?.messages?.[0]?.id ?? null };
  }

  async sendMedia(
    tenantId: string,
    to: string,
    base64: string,
    mediatype: 'image' | 'video' | 'document' | 'audio',
    filename: string,
    caption: string,
  ) {
    const cred = await this.getCredential(tenantId);
    if (!cred) throw new NotFoundException('WhatsApp oficial não conectado.');

    const match = base64.match(/^data:([^;,]+)[^,]*;base64,(.*)$/);
    let mime = match?.[1] || 'application/octet-stream';
    let buffer = Buffer.from(match?.[2] ?? base64, 'base64');

    // Gravação do navegador (webm/mp4) → ogg/opus, o único formato que o
    // WhatsApp mostra como mensagem de voz. Sem ffmpeg, vai o arquivo original.
    let voice = false;
    if (mediatype === 'audio') {
      const ogg = await this.toOggOpus(buffer).catch((e) => {
        this.logger.warn(`[audio] conversão para ogg falhou, enviando original: ${e.message}`);
        return null;
      });
      if (ogg) { buffer = ogg; mime = 'audio/ogg'; filename = 'audio.ogg'; voice = true; }
    }

    // Upload da mídia (multipart) → media id
    const form = new FormData();
    form.append('messaging_product', 'whatsapp');
    form.append('type', mime);
    form.append('file', new Blob([buffer], { type: mime }), filename || 'arquivo');
    let mediaId: string;
    try {
      const up = await axios.post(`${this.graphUrl}/${cred.phoneNumberId}/media`, form, {
        headers: { Authorization: `Bearer ${cred.accessToken}` },
        timeout: 60000,
        maxBodyLength: Infinity,
      });
      mediaId = up.data?.id;
    } catch (err: any) {
      throw new BadRequestException(`Falha no upload da mídia: ${err?.response?.data?.error?.message ?? err.message}`);
    }

    const media: any = { id: mediaId };
    if (caption && mediatype !== 'audio') media.caption = caption;
    if (mediatype === 'document') media.filename = filename;
    if (voice) media.voice = true;

    const payload = {
      messaging_product: 'whatsapp',
      recipient_type: 'individual',
      to: this.toWaId(to),
      type: mediatype,
      [mediatype]: media,
    };
    let data: any;
    try {
      data = await this.post(tenantId, 'messages', payload);
    } catch (err) {
      // Se a conta não aceitar o campo "voice", reenvia como áudio comum
      if (!voice) throw err;
      delete media.voice;
      data = await this.post(tenantId, 'messages', payload);
    }
    const dataUri = `data:${mime};base64,${buffer.toString('base64')}`;
    return { externalId: data?.messages?.[0]?.id ?? null, mediaId, dataUri };
  }

  /** Converte qualquer áudio para ogg/opus mono com o ffmpeg do sistema. */
  private toOggOpus(input: Buffer): Promise<Buffer> {
    return new Promise((resolve, reject) => {
      const ff = spawn('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-i', 'pipe:0', '-vn', '-ac', '1', '-ar', '48000', '-c:a', 'libopus', '-b:a', '32k', '-f', 'ogg', 'pipe:1']);
      const out: Buffer[] = [];
      let err = '';
      ff.stdout.on('data', (d) => out.push(d));
      ff.stderr.on('data', (d) => { err += d; });
      ff.on('error', reject); // ffmpeg ausente
      ff.on('close', (code) => (code === 0 && out.length ? resolve(Buffer.concat(out)) : reject(new Error(err.trim() || `ffmpeg saiu com ${code}`))));
      ff.stdin.on('error', () => {});
      ff.stdin.end(input);
    });
  }

  /** Mensagem com até 3 botões de resposta (só dentro da janela de 24h). */
  async sendButtons(tenantId: string, to: string, text: string, titles: string[]) {
    const data = await this.post(tenantId, 'messages', {
      messaging_product: 'whatsapp',
      recipient_type: 'individual',
      to: this.toWaId(to),
      type: 'interactive',
      interactive: {
        type: 'button',
        body: { text },
        action: { buttons: titles.map((title, i) => ({ type: 'reply', reply: { id: `b${i + 1}`, title } })) },
      },
    });
    return { externalId: data?.messages?.[0]?.id ?? null };
  }

  /**
   * Envia um template aprovado. `components` segue o formato da Cloud API
   * (header/body/button com `parameters`); o front monta a partir das variáveis.
   */
  async sendTemplate(tenantId: string, to: string, name: string, language: string, components: any[] = []) {
    const template: any = { name, language: { code: language } };
    if (components.length) template.components = components;
    const data = await this.post(tenantId, 'messages', {
      messaging_product: 'whatsapp',
      recipient_type: 'individual',
      to: this.toWaId(to),
      type: 'template',
      template,
    });
    return { externalId: data?.messages?.[0]?.id ?? null };
  }

  // ── Templates (ficam na WABA: os criados no Kommo também aparecem) ─────────

  private async wabaRequest(tenantId: string, method: 'get' | 'post' | 'delete', path: string, opts: { params?: any; body?: any } = {}) {
    const cred = await this.getCredential(tenantId);
    if (!cred) throw new NotFoundException('WhatsApp oficial não conectado.');
    try {
      const res = await axios.request({
        method,
        url: `${this.graphUrl}/${cred.wabaId}/${path}`,
        params: opts.params,
        data: opts.body,
        headers: { Authorization: `Bearer ${cred.accessToken}` },
        timeout: 30000,
      });
      return res.data;
    } catch (err: any) {
      const e = err?.response?.data?.error;
      throw new BadRequestException(e?.error_user_msg || e?.message || err.message);
    }
  }

  async listTemplates(tenantId: string) {
    const fields = 'id,name,status,category,language,components,parameter_format,rejected_reason,quality_score';
    const all: any[] = [];
    let after: string | undefined;
    // Pagina até o fim (limite de segurança de 10 páginas)
    for (let i = 0; i < 10; i++) {
      const data = await this.wabaRequest(tenantId, 'get', 'message_templates', { params: { fields, limit: 100, after } });
      all.push(...(data?.data ?? []));
      after = data?.paging?.next ? data?.paging?.cursors?.after : undefined;
      if (!after) break;
    }
    return all;
  }

  async createTemplate(tenantId: string, body: { name: string; language: string; category: string; components: any[] }) {
    const name = (body.name || '').trim().toLowerCase().replace(/[^a-z0-9_]+/g, '_').replace(/^_+|_+$/g, '');
    if (!name) throw new BadRequestException('Nome do template é obrigatório.');
    if (!body.components?.some((c) => c.type === 'BODY' && c.text?.trim())) {
      throw new BadRequestException('O texto da mensagem é obrigatório.');
    }
    return this.wabaRequest(tenantId, 'post', 'message_templates', {
      body: { name, language: body.language || 'pt_BR', category: body.category || 'UTILITY', components: body.components },
    });
  }

  async deleteTemplate(tenantId: string, name: string, id?: string) {
    if (!name) throw new BadRequestException('Nome do template é obrigatório.');
    // Com hsm_id apaga só aquele idioma; sem ele, todos os idiomas com esse nome
    return this.wabaRequest(tenantId, 'delete', 'message_templates', { params: { name, ...(id ? { hsm_id: id } : {}) } });
  }

  /** Baixa uma mídia da Cloud API e devolve como data URI. */
  async downloadMedia(tenantId: string, mediaId: string) {
    const cred = await this.getCredential(tenantId);
    if (!cred) throw new NotFoundException('WhatsApp oficial não conectado.');
    const auth = { Authorization: `Bearer ${cred.accessToken}` };
    const meta = await axios.get(`${this.graphUrl}/${mediaId}`, { headers: auth, timeout: 15000 });
    const file = await axios.get(meta.data.url, { headers: auth, responseType: 'arraybuffer', timeout: 60000 });
    const mime = meta.data.mime_type || 'application/octet-stream';
    return `data:${mime};base64,${Buffer.from(file.data).toString('base64')}`;
  }

  // ── Webhook ────────────────────────────────────────────────────────────────

  verifySignature(rawBody: Buffer | undefined, signature: string | undefined) {
    const secret = process.env.META_APP_SECRET;
    if (!secret) {
      this.logger.warn('[Cloud] META_APP_SECRET ausente — assinatura do webhook NÃO verificada');
      return true;
    }
    if (!rawBody || !signature?.startsWith('sha256=')) return false;
    const expected = 'sha256=' + crypto.createHmac('sha256', secret).update(rawBody).digest('hex');
    const a = Buffer.from(expected);
    const b = Buffer.from(signature);
    return a.length === b.length && crypto.timingSafeEqual(a, b);
  }

  async processWebhook(payload: any) {
    if (payload?.object !== 'whatsapp_business_account') return;
    for (const entry of payload.entry ?? []) {
      for (const change of entry.changes ?? []) {
        try {
          await this.handleChange(change.field, change.value ?? {});
        } catch (err: any) {
          this.logger.error(`[Cloud] Erro processando ${change.field}: ${err.message}`);
        }
      }
    }
  }

  private async handleChange(field: string, value: any) {
    const phoneNumberId = value?.metadata?.phone_number_id;
    const cred = phoneNumberId
      ? await this.prisma.metaCredential.findFirst({ where: { phoneNumberId }, select: { tenantId: true } })
      : null;
    if (!cred) {
      this.logger.warn(`[Cloud] Webhook ${field} para phone_number_id desconhecido: ${phoneNumberId}`);
      return;
    }
    const tenantId = cred.tenantId;
    const businessNumber = (value?.metadata?.display_phone_number || '').replace(/\D/g, '');

    if (field === 'messages') {
      const names = new Map<string, string>();
      for (const c of value.contacts ?? []) names.set(c.wa_id, c.profile?.name);
      for (const m of value.messages ?? []) {
        await this.saveMessage(tenantId, m.from, names.get(m.from) || null, 'INBOUND', m);
      }
      for (const s of value.statuses ?? []) await this.applyStatus(s);
      return;
    }

    // Coexistência: mensagens enviadas pelo app WhatsApp Business do celular
    if (field === 'smb_message_echoes') {
      for (const m of value.message_echoes ?? []) {
        await this.saveMessage(tenantId, m.to, null, 'OUTBOUND', m);
      }
      return;
    }

    // Coexistência: histórico importado do app (até 6 meses)
    if (field === 'history') {
      for (const h of value.history ?? []) {
        for (const thread of h.threads ?? []) {
          const customer = thread.id;
          for (const m of thread.messages ?? []) {
            const fromBusiness = (m.from || '').replace(/\D/g, '') === businessNumber;
            await this.saveMessage(tenantId, customer, null, fromBusiness ? 'OUTBOUND' : 'INBOUND', m, { history: true });
          }
        }
      }
      return;
    }

    // Coexistência: agenda de contatos do app
    if (field === 'smb_app_state_sync') {
      for (const item of value.state_sync ?? []) {
        if (item.type !== 'contact' || item.action === 'remove') continue;
        const phone = `+${this.toWaId(item.contact?.phone_number || '')}`;
        const name = item.contact?.full_name || item.contact?.first_name;
        if (phone.length < 8 || !name) continue;
        await this.prisma.contact.updateMany({ where: { tenantId, phone }, data: { name } });
      }
      return;
    }

    this.logger.log(`[Cloud] Campo de webhook ignorado: ${field}`);
  }

  private parseMessage(m: any): ParsedMessage {
    const quotedExternalId = m.context?.id ?? null;
    switch (m.type) {
      case 'text':
        return { type: 'TEXT', content: m.text?.body ?? '', mediaId: null, quotedExternalId };
      case 'image':
        return { type: 'IMAGE', content: m.image?.caption || '[imagem]', mediaId: m.image?.id ?? null, quotedExternalId };
      case 'sticker':
        return { type: 'IMAGE', content: '[figurinha]', mediaId: m.sticker?.id ?? null, quotedExternalId };
      case 'video':
        return { type: 'VIDEO', content: m.video?.caption || '[vídeo]', mediaId: m.video?.id ?? null, quotedExternalId };
      case 'audio':
        return { type: 'AUDIO', content: '[áudio]', mediaId: m.audio?.id ?? null, quotedExternalId };
      case 'document':
        return { type: 'DOCUMENT', content: m.document?.filename || m.document?.caption || '[documento]', mediaId: m.document?.id ?? null, quotedExternalId };
      case 'button':
        return { type: 'INTERACTIVE', content: m.button?.text ?? '[botão]', mediaId: null, quotedExternalId };
      case 'interactive':
        return {
          type: 'INTERACTIVE',
          content: m.interactive?.button_reply?.title || m.interactive?.list_reply?.title || '[resposta]',
          mediaId: null,
          quotedExternalId,
        };
      case 'location':
        return { type: 'TEXT', content: `📍 ${m.location?.name || ''} https://maps.google.com/?q=${m.location?.latitude},${m.location?.longitude}`.trim(), mediaId: null, quotedExternalId };
      case 'contacts':
        return { type: 'TEXT', content: `👤 ${m.contacts?.map((c: any) => c.name?.formatted_name).join(', ') || 'contato'}`, mediaId: null, quotedExternalId };
      case 'reaction':
        return { type: 'TEXT', content: `${m.reaction?.emoji || ''} (reação)`, mediaId: null, quotedExternalId: m.reaction?.message_id ?? null };
      // A API não entrega o conteúdo: enquete, visualização única ou propaganda de outra empresa
      case 'unsupported':
        return { type: 'TEXT', content: UNSUPPORTED_TEXT, mediaId: null, quotedExternalId };
      default:
        return { type: 'TEXT', content: `[${m.type || 'mensagem'}]`, mediaId: null, quotedExternalId };
    }
  }

  /** Encontra/cria contato e conversa pelo número e grava a mensagem (idempotente pelo wamid). */
  private async saveMessage(
    tenantId: string,
    customerWaId: string,
    profileName: string | null,
    direction: 'INBOUND' | 'OUTBOUND',
    m: any,
    opts: { history?: boolean } = {},
  ) {
    if (!customerWaId || !m?.id) return;
    if (m.type === 'reaction' && !m.reaction?.emoji) return; // remoção de reação
    // Contato apagou uma mensagem ("apagar para todos"): não é mensagem nova. Não grava, não avisa e
    // não acorda bot. A Meta não diz qual mensagem foi apagada, então a original fica no histórico.
    if (m.type === 'revoke') {
      this.logger.log(`[Cloud] Mensagem apagada por ${customerWaId} (${m.id}) — ignorada`);
      return;
    }

    const already = await this.prisma.message.findFirst({ where: { externalId: m.id }, select: { id: true } });
    if (already) return;

    const raw = this.toWaId(customerWaId);
    const phone = `+${raw}`;
    // Brasil: variantes com e sem o nono dígito
    let contact = await this.prisma.contact.findFirst({ where: { tenantId, phone: { in: phoneVariants(raw) } } });
    const isNewContact = !contact;
    if (!contact) {
      contact = await this.prisma.contact.create({
        data: { tenantId, name: profileName || phone, phone, leadScore: 0, qualification: 'UNQUALIFIED', type: 'LEAD' },
      });
    } else if (profileName && contact.name === contact.phone) {
      contact = await this.prisma.contact.update({ where: { id: contact.id }, data: { name: profileName } });
    }

    // Veio de anúncio de clique para WhatsApp: a Meta manda o "referral" junto da 1ª mensagem
    const referral = direction === 'INBOUND' && !opts.history ? m.referral : null;
    if (referral && (referral.source_id || referral.ctwa_clid)) {
      contact = await this.prisma.contact.update({
        where: { id: contact.id },
        data: {
          adId: referral.source_id ?? null,
          adHeadline: referral.headline || referral.body?.slice(0, 120) || null,
          adSourceUrl: referral.source_url ?? null,
          adCtwaClid: referral.ctwa_clid ?? null,
          adReferredAt: new Date(),
          ...(!contact.leadOrigin && { leadOrigin: 'ADS' }),
          ...(!contact.utmSource && { utmSource: 'meta_ads', utmMedium: 'ctwa' }),
        },
      });
      this.logger.log(`[Cloud] Contato ${contact.id} veio do anúncio ${referral.source_id ?? '?'} (${referral.source_type ?? '-'})`);
    }

    // 1ª mensagem do contato com a gente (nada antes em nenhuma conversa, nem do histórico do app)
    const firstMessage = direction === 'INBOUND' && !opts.history
      && !(await this.prisma.message.findFirst({ where: { conversation: { tenantId, contactId: contact.id } }, select: { id: true } }));

    let conv = await this.prisma.conversation.findFirst({
      where: { tenantId, channel: 'WHATSAPP', contactId: contact.id },
      orderBy: { updatedAt: 'desc' },
    });
    if (!conv) {
      conv = await this.prisma.conversation.create({
        data: { tenantId, channel: 'WHATSAPP', status: 'OPEN', contactId: contact.id, externalId: `${raw}@s.whatsapp.net` },
      });
    }

    const parsed = this.parseMessage(m);

    // Texto pronto dos links (bio do Instagram, botão do site, campanha): grava de onde veio, sem sobrescrever
    const fromLink = firstMessage && !contact.leadOrigin ? originFromText(parsed.content) : null;
    if (fromLink) {
      contact = await this.prisma.contact.update({
        where: { id: contact.id },
        data: {
          leadOrigin: fromLink.leadOrigin,
          ...(!contact.utmSource && { utmSource: fromLink.utmSource, utmMedium: fromLink.utmMedium }),
        },
      });
      this.logger.log(`[Cloud] Contato ${contact.id} veio pelo link: ${fromLink.utmSource}`);
    }
    const sentAt = m.timestamp ? new Date(Number(m.timestamp) * 1000) : new Date();

    // Resposta a outra mensagem: guarda o texto citado para exibir no balão
    const quoted = parsed.quotedExternalId
      ? await this.prisma.message.findFirst({ where: { externalId: parsed.quotedExternalId }, select: { content: true, type: true } })
      : null;

    await this.prisma.message.create({
      data: {
        conversationId: conv.id,
        direction,
        type: parsed.type,
        content: parsed.content,
        mediaId: parsed.mediaId,
        externalId: m.id,
        quotedExternalId: parsed.quotedExternalId,
        quotedContent: quoted?.content ?? null,
        quotedType: quoted?.type ?? null,
        sentAt,
      },
    });

    if (!opts.history) {
      await this.prisma.conversation.update({
        where: { id: conv.id },
        data: { updatedAt: new Date(), ...(direction === 'INBOUND' && (conv.status === 'RESOLVED' || conv.status === 'IN_PROGRESS') ? { status: 'OPEN' } : {}) },
      });
    }

    // Mensagem mandada pelo app do WhatsApp Business: o time assumiu a conversa
    if (direction === 'OUTBOUND' && !opts.history) {
      this.events.emit('conversation.human_message', { tenantId, conversationId: conv.id });
    }

    if (direction === 'INBOUND' && !opts.history) {
      // Mensagem que a API não mostra: fica na conversa e avisa o time, mas não acorda bot (a resposta
      // não faria sentido e, se for propaganda de empresa, nem é entregue). Como 1ª mensagem do número
      // quase sempre é propaganda, então também não vira card: se for gente, o card sai na próxima.
      const unsupported = m.type === 'unsupported';
      const candidate = await this.candidateStatus(tenantId, contact, parsed, firstMessage);
      if (unsupported) this.logger.log(`[Cloud] Mensagem não suportada de ${customerWaId} (${m.id}): sem bot${firstMessage ? ' e sem card' : ''}`);
      // Alimenta o funil: lead novo que chamou agora cai na 1ª etapa
      const origin = referral
        ? `Origem: Anúncio${contact.adHeadline ? ` — ${contact.adHeadline}` : ''}`
        : fromLink ? `Origem: WhatsApp — ${originLabel(contact)}` : 'Origem: WhatsApp';
      if (!(unsupported && firstMessage) && !candidate) {
        await this.funnel.ensureLead(tenantId, contact.id, isNewContact || referral || fromLink ? origin : undefined);
      }
      // Bots esperando a resposta desse contato seguem o fluxo
      if (candidate === 'new') {
        this.events.emit('whatsapp.candidate', { tenantId, contactId: contact.id, conversationId: conv.id, preview: parsed.content.slice(0, 300) });
      } else if (!unsupported) {
        this.events.emit('whatsapp.inbound', { tenantId, contactId: contact.id, conversationId: conv.id, firstMessage });
      }
      // Notifica os aparelhos com o PWA instalado
      this.notify.send(tenantId, 'message_whatsapp', {
        title: contact.name || phone,
        body: parsed.content.slice(0, 140),
        url: `/dashboard/conversas?conv=${conv.id}&phone=${encodeURIComponent(phone)}`,
        tag: conv.id,
      });
    }
  }

  /**
   * Quem procurou a Dua para trabalhar aqui não é lead. 'new': acabou de ser identificado (ganha a etiqueta,
   * sai do bot de qualificação e do funil). 'known': já tinha a etiqueta. null: segue o caminho normal.
   * Só vale na 1ª mensagem ou durante o bot de qualificação de um contato novo: conversa em andamento não muda.
   */
  private async candidateStatus(
    tenantId: string,
    contact: { id: string; type: string; tags: string[] | null; createdAt: Date; monthlyRevenue: string | null; saleModel: string | null },
    parsed: ParsedMessage,
    firstMessage: boolean,
  ): Promise<'new' | 'known' | null> {
    if (contact.type !== 'LEAD') return null;
    const tags = contact.tags ?? [];
    if (tags.includes(CANDIDATE_TAG)) return 'known';
    if (!looksLikeCandidate(parsed.type, parsed.content)) return null;
    if (contact.monthlyRevenue || contact.saleModel) return null;
    if (Date.now() - contact.createdAt.getTime() > NEW_CONTACT_MS) return null;
    const running = { contactId: contact.id, status: { in: ['RUNNING', 'WAITING_REPLY'] }, meetingId: null, automation: { trigger: 'WHATSAPP_FIRST_MESSAGE' as const } };
    if (!firstMessage && !(await this.prisma.automationRun.findFirst({ where: { tenantId, ...running }, select: { id: true } }))) return null;

    await this.prisma.contact.update({ where: { id: contact.id }, data: { tags: [...tags, CANDIDATE_TAG] } });
    await this.prisma.automationRun.updateMany({
      where: { tenantId, ...running },
      data: { status: 'CANCELLED', finishedAt: new Date(), nextRunAt: null, lastError: 'Candidatura' },
    });
    // Card que o bot criou nesta sessão: candidatura não fica no funil de vendas
    await this.prisma.pipelineLead.deleteMany({ where: { contactId: contact.id, wonAt: null, stage: { pipeline: { tenantId } } } });
    this.logger.log(`[Cloud] Contato ${contact.id} identificado como candidatura: fora do bot e do funil`);
    return 'new';
  }

  private async applyStatus(s: any) {
    if (!s?.id) return;
    const at = s.timestamp ? new Date(Number(s.timestamp) * 1000) : new Date();
    const data: any = {};
    if (s.status === 'delivered') data.deliveredAt = at;
    if (s.status === 'read') data.readAt = at;
    if (s.status === 'failed') data.errorCode = String(s.errors?.[0]?.code ?? 'failed');
    if (Object.keys(data).length === 0) return;
    await this.prisma.message.updateMany({ where: { externalId: s.id }, data });
  }
}
