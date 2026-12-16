export type Level = 'easy' | 'medium' | 'hard';

export interface LevelConfig {
  label: string;
  description: string;
  /** Depth limit in placements (plies). */
  maxDepth: number;
  /** Time limit for the whole decision, or null to always finish `maxDepth`. */
  timeMs: number | null;
  /** Random jitter added to root scores, so weaker bots blunder and all bots vary. */
  noise: number;
}

export const LEVELS: Record<Level, LevelConfig> = {
  easy: {
    label: 'Easy',
    description: 'Looks two moves ahead and plays loosely.',
    maxDepth: 2,
    timeMs: null,
    noise: 120,
  },
  medium: {
    label: 'Medium',
    description: 'Looks three moves ahead, with a little variety.',
    maxDepth: 3,
    timeMs: null,
    noise: 30,
  },
  hard: {
    label: 'Hard',
    description: 'Thinks for up to ten seconds, as deep as it can.',
    maxDepth: Infinity,
    timeMs: 10_000,
    noise: 0,
  },
};
