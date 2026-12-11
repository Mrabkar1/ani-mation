/** Small fetch wrapper for the Django API (proxied by server.ts). Errors carry the server's envelope message. */
export class ApiError extends Error {
  status: number;
  code: string;
  details?: any;
  constructor(message: string, status: number, code: string, details?: any) {
    super(message);
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

const FRIENDLY: Record<string, string> = {
  backend_unavailable: 'The studio API server is not running. Start the backend and try again.',
  throttled: 'Too many requests. Please wait a moment and try again.',
};

export async function apiRequest<T = any>(
  method: string,
  url: string,
  body?: unknown,
  signal?: AbortSignal,
  extraHeaders?: Record<string, string>
): Promise<T> {
  let res: Response;
  try {
    const headers: Record<string, string> = { ...(extraHeaders || {}) };
    if (body !== undefined) headers['Content-Type'] = 'application/json';
    res = await fetch(url, {
      method,
      headers: Object.keys(headers).length > 0 ? headers : undefined,
      body: body === undefined ? undefined : JSON.stringify(body),
      signal,
    });
  } catch (err: any) {
    if (err?.name === 'AbortError') throw err;
    throw new ApiError('Network error: could not reach the server.', 0, 'network_error');
  }
  let data: any = null;
  try {
    data = await res.json();
  } catch {
    /* non-JSON body */
  }
  if (!res.ok || data?.success === false) {
    const code = data?.code || `http_${res.status}`;
    let message = FRIENDLY[code] || data?.error || `Request failed (HTTP ${res.status}).`;
    if (code === 'validation_error' && data?.details && typeof data.details === 'object') {
      const first = Object.entries(data.details)[0] as [string, any] | undefined;
      if (first) message = `${first[0]}: ${Array.isArray(first[1]) ? first[1][0] : first[1]}`;
    }
    throw new ApiError(message, res.status, code, data?.details);
  }
  return data as T;
}

export const getJson = <T = any>(url: string, signal?: AbortSignal) => apiRequest<T>('GET', url, undefined, signal);
export const postJson = <T = any>(url: string, body: unknown, signal?: AbortSignal) => apiRequest<T>('POST', url, body, signal);
export const deleteJson = <T = any>(url: string, signal?: AbortSignal) => apiRequest<T>('DELETE', url, undefined, signal);

export function errorMessage(err: unknown): string {
  if (err instanceof ApiError) return err.message;
  if (err instanceof Error) return err.message;
  return 'Unexpected error.';
}
