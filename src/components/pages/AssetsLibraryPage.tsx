import React, { useState } from 'react';
import {
  FolderOpen,
  Search,
  Upload,
  Plus,
  Tag,
  AlertTriangle,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { Asset, AudioTrack } from '../../types/animation';
import { useI18n } from '../../i18n/LanguageContext';

interface AssetsLibraryPageProps {
  assets: Asset[];
  audioTracks: AudioTrack[];
  onAddAssetToScene: (asset: Asset) => void;
  onImportAsset: (asset: Asset) => void;
  onLoadProjectJson: (projectData: any) => void;
}

export const AssetsLibraryPage: React.FC<AssetsLibraryPageProps> = ({
  assets,
  audioTracks,
  onAddAssetToScene,
  onImportAsset,
  onLoadProjectJson,
}) => {
  const { t } = useI18n();
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedCategory, setSelectedCategory] = useState<string>('All');
  const [assetName, setAssetName] = useState('');
  const [assetCategory, setAssetCategory] = useState<'Characters' | 'Backgrounds' | 'Props' | 'Audio'>('Props');
  const [assetIcon, setAssetIcon] = useState('◆');
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [addedFeedback, setAddedFeedback] = useState<string | null>(null);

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

  const handleCreateCustomAsset = () => {
    if (!assetName.trim()) return;
    const newAsset: Asset = {
      id: `asset-custom-${Date.now()}`,
      name: assetName.trim(),
      type: assetCategory === 'Audio' ? 'audio' : 'prop',
      category: assetCategory,
      thumbnail: assetIcon.trim() || '◆',
      tags: [assetCategory.toLowerCase(), 'custom'],
    };
    onImportAsset(newAsset);
    setAssetName('');
    setAddedFeedback(newAsset.name);
  };

  const handleFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploadError(null);

    if (file.name.endsWith('.json')) {
      const reader = new FileReader();
      reader.onload = (event) => {
        try {
          const parsed = JSON.parse(event.target?.result as string);
          onLoadProjectJson(parsed);
        } catch {
          setUploadError(t('invalidJsonAlert'));
        }
      };
      reader.readAsText(file);
    } else {
      const isAudio = file.type.startsWith('audio');
      const isVideo = file.type.startsWith('video') || file.name.endsWith('.webm') || file.name.endsWith('.mp4');
      const newAsset: Asset = {
        id: `asset-file-${Date.now()}`,
        name: file.name,
        type: isAudio ? 'audio' : isVideo ? 'video' : 'image',
        category: isAudio ? 'Audio' : 'Props',
        thumbnail: isAudio ? '♪' : isVideo ? '▶' : '▣',
        dataUrl: isVideo ? URL.createObjectURL(file) : undefined,
        tags: ['uploaded', file.type || (isVideo ? 'video' : 'media')],
      };
      onImportAsset(newAsset);
      setAddedFeedback(newAsset.name);
    }
  };

  return (
    <div className="flex-1 bg-[#090a0f] overflow-y-auto text-zinc-200 select-none">
      <div className="max-w-6xl mx-auto px-6 py-7 flex flex-col gap-6">
        {/* Page Header */}
        <div className="flex flex-wrap items-start justify-between gap-4 border-b border-[#1f2230] pb-5">
          <div>
            <h1 className="text-xl font-bold text-white tracking-tight flex items-center gap-2">
              <FolderOpen className="w-5 h-5 text-emerald-400" />
              <span>{t('pageAssetsTitle')}</span>
            </h1>
            <p className="text-xs text-zinc-400 mt-1">{t('pageAssetsDesc')}</p>
          </div>
          {addedFeedback && (
            <div className="text-xs text-emerald-300 font-medium">
              {addedFeedback} · {t('clickToAddScene')}
            </div>
          )}
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6 items-start">
          {/* Left Column: Upload & Create Asset + Scene Audio Tracks */}
          <div className="flex flex-col gap-5">
            {/* Import Dropzone */}
            <section className="bg-[#0f1118] border border-[#1f2230] rounded-xl p-4 flex flex-col gap-3">
              <h2 className="text-xs font-semibold text-white">{t('importUploadTitle')}</h2>

              {uploadError && (
                <div role="alert" className="p-2.5 rounded-lg bg-red-950/40 border border-red-500/40 flex items-center gap-2 text-red-200 text-xs">
                  <AlertTriangle className="w-4 h-4 text-red-400 shrink-0" />
                  <span>{uploadError}</span>
                </div>
              )}

              <label className="border border-dashed border-[#2b3044] hover:border-violet-500 rounded-lg p-5 flex flex-col items-center justify-center gap-1.5 cursor-pointer bg-[#090a0f] transition-colors text-center">
                <Upload className="w-6 h-6 text-zinc-500" />
                <span className="text-xs font-medium text-zinc-200">{t('dropzoneTitle')}</span>
                <span className="text-[11px] text-zinc-500">{t('dropzoneSub')}</span>
                <input
                  type="file"
                  onChange={handleFileUpload}
                  accept=".svg,.png,.jpg,.jpeg,.json,.mp3,.wav,.webm,.mp4"
                  className="hidden"
                />
              </label>
            </section>

            {/* Create Custom Asset */}
            <section className="bg-[#0f1118] border border-[#1f2230] rounded-xl p-4 flex flex-col gap-3">
              <h2 className="text-xs font-semibold text-white">{t('createCustomAssetTitle')}</h2>

              <div className="flex flex-col gap-2.5">
                <div>
                  <label className="text-[11px] text-zinc-400 block mb-1">{t('assetNameLabel')}</label>
                  <input
                    type="text"
                    placeholder={t('assetNamePlaceholder')}
                    value={assetName}
                    onChange={(e) => setAssetName(e.target.value)}
                    className="w-full bg-[#090a0f] border border-[#1f2230] rounded-md px-2.5 py-2 text-xs text-zinc-100 outline-none focus:border-violet-500"
                  />
                </div>

                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label className="text-[11px] text-zinc-400 block mb-1">{t('categoryLabel')}</label>
                    <select
                      value={assetCategory}
                      onChange={(e) => setAssetCategory(e.target.value as any)}
                      className="w-full bg-[#090a0f] border border-[#1f2230] rounded-md px-2 py-2 text-xs text-zinc-100 outline-none focus:border-violet-500"
                    >
                      <option value="Props">{t('catProps')}</option>
                      <option value="Characters">{t('catCharacters')}</option>
                      <option value="Backgrounds">{t('catBackgrounds')}</option>
                      <option value="Audio">{t('catAudio')}</option>
                    </select>
                  </div>

                  <div>
                    <label className="text-[11px] text-zinc-400 block mb-1">{t('emojiIconLabel')}</label>
                    <input
                      type="text"
                      value={assetIcon}
                      onChange={(e) => setAssetIcon(e.target.value)}
                      className="w-full bg-[#090a0f] border border-[#1f2230] rounded-md px-2 py-2 text-xs text-zinc-100 text-center outline-none focus:border-violet-500"
                    />
                  </div>
                </div>

                <button
                  onClick={handleCreateCustomAsset}
                  disabled={!assetName.trim()}
                  className="mt-1 py-2 px-3 rounded-lg bg-violet-600 hover:bg-violet-500 text-white text-xs font-semibold flex items-center justify-center gap-1.5 disabled:opacity-40 transition-colors"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>{t('addToLibrary')}</span>
                </button>
              </div>
            </section>

            {/* Scene Audio Tracks */}
            <section className="bg-[#0f1118] border border-[#1f2230] rounded-xl p-4 flex flex-col gap-2.5">
              <h2 className="text-xs font-semibold text-white">{t('audioTracksOverview')}</h2>
              {audioTracks.length === 0 ? (
                <p className="text-[11px] text-zinc-500">{t('none')}</p>
              ) : (
                <div className="divide-y divide-[#1f2230]">
                  {audioTracks.map((tr) => (
                    <div key={tr.id} className="py-2 flex items-center justify-between text-xs">
                      <div className="flex items-center gap-2 min-w-0">
                        {tr.muted ? (
                          <VolumeX className="w-3.5 h-3.5 text-zinc-500 shrink-0" />
                        ) : (
                          <Volume2 className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                        )}
                        <span className="truncate text-zinc-200">{tr.name}</span>
                      </div>
                      <span className="font-mono-numbers text-[11px] text-zinc-400 shrink-0" dir="ltr">
                        {tr.durationFrames}f · {Math.round(tr.volume * 100)}%
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </section>
          </div>

          {/* Right 2 Columns: Searchable Asset Catalog */}
          <section className="lg:col-span-2 bg-[#0f1118] border border-[#1f2230] rounded-xl overflow-hidden flex flex-col">
            {/* Search & Filter Toolbar */}
            <div className="p-3.5 border-b border-[#1f2230] flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2 px-2.5 py-1.5 bg-[#090a0f] border border-[#1f2230] rounded-lg flex-1 min-w-[200px] focus-within:border-violet-500">
                <Search className="w-3.5 h-3.5 text-zinc-500 shrink-0" />
                <input
                  type="text"
                  placeholder={t('searchAssetsPlaceholder')}
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  className="w-full bg-transparent text-xs text-zinc-100 placeholder:text-zinc-500 outline-none"
                />
              </div>

              <div className="flex items-center gap-1 bg-[#090a0f] p-1 rounded-lg border border-[#1f2230] overflow-x-auto">
                {categories.map((cat) => (
                  <button
                    key={cat.id}
                    onClick={() => setSelectedCategory(cat.id)}
                    className={`px-2.5 py-1 rounded-md text-[11px] font-medium whitespace-nowrap shrink-0 transition-colors ${
                      selectedCategory === cat.id
                        ? 'bg-violet-600 text-white'
                        : 'text-zinc-400 hover:text-zinc-100 hover:bg-[#161925]'
                    }`}
                  >
                    {cat.label}
                  </button>
                ))}
              </div>
            </div>

            {/* Asset Cards Grid */}
            {filteredAssets.length === 0 ? (
              <div className="p-12 flex flex-col items-center justify-center text-center gap-3">
                <FolderOpen className="w-8 h-8 text-zinc-600" />
                <p className="text-xs text-zinc-400">{t('noAssetsMatch')}</p>
                <button
                  onClick={() => {
                    setSearchQuery('');
                    setSelectedCategory('All');
                  }}
                  className="px-3 py-1.5 rounded-lg bg-[#161925] hover:bg-[#1e2232] border border-[#1f2230] text-xs text-zinc-200"
                >
                  {t('resetFilters')}
                </button>
              </div>
            ) : (
              <div className="p-4 grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-3">
                {filteredAssets.map((asset) => (
                  <button
                    key={asset.id}
                    onClick={() => {
                      onAddAssetToScene(asset);
                      setAddedFeedback(asset.name);
                    }}
                    title={t('clickToAddScene')}
                    className="bg-[#13151e] border border-[#1f2230] hover:border-violet-500/60 rounded-xl p-3 text-start flex flex-col gap-2 transition-colors group"
                  >
                    <div className="h-20 w-full bg-[#090a0f] border border-[#1f2230] rounded-lg flex items-center justify-center text-2xl">
                      {asset.thumbnail}
                    </div>
                    <div className="w-full min-w-0">
                      <div className="font-semibold text-xs text-zinc-100 truncate group-hover:text-violet-300">
                        {asset.name}
                      </div>
                      <div className="text-[11px] text-zinc-500 truncate mt-0.5">
                        {getCategoryLabel(asset.category)}
                      </div>
                    </div>
                    <div className="flex items-center gap-1 text-[10px] text-zinc-500 truncate w-full">
                      <Tag className="w-2.5 h-2.5 shrink-0" />
                      <span className="truncate">{asset.tags.slice(0, 2).join(', ')}</span>
                    </div>
                  </button>
                ))}
              </div>
            )}
          </section>
        </div>
      </div>
    </div>
  );
};
