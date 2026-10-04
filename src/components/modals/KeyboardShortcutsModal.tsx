import React from 'react';
import { Keyboard, X } from 'lucide-react';

interface KeyboardShortcutsModalProps {
  onClose: () => void;
}

export const KeyboardShortcutsModal: React.FC<KeyboardShortcutsModalProps> = ({ onClose }) => {
  const shortcuts = [
    { category: 'General & File', items: [
      { key: 'Space', desc: 'Play / Pause Animation Playback' },
      { key: 'Ctrl / ⌘ + Z', desc: 'Undo Command' },
      { key: 'Ctrl / ⌘ + Shift + Z', desc: 'Redo Command' },
      { key: 'Ctrl / ⌘ + S', desc: 'Save Project' },
      { key: 'Ctrl / ⌘ + K', desc: 'Open Command Palette' },
      { key: 'Ctrl / ⌘ + E', desc: 'Open Render Queue' },
    ]},
    { category: 'Tools & Selection', items: [
      { key: 'V', desc: 'Select Tool' },
      { key: 'W', desc: 'Move / Position Tool' },
      { key: 'R', desc: 'Rotate Tool' },
      { key: 'S', desc: 'Scale Tool' },
      { key: 'Y', desc: 'Pan Behind / Anchor Point Tool' },
      { key: 'P', desc: 'Pen Tool' },
      { key: 'B', desc: 'Brush Tool' },
      { key: 'U', desc: 'Shape Tool (Rect / Circle / Star)' },
      { key: 'T', desc: 'Horizontal Type Tool' },
      { key: 'M', desc: 'Mask & Crop Tool' },
      { key: 'K', desc: 'Bone Rigging Tool' },
      { key: 'H', desc: 'Hand Tool (Pan Viewport)' },
      { key: 'Z', desc: 'Zoom Tool' },
    ]},
    { category: 'Timeline & Navigation', items: [
      { key: 'Left Arrow', desc: 'Step Back 1 Frame' },
      { key: 'Right Arrow', desc: 'Step Forward 1 Frame' },
      { key: 'J', desc: 'Jump to Previous Keyframe' },
      { key: 'K', desc: 'Jump to Next Keyframe' },
      { key: 'Shift + F3', desc: 'Toggle Graph Editor' },
      { key: 'Ctrl + D', desc: 'Duplicate Selected Layer' },
    ]},
  ];

  return (
    <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-4">
      <div className="bg-[#14151e] border border-[#262939] rounded-xl w-full max-w-2xl shadow-2xl overflow-hidden flex flex-col text-xs text-zinc-200">
        <div className="h-12 px-5 bg-[#181a24] border-b border-[#252838] flex items-center justify-between">
          <div className="flex items-center gap-2 font-bold text-white text-sm">
            <Keyboard className="w-4 h-4 text-violet-400" />
            <span>Keyboard Shortcuts & Hotkeys</span>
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
                    className="p-2 bg-[#181a25] border border-[#232635] rounded flex items-center justify-between"
                  >
                    <span className="text-zinc-300 text-[11px]">{item.desc}</span>
                    <kbd className="bg-[#242738] border border-[#33374c] text-violet-300 px-2 py-0.5 rounded font-mono text-[10px] font-bold">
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
            Done
          </button>
        </div>
      </div>
    </div>
  );
};
