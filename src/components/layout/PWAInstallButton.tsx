import React, { useState } from 'react';
import { MonitorDown, X } from 'lucide-react';
import { usePWAInstall } from '../../hooks/usePWAInstall';
import { useI18n } from '../../i18n/LanguageContext';

export const PWAInstallButton: React.FC = () => {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const { t, lang } = useI18n();
  const [showIOSGuide, setShowIOSGuide] = useState(false);

  if (isInstalled) {
    return null;
  }

  if (isInstallable) {
    return (
      <button
        type="button"
        onClick={() => void install()}
        title={t('installDesktopApp')}
        className="flex items-center gap-1.5 px-2 py-1 rounded border border-[#85AFA1]/45 bg-[#3B6D5F]/20 hover:bg-[#3B6D5F]/35 text-[#85AFA1] text-[11px] font-semibold whitespace-nowrap shrink-0 transition-colors"
      >
        <MonitorDown className="w-3.5 h-3.5" />
        <span className="hidden xl:inline">{t('installDesktopApp')}</span>
      </button>
    );
  }

  if (isIOS) {
    return (
      <>
        <button
          type="button"
          onClick={() => setShowIOSGuide(true)}
          title={t('installDesktopApp')}
          className="flex items-center gap-1.5 px-2 py-1 rounded border border-[#353C46] bg-[#23272F] hover:bg-[#303640] text-[#D5DAE2] text-[11px] font-medium whitespace-nowrap shrink-0 transition-colors"
        >
          <MonitorDown className="w-3.5 h-3.5 text-[#89A2CE]" />
          <span className="hidden sm:inline">{t('installDesktopApp')}</span>
        </button>

        {showIOSGuide && (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/65 p-4">
            <div className="w-full max-w-sm rounded-lg bg-[#292E36] border border-[#353C46] p-5 shadow-2xl space-y-3 text-xs">
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-bold text-[#E4E8EE]">{t('installDesktopApp')}</h3>
                <button
                  type="button"
                  onClick={() => setShowIOSGuide(false)}
                  className="p-1 rounded text-[#9DA5B4] hover:text-white"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
              <p className="text-[#9DA5B4] leading-relaxed">
                {lang === 'fa'
                  ? '۱. در نوار Safari دکمه Share را بزنید.\n۲. گزینه Add to Home Screen را انتخاب کنید تا برنامه به‌صورت مستقل و تمام‌صفحه اجرا شود.'
                  : '1. Tap the Share button in Safari.\n2. Select Add to Home Screen to launch Kinetix as a standalone system app.'}
              </p>
              <button
                type="button"
                onClick={() => setShowIOSGuide(false)}
                className="w-full py-1.5 rounded bg-[#4B6B9B] hover:bg-[#5A7CAD] text-white font-semibold"
              >
                OK
              </button>
            </div>
          </div>
        )}
      </>
    );
  }

  return null;
};
