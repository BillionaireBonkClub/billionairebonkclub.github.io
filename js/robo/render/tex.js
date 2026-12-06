// ROBO ARENA render: procedural canvas textures (no image assets). Deterministic (own tiny PRNG),
// cached, sized by quality tier. Everything here is visual only: never used by the sim.
import * as THREE from 'three';

const cache = new Map();
export function cached(key, make) { if (!cache.has(key)) cache.set(key, make()); return cache.get(key); }

/** small deterministic PRNG for texture noise (visual only) */
export function prng(seed = 1) {
  let s = (seed * 2654435761) >>> 0 || 1;
  return () => { s ^= s << 13; s >>>= 0; s ^= s >>> 17; s ^= s << 5; s >>>= 0; return s / 4294967296; };
}
export function canvas(w, h = w) {
  const c = document.createElement('canvas'); c.width = w; c.height = h; return c;
}
/** tiling value noise field (Float32Array size*size, 0..1), octaves summed */
export function noiseField(size, cells, oct = 4, seed = 7) {
  const out = new Float32Array(size * size);
  let amp = 1, tot = 0;
  for (let o = 0; o < oct; o++) {
    const n = cells << o, r = prng(seed + o * 31), g = new Float32Array(n * n);
    for (let i = 0; i < n * n; i++) g[i] = r();
    for (let y = 0; y < size; y++) {
      const fy = y / size * n, y0 = Math.floor(fy), ty = fy - y0, sy = ty * ty * (3 - 2 * ty);
      const y1 = (y0 + 1) % n;
      for (let x = 0; x < size; x++) {
        const fx = x / size * n, x0 = Math.floor(fx), tx = fx - x0, sx = tx * tx * (3 - 2 * tx);
        const x1 = (x0 + 1) % n;
        const a = g[y0 * n + x0], b = g[y0 * n + x1], c = g[y1 * n + x0], d = g[y1 * n + x1];
        out[y * size + x] += amp * ((a + (b - a) * sx) + ((c + (d - c) * sx) - (a + (b - a) * sx)) * sy);
      }
    }
    tot += amp; amp *= 0.5;
  }
  for (let i = 0; i < out.length; i++) out[i] /= tot;
  return out;
}
/** height canvas (grey) -> tangent-space normal map canvas */
export function heightToNormal(hc, strength = 2) {
  const w = hc.width, h = hc.height;
  const src = hc.getContext('2d').getImageData(0, 0, w, h).data;
  const out = canvas(w, h), ctx = out.getContext('2d'), img = ctx.createImageData(w, h), d = img.data;
  const H = (x, y) => src[(((y + h) % h) * w + ((x + w) % w)) * 4] / 255;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const dx = (H(x + 1, y) - H(x - 1, y)) * strength, dy = (H(x, y + 1) - H(x, y - 1)) * strength;
    const l = Math.hypot(dx, dy, 1), i = (y * w + x) * 4;
    d[i] = (-dx / l * 0.5 + 0.5) * 255; d[i + 1] = (dy / l * 0.5 + 0.5) * 255; d[i + 2] = (1 / l * 0.5 + 0.5) * 255; d[i + 3] = 255;
  }
  ctx.putImageData(img, 0, 0);
  return out;
}
export function tex(c, { srgb = true, repeat = 1, aniso = 8 } = {}) {
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(repeat, repeat);
  t.anisotropy = aniso;
  return t;
}

// ---------------------------------------------------------------- arena floor (one texture over the whole floor)
/**
 * Scorched steel plate floor: 2 m plates, weld seams, bolts, tread-plate panels, scorch, oil, gouges.
 * Returns { map, normalMap, orm } covering `span` metres square (floor + apron).
 */
