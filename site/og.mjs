// Draws public/og.png, the picture shown with a shared link, from the page's own recorder and headline.
// Needs a build (`node build.mjs`) for the frame on the recorder's screen.
import { fileURLToPath } from 'node:url'
import { chromium } from 'playwright'
import { serve } from './serve.mjs'
import { HERO } from './src/content.mjs'
import { recorder } from './src/recorder.mjs'

const { url, close } = await serve()
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM })
const page = await browser.newPage({ viewport: { width: 1200, height: 630 }, bypassCSP: true })
await page.goto(url + 'no-such-page') // for the address: the fonts and pictures below come from the build
await page.setContent(`<base href="${url}"><link rel="stylesheet" href="sys.css">
<style>body{width:1200px;height:630px;position:relative;overflow:hidden}p{position:absolute;margin:0}</style>
${recorder('d', { still: 'v/glass-new.jpg', style: 'position:absolute;right:48px;bottom:36px;width:530px' })}
<p class="t88 lg" style="left:48px;top:40px;font-size:78px"><img src="a/icon.webp" width="68" height="68" alt="">evertake</p>
<p class="t44" style="left:52px;bottom:100px;width:480px">${HERO.headline}</p>
<p class="t20" style="left:52px;bottom:52px">${HERO.lead.replace('evertake is ', '')}</p>`)
await page.evaluate(() => document.fonts.ready)
await page.waitForTimeout(500)
await page.screenshot({ path: fileURLToPath(new URL('./public/og.png', import.meta.url)) })
await browser.close()
close()
