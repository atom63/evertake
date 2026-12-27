import type { Look } from '../look.ts'
import { backlight } from './backlight.ts'
import { block } from './block.ts'
import { blueprint } from './blueprint.ts'
import { chapters } from './chapters.ts'
import { chat } from './chat.ts'
import { daylight } from './daylight.ts'
import { dusk } from './dusk.ts'
import { edge } from './edge.ts'
import { graphite } from './graphite.ts'
import { keynote } from './keynote.ts'
import { laptop } from './laptop.ts'
import { paper, paperDark } from './paper.ts'
import { poster } from './poster.ts'
import { split } from './split.ts'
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
  keynote,
  split,
  laptop,
  blueprint,
  steps,
  chat,
  chapters,
  block,
  edge,
}

export const DEFAULT_LOOK = 'daylight'
