import React, { useState } from 'react';
import { Shot } from '../../types/animation';
import { Film, Plus, Camera, Clock, User, Trash2, Copy, Move, ChevronRight } from 'lucide-react';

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
  const [selectedShotId, setSelectedShotId] = useState<string | null>(shots[0]?.id || null);

  const selectedShot = shots.find((s) => s.id === selectedShotId);

  const shotTypes: ('Wide' | 'Medium' | 'Close-Up' | 'Extreme Close-Up' | 'Over-the-Shoulder' | 'Crane')[] = [
    'Wide',
    'Medium',
    'Close-Up',
    'Extreme Close-Up',
    'Over-the-Shoulder',
    'Crane',
  ];

  return (
    <div className="flex-1 flex bg-[#0c0d12] overflow-hidden select-none text-xs">
      {/* Shots Grid View */}
      <div className="flex-1 p-6 overflow-y-auto">
        <div className="flex items-center justify-between mb-6">
          <div>
            <h2 className="text-lg font-bold text-white tracking-tight flex items-center gap-2">
              <Film className="w-5 h-5 text-violet-400" />
              <span>Cinematic Storyboard Sequence</span>
            </h2>
            <p className="text-zinc-400 text-xs mt-0.5">
              Production beat sheet & shot director plan ({shots.length} shots,{' '}
              {(shots.reduce((acc, s) => acc + s.duration, 0) / fps).toFixed(1)}s total)
            </p>
          </div>

          <button
            onClick={onAddShot}
            className="flex items-center gap-1.5 px-3 py-1.5 bg-violet-600 hover:bg-violet-500 text-white rounded font-medium shadow-sm transition-all text-xs"
          >
            <Plus className="w-4 h-4" />
            <span>Add Shot Beat</span>
          </button>
        </div>

        {/* Shot Cards Grid */}
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {shots.map((shot, idx) => {
            const isSelected = shot.id === selectedShotId;
            return (
              <div
                key={shot.id}
                onClick={() => setSelectedShotId(shot.id)}
                className={`bg-[#13141c] border rounded-lg overflow-hidden cursor-pointer transition-all flex flex-col ${
                  isSelected
                    ? 'border-violet-500 shadow-[0_0_16px_rgba(139,92,246,0.2)]'
                    : 'border-[#222536] hover:border-[#32364c]'
                }`}
              >
                {/* Shot Visual Thumbnail Canvas */}
                <div
                  style={{ backgroundColor: shot.thumbnailColor }}
                  className="h-36 relative flex items-center justify-center p-3 border-b border-[#202334]"
                >
                  <span className="absolute top-2 left-2 text-[10px] font-mono font-bold bg-black/60 text-zinc-300 px-2 py-0.5 rounded">
                    SHOT #{String(idx + 1).padStart(2, '0')}
                  </span>
                  <span className="absolute top-2 right-2 text-[10px] font-mono font-semibold bg-violet-950/80 border border-violet-500/40 text-violet-300 px-2 py-0.5 rounded">
                    {shot.shotType}
                  </span>

                  <div className="text-center px-4">
                    <span className="text-2xl mb-1 block">🎬</span>
                    <span className="font-semibold text-zinc-200 text-xs line-clamp-1">
                      {shot.title}
                    </span>
                  </div>

                  <span className="absolute bottom-2 right-2 text-[10px] font-mono text-zinc-400 bg-black/50 px-1.5 py-0.5 rounded flex items-center gap-1">
                    <Clock className="w-3 h-3" />
                    <span>{(shot.duration / fps).toFixed(1)}s ({shot.duration}f)</span>
                  </span>
                </div>

                {/* Shot Details Box */}
                <div className="p-3 flex flex-col gap-2 flex-1 justify-between bg-[#151722]">
                  <div>
                    <div className="flex items-center gap-1.5 text-zinc-400 text-[11px] mb-1">
                      <Camera className="w-3.5 h-3.5 text-cyan-400 shrink-0" />
                      <span className="text-zinc-300 font-medium truncate">{shot.cameraMove}</span>
                    </div>

                    <p className="text-zinc-400 text-[11px] line-clamp-2 leading-relaxed">
                      {shot.action}
                    </p>
                  </div>

                  <div className="flex items-center justify-between border-t border-[#232635] pt-2 mt-1">
                    <div className="flex items-center gap-1 text-[10px] text-zinc-500">
                      <User className="w-3 h-3" />
                      <span>{shot.characters.join(', ') || 'Environment'}</span>
                    </div>

                    <div className="flex items-center gap-1">
                      <button
                        onClick={(e) => {
                          e.stopPropagation();
                          onDuplicateShot(shot.id);
                        }}
                        className="p-1 rounded text-zinc-400 hover:text-white hover:bg-[#252838]"
                        title="Duplicate Shot"
                      >
                        <Copy className="w-3.5 h-3.5" />
                      </button>
                      <button
                        onClick={(e) => {
                          e.stopPropagation();
                          onDeleteShot(shot.id);
                        }}
                        className="p-1 rounded text-rose-400 hover:text-rose-300 hover:bg-rose-950/40"
                        title="Delete Shot"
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
      </div>

      {/* Right Shot Inspector Editor Panel */}
      {selectedShot && (
        <div className="w-80 bg-[#13141b] border-l border-[#222533] p-4 flex flex-col gap-4 overflow-y-auto">
          <div className="flex items-center justify-between border-b border-[#232635] pb-2 font-bold text-zinc-200">
            <span>Edit Shot #{selectedShot.shotNumber}</span>
            <span className="text-[10px] font-mono text-violet-400">{selectedShot.id}</span>
          </div>

          {/* Title */}
          <div className="flex flex-col gap-1">
            <label className="text-[11px] text-zinc-400 font-medium">Shot Title</label>
            <input
              type="text"
              value={selectedShot.title}
              onChange={(e) => onUpdateShot(selectedShot.id, { title: e.target.value })}
              className="bg-[#181a25] text-zinc-200 border border-[#272a3b] rounded p-2 outline-none font-medium text-xs focus:border-violet-500"
            />
          </div>

          {/* Shot Framing & Duration */}
          <div className="grid grid-cols-2 gap-2">
            <div className="flex flex-col gap-1">
              <label className="text-[11px] text-zinc-400 font-medium">Framing</label>
              <select
                value={selectedShot.shotType}
                onChange={(e) =>
                  onUpdateShot(selectedShot.id, { shotType: e.target.value as any })
                }
                className="bg-[#181a25] text-zinc-200 border border-[#272a3b] rounded p-1.5 outline-none text-xs"
              >
                {shotTypes.map((type) => (
                  <option key={type} value={type}>
                    {type}
                  </option>
                ))}
              </select>
            </div>

            <div className="flex flex-col gap-1">
              <label className="text-[11px] text-zinc-400 font-medium">Duration (Frames)</label>
              <input
                type="number"
                value={selectedShot.duration}
                onChange={(e) =>
                  onUpdateShot(selectedShot.id, { duration: Math.max(1, Number(e.target.value)) })
                }
                className="bg-[#181a25] text-zinc-200 border border-[#272a3b] rounded p-1.5 outline-none text-xs font-mono"
              />
            </div>
          </div>

          {/* Camera Movement */}
          <div className="flex flex-col gap-1">
            <label className="text-[11px] text-zinc-400 font-medium">Camera Movement</label>
            <input
              type="text"
              value={selectedShot.cameraMove}
              onChange={(e) => onUpdateShot(selectedShot.id, { cameraMove: e.target.value })}
              placeholder="e.g. Slow Dolly In, Crane Up, Whip Pan..."
              className="bg-[#181a25] text-zinc-200 border border-[#272a3b] rounded p-2 outline-none text-xs focus:border-violet-500"
            />
          </div>

          {/* Action Notes */}
          <div className="flex flex-col gap-1">
            <label className="text-[11px] text-zinc-400 font-medium">Action & Choreography</label>
            <textarea
              rows={4}
              value={selectedShot.action}
              onChange={(e) => onUpdateShot(selectedShot.id, { action: e.target.value })}
              placeholder="Describe character motion, background action, timing cues..."
              className="bg-[#181a25] text-zinc-200 border border-[#272a3b] rounded p-2 outline-none text-xs resize-none focus:border-violet-500 leading-relaxed"
            />
          </div>
        </div>
      )}
    </div>
  );
};
