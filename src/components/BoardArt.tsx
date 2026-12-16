import { SIZE } from '../game/engine.ts';

const SQ = 100;
const FRAME = 44;
const FULL = SIZE * SQ;

export const FRAME_FRACTION = FRAME / (FULL + 2 * FRAME);

function squaresPath(parity: 0 | 1): string {
  let d = '';
  for (let r = 0; r < SIZE; r++) {
    for (let c = 0; c < SIZE; c++) {
      if ((r + c) % 2 === parity) d += `M${c * SQ} ${r * SQ}h${SQ}v${SQ}h-${SQ}Z`;
    }
  }
  return d;
}

const FILES = 'abcdef';

/** The static wooden board: a walnut frame around an inlay of two woods with crossed grain. */
export function BoardArt() {
  const light = squaresPath(0);
  const dark = squaresPath(1);
  return (
    <svg
      class="board-art"
      viewBox={`${-FRAME} ${-FRAME} ${FULL + 2 * FRAME} ${FULL + 2 * FRAME}`}
      aria-hidden="true"
    >
      <defs>
        <filter id="grain-h" x="0" y="0" width="100%" height="100%">
          <feTurbulence type="fractalNoise" baseFrequency="0.004 0.11" numOctaves="4" seed="4" />
          <feColorMatrix values="0 0 0 0 0.22  0 0 0 0 0.11  0 0 0 0 0.03  1.7 0 0 0 -0.62" />
        </filter>
        <filter id="grain-v" x="0" y="0" width="100%" height="100%">
          <feTurbulence type="fractalNoise" baseFrequency="0.11 0.004" numOctaves="4" seed="9" />
          <feColorMatrix values="0 0 0 0 0.14  0 0 0 0 0.06  0 0 0 0 0.01  2.6 0 0 0 -0.95" />
        </filter>
        <filter id="grain-frame" x="0" y="0" width="100%" height="100%">
          <feTurbulence type="fractalNoise" baseFrequency="0.006 0.07" numOctaves="3" seed="2" />
          <feColorMatrix values="0 0 0 0 0.05  0 0 0 0 0.02  0 0 0 0 0  1.8 0 0 0 -0.55" />
        </filter>
        <clipPath id="clip-light">
          <path d={light} />
        </clipPath>
        <clipPath id="clip-dark">
          <path d={dark} />
        </clipPath>
        <linearGradient id="frame-sheen" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stop-color="#fff" stop-opacity="0.12" />
          <stop offset="0.5" stop-color="#fff" stop-opacity="0" />
          <stop offset="1" stop-color="#000" stop-opacity="0.25" />
        </linearGradient>
        <radialGradient id="board-light" cx="0.4" cy="0.35" r="0.8">
          <stop offset="0" stop-color="#fff3d6" stop-opacity="0.16" />
          <stop offset="1" stop-color="#000" stop-opacity="0.18" />
        </radialGradient>
      </defs>

      <rect
        x={-FRAME}
        y={-FRAME}
        width={FULL + 2 * FRAME}
        height={FULL + 2 * FRAME}
        rx="10"
        fill="#3d2414"
      />
      <rect
        x={-FRAME}
        y={-FRAME}
        width={FULL + 2 * FRAME}
        height={FULL + 2 * FRAME}
        rx="10"
        filter="url(#grain-frame)"
      />
      <rect
        x={-FRAME}
        y={-FRAME}
        width={FULL + 2 * FRAME}
        height={FULL + 2 * FRAME}
        rx="10"
        fill="url(#frame-sheen)"
      />

      <path d={light} fill="#cf9f5f" />
      <rect width={FULL} height={FULL} filter="url(#grain-h)" clip-path="url(#clip-light)" />
      <path d={dark} fill="#8b5a30" />
      <rect width={FULL} height={FULL} filter="url(#grain-v)" clip-path="url(#clip-dark)" />
      <rect width={FULL} height={FULL} fill="url(#board-light)" />

      <rect
        x="-5"
        y="-5"
        width={FULL + 10}
        height={FULL + 10}
        fill="none"
        stroke="#d8b47a"
        stroke-opacity="0.55"
        stroke-width="2"
      />
      <rect
        x="-1"
        y="-1"
        width={FULL + 2}
        height={FULL + 2}
        fill="none"
        stroke="#1c0f07"
        stroke-width="2.5"
      />

      <g class="coords" fill="#e9cf9f" fill-opacity="0.6" font-size="24" text-anchor="middle">
        {Array.from({ length: SIZE }, (_, i) => (
          <g key={i}>
            <text x={i * SQ + SQ / 2} y={FULL + FRAME * 0.68}>
              {FILES[i]}
            </text>
            <text x={-FRAME / 2} y={i * SQ + SQ / 2 + 7}>
              {SIZE - i}
            </text>
          </g>
        ))}
      </g>
    </svg>
  );
}
