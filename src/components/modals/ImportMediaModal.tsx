import React, { useState } from 'react';
import { Upload, X, FileCode, Music, Image as ImageIcon, Check } from 'lucide-react';
import { Asset } from '../../types/animation';

interface ImportMediaModalProps {
  onClose: () => void;
  onImportAsset: (asset: Asset) => void;
  onLoadProjectJson: (projectData: any) => void;
}

export const ImportMediaModal: React.FC<ImportMediaModalProps> = ({
  onClose,
  onImportAsset,
  onLoadProjectJson,
}) => {
  const [assetName, setAssetName] = useState('');
  const [assetCategory, setAssetCategory] = useState<'Characters' | 'Backgrounds' | 'Props' | 'Audio'>('Props');
  const [assetIcon, setAssetIcon] = useState('💎');

  const handleCreateMockAsset = () => {
    if (!assetName.trim()) return;

    const newAsset: Asset = {
      id: `asset-custom-${Date.now()}`,
      name: assetName.trim(),
      type: assetCategory === 'Audio' ? 'audio' : 'prop',
      category: assetCategory,
      thumbnail: assetIcon,
      tags: [assetCategory.toLowerCase(), 'custom'],
    };

    onImportAsset(newAsset);
    onClose();
  };

  const handleFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    if (file.name.endsWith('.json')) {
      const reader = new FileReader();
      reader.onload = (event) => {
        try {
          const parsed = JSON.parse(event.target?.result as string);
          onLoadProjectJson(parsed);
          onClose();
        } catch {
          alert('Invalid project JSON file');
        }
      };
      reader.readAsText(file);
    } else {
      // Import as media asset
      const newAsset: Asset = {
        id: `asset-file-${Date.now()}`,
        name: file.name,
        type: file.type.startsWith('audio') ? 'audio' : 'image',
        category: file.type.startsWith('audio') ? 'Audio' : 'Props',
        thumbnail: file.type.startsWith('audio') ? '🎵' : '🖼️',
        tags: ['uploaded', file.type],
      };
      onImportAsset(newAsset);
      onClose();
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-4">
      <div className="bg-[#14151e] border border-[#272a3b] rounded-xl w-full max-w-md shadow-2xl overflow-hidden flex flex-col text-xs text-zinc-200">
        <div className="h-12 px-5 bg-[#181a24] border-b border-[#252838] flex items-center justify-between">
          <div className="flex items-center gap-2 font-bold text-white text-sm">
            <Upload className="w-4 h-4 text-violet-400" />
            <span>Import Media & Animation Assets</span>
          </div>
          <button onClick={onClose} className="p-1 rounded text-zinc-400 hover:text-white">
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 flex flex-col gap-4">
          {/* File Dropzone */}
          <label className="border-2 border-dashed border-[#2d3145] hover:border-violet-500 rounded-xl p-6 flex flex-col items-center justify-center gap-2 cursor-pointer bg-[#101118] transition-colors group">
            <Upload className="w-8 h-8 text-zinc-500 group-hover:text-violet-400 transition-colors" />
            <div className="font-semibold text-zinc-200 text-xs">Choose file or drag & drop</div>
            <div className="text-[10px] text-zinc-500">Supports SVG, PNG, JPG, MP3, WAV, Kinetix JSON</div>
            <input
              type="file"
              onChange={handleFileUpload}
              accept=".svg,.png,.jpg,.jpeg,.json,.mp3,.wav"
              className="hidden"
            />
          </label>

          <div className="flex items-center gap-2">
            <div className="h-px bg-[#262939] flex-1"></div>
            <span className="text-[10px] text-zinc-500 uppercase font-mono">Or Create Custom Asset</span>
            <div className="h-px bg-[#262939] flex-1"></div>
          </div>

          {/* Quick Create Asset Form */}
          <div className="flex flex-col gap-2.5">
            <div>
              <label className="text-[11px] text-zinc-400 font-medium block mb-1">Asset Name</label>
              <input
                type="text"
                placeholder="e.g. Laser Rifle, Neon Sign..."
                value={assetName}
                onChange={(e) => setAssetName(e.target.value)}
                className="w-full bg-[#181a25] border border-[#272a3b] rounded p-2 outline-none text-zinc-200 text-xs focus:border-violet-500"
              />
            </div>

            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="text-[11px] text-zinc-400 font-medium block mb-1">Category</label>
                <select
                  value={assetCategory}
                  onChange={(e) => setAssetCategory(e.target.value as any)}
                  className="w-full bg-[#181a25] border border-[#272a3b] rounded p-2 outline-none text-zinc-200 text-xs"
                >
                  <option value="Props">Props</option>
                  <option value="Characters">Characters</option>
                  <option value="Backgrounds">Backgrounds</option>
                  <option value="Audio">Audio</option>
                </select>
              </div>

              <div>
                <label className="text-[11px] text-zinc-400 font-medium block mb-1">Emoji / Icon</label>
                <input
                  type="text"
                  value={assetIcon}
                  onChange={(e) => setAssetIcon(e.target.value)}
                  className="w-full bg-[#181a25] border border-[#272a3b] rounded p-2 outline-none text-zinc-200 text-xs text-center"
                />
              </div>
            </div>
          </div>
        </div>

        <div className="h-14 px-5 bg-[#181a24] border-t border-[#252838] flex items-center justify-end gap-2">
          <button
            onClick={onClose}
            className="px-3 py-1.5 rounded text-zinc-400 hover:text-white hover:bg-[#232635]"
          >
            Cancel
          </button>
          <button
            onClick={handleCreateMockAsset}
            disabled={!assetName.trim()}
            className="px-4 py-1.5 rounded bg-violet-600 hover:bg-violet-500 text-white font-bold disabled:opacity-40"
          >
            Add to Library
          </button>
        </div>
      </div>
    </div>
  );
};