export function floorTextures(span, plate, size, marks = {}) {
  return cached('floor' + span + '_' + size + '_' + JSON.stringify(marks), () => {
    const ppm = size / span;
    const R = prng(4242);
    const nz = noiseField(size >= 2048 ? 512 : 256, 8, 5, 11);   // mottling (sampled stretched)
    const nzS = size >= 2048 ? 512 : 256;
    const col = canvas(size), cc = col.getContext('2d');
    const hgt = canvas(size), hc = hgt.getContext('2d');
    const orm = canvas(size), oc = orm.getContext('2d');
    // base mottled steel
    const img = cc.createImageData(size, size), d = img.data;
    const himg = hc.createImageData(size, size), hd = himg.data;
    const oimg = oc.createImageData(size, size), od = oimg.data;
    const plates = Math.round(span / plate);
    const tone = []; for (let i = 0; i < plates * plates; i++) tone.push(0.82 + R() * 0.3);
    const tread = []; for (let i = 0; i < plates * plates; i++) tread.push(R() < 0.18);
    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x++) {
        const n = nz[((y * nzS / size) | 0) * nzS + ((x * nzS / size) | 0)];
        const n2 = nz[(((y * 7) % size) * nzS / size | 0) * nzS + (((x * 7) % size) * nzS / size | 0)];
        const px = Math.floor(x / ppm / plate), py = Math.floor(y / ppm / plate);
        const pi = Math.min(plates - 1, py) * plates + Math.min(plates - 1, px);
        const tn = tone[pi] || 1;
        let v = (0.25 + n * 0.17 + (n2 - 0.5) * 0.05) * tn;
        let h = 0.5 + (n2 - 0.5) * 0.08;
        // diamond tread plate pattern on some plates
        if (tread[pi]) {
          const u = x / ppm * 9, w = y / ppm * 9;
          const a = ((Math.floor(u) + Math.floor(w)) & 1) ? 1 : -1;
          const fu = u - Math.floor(u) - 0.5, fw = w - Math.floor(w) - 0.5;
          const lug = a > 0 ? Math.abs(fu * 0.9 + fw * 0.45) : Math.abs(fu * 0.9 - fw * 0.45);
          if (lug < 0.12 && Math.abs(fu) < 0.42 && Math.abs(fw) < 0.42) { h += 0.18; v *= 1.12; }
        }
        const i = (y * size + x) * 4;
        // warm/cool tint drift: mill scale
        d[i] = Math.min(255, v * 255 * (0.98 + n * 0.05)); d[i + 1] = Math.min(255, v * 255); d[i + 2] = Math.min(255, v * 255 * (1.03 - n * 0.04)); d[i + 3] = 255;
        const hv = Math.max(0, Math.min(255, h * 255)); hd[i] = hd[i + 1] = hd[i + 2] = hv; hd[i + 3] = 255;
        od[i] = 255; od[i + 1] = (0.52 + (n - 0.5) * 0.3) * 255; od[i + 2] = 0.75 * 255; od[i + 3] = 255;
      }
    }
    cc.putImageData(img, 0, 0); hc.putImageData(himg, 0, 0); oc.putImageData(oimg, 0, 0);

    // gouges + scratches (spinner arcs, skid lines)
    for (let k = 0; k < 900; k++) {
      const x = R() * size, y = R() * size, len = (0.1 + R() * 0.9) * ppm, a = R() * Math.PI * 2;
      const arc = R() < 0.35, rad = (0.4 + R() * 1.5) * ppm;
      const bright = 0.5 + R() * 0.5;
      cc.strokeStyle = `rgba(${200 * bright | 0},${205 * bright | 0},${210 * bright | 0},${0.08 + R() * 0.22})`;
      cc.lineWidth = 0.6 + R() * 1.4;
      hc.strokeStyle = `rgba(60,60,60,${0.3 + R() * 0.4})`; hc.lineWidth = cc.lineWidth;
      oc.strokeStyle = `rgba(255,${80 + R() * 40 | 0},230,0.6)`; oc.lineWidth = cc.lineWidth;
      for (const g of [cc, hc, oc]) {
        g.beginPath();
        if (arc) g.arc(x, y, rad, a, a + len / rad); else { g.moveTo(x, y); g.lineTo(x + Math.cos(a) * len, y + Math.sin(a) * len); }
        g.stroke();
      }
    }
    // tyre skid marks (rubber: dark, paired)
    for (let k = 0; k < 70; k++) {
      const x = R() * size, y = R() * size, a = R() * Math.PI * 2, len = (0.8 + R() * 2.5) * ppm, bend = (R() - 0.5) * 2.0;
      cc.strokeStyle = `rgba(8,8,8,${0.12 + R() * 0.2})`; cc.lineWidth = 0.09 * ppm;
      for (const off of [-0.25, 0.25]) {
        const ox = -Math.sin(a) * off * ppm, oy = Math.cos(a) * off * ppm;
        cc.beginPath(); cc.moveTo(x + ox, y + oy);
        cc.quadraticCurveTo(x + ox + Math.cos(a + bend) * len * 0.5, y + oy + Math.sin(a + bend) * len * 0.5, x + ox + Math.cos(a + bend * 1.4) * len, y + oy + Math.sin(a + bend * 1.4) * len);
        cc.stroke();
      }
    }
    // oil stains: dark, glossy, with a faint iridescent rim
    for (let k = 0; k < 26; k++) {
      const x = R() * size, y = R() * size, r = (0.25 + R() * 0.9) * ppm;
      for (let b = 0; b < 5; b++) {
        const bx = x + (R() - 0.5) * r, by = y + (R() - 0.5) * r, br = r * (0.4 + R() * 0.6);
        let g = cc.createRadialGradient(bx, by, 0, bx, by, br);
        g.addColorStop(0, 'rgba(6,5,4,0.55)'); g.addColorStop(0.75, 'rgba(10,8,6,0.4)'); g.addColorStop(0.9, 'rgba(40,30,60,0.15)'); g.addColorStop(1, 'rgba(0,0,0,0)');
        cc.fillStyle = g; cc.beginPath(); cc.arc(bx, by, br, 0, 7); cc.fill();
        g = oc.createRadialGradient(bx, by, 0, bx, by, br);
        g.addColorStop(0, 'rgba(255,40,140,0.9)'); g.addColorStop(1, 'rgba(255,40,140,0)');
        oc.fillStyle = g; oc.beginPath(); oc.arc(bx, by, br, 0, 7); oc.fill();
      }
    }
    // scorch marks: clusters of small soot blots + radiating streaks, heat tint on the rim
    for (let k = 0; k < 22; k++) {
      const x = R() * size, y = R() * size, r = (0.3 + R() * 0.7) * ppm;
      for (let b = 0; b < 14; b++) {
        const a = R() * Math.PI * 2, dd = Math.pow(R(), 1.5) * r;
        const bx = x + Math.cos(a) * dd, by = y + Math.sin(a) * dd, br = r * (0.12 + R() * 0.3) * (1 - dd / r * 0.5);
        let g = cc.createRadialGradient(bx, by, 0, bx, by, br);
        g.addColorStop(0, `rgba(6,4,3,${0.14 + R() * 0.2})`); g.addColorStop(0.6, 'rgba(30,18,8,0.1)'); g.addColorStop(1, 'rgba(0,0,0,0)');
        cc.fillStyle = g; cc.beginPath(); cc.arc(bx, by, br, 0, 7); cc.fill();
        g = oc.createRadialGradient(bx, by, 0, bx, by, br);
        g.addColorStop(0, 'rgba(255,235,90,0.5)'); g.addColorStop(1, 'rgba(255,235,90,0)');
        oc.fillStyle = g; oc.beginPath(); oc.arc(bx, by, br, 0, 7); oc.fill();
      }
      for (let b = 0; b < 10; b++) {
        const a = R() * Math.PI * 2, l = r * (0.6 + R() * 0.9);
        const gr = cc.createLinearGradient(x, y, x + Math.cos(a) * l, y + Math.sin(a) * l);
        gr.addColorStop(0, 'rgba(10,6,3,0.35)'); gr.addColorStop(1, 'rgba(10,6,3,0)');
        cc.strokeStyle = gr; cc.lineWidth = 1 + R() * r * 0.08; cc.beginPath(); cc.moveTo(x, y); cc.lineTo(x + Math.cos(a) * l, y + Math.sin(a) * l); cc.stroke();
      }
      const g = cc.createRadialGradient(x, y, r * 0.5, x, y, r * 1.1);
      g.addColorStop(0, 'rgba(0,0,0,0)'); g.addColorStop(0.6, 'rgba(70,46,20,0.10)'); g.addColorStop(0.85, 'rgba(40,52,95,0.10)'); g.addColorStop(1, 'rgba(0,0,0,0)');
      cc.fillStyle = g; cc.beginPath(); cc.arc(x, y, r * 1.1, 0, 7); cc.fill();
    }
    // plate seams: recessed gap + raised weld bead with ripples + heat tint either side
    const gap = Math.max(2, ppm * 0.012), bead = Math.max(3, ppm * 0.035);
    for (let p = 0; p <= plates; p++) {
      const s = p * plate * ppm;
      for (const horiz of [true, false]) {
        // heat tint band
        const tw = bead * 3.2;
        const g = horiz ? cc.createLinearGradient(0, s - tw, 0, s + tw) : cc.createLinearGradient(s - tw, 0, s + tw, 0);
        g.addColorStop(0, 'rgba(0,0,0,0)'); g.addColorStop(0.3, 'rgba(60,42,25,0.25)'); g.addColorStop(0.42, 'rgba(45,55,95,0.25)');
        g.addColorStop(0.5, 'rgba(20,18,16,0.6)'); g.addColorStop(0.58, 'rgba(45,55,95,0.25)'); g.addColorStop(0.7, 'rgba(60,42,25,0.25)'); g.addColorStop(1, 'rgba(0,0,0,0)');
        cc.fillStyle = g;
        if (horiz) cc.fillRect(0, s - tw, size, tw * 2); else cc.fillRect(s - tw, 0, tw * 2, size);
        // bead ripples: overlapping ellipses
        const step = bead * 0.55;
        for (let q = 0; q < size; q += step) {
          const jx = (R() - 0.5) * bead * 0.25;
          const cx = horiz ? q : s + jx, cy = horiz ? s + jx : q;
          cc.fillStyle = `rgba(${120 + R() * 50 | 0},${115 + R() * 40 | 0},${105 + R() * 30 | 0},0.9)`;
          cc.beginPath(); cc.ellipse(cx, cy, horiz ? step * 0.9 : bead * 0.5, horiz ? bead * 0.5 : step * 0.9, 0, 0, 7); cc.fill();
          cc.strokeStyle = 'rgba(30,26,22,0.6)'; cc.lineWidth = 1; cc.stroke();
          hc.fillStyle = 'rgba(235,235,235,0.9)';
          hc.beginPath(); hc.ellipse(cx, cy, horiz ? step * 0.9 : bead * 0.5, horiz ? bead * 0.5 : step * 0.9, 0, 0, 7); hc.fill();
        }
        oc.fillStyle = 'rgba(255,150,200,0.9)';
        if (horiz) oc.fillRect(0, s - bead * 0.5, size, bead); else oc.fillRect(s - bead * 0.5, 0, bead, size);
        // plate gap line just beside the bead (offset plates)
        hc.fillStyle = 'rgb(20,20,20)'; cc.fillStyle = 'rgba(5,5,5,0.85)';
        if (horiz) { hc.fillRect(0, s + bead * 0.55, size, gap); cc.fillRect(0, s + bead * 0.55, size, gap); }
        else { hc.fillRect(s + bead * 0.55, 0, gap, size); cc.fillRect(s + bead * 0.55, 0, gap, size); }
      }
    }
    // countersunk bolts along plate edges
    const br = Math.max(2, ppm * 0.02);
    for (let py = 0; py < plates; py++) for (let px = 0; px < plates; px++) {
      const x0 = px * plate * ppm, y0 = py * plate * ppm, P = plate * ppm, inset = ppm * 0.12;
      const pts = [];
      for (let k = 0; k < 3; k++) { const f = (k + 0.5) / 3; pts.push([x0 + inset, y0 + f * P], [x0 + P - inset, y0 + f * P], [x0 + f * P, y0 + inset], [x0 + f * P, y0 + P - inset]); }
      for (const [bx, by] of pts) {
        let g = cc.createRadialGradient(bx - br * 0.3, by - br * 0.3, 0, bx, by, br);
        g.addColorStop(0, 'rgb(118,118,116)'); g.addColorStop(0.7, 'rgb(58,58,58)'); g.addColorStop(1, 'rgb(20,20,20)');
        cc.fillStyle = g; cc.beginPath(); cc.arc(bx, by, br, 0, 7); cc.fill();
        cc.strokeStyle = 'rgba(10,10,10,0.9)'; cc.lineWidth = Math.max(1, br * 0.25);
        cc.beginPath(); cc.moveTo(bx - br * 0.5, by - br * 0.5); cc.lineTo(bx + br * 0.5, by + br * 0.5); cc.stroke();
        g = hc.createRadialGradient(bx, by, 0, bx, by, br * 1.3);
        g.addColorStop(0, 'rgb(230,230,230)'); g.addColorStop(0.75, 'rgb(170,170,170)'); g.addColorStop(1, 'rgba(128,128,128,0)');
        hc.fillStyle = g; hc.beginPath(); hc.arc(bx, by, br * 1.3, 0, 7); hc.fill();
        oc.fillStyle = 'rgba(255,90,255,1)'; oc.beginPath(); oc.arc(bx, by, br, 0, 7); oc.fill();
      }
    }
    // painted markings (worn): centre ring, start boxes
    if (marks.paint) marks.paint(cc, ppm, R);
    // wear over the paint: speckle
    for (let k = 0; k < size * 6; k++) {
      const x = R() * size, y = R() * size, v = R();
      cc.fillStyle = v < 0.5 ? `rgba(0,0,0,${0.1 + R() * 0.25})` : `rgba(190,190,185,${0.05 + R() * 0.12})`;
      cc.fillRect(x, y, 1 + R() * 2, 1 + R() * 2);
    }
    const normal = heightToNormal(hgt, size >= 2048 ? 3.2 : 2.2);
    return { map: tex(col, { srgb: true }), normalMap: tex(normal, { srgb: false }), orm: tex(orm, { srgb: false }) };
  });
}

