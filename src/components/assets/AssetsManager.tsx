import React, { useState } from 'react';
import { Asset, LayerType } from '../../types/animation';
import { Search, FolderOpen, Plus, Tag, Film, Image as ImageIcon, Music, Sparkles } from 'lucide-react';

interface AssetsManagerProps {
  assets: Asset[];
  onAddAssetToScene: (asset: Asset) => void;
  onOpenImportModal: () => void;
}

export const AssetsManager: React.FC<AssetsManagerProps> = ({
  assets,
  onAddAssetToScene,
  onOpenImportModal,
}) => {
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedCategory, setSelectedCategory] = useState<string>('All');

  const categories = ['All', 'Characters', 'Backgrounds', 'Props', 'Audio', 'Effects'];

  const filteredAssets = assets.filter((asset) => {
    const matchesCategory = selectedCategory === 'All' || asset.category === selectedCategory;
    const matchesSearch =
      asset.name.toLowerCase().includes(searchQuery.toLowerCase()) ||
      asset.tags.some((t) => t.toLowerCase().includes(searchQuery.toLowerCase()));
    return matchesCategory && matchesSearch;
  });

  return (
    <div className="flex flex-col h-full bg-[#13141b] border-l border-[#222533] select-none text-xs w-72 shrink-0">
      {/* Header */}
      <div className="h-9 px-3 bg-[#161822] border-b border-[#232635] flex items-center justify-between font-semibold text-zinc-200">
        <div className="flex items-center gap-1.5">
          <FolderOpen className="w-3.5 h-3.5 text-violet-400" />
          <span>Asset Browser</span>
        </div>
        <button
          onClick={onOpenImportModal}
          className="px-2 py-0.5 rounded bg-violet-600/30 hover:bg-violet-600 text-violet-200 hover:text-white flex items-center gap-1 text-[11px] transition-colors"
        >
          <Plus className="w-3 h-3" />
          <span>Import</span>
        </button>
      </div>

      {/* Search Input */}
      <div className="p-2 border-b border-[#222533]">
        <div className="flex items-center gap-1.5 px-2 py-1 bg-[#181a25] border border-[#272a3a] rounded">
          <Search className="w-3.5 h-3.5 text-zinc-500" />
          <input
            type="text"
            placeholder="Search characters, audio, props..."
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            className="w-full bg-transparent text-zinc-200 placeholder:text-zinc-500 outline-none text-[11px]"
          />
        </div>
      </div>

      {/* Category Pills */}
      <div className="px-2 py-1.5 border-b border-[#222533] flex items-center gap-1 overflow-x-auto">
        {categories.map((cat) => (
          <button
            key={cat}
            onClick={() => setSelectedCategory(cat)}
            className={`px-2 py-0.5 rounded-full text-[10px] font-medium whitespace-nowrap transition-colors ${
              selectedCategory === cat
                ? 'bg-violet-600 text-white'
                : 'text-zinc-400 hover:text-zinc-200 hover:bg-[#1f2230]'
            }`}
          >
            {cat}
          </button>
        ))}
      </div>

      {/* Assets Grid List */}
      <div className="flex-1 overflow-y-auto p-2.5 grid grid-cols-2 gap-2">
        {filteredAssets.map((asset) => (
          <div
            key={asset.id}
            onClick={() => onAddAssetToScene(asset)}
            className="bg-[#181a25] border border-[#242738] hover:border-violet-500/60 rounded p-2 flex flex-col gap-1.5 cursor-pointer group transition-all"
            title="Click to add to current scene"
          >
            {/* Thumbnail Preview Box */}
            <div className="h-16 bg-[#111219] rounded flex items-center justify-center text-2xl group-hover:scale-105 transition-transform border border-[#212330]">
              {asset.thumbnail}
            </div>

            {/* Asset Info */}
            <div className="truncate">
              <div className="font-semibold text-zinc-200 text-[11px] truncate group-hover:text-violet-300">
                {asset.name}
              </div>
              <div className="text-[9px] text-zinc-500 truncate">{asset.category}</div>
            </div>

            {/* Tags preview */}
            <div className="flex items-center gap-1 overflow-hidden opacity-60">
              <Tag className="w-2.5 h-2.5 text-zinc-500 shrink-0" />
              <span className="text-[9px] text-zinc-400 truncate">
                {asset.tags.slice(0, 2).join(', ')}
              </span>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
};
