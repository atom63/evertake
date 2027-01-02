import { existsSync, mkdirSync, readdirSync, rmSync } from 'node:fs'
import { join } from 'node:path'

/** Whether a process is there. One that belongs to someone else can't be signalled, but is. */
function alive(pid: number) {
  try {
    process.kill(pid, 0)
    return true
  } catch (error) {
    return (error as NodeJS.ErrnoException).code === 'EPERM'
  }
}

/**
 * A new, empty folder in `root` for this run's frames, so that two runs of the same scene at once don't film into each
 * other's. It stays when the run is over, to look into; the next run removes those of runs that have ended.
 */
export function runFolder(root: string, pid = process.pid) {
  for (const name of existsSync(root) ? readdirSync(root) : []) {
    const run = Number(/^run-(\d+)$/.exec(name)?.[1])
    if (run && (run === pid || !alive(run))) rmSync(join(root, name), { recursive: true, force: true })
  }
  const dir = join(root, `run-${pid}`)
  mkdirSync(dir, { recursive: true })
  return dir
}
