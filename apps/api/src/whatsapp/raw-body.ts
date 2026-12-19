import { Injectable, type OnModuleInit } from '@nestjs/common';
import { HttpAdapterHost } from '@nestjs/core';
import { Readable } from 'node:stream';

/**
 * Meta signs the webhook body, not a re-serialisation of it, so the handler
 * needs the exact bytes that arrived. Fastify parses JSON before Nest sees the
 * request, so this hook keeps a copy of the raw payload for the webhook path
 * only; every other route keeps streaming untouched.
 */
@Injectable()
export class RawBodyCapture implements OnModuleInit {
  constructor(private readonly adapterHost: HttpAdapterHost) {}

  onModuleInit(): void {
    const instance = this.adapterHost.httpAdapter?.getInstance?.() as
      | { addHook?: (name: string, handler: (request: any, reply: any, payload: any) => Promise<any>) => void }
      | undefined;
    if (!instance?.addHook) return;

    instance.addHook('preParsing', async (request: any, _reply: any, payload: any) => {
      const url = String(request?.url ?? '');
      if (!url.includes('/whatsapp/webhook')) return payload;
      const chunks: Buffer[] = [];
      for await (const chunk of payload) {
        chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
      }
      const buffer = Buffer.concat(chunks);
      request.rawBody = buffer;
      return Readable.from(buffer);
    });
  }
}
