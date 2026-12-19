import { Body, Controller, Get, Inject, Param, Post, Query, Req, Res } from '@nestjs/common';
import { createReadStream } from 'node:fs';
import type { FastifyReply } from 'fastify';
import { z } from 'zod';
import { Public } from '../authz/public.decorator';
import { parseOrThrow } from '../common/zod';
import { WhatsappService } from './whatsapp.service';

interface RawRequest {
  rawBody?: Buffer;
  headers: Record<string, string | string[] | undefined>;
  body: unknown;
}

const templateSchema = z.object({
  name: z.string().min(1).max(120),
  language: z.string().min(2).max(10).default('ar'),
  bodyParams: z.array(z.string().max(1000)).max(10).optional(),
  headerParams: z.array(z.string().max(1000)).max(3).optional(),
});

const mediaSchema = z.object({
  link: z.string().url(),
  mimeType: z.string().max(120).optional(),
  filename: z.string().max(200).optional(),
  caption: z.string().max(1024).optional(),
});

const sendSchema = z
  .object({
    to: z.string().min(8).max(30),
    text: z.string().max(4096).optional(),
    template: templateSchema.optional(),
    media: mediaSchema.optional(),
    replyTo: z.string().max(200).nullish(),
  })
  .refine(
    (value) => Boolean(value.template) || Boolean(value.media) || Boolean(value.text && value.text.trim().length > 0),
    { message: 'text أو template أو media مطلوب' },
  );

const templateInputSchema = z.object({
  name: z.string().regex(/^[a-z0-9_]{1,120}$/),
  language: z.string().min(2).max(10).default('ar'),
  category: z.enum(['MARKETING', 'UTILITY', 'AUTHENTICATION']).default('UTILITY'),
  body: z.string().min(1).max(1024),
  header: z.string().max(60).optional(),
  footer: z.string().max(60).optional(),
  buttons: z
    .array(z.object({ type: z.enum(['QUICK_REPLY', 'URL']), text: z.string().max(25), url: z.string().url().optional() }))
    .max(3)
    .optional(),
});

const optInSchema = z.object({
  status: z.enum(['opted_in', 'opted_out']).default('opted_in'),
  source: z.string().max(40).default('manual'),
  evidence: z.string().max(500).nullish(),
  note: z.string().max(500).nullish(),
});

function header(request: RawRequest, name: string): string | null {
  const value = request.headers[name];
  if (Array.isArray(value)) return value[0] ?? null;
  return value ?? null;
}

/**
 * The official WhatsApp Cloud API connector.
 *
 * Meta side:   GET/POST /whatsapp/webhook
 * Settings:    GET /whatsapp/state, templates, contacts, media
 * Sending:     POST /whatsapp/messages (a signed-in person), POST /whatsapp/relay/messages (the CRM)
 */
@Controller('whatsapp')
export class WhatsappController {
  constructor(@Inject(WhatsappService) private readonly whatsapp: WhatsappService) {}

  @Get('webhook')
  @Public()
  async verify(@Query() query: Record<string, string>, @Res() reply: FastifyReply): Promise<void> {
    const verdict = this.whatsapp.verifySubscription(query);
    if (!verdict.ok || !verdict.challenge) {
      await reply.status(403).type('text/plain').send(verdict.reason ?? 'رفض');
      return;
    }
    await reply.status(200).type('text/plain').send(verdict.challenge);
  }

  @Post('webhook')
  @Public()
  async receive(@Req() request: RawRequest, @Res() reply: FastifyReply): Promise<void> {
    const outcome = await this.whatsapp.handleWebhook({
      rawBody: request.rawBody ?? null,
      signature: header(request, 'x-hub-signature-256'),
      payload: request.body,
    });
    await reply.status(outcome.status).send(outcome.body);
  }

  @Get('state')
  async state() {
    return this.whatsapp.state();
  }

  @Get('messages')
  async messages(@Query('limit') limit?: string) {
    const parsed = Number(limit);
    return this.whatsapp.messages(Number.isFinite(parsed) && parsed > 0 ? Math.min(Math.floor(parsed), 200) : 25);
  }

