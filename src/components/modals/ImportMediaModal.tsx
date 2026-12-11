import React, { useState } from 'react';
import { Upload, X, AlertTriangle } from 'lucide-react';
import { Asset } from '../../types/animation';
import { useI18n } from '../../i18n/LanguageContext';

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
  const { t } = useI18n();
  const [assetName, setAssetName] = useState('');
  const [assetCategory, setAssetCategory] = useState<'Characters' | 'Backgrounds' | 'Props' | 'Audio'>('Props');
  const [assetIcon, setAssetIcon] = useState('💎');
  const [uploadError, setUploadError] = useState<string | null>(null);

  const handleCreateCustomAsset = () => {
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
    setUploadError(null);

    if (file.name.endsWith('.json')) {
      const reader = new FileReader();
      reader.onload = (event) => {
        try {
          const parsed = JSON.parse(event.target?.result as string);
          onLoadProjectJson(parsed);
          onClose();
        } catch {
          setUploadError(t('invalidJsonAlert'));
        }
      };
      reader.readAsText(file);
    } else {
      const lower = file.name.toLowerCase();
      const isAudio = file.type.startsWith('audio') || lower.endsWith('.mp3') || lower.endsWith('.wav');
      const isVideo =
        file.type.startsWith('video') ||
        lower.endsWith('.mp4') ||
        lower.endsWith('.webm') ||
        lower.endsWith('.mov');
      const newAsset: Asset = {
        id: `asset-file-${Date.now()}`,
        name: file.name,
        type: isAudio ? 'audio' : isVideo ? 'video' : 'image',
        category: isAudio ? 'Audio' : 'Props',
        thumbnail: isAudio ? '🎵' : isVideo ? '🎬' : '🖼️',
        dataUrl: URL.createObjectURL(file),
        tags: ['uploaded', file.type || (isVideo ? 'video' : isAudio ? 'audio' : 'image')],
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
            <Upload className="w-4 h-4 text-[#89A2CE]" />
            <span>{t('importModalTitle')}</span>
          </div>
          <button onClick={onClose} className="p-1 rounded text-zinc-400 hover:text-white">
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 flex flex-col gap-4">
          {uploadError && (
            <div role="alert" className="p-2.5 rounded-lg bg-red-950/40 border border-red-500/40 flex items-center gap-2 text-red-200 text-xs">
              <AlertTriangle className="w-4 h-4 text-red-400 shrink-0" />
              <span>{uploadError}</span>
            </div>
          )}

          {/* File Dropzone */}
          <label className="border-2 border-dashed border-[#2d3145] hover:border-[#89A2CE] rounded-xl p-6 flex flex-col items-center justify-center gap-2 cursor-pointer bg-[#101118] transition-colors group">
            <Upload className="w-8 h-8 text-zinc-500 group-hover:text-[#89A2CE] transition-colors" />
            <div className="font-semibold text-zinc-200 text-xs">{t('dropzoneTitle')}</div>
            <div className="text-[10px] text-zinc-500">{t('dropzoneMediaHint')}</div>
            <input
              type="file"
              onChange={handleFileUpload}
              accept=".svg,.png,.jpg,.jpeg,.json,.mp3,.wav,.mp4,.webm,.mov"
              className="hidden"
            />
          </label>

          <div className="flex items-center gap-2">
            <div className="h-px bg-[#262939] flex-1"></div>
            <span className="text-[10px] text-zinc-500 uppercase font-mono">{t('orCreateAsset')}</span>
            <div className="h-px bg-[#262939] flex-1"></div>
          </div>

          {/* Quick Create Asset Form */}
          <div className="flex flex-col gap-2.5">
            <div>
              <label className="text-[11px] text-zinc-400 font-medium block mb-1">{t('assetNameLabel')}</label>
              <input
                type="text"
                placeholder={t('assetNamePlaceholder')}
                value={assetName}
                onChange={(e) => setAssetName(e.target.value)}
                className="w-full bg-[#181a25] border border-[#272a3b] rounded p-2 outline-none text-zinc-200 text-xs focus:border-[#89A2CE]"
              />
            </div>

            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="text-[11px] text-zinc-400 font-medium block mb-1">{t('categoryLabel')}</label>
                <select
                  value={assetCategory}
                  onChange={(e) => setAssetCategory(e.target.value as any)}
                  className="w-full bg-[#181a25] border border-[#272a3b] rounded p-2 outline-none text-zinc-200 text-xs"
                >
                  <option value="Props">{t('catProps')}</option>
                  <option value="Characters">{t('catCharacters')}</option>
                  <option value="Backgrounds">{t('catBackgrounds')}</option>
                  <option value="Audio">{t('catAudio')}</option>
                </select>
              </div>

              <div>
                <label className="text-[11px] text-zinc-400 font-medium block mb-1">{t('emojiIconLabel')}</label>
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
            {t('cancel')}
          </button>
          <button
            onClick={handleCreateCustomAsset}
            disabled={!assetName.trim()}
            className="px-4 py-1.5 rounded bg-[#4B6B9B] hover:bg-[#5A7CAD] text-white font-bold disabled:opacity-40"
          >
            {t('addToLibrary')}
          </button>
        </div>
      </div>
    </div>
  );
};
