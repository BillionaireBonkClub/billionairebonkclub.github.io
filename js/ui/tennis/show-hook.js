// The tennis booth (js/audio/tennis-show.js + tennis-sfx.js) for the tennis pages. Loaded lazily; if it fails the page
// shows its own captions (degrades gracefully). Respects the site's global mute (the mixer's master), the voice toggle and
// the mixer channels (js/audio/mixer.js: Commentary / Crowd / Game sounds).
import { createTennisShow } from '../../audio/tennis-show.js';
import { createTennisSfx } from '../../audio/tennis-sfx.js';
import { getMixer } from '../../audio/mixer.js';
import * as sfx from '../../audio/sfx.js';

export function createShow(shell, hooks = {}) {
  const mixer = getMixer();
  let tsfx = null;
  try { tsfx = createTennisSfx({ mixer }); } catch (e) { console.warn('[tennis] sfx unavailable', e); }
  const show = createTennisShow({
    sfx: tsfx, mixer,
    mute: () => sfx.isMuted() || (shell.commentary ? !shell.commentary.voiceOn : false),
    onCaption: (c) => hooks.onCaption?.(c),
    onLowerThird: (i) => hooks.onLowerThird?.(i),
    onReveal: (line) => hooks.onReveal?.(line),
    onLine: (line, info) => { try { (window.__tennisLines = window.__tennisLines || []).push({ id: line.id, who: line.who, phase: line.phase, pt: line.pt, engine: info?.engine, scene: line.scene?.name || null, at: Date.now() }); if (window.__tennisLines.length > 600) window.__tennisLines.shift(); } catch (e) {} },
  });
  const unlock = () => { try { show.voice?.unlock?.(); sfx.unlock?.(); } catch (e) { /* ignore */ } };
  if (shell.audioUnlocked?.()) unlock();
  addEventListener('pointerdown', unlock, { capture: true, once: true });
  addEventListener('keydown', unlock, { capture: true, once: true });
  return show;
}
