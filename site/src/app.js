const $ = (s, r = document) => r.querySelector(s),
  $$ = (s, r = document) => [...r.querySelectorAll(s)]
const still = matchMedia('(prefers-reduced-motion:reduce)').matches,
  L = ['edge', 'block', 'poster', 'steps', 'backlight'],
  SPAN = 9,
  wait = t => new Promise(r => setTimeout(r, t)),
  buzz = n => {
    try {
      navigator.vibrate && navigator.vibrate(n)
    } catch (e) {}
  }
/* takes 1 to 5 are the redesign in each look, 6 to 10 the version before it */
const clip = n => `${L[(n - 1) % 5]}-${n > 5 ? 'old' : 'new'}`
/* clips are fetched whole, so any moment can be sought at once, and shared between the device and the sections */
const ext = document.createElement('video').canPlayType('video/mp4; codecs="avc1.64001f"') ? 'mp4' : 'webm',
  files = {},
  file = n =>
    files[n] ||
    (files[n] = fetch(`v/${clip(n)}.${ext}`)
      .then(r => {
        if (!r.ok) throw r.status
        return r.blob()
      })
      .then(b => URL.createObjectURL(b)))
function load(v, n) {
  v.muted = v.playsInline = v.loop = true
  v.preload = 'auto'
  v.poster = `v/${clip(n)}-0.jpg`
  const get = () =>
    file(n)
      .then(u => {
        v.bad = 0
        v.src = u
        v.addEventListener('loadeddata', () => v.tell && v.tell(), { once: true })
      })
      .catch(() => {
        files[n] = null
        v.bad = 1
        v.tell && v.tell()
      })
  v.again = () => {
    if (v.bad) {
      v.bad = 0
      get()
    }
  }
  get()
  return v
}
const seek = (v, t) => {
  const f = () => (v.currentTime = Math.min(t, (v.duration || SPAN) - 0.05))
  v.readyState ? f() : v.addEventListener('loadedmetadata', f, { once: true })
}

/* a press: down on contact, up on release, never shorter than the eye can see. touch acts on release, so a scroll that starts on a key does nothing */
function press(el, o) {
  let t0 = 0,
    held = 0,
    touch = 0,
    rise
  const down = () => {
      if (held) return
      held = 1
      // pressed again before the last press came up: that release must not lift this one
      clearTimeout(rise)
      t0 = performance.now()
      el.classList.add('down')
      o.down && o.down()
    },
    lift = () => {
      el.classList.remove('down')
      o.up && o.up()
    },
    up = () => {
      if (!held) return
      held = 0
      const d = 110 - (performance.now() - t0)
      if (d > 0) rise = setTimeout(lift, d)
      else lift()
    }
  el.addEventListener('pointerdown', e => {
    if (e.button) return
    touch = e.pointerType != 'mouse'
    el.setPointerCapture(e.pointerId)
    down()
    if (!touch) o.act()
  })
  el.addEventListener('pointerup', () => {
    if (held && touch) {
      o.act()
      buzz(8)
    }
    up()
  })
  el.addEventListener('pointercancel', () => up())
  el.addEventListener('keydown', e => {
    if (e.key != 'Enter' && e.key != ' ') return
    e.preventDefault()
    if (!e.repeat) {
      down()
      o.act()
    }
  })
  el.addEventListener('keyup', e => {
    if (e.key == 'Enter' || e.key == ' ') {
      e.preventDefault()
      up()
    }
  })
  el.addEventListener('blur', () => up())
  el.addEventListener('click', e => {
    if (e.detail === 0 && !el.classList.contains('down')) {
      down()
      o.act()
      up()
    }
  })
}

/* counter: changed digits roll up one dot row at a time */
function counter(el, D) {
  let cur = ''
  const px = (s, dy, only) =>
    [...s]
      .map((d, k) =>
        only && !only[k]
          ? ''
          : D[d]
              .split(' ')
              .map((r, y) =>
                [...r]
                  .map((v, x) => {
                    const Y = y + 2 + dy
                    return v == '1' && Y >= 0 && Y < 12
                      ? `<circle cx="${(x + 2 + k * 6) * 10 + 5}" cy="${Y * 10 + 5}" r="3.9"/>`
                      : ''
                  })
                  .join('')
              )
              .join('')
      )
      .join('')
  const put = h => (el.innerHTML = `<svg viewBox="0 0 220 120" width="100%" height="100%" fill="#fff">${h}</svg>`)
  let run = 0
  return async s => {
    if (s == cur) return
    const old = cur,
      id = ++run
    cur = s
    if (!old || still) return put(px(s, 0))
    const ch = [...s].map((d, i) => d != old[i]),
      same = ch.map(c => !c)
    for (let f = 2; f <= 12; f += 2) {
      put(px(s, 0, same) + px(old, -f, ch) + px(s, 12 - f, ch))
      await wait(20)
      if (id != run) return
    }
    put(px(s, 0))
  }
}

