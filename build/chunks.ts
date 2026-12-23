/**
 * Puts everything the first screen needs into one file. Left alone, the bundler cuts a separate file for
 * every set of on-demand parts that share something, and dozens of small files compress worse than one.
 * Our own modules belong here if they're reachable from main.tsx through ordinary imports, without an
 * import(). The library code they use follows them in; the rest of a library stays on demand.
 */
type Info = { isEntry: boolean; importers: readonly string[] } | null

type Context = { getModuleInfo: (id: string) => Info }

function needed(id: string, ctx: Context): boolean {
  const seen = new Set<string>()
  const queue = [id]
  for (const at of queue) {
    if (seen.has(at)) continue
    seen.add(at)
    const info = ctx.getModuleInfo(at)
    if (info?.isEntry) return true
    queue.push(...(info?.importers ?? []))
  }
  return false
}

export const firstLoad = [{ name: (id: string, ctx: Context) => (!id.includes('node_modules') && needed(id, ctx) ? 'app' : null) }]
