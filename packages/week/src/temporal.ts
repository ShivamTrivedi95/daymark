import { Temporal as Polyfill } from 'temporal-polyfill'

/*
  Temporal is built into recent browsers, and this fills in for the rest. Daymark itself loads the polyfill only
  where it's needed, by waiting for it at the top of a file, but not every project's build tools allow that.
*/
export const Temporal: typeof Polyfill = (globalThis as { Temporal?: typeof Polyfill }).Temporal ?? Polyfill