// ---------------------------------------------------------------- shared grunge for robot paint (tiles)
/** albedo multiplier (worn paint: dirt, scratches, chips) + matching roughness/metal (ORM) + normal */
export function grungeTextures(size = 512) {
  return cached('grunge' + size, () => {
    const R = prng(99);
    const n = noiseField(size, 6, 5, 3);
    const c = canvas(size), g = c.getContext('2d');
    const o = canvas(size), og = o.getContext('2d');
    const h = canvas(size), hg = h.getContext('2d');
    const im = g.createImageData(size, size), d = im.data, oi = og.createImageData(size, size), od = oi.data;
    const hi = hg.createImageData(size, size), hd = hi.data;
    for (let i = 0; i < size * size; i++) {
      const v = n[i];
      const dirt = Math.max(0, (0.5 - v) * 1.6);
      const a = 255 * (0.95 - dirt * 0.45);
      d[i * 4] = a; d[i * 4 + 1] = a * 0.97; d[i * 4 + 2] = a * 0.93; d[i * 4 + 3] = 255;
      od[i * 4] = 255; od[i * 4 + 1] = (0.6 + dirt * 0.35) * 255; od[i * 4 + 2] = 0.12 * 255; od[i * 4 + 3] = 255;
      hd[i * 4] = hd[i * 4 + 1] = hd[i * 4 + 2] = 128 + (v - 0.5) * 40; hd[i * 4 + 3] = 255;
    }
    g.putImageData(im, 0, 0); og.putImageData(oi, 0, 0); hg.putImageData(hi, 0, 0);
    // paint chips showing bare steel (lighter, metallic, smooth)
    for (let k = 0; k < 70; k++) {
      const x = R() * size, y = R() * size, r = 0.8 + R() * R() * 5;
      g.fillStyle = 'rgba(255,255,255,0.0)';
      g.fillStyle = `rgb(${150 + R() * 40 | 0},${150 + R() * 40 | 0},${150 + R() * 40 | 0})`;
      og.fillStyle = 'rgb(255,90,240)';
      hg.fillStyle = 'rgb(90,90,90)';
      for (const ctx of [g, og, hg]) {
        ctx.beginPath();
        for (let s = 0; s < 7; s++) { const a = s / 7 * 6.283, rr = r * (0.5 + R() * 0.7); s ? ctx.lineTo(x + Math.cos(a) * rr, y + Math.sin(a) * rr) : ctx.moveTo(x + Math.cos(a) * rr, y + Math.sin(a) * rr); }
        ctx.closePath(); ctx.fill();
      }
    }
    // scratches
    for (let k = 0; k < 260; k++) {
      const x = R() * size, y = R() * size, a = R() * 6.283, l = 5 + R() * 50;
      g.strokeStyle = `rgba(230,230,230,${0.15 + R() * 0.35})`; g.lineWidth = 0.5 + R();
      g.beginPath(); g.moveTo(x, y); g.lineTo(x + Math.cos(a) * l, y + Math.sin(a) * l); g.stroke();
      og.strokeStyle = 'rgba(255,100,200,0.6)'; og.lineWidth = g.lineWidth;
      og.beginPath(); og.moveTo(x, y); og.lineTo(x + Math.cos(a) * l, y + Math.sin(a) * l); og.stroke();
      hg.strokeStyle = 'rgba(60,60,60,0.7)'; hg.lineWidth = g.lineWidth;
      hg.beginPath(); hg.moveTo(x, y); hg.lineTo(x + Math.cos(a) * l, y + Math.sin(a) * l); hg.stroke();
    }
    // streaks of grime running down
    for (let k = 0; k < 40; k++) {
      const x = R() * size, y = R() * size, l = 20 + R() * 90;
      const gr = g.createLinearGradient(x, y, x, y + l);
      gr.addColorStop(0, 'rgba(40,30,20,0.35)'); gr.addColorStop(1, 'rgba(40,30,20,0)');
      g.fillStyle = gr; g.fillRect(x, y, 1 + R() * 4, l);
    }
    const map = tex(c), orm = tex(o, { srgb: false }), normalMap = tex(heightToNormal(h, 2.5), { srgb: false });
    return { map, orm, normalMap };
  });
}

