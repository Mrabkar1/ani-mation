import { FrameRatePreset, ResolutionPresetId } from '../types/animation';

export interface ResolutionSpec {
  id: ResolutionPresetId;
  width: number;
  height: number;
  labelEn: string;
  labelFa: string;
  tierEn: string;
  tierFa: string;
}

export const RESOLUTION_PRESETS: ResolutionSpec[] = [
  {
    id: '360p',
    width: 640,
    height: 360,
    labelEn: '360p SD',
    labelFa: '360p (پایه / پیش‌نمایش سریع)',
    tierEn: 'Lightweight Draft',
    tierFa: 'حجم کم و پیش‌نمایش',
  },
  {
    id: '480p',
    width: 854,
    height: 480,
    labelEn: '480p FWVGA',
    labelFa: '480p (کیفیت استاندارد وب)',
    tierEn: 'Standard Web',
    tierFa: 'استاندارد وب',
  },
  {
    id: '720p',
    width: 1280,
    height: 720,
    labelEn: '720p HD',
    labelFa: '720p HD (کیفیت معمولی)',
    tierEn: 'HD Ready',
    tierFa: 'اچ‌دی',
  },
  {
    id: '1080p',
    width: 1920,
    height: 1080,
    labelEn: '1080p Full HD',
    labelFa: '1080p Full HD (کیفیت خوب)',
    tierEn: 'Full HD Master',
    tierFa: 'فول اچ‌دی',
  },
  {
    id: '1440p',
    width: 2560,
    height: 1440,
    labelEn: '1440p 2K QHD',
    labelFa: '1440p 2K (جزئیات بالا)',
    tierEn: 'Quad HD',
    tierFa: 'کیو اچ‌دی',
  },
  {
    id: '4K',
    width: 3840,
    height: 2160,
    labelEn: '4K Cinema UHD',
    labelFa: '4K UHD (جزئیات بالا و سینمایی)',
    tierEn: 'Ultra HD',
    tierFa: 'اولترا اچ‌دی',
  },
  {
    id: 'Square',
    width: 1080,
    height: 1080,
    labelEn: '1:1 Square',
    labelFa: 'مربعی ۱:۱ (شبکه‌های اجتماعی)',
    tierEn: 'Social Post',
    tierFa: 'پست اجتماعی',
  },
  {
    id: 'Story',
    width: 1080,
    height: 1920,
    labelEn: '9:16 Vertical',
    labelFa: 'عمودی ۹:۱۶ (ریلز و استوری)',
    tierEn: 'Vertical Reel',
    tierFa: 'ریلز عمودی',
  },
];

export const RESOLUTION_DIMS_MAP: Record<ResolutionPresetId, [number, number]> = {
  '360p': [640, 360],
  '480p': [854, 480],
  '720p': [1280, 720],
  '1080p': [1920, 1080],
  '1440p': [2560, 1440],
  '4K': [3840, 2160],
  Square: [1080, 1080],
  Story: [1080, 1920],
};

export interface FrameRateSpec {
  value: FrameRatePreset;
  labelEn: string;
  labelFa: string;
}

export const FRAME_RATE_OPTIONS: FrameRateSpec[] = [
  { value: 24, labelEn: '24 fps (Cinematic Film)', labelFa: '۲۴ فریم (ظاهر سینمایی)' },
  { value: 30, labelEn: '30 fps (Standard Smooth)', labelFa: '۳۰ فریم (استاندارد روان)' },
  { value: 48, labelEn: '48 fps (High Frame Cinema)', labelFa: '۴۸ فریم (سینمای پرسرعت HFR)' },
  { value: 60, labelEn: '60 fps (Ultra-Smooth Motion)', labelFa: '۶۰ فریم (حرکت بسیار روان)' },
  { value: 90, labelEn: '90 fps (High-Speed Action)', labelFa: '۹۰ فریم (اکشن و VR روان)' },
  { value: 120, labelEn: '120 fps (Slow-Motion Ready)', labelFa: '۱۲۰ فریم (مناسب اسلوموشن)' },
];

export interface ComboQualityPreset {
  id: string;
  resolution: ResolutionPresetId;
  fps: FrameRatePreset;
  title: string;
  descEn: string;
  descFa: string;
}

