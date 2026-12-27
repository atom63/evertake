// The words on the page. Lower case throughout, except names and commands.
// Every claim here has to be true of the version on npm: check it against README.md when evertake changes.
export const SITE = 'https://evertake.atom63.io'
export const GITHUB = 'https://github.com/atom63/evertake'
export const NPM = 'https://www.npmjs.com/package/evertake'
export const TITLE = 'evertake: a demo recorder for coding agents'
export const DESCRIPTION =
  'evertake is a demo recorder for coding agents. it clicks through your real web app and saves a 60 fps video, with zooms and captions.'

export const HERO = {
  headline: 'you built it. now let people see it.',
  lead: 'your coding agent records the demo. you post it.',
  body: 'you don’t have to record your voice or edit anything. evertake clicks through your real web app and saves a video, with zooms and captions. press the red key to see another look.'
}

/** One capability per section. `layout` is `wide` (16:9), `side tall` (9:16, in a phone) or `side sq` (1:1). */
export const EXAMPLES = [
  {
    id: 'ticket',
    layout: 'wide',
    headline: 'zoom in. small text stays sharp.',
    text: 'close-ups are rendered again, up to 3× the size, instead of being enlarged. a note points at what changed.',
    shows: 'The camera moves in on a ticket price, which drops when a student switch is turned on'
  },
  {
    id: 'scoop',
    layout: 'side tall',
    headline: 'made for phones too.',
    text: 'record in 9:16 with the page at phone width, and a fingertip in place of the cursor.',
    shows: 'An ice cream app is swiped through four flavours on a phone screen'
  },
  {
    id: 'duplicates',
    layout: 'wide',
    headline: 'show before and after, side by side.',
    text: 'the same script runs on both versions at the same time. here, the new version points out a duplicate while you’re still typing.',
    shows:
      'The same request typed into two versions of an app: only the one on the right shows that it is already on the list'
  },
  {
    id: 'keys',
    layout: 'side sq',
    headline: 'see every shortcut.',
    text: 'each key appears as it’s pressed. this whole video is keyboard only.',
    shows: 'A dark alert list is cleared from the keyboard, with keycaps on screen'
  },
  {
    id: 'csv',
    layout: 'wide',
    headline: 'drop in a real file.',
    text: 'evertake drags an actual csv into the app. the app reads it and draws the chart.',
    shows: 'A csv file is dropped on a blue page and a bar chart grows from it'
  },
  {
    id: 'poster',
    layout: 'wide',
    headline: '60 real frames per second. even on a slow machine.',
    text: 'by default, evertake waits for every frame, so none are dropped. recording takes longer: 43 seconds for a 12&#8209;second video on a 4&#8209;core linux machine.<br><br>every video on this page was recorded with evertake.',
    shows: 'A slider is dragged and a wall of coloured rings grows to fill the screen'
  }
]

/** From the request to the post, in three steps. The clip and the contact sheet are the same take. */
export const HOW = {
  headline: 'ask your agent for a demo video. then post it.',
  ask: ['ask', 'say it in your own words. evertake init installs a skill your agent follows.'],
  record: [
    'record',
    'your agent writes a short script, films your real app and checks the frames. the script stays in your repo.'
  ],
  post: ['post', 'you get an mp4 and a cover image. ask for square or vertical if you need it.'],
  request: 'make a short demo of my release board. add a line, then drag it to shipped.',
  words: 'my release board now has drag and drop'
}

/** The recorder taken apart: what each block stands for. */
export const PARTS = {
  arm: ['cuts loading time', 'page stalls are cut out of the video.'],
  screen: ['records your real web app', 'clicks, typing and drags happen in the actual ui, in Chromium.'],
  counter: ['re-records', 'run the same script again any time.'],
  dial: ['looks', 'pick one and add your brand colour.'],
  take: ['one command', 'npx evertake records every scene.'],
  play: ['zooms and captions', 'the camera moves in on each action. captions say what’s happening.'],
  compare: ['before and after', 'the same steps on two versions, side by side.'],
  post: ['files', 'an mp4 and a cover image. a gif too, if you ask.']
}

export const FAQ = [
  [
    'which agents does it work with?',
    'evertake init adds a skill that Claude Code, Codex and Gemini CLI can find. other agents can follow SOP.md, which comes with the package.'
  ],
  [
    'can i use it without an agent?',
    'yes. a scene is a short TypeScript file. write it yourself and run npx evertake.'
  ],
  ['what do i need?', 'a web app, Node 20 or later, and ffmpeg. npx evertake doctor checks what’s missing.'],
  [
    'does it work behind a login?',
    'yes. the script can sign in before the recording starts, so it isn’t in the video.'
  ],
  [
    'does it add a voice-over?',
    'no. captions say what’s happening, and you can add sound effects to clicks and other actions.'
  ],
  ['can it record a native app?', 'no. it records web apps in Chromium.'],
  ['where does it run?', 'on your own machine.'],
  ['what does it cost?', 'nothing. it’s open source, under the MIT license.']
]
