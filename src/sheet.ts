/**
 * The grid of a contact sheet (`evertake sheet`): a tile every half second, further apart for a video longer than
 * about 15 seconds, so a quick press shows and the sheet has no empty half.
 */
export function sheetGrid(seconds: number, portrait: boolean) {
  const columns = portrait ? 8 : 5
  const most = portrait ? 32 : 30
  const step = Math.max(0.5, Math.ceil((seconds / most) * 10) / 10)
  const tiles = Math.min(most, Math.max(1, Math.ceil(seconds / step)))
  return { step, columns, rows: Math.ceil(tiles / columns), width: portrait ? 240 : 384 }
}
