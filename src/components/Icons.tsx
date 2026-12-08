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
