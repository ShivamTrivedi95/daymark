import type { Temporal as TemporalNS } from 'temporal-polyfill'

/*
  Temporal is built into recent browsers. Where it isn't, the polyfill loads as its own small chunk,
  so browsers that already have it never download it.
*/
const native = (globalThis as { Temporal?: typeof TemporalNS }).Temporal
export const Temporal: typeof TemporalNS = native ?? (await import('temporal-polyfill')).Temporal
export type { TemporalNS as T }
