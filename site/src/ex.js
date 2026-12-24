// the example clips. each one is hold, load, play, stop or fail (see clip.css), and a tap pauses or plays it.
// a clip starts to load one screen before it is needed; once it plays, the next one starts too
;(() => {
  const $ = (s, r) => r.querySelector(s),
    still = matchMedia('(prefers-reduced-motion:reduce)').matches,
    save = navigator.connection && navigator.connection.saveData,
    s = matchMedia('(max-width:600px)').matches ? '-s' : '',
    ext = document.createElement('video').canPlayType('video/mp4; codecs="avc1.64002a"') ? 'mp4' : 'webm'
  const clips = [...document.querySelectorAll('.clip[data-id]')].map((el, n) => {
    const v = $('video', el),
      pp = $('.pp', el)
    let seen = 0,
      want = !still && !save,
      timer,
      tries = 0
    const state = k => {
      clearTimeout(timer)
      el.classList.remove('load', 'play', 'stop', 'fail')
      if (k) el.classList.add(k)
      pp.setAttribute('aria-label', k == 'stop' ? 'play video' : 'pause video')
    }
    const load = () => {
      if (v.getAttribute('src')) return
      v.preload = 'auto'
      v.src = `v/${el.dataset.src || `x-${el.dataset.id}${s}`}.${ext}${tries ? '?r=' + tries : ''}`
    }
    const go = () => {
      if (!seen) return
      if (!want) return state('stop')
      load()
      if (v.readyState < 3) timer = setTimeout(() => state('load'), 300)
      v.play().catch(e => {
        if (e.name == 'NotAllowedError') {
          want = false
          state('stop')
        }
      })
    }
    v.muted = true
    v.addEventListener('playing', () => {
      el.classList.add('had')
      state('play')
      if (!save && clips[n + 1]) clips[n + 1].load()
    })
    v.addEventListener('waiting', () => {
      if (want && seen) {
        clearTimeout(timer)
        timer = setTimeout(() => el.classList.add('load'), 300)
      }
    })
    v.addEventListener('timeupdate', () => {
      if (el.classList.contains('play') && el.classList.contains('load') && v.readyState > 2)
        el.classList.remove('load')
    })
    v.addEventListener('progress', () => {
      if (v.duration && v.buffered.length)
        el.style.setProperty('--got', (v.buffered.end(v.buffered.length - 1) / v.duration).toFixed(3))
    })

    v.addEventListener('error', () => {
      if (v.getAttribute('src')) state('fail')
    })
    pp.addEventListener('click', () => {
      if (el.classList.contains('stop')) {
        want = true
        seen = 1
        go()
      } else {
        want = false
        v.pause()
        state('stop')
      }
    })
    $('.er button', el).addEventListener('click', () => {
      tries++
      v.removeAttribute('src')
      want = true
      state()
      go()
    })
    new IntersectionObserver(
      ([e], o) => {
        if (e.isIntersecting) {
          if (!save && !still) load()
          o.disconnect()
        }
      },
      { rootMargin: '100% 0px' }
    ).observe(el)
    new IntersectionObserver(
      ([e]) => {
        seen = e.isIntersecting
        if (seen) {
          if (!el.classList.contains('fail')) go()
        } else {
          clearTimeout(timer)
          v.pause()
        }
      },
      { threshold: 0.35 }
    ).observe(el)
    return { load }
  })
})()
