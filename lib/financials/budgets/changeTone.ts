// WHEN THE CHANGE COLUMN TAKES A COLOUR (owner, 12/22/26: "+/- 3% it shouldnt
// be red or green … be black since its like flat … only make red/green for
// bigger changes"). Most lines grow by exactly the 3% the draft applies, so
// colouring them hid the ones that moved. Pure.

export const FLAT_CHANGE_PCT = 3;

/** true = better, false = worse, null = plain ink. A change from $0 has no
 *  percent and keeps its colour. Judged on the percent as it is SHOWN, so a
 *  "+3.0%" is always plain. */
export function changeTone(now: number, was: number | null | undefined, favorableUp: boolean): boolean | null {
  if (was == null) return null;
  const change = now - was;
  if (Math.abs(change) < 0.5) return null;
  if (Math.abs(was) >= 0.5 && Math.round(Math.abs(change / was) * 1000) / 10 <= FLAT_CHANGE_PCT) return null;
  return change > 0 === favorableUp;
}