export const COMBO_QUALITY_PRESETS: ComboQualityPreset[] = [
  {
    id: '720p-30',
    resolution: '720p',
    fps: 30,
    title: '720p · 30fps',
    descEn: 'Standard quality',
    descFa: 'کیفیت معمولی',
  },
  {
    id: '1080p-24',
    resolution: '1080p',
    fps: 24,
    title: '1080p · 24fps',
    descEn: 'Cinematic look',
    descFa: 'ظاهر سینمایی',
  },
  {
    id: '1080p-30',
    resolution: '1080p',
    fps: 30,
    title: '1080p · 30fps',
    descEn: 'Good quality & smooth motion',
    descFa: 'کیفیت خوب و حرکت روان',
  },
  {
    id: '1080p-60',
    resolution: '1080p',
    fps: 60,
    title: '1080p · 60fps',
    descEn: 'Good quality & ultra-smooth motion',
    descFa: 'کیفیت خوب و حرکت بسیار روان',
  },
  {
    id: '4k-30',
    resolution: '4K',
    fps: 30,
    title: '4K · 30fps',
    descEn: 'High detail & standard motion',
    descFa: 'جزئیات بالا و حرکت معمولی',
  },
  {
    id: '4k-60',
    resolution: '4K',
    fps: 60,
    title: '4K · 60fps',
    descEn: 'High detail & ultra-smooth motion',
    descFa: 'جزئیات بالا و حرکت بسیار روان',
  },
  {
    id: '4k-120',
    resolution: '4K',
    fps: 120,
    title: '4K · 120fps',
    descEn: 'High detail & slow-motion ready',
    descFa: 'جزئیات بالا و مناسب اسلوموشن',
  },
];

export interface UseCaseProfile {
  id: string;
  titleEn: string;
  titleFa: string;
  specLabelEn: string;
  specLabelFa: string;
  resolution: ResolutionPresetId;
  fps: FrameRatePreset;
  variants?: { label: string; resolution: ResolutionPresetId; fps: FrameRatePreset }[];
}

export const USE_CASE_PROFILES: UseCaseProfile[] = [
  {
    id: 'cinema-film',
    titleEn: 'Cinema Film',
    titleFa: 'فیلم سینمایی',
    specLabelEn: '4K / 24fps',
    specLabelFa: '4K / 24fps',
    resolution: '4K',
    fps: 24,
  },
  {
    id: 'cinema-animation',
    titleEn: 'Cinema Animation',
    titleFa: 'انیمیشن سینمایی',
    specLabelEn: '1080p or 4K / 24fps',
    specLabelFa: '1080p یا 4K / 24fps',
    resolution: '1080p',
    fps: 24,
    variants: [
      { label: '1080p / 24', resolution: '1080p', fps: 24 },
      { label: '4K / 24', resolution: '4K', fps: 24 },
    ],
  },
  {
    id: 'youtube-video',
    titleEn: 'YouTube Videos',
    titleFa: 'ویدئوهای یوتیوب',
    specLabelEn: '1080p or 4K / 30–60fps',
    specLabelFa: '1080p یا 4K / 30 یا 60fps',
    resolution: '1080p',
    fps: 60,
    variants: [
      { label: '1080p / 30', resolution: '1080p', fps: 30 },
      { label: '1080p / 60', resolution: '1080p', fps: 60 },
      { label: '4K / 30', resolution: '4K', fps: 30 },
      { label: '4K / 60', resolution: '4K', fps: 60 },
    ],
  },
  {
    id: 'sports-action',
    titleEn: 'Sports & Action',
    titleFa: 'فیلم‌برداری ورزشی',
    specLabelEn: '4K / 60fps',
    specLabelFa: '4K / 60fps',
    resolution: '4K',
    fps: 60,
  },
  {
    id: 'slow-motion',
    titleEn: 'Slow Motion',
    titleFa: 'اسلوموشن (حرکت آهسته)',
    specLabelEn: '1080p / 120fps or higher',
    specLabelFa: '1080p / 120fps یا بالاتر',
    resolution: '1080p',
    fps: 120,
    variants: [
      { label: '1080p / 120', resolution: '1080p', fps: 120 },
      { label: '4K / 120', resolution: '4K', fps: 120 },
    ],
  },
];
