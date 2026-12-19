import { describe, expect, it } from 'vitest';
import campaignsFixture from './fixtures/campaigns-list.json';
import advertiserFixture from './fixtures/advertiser-info.json';
import errorFixture from './fixtures/report-error.json';
import { TikTokApiError, TikTokClient, type HttpRequest, type HttpResponse, type HttpTransport } from '../src';

/**
 * Contract test: the client is driven against recorded TikTok responses (the
 * shapes documented for the Business API), so a change in our parsing breaks
 * here before it reaches an account.
 */
class RecordedTransport implements HttpTransport {
  readonly requests: HttpRequest[] = [];

  constructor(private readonly responses: Array<{ match: string; response: Partial<HttpResponse> & { body: unknown } }>) {}

  async send(request: HttpRequest): Promise<HttpResponse> {
    this.requests.push(request);
    const found = this.responses.find((entry) => request.url.includes(entry.match));
    if (!found) {
      throw new Error(`no recorded response for ${request.url}`);
    }
    return {
      status: found.response.status ?? 200,
      headers: found.response.headers ?? {},
      body: JSON.stringify(found.response.body),
    };
  }
}

function clientWith(transport: HttpTransport): TikTokClient {
  return new TikTokClient({
    accessToken: 'act.test-token-not-real',
    transport,
    requestsPerSecond: 1000,
    maxRetries: 0,
  });
}

describe('TikTok read client against recorded responses', () => {
  it('maps a recorded campaign list, including paging metadata', async () => {
    const transport = new RecordedTransport([{ match: '/campaign/get/', response: { body: campaignsFixture } }]);
    const page = await clientWith(transport).listCampaigns('7000000000000000001');

    expect(page.list).toHaveLength(2);
    expect(page.list[0]?.campaign_name).toBe('Ramadan - KSA - Conversion');
    expect(page.list[1]?.budget_mode).toBe('BUDGET_MODE_TOTAL');
    expect(page.totalPage).toBe(1);
  });

  it('sends the access token in the header, never in the URL, and only ever uses GET', async () => {
    const transport = new RecordedTransport([{ match: '/campaign/get/', response: { body: campaignsFixture } }]);
    await clientWith(transport).listCampaigns('7000000000000000001', { page: 2, pageSize: 50 });

    const [request] = transport.requests;
    expect(request?.method).toBe('GET');
    expect(request?.url).not.toContain('act.test-token-not-real');
    expect(request?.headers['Access-Token']).toBe('act.test-token-not-real');
    const url = new URL(request?.url ?? 'http://x');
    expect(url.searchParams.get('advertiser_id')).toBe('7000000000000000001');
    expect(url.searchParams.get('page')).toBe('2');
    expect(url.searchParams.get('page_size')).toBe('50');
  });

  it('maps the advertiser info response', async () => {
    const transport = new RecordedTransport([{ match: '/advertiser/info/', response: { body: advertiserFixture } }]);
    const advertisers = await clientWith(transport).getAdvertiserInfo(['7000000000000000001']);
    expect(advertisers[0]).toMatchObject({ advertiser_id: '7000000000000000001', currency: 'SAR' });
  });

  it('turns a non-zero TikTok code into a typed error carrying the request id', async () => {
    const transport = new RecordedTransport([{ match: '/report/integrated/get/', response: { body: errorFixture } }]);
    await expect(
      clientWith(transport).getReport({
        advertiserId: '7000000000000000001',
        reportType: 'BASIC',
        dataLevel: 'AUCTION_CAMPAIGN',
        dimensions: ['campaign_id'],
        metrics: ['spend', 'impressions'],
        startDate: '2026-12-01',
        endDate: '2026-12-17',
      }),
    ).rejects.toBeInstanceOf(TikTokApiError);
  });

  it('retries a 500 and then succeeds', async () => {
    let calls = 0;
    const transport: HttpTransport = {
      async send() {
        calls += 1;
        if (calls === 1) {
          return { status: 503, headers: {}, body: 'unavailable' };
        }
        return { status: 200, headers: {}, body: JSON.stringify(campaignsFixture) };
      },
    };
    const page = await new TikTokClient({
      accessToken: 'act.test-token-not-real',
      transport,
      requestsPerSecond: 1000,
      maxRetries: 2,
    }).listCampaigns('7000000000000000001');
    expect(calls).toBe(2);
    expect(page.list).toHaveLength(2);
  });

  it('walks every page until total_page', async () => {
    const transport: HttpTransport = {
      async send(request) {
        const page = Number(new URL(request.url).searchParams.get('page') ?? '1');
        return {
          status: 200,
          headers: {},
          body: JSON.stringify({
            code: 0,
            message: 'OK',
            request_id: `req-${page}`,
            data: {
              list: [{ campaign_id: `c${page}`, campaign_name: `campaign ${page}` }],
              page_info: { page, page_size: 1, total_number: 3, total_page: 3 },
            },
          }),
        };
      },
    };
    const campaigns = await clientWith(transport).listAllCampaigns('7000000000000000001');
    expect(campaigns.map((c) => c.campaign_id)).toEqual(['c1', 'c2', 'c3']);
  });

  it('exposes no write method at all', () => {
    const client = clientWith(new RecordedTransport([]));
    const methodNames = Object.getOwnPropertyNames(Object.getPrototypeOf(client));
    const writeish = methodNames.filter((name) => /create|update|delete|pause|enable|write|post/i.test(name));
    expect(writeish).toEqual([]);
    expect(client.readOnly).toBe(true);
  });
});
