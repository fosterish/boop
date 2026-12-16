import { chooseAction, type BotResult } from './bot.ts';
import type { GameState } from './engine.ts';
import type { Level } from './levels.ts';

export interface BotRequest {
  id: number;
  state: GameState;
  level: Level;
}

export type BotMessage =
  { id: number; type: 'progress'; depth: number } | ({ id: number; type: 'done' } & BotResult);

const post = (m: BotMessage) => self.postMessage(m);

self.onmessage = (e: MessageEvent<BotRequest>) => {
  const { id, state, level } = e.data;
  const result = chooseAction(state, level, {
    onDepth: (depth) => post({ id, type: 'progress', depth }),
  });
  post({ id, type: 'done', ...result });
};
