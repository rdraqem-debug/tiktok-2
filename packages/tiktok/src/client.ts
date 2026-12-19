import { ReadOnlyViolationError, type Logger } from '@raqeem/shared';
import { TikTokApiError } from './errors';
import { fetchTransport, type HttpTransport } from './http';
import { sleep, TokenBucket } from './rate-limit';
import type {
  Ad,
  AdGroup,
  AdvertiserInfo,
  Campaign,
  ListParams,
  Paged,
  PagedData,
  ReportData,
  ReportParams,
  TikTokEnvelope,
} from './types';

function toPaged<T>(data: PagedData<T>, fallbackPage: number): Paged<T> {
  const info = data.page_info;
  const list = data.list ?? [];
  return {
    list,
    page: info?.page ?? fallbackPage,
    pageSize: info?.page_size ?? list.length,
    totalNumber: info?.total_number ?? list.length,
    totalPage: info?.total_page ?? 1,
  };
}

export interface TikTokClientOptions {
  /**
   * Phase one uses a sandbox or read-only app token. The client never writes it
   * to a log, an error, or a returned object.
   */
  accessToken: string | (() => Promise<string>);
  baseUrl?: string;
  timeoutMs?: number;
  transport?: HttpTransport;
  logger?: Logger;
  /** Requests per second per app, from TikTok's documented app-level limit. */
  requestsPerSecond?: number;
  maxRetries?: number;
}

const READ_ENDPOINTS = {
  advertisers: '/oauth2/advertiser/get/',
  advertiserInfo: '/advertiser/info/',
  campaigns: '/campaign/get/',
  adGroups: '/adgroup/get/',
  ads: '/ad/get/',
  report: '/report/integrated/get/',
} as const;

/**
 * The read-only TikTok client. Every method here maps to a GET. There is no
 * write method on this class on purpose: in phase one a write goes through the
 * approval queue and the executor, which is a separate class in the worker.
 */
export class TikTokClient {
  readonly readOnly = true;
  private readonly baseUrl: string;
  private readonly timeoutMs: number;
  private readonly transport: HttpTransport;
  private readonly bucket: TokenBucket;
  private readonly maxRetries: number;
  private readonly logger?: Logger;

  constructor(private readonly options: TikTokClientOptions) {
    this.baseUrl = (options.baseUrl ?? 'https://business-api.tiktok.com/open_api/v1.3').replace(/\/$/, '');
    this.timeoutMs = options.timeoutMs ?? 15_000;
    this.transport = options.transport ?? fetchTransport;
    const perSecond = options.requestsPerSecond ?? 10;
    this.bucket = new TokenBucket(perSecond, perSecond);
    this.maxRetries = options.maxRetries ?? 3;
    this.logger = options.logger;
  }

  async listAdvertisers(params: ListParams = {}): Promise<Paged<AdvertiserInfo>> {
    const page = params.page ?? 1;
    const data = await this.get<PagedData<AdvertiserInfo>>(READ_ENDPOINTS.advertisers, {
      page,
      page_size: params.pageSize ?? 100,
    });
    return toPaged(data, page);
  }

  async getAdvertiserInfo(advertiserIds: string[]): Promise<AdvertiserInfo[]> {
    const data = await this.get<{ list: AdvertiserInfo[] }>(READ_ENDPOINTS.advertiserInfo, {
      advertiser_ids: JSON.stringify(advertiserIds),
    });
    return data.list ?? [];
  }

  async listCampaigns(advertiserId: string, params: ListParams = {}): Promise<Paged<Campaign>> {
    const page = params.page ?? 1;
    const data = await this.get<PagedData<Campaign>>(READ_ENDPOINTS.campaigns, {
      advertiser_id: advertiserId,
      page,
      page_size: params.pageSize ?? 100,
      ...(params.filtering ? { filtering: JSON.stringify(params.filtering) } : {}),
    });
    return toPaged(data, page);
  }

