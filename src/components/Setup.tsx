import { useState } from 'preact/hooks';
import { LEVELS, type Level } from '../game/levels.ts';
import type { Player } from '../game/engine.ts';

export interface Settings {
  mode: 'humans' | 'computer';
  human: Player;
  level: Level;
  /** Names for Light and Dark; blank means unnamed. Older saves lack this. */
  names?: [string, string];
}

export const DEFAULT_SETTINGS: Settings = {
  mode: 'computer',
  human: 0,
  level: 'medium',
  names: ['', ''],
};

interface Props {
  initial: Settings;
  onStart: (s: Settings) => void;
  onCancel: () => void;
}

function Choice<T extends string | number>(props: {
  name: string;
  value: T;
  options: [T, string][];
  onChange: (v: T) => void;
}) {
  return (
    <div class="choice" role="radiogroup" aria-label={props.name}>
      {props.options.map(([v, label]) => (
        <button
          key={String(v)}
          type="button"
          role="radio"
          aria-checked={props.value === v}
          class={props.value === v ? 'on' : ''}
          onClick={() => props.onChange(v)}
        >
          {label}
        </button>
      ))}
    </div>
  );
}

export function Setup({ initial, onStart, onCancel }: Props) {
  const [s, set] = useState<Settings>(initial);
  const names = s.names ?? ['', ''];
  const computerPlays = (p: Player) => s.mode === 'computer' && p !== s.human;

  const setName = (p: Player, name: string) =>
    set((prev) => {
      const next: [string, string] = [...(prev.names ?? ['', ''])];
      next[p] = name;
      return { ...prev, names: next };
    });

  // Your name goes with you to the other side.
  const switchSides = (human: Player) =>
    set((prev) => {
      if (human === prev.human) return prev;
      const [light, dark] = prev.names ?? ['', ''];
      return { ...prev, human, names: [dark, light] };
    });

  return (
    <div
      class="modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-labelledby="setup-title"
      onClick={(e) => e.target === e.currentTarget && onCancel()}
    >
      <form
        class="modal"
        onSubmit={(e) => {
          e.preventDefault();
          onStart({ ...s, names: [names[0].trim(), names[1].trim()] });
        }}
      >
        <h2 id="setup-title">New game</h2>

        <label class="field-label">Opponent</label>
        <Choice
          name="Opponent"
          value={s.mode}
          options={[
            ['computer', 'Computer'],
            ['humans', 'Human'],
          ]}
          onChange={(mode) => set({ ...s, mode })}
        />

        <div class="names">
          {([0, 1] as const).map((p) => (
            <label key={p} class="name-field">
              <span class="field-label">{p === 0 ? 'Light' : 'Dark'} player</span>
              <input
                type="text"
                maxLength={40}
                autoComplete="off"
                spellcheck={false}
                placeholder={p === 0 ? 'Light' : 'Dark'}
                disabled={computerPlays(p)}
                value={computerPlays(p) ? `Computer (${LEVELS[s.level].label})` : names[p]}
                onInput={(e) => setName(p, e.currentTarget.value)}
              />
            </label>
          ))}
        </div>

        {/* Always laid out, so the dialog keeps its size whichever opponent is chosen. */}
        <div
          class={`computer-options${s.mode === 'computer' ? '' : ' inactive'}`}
          inert={s.mode !== 'computer'}
        >
          <label class="field-label">Computer strength</label>
          <Choice
            name="Computer strength"
            value={s.level}
            options={[
              ['easy', 'Easy'],
              ['medium', 'Medium'],
              ['hard', 'Hard'],
            ]}
            onChange={(level) => set({ ...s, level })}
          />
          <p class="field-hint">{LEVELS[s.level].description}</p>
          <label class="field-label">You play</label>
          <Choice
            name="You play"
            value={s.human}
            options={[
              [0, 'Light (first)'],
              [1, 'Dark (second)'],
            ]}
            onChange={switchSides}
          />
        </div>

        <div class="modal-actions">
          <button type="button" class="btn quiet" onClick={onCancel}>
            Cancel
          </button>
          <button type="submit" class="btn primary">
            Begin
          </button>
        </div>
      </form>
    </div>
  );
}
