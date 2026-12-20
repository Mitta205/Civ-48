import { importSave } from './saveGame';

export const AUTOSAVE_INTERVAL_MS = 60_000;

export const SAVE_KEYS = {
  manual: 'civ48.save.manual',
  auto: 'civ48.save.auto',
} as const;

export type SaveSlot = keyof typeof SAVE_KEYS;
type SaveStorage = Pick<Storage, 'getItem' | 'setItem'>;

export function readSave(storage: SaveStorage, slot: SaveSlot) {
  const json = storage.getItem(SAVE_KEYS[slot]);
  return json === null ? null : importSave(json);
}

export function writeSave(storage: SaveStorage, slot: SaveSlot, json: string): void {
  importSave(json);
  // setItem replaces a single value atomically and leaves it intact if the write throws.
  storage.setItem(SAVE_KEYS[slot], json);
}
