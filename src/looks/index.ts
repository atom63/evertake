import type { Look } from '../look.ts'
import { aura } from './aura.ts'
import { blueprint } from './blueprint.ts'
import { night } from './night.ts'
import { poster } from './poster.ts'
import { steps } from './steps.ts'

/** The looks that ship. To add one: a file here, a line in this table. */
export const LOOKS: Record<string, Look> = { aura, poster, blueprint, steps, night }

export const DEFAULT_LOOK = 'aura'
