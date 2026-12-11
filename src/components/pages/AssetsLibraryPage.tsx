import React, { useState } from 'react';
import {
  FolderOpen,
  Search,
  Upload,
  Plus,
  Tag,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { Asset, AudioTrack } from '../../types/animation';
import { useI18n } from '../../i18n/LanguageContext';
import {
  EmptyState,
  PageHeader,
  PageShell,
  StatusBanner,
  StudioButton,
  StudioCard,
} from '../ui/StudioPrimitives';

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
    <PageShell className="select-none">
      <PageHeader
        title={t('pageAssetsTitle')}
        subtitle={t('pageAssetsDesc')}
        icon={<FolderOpen className="w-4 h-4 text-[#85AFA1]" />}
        badge={
          <span className="text-[11px] font-mono-numbers text-[#8E97A6]">
            {assets.length}
          </span>
        }
      />

      {addedFeedback && (
        <StatusBanner
          tone="success"
          message={`${addedFeedback} · ${t('clickToAddScene')}`}
          onDismiss={() => setAddedFeedback(null)}
        />
      )}

      {uploadError && (
        <StatusBanner
          tone="error"
          message={uploadError}
          onDismiss={() => setUploadError(null)}
        />
      )}

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6 items-start">
        {/* Left Column: Upload & Create Asset + Scene Audio Tracks */}
        <div className="flex flex-col gap-5">
          <StudioCard title={t('importUploadTitle')}>
            <label className="border border-dashed border-[#353C46] hover:border-[#89A2CE] rounded-xl p-5 flex flex-col items-center justify-center gap-1.5 cursor-pointer bg-[#23272F] transition-colors text-center">
              <Upload className="w-6 h-6 text-[#8E97A6]" />
              <span className="text-xs font-medium text-[#E4E8EE]">{t('dropzoneTitle')}</span>
              <span className="text-[11px] text-[#8E97A6]">{t('dropzoneSub')}</span>
              <input
                type="file"
                onChange={handleFileUpload}
                accept=".svg,.png,.jpg,.jpeg,.json,.mp3,.wav,.webm,.mp4"
                className="hidden"
              />
            </label>
          </StudioCard>

          <StudioCard title={t('createCustomAssetTitle')}>
            <div className="flex flex-col gap-3">
              <div>
                <label className="text-[11px] text-[#9DA5B4] block mb-1">{t('assetNameLabel')}</label>
                <input
                  type="text"
                  placeholder={t('assetNamePlaceholder')}
                  value={assetName}
                  onChange={(e) => setAssetName(e.target.value)}
                  className="w-full bg-[#23272F] border border-[#353C46] rounded-lg px-2.5 py-2 text-xs text-[#E4E8EE] placeholder:text-[#8E97A6] outline-none focus:border-[#89A2CE]"
                />
              </div>

              <div className="grid grid-cols-2 gap-2.5">
                <div>
                  <label className="text-[11px] text-[#9DA5B4] block mb-1">{t('categoryLabel')}</label>
                  <select
                    value={assetCategory}
                    onChange={(e) => setAssetCategory(e.target.value as any)}
                    className="w-full bg-[#23272F] border border-[#353C46] rounded-lg px-2 py-2 text-xs text-[#E4E8EE] outline-none focus:border-[#89A2CE]"
                  >
                    <option value="Props">{t('catProps')}</option>
                    <option value="Characters">{t('catCharacters')}</option>
                    <option value="Backgrounds">{t('catBackgrounds')}</option>
                    <option value="Audio">{t('catAudio')}</option>
                  </select>
                </div>

                <div>
                  <label className="text-[11px] text-[#9DA5B4] block mb-1">{t('emojiIconLabel')}</label>
                  <input
                    type="text"
                    value={assetIcon}
                    onChange={(e) => setAssetIcon(e.target.value)}
                    className="w-full bg-[#23272F] border border-[#353C46] rounded-lg px-2 py-2 text-xs text-[#E4E8EE] text-center outline-none focus:border-[#89A2CE]"
                  />
                </div>
              </div>

              <StudioButton
                variant="primary"
                size="md"
                onClick={handleCreateCustomAsset}
                disabled={!assetName.trim()}
                className="mt-1 w-full"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>{t('addToLibrary')}</span>
              </StudioButton>
            </div>
          </StudioCard>

          <StudioCard title={t('audioTracksOverview')}>
            {audioTracks.length === 0 ? (
              <p className="text-[11px] text-[#8E97A6]">{t('none')}</p>
            ) : (
              <div className="divide-y divide-[#353C46]">
                {audioTracks.map((tr) => (
                  <div key={tr.id} className="py-2 flex items-center justify-between gap-2 text-xs">
                    <div className="flex items-center gap-2 min-w-0">
                      {tr.muted ? (
                        <VolumeX className="w-3.5 h-3.5 text-[#8E97A6] shrink-0" />
                      ) : (
                        <Volume2 className="w-3.5 h-3.5 text-[#85AFA1] shrink-0" />
                      )}
                      <span className="truncate text-[#D5DAE2]">{tr.name}</span>
                    </div>
                    <span className="font-mono-numbers text-[11px] text-[#8E97A6] shrink-0" dir="ltr">
                      {tr.durationFrames}f · {Math.round(tr.volume * 100)}%
                    </span>
                  </div>
                ))}
              </div>
            )}
          </StudioCard>
        </div>

        {/* Right 2 Columns: Searchable Asset Catalog */}
        <StudioCard className="lg:col-span-2" noPadding>
          {/* Search & Filter Toolbar */}
          <div className="p-3.5 border-b border-[#353C46] bg-[#23272F] flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2 px-2.5 py-1.5 bg-[#202329] border border-[#353C46] rounded-lg flex-1 min-w-[180px] focus-within:border-[#89A2CE]">
              <Search className="w-3.5 h-3.5 text-[#8E97A6] shrink-0" />
              <input
                type="text"
                placeholder={t('searchAssetsPlaceholder')}
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                className="w-full bg-transparent text-xs text-[#E4E8EE] placeholder:text-[#8E97A6] outline-none"
              />
            </div>

            <div className="flex items-center gap-1 bg-[#202329] p-1 rounded-lg border border-[#353C46] overflow-x-auto no-scrollbar max-w-full">
              {categories.map((cat) => (
                <button
                  key={cat.id}
                  onClick={() => setSelectedCategory(cat.id)}
                  className={`px-2.5 py-1 rounded-md text-[11px] font-medium whitespace-nowrap shrink-0 transition-colors ${
                    selectedCategory === cat.id
                      ? 'bg-[#4B6B9B] text-[#F1F5FA]'
                      : 'text-[#9DA5B4] hover:text-[#E4E8EE] hover:bg-[#292E36]'
                  }`}
                >
                  {cat.label}
                </button>
              ))}
            </div>
          </div>

          {/* Asset Cards Grid */}
          {filteredAssets.length === 0 ? (
            <div className="p-6">
              <EmptyState
                icon={<FolderOpen className="w-5 h-5" />}
                title={t('noAssetsMatch')}
                action={
                  <StudioButton
                    variant="secondary"
                    onClick={() => {
                      setSearchQuery('');
                      setSelectedCategory('All');
                    }}
                  >
                    {t('resetFilters')}
                  </StudioButton>
                }
              />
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
                  className="bg-[#23272F] border border-[#353C46] hover:border-[#89A2CE]/65 hover:bg-[#303640] rounded-xl p-3 text-start flex flex-col gap-2 transition-colors group"
                >
                  <div className="h-20 w-full bg-[#202329] border border-[#353C46] rounded-lg flex items-center justify-center text-2xl">
                    {asset.thumbnail}
                  </div>
                  <div className="w-full min-w-0">
                    <div className="font-semibold text-xs text-[#E4E8EE] truncate group-hover:text-[#89A2CE]">
                      {asset.name}
                    </div>
                    <div className="text-[11px] text-[#8E97A6] truncate mt-0.5">
                      {getCategoryLabel(asset.category)}
                    </div>
                  </div>
                  <div className="flex items-center gap-1 text-[10px] text-[#8E97A6] truncate w-full">
                    <Tag className="w-2.5 h-2.5 shrink-0" />
                    <span className="truncate">{asset.tags.slice(0, 2).join(', ')}</span>
                  </div>
                </button>
              ))}
            </div>
          )}
        </StudioCard>
      </div>
    </PageShell>
  );
};
