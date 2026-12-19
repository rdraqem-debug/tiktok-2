export interface HttpResponse {
  status: number;
  headers: Record<string, string>;
  body: string;
}

export interface HttpRequest {
  method: 'GET';
  url: string;
  headers: Record<string, string>;
  signal?: AbortSignal;
}

/** Injectable so tests can replay a recorded TikTok response without the network. */
export interface HttpTransport {
  send(request: HttpRequest): Promise<HttpResponse>;
}

export const fetchTransport: HttpTransport = {
  async send(request) {
    const response = await fetch(request.url, {
      method: request.method,
      headers: request.headers,
      signal: request.signal,
    });
    const headers: Record<string, string> = {};
    response.headers.forEach((value, key) => {
      headers[key.toLowerCase()] = value;
    });
    return { status: response.status, headers, body: await response.text() };
  },
};
