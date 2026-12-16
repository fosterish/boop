import { Fragment, type ComponentChildren } from 'preact';
import { useEffect, useRef, useState } from 'preact/hooks';
import type { GameState } from '../game/engine.ts';
import {
  movetextLines,
  pgnTags,
  plyParts,
  toPgn,
  type Frame,
  type Part,
  type Ply,
} from '../game/notation.ts';

interface Props {
  history: GameState[];
  plies: Ply[];
  frames: Frame[];
  tags: Record<string, string>;
  /** Index into `frames` of the step on show. */
  viewing: number;
  onView: (index: number) => void;
  onLoad: (text: string) => void;
  loadError: string | null;
  /** No game is set up, so there's nothing to show or save, only a game to load. */
  blank: boolean;
  fileName: string;
  /**
   * On narrow screens the controls sit in a dock under the board, and the record opens over
   * the page from a handle on the dock.
   */
  docked: boolean;
  /** Controls shown above the record, or in the dock. */
  children?: ComponentChildren;
}

/** Space kept between the open record and the dock. */
const SHEET_GAP = 8;

/**
 * The game's PGN as plain, selectable text, so copying any of it gives valid notation. The
 * part of a ply on show is highlighted, and clicking a part shows its position.
 */
export function GameRecord(props: Props) {
  const { history, plies, frames, tags, viewing, docked } = props;
  const textRef = useRef<HTMLPreElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const dockRef = useRef<HTMLElement>(null);
  /** Height of the open record, which reaches down to the dock; null when closed. */
  const [sheetHeight, setSheetHeight] = useState<number | null>(null);
  /** The record is sliding back into the dock, and goes once its animation ends. */
  const [closing, setClosing] = useState(false);

  const measure = () => {
    const top = dockRef.current?.getBoundingClientRect().top ?? 0;
    setSheetHeight(Math.max(0, top - SHEET_GAP));
  };

  const close = () => setClosing(true);

  const onSheetAnimationEnd = (e: AnimationEvent) => {
    if (e.target !== e.currentTarget || !closing) return;
    setSheetHeight(null);
    setClosing(false);
  };

  const toggle = () => {
    if (closing) {
      setClosing(false);
      return;
    }
    if (sheetHeight !== null) {
      close();
      return;
    }
    // The dock stays put while the record is open, so make sure there's room above it.
    const r = dockRef.current?.getBoundingClientRect();
    if (r && r.top < window.innerHeight * 0.45) {
      window.scrollBy({ top: r.bottom + 12 - window.innerHeight, behavior: 'instant' });
    }
    measure();
  };

  const open = sheetHeight !== null;
  useEffect(() => {
    if (!open) return;
    const root = document.documentElement;
    root.style.overflow = 'hidden';
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && close();
    window.addEventListener('resize', measure);
    window.addEventListener('keydown', onKey);
    return () => {
      root.style.overflow = '';
      window.removeEventListener('resize', measure);
      window.removeEventListener('keydown', onKey);
    };
  }, [open]);

  useEffect(() => {
    if (docked) return;
    setSheetHeight(null);
    setClosing(false);
  }, [docked]);

  const lines = movetextLines(history, plies);
  const header = pgnTags(history, tags);
  const shown = frames[viewing];
  const latest = frames.length - 1;

  useEffect(() => {
    const el = textRef.current;
    if (!el) return;
    if (viewing === latest || viewing === 0) {
      el.scrollTop = viewing === 0 ? 0 : el.scrollHeight;
      return;
    }
    // Scroll only the record; scrollIntoView would also move the page.
    const current = el.querySelector('.part.current');
    if (!current) return;
    const box = el.getBoundingClientRect();
    const r = current.getBoundingClientRect();
    const pad = 8;
    if (r.top < box.top + pad) el.scrollTop += r.top - box.top - pad;
    else if (r.bottom > box.bottom - pad) el.scrollTop += r.bottom - box.bottom + pad;
  }, [viewing, latest, open]);

  const save = () => {
    const pgn = toPgn(history, tags);
    const url = URL.createObjectURL(new Blob([pgn], { type: 'application/x-chess-pgn' }));
    const a = document.createElement('a');
    a.href = url;
    a.download = props.fileName;
    a.click();
    URL.revokeObjectURL(url);
  };

  const onFile = async (e: Event) => {
    const input = e.currentTarget as HTMLInputElement;
    const file = input.files?.[0];
    input.value = '';
    if (file) props.onLoad(await file.text());
  };

  const onPartClick = (ply: number, part: Part) => {
    // Let a drag select text without also jumping around the game.
    if (window.getSelection()?.isCollapsed === false) return;
    const index = frames.findIndex((f) => f.ply === ply && f.part === part);
    if (index >= 0) props.onView(index);
  };

  const text = props.blank ? (
    <p class="record-text record-empty">No game yet. Start a new one, or load a saved game.</p>
  ) : (
    <pre class="record-text" ref={textRef}>
      <span class="record-tags">{header.join('\n')}</span>
      {'\n\n'}
      {lines.map((line, li) => (
        <Fragment key={li}>
          {line.map((w, wi) => (
            <Fragment key={wi}>
              {wi > 0 && ' '}
              {w.ply === undefined ? (
                <span class={wi === 0 ? 'move-number' : 'result'}>{w.text}</span>
              ) : (
                <span class="ply">
                  {plyParts(plies[w.ply]).map(({ part, text }) => (
                    <span
                      key={part}
                      class={`part${shown.ply === w.ply && shown.part === part ? ' current' : ''}`}
                      onClick={() => onPartClick(w.ply!, part)}
                    >
                      {text}
                    </span>
                  ))}
                </span>
              )}
            </Fragment>
          ))}
          {'\n'}
        </Fragment>
      ))}
    </pre>
  );

  const tools = (
    <>
      <div class="record-tools">
        <button type="button" class="btn" onClick={() => fileRef.current?.click()}>
          Load
        </button>
        <button type="button" class="btn" disabled={props.blank} onClick={save}>
          Save
        </button>
        <input ref={fileRef} type="file" accept=".pgn,text/plain" hidden onChange={onFile} />
      </div>
      {props.loadError && (
        <p class="record-error" role="alert">
          Couldn't load that game: {props.loadError}
        </p>
      )}
    </>
  );

  if (!docked) {
    return (
      <section class="record" aria-label="Game record">
        {props.children}
        {text}
        {tools}
      </section>
    );
  }

  const expanded = open && !closing;

  return (
    <>
      <section ref={dockRef} class={`dock${open ? ' raised' : ''}${expanded ? ' expanded' : ''}`}>
        <button
          type="button"
          class="dock-handle"
          aria-label={expanded ? 'Hide the game record' : 'Show the game record'}
          aria-expanded={expanded}
          onClick={toggle}
        >
          <svg viewBox="0 0 16 8" aria-hidden="true">
            <path d="M2 7 8 2l6 5" />
          </svg>
        </button>
        {props.children}
      </section>
      {open && (
        <>
          <div class={`sheet-backdrop${closing ? ' closing' : ''}`} onClick={close} />
          <section
            class={`sheet${closing ? ' closing' : ''}`}
            aria-label="Game record"
            style={{ height: `${sheetHeight}px` }}
            onAnimationEnd={onSheetAnimationEnd}
          >
            {tools}
            {text}
          </section>
        </>
      )}
    </>
  );
}
