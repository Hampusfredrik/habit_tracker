// Icons copied from the design file (stroke SVGs, decorative).
const base = { fill: 'none', stroke: 'currentColor', strokeLinecap: 'round', strokeLinejoin: 'round', 'aria-hidden': true } as const;

export const PlusIcon = () => (
  <svg width="22" height="22" viewBox="0 0 24 24" strokeWidth="2.4" {...base}><path d="M12 5v14M5 12h14" /></svg>
);
export const RoutinesIcon = () => (
  <svg width="24" height="24" viewBox="0 0 24 24" strokeWidth="2" {...base}><rect x="3.5" y="3.5" width="17" height="17" rx="4" /><path d="M8 12.5l2.8 2.8L16.5 9" /></svg>
);
export const TrackersIcon = () => (
  <svg width="24" height="24" viewBox="0 0 24 24" strokeWidth="2" {...base}><path d="M3 12h4l3-7 4 14 3-7h4" /></svg>
);
export const OverviewIcon = () => (
  <svg width="24" height="24" viewBox="0 0 24 24" strokeWidth="2" {...base}><path d="M5 20V12M12 20V5M19 20v-9" /></svg>
);
export const SettingsIcon = () => (
  <svg width="24" height="24" viewBox="0 0 24 24" strokeWidth="2" {...base}><circle cx="12" cy="12" r="3" /><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z" /></svg>
);

export const CheckIcon = ({ size = 18, color = 'currentColor' }: { size?: number; color?: string }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" strokeWidth="3" {...base} stroke={color}><path d="M5 12.5l4.5 4.5L19 7.5" /></svg>
);
export const ClockIcon = () => (
  <svg width="13" height="13" viewBox="0 0 24 24" strokeWidth="2.2" {...base}><circle cx="12" cy="12" r="9" /><path d="M12 7v5l3 2" /></svg>
);
export const PencilIcon = () => (
  <svg width="16" height="16" viewBox="0 0 24 24" strokeWidth="2.2" {...base}><path d="M4 20h4L19 9l-4-4L4 16v4z" /><path d="M13.5 6.5l4 4" /></svg>
);
export const MinusIcon = () => (
  <svg width="16" height="16" viewBox="0 0 24 24" strokeWidth="2.4" {...base}><path d="M6 12h12" /></svg>
);
export const SmallPlusIcon = () => (
  <svg width="16" height="16" viewBox="0 0 24 24" strokeWidth="2.4" {...base}><path d="M12 6v12M6 12h12" /></svg>
);
export const ChevronDownIcon = ({ rotate = 0 }: { rotate?: number }) => (
  <svg width="16" height="16" viewBox="0 0 24 24" strokeWidth="2.4" {...base} style={{ transform: `rotate(${rotate}deg)`, transition: 'transform .15s' }}><path d="M6 9l6 6 6-6" /></svg>
);
export const TimerIcon = () => (
  <svg width="16" height="16" viewBox="0 0 24 24" strokeWidth="2.4" {...base}><circle cx="12" cy="13" r="8" /><path d="M12 9v4l2.5 2M9 2h6" /></svg>
);
export const StopIcon = () => (
  <svg width="14" height="14" viewBox="0 0 24 24" aria-hidden="true" fill="currentColor"><rect x="6" y="6" width="12" height="12" rx="2" /></svg>
);
export const ChevronRightIcon = () => (
  <svg width="18" height="18" viewBox="0 0 24 24" strokeWidth="2.4" {...base}><path d="M9 5l7 7-7 7" /></svg>
);
export const ChevronLeftIcon = () => (
  <svg width="20" height="20" viewBox="0 0 24 24" strokeWidth="2.4" {...base}><path d="M15 5l-7 7 7 7" /></svg>
);
export const CloseIcon = () => (
  <svg width="16" height="16" viewBox="0 0 24 24" strokeWidth="2.4" {...base}><path d="M6 6l12 12M18 6L6 18" /></svg>
);
export const SlidersIcon = () => (
  <svg width="16" height="16" viewBox="0 0 24 24" strokeWidth="2.2" {...base}><path d="M4 7h10M18 7h2M4 17h4M12 17h8" /><circle cx="16" cy="7" r="2" /><circle cx="10" cy="17" r="2" /></svg>
);
export const DownloadIcon = ({ size = 16 }: { size?: number }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" strokeWidth="2.2" {...base}><path d="M12 4v11M7 10l5 5 5-5M5 20h14" /></svg>
);
export const SharedIcon = ({ size = 15 }: { size?: number }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <circle cx="9" cy="8" r="3.5" />
    <path d="M2.5 20c0-3.6 2.9-6 6.5-6s6.5 2.4 6.5 6" />
    <path d="M16 4.7a3.5 3.5 0 0 1 0 6.6" />
    <path d="M18.5 14.4c1.9.8 3 2.9 3 5.6" />
  </svg>
);

export const HomeIcon = () => (
  <svg width="24" height="24" viewBox="0 0 24 24" strokeWidth="2" {...base}><rect x="3.5" y="3.5" width="7" height="8" rx="2" /><rect x="13.5" y="3.5" width="7" height="5" rx="2" /><rect x="13.5" y="11.5" width="7" height="9" rx="2" /><rect x="3.5" y="14.5" width="7" height="6" rx="2" /></svg>
);

export const MoreIcon = () => (
  <svg width="20" height="20" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><circle cx="5" cy="12" r="1.8" /><circle cx="12" cy="12" r="1.8" /><circle cx="19" cy="12" r="1.8" /></svg>
);

export const GripIcon = () => (
  <svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><circle cx="9" cy="6" r="1.6" /><circle cx="15" cy="6" r="1.6" /><circle cx="9" cy="12" r="1.6" /><circle cx="15" cy="12" r="1.6" /><circle cx="9" cy="18" r="1.6" /><circle cx="15" cy="18" r="1.6" /></svg>
);

export const TodoIcon = () => (
  <svg width="24" height="24" viewBox="0 0 24 24" strokeWidth="2" {...base}><path d="M10 6h10M10 12h10M10 18h10" /><path d="M3.5 6l1.5 1.5L7.5 4.5M3.5 12l1.5 1.5 2.5-3" /><circle cx="5.25" cy="18" r="1.5" /></svg>
);

export const BellIcon = () => (
  <svg width="14" height="14" viewBox="0 0 24 24" strokeWidth="2.2" {...base}><path d="M6 9a6 6 0 0 1 12 0c0 6 2.5 7.5 2.5 7.5h-17S6 15 6 9" /><path d="M10 20a2 2 0 0 0 4 0" /></svg>
);
