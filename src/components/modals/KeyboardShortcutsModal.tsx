import React from 'react';
import { Keyboard, X } from 'lucide-react';
import { useI18n } from '../../i18n/LanguageContext';

interface KeyboardShortcutsModalProps {
  onClose: () => void;
}

export const KeyboardShortcutsModal: React.FC<KeyboardShortcutsModalProps> = ({ onClose }) => {
  const { t } = useI18n();

  const shortcuts = [
    {
      category: t('kbCatGeneral'),
      items: [
        { key: 'Space', desc: t('kbSpace') },
        { key: 'Ctrl / ⌘ + Z', desc: t('kbUndo') },
        { key: 'Ctrl / ⌘ + Shift + Z', desc: t('kbRedo') },
        { key: 'Ctrl / ⌘ + S', desc: t('kbSave') },
        { key: 'Ctrl / ⌘ + K', desc: t('kbCmdK') },
        { key: 'Ctrl / ⌘ + E', desc: t('kbExport') },
      ],
    },
    {
      category: t('kbCatTools'),
      items: [
        { key: 'V', desc: t('kbSelect') },
        { key: 'W', desc: t('kbMove') },
        { key: 'R', desc: t('kbRotate') },
        { key: 'S', desc: t('kbScale') },
        { key: 'Y', desc: t('kbAnchor') },
        { key: 'P', desc: t('kbPen') },
        { key: 'B', desc: t('kbBrush') },
        { key: 'U', desc: t('kbShape') },
        { key: 'T', desc: t('kbText') },
        { key: 'M', desc: t('kbMask') },
        { key: 'K', desc: t('kbBone') },
        { key: 'H', desc: t('kbHand') },
        { key: 'Z', desc: t('kbZoom') },
      ],
    },
    {
      category: t('kbCatTimeline'),
      items: [
        { key: 'Left Arrow', desc: t('kbPrevFrame') },
        { key: 'Right Arrow', desc: t('kbNextFrame') },
        { key: 'J', desc: t('kbPrevKf') },
        { key: 'K', desc: t('kbNextKf') },
        { key: 'Shift + F3', desc: t('kbGraphEditor') },
        { key: 'Ctrl + D', desc: t('kbDupLayer') },
      ],
    },
  ];

  return (
    <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-4">
      <div className="bg-[#14151e] border border-[#262939] rounded-xl w-full max-w-2xl shadow-2xl overflow-hidden flex flex-col text-xs text-zinc-200">
        <div className="h-12 px-5 bg-[#181a24] border-b border-[#252838] flex items-center justify-between">
          <div className="flex items-center gap-2 font-bold text-white text-sm">
            <Keyboard className="w-4 h-4 text-violet-400" />
            <span>{t('shortcutsModalTitle')}</span>
          </div>
          <button onClick={onClose} className="p-1 rounded text-zinc-400 hover:text-white">
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 max-h-[70vh] overflow-y-auto flex flex-col gap-5">
          {shortcuts.map((group) => (
            <div key={group.category}>
              <h3 className="text-zinc-400 font-bold uppercase tracking-wider text-[11px] mb-2">
                {group.category}
              </h3>
              <div className="grid grid-cols-2 gap-2">
                {group.items.map((item) => (
                  <div
                    key={item.key}
                    className="p-2 bg-[#181a25] border border-[#232635] rounded flex items-center justify-between gap-2"
                  >
                    <span className="text-zinc-300 text-[11px]">{item.desc}</span>
                    <kbd
                      dir="ltr"
                      className="bg-[#242738] border border-[#33374c] text-violet-300 px-2 py-0.5 rounded font-mono text-[10px] font-bold shrink-0"
                    >
                      {item.key}
                    </kbd>
                  </div>
                ))}
              </div>
            </div>
          ))}
        </div>

        <div className="h-12 px-5 bg-[#181a24] border-t border-[#252838] flex items-center justify-end">
          <button
            onClick={onClose}
            className="px-4 py-1.5 rounded bg-violet-600 hover:bg-violet-500 text-white font-bold"
          >
            {t('done')}
          </button>
        </div>
      </div>
    </div>
  );
};
