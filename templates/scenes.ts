import type { Director, Scene } from 'evertake'

/**
 * One scene per feature: one video each. `setup` is not filmed (open the page, wait for the first render);
 * `run` is. Read the SOP (node_modules/evertake/SOP.md) before writing one.
 */

/** Opens a page and waits until it has drawn. */
function open(path: string, ready: string) {
  return async (page: Director['page'], baseUrl: string) => {
    await page.goto(new URL(path, baseUrl).href)
    await page.waitForSelector(ready, { timeout: 30_000 })
    await page.mouse.move(0, 0)
    await page.waitForTimeout(800)
  }
}

export const scenes: Scene[] = [
  {
    id: 'first-feature',
    title: 'First feature',
    setup: open('/', 'main'),
    async run(d) {
      await d.hold(500) // a beat to read the first frame
      const field = d.page.getByRole('textbox').first()
      await d.focus(field, 1.7) // cause: push in on the control
      await d.type(field, 'Hello', 120)
      await d.frame(['main']) // effect: pull back so control and result share the shot
      await d.hold(800) // let the result read
      // End on motion: drag the setting that changes the picture most, end to end.
      // await d.drag(d.slider(/Size/), [0, 1, 0.3], { msPerStop: 900 })
    },
  },
]
