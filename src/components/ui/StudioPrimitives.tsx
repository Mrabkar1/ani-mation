import React, { useEffect } from 'react';
import { AlertTriangle, CheckCircle2, Info, X } from 'lucide-react';

export interface PageShellProps {
  children: React.ReactNode;
  maxWidthClass?: string;
  className?: string;
}

export const PageShell: React.FC<PageShellProps> = ({
  children,
  maxWidthClass = 'max-w-7xl',
  className = '',
}) => (
  <div className="flex-1 h-full overflow-y-auto overflow-x-hidden bg-[#202329] text-[#D5DAE2]">
    <div className={`${maxWidthClass} mx-auto px-4 py-5 sm:px-6 sm:py-6 flex flex-col gap-6 ${className}`}>
      {children}
    </div>
  </div>
);

export interface PageHeaderProps {
  title: string;
  subtitle?: string;
  icon?: React.ReactNode;
  actions?: React.ReactNode;
  badge?: React.ReactNode;
}

export const PageHeader: React.FC<PageHeaderProps> = ({
  title,
  subtitle,
  icon,
  actions,
  badge,
}) => (
  <header className="flex flex-col md:flex-row md:items-center justify-between gap-4 pb-4 border-b border-[#353C46]">
    <div className="flex items-start gap-3 min-w-0">
      {icon && (
        <div className="w-9 h-9 rounded-lg bg-[#292E36] border border-[#353C46] flex items-center justify-center shrink-0 text-[#89A2CE]">
          {icon}
        </div>
      )}
      <div className="min-w-0">
        <div className="flex items-center gap-2.5 flex-wrap">
          <h1 className="text-lg sm:text-xl font-bold text-[#E4E8EE] tracking-tight truncate">
            {title}
          </h1>
          {badge}
        </div>
        {subtitle && (
          <p className="text-xs text-[#8E97A6] mt-1 leading-relaxed max-w-3xl">
            {subtitle}
          </p>
        )}
      </div>
    </div>
    {actions && (
      <div className="flex items-center gap-2 flex-wrap shrink-0">
        {actions}
      </div>
    )}
  </header>
);

export interface StatItem {
  label: string;
  value: string | number;
  hint?: string;
  tone?: 'default' | 'blue' | 'green' | 'amber' | 'purple' | 'danger';
}

const STAT_TONE_CLASSES: Record<NonNullable<StatItem['tone']>, string> = {
  default: 'text-[#E4E8EE]',
  blue: 'text-[#89A2CE]',
  green: 'text-[#85AFA1]',
  amber: 'text-[#C9AD7D]',
  purple: 'text-[#B194BF]',
  danger: 'text-[#CF7A83]',
};

export const StatStrip: React.FC<{ items: StatItem[]; columnsClass?: string }> = ({
  items,
  columnsClass = 'grid-cols-2 lg:grid-cols-4',
}) => (
  <div className={`grid ${columnsClass} gap-3`}>
    {items.map((item, idx) => (
      <div
        key={`${item.label}-${idx}`}
        className="bg-[#292E36] border border-[#353C46] rounded-xl px-4 py-3.5 flex flex-col gap-1 min-w-0"
      >
        <span className="text-[11px] font-medium text-[#8E97A6] truncate">{item.label}</span>
        <span
          className={`text-lg sm:text-xl font-bold font-mono-numbers tracking-tight truncate ${
            STAT_TONE_CLASSES[item.tone || 'default']
          }`}
        >
          {item.value}
        </span>
        {item.hint && (
          <span className="text-[11px] text-[#8E97A6] truncate">{item.hint}</span>
        )}
      </div>
    ))}
  </div>
);

export interface StudioCardProps {
  title?: React.ReactNode;
  subtitle?: string;
  actions?: React.ReactNode;
  children: React.ReactNode;
  className?: string;
  bodyClassName?: string;
  noPadding?: boolean;
}

