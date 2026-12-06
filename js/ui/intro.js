// The entry gate, then the broadcast intro (~15 s, v2 all sports): the all-sports advert (js/ui/reel.js; a video
// pre-rendered by tools/video/capture-sports.js: MMA -> ROBO ARENA -> TENNIS cards over real highlights, then the
// "24 HOURS A DAY. 7 DAYS A WEEK. ALL DAY. EVERY DAY." montage, with its announcer track assets/audio/intro-vo-reel.mp3;
// ?reel3d=1 = the old MMA-only live 3D advert), a hard cut to the AI SPORTS sting timed to the announcer: "A." (A slams)
// "I." (I slams) "Sports." (emblem + SPORTS) "It's in the game." (tagline). Every voice is a pre-rendered file
// (tools/voice/intro-vo.mjs, offline Kokoro); no speech synthesis.
// Shown once per session; replay by clicking the logo. ?nointro=1 skips (main.js).
import { emblemSVG } from './emblem.js';
import { prepareReel, prepareVideoReel } from './reel.js';
import * as sfx from '../audio/sfx.js';

// the announcer take: 'a' | 'b' | 'c' (assets/audio/intro-vo-*.mp3; see assets/audio/intro-vo.json for the measurements)
const VO = 'a';
const VO_FALLBACK = { beats: [0.06, 0.976, 1.913, 3.427], ends: [0.636, 1.573, 2.807, 4.583] };

const SK = 'ais.intro.seen';
export const introSeen = () => sessionStorage.getItem(SK) === '1';

function loadVO() {
  const meta = fetch('/assets/audio/intro-vo.json').then(r => r.ok ? r.json() : null).then(m => m?.variants?.[VO] || null).catch(() => null);
  const bytes = fetch(`/assets/audio/intro-vo-${VO}.mp3`).then(r => r.ok ? r.arrayBuffer() : null).catch(() => null);
  const reelBytes = fetch('/assets/audio/intro-vo-reel.mp3').then(r => r.ok ? r.arrayBuffer() : null).catch(() => null);
  return { meta, bytes, reelBytes };
}

