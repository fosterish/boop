import { useEffect, useRef, useState } from 'preact/hooks';
import type { Level } from './game/levels.ts';
import type { BotMessage, BotRequest } from './game/bot.worker.ts';
import { decider, type Action, type GameState, type Player } from './game/engine.ts';

/** Keeps instant replies from feeling abrupt. */
const MIN_THINK_MS = 450;

export interface BotStatus {
  thinking: boolean;
  /** Deepest fully searched depth: live while thinking, otherwise from the last decision. */
  depth: number | null;
}

/** Runs the bot in a worker whenever it's `botPlayer`'s decision. */
export function useBot(
  state: GameState,
  botPlayer: Player | null,
  level: Level,
  onAction: (a: Action) => void,
): BotStatus {
  const worker = useRef<Worker | null>(null);
  const requestId = useRef(0);
  const callback = useRef(onAction);
  callback.current = onAction;
  const [thinking, setThinking] = useState(false);
  const [depth, setDepth] = useState<number | null>(null);

  const myTurn = botPlayer !== null && state.phase.type !== 'over' && decider(state) === botPlayer;

  useEffect(() => {
    if (state.seq === 0) setDepth(null);
  }, [state.seq, level]);

  useEffect(() => {
    if (!myTurn) {
      setThinking(false);
      return;
    }
    worker.current ??= new Worker(new URL('./game/bot.worker.ts', import.meta.url), {
      type: 'module',
    });
    const w = worker.current;
    const id = ++requestId.current;
    const started = performance.now();
    let pending = true;
    let timer: ReturnType<typeof setTimeout> | undefined;

    const onMessage = (e: MessageEvent<BotMessage>) => {
      const m = e.data;
      if (m.id !== id) return;
      if (m.type === 'progress') {
        setDepth(m.depth);
        return;
      }
      pending = false;
      const wait = Math.max(0, MIN_THINK_MS - (performance.now() - started));
      timer = setTimeout(() => {
        setThinking(false);
        // A forced move involves no search; keep showing the last real one.
        if (m.depth > 0) setDepth(m.depth);
        callback.current(m.action);
      }, wait);
    };

    setThinking(true);
    w.addEventListener('message', onMessage);
    w.postMessage({ id, state, level } satisfies BotRequest);

    return () => {
      w.removeEventListener('message', onMessage);
      clearTimeout(timer);
      if (pending) {
        // Abandon a stale search rather than waiting for it to finish.
        w.terminate();
        worker.current = null;
      }
    };
  }, [state, myTurn, level]);

  useEffect(() => () => worker.current?.terminate(), []);

  return { thinking: thinking && myTurn, depth };
}