export const StudioCard: React.FC<StudioCardProps> = ({
  title,
  subtitle,
  actions,
  children,
  className = '',
  bodyClassName = '',
  noPadding = false,
}) => (
  <section
    className={`bg-[#292E36] border border-[#353C46] rounded-xl overflow-hidden flex flex-col ${className}`}
  >
    {(title || actions) && (
      <div className="px-4 py-3 bg-[#23272F] border-b border-[#353C46] flex flex-wrap items-center justify-between gap-2">
        <div className="min-w-0">
          {title && (
            <h2 className="text-xs sm:text-sm font-semibold text-[#E4E8EE] flex items-center gap-2 truncate">
              {title}
            </h2>
          )}
          {subtitle && <p className="text-[11px] text-[#8E97A6] mt-0.5">{subtitle}</p>}
        </div>
        {actions && <div className="flex items-center gap-2 shrink-0 flex-wrap">{actions}</div>}
      </div>
    )}
    <div className={`${noPadding ? '' : 'p-4 sm:p-5'} ${bodyClassName}`}>{children}</div>
  </section>
);

export interface StudioButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: 'primary' | 'secondary' | 'ghost' | 'success' | 'danger';
  size?: 'xs' | 'sm' | 'md';
}

export const StudioButton: React.FC<StudioButtonProps> = ({
  variant = 'secondary',
  size = 'sm',
  className = '',
  children,
  ...rest
}) => {
  const variantClasses: Record<NonNullable<StudioButtonProps['variant']>, string> = {
    primary: 'bg-[#4B6B9B] hover:bg-[#5A7CAD] border border-[#89A2CE]/35 text-[#F1F5FA]',
    secondary: 'bg-[#23272F] hover:bg-[#303640] border border-[#353C46] text-[#D5DAE2]',
    ghost: 'bg-transparent hover:bg-[#303640] border border-transparent text-[#9DA5B4] hover:text-[#E4E8EE]',
    success: 'bg-[#3B6D5F] hover:bg-[#467D6D] border border-[#85AFA1]/35 text-[#F1F5FA]',
    danger: 'bg-[#CF7A83]/15 hover:bg-[#CF7A83]/25 border border-[#CF7A83]/40 text-[#CF7A83]',
  };

  const sizeClasses: Record<NonNullable<StudioButtonProps['size']>, string> = {
    xs: 'px-2 py-1 text-[11px] rounded-md gap-1',
    sm: 'px-3 py-1.5 text-xs rounded-lg gap-1.5',
    md: 'px-4 py-2 text-xs rounded-lg gap-2',
  };

  return (
    <button
      {...rest}
      className={`inline-flex items-center justify-center font-semibold transition-colors whitespace-nowrap disabled:opacity-40 disabled:cursor-not-allowed ${variantClasses[variant]} ${sizeClasses[size]} ${className}`}
    >
      {children}
    </button>
  );
};

export interface SegmentedTabItem<T extends string = string> {
  id: T;
  label: string;
  icon?: React.ReactNode;
  badge?: string | number;
}

