import { diag, DiagConsoleLogger, DiagLogLevel, type Tracer } from '@opentelemetry/api';
import { OTLPTraceExporter } from '@opentelemetry/exporter-trace-otlp-http';
import { HttpInstrumentation } from '@opentelemetry/instrumentation-http';
import { NodeSDK } from '@opentelemetry/sdk-node';

export interface TelemetryOptions {
  serviceName: string;
  serviceVersion?: string;
  otlpEndpoint?: string;
  enabled?: boolean;
  debug?: boolean;
}

let sdk: NodeSDK | undefined;

/**
 * Tracing is off unless an OTLP endpoint is configured, so local development
 * does not try to reach a collector that is not running.
 */
export function startTelemetry(options: TelemetryOptions): NodeSDK | undefined {
  if (!options.enabled || !options.otlpEndpoint) {
    return undefined;
  }
  if (options.debug) {
    diag.setLogger(new DiagConsoleLogger(), DiagLogLevel.WARN);
  }
  sdk = new NodeSDK({
    serviceName: options.serviceName,
    traceExporter: new OTLPTraceExporter({ url: `${options.otlpEndpoint.replace(/\/$/, '')}/v1/traces` }),
    instrumentations: [new HttpInstrumentation()],
  });
  sdk.start();
  return sdk;
}

export async function stopTelemetry(): Promise<void> {
  if (!sdk) return;
  await sdk.shutdown();
  sdk = undefined;
}

export type { Tracer };