// ---------------------------------------------------------------- hazard stripes (worn)
export function hazardTexture(colA = '#f2b705', colB = '#121212', w = 512, h = 64, worn = 0.6) {
  return cached('haz' + colA + colB + w + h + worn, () => {
    const R = prng(17), c = canvas(w, h), g = c.getContext('2d');
    g.fillStyle = colB; g.fillRect(0, 0, w, h);
    g.fillStyle = colA;
    const s = h;
    for (let x = -h; x < w + h; x += s * 2) { g.beginPath(); g.moveTo(x, h); g.lineTo(x + s, h); g.lineTo(x + s + h, 0); g.lineTo(x + h, 0); g.closePath(); g.fill(); }
    // wear: scuffs revealing dark steel
    for (let k = 0; k < w * worn * 1.5; k++) {
      g.fillStyle = `rgba(${40 + R() * 40 | 0},${40 + R() * 40 | 0},${40 + R() * 40 | 0},${0.3 + R() * 0.6})`;
      const r = 0.5 + R() * R() * 6;
      g.beginPath(); g.arc(R() * w, R() * h, r, 0, 7); g.fill();
    }
    for (let k = 0; k < 30; k++) { g.strokeStyle = `rgba(20,20,20,${R() * 0.5})`; g.lineWidth = 1; const x = R() * w; g.beginPath(); g.moveTo(x, R() * h); g.lineTo(x + (R() - 0.5) * 80, R() * h); g.stroke(); }
    const t = tex(c); t.wrapT = THREE.ClampToEdgeWrapping; return t;
  });
}

