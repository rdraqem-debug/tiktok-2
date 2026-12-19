import 'reflect-metadata';
import { Transform } from 'node:stream';
import { NestFactory } from '@nestjs/core';
import { FastifyAdapter, type NestFastifyApplication } from '@nestjs/platform-fastify';
import { createLogger, loadConfig, startTelemetry, stopTelemetry } from '@raqeem/shared';
import { AppModule } from './app.module';
import { applyVaultSecrets } from '@raqeem/shared';

async function bootstrap(): Promise<void> {
  // Secrets first: the config is built from what Vault returned, not from .env.
  const vault = await applyVaultSecrets();
  const config = loadConfig();
  if (vault.source === 'vault') {
    console.log(`secrets loaded from vault: ${vault.keys.join(', ')}`);
  }
  const logger = createLogger({
    service: 'raqeem-api',
    level: config.LOG_LEVEL,
    pretty: config.NODE_ENV === 'development',
  });

  startTelemetry({
    serviceName: 'raqeem-api',
    otlpEndpoint: config.OTEL_EXPORTER_OTLP_ENDPOINT,
    enabled: config.OTEL_ENABLED,
  });

  const adapter = new FastifyAdapter({ trustProxy: true, bodyLimit: 20_971_520 });
  const app = await NestFactory.create<NestFastifyApplication>(AppModule, adapter, {
    logger: false,
    rawBody: false,
  });

  app.enableShutdownHooks();

  /**
   * The public tracking routes take a small JSON body and nothing else.
   *
   * The global limit is 20 MB for uploads. A declared length over 16 KB is
   * refused before the body is read; a body sent without a length is counted
   * as it arrives and cut at the same limit. Both paths attach an error
   * listener, because an unhandled stream error would take the process down -
   * a hostile body must cost the caller, not the service.
   */
  const tracking = app.getHttpAdapter().getInstance();
  const TRACKING_BODY_LIMIT = 16_384;
  tracking.addHook('onRequest', async (request, reply) => {
    if (!request.url.startsWith('/track')) return;
    const declared = Number(request.headers['content-length'] ?? 0);
    if (Number.isFinite(declared) && declared > TRACKING_BODY_LIMIT) {
      await reply.code(413).send({ ok: false, reason: 'payload_too_large' });
    }
  });
  tracking.addHook('preParsing', (request, _reply, payload, done) => {
    if (!request.url.startsWith('/track')) {
      done(null, payload);
      return;
    }
    let seen = 0;
    const limiter = new Transform({
      transform(chunk: Buffer, _encoding, callback) {
        seen += chunk.length;
        if (seen > TRACKING_BODY_LIMIT) {
          callback(Object.assign(new Error('payload_too_large'), { statusCode: 413 }));
          return;
        }
        callback(null, chunk);
      },
    });
    limiter.on('error', () => undefined);
    payload.on('error', () => undefined);
    payload.pipe(limiter);
    done(null, limiter);
  });
  app.getHttpAdapter().getInstance().addHook('onSend', async (_request, reply, payload) => {
    void reply.header('x-content-type-options', 'nosniff');
    return payload;
  });

  await app.listen({ port: config.API_PORT, host: '0.0.0.0' });
  logger.info({ port: config.API_PORT }, 'raqeem api listening');

  const shutdown = async (signal: string): Promise<void> => {
    logger.info({ signal }, 'shutting down');
    await app.close();
    await stopTelemetry();
    process.exit(0);
  };
  process.on('SIGTERM', () => void shutdown('SIGTERM'));
  process.on('SIGINT', () => void shutdown('SIGINT'));
}

void bootstrap();
