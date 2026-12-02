import React, { useState } from 'react';
import { Asset } from '../../types/animation';
import { Search, FolderOpen, Plus, Tag } from 'lucide-react';
import { useI18n } from '../../i18n/LanguageContext';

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
  const { t } = useI18n();
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedCategory, setSelectedCategory] = useState<string>('All');

  const categories = [
    { id: 'All', label: t('catAll') },
    { id: 'Characters', label: t('catCharacters') },
    { id: 'Backgrounds', label: t('catBackgrounds') },
    { id: 'Props', label: t('catProps') },
    { id: 'Audio', label: t('catAudio') },
    { id: 'Effects', label: t('catEffects') },
  ];

  const getCategoryLabel = (categoryId: string) =>
    categories.find((c) => c.id === categoryId)?.label ?? categoryId;

  const filteredAssets = assets.filter((asset) => {
    const matchesCategory = selectedCategory === 'All' || asset.category === selectedCategory;
    const matchesSearch =
      asset.name.toLowerCase().includes(searchQuery.toLowerCase()) ||
      asset.tags.some((tag) => tag.toLowerCase().includes(searchQuery.toLowerCase()));
    return matchesCategory && matchesSearch;
  });

  return (
    <div className="flex flex-col h-full bg-[#0f1118] border-s border-[#1f2230] select-none text-xs w-72 shrink-0">
      {/* Header */}
      <div className="h-9 px-3 bg-[#13151e] border-b border-[#1f2230] flex items-center justify-between font-semibold text-zinc-200">
        <div className="flex items-center gap-1.5">
          <FolderOpen className="w-3.5 h-3.5 text-violet-400" />
          <span>{t('assetBrowser')}</span>
        </div>
        <button
          onClick={onOpenImportModal}
          className="px-2 py-0.5 rounded bg-violet-600/20 hover:bg-violet-600 text-violet-200 hover:text-white flex items-center gap-1 text-[11px] transition-colors whitespace-nowrap shrink-0"
        >
          <Plus className="w-3 h-3" />
          <span>{t('importBtn')}</span>
        </button>
      </div>

      {/* Search Input */}
      <div className="p-2 border-b border-[#1f2230]">
        <div className="flex items-center gap-1.5 px-2 py-1 bg-[#13151e] border border-[#1f2230] rounded focus-within:border-violet-500/60">
          <Search className="w-3.5 h-3.5 text-zinc-500" />
          <input
            type="text"
            placeholder={t('searchAssetsPlaceholder')}
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            className="w-full bg-transparent text-zinc-200 placeholder:text-zinc-500 outline-none text-[11px]"
          />
        </div>
      </div>

      {/* Category Filter */}
      <div className="px-2 py-1.5 border-b border-[#1f2230] flex items-center gap-1 overflow-x-auto">
        {categories.map((cat) => (
          <button
            key={cat.id}
            onClick={() => setSelectedCategory(cat.id)}
            className={`px-2 py-0.5 rounded text-[10px] font-medium whitespace-nowrap shrink-0 transition-colors ${
              selectedCategory === cat.id
                ? 'bg-violet-600 text-white'
                : 'text-zinc-400 hover:text-zinc-200 hover:bg-[#191c28]'
            }`}
          >
            {cat.label}
          </button>
        ))}
      </div>

      {/* Assets Grid List */}
      <div className="flex-1 overflow-y-auto p-2.5 grid grid-cols-2 gap-2">
        {filteredAssets.map((asset) => (
          <div
            key={asset.id}
            onClick={() => onAddAssetToScene(asset)}
            className="bg-[#13151e] border border-[#1f2230] hover:border-violet-500/50 rounded-lg p-2 flex flex-col gap-1.5 cursor-pointer group transition-colors"
            title={t('clickToAddScene')}
          >
            {/* Thumbnail Preview Box */}
            <div className="h-16 bg-[#090a0f] rounded flex items-center justify-center text-2xl group-hover:scale-105 transition-transform border border-[#1f2230]">
              {asset.thumbnail}
            </div>

            {/* Asset Info */}
            <div className="truncate">
              <div className="font-semibold text-zinc-200 text-[11px] truncate group-hover:text-violet-300">
                {asset.name}
              </div>
              <div className="text-[10px] text-zinc-500 truncate">{getCategoryLabel(asset.category)}</div>
            </div>

            {/* Tags preview */}
            <div className="flex items-center gap-1 overflow-hidden opacity-60">
              <Tag className="w-2.5 h-2.5 text-zinc-500 shrink-0" />
              <span className="text-[10px] text-zinc-400 truncate">
                {asset.tags.slice(0, 2).join(', ')}
              </span>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
};