// ---------------------------------------------------------------- polycarbonate screen scratches (alpha)
export function screenTexture() {
  return cached('screen', () => {
    const R = prng(5), s = 512, c = canvas(s), g = c.getContext('2d');
    g.fillStyle = '#5a5a5a'; g.fillRect(0, 0, s, s);
    for (let k = 0; k < 500; k++) {
      g.strokeStyle = `rgba(255,255,255,${0.05 + R() * 0.25})`; g.lineWidth = 0.5 + R() * 0.8;
      const x = R() * s, y = R() * s, a = R() * 6.283, l = 4 + R() * 60;
      g.beginPath(); g.moveTo(x, y); g.lineTo(x + Math.cos(a) * l, y + Math.sin(a) * l); g.stroke();
    }
    // impact scuffs / spinner smacks
    for (let k = 0; k < 10; k++) {
      const x = R() * s, y = s * (0.6 + R() * 0.4), r = 6 + R() * 18;
      for (let j = 0; j < 14; j++) { const a = R() * 6.283; g.strokeStyle = 'rgba(255,255,255,0.5)'; g.beginPath(); g.moveTo(x, y); g.lineTo(x + Math.cos(a) * r * (0.5 + R()), y + Math.sin(a) * r * (0.5 + R())); g.stroke(); }
      const gr = g.createRadialGradient(x, y, 0, x, y, r); gr.addColorStop(0, 'rgba(255,255,255,0.6)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
      g.fillStyle = gr; g.beginPath(); g.arc(x, y, r, 0, 7); g.fill();
    }
    // grime at the bottom
    const gr = g.createLinearGradient(0, s, 0, s * 0.7); gr.addColorStop(0, 'rgba(160,150,130,0.9)'); gr.addColorStop(1, 'rgba(160,150,130,0)');
    g.fillStyle = gr; g.fillRect(0, s * 0.7, s, s * 0.3);
    return tex(c, { srgb: false });
  });
}

// ---------------------------------------------------------------- particles
export function softSprite(kind = 'smoke') {
  return cached('sprite' + kind, () => {
    const s = 128, c = canvas(s), g = c.getContext('2d');
    if (kind === 'smoke') {
      const R = prng(3), n = noiseField(s, 4, 4, 21), im = g.createImageData(s, s), d = im.data;
      for (let y = 0; y < s; y++) for (let x = 0; x < s; x++) {
        const dx = (x - s / 2) / (s / 2), dy = (y - s / 2) / (s / 2), r = Math.hypot(dx, dy);
        const a = Math.max(0, 1 - r) ** 1.4 * (0.45 + n[y * s + x] * 0.9);
        const i = (y * s + x) * 4; d[i] = d[i + 1] = d[i + 2] = 255; d[i + 3] = Math.min(255, a * 255);
      }
      g.putImageData(im, 0, 0); void R;
    } else if (kind === 'fire') {
      const n = noiseField(s, 4, 4, 77), im = g.createImageData(s, s), d = im.data;
      for (let y = 0; y < s; y++) for (let x = 0; x < s; x++) {
        const dx = (x - s / 2) / (s / 2), dy = (y - s / 2) / (s / 2), r = Math.hypot(dx * 1.1, dy);
        const a = Math.max(0, 1 - r) ** 1.2 * (0.5 + n[y * s + x] * 0.8);
        const i = (y * s + x) * 4; d[i] = 255; d[i + 1] = 255; d[i + 2] = 255; d[i + 3] = Math.min(255, a * 255);
      }
      g.putImageData(im, 0, 0);
    } else { // glow dot
      const gr = g.createRadialGradient(s / 2, s / 2, 0, s / 2, s / 2, s / 2);
      gr.addColorStop(0, 'rgba(255,255,255,1)'); gr.addColorStop(0.25, 'rgba(255,255,255,0.6)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
      g.fillStyle = gr; g.fillRect(0, 0, s, s);
    }
    const t = tex(c, { srgb: false }); t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping; return t;
  });
}

// ---------------------------------------------------------------- decals (per robot): name / number / stripes / logo
export function decalTexture(robot, w = 512, h = 256) {
  return cached('decal' + robot.id + (robot.name || ''), () => {
    const R = prng([...String(robot.id)].reduce((a, ch) => a * 31 + ch.charCodeAt(0), 7) >>> 0);
    const c = canvas(w, h), g = c.getContext('2d');
    const col = robot.colours || {};
    const acc = col.accent || '#ffffff', sec = col.secondary || '#111111';
    g.clearRect(0, 0, w, h);
    // racing stripes or chevrons
    const style = (robot.decals && (robot.decals.style || robot.decals[0])) || ['stripes', 'chevron', 'checker', 'flames', 'number'][Math.floor(R() * 5)];
    g.fillStyle = acc;
    if (style === 'stripes') { g.fillRect(0, h * 0.08, w, h * 0.09); g.fillRect(0, h * 0.83, w, h * 0.09); }
    else if (style === 'chevron') { for (let k = 0; k < 3; k++) { const x = w * 0.05 + k * h * 0.28; g.beginPath(); g.moveTo(x, h * 0.1); g.lineTo(x + h * 0.18, h * 0.5); g.lineTo(x, h * 0.9); g.lineTo(x + h * 0.1, h * 0.9); g.lineTo(x + h * 0.28, h * 0.5); g.lineTo(x + h * 0.1, h * 0.1); g.closePath(); g.fill(); } }
    else if (style === 'checker') { const q = h * 0.11; for (let y = 0; y < 2; y++) for (let x = 0; x < w / q; x++) if ((x + y) & 1) g.fillRect(x * q, y * q, q, q); }
    else if (style === 'flames') { for (let k = 0; k < 7; k++) { const y = h * (0.15 + k * 0.1); g.beginPath(); g.moveTo(0, y); g.quadraticCurveTo(w * 0.2, y - h * 0.08, w * (0.25 + R() * 0.15), y + h * 0.03); g.quadraticCurveTo(w * 0.15, y + h * 0.06, 0, y + h * 0.07); g.fill(); } }
    // name in stencil-ish caps
    const name = String(robot.name || robot.id).toUpperCase();
    g.font = `900 ${Math.round(h * 0.3)}px Impact, "Arial Black", "Arial Narrow", sans-serif`;
    g.textAlign = 'center'; g.textBaseline = 'middle';
    let fs = h * 0.3; while (g.measureText(name).width > w * 0.9 && fs > 10) { fs -= 2; g.font = `900 ${Math.round(fs)}px Impact, "Arial Black", sans-serif`; }
    g.lineWidth = Math.max(3, fs * 0.12); g.strokeStyle = sec; g.strokeText(name, w / 2, h * 0.5);
    g.fillStyle = acc; g.fillText(name, w / 2, h * 0.5);
    // wear: knock holes through the decal
    g.globalCompositeOperation = 'destination-out';
    for (let k = 0; k < 900; k++) { g.fillStyle = `rgba(0,0,0,${0.3 + R() * 0.7})`; const r = 0.5 + R() * R() * 4; g.beginPath(); g.arc(R() * w, R() * h, r, 0, 7); g.fill(); }
    for (let k = 0; k < 40; k++) { g.strokeStyle = 'rgba(0,0,0,0.8)'; g.lineWidth = 1 + R() * 2; const x = R() * w, y = R() * h; g.beginPath(); g.moveTo(x, y); g.lineTo(x + (R() - 0.5) * 120, y + (R() - 0.5) * 40); g.stroke(); }
    g.globalCompositeOperation = 'source-over';
    const t = tex(c); t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping; return t;
  });
}

/** big stenciled number/emblem disc for robot tops */
export function emblemTexture(text, fg = '#ffffff', bg = 'rgba(0,0,0,0)', s = 256) {
  return cached('emb' + text + fg + bg, () => {
    const R = prng(text.length * 77 + 3), c = canvas(s), g = c.getContext('2d');
    g.fillStyle = bg; g.fillRect(0, 0, s, s);
    g.strokeStyle = fg; g.lineWidth = s * 0.05; g.beginPath(); g.arc(s / 2, s / 2, s * 0.42, 0, 7); g.stroke();
    g.fillStyle = fg; g.font = `900 ${s * 0.42}px Impact, "Arial Black", sans-serif`; g.textAlign = 'center'; g.textBaseline = 'middle';
    g.fillText(text, s / 2, s * 0.53);
    g.globalCompositeOperation = 'destination-out';
    for (let k = 0; k < 400; k++) { g.fillStyle = `rgba(0,0,0,${R()})`; g.beginPath(); g.arc(R() * s, R() * s, R() * 2.5, 0, 7); g.fill(); }
    const t = tex(c); t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping; return t;
  });
}

/** tread strip for tracks / tyres (tiles along U) */
export function treadTexture() {
  return cached('tread', () => {
    const c = canvas(256, 64), g = c.getContext('2d');
    g.fillStyle = '#121212'; g.fillRect(0, 0, 256, 64);
    for (let x = 0; x < 256; x += 32) { g.fillStyle = '#2a2a2a'; g.fillRect(x + 4, 4, 18, 56); g.fillStyle = '#3a3a3a'; g.fillRect(x + 4, 4, 18, 6); }
    return tex(c);
  });
}
