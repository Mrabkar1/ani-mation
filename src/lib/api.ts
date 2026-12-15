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
    const saved = window.localStorage.getItem('kinetix.lang') || window.localStorage.getItem('kinetix_lang');
    if (saved === 'en' || saved === 'fa') return saved;
    return document.documentElement.lang === 'en' ? 'en' : 'fa';
  } catch {
    return 'fa';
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
    ai_error: 'The AI service could not complete this request right now. Please try again.',
    parse_error: 'The submitted data format is invalid.',
    payload_too_large: 'The file or data size exceeds the allowed limit.',
    validation_error: 'Please review the entered values and try again.',
    version_conflict: 'A newer version of this project was saved elsewhere.',
    workflow_error: 'Could not run this workflow. Please check the settings and try again.',
    analyze_error: 'Video analysis failed. Please check the file format and try again.',
    reanimate_error: 'Could not generate the new animation. Please try again.',
    webhook_error: 'Webhook test or delivery failed. Please check the target URL.',
    probe_error: 'Service health check failed.',
    mcp_resource_error: 'Could not read the requested MCP resource.',
    mcp_prompt_error: 'Could not load the requested MCP prompt.',
    alert_update_error: 'Could not update alert status.',
    deregister_error: 'Could not remove the selected component.',
  },
  fa: {
    backend_unavailable: 'سرور استودیو در حال حاضر در دسترس نیست. لطفاً چند لحظه بعد دوباره تلاش کنید.',
    network_error: 'ارتباط با سرور برقرار نشد. لطفاً اتصال اینترنت یا وضعیت سرور را بررسی کنید.',
    throttled: 'تعداد درخواست‌ها زیاد است. لطفاً چند ثانیه صبر کرده و دوباره تلاش کنید.',
    rate_limited: 'تعداد درخواست‌ها بیش از حد مجاز است. لطفاً چند لحظه صبر کنید.',
    unauthorized: 'برای انجام این کار ابتدا باید وارد حساب مدیریتی خود شوید.',
    forbidden: 'شما مجوز لازم برای انجام این بخش را ندارید.',
    not_found: 'مورد یا صفحه درخواستی پیدا نشد.',
    internal_error: 'مشکلی در سرور پیش آمد. لطفاً دوباره تلاش کنید.',
    ai_error: 'سرویس هوش مصنوعی نتوانست این درخواست را انجام دهد. لطفاً دوباره امتحان کنید.',
    parse_error: 'فرمت اطلاعات ارسالی معتبر نیست.',
    payload_too_large: 'حجم فایل یا اطلاعات بیش از حد مجاز است. لطفاً فایل کوچک‌تری انتخاب کنید.',
    validation_error: 'لطفاً اطلاعات واردشده را بررسی کنید؛ برخی فیلدها کامل یا صحیح نیستند.',
    version_conflict: 'نسخه جدیدتری از این پروژه قبلاً ذخیره شده است.',
    workflow_error: 'اجرای گردش‌کار انجام نشد. لطفاً تنظیمات آن را بررسی کنید.',
    analyze_error: 'تحلیل ویدئو انجام نشد. لطفاً فرمت ویدئو را بررسی کرده و دوباره تلاش کنید.',
    reanimate_error: 'ساخت انیمیشن جدید ناموفق بود. لطفاً دوباره امتحان کنید.',
    webhook_error: 'ارسال تست وب‌هوک ناموفق بود. لطفاً نشانی مقصد را بررسی کنید.',
    probe_error: 'بررسی سلامت سرویس انجام نشد.',
    mcp_resource_error: 'خواندن منبع انتخاب‌شده انجام نشد.',
    mcp_prompt_error: 'بارگذاری پرامپت انتخاب‌شده انجام نشد.',
    alert_update_error: 'به‌روزرسانی وضعیت هشدار انجام نشد.',
    deregister_error: 'حذف سرویس انتخاب‌شده انجام نشد.',
  },
};

