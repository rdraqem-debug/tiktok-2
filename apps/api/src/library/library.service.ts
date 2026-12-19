import { Inject, Injectable } from '@nestjs/common';
import { creativeAssets, type Database } from '@raqeem/db';
import { NotFoundError, ValidationError, newId } from '@raqeem/shared';
import { and, desc, eq, isNull } from 'drizzle-orm';
import { AuditService } from '../audit/audit.service';
import { DB } from '../common/tokens';

export interface AssetInput {
  name?: string;
  dataUrl?: string;
  url?: string;
}

export interface AssetView {
  id: string;
  name: string;
  kind: string;
  mime: string | null;
  byteSize: number | null;
  width: number | null;
  height: number | null;
  url: string | null;
  /** Present only for files small enough to send inline; a big file has a null here. */
  dataUrl: string | null;
  createdAt: Date;
  createdBy: string | null;
}

const DATA_URL = /^data:(image|video)\/([a-z0-9.+-]+);base64,(.+)$/i;
/** Above this the bytes are not sent to the browser in a list; the picker still works. */
const INLINE_LIMIT = 300_000;

/**
 * Read the pixel size out of the file header. A dimension shown next to an
 * asset has to come from the file itself, so this reads PNG, GIF, WebP and
 * JPEG headers and returns null for anything else rather than guessing.
 */
export function imageSize(bytes: Buffer): { width: number; height: number } | null {
  if (bytes.length >= 24 && bytes.readUInt32BE(0) === 0x89504e47) {
    return { width: bytes.readUInt32BE(16), height: bytes.readUInt32BE(20) };
  }
  if (bytes.length >= 10 && bytes.subarray(0, 3).toString('ascii') === 'GIF') {
    return { width: bytes.readUInt16LE(6), height: bytes.readUInt16LE(8) };
  }
  if (
    bytes.length >= 30 &&
    bytes.subarray(0, 4).toString('ascii') === 'RIFF' &&
    bytes.subarray(8, 12).toString('ascii') === 'WEBP'
  ) {
    const chunk = bytes.subarray(12, 16).toString('ascii');
    if (chunk === 'VP8X') return { width: 1 + bytes.readUIntLE(24, 3), height: 1 + bytes.readUIntLE(27, 3) };
    if (chunk === 'VP8 ') return { width: bytes.readUInt16LE(26) & 0x3fff, height: bytes.readUInt16LE(28) & 0x3fff };
    if (chunk === 'VP8L' && bytes.length >= 25) {
      const bits = bytes.readUInt32LE(21);
      return { width: (bits & 0x3fff) + 1, height: ((bits >> 14) & 0x3fff) + 1 };
    }
  }
  if (bytes.length >= 4 && bytes[0] === 0xff && bytes[1] === 0xd8) {
    let offset = 2;
    while (offset + 9 < bytes.length) {
      if (bytes[offset] !== 0xff) {
        offset += 1;
        continue;
      }
      const marker = bytes[offset + 1] ?? 0;
      if (marker === 0xd8 || marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) {
        offset += 2;
        continue;
      }
      const length = bytes.readUInt16BE(offset + 2);
      const isStartOfFrame = marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc;
      if (isStartOfFrame) {
        return { height: bytes.readUInt16BE(offset + 5), width: bytes.readUInt16BE(offset + 7) };
      }
      offset += 2 + length;
    }
  }
  return null;
}

/**
 * The creative library: files kept once and reused across ads. Uploads are
 * stored as data URLs exactly as the ad form already sends them, so an ad that
 * picks from here renders through the same path as an ad that uploaded.
 */
@Injectable()
export class LibraryService {
  constructor(
    @Inject(DB) private readonly database: Database,
    private readonly audit: AuditService,
  ) {}

