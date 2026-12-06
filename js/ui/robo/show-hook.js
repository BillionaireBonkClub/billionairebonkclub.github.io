// The robot channel's commentary + show (ROBO-SHOW: js/audio/robo-show.js createRoboShow, js/audio/robo-sfx.js).
// The Robo booth: Jax Rourke (play-by-play), Tilly Marsh (engineer/analyst), Kit Varga (pit lane), the crew chiefs, and
// Vince (announcer) on the slot's programme clock; Vince's winner line is the reveal. Sound goes through the shared mixer
// (js/audio/mixer.js): talk = 'commentary', machines = 'game', crowd swells = 'crowd'.
// Loaded lazily by the live page; if it fails the page uses its own captions (degrades gracefully).
import { createRoboShow } from '../../audio/robo-show.js';
import { createRoboSfx } from '../../audio/robo-sfx.js';
import { getMixer } from '../../audio/mixer.js';
import * as sfx from '../../audio/sfx.js';

export function createShow(shell, hooks = {}) {
  const mixer = getMixer();
  let robSfx = null;
  try { robSfx = createRoboSfx({ mixer }); } catch (e) { console.warn('[robo] sfx unavailable', e); }
  const show = createRoboShow({
    sfx: robSfx,
    mute: () => sfx.isMuted() || mixer.muted('commentary') || (shell.commentary ? !shell.commentary.voiceOn : false),
    volume: () => mixer.level('commentary'),
    onCaption: (c) => hooks.onCaption?.(c),
    onLowerThird: (i) => hooks.onLowerThird?.(i),
    onReveal: (line) => hooks.onReveal?.(line),
  });
  // speech needs a user gesture once (as on MMA)
  const unlock = () => { try { show.voice?.unlock?.(); } catch (e) { /* ignore */ } };
  if (shell.audioUnlocked?.()) unlock();
  addEventListener('pointerdown', unlock, { capture: true, once: true });
  addEventListener('keydown', unlock, { capture: true, once: true });
  return show;
}