  /** The stored bytes of an inbound media message, for the inbox to render. */
  @Get('messages/:id/media')
  async media(@Param('id') id: string, @Res() reply: FastifyReply): Promise<void> {
    const row = await this.whatsapp.media(id);
    if (!row || !row.mediaPath) {
      await reply.status(404).send({ error: 'لا يوجد ملف محفوظ لهذه الرسالة' });
      return;
    }
    await reply
      .status(200)
      .header('content-type', row.mediaMimeType || 'application/octet-stream')
      .header('content-disposition', `inline; filename="${row.mediaFilename || `${row.id}.bin`}"`)
      .send(createReadStream(row.mediaPath));
  }

  @Get('contacts')
  async contacts(@Query('limit') limit?: string) {
    const parsed = Number(limit);
    return this.whatsapp.contacts(Number.isFinite(parsed) && parsed > 0 ? Math.min(Math.floor(parsed), 500) : 100);
  }

  @Get('contacts/:waId')
  async contact(@Param('waId') waId: string) {
    return this.whatsapp.contact(waId);
  }

  @Post('contacts/:waId/optin')
  async optIn(@Param('waId') waId: string, @Body() body: unknown) {
    const input = parseOrThrow(optInSchema, body ?? {}, 'optin');
    return this.whatsapp.recordPermission(waId, { ...input, status: input.status });
  }

  @Get('templates')
  async templates() {
    return this.whatsapp.templates();
  }

  @Post('templates/sync')
  async syncTemplates() {
    return this.whatsapp.syncTemplates();
  }

  @Post('templates')
  async createTemplate(@Body() body: unknown, @Res() reply: FastifyReply): Promise<void> {
    const input = parseOrThrow(templateInputSchema, body, 'template');
    const components: Array<Record<string, unknown>> = [];
    if (input.header) components.push({ type: 'HEADER', format: 'TEXT', text: input.header });
    components.push({ type: 'BODY', text: input.body });
    if (input.footer) components.push({ type: 'FOOTER', text: input.footer });
    if (input.buttons && input.buttons.length > 0) {
      components.push({
        type: 'BUTTONS',
        buttons: input.buttons.map((button) =>
          button.type === 'URL'
            ? { type: 'URL', text: button.text, url: button.url }
            : { type: 'QUICK_REPLY', text: button.text },
        ),
      });
    }

    const outcome = await this.whatsapp.createTemplate({
      name: input.name,
      language: input.language,
      category: input.category,
      components,
    });
    await reply.status(outcome.ok ? 201 : 422).send(outcome);
  }

  @Post('messages')
  async send(@Body() body: unknown, @Res() reply: FastifyReply): Promise<void> {
    const input = parseOrThrow(sendSchema, body, 'send');
    const outcome = await this.whatsapp.send(
      {
        to: input.to,
        ...(input.text ? { text: input.text } : {}),
        ...(input.template ? { template: input.template } : {}),
        ...(input.media ? { media: input.media } : {}),
        ...(input.replyTo ? { replyTo: input.replyTo } : {}),
      },
      'settings',
    );
    await reply.status(outcome.status).send(outcome.body);
  }

  @Post('relay/messages')
  @Public()
  async relay(@Body() body: unknown, @Req() request: RawRequest, @Res() reply: FastifyReply): Promise<void> {
    const authorization = header(request, 'authorization') ?? '';
    const token = authorization.startsWith('Bearer ')
      ? authorization.slice('Bearer '.length).trim()
      : header(request, 'x-raqeem-whatsapp-token');
    if (!this.whatsapp.relayTokenMatches(token)) {
      await reply.status(401).send({ error: 'غير مصرح' });
      return;
    }

    const input = parseOrThrow(sendSchema, body, 'relay');
    const outcome = await this.whatsapp.send(
      {
        to: input.to,
        ...(input.text ? { text: input.text } : {}),
        ...(input.template ? { template: input.template } : {}),
        ...(input.media ? { media: input.media } : {}),
        ...(input.replyTo ? { replyTo: input.replyTo } : {}),
      },
      'crm',
    );
    await reply.status(outcome.status).send(outcome.body);
  }
}