/** Show the gate (if needed) then the advert + sting. Resolves when the intro has finished. */
export function runIntro({ gate = true } = {}) {
  const root = document.getElementById('intro');
  return new Promise((resolve) => {
    root.hidden = false; root.className = 'intro';
    root.innerHTML = `
      <div class="in-bg"><div class="in-grid"></div><div class="in-vignette"></div><div class="in-scan"></div></div>
      <div class="in-reel">
        <div class="rl-cap"></div>
        <div class="rl-tag"></div>
        <div class="rl-bars"><i></i><i></i></div>
        <div class="rl-flash"></div>
      </div>
      <div class="in-gate">
        <div class="gate-badge">${emblemSVG('gate-em')}</div>
        <div class="gate-press disp">Press any key</div>
        <div class="gate-or">or click to enter</div>
        <div class="gate-sports"><span class="s-mma"><i class="sp-ico"></i>MMA</span><span class="s-robo"><i class="sp-ico"></i>Robo Arena</span><span class="s-tennis"><i class="sp-ico"></i>Tennis</span></div>
        <div class="gate-note"><span class="gate-live"></span> Live now · AI sports 24/7 · MMA · Robo Arena · Tennis · Best with sound on</div>
      </div>
      <div class="in-stage">
        <div class="in-flash"></div>
        <div class="in-ring"></div>
        <div class="in-letters disp"><b class="l-a">A</b><b class="l-i">I</b></div>
        <div class="in-lock">
          <div class="in-badge">${emblemSVG('in-em')}</div>
          <div class="in-word"><span class="w-sports">SPORTS</span><span class="w-bar"></span></div>
        </div>
        <div class="in-flare"><i class="f-core"></i><i class="f-streak"></i><i class="f-dot d1"></i><i class="f-dot d2"></i><i class="f-dot d3"></i><i class="f-hex"></i></div>
        <div class="in-tag disp"><span>It's</span> <span>in</span> <span>the</span> <span>game.</span></div>
      </div>
      <button class="in-skip">Skip ›</button>`;
    const reelHost = root.querySelector('.in-reel');
    // the advert: a pre-rendered video (instant everywhere); ?reel3d=1 = the live 3D version it was rendered from
    const reel = /[?&]reel3d=1(&|$)/.test(location.search) ? prepareReel(reelHost) : prepareVideoReel(reelHost);
    const vo = loadVO();
    if (/^(localhost|127\.0\.0\.1)$/.test(location.hostname)) window.__introReel = { reel, host: reelHost, root }; // tools/intro-stills.js
    let done = false, timers = [], voSrc = null, armed = false;
    const T = (ms, f) => timers.push(setTimeout(f, ms));
    const cleanup3d = () => { document.body.classList.remove('intro-reel'); setTimeout(() => reel.dispose(), 350); };
    const finish = () => {
      if (done) return; done = true;
      timers.forEach(clearTimeout); removeEventListener('keydown', onSkip, true); root.removeEventListener('pointerdown', onSkip);
      voSrc?.stop(); reel.stopAudio();
      sessionStorage.setItem(SK, '1');
      cleanup3d();
      root.classList.add('out');
      setTimeout(() => { root.hidden = true; root.innerHTML = ''; root.className = 'intro'; }, 900);
      resolve();
    };
    // skip: any key / click once the show is running (armed after a beat, so the entering key/click never skips)
    const onSkip = (e) => {
      if (!armed || done) return;
      if (e.type === 'keydown' && (e.ctrlKey || e.metaKey || e.altKey)) return;
      sfx.unlock(); finish();
    };
    root.querySelector('.in-skip').addEventListener('click', (e) => { e.stopPropagation(); sfx.unlock(); finish(); });

    /** the sting, timed to the voice-over beats */
    const logo = async () => {
      if (done) return;
      const meta = await Promise.race([vo.meta, new Promise(r => setTimeout(() => r(null), 250))]);
      const B = meta?.beats || VO_FALLBACK.beats, E = meta?.ends || VO_FALLBACK.ends;
      // decode (normally finished long ago, during the reel); never hold the sting for it
      const buf = await Promise.race([vo.buf, new Promise(r => setTimeout(() => r(null), 300))]);
      if (done) return;
      root.classList.remove('reel'); root.classList.add('logo');
      document.body.classList.remove('intro-reel');
      setTimeout(() => reel.dispose(), 400);
      if (buf) voSrc = sfx.playBuffer(buf, 0, 1);
      const ms = (s) => Math.round(s * 1000);
      sfx.reelBoom(0.6);
      T(ms(B[0]), () => { root.classList.add('la'); sfx.reelBoom(0.75); });
      T(ms(B[1]), () => { root.classList.add('li'); sfx.reelBoom(0.75); });
      T(ms(B[2]) - 40, () => { root.classList.add('slam'); sfx.introHit(0); });
      T(ms(B[2]) + 260, () => root.classList.add('word'));
      T(ms(B[2]) + 620, () => { root.classList.add('sweep'); sfx.introShimmer(0); });
      // the tagline words land with the voice: It's / in / the / game (fractions of the tagline take)
      const L = Math.max(0.6, E[3] - B[3]);
      const words = root.querySelectorAll('.in-tag span');
      [0, 0.24, 0.36, 0.52].forEach((f, i) => { if (words[i]) words[i].style.animationDelay = `${Math.round(f * L * 1000)}ms`; });
      T(ms(B[3]) - 60, () => root.classList.add('tag'));
      T(ms(E[3]) + 1150, finish);
    };

    const play = async () => {
      sfx.unlock();
      // decode the voice now (needs the unlocked context); it plays at the sting
      vo.buf = vo.bytes.then(b => (b ? sfx.decode(b) : null)).catch(() => null);
      vo.reelBuf = vo.reelBytes.then(b => (b ? sfx.decode(b) : null)).catch(() => null);
      root.classList.add('playing', 'reel');
      setTimeout(() => { armed = true; }, 350);
      addEventListener('keydown', onSkip, true); root.addEventListener('pointerdown', onSkip);
      // the live page underneath stops drawing while the montage runs (its viewer idles at 2 px)
      document.body.classList.add('intro-reel');
      let ok = false;
      try { ok = await reel.play(reelHost, { isCancelled: () => done, voice: vo.reelBuf }); } catch (e) { console.warn('[intro] reel', e); }
      if (done) return;
      if (!ok) document.body.classList.remove('intro-reel');
      logo();
    };
    if (!gate) { root.classList.add('nogate'); play(); return; }
    const go = (e) => {
      if (e.type === 'keydown' && (e.ctrlKey || e.metaKey || e.altKey)) return;
      removeEventListener('keydown', go); root.removeEventListener('pointerdown', go);
      root.classList.add('entered');
      play();
    };
    addEventListener('keydown', go); root.addEventListener('pointerdown', go);
  });
}