function device(root, D, J) {
  const U = () => root.offsetWidth / J.view[2],
    [t0, t1] = J.tick
  const glass = $('.glass', root),
    arm = $('.arm', root),
    head = $('.head', arm),
    hit = $('.hit', root),
    knob = $('.knob', root),
    key = $$('.key', root),
    st = $('#st'),
    lk = $('.lk', root),
    count = counter($('.mx>div', root), D),
    pool = {}
  let slow = 0,
    lt,
    look = 0,
    ver = 2,
    playing = !still,
    v,
    note = '',
    drag = 0,
    seen = 1
  const id = () => look + (ver == 2 ? 1 : 6)
  const get = n => pool[n] || (pool[n] = glass.appendChild(load(document.createElement('video'), n)))
  const go = () => {
    if (playing && seen && !drag) {
      if (!v.src) return v.addEventListener('loadedmetadata', go, { once: true })
      v.play().catch(e => {
        if (e.name == 'NotAllowedError') {
          playing = false
          ui()
        }
      })
    } else v.pause()
  }
  function ui() {
    const s = String(id()).padStart(3, '0')
    count(s)
    knob.style.setProperty('--r', (look - 2) * 30 + 'deg')
    knob.setAttribute('aria-valuenow', look + 1)
    knob.setAttribute('aria-valuetext', L[look])
    key[1].setAttribute('aria-pressed', playing)
    key[2].setAttribute('aria-pressed', ver == 2)
    root.classList.toggle('live', playing)
    lk.textContent =
      note ||
      (v && v.bad ? 'didn’t load, press take' : v && v.readyState < 2 && slow ? 'loading' : '') ||
      `${L[look]}, ${ver == 1 ? 'before' : 'after'}`
    st.textContent =
      note || `take ${s}, ${L[look]}, ${ver == 1 ? 'before' : 'after'} the redesign${playing ? '' : ', paused'}`
  }
  function show(t) {
    const n = get(id())
    if (v && v != n) {
      v.pause()
      v.classList.remove('on')
    }
    v = n
    v.again()
    v.tell = () => ui()
    v.classList.add('on')
    seek(v, t)
    go()
    slow = 0
    ui()
    clearTimeout(lt)
    lt = setTimeout(() => {
      slow = 1
      ui()
    }, 300)
    get(((look + 1) % 5) + 1)
  }
  const now = () => (v ? v.currentTime : 0)
  async function cut(t) {
    root.classList.add('cut')
    root.classList.remove('live')
    show(t)
    await wait(90)
    root.classList.remove('cut')
    ui()
  }
  press(key[0], {
    down: () => arm.classList.add('shut'),
    up: () => arm.classList.remove('shut'),
    act: async () => {
      note = ''
      playing = !still
      await wait(60)
      ver = 2
      look = (look + 1) % 5
      cut(still ? 5 : 0)
    }
  })
  press(key[1], {
    act() {
      note = ''
      playing = !playing
      go()
      ui()
    }
  })
  press(key[2], {
    act() {
      note = ''
      ver = 3 - ver
      show(now())
    }
  })
  press(key[3], {
    act() {
      note = 'saved: mp4, cover'
      ui()
    }
  })
  /* knob: tap for the next look, drag or tap a number to pick one */
  const set = n => {
    n = Math.max(0, Math.min(4, n))
    if (n != look) {
      look = n
      note = ''
      buzz(5)
      show(now())
    }
  }
  let kd = null
  const ang = e => {
    const r = knob.getBoundingClientRect(),
      x = e.clientX - r.left - r.width / 2,
      y = e.clientY - r.top - r.height / 2
    return { a: (Math.atan2(x, -y) * 180) / Math.PI, d: (Math.hypot(x, y) / r.width) * 2 }
  }
  knob.addEventListener('pointerdown', e => {
    if (e.button) return
    knob.setPointerCapture(e.pointerId)
    const p = ang(e)
    kd = { x: e.clientX, y: e.clientY, moved: 0, rim: p.d > 0.6 && Math.abs(p.a) < 80, a: p.a, from: (look - 2) * 30 }
  })
  knob.addEventListener('pointermove', e => {
    if (!kd) return
    if (Math.hypot(e.clientX - kd.x, e.clientY - kd.y) > 5) kd.moved = 1
    if (kd.moved) {
      let d = ang(e).a - kd.a
      d = ((d + 540) % 360) - 180
      set(Math.round((kd.from + d) / 30) + 2)
    }
  })
  knob.addEventListener('pointerup', e => {
    if (kd && !kd.moved) kd.rim ? set(Math.round(kd.a / 30) + 2) : look == 4 ? set(0) : set(look + 1)
    kd = null
  })
  knob.addEventListener('pointercancel', () => (kd = null))
  knob.addEventListener('keydown', e => {
    const d = { ArrowRight: 1, ArrowUp: 1, ArrowLeft: -1, ArrowDown: -1 }[e.key]
    if (d) {
      e.preventDefault()
      set(look + d)
    }
  })
  /* arm: drag the red line to any moment */
  const at = e => {
    const r = root.getBoundingClientRect(),
      u = U(),
      x = (e.clientX - r.left) / u + J.view[0] - J.pivot[0],
      z = J.view[1] + J.view[3] - (e.clientY - r.top) / u - J.pivot[1],
      a = (J.ang * Math.PI) / 180
    return Math.max(0, ((x * Math.cos(a) + z * Math.sin(a) + J.pivot[0] - t0) / (t1 - t0)) * SPAN)
  }
  scrub(hit, {
    at,
    start() {
      drag = 1
      root.classList.add('drag')
      v.pause()
    },
    to(t) {
      seek(v, t)
    },
    end() {
      drag = 0
      root.classList.remove('drag')
      go()
    },
    now,
    by(d) {
      seek(v, Math.max(0, now() + d))
    }
  })
  new IntersectionObserver(([e]) => {
    const was = seen
    seen = e.isIntersecting
    if (v) go()
    if (seen && !was) line()
  }).observe(root)
  /* the red line follows the video, while the recorder is on screen */
  let said
  function line() {
    if (!seen) return
    const t = now(),
      s = t.toFixed(1)
    if (s != said) {
      said = s
      hit.setAttribute('aria-valuenow', s)
    }
    head.style.left = ((t0 + (t / SPAN) * (t1 - t0) - J.view[0]) / J.view[2]) * 100 + '%'
    requestAnimationFrame(line)
  }
  line()
  show(still ? 5 : 0)
}

