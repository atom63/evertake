import type { Look } from '../look.ts'
import { backlight } from './backlight.ts'
import { block } from './block.ts'
import { blueprint } from './blueprint.ts'
import { daylight } from './daylight.ts'
import { dusk } from './dusk.ts'
import { edge } from './edge.ts'
import { graphite } from './graphite.ts'
import { paper, paperDark } from './paper.ts'
import { poster } from './poster.ts'
import { steps } from './steps.ts'

/** The looks that ship. To add one: a file here, a line in this table. */
export const LOOKS: Record<string, Look> = {
  daylight,
  dusk,
  paper,
  'paper-dark': paperDark,
  graphite,
  backlight,
  poster,
  blueprint,
  steps,
  block,
  edge,
}

export const DEFAULT_LOOK = 'daylight'
