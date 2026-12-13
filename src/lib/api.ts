/** Fetch wrapper with Correlation-ID propagation and localized user-friendly error mapping. */
export class ApiError extends Error {
  status: number;
  code: string;
  details?: any;
  requestId?: string;
  errorId?: string;
  constructor(
    message: string,
    status: number,
    code: string,
    details?: any,
    requestId?: string,
    errorId?: string
  ) {
    super(message);
    this.status = status;
    this.code = code;
    this.details = details;
    this.requestId = requestId;
    this.errorId = errorId;
  }
}

function getActiveLang(): 'fa' | 'en' {
  try {
    return window.localStorage.getItem('kinetix_lang') === 'fa' ? 'fa' : 'en';
  } catch {
    return 'en';
  }
}

const FRIENDLY_BY_LANG: Record<'en' | 'fa', Record<string, string>> = {
  en: {
    backend_unavailable: 'The studio API server is temporarily unavailable. Please try again.',
    network_error: 'Network error: could not reach the studio server.',
    throttled: 'Too many requests. Please wait a moment and try again.',
    rate_limited: 'Too many requests. Please wait a moment and try again.',
    unauthorized: 'Authentication required. Please sign in to continue.',
    forbidden: 'You do not have permission to perform this action.',
    not_found: 'The requested item or route could not be found.',
    internal_error: 'An unexpected server error occurred. Please retry or use the reference ID.',
  },
  fa: {
    backend_unavailable: 'سرور استودیو در حال حاضر در دسترس نیست. لطفاً مجدداً تلاش کنید.',
    network_error: 'خطای شبکه: ارتباط با سرور استودیو برقرار نشد.',
    throttled: 'تعداد درخواست‌ها بیش از حد مجاز است. لطفاً چند لحظه صبر کنید.',
    rate_limited: 'تعداد درخواست‌ها بیش از حد مجاز است. لطفاً چند لحظه صبر کنید.',
    unauthorized: 'برای انجام این عملیات باید وارد حساب کاربری شوید.',
    forbidden: 'شما مجوز لازم برای انجام این عملیات را ندارید.',
    not_found: 'مورد یا مسیر درخواستی یافت نشد.',
    internal_error: 'خطای داخلی در سرور رخ داد. لطفاً دوباره تلاش کنید یا شناسه خطا را پیگیری کنید.',
  },
};

function createCorrelationId(): string {
  try {
    if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
      return crypto.randomUUID();
    }
  } catch {
    // fallback
  }
  return `corr-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
}

export async function apiRequest<T = any>(
  method: string,
  url: string,
  body?: unknown,
  signal?: AbortSignal,
  extraHeaders?: Record<string, string>
): Promise<T> {
  const correlationId = createCorrelationId();
  const lang = getActiveLang();
  let res: Response;
  try {
    const headers: Record<string, string> = {
      'X-Correlation-ID': correlationId,
      ...(extraHeaders || {}),
    };
    if (body !== undefined) headers['Content-Type'] = 'application/json';
    res = await fetch(url, {
      method,
      headers,
      body: body === undefined ? undefined : JSON.stringify(body),
      signal,
    });
  } catch (err: any) {
    if (err?.name === 'AbortError') throw err;
    throw new ApiError(FRIENDLY_BY_LANG[lang].network_error, 0, 'network_error', undefined, correlationId);
  }
  let data: any = null;
  try {
    data = await res.json();
  } catch {
    /* non-JSON body */
  }
  if (!res.ok || data?.success === false) {
    const code = data?.code || `http_${res.status}`;
    const mappedByStatus =
      res.status === 401
        ? FRIENDLY_BY_LANG[lang].unauthorized
        : res.status === 403
        ? FRIENDLY_BY_LANG[lang].forbidden
        : res.status === 404
        ? FRIENDLY_BY_LANG[lang].not_found
        : res.status === 429
        ? FRIENDLY_BY_LANG[lang].rate_limited
        : res.status >= 500
        ? FRIENDLY_BY_LANG[lang].internal_error
        : undefined;

    let message = FRIENDLY_BY_LANG[lang][code] || mappedByStatus || data?.error || `Request failed (HTTP ${res.status}).`;
    if (code === 'validation_error' && data?.details && typeof data.details === 'object') {
      const first = Object.entries(data.details)[0] as [string, any] | undefined;
      if (first) message = `${first[0]}: ${Array.isArray(first[1]) ? first[1][0] : first[1]}`;
    }
    throw new ApiError(
      message,
      res.status,
      code,
      data?.details,
      data?.request_id || res.headers.get('X-Request-ID') || correlationId,
      data?.error_id
    );
  }
  return data as T;
}

export const getJson = <T = any>(url: string, signal?: AbortSignal) => apiRequest<T>('GET', url, undefined, signal);
export const postJson = <T = any>(url: string, body: unknown, signal?: AbortSignal) => apiRequest<T>('POST', url, body, signal);
export const deleteJson = <T = any>(url: string, signal?: AbortSignal) => apiRequest<T>('DELETE', url, undefined, signal);

export function errorMessage(err: unknown, overrideLang?: 'en' | 'fa'): string {
  const lang = overrideLang || getActiveLang();
  if (err instanceof ApiError) {
    return err.errorId ? `${err.message} (${err.errorId})` : err.message;
  }
  if (err instanceof Error) {
    return lang === 'fa'
      ? 'خطایی در اجرای عملیات رخ داد. لطفاً مجدداً تلاش کنید.'
      : err.message || 'Unexpected error.';
  }
  return lang === 'fa' ? 'خطای غیرمنتظره رخ داد.' : 'Unexpected error.';
}
