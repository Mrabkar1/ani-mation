import React, { useEffect } from 'react';
import { Download, HelpCircle, Layers, Play, Sparkles, X } from 'lucide-react';
import { useI18n } from '../../i18n/LanguageContext';

interface QuickStartGuideModalProps {
  onClose: () => void;
  onLoadDemoScene: () => void;
  onOpenAiCopilot: () => void;
  onGoToRender: () => void;
}

export const QuickStartGuideModal: React.FC<QuickStartGuideModalProps> = ({
  onClose,
  onLoadDemoScene,
  onOpenAiCopilot,
  onGoToRender,
}) => {
  const { t } = useI18n();

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [onClose]);

  const steps = [
    {
      id: 'step-1',
      icon: Layers,
      accent: 'text-[#89A2CE]',
      title: t('quickGuideStep1Title'),
      desc: t('quickGuideStep1Desc'),
      actionLabel: t('quickGuideActionDemo'),
      actionIcon: Play,
      onAction: () => {
        onLoadDemoScene();
        onClose();
      },
    },
    {
      id: 'step-2',
      icon: Sparkles,
      accent: 'text-[#B194BF]',
      title: t('quickGuideStep2Title'),
      desc: t('quickGuideStep2Desc'),
      actionLabel: t('quickGuideActionCopilot'),
      actionIcon: Sparkles,
      onAction: () => {
        onOpenAiCopilot();
        onClose();
      },
    },
    {
      id: 'step-3',
      icon: Download,
      accent: 'text-[#85AFA1]',
      title: t('quickGuideStep3Title'),
      desc: t('quickGuideStep3Desc'),
      actionLabel: t('quickGuideActionRender'),
      actionIcon: Download,
      onAction: () => {
        onGoToRender();
        onClose();
      },
    },
  ];

  return (
    <div
      className="fixed inset-0 z-50 bg-black/70 backdrop-blur-xs flex items-center justify-center p-4 select-none"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="quick-guide-title"
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-2xl bg-[#23272F] border border-[#353C46] rounded-xl shadow-2xl overflow-hidden flex flex-col"
      >
        <div className="px-5 py-4 bg-[#292E36] border-b border-[#353C46] flex items-start justify-between gap-4">
          <div className="flex items-start gap-2.5 min-w-0">
            <HelpCircle className="w-5 h-5 text-[#89A2CE] shrink-0 mt-0.5" />
            <div>
              <h2 id="quick-guide-title" className="text-sm font-bold text-[#E4E8EE]">
                {t('quickGuideTitle')}
              </h2>
              <p className="text-xs text-[#9099A6] mt-1 leading-relaxed">
                {t('quickGuideSubtitle')}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label={t('closeMenu')}
            className="p-1.5 rounded-lg text-[#9DA5B4] hover:text-white hover:bg-[#353C46] transition-colors shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="divide-y divide-[#353C46]">
          {steps.map((step) => {
            const StepIcon = step.icon;
            const ActionIcon = step.actionIcon;
            return (
              <div
                key={step.id}
                className="px-5 py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
              >
                <div className="flex items-start gap-3 min-w-0">
                  <StepIcon className={`w-4 h-4 shrink-0 mt-0.5 ${step.accent}`} />
                  <div className="space-y-1 min-w-0">
                    <div className="text-xs font-semibold text-[#D5DAE2]">{step.title}</div>
                    <p className="text-xs text-[#9099A6] leading-relaxed">{step.desc}</p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={step.onAction}
                  className="px-3 py-1.5 rounded-lg bg-[#292E36] border border-[#353C46] hover:border-[#89A2CE]/60 hover:bg-[#303640] text-[#D5DAE2] hover:text-white text-xs font-medium flex items-center gap-1.5 whitespace-nowrap shrink-0 self-start sm:self-center transition-colors"
                >
                  <ActionIcon className={`w-3.5 h-3.5 ${step.accent}`} />
                  <span>{step.actionLabel}</span>
                </button>
              </div>
            );
          })}
        </div>

        <div className="px-5 py-3.5 bg-[#292E36] border-t border-[#353C46] flex items-center justify-end">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-1.5 rounded-lg bg-[#4B6B9B] hover:bg-[#5A7CAD] text-[#F1F5FA] text-xs font-semibold transition-colors whitespace-nowrap"
          >
            {t('quickGuideCloseBtn')}
          </button>
        </div>
      </div>
    </div>
  );
};