  async listAdGroups(advertiserId: string, params: ListParams = {}): Promise<Paged<AdGroup>> {
    const page = params.page ?? 1;
    const data = await this.get<PagedData<AdGroup>>(READ_ENDPOINTS.adGroups, {
      advertiser_id: advertiserId,
      page,
      page_size: params.pageSize ?? 100,
      ...(params.filtering ? { filtering: JSON.stringify(params.filtering) } : {}),
    });
    return toPaged(data, page);
  }

  async listAds(advertiserId: string, params: ListParams = {}): Promise<Paged<Ad>> {
    const page = params.page ?? 1;
    const data = await this.get<PagedData<Ad>>(READ_ENDPOINTS.ads, {
      advertiser_id: advertiserId,
      page,
      page_size: params.pageSize ?? 100,
      ...(params.filtering ? { filtering: JSON.stringify(params.filtering) } : {}),
    });
    return toPaged(data, page);
  }

  async getReport(params: ReportParams): Promise<ReportData> {
    return this.get<ReportData>(READ_ENDPOINTS.report, {
      advertiser_id: params.advertiserId,
      report_type: params.reportType,
      data_level: params.dataLevel,
      dimensions: JSON.stringify(params.dimensions),
      metrics: JSON.stringify(params.metrics),
      start_date: params.startDate,
      end_date: params.endDate,
      page: params.page ?? 1,
      page_size: params.pageSize ?? 100,
      ...(params.filtering ? { filtering: JSON.stringify(params.filtering) } : {}),
    });
  }

  /** Walks every page of a paged read, bounded so a bad cursor cannot loop forever. */
  async listAllCampaigns(advertiserId: string, maxPages = 50): Promise<Campaign[]> {
    const collected: Campaign[] = [];
    for (let page = 1; page <= maxPages; page += 1) {
      const result = await this.listCampaigns(advertiserId, { page });
      collected.push(...result.list);
      const totalPage = result.totalPage;
      if (page >= totalPage) break;
    }
    return collected;
  }

  private async resolveToken(): Promise<string> {
    const token =
      typeof this.options.accessToken === 'function'
        ? await this.options.accessToken()
        : this.options.accessToken;
    if (!token) {
      throw new ReadOnlyViolationError('No TikTok access token is configured for this process');
    }
    return token;
  }

  private async get<T>(path: string, query: Record<string, string | number>): Promise<T> {
    const url = new URL(`${this.baseUrl}${path}`);
    for (const [key, value] of Object.entries(query)) {
      url.searchParams.set(key, String(value));
    }
    const token = await this.resolveToken();

    let attempt = 0;
    for (;;) {
      const wait = this.bucket.reserve();
      if (wait > 0) await sleep(wait);

      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), this.timeoutMs);
      try {
        const response = await this.transport.send({
          method: 'GET',
          url: url.toString(),
          headers: {
            'Access-Token': token,
            'Content-Type': 'application/json',
            'User-Agent': 'raqeem/0.1 (+read-only)',
          },
          signal: controller.signal,
        });

        if (response.status === 429 || response.status >= 500) {
          if (attempt >= this.maxRetries) {
            throw new TikTokApiError(response.status, `HTTP ${response.status} after retries`);
          }
          attempt += 1;
          const retryAfter = Number(response.headers['retry-after'] ?? 0);
          const backoff =
            retryAfter > 0 ? retryAfter * 1000 : 2 ** attempt * 200 + Math.random() * 100;
          this.logger?.warn({ path, status: response.status, attempt }, 'tiktok retry');
          await sleep(backoff);
          continue;
        }

        if (response.status >= 400) {
          throw new TikTokApiError(response.status, `HTTP ${response.status}`);
        }

        const envelope = JSON.parse(response.body) as TikTokEnvelope<T>;
        if (envelope.code !== 0) {
          throw new TikTokApiError(envelope.code, envelope.message, envelope.request_id);
        }
        return envelope.data;
      } catch (error) {
        if (error instanceof TikTokApiError) throw error;
        if (attempt >= this.maxRetries) {
          throw new TikTokApiError(0, error instanceof Error ? error.message : 'network error');
        }
        attempt += 1;
        await sleep(2 ** attempt * 200 + Math.random() * 100);
      } finally {
        clearTimeout(timer);
      }
    }
  }
}
