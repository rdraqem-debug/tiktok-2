/** TikTok Business API response envelope (open_api v1.3). */
export interface TikTokEnvelope<T> {
  code: number;
  message: string;
  request_id: string;
  data: T;
}

export interface PageInfo {
  page: number;
  page_size: number;
  total_number: number;
  total_page: number;
}

/** What TikTok returns: a list plus a nested page_info block. */
export interface PagedData<T> {
  list: T[];
  page_info?: PageInfo;
}

/** What we return: the same information, flat and with one naming style. */
export interface Paged<T> {
  list: T[];
  page: number;
  pageSize: number;
  totalNumber: number;
  totalPage: number;
}

export interface AdvertiserInfo {
  advertiser_id: string;
  advertiser_name: string;
  currency?: string;
  timezone?: string;
  status?: string;
  role?: string;
}

export interface Campaign {
  campaign_id: string;
  campaign_name: string;
  objective_type?: string;
  operation_status?: string;
  budget_mode?: string;
  budget?: number;
  create_time?: string;
  modify_time?: string;
}

export interface AdGroup {
  adgroup_id: string;
  adgroup_name: string;
  campaign_id?: string;
  operation_status?: string;
  budget_mode?: string;
  budget?: number;
  optimization_goal?: string;
}

export interface Ad {
  ad_id: string;
  ad_name: string;
  adgroup_id?: string;
  campaign_id?: string;
  operation_status?: string;
  create_time?: string;
}

export interface ReportRow {
  dimensions: Record<string, string>;
  metrics: Record<string, number | string>;
}

export interface ReportData {
  list: ReportRow[];
  page_info?: PageInfo;
}

export interface ListParams {
  page?: number;
  pageSize?: number;
  filtering?: Record<string, unknown>;
}

export interface ReportParams {
  advertiserId: string;
  reportType: 'BASIC' | 'AUDIENCE' | 'PLAYABLE_AD';
  dataLevel: 'AUCTION_ADVERTISER' | 'AUCTION_CAMPAIGN' | 'AUCTION_ADGROUP' | 'AUCTION_AD';
  dimensions: string[];
  metrics: string[];
  startDate: string;
  endDate: string;
  page?: number;
  pageSize?: number;
  filtering?: Array<{ field_name: string; filter_type: string; filter_value: string }>;
}
