// TENNIS-RENDER: optional built-in scoreboard (viewer hud:true). The channel normally draws its own (hud:false).
import { pointLabel } from './match.js';

export function createTennisHUD(container) {
  const el = document.createElement('div');
  el.className = 'tn-hud';
  el.innerHTML = `<style>
    .tn-hud{position:absolute;left:14px;top:14px;z-index:5;font:600 14px/1 "Bahnschrift SemiBold Condensed","Bahnschrift","Segoe UI",sans-serif;color:#f4f6f2;pointer-events:none;letter-spacing:.04em;text-transform:uppercase}
    .tn-hud .bx{background:rgba(6,8,12,.84);border-left:4px solid #f2b705;box-shadow:0 6px 18px rgba(0,0,0,.45)}
    .tn-hud .hd{display:flex;justify-content:space-between;gap:10px;font-size:10px;color:#9fb4c2;padding:5px 8px 3px;letter-spacing:.18em}
    .tn-hud .hd b{color:#f2b705;font-weight:700}
    .tn-hud table{border-collapse:collapse}
    .tn-hud td{padding:5px 7px;font-variant-numeric:tabular-nums;text-align:center;min-width:16px}
    .tn-hud td.n{text-align:left;min-width:150px;white-space:nowrap}
    .tn-hud td.n i{display:inline-block;width:8px;height:14px;margin-right:7px;vertical-align:-2px}
    .tn-hud td.sv{width:10px;padding:0 0 0 4px}.tn-hud td.sv span{display:inline-block;width:8px;height:8px;border-radius:50%;background:#d8ff3a;box-shadow:0 0 6px #d8ff3a}
    .tn-hud td.g{color:#cdd6de}.tn-hud td.g.won{color:#fff}
    .tn-hud td.p{background:#f2b705;color:#111;min-width:30px;font-weight:800}
    .tn-hud tr+tr td{border-top:1px solid rgba(255,255,255,.08)}
    .tn-hud .tag{display:none;margin-top:6px;background:#c8102e;color:#fff;padding:4px 9px;font-size:12px;letter-spacing:.22em;width:max-content}
    .tn-hud .tag.on{display:block}
    .tn-hud .note{margin-top:6px;font-size:11px;color:#f2b705;letter-spacing:.2em;min-height:12px}
  </style><div class="bx"><div class="hd"><span>AI SPORTS <b>TENNIS</b></span><span class="st"></span></div><table><tbody></tbody></table></div><div class="note"></div><div class="tag">Replay</div>`;
  container.appendChild(el);
  const tb = el.querySelector('tbody'), st = el.querySelector('.st'), tag = el.querySelector('.tag'), note = el.querySelector('.note');
  let rp = null, key = '';
  return {
    load(r) { rp = r; key = ''; },
    update(sc, names, colors) {
      if (!rp) return;
      const cw = container.clientWidth || 1200, sc2 = Math.max(0.6, Math.min(1, cw / 1100));
      if (el._s !== sc2) { el._s = sc2; el.style.transform = `scale(${sc2})`; el.style.transformOrigin = '0 0'; }
      const k = JSON.stringify([sc, names]); if (k === key) return; key = k;
      const sets = rp.result?.games && sc.done ? rp.result.games : null;
      const setCols = (sc.setCols || []);
      const pl = sc.done ? ['', ''] : pointLabel(sc);
      let html = '';
      for (let r = 0; r < 2; r++) {
        html += `<tr><td class="n"><i style="background:${colors[r]}"></i>${names[r]}</td><td class="sv">${sc.server === r ? '<span></span>' : ''}</td>`;
        for (const c of setCols) html += `<td class="g ${c[r] > c[1 - r] ? 'won' : ''}">${c[r]}</td>`;
        if (!sc.done) html += `<td class="p">${pl[r]}</td>`;
        html += '</tr>';
      }
      tb.innerHTML = html; void sets;
      st.textContent = sc.done ? 'FINAL' : sc.tiebreak ? 'TIEBREAK' : `SET ${sc.set || 1}`;
      note.textContent = sc.note || '';
    },
    setReplay(v) { tag.classList.toggle('on', !!v); },
    setVisible(v) { el.style.display = v ? '' : 'none'; },
    dispose() { el.remove(); },
  };
}
