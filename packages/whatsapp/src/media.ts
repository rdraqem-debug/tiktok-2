import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import type { WhatsAppConfig } from './config';
import type { FetchLike } from './client';

/**
 * Media in both directions.
 *
 * Inbound: Meta gives a media id, not a file. We ask Meta for the URL, fetch it
 * with the token, and store the bytes on disk, because Meta's URLs expire in
 * minutes and the inbox has to show the picture later.
 *
 * Outbound: Meta fetches the file from a public https URL itself, so a reply
 * carries a link; that is also why nothing is uploaded from here.
 */

export const MAX_MEDIA_BYTES = 16 * 1024 * 1024;

export function mediaDir(env: NodeJS.ProcessEnv = process.env): string {
  return env.WHATSAPP_MEDIA_DIR || '/data/whatsapp-media';
}

export function mediaKindForMime(mime: string | null | undefined): 'image' | 'video' | 'audio' | 'document' {
  const value = String(mime ?? '').toLowerCase();
  if (value.startsWith('image/')) return 'image';
  if (value.startsWith('video/')) return 'video';
  if (value.startsWith('audio/')) return 'audio';
  return 'document';
}

function extensionFor(mime: string | null | undefined): string {
  const value = String(mime ?? '').toLowerCase();
  const map: Record<string, string> = {
    'image/jpeg': 'jpg',
    'image/png': 'png',
    'image/webp': 'webp',
    'video/mp4': 'mp4',
    'audio/ogg': 'ogg',
    'audio/mpeg': 'mp3',
    'audio/mp4': 'm4a',
    'application/pdf': 'pdf',
  };
  return map[value] ?? 'bin';
}

export interface StoredMedia {
  ok: boolean;
  path?: string;
  mimeType?: string;
  size?: number;
  error?: string;
}

/** Ask Meta where the file is, then fetch and keep it. */
export async function downloadInboundMedia(
  config: WhatsAppConfig,
  mediaId: string,
  options: { fetchImpl?: FetchLike; dir?: string } = {},
): Promise<StoredMedia> {
  const doFetch = options.fetchImpl ?? (globalThis.fetch as FetchLike);
  const dir = options.dir ?? mediaDir();

  try {
    const infoResponse = await doFetch(`${config.graphBaseUrl}/${config.apiVersion}/${mediaId}`, {
      headers: { authorization: `Bearer ${config.accessToken}` },
      signal: AbortSignal.timeout(config.timeoutMs),
    });
    const info: any = await infoResponse.json().catch(() => ({}));
    if (!infoResponse.ok || !info?.url) {
      return { ok: false, error: `تعذّر الحصول على رابط الملف من ميتا (HTTP ${infoResponse.status})` };
    }
    const size = Number(info.file_size ?? 0);
    if (size > MAX_MEDIA_BYTES) return { ok: false, error: `حجم الملف ${size} يتجاوز الحد المسموح` };

    const fileResponse = await doFetch(info.url, {
      headers: { authorization: `Bearer ${config.accessToken}` },
      signal: AbortSignal.timeout(config.timeoutMs * 2),
    });
    if (!fileResponse.ok) return { ok: false, error: `تعذّر تنزيل الملف (HTTP ${fileResponse.status})` };
    const buffer = Buffer.from(await fileResponse.arrayBuffer());
    if (buffer.byteLength > MAX_MEDIA_BYTES) return { ok: false, error: 'الملف أكبر من الحد المسموح' };

    const mime = String(info.mime_type ?? fileResponse.headers.get('content-type') ?? 'application/octet-stream');
    await mkdir(dir, { recursive: true });
    const filePath = path.join(dir, `${mediaId}.${extensionFor(mime)}`);
    await writeFile(filePath, buffer);
    return { ok: true, path: filePath, mimeType: mime, size: buffer.byteLength };
  } catch (error: any) {
    return { ok: false, error: `تعذّر تنزيل الملف: ${String(error?.message || error).slice(0, 200)}` };
  }
}

/** Outbound media is a link Meta fetches itself; it must be public https. */
export function assertPublicLink(link: string): { ok: boolean; reason?: string } {
  try {
    const url = new URL(link);
    if (url.protocol !== 'https:') return { ok: false, reason: 'ميتا تحتاج رابطاً https عاماً للملف.' };
    return { ok: true };
  } catch {
    return { ok: false, reason: 'رابط الملف غير صالح.' };
  }
}
