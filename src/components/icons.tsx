type P = { size?: number };
const base = (size: number) => ({
  width: size, height: size, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor',
  strokeWidth: 1.8, strokeLinecap: 'round' as const, strokeLinejoin: 'round' as const, 'aria-hidden': true,
});

export const IconHome = ({ size = 22 }: P) => <svg {...base(size)}><path d="M3 10.5 12 3l9 7.5V21H3z" /><path d="M9 21v-6h6v6" /></svg>;
export const IconDoc = ({ size = 22 }: P) => <svg {...base(size)}><path d="M14 3H6a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V9z" /><path d="M14 3v6h6M8 13h8M8 17h5" /></svg>;
export const IconSettings = ({ size = 22 }: P) => <svg {...base(size)}><circle cx="12" cy="12" r="3" /><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z" /></svg>;
export const IconBack = ({ size = 20 }: P) => <svg {...base(size)} strokeWidth={2}><path d="M15 18l-6-6 6-6" /></svg>;
export const IconPlus = ({ size = 20 }: P) => <svg {...base(size)} strokeWidth={2}><path d="M12 5v14M5 12h14" /></svg>;
export const IconUp = ({ size = 18 }: P) => <svg {...base(size)} strokeWidth={2}><path d="M18 15l-6-6-6 6" /></svg>;
export const IconDown = ({ size = 18 }: P) => <svg {...base(size)} strokeWidth={2}><path d="M6 9l6 6 6-6" /></svg>;
export const IconTrash = ({ size = 18 }: P) => <svg {...base(size)} strokeWidth={2}><path d="M3 6h18M8 6V4h8v2M6 6l1 14h10l1-14" /></svg>;
export const IconLogo = ({ size = 34 }: P) => (
  <svg width={size} height={size} viewBox="0 0 64 64" aria-hidden="true">
    <rect width="64" height="64" rx="14" fill="#b04a1c" />
    <path d="M19 14h19l9 9v27H19z" fill="#fff" />
    <path d="M38 14v9h9" fill="#f3d3c2" />
    <path d="M24 29h16M24 35h12" stroke="#b04a1c" strokeWidth="3" strokeLinecap="round" />
    <path d="M24 45c3-4 5 1 8-2s4-3 6 0" stroke="#13232f" strokeWidth="2.6" fill="none" strokeLinecap="round" />
  </svg>
);
