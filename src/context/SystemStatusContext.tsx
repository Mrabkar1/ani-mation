import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { useI18n } from '../i18n/LanguageContext';

export type ToastLevel = 'info' | 'success' | 'warning' | 'error';

export interface ToastItem {
  id: string;
  level: ToastLevel;
  title?: string;
  message: string;
  errorId?: string;
  retryLabel?: string;
  onRetry?: () => void;
  createdAt: number;
}

export interface NotificationEntry {
  id: string;
  errorCode?: string;
  severity: 'critical' | 'high' | 'medium' | 'low' | 'warning' | 'info';
  module: string;
  messageEn: string;
  messageFa: string;
  timestamp: string;
  read: boolean;
}

interface SystemStatusContextValue {
  toasts: ToastItem[];
  notifications: NotificationEntry[];
  unreadCount: number;
  isNotificationOpen: boolean;
  setIsNotificationOpen: (open: boolean) => void;
  isOnline: boolean;
  serverReachable: boolean;
  overallHealth: 'healthy' | 'degraded' | 'unavailable';
  pushToast: (toast: Omit<ToastItem, 'id' | 'createdAt'>) => string;
  dismissToast: (id: string) => void;
  markAllNotificationsRead: () => void;
  clearReadNotifications: () => void;
  retryConnection: () => Promise<void>;
  requestedInfraModule: 'alerts' | 'health' | 'arch-graph' | null;
  setRequestedInfraModule: (mod: 'alerts' | 'health' | 'arch-graph' | null) => void;
  reportClientError: (payload: {
    module?: string;
    message: string;
    severity?: 'critical' | 'high' | 'medium' | 'low' | 'warning' | 'info';
    stack?: string;
  }) => Promise<string | null>;
}

const SystemStatusContext = createContext<SystemStatusContextValue | null>(null);

