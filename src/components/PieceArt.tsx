import type { Kind } from '../game/engine.ts';
import { outline, type Wood } from './WoodDefs.tsx';

interface Props {
  kind: Kind;
  wood: Wood;
  class?: string;
}

/** A turned surface: gradient fill with faint lathe rings over it. */
function Turned({ d, wood, fill = 'side' }: { d: string; wood: Wood; fill?: 'side' | 'top' }) {
  return (
    <>
      <path d={d} fill={`url(#${wood}-${fill})`} />
      <path d={d} fill="url(#turned-rings)" stroke="none" />
    </>
  );
}

function Disc({
  cx,
  cy,
  rx,
  ry,
  wood,
}: {
  cx: number;
  cy: number;
  rx: number;
  ry: number;
  wood: Wood;
}) {
  return <ellipse cx={cx} cy={cy} rx={rx} ry={ry} fill={`url(#${wood}-top)`} />;
}

/** How far the ears lean out from upright, turning about the middle of the head. */
const EAR_TILT = 12;

/**
 * The left ear is drawn upright and tilted out; the right mirrors it. Ears are drawn before the
 * head so the head overlaps their roots.
 */
function Ears({ wood, left, head }: { wood: Wood; left: string; head: [number, number] }) {
  const [cx, cy] = head;
  const tilt = `rotate(${-EAR_TILT} ${cx} ${cy})`;
  return (
    <g fill={`url(#${wood}-head)`}>
      <path d={left} transform={tilt} />
      <path d={left} transform={`translate(100 0) scale(-1 1) ${tilt}`} />
    </g>
  );
}

/** Smaller and squatter than a cat, with a big head and short, rounded ears. */
function Kitten({ wood }: { wood: Wood }) {
  return (
    <>
      <ellipse
        cx="50"
        cy="85.5"
        rx="29"
        ry="7.5"
        fill="rgba(0,0,0,0.38)"
        stroke="none"
        filter="url(#piece-shadow)"
      />
      <Turned wood={wood} d="M23 76 V81 A27 6.5 0 0 0 77 81 V76 Z" />
      <Disc wood={wood} cx={50} cy={76} rx={27} ry={6.5} />
      <Turned
        wood={wood}
        d="M31 75.5 C32.5 67.5 40 65.5 41.5 59.5 H58.5 C60 65.5 67.5 67.5 69 75.5 A19 4.8 0 0 1 31 75.5 Z"
      />
      <Turned wood={wood} d="M37 58.5 V61 A13 3.2 0 0 0 63 61 V58.5 Z" />
      <Disc wood={wood} cx={50} cy={58.5} rx={13} ry={3.2} />
      <Ears
        wood={wood}
        head={[50, 46]}
        left="M40.5 39 L39.3 32 C38.8 27.4 41.8 26 44.7 29 L48.5 33.5 Z"
      />
      <ellipse cx="50" cy="46" rx="14.5" ry="13.5" fill={`url(#${wood}-head)`} />
    </>
  );
}

function Cat({ wood }: { wood: Wood }) {
  return (
    <>
      <ellipse
        cx="50"
        cy="86"
        rx="34"
        ry="8.5"
        fill="rgba(0,0,0,0.42)"
        stroke="none"
        filter="url(#piece-shadow)"
      />
      <Turned wood={wood} d="M18 76 V82 A32 7.5 0 0 0 82 82 V76 Z" />
      <Disc wood={wood} cx={50} cy={76} rx={32} ry={7.5} />
      <Turned wood={wood} d="M26 69.5 V74.5 A24 5.5 0 0 0 74 74.5 V69.5 Z" />
      <Disc wood={wood} cx={50} cy={69.5} rx={24} ry={5.5} />
      {/* A carved tail sweeping up the flank, tip curled outward. */}
      <path
        d="M62 65 C76 65 81.5 56 78.5 47 C76.5 41 77.5 34.5 84 33.5"
        fill="none"
        stroke={outline(wood)}
        stroke-width="6.4"
        stroke-linecap="round"
      />
      <path
        d="M62 65 C76 65 81.5 56 78.5 47 C76.5 41 77.5 34.5 84 33.5"
        fill="none"
        stroke={`url(#${wood}-side)`}
        stroke-width="4.4"
        stroke-linecap="round"
      />
      <Turned
        wood={wood}
        d="M31 69 C36 58 42.5 50 42.5 40 H57.5 C57.5 50 64 58 69 69 A19 4.5 0 0 1 31 69 Z"
      />
      <Turned wood={wood} d="M35.5 38 V41.5 A14.5 3.5 0 0 0 64.5 41.5 V38 Z" />
      <Disc wood={wood} cx={50} cy={38} rx={14.5} ry={3.5} />
      <Ears wood={wood} head={[50, 25.5]} left="M40.5 20 L36.5 3.5 Q37 1.8 38.8 2.7 L49.5 14 Z" />
      <ellipse cx="50" cy="25.5" rx="13.5" ry="12.5" fill={`url(#${wood}-head)`} />
    </>
  );
}

export function PieceArt({ kind, wood, class: cls }: Props) {
  return (
    <svg
      class={cls}
      viewBox="6 5 88 88"
      stroke={outline(wood)}
      stroke-width="1.1"
      stroke-linejoin="round"
      aria-hidden="true"
    >
      {kind === 'cat' ? <Cat wood={wood} /> : <Kitten wood={wood} />}
    </svg>
  );
}
