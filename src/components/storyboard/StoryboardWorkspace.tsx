import React, { useEffect, useState } from 'react';
import { Shot } from '../../types/animation';
import { Film, Plus, Camera, Clock, User, Trash2, Copy } from 'lucide-react';
import { useI18n } from '../../i18n/LanguageContext';

interface StoryboardWorkspaceProps {
  shots: Shot[];
  onAddShot: () => void;
  onUpdateShot: (shotId: string, updates: Partial<Shot>) => void;
  onDeleteShot: (shotId: string) => void;
  onDuplicateShot: (shotId: string) => void;
  fps: number;
}

export const StoryboardWorkspace: React.FC<StoryboardWorkspaceProps> = ({
  shots,
  onAddShot,
  onUpdateShot,
  onDeleteShot,
  onDuplicateShot,
  fps,
}) => {
  const { t } = useI18n();
  const [selectedShotId, setSelectedShotId] = useState<string | null>(shots[0]?.id || null);

  useEffect(() => {
    if (shots.length === 0) {
      setSelectedShotId(null);
    } else if (!selectedShotId || !shots.some((s) => s.id === selectedShotId)) {
      setSelectedShotId(shots[0].id);
    }
  }, [shots, selectedShotId]);

  const selectedShot = shots.find((s) => s.id === selectedShotId) || shots[0];

  const totalSecs = (shots.reduce((acc, s) => acc + s.duration, 0) / Math.max(1, fps)).toFixed(1);

  return (
    <div className="flex-1 flex bg-[#090a0f] overflow-hidden select-none text-xs">
      {/* Shots Grid View */}
      <div className="flex-1 p-5 overflow-y-auto">
        <div className="flex items-center justify-between gap-4 mb-5 pb-3 border-b border-[#1f2230]">
          <div>
            <h2 className="text-base font-bold text-white tracking-tight flex items-center gap-2">
              <Film className="w-4 h-4 text-violet-400 shrink-0" />
              <span>{t('storyboardTitle')}</span>
            </h2>
            <p className="text-zinc-400 text-[11px] mt-0.5 font-mono-numbers">
              {t('storyboardSubtitle', { count: shots.length, secs: totalSecs })}
            </p>
          </div>

          <button
            onClick={onAddShot}
            className="flex items-center gap-1.5 px-3 py-1.5 bg-violet-600 hover:bg-violet-500 text-white rounded-md font-semibold shadow-sm transition-colors text-xs whitespace-nowrap shrink-0"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>{t('addShotBeat')}</span>
          </button>
        </div>

        {/* Empty State */}
        {shots.length === 0 ? (
          <div className="py-16 flex flex-col items-center justify-center text-center text-zinc-500 gap-2 border border-dashed border-[#232738] rounded-xl bg-[#0e1017]">
            <Film className="w-8 h-8 text-zinc-700" />
            <p className="text-xs font-semibold text-zinc-300">{t('noShotsTitle')}</p>
            <p className="text-[11px] max-w-sm">{t('noShotsDesc')}</p>
            <button
              onClick={onAddShot}
              className="mt-2 px-3 py-1.5 rounded-md bg-violet-600 hover:bg-violet-500 text-white text-xs font-semibold flex items-center gap-1.5"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>{t('addShotBeat')}</span>
            </button>
          </div>
        ) : (
          /* Shot Cards Grid */
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
            {shots.map((shot, idx) => {
              const isSelected = shot.id === selectedShot?.id;
              const focal = shot.cameraSetup?.focalLength || 35;
              const aperture = shot.cameraSetup?.aperture || 2.8;

              return (
                <div
                  key={shot.id}
                  onClick={() => setSelectedShotId(shot.id)}
                  className={`bg-[#0f1118] border rounded-xl overflow-hidden cursor-pointer transition-colors flex flex-col ${
                    isSelected
                      ? 'border-violet-500 ring-1 ring-violet-500/40'
                      : 'border-[#1f2230] hover:border-[#2e3348]'
                  }`}
                >
                  {/* Cinematic Frame Preview Canvas */}
                  <div
                    style={{
                      background: `radial-gradient(circle at 50% 45%, ${shot.thumbnailColor || '#1e1b4b'}cc 0%, #090a0f 100%)`,
                    }}
                    className="h-36 relative flex items-center justify-center p-4 border-b border-[#1f2230] overflow-hidden"
                  >
                    {/* Subtle Rule-of-Thirds Wireframe */}
                    <div className="absolute inset-3 border border-white/10 pointer-events-none grid grid-cols-3 grid-rows-3 opacity-50">
                      <div className="border-r border-b border-white/10" />
                      <div className="border-r border-b border-white/10" />
                      <div className="border-b border-white/10" />
                      <div className="border-r border-b border-white/10" />
                      <div className="border-r border-b border-white/10" />
                      <div className="border-b border-white/10" />
                      <div className="border-r border-white/10" />
                      <div className="border-r border-white/10" />
                      <div />
                    </div>

                    {/* Top Meta Bar (Unboxed Clean Typography) */}
                    <div className="absolute top-2 inset-x-3 flex items-center justify-between text-[10px] font-mono-numbers text-zinc-300">
                      <span className="font-bold text-violet-300">
                        {t('shotBadge', { num: String(idx + 1).padStart(2, '0') })}
                      </span>
                      <span className="text-cyan-300" dir="ltr">
                        {shot.shotType} · {focal}mm
                      </span>
                    </div>

                    {/* Center Subject Title */}
                    <div className="relative z-10 text-center px-3">
                      <span className="font-semibold text-zinc-100 text-xs line-clamp-2">
                        {shot.title}
                      </span>
                    </div>

                    {/* Bottom Optical & Duration Line */}
                    <div
                      className="absolute bottom-2 inset-x-3 flex items-center justify-between text-[10px] font-mono-numbers text-zinc-400"
                      dir="ltr"
                    >
                      <span>f/{aperture.toFixed(1)}</span>
                      <span className="flex items-center gap-1">
                        <Clock className="w-3 h-3" />
                        <span>
                          {(shot.duration / Math.max(1, fps)).toFixed(1)}s ({shot.duration}f)
                        </span>
                      </span>
                    </div>
                  </div>

                  {/* Shot Details Body */}
                  <div className="p-3 flex flex-col gap-2 flex-1 justify-between bg-[#13151e]">
                    <div>
                      <div className="flex items-center gap-1.5 text-zinc-300 text-[11px] mb-1">
                        <Camera className="w-3.5 h-3.5 text-cyan-400 shrink-0" />
                        <span className="font-medium truncate">{shot.cameraMove}</span>
                      </div>

                      <p className="text-zinc-400 text-[11px] line-clamp-2 leading-relaxed">
                        {shot.action}
                      </p>
                    </div>

                    <div className="flex items-center justify-between border-t border-[#1f2230] pt-2 mt-1">
                      <div className="flex items-center gap-1 text-[10px] text-zinc-400 truncate max-w-[180px]">
                        <User className="w-3 h-3 shrink-0" />
                        <span className="truncate">
                          {shot.characters.join(', ') || t('environmentFallback')}
                        </span>
                      </div>

                      <div className="flex items-center gap-1 shrink-0">
                        <button
                          onClick={(e) => {
                            e.stopPropagation();
                            onDuplicateShot(shot.id);
                          }}
                          className="p-1 rounded text-zinc-400 hover:text-white hover:bg-[#222638]"
                          title={t('duplicateShot')}
                        >
                          <Copy className="w-3.5 h-3.5" />
                        </button>
                        <button
                          onClick={(e) => {
                            e.stopPropagation();
                            onDeleteShot(shot.id);
                          }}
                          disabled={shots.length <= 1}
                          className="p-1 rounded text-rose-400 hover:text-rose-300 hover:bg-rose-950/40 disabled:opacity-30"
                          title={t('deleteShot')}
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Right Shot Inspector Editor Panel */}
      {selectedShot && (
        <aside className="w-80 bg-[#0f1118] border-s border-[#1f2230] p-4 flex flex-col gap-3.5 overflow-y-auto shrink-0">
          <div className="flex items-center justify-between border-b border-[#1f2230] pb-2.5 font-bold text-zinc-100">
            <span>{t('editShotTitle', { num: selectedShot.shotNumber })}</span>
            <span className="text-[10px] font-mono-numbers text-zinc-500" dir="ltr">
              {selectedShot.id}
            </span>
          </div>

          <div className="flex flex-col gap-1">
            <label className="text-[11px] text-zinc-400 font-medium">{t('shotTitleLabel')}</label>
            <input
              type="text"
              value={selectedShot.title}
              onChange={(e) => onUpdateShot(selectedShot.id, { title: e.target.value })}
              className="bg-[#151722] text-zinc-100 border border-[#25293b] rounded-md p-2 outline-none font-medium text-xs focus:border-violet-500"
            />
          </div>

          <div className="grid grid-cols-2 gap-2.5">
            <div className="flex flex-col gap-1">
              <label className="text-[11px] text-zinc-400 font-medium">{t('framingLabel')}</label>
              <select
                value={selectedShot.shotType}
                onChange={(e) =>
                  onUpdateShot(selectedShot.id, { shotType: e.target.value as Shot['shotType'] })
                }
                className="bg-[#13151e] text-zinc-100 border border-[#1f2230] rounded-md p-1.5 outline-none text-xs focus:border-violet-500"
              >
                <option value="Wide">{t('shotTypeWide')}</option>
                <option value="Medium">{t('shotTypeMedium')}</option>
                <option value="Close-Up">{t('shotTypeCloseUp')}</option>
                <option value="Extreme Close-Up">{t('shotTypeExtremeCloseUp')}</option>
                <option value="Over-the-Shoulder">{t('shotTypeOts')}</option>
                <option value="Crane">{t('shotTypeCrane')}</option>
              </select>
            </div>

            <div className="flex flex-col gap-1">
              <label className="text-[11px] text-zinc-400 font-medium">
                {t('durationFramesLabel')}
              </label>
              <input
                type="number"
                min={6}
                value={selectedShot.duration}
                onChange={(e) =>
                  onUpdateShot(selectedShot.id, { duration: Math.max(1, Number(e.target.value)) })
                }
                className="bg-[#151722] text-zinc-100 border border-[#25293b] rounded-md p-1.5 outline-none text-xs font-mono-numbers"
                dir="ltr"
              />
            </div>
          </div>

          <div className="flex flex-col gap-1">
            <label className="text-[11px] text-zinc-400 font-medium">
              {t('cameraMovementLabel')}
            </label>
            <input
              type="text"
              value={selectedShot.cameraMove}
              onChange={(e) => onUpdateShot(selectedShot.id, { cameraMove: e.target.value })}
              placeholder={t('cameraMovementPlaceholder')}
              className="bg-[#151722] text-zinc-100 border border-[#25293b] rounded-md p-2 outline-none text-xs focus:border-violet-500"
            />
          </div>

          <div className="flex flex-col gap-1">
            <label className="text-[11px] text-zinc-400 font-medium">
              {t('actionChoreographyLabel')}
            </label>
            <textarea
              rows={4}
              value={selectedShot.action}
              onChange={(e) => onUpdateShot(selectedShot.id, { action: e.target.value })}
              placeholder={t('actionPlaceholder')}
              className="bg-[#151722] text-zinc-100 border border-[#25293b] rounded-md p-2 outline-none text-xs resize-none focus:border-violet-500 leading-relaxed"
            />
          </div>

          <div className="flex flex-col gap-1">
            <label className="text-[11px] text-zinc-400 font-medium">{t('dialogueLineLabel')}</label>
            <textarea
              rows={2}
              value={selectedShot.dialogue || ''}
              onChange={(e) => onUpdateShot(selectedShot.id, { dialogue: e.target.value })}
              placeholder={t('dialoguePlaceholder')}
              className="bg-[#151722] text-amber-100 border border-[#25293b] rounded-md p-2 outline-none text-xs resize-none focus:border-violet-500 leading-relaxed"
            />
          </div>
        </aside>
      )}
    </div>
  );
};
