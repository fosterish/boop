import type { Player } from '../game/engine.ts';

export type Wood = 'light' | 'dark';

export const woodOf = (p: Player): Wood => (p === 0 ? 'light' : 'dark');

const PALETTE: Record<Wood, { edge: string; mid: string; hi: string; outline: string }> = {
  light: { edge: '#a5773f', mid: '#e6c48a', hi: '#fbeccc', outline: '#5e3d1a' },
  dark: { edge: '#170c06', mid: '#4a2b18', hi: '#82573a', outline: '#0c0603' },
};

export function outline(wood: Wood): string {
  return PALETTE[wood].outline;
}

/** Shared gradients and patterns referenced by every piece; rendered once per page. */
export function WoodDefs() {
  return (
    <svg width="0" height="0" style={{ position: 'absolute' }} aria-hidden="true">
      <defs>
        {(['light', 'dark'] as const).map((w) => {
          const c = PALETTE[w];
          return (
            <g key={w}>
              <linearGradient id={`${w}-side`} x1="0" x2="1" y1="0" y2="0">
                <stop offset="0" stop-color={c.edge} />
                <stop offset="0.28" stop-color={c.hi} />
                <stop offset="0.55" stop-color={c.mid} />
                <stop offset="1" stop-color={c.edge} />
              </linearGradient>
              <linearGradient id={`${w}-top`} x1="0" x2="0.4" y1="0" y2="1">
                <stop offset="0" stop-color={c.hi} />
                <stop offset="1" stop-color={c.mid} />
              </linearGradient>
              <radialGradient id={`${w}-head`} cx="0.36" cy="0.3" r="0.8">
                <stop offset="0" stop-color={c.hi} />
                <stop offset="0.45" stop-color={c.mid} />
                <stop offset="1" stop-color={c.edge} />
              </radialGradient>
            </g>
          );
        })}
        <pattern id="turned-rings" width="100" height="5.5" patternUnits="userSpaceOnUse">
          <path
            d="M0 3 Q25 1.6 50 3 T100 3"
            fill="none"
            stroke="rgba(40,20,5,0.16)"
            stroke-width="0.55"
          />
        </pattern>
        <filter id="piece-shadow" x="-20%" y="-50%" width="140%" height="200%">
          <feGaussianBlur stdDeviation="2.2" />
        </filter>
      </defs>
    </svg>
  );
}