export function SegmentedTabs<T extends string>({
  items,
  activeId,
  onChange,
  className = '',
}: {
  items: SegmentedTabItem<T>[];
  activeId: T;
  onChange: (id: T) => void;
  className?: string;
}) {
  return (
    <div
      role="tablist"
      className={`flex items-center gap-1 bg-[#23272F] p-1 rounded-xl border border-[#353C46] overflow-x-auto no-scrollbar max-w-full ${className}`}
    >
      {items.map((item) => {
        const active = item.id === activeId;
        return (
          <button
            key={item.id}
            role="tab"
            aria-selected={active}
            type="button"
            onClick={() => onChange(item.id)}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
              active
                ? 'bg-[#4B6B9B] text-[#F1F5FA]'
                : 'text-[#9DA5B4] hover:text-[#E4E8EE] hover:bg-[#292E36]'
            }`}
          >
            {item.icon}
            <span>{item.label}</span>
            {item.badge !== undefined && (
              <span
                className={`px-1.5 py-0.5 rounded text-[10px] font-mono-numbers ${
                  active ? 'bg-black/20 text-[#F1F5FA]' : 'bg-[#292E36] text-[#8E97A6]'
                }`}
              >
                {item.badge}
              </span>
            )}
          </button>
        );
      })}
    </div>
  );
}

export const StatusBanner: React.FC<{
  tone: 'info' | 'success' | 'warning' | 'error';
  message: React.ReactNode;
  onDismiss?: () => void;
  action?: React.ReactNode;
}> = ({ tone, message, onDismiss, action }) => {
  const styles = {
    info: 'bg-[#4B6B9B]/15 border-[#89A2CE]/40 text-[#D5DAE2]',
    success: 'bg-[#3B6D5F]/20 border-[#85AFA1]/40 text-[#D5DAE2]',
    warning: 'bg-[#C9AD7D]/15 border-[#C9AD7D]/45 text-[#E4E8EE]',
    error: 'bg-[#CF7A83]/15 border-[#CF7A83]/45 text-[#E4E8EE]',
  }[tone];

  const IconComp = {
    info: <Info className="w-4 h-4 text-[#89A2CE] shrink-0" />,
    success: <CheckCircle2 className="w-4 h-4 text-[#85AFA1] shrink-0" />,
    warning: <AlertTriangle className="w-4 h-4 text-[#C9AD7D] shrink-0" />,
    error: <AlertTriangle className="w-4 h-4 text-[#CF7A83] shrink-0" />,
  }[tone];

  return (
    <div
      role={tone === 'error' || tone === 'warning' ? 'alert' : 'status'}
      className={`rounded-xl border px-3.5 py-2.5 flex items-center justify-between gap-3 text-xs ${styles}`}
    >
      <div className="flex items-center gap-2.5 min-w-0">
        {IconComp}
        <span className="leading-snug">{message}</span>
      </div>
      <div className="flex items-center gap-2 shrink-0">
        {action}
        {onDismiss && (
          <button
            type="button"
            onClick={onDismiss}
            className="p-1 rounded-md text-[#8E97A6] hover:text-[#E4E8EE] hover:bg-white/5 transition-colors"
            aria-label="Dismiss"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        )}
      </div>
    </div>
  );
};

export const EmptyState: React.FC<{
  icon: React.ReactNode;
  title: string;
  description?: string;
  action?: React.ReactNode;
  className?: string;
}> = ({ icon, title, description, action, className = '' }) => (
  <div
    className={`bg-[#23272F] border border-dashed border-[#353C46] rounded-xl p-8 flex flex-col items-center justify-center text-center gap-2.5 ${className}`}
  >
    <div className="w-10 h-10 rounded-xl bg-[#292E36] border border-[#353C46] flex items-center justify-center text-[#89A2CE]">
      {icon}
    </div>
    <h3 className="text-sm font-semibold text-[#E4E8EE]">{title}</h3>
    {description && <p className="text-xs text-[#8E97A6] max-w-md leading-relaxed">{description}</p>}
    {action && <div className="mt-2">{action}</div>}
  </div>
);

export const StudioModal: React.FC<{
  title: string;
  subtitle?: string;
  icon?: React.ReactNode;
  onClose: () => void;
  footer?: React.ReactNode;
  maxWidthClass?: string;
  children: React.ReactNode;
}> = ({
  title,
  subtitle,
  icon,
  onClose,
  footer,
  maxWidthClass = 'max-w-xl',
  children,
}) => {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  return (
    <div
      className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-3 sm:p-4"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        className={`bg-[#292E36] border border-[#353C46] rounded-xl w-full ${maxWidthClass} shadow-2xl overflow-hidden flex flex-col text-xs text-[#D5DAE2] max-h-[90vh]`}
      >
        <div className="min-h-12 px-4 sm:px-5 py-2.5 bg-[#23272F] border-b border-[#353C46] flex items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            {icon && <span className="text-[#89A2CE] shrink-0">{icon}</span>}
            <div className="min-w-0">
              <h2 className="font-bold text-[#E4E8EE] text-sm truncate">{title}</h2>
              {subtitle && <p className="text-[11px] text-[#8E97A6] truncate">{subtitle}</p>}
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-[#8E97A6] hover:text-[#E4E8EE] hover:bg-[#303640] transition-colors shrink-0"
            aria-label="Close"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-4 sm:p-5 overflow-y-auto flex-1">{children}</div>

        {footer && (
          <div className="px-4 sm:px-5 py-3 bg-[#23272F] border-t border-[#353C46] flex flex-wrap items-center justify-between gap-3 shrink-0">
            {footer}
          </div>
        )}
      </div>
    </div>
  );
};