  private view(row: typeof creativeAssets.$inferSelect): AssetView {
    const inline = row.byteSize === null || row.byteSize <= INLINE_LIMIT;
    return {
      id: row.id,
      name: row.name,
      kind: row.kind,
      mime: row.mime ?? null,
      byteSize: row.byteSize ?? null,
      width: row.width ?? null,
      height: row.height ?? null,
      url: row.url ?? null,
      dataUrl: inline ? (row.dataUrl ?? null) : null,
      createdAt: row.createdAt,
      createdBy: row.createdBy ?? null,
    };
  }

  async list(adAccountId: string, limit = 60): Promise<AssetView[]> {
    const rows = await this.database
      .select()
      .from(creativeAssets)
      .where(and(eq(creativeAssets.adAccountId, adAccountId), isNull(creativeAssets.archivedAt)))
      .orderBy(desc(creativeAssets.createdAt))
      .limit(Math.min(Math.max(limit, 1), 120));
    return rows.map((row) => this.view(row));
  }

  async get(adAccountId: string, assetId: string) {
    const [row] = await this.database
      .select()
      .from(creativeAssets)
      .where(and(eq(creativeAssets.id, assetId), eq(creativeAssets.adAccountId, adAccountId)))
      .limit(1);
    if (!row || row.archivedAt) throw new NotFoundError('الإبداع غير موجود في المكتبة');
    return row;
  }

  /**
   * Save an upload or a link into the library. Called both by the library form
   * and by the ad form, so a file uploaded inside an ad is reusable afterwards.
   */
  async create(adAccountId: string, input: AssetInput, actor: string, requestId?: string) {
    const dataUrl = input.dataUrl?.trim();
    const url = input.url?.trim();
    if (!dataUrl && !url) throw new ValidationError('المكتبة تحتاج ملفاً أو رابطاً');
    if (dataUrl && url) throw new ValidationError('اختر ملفاً أو رابطاً، لا الاثنين');

    let kind = 'image';
    let mime: string | null = null;
    let byteSize: number | null = null;
    let width: number | null = null;
    let height: number | null = null;

    if (dataUrl) {
      const match = DATA_URL.exec(dataUrl);
      if (!match) throw new ValidationError('الملف يجب أن يكون صورة أو فيديو بصيغة data URL');
      kind = match[1]!.toLowerCase();
      mime = `${match[1]!.toLowerCase()}/${match[2]!.toLowerCase()}`;
      const bytes = Buffer.from(match[3]!, 'base64');
      byteSize = bytes.length;
      if (kind === 'image') {
        const size = imageSize(bytes);
        width = size?.width ?? null;
        height = size?.height ?? null;
      }
    } else {
      kind = /\.(mp4|mov|webm|m4v)(\?|$)/i.test(url!) ? 'video' : 'image';
    }

    const id = newId('ca');
    await this.database.insert(creativeAssets).values({
      id,
      adAccountId,
      name: (input.name ?? '').trim().slice(0, 160) || `إبداع ${new Date().toISOString().slice(0, 10)}`,
      kind,
      mime,
      byteSize,
      width,
      height,
      url: url ?? null,
      dataUrl: dataUrl ?? null,
      source: dataUrl ? 'upload' : 'link',
      createdBy: actor,
    });
    await this.audit.record({
      actorType: 'user',
      actorId: actor,
      action: 'creative_asset.created',
      entityType: 'creative',
      entityId: id,
      adAccountId,
      before: null,
      after: { name: input.name ?? null, kind, width, height, byteSize, source: dataUrl ? 'upload' : 'link' },
      metadata: {},
      requestId,
    });
    return { id, kind, width, height, byteSize };
  }

  async archive(adAccountId: string, assetId: string, actor: string, requestId?: string) {
    const row = await this.get(adAccountId, assetId);
    await this.database
      .update(creativeAssets)
      .set({ archivedAt: new Date() })
      .where(eq(creativeAssets.id, row.id));
    await this.audit.record({
      actorType: 'user',
      actorId: actor,
      action: 'creative_asset.archived',
      entityType: 'creative',
      entityId: row.id,
      adAccountId,
      before: { name: row.name },
      after: { archived: true },
      metadata: {},
      requestId,
    });
    return { id: row.id, archived: true };
  }
}
