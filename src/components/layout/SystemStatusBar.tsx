import React from 'react';
import {
  Activity,
  Cpu,
  Maximize2,
  Minimize2,
  Network,
  ShieldAlert,
  WifiOff,
} from 'lucide-react';
import { ToolType, WorkspacePreset } from '../../types/animation';
import { useI18n } from '../../i18n/LanguageContext';
import { useSystemStatus } from '../../context/SystemStatusContext';
import { usePWAInstall } from '../../hooks/usePWAInstall';

interface SystemStatusBarProps {
  activeWorkspace: WorkspacePreset;
  activeTool: ToolType;
  canvasWidth: number;
  canvasHeight: number;
  fps: number;
  currentFrame: number;
  totalFrames: number;
  lastSavedText: string;
  isFullscreen: boolean;
  onToggleFullscreen: () => void;
  onOpenInfraModule: (mod: 'arch-graph' | 'alerts' | 'health') => void;
}

export const SystemStatusBar: React.FC<SystemStatusBarProps> = ({
  activeWorkspace,
  activeTool,
  canvasWidth,
  canvasHeight,
  fps,
  currentFrame,
  totalFrames,
  lastSavedText,
  isFullscreen,
  onToggleFullscreen,
  onOpenInfraModule,
}) => {
  const { t, lang } = useI18n();
  const { isOnline, serverReachable, overallHealth, unreadCount } = useSystemStatus();
  const { isInstalled } = usePWAInstall();

  const healthLabel = !isOnline
    ? lang === 'fa'
      ? 'آفلاین'
      : 'OFFLINE'
    : !serverReachable
    ? lang === 'fa'
      ? 'سرور قطع'
      : 'DISCONNECTED'
    : overallHealth.toUpperCase();

  const healthTone =
    !isOnline || !serverReachable || overallHealth === 'unavailable'
      ? 'text-[#CF7A83]'
      : overallHealth === 'degraded'
      ? 'text-[#C9AD7D]'
      : 'text-[#85AFA1]';

  return (
    <footer className="h-6 bg-[#1C1F25] border-t border-[#353C46] px-3 flex items-center justify-between gap-4 text-[11px] text-[#9099A6] select-none shrink-0 z-30">
      {/* Left System Mode & Architecture Quick Jump */}
      <div className="flex items-center gap-3 min-w-0">
        <button
          type="button"
          onClick={() => onOpenInfraModule('arch-graph')}
          className="flex items-center gap-1.5 text-[#89A2CE] hover:text-[#D5DAE2] transition-colors whitespace-nowrap"
          title={t('infraTabArchGraph')}
        >
          <Network className="w-3 h-3" />
          <span className="font-semibold">KINETIX ENGINE</span>
          <span className="text-[#5C6472]">·</span>
          <span className="font-mono uppercase text-[10px] text-[#D5DAE2]">{activeWorkspace}</span>
        </button>

        <span className="hidden sm:inline text-[#353C46]">|</span>

        <span className="hidden sm:inline font-mono tabular-nums text-[#9099A6]" dir="ltr">
          {canvasWidth}×{canvasHeight} · {fps} FPS
        </span>

        <span className="hidden md:inline text-[#353C46]">|</span>

        <span className="hidden md:inline font-mono tabular-nums text-[#D5DAE2]" dir="ltr">
          F {String(currentFrame).padStart(4, '0')} / {String(totalFrames).padStart(4, '0')}
        </span>

        <span className="hidden lg:inline text-[#353C46]">|</span>

        <span className="hidden lg:inline font-mono text-[10px] uppercase text-[#9099A6]">
          TOOL: {activeTool}
        </span>
      </div>

      {/* Right Runtime Sync, Health, Alerts & Fullscreen Window Toggle */}
      <div className="flex items-center gap-3 shrink-0">
        <span className="hidden xl:inline font-mono text-[10px] text-[#8E97A6] truncate max-w-[180px]">
          {lastSavedText}
        </span>

        {unreadCount > 0 && (
          <button
            type="button"
            onClick={() => onOpenInfraModule('alerts')}
            className="flex items-center gap-1 text-[#CF7A83] hover:text-white font-mono tabular-nums transition-colors"
            title={t('infraTabAlerts')}
          >
            <ShieldAlert className="w-3 h-3" />
            <span>{unreadCount}</span>
          </button>
        )}

        <button
          type="button"
          onClick={() => onOpenInfraModule('health')}
          className={`flex items-center gap-1 font-mono text-[10px] font-semibold hover:opacity-85 transition-opacity ${healthTone}`}
          title={t('infraTabHealth')}
        >
          {!isOnline ? <WifiOff className="w-3 h-3" /> : <Activity className="w-3 h-3" />}
          <span>{healthLabel}</span>
        </button>

        <span className="hidden sm:inline-flex items-center gap-1 font-mono text-[10px] text-[#8E97A6]">
          <Cpu className="w-3 h-3 text-[#89A2CE]" />
          <span>{isInstalled ? t('installedDesktopMode') : t('statusBarDesktopMode')}</span>
        </span>

        <button
          type="button"
          onClick={onToggleFullscreen}
          title={t('statusBarFullscreen')}
          className="p-0.5 rounded hover:bg-[#292E36] text-[#9099A6] hover:text-[#D5DAE2] transition-colors"
        >
          {isFullscreen ? <Minimize2 className="w-3 h-3" /> : <Maximize2 className="w-3 h-3" />}
        </button>
      </div>
    </footer>
  );
};
