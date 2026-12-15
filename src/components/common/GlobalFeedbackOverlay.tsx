import React from 'react';
import {
  AlertTriangle,
  Bell,
  CheckCircle2,
  Info,
  RefreshCw,
  ShieldAlert,
  WifiOff,
  X,
  XCircle,
} from 'lucide-react';
import { useSystemStatus } from '../../context/SystemStatusContext';
import { useI18n } from '../../i18n/LanguageContext';

interface GlobalFeedbackOverlayProps {
  onOpenAlertsCenter: () => void;
}

export const GlobalFeedbackOverlay: React.FC<GlobalFeedbackOverlayProps> = ({
  onOpenAlertsCenter,
}) => {
  const { t, dir, lang } = useI18n();
  const {
    toasts,
    dismissToast,
    notifications,
    unreadCount,
    isNotificationOpen,
    setIsNotificationOpen,
    markAllNotificationsRead,
    clearReadNotifications,
    isOnline,
    serverReachable,
    retryConnection,
  } = useSystemStatus();

  const severityStyle = (sev: string) => {
    switch (sev) {
      case 'critical':
        return 'border-red-400/45 bg-red-500/12 text-red-300';
      case 'high':
        return 'border-[#CF7A83]/45 bg-[#CF7A83]/12 text-[#CF7A83]';
      case 'warning':
      case 'medium':
        return 'border-[#C9AD7D]/45 bg-[#C9AD7D]/12 text-[#C9AD7D]';
      default:
        return 'border-[#89A2CE]/40 bg-[#4B6B9B]/15 text-[#89A2CE]';
    }
  };

  const severityLabel = (sev: string) => {
    if (lang !== 'fa') return sev;
    switch (sev) {
      case 'critical':
        return 'بحرانی';
      case 'high':
        return 'اولویت بالا';
      case 'medium':
        return 'متوسط';
      case 'warning':
        return 'هشدار';
      case 'low':
        return 'کم‌اهمیت';
      default:
        return 'اطلاع‌رسانی';
    }
  };

  return (
    <>
      {/* Live Offline / Backend Unreachable Banner */}
      {(!isOnline || !serverReachable) && (
        <div
          dir={dir}
          role="status"
          className="fixed top-11 inset-x-0 z-50 bg-[#292E36] border-b border-[#C9AD7D]/50 px-4 py-2 flex items-center justify-between gap-3 text-xs shadow-lg"
        >
          <div className="flex items-center gap-2 text-[#C9AD7D] min-w-0">
            <WifiOff className="w-4 h-4 shrink-0" />
            <span className="truncate font-medium">
              {!isOnline ? t('connOfflineTitle') : t('connServerDownTitle')}
            </span>
          </div>
          <button
            type="button"
            onClick={() => void retryConnection()}
            className="px-2.5 py-1 rounded bg-[#4B6B9B] hover:bg-[#5A7CAD] text-white text-[11px] font-semibold flex items-center gap-1.5 shrink-0"
          >
            <RefreshCw className="w-3 h-3" />
            <span>{t('connRetryBtn')}</span>
          </button>
        </div>
      )}

      {/* Non-blocking Toast Stack */}
      {toasts.length > 0 && (
        <div
          dir={dir}
          aria-live="polite"
          className="fixed bottom-8 end-4 z-50 flex flex-col gap-2 max-w-sm w-[calc(100vw-2rem)] pointer-events-none"
        >
          {toasts.map((toast) => {
            const Icon =
              toast.level === 'error'
                ? XCircle
                : toast.level === 'warning'
                ? AlertTriangle
                : toast.level === 'success'
                ? CheckCircle2
                : Info;
            const toneClass =
              toast.level === 'error'
                ? 'border-[#CF7A83]/50 text-[#CF7A83]'
                : toast.level === 'warning'
                ? 'border-[#C9AD7D]/50 text-[#C9AD7D]'
                : toast.level === 'success'
                ? 'border-[#85AFA1]/50 text-[#85AFA1]'
                : 'border-[#4B6B9B]/50 text-[#89A2CE]';

            return (
              <div
                key={toast.id}
                className={`pointer-events-auto bg-[#292E36] border ${toneClass} rounded-lg p-3 shadow-xl flex items-start gap-2.5 text-xs`}
              >
                <Icon className="w-4 h-4 shrink-0 mt-0.5" />
                <div className="flex-1 min-w-0 space-y-1">
                  {toast.title && (
                    <div className="font-semibold text-[#D5DAE2]">{toast.title}</div>
                  )}
                  <p className="text-[#D5DAE2] leading-snug break-words">{toast.message}</p>
                  <div className="flex flex-wrap items-center gap-2 pt-0.5">
                    {toast.errorId && (
                      <code className="text-[10px] font-mono text-[#9099A6] bg-[#202329] px-1.5 py-0.5 rounded border border-[#353C46]">
                        {toast.errorId}
                      </code>
                    )}
                    {toast.onRetry && (
                      <button
                        type="button"
                        onClick={() => {
                          dismissToast(toast.id);
                          toast.onRetry?.();
                        }}
                        className="px-2 py-0.5 rounded bg-[#4B6B9B] hover:bg-[#5A7CAD] text-white text-[11px] font-semibold flex items-center gap-1"
                      >
                        <RefreshCw className="w-3 h-3" />
                        <span>{toast.retryLabel || t('errRetryBtn')}</span>
                      </button>
                    )}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => dismissToast(toast.id)}
                  className="text-[#9099A6] hover:text-[#D5DAE2] p-0.5 shrink-0"
                  aria-label="Close notification"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            );
          })}
        </div>
      )}

      {/* Slide-over Notification Center Drawer */}
      {isNotificationOpen && (
        <>
          <div
            className="fixed inset-0 top-11 z-40 bg-black/50"
            onClick={() => setIsNotificationOpen(false)}
            aria-hidden="true"
          />
          <aside
            dir={dir}
            className="fixed inset-y-0 top-11 end-0 z-50 w-96 max-w-[94vw] bg-[#23272F] border-s border-[#353C46] shadow-2xl flex flex-col text-xs"
          >
            <div className="px-4 py-3 border-b border-[#353C46] bg-[#292E36] flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 font-semibold text-[#D5DAE2]">
                <Bell className="w-4 h-4 text-[#89A2CE]" />
                <span>{t('notifCenterTitle')}</span>
                {unreadCount > 0 && (
                  <span className="px-1.5 py-0.5 rounded bg-[#4B6B9B] text-white text-[10px] font-mono tabular-nums">
                    {unreadCount}
                  </span>
                )}
              </div>
              <button
                type="button"
                onClick={() => setIsNotificationOpen(false)}
                className="p-1 rounded text-[#9099A6] hover:text-[#D5DAE2] hover:bg-[#353C46]"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="px-4 py-2 border-b border-[#353C46] flex items-center justify-between gap-2 bg-[#202329]">
              <button
                type="button"
                onClick={markAllNotificationsRead}
                className="text-[11px] text-[#89A2CE] hover:underline"
              >
                {t('notifMarkAllRead')}
              </button>
              <button
                type="button"
                onClick={clearReadNotifications}
                className="text-[11px] text-[#9099A6] hover:text-[#D5DAE2]"
              >
                {t('notifClearAll')}
              </button>
            </div>

            <div className="flex-1 overflow-y-auto divide-y divide-[#353C46]">
              {notifications.length === 0 ? (
                <div className="p-6 text-center text-[#9099A6]">{t('notifEmpty')}</div>
              ) : (
                notifications.map((item) => (
                  <div
                    key={item.id}
                    className={`p-3.5 space-y-1.5 ${item.read ? 'opacity-70' : 'bg-[#292E36]/45'}`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className={`px-2 py-0.5 rounded border text-[10px] font-medium ${severityStyle(item.severity)}`}>
                        {severityLabel(item.severity)}
                      </span>
                      <span className="font-mono text-[10px] text-[#9099A6]">
                        {item.module} · {item.timestamp.slice(11, 19)}
                      </span>
                    </div>
                    <p className="text-[#D5DAE2] leading-snug">
                      {lang === 'fa' ? item.messageFa || item.messageEn : item.messageEn}
                    </p>
                    {item.errorCode && (
                      <div className="text-[10px] font-mono text-[#89A2CE]">{item.errorCode}</div>
                    )}
                  </div>
                ))
              )}
            </div>

            <div className="p-3 border-t border-[#353C46] bg-[#292E36]">
              <button
                type="button"
                onClick={() => {
                  setIsNotificationOpen(false);
                  onOpenAlertsCenter();
                }}
                className="w-full py-2 rounded-md bg-[#4B6B9B] hover:bg-[#5A7CAD] text-white font-semibold flex items-center justify-center gap-2"
              >
                <ShieldAlert className="w-3.5 h-3.5" />
                <span>{t('notifOpenControlCenter')}</span>
              </button>
            </div>
          </aside>
        </>
      )}
    </>
  );
};