function scrub(el, o) {
  let on = 0,
    x0,
    y0
  el.addEventListener('pointerdown', e => {
    if (e.button) return
    on = 1
    el.setPointerCapture(e.pointerId)
    o.start()
    o.to(o.at(e))
  })
  el.addEventListener('pointermove', e => on && o.to(o.at(e)))
  for (const n of ['pointerup', 'pointercancel'])
    el.addEventListener(n, () => {
      if (on) {
        on = 0
        o.end()
      }
    })
  el.addEventListener('keydown', e => {
    const d = { ArrowRight: 0.2, ArrowUp: 0.2, ArrowLeft: -0.2, ArrowDown: -0.2 }[e.key]
    if (d) {
      e.preventDefault()
      o.by(d)
    }
  })
}

const see = new IntersectionObserver(
  es =>
    es.forEach(e => {
      if (e.isIntersecting) {
        e.target.classList.add('on')
        see.unobserve(e.target)
      }
    }),
  { threshold: 0.25 }
)
$$('.apart').forEach(e => see.observe(e))
$$('.btn').forEach(b => {
  let k
  press(b, {
    async act() {
      try {
        await navigator.clipboard.writeText('npx evertake init')
      } catch (e) {
        return
      }
      b.classList.add('ok')
      $('.live', b.parentNode).textContent = 'copied'
      clearTimeout(k)
      k = setTimeout(() => {
        b.classList.remove('ok')
        $('.live', b.parentNode).textContent = ''
      }, 1500)
    }
  })
})
/* the phone has its own layout of the same blocks, so only the one on screen is started */
const { digits: D, layout: LY } = JSON.parse($('#recorder').textContent)
/* taken apart, the red line on the arm still follows the screen */
{
  const v = $('.m-screen video'),
    red = $('.m-arm .head'),
    [t0, t1] = LY.d.tick,
    [x, , w] = LY.d.t.arm
  let frame
  const line = () => {
    red.style.left = ((t0 + (v.currentTime / SPAN) * (t1 - t0) - x + w / 2) / w) * 100 + '%'
    if (!v.paused) frame = requestAnimationFrame(line)
  }
  v.addEventListener('playing', () => {
    cancelAnimationFrame(frame)
    line()
  })
}
const done = {},
  f = () => {
    const k = getComputedStyle($('.dev.m')).display == 'none' ? 'd' : 'm'
    if (!done[k]) {
      done[k] = 1
      device($('.dev.' + k + '[data-k]'), D, LY[k])
    }
  }
// not `resize`: that event can come before this script when the window changes size while the page loads
const shown = new ResizeObserver(f)
$$('.dev[data-k]').forEach(e => shown.observe(e))