const FA_PATTERN_TRANSLATIONS: Array<[RegExp, string]> = [
  [/failed to fetch|network\s*error|err_network|load failed/i, 'ارتباط با سرور برقرار نشد. لطفاً اتصال خود را بررسی کنید.'],
  [/timeout|timed out|aborted/i, 'پاسخ‌گویی سرور بیش از حد طول کشید. لطفاً دوباره تلاش کنید.'],
  [/gemini_api_key|api key.*not configured|ai provider.*not configured/i, 'سرویس هوش مصنوعی روی سرور تنظیم نشده است.'],
  [/invalid credentials|wrong password|authentication failed|authentication error/i, 'نام کاربری یا رمز عبور اشتباه است.'],
  [/passcode|password.*(least|min|short|8)/i, 'رمز عبور باید حداقل ۸ کاراکتر باشد.'],
  [/already bootstrapped/i, 'مدیر سیستم قبلاً ثبت شده است؛ لطفاً با رمز عبور وارد شوید.'],
  [/prompt is required/i, 'لطفاً متن یا دستور خود را وارد کنید.'],
  [/text is required/i, 'لطفاً متن دیالوگ را وارد کنید.'],
  [/query is required/i, 'لطفاً عبارت جستجو را وارد کنید.'],
  [/message is required/i, 'لطفاً متن پیام را وارد کنید.'],
  [/longer than|exceeds \d+ characters/i, 'متن واردشده بیش از حد طولانی است؛ لطفاً آن را کوتاه‌تر کنید.'],
  [/exceeds \d+mb|too large|payload too large/i, 'حجم فایل انتخاب‌شده از حد مجاز بیشتر است.'],
  [/rights|confirm.*permission/i, 'لطفاً پیش از بارگذاری، تیک تأیید مجوز استفاده را بزنید.'],
  [/project not found/i, 'پروژه مورد نظر پیدا نشد.'],
  [/document not found/i, 'سند مورد نظر پیدا نشد.'],
  [/alert.*not found/i, 'هشدار مورد نظر پیدا نشد.'],
  [/webhook.*not found/i, 'وب‌هوک مورد نظر پیدا نشد.'],
  [/api key.*not found/i, 'کلید API مورد نظر پیدا نشد.'],
  [/belongs to another/i, 'این پروژه متعلق به نشست یا کاربر دیگری است.'],
  [/mediarecorder.*not supported/i, 'مرورگر شما از ضبط ویدئو پشتیبانی نمی‌کند. لطفاً از مرورگر کروم یا اج استفاده کنید.'],
  [/canvas 2d.*unavailable/i, 'امکان رندر گرافیکی در این مرورگر فعال نیست.'],
  [/video recording failed/i, 'ضبط ویدئو با مشکل مواجه شد. لطفاً دوباره تلاش کنید.'],
  [/failed to encode png/i, 'ساخت تصویر PNG ناموفق بود.'],
  [/transcode failed|ffmpeg/i, 'تبدیل فرمت ویدئو در سرور انجام نشد. می‌توانید از فرمت WebM خروجی بگیرید.'],
  [/bbox.*required/i, 'مختصات محدوده برش کاراکتر معتبر نیست.'],
  [/upload failed|ingestion failed/i, 'بارگذاری فایل ویدئو انجام نشد. لطفاً یک فایل ویدئوی سالم انتخاب کنید.'],
  [/mask refinement failed|refine mask/i, 'اصلاح برش کاراکتر انجام نشد. لطفاً دوباره تلاش کنید.'],
  [/re-?animation.*failed/i, 'بازآفرینی انیمیشن با خطا مواجه شد. لطفاً دوباره امتحان کنید.'],
  [/analysis failed/i, 'تحلیل هوشمند ویدئو با خطا مواجه شد. لطفاً دوباره تلاش کنید.'],
  [/agentid is required/i, 'انتخاب عامل هوش مصنوعی الزامی است.'],
  [/invalid.*json|malformed json/i, 'ساختار فایل یا متن JSON معتبر نیست.'],
  [/no usable shapes/i, 'هوش مصنوعی نتوانست شکل قابل استفاده‌ای بسازد. لطفاً دستور را ساده‌تر بنویسید.'],
  [/unauthorized|sign in|login required/i, 'برای انجام این کار باید وارد حساب کاربری شوید.'],
  [/forbidden|permission|admin.*required/i, 'شما دسترسی لازم برای این بخش را ندارید.'],
  [/not found/i, 'مورد درخواستی یافت نشد.'],
  [/rate limit|too many requests/i, 'تعداد درخواست‌ها زیاد است. لطفاً کمی صبر کنید.'],
];

const HAS_PERSIAN_REGEX = /[\u0600-\u06FF]/;

export function localizeErrorText(
  rawMessage?: string | null,
  status?: number,
  code?: string,
  overrideLang?: 'en' | 'fa'
): string {
  const lang = overrideLang || getActiveLang();

  if (code && FRIENDLY_BY_LANG[lang][code]) {
    if (lang === 'en') return FRIENDLY_BY_LANG.en[code];
    // For validation_error we may still recognize specific English hints below
    if (code !== 'validation_error') {
      return FRIENDLY_BY_LANG.fa[code];
    }
  }

  const text = String(rawMessage || '').trim();

  if (lang === 'fa') {
    if (text && HAS_PERSIAN_REGEX.test(text)) {
      return text;
    }
    for (const [pattern, faMsg] of FA_PATTERN_TRANSLATIONS) {
      if (pattern.test(text)) return faMsg;
    }
    if (code && FRIENDLY_BY_LANG.fa[code]) {
      return FRIENDLY_BY_LANG.fa[code];
    }
    if (status === 401) return FRIENDLY_BY_LANG.fa.unauthorized;
    if (status === 403) return FRIENDLY_BY_LANG.fa.forbidden;
    if (status === 404) return FRIENDLY_BY_LANG.fa.not_found;
    if (status === 413) return FRIENDLY_BY_LANG.fa.payload_too_large;
    if (status === 429) return FRIENDLY_BY_LANG.fa.rate_limited;
    if (status && status >= 500) return FRIENDLY_BY_LANG.fa.internal_error;
    if (status === 400 || status === 422) return FRIENDLY_BY_LANG.fa.validation_error;
    return 'در انجام این عملیات مشکلی پیش آمد. لطفاً دوباره تلاش کنید.';
  }

  if (code && FRIENDLY_BY_LANG.en[code]) return FRIENDLY_BY_LANG.en[code];
  if (text) return text;
  if (status === 401) return FRIENDLY_BY_LANG.en.unauthorized;
  if (status === 403) return FRIENDLY_BY_LANG.en.forbidden;
  if (status === 404) return FRIENDLY_BY_LANG.en.not_found;
  if (status === 429) return FRIENDLY_BY_LANG.en.rate_limited;
  if (status && status >= 500) return FRIENDLY_BY_LANG.en.internal_error;
  return 'Unexpected error. Please try again.';
}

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
    let message = localizeErrorText(data?.error, res.status, code, lang);
    if (lang === 'en' && code === 'validation_error' && data?.details && typeof data.details === 'object') {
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
    const localized = localizeErrorText(err.message, err.status, err.code, lang);
    return err.errorId ? `${localized} (${err.errorId})` : localized;
  }
  if (err instanceof Error) {
    return localizeErrorText(err.message, undefined, undefined, lang);
  }
  return lang === 'fa' ? 'خطای غیرمنتظره رخ داد. لطفاً دوباره تلاش کنید.' : 'Unexpected error.';
}