export const SystemStatusProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { lang } = useI18n();
  const [toasts, setToasts] = useState<ToastItem[]>([]);
  const [notifications, setNotifications] = useState<NotificationEntry[]>([]);
  const [isNotificationOpen, setIsNotificationOpen] = useState(false);
  const [isOnline, setIsOnline] = useState<boolean>(() =>
    typeof navigator !== 'undefined' ? navigator.onLine : true
  );
  const [serverReachable, setServerReachable] = useState<boolean>(true);
  const [overallHealth, setOverallHealth] = useState<'healthy' | 'degraded' | 'unavailable'>('healthy');
  const [requestedInfraModule, setRequestedInfraModule] = useState<'alerts' | 'health' | 'arch-graph' | null>(null);
  const lastReportedWindowErrRef = useRef<number>(0);

  const dismissToast = useCallback((id: string) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const pushToast = useCallback(
    (toast: Omit<ToastItem, 'id' | 'createdAt'>): string => {
      const id = `toast-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
      const entry: ToastItem = { ...toast, id, createdAt: Date.now() };
      setToasts((prev) => [...prev.slice(-4), entry]);
      if (toast.level !== 'error' && !toast.onRetry) {
        window.setTimeout(() => {
          setToasts((prev) => prev.filter((item) => item.id !== id));
        }, 5500);
      }
      return id;
    },
    []
  );

  const addNotification = useCallback((entry: Omit<NotificationEntry, 'read'>) => {
    setNotifications((prev) => {
      if (prev.some((n) => n.id === entry.id)) {
        return prev.map((n) => (n.id === entry.id ? { ...entry, read: false } : n));
      }
      return [{ ...entry, read: false }, ...prev].slice(0, 40);
    });
  }, []);

  const markAllNotificationsRead = useCallback(() => {
    setNotifications((prev) => prev.map((n) => ({ ...n, read: true })));
  }, []);

  const clearReadNotifications = useCallback(() => {
    setNotifications((prev) => prev.filter((n) => !n.read));
  }, []);

  const reportClientError = useCallback(
    async (payload: {
      module?: string;
      message: string;
      severity?: 'critical' | 'high' | 'medium' | 'low' | 'warning' | 'info';
      stack?: string;
    }): Promise<string | null> => {
      try {
        const res = await fetch('/api/errors/report', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            conditionType: 'frontend.runtime_error',
            severity: payload.severity || 'medium',
            module: payload.module || 'frontend',
            endpoint: window.location?.pathname || '/',
            message: payload.message,
            stack: payload.stack || '',
          }),
        });
        if (!res.ok) return null;
        const data = await res.json();
        return data?.errorId || null;
      } catch {
        return null;
      }
    },
    []
  );

  const checkHealthNow = useCallback(async () => {
    if (typeof navigator !== 'undefined' && !navigator.onLine) {
      setIsOnline(false);
      return;
    }
    setIsOnline(true);
    try {
      const res = await fetch('/api/v1/health/system?source=ui', {
        headers: { 'x-studio-client': 'web-ui' },
        signal: AbortSignal.timeout(4500),
      });
      if (!res.ok) {
        setServerReachable(false);
        return;
      }
      setServerReachable(true);
      const data = await res.json().catch(() => null);
      const nextStatus = data?.health?.overallStatus;
      if (nextStatus === 'healthy' || nextStatus === 'degraded' || nextStatus === 'unavailable') {
        setOverallHealth(nextStatus);
      }
    } catch {
      setServerReachable(false);
    }
  }, []);

  // Browser online/offline + periodic backend health ping
  useEffect(() => {
    const onOnline = () => {
      setIsOnline(true);
      void checkHealthNow();
    };
    const onOffline = () => {
      setIsOnline(false);
    };
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);

    void checkHealthNow();
    const timer = window.setInterval(() => {
      void checkHealthNow();
    }, 30_000);

    return () => {
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
      window.clearInterval(timer);
    };
  }, [checkHealthNow]);

  // Global uncaught JS errors & promise rejections -> backend report + clean localized warning toast
  useEffect(() => {
    const onError = (event: ErrorEvent) => {
      const now = Date.now();
      if (now - lastReportedWindowErrRef.current < 4000) return;
      lastReportedWindowErrRef.current = now;
      void reportClientError({
        module: 'frontend',
        message: event.message || 'Unhandled script error',
        severity: 'medium',
        stack: event.error?.stack || '',
      }).then((errorId) => {
        pushToast({
          level: 'warning',
          message:
            lang === 'fa'
              ? 'یک خطای غیرمنتظره در مرورگر ثبت و گزارش شد.'
              : 'An unexpected interface issue was captured and reported.',
          errorId: errorId || undefined,
        });
      });
    };
    const onRejection = (event: PromiseRejectionEvent) => {
      const now = Date.now();
      if (now - lastReportedWindowErrRef.current < 4000) return;
      lastReportedWindowErrRef.current = now;
      const reasonMsg = event.reason instanceof Error ? event.reason.message : String(event.reason || 'Unhandled promise rejection');
      void reportClientError({
        module: 'frontend',
        message: reasonMsg,
        severity: 'low',
        stack: event.reason instanceof Error ? event.reason.stack || '' : '',
      });
    };
    window.addEventListener('error', onError);
    window.addEventListener('unhandledrejection', onRejection);
    return () => {
      window.removeEventListener('error', onError);
      window.removeEventListener('unhandledrejection', onRejection);
    };
  }, [lang, pushToast, reportClientError]);

  // Live SSE alerts & health transitions -> Notification Center + Critical Toasts
  useEffect(() => {
    const es = new EventSource('/api/v1/events/stream');
    es.addEventListener('alert.created', (ev: MessageEvent) => {
      try {
        const parsed = JSON.parse(ev.data);
        const p = parsed?.payload || {};
        if (!p.id) return;
        addNotification({
          id: p.id,
          errorCode: p.errorCode,
          severity: p.severity || 'warning',
          module: p.module || 'system',
          messageEn: p.messageEn || 'System alert raised.',
          messageFa: p.messageFa || 'هشدار جدید در سیستم ثبت شد.',
          timestamp: p.lastSeenAt || parsed.ts || new Date().toISOString(),
        });
        if (p.severity === 'critical' || p.severity === 'high') {
          pushToast({
            level: p.severity === 'critical' ? 'error' : 'warning',
            message: lang === 'fa' ? p.messageFa || p.messageEn : p.messageEn,
            errorId: p.errorCode,
          });
        }
      } catch {
        /* ignore malformed sse payload */
      }
    });

    es.addEventListener('health.changed', (ev: MessageEvent) => {
      try {
        const parsed = JSON.parse(ev.data);
        const st = parsed?.payload?.overallStatus;
        if (st === 'healthy' || st === 'degraded' || st === 'unavailable') {
          setOverallHealth(st);
          const faStatusLabel =
            st === 'healthy' ? 'سالم' : st === 'degraded' ? 'کاهش کیفیت' : 'خارج از دسترس';
          addNotification({
            id: `health-${Date.now()}`,
            severity: st === 'healthy' ? 'info' : st === 'degraded' ? 'warning' : 'critical',
            module: 'health',
            messageEn: `System health transitioned to ${st}.`,
            messageFa: `وضعیت کلی سلامت سیستم به «${faStatusLabel}» تغییر یافت.`,
            timestamp: parsed?.ts || new Date().toISOString(),
          });
        }
      } catch {
        /* ignore */
      }
    });

    return () => {
      es.close();
    };
  }, [addNotification, lang, pushToast]);

  const unreadCount = notifications.filter((n) => !n.read).length;

  return (
    <SystemStatusContext.Provider
      value={{
        toasts,
        notifications,
        unreadCount,
        isNotificationOpen,
        setIsNotificationOpen,
        isOnline,
        serverReachable,
        overallHealth,
        pushToast,
        dismissToast,
        markAllNotificationsRead,
        clearReadNotifications,
        retryConnection: checkHealthNow,
        requestedInfraModule,
        setRequestedInfraModule,
        reportClientError,
      }}
    >
      {children}
    </SystemStatusContext.Provider>
  );
};

export function useSystemStatus() {
  const ctx = useContext(SystemStatusContext);
  if (!ctx) {
    throw new Error('useSystemStatus must be used inside SystemStatusProvider');
  }
  return ctx;
}
