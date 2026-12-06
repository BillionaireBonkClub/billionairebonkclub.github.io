// The AI SPORTS emblem: an original retro-90s broadcast badge (chrome rim, blue disc, chunky italic "AI").
let uid = 0;
export function emblemSVG(cls = '') {
  const u = 'em' + (++uid);
  return `<svg class="${cls}" viewBox="0 0 400 400" xmlns="http://www.w3.org/2000/svg" aria-label="AI Sports">
  <defs>
    <linearGradient id="${u}rim" x1="0" y1="0" x2="0.2" y2="1">
      <stop offset="0" stop-color="#ffffff"/><stop offset=".22" stop-color="#c9d3e3"/><stop offset=".44" stop-color="#5b667c"/>
      <stop offset=".5" stop-color="#1d2433"/><stop offset=".56" stop-color="#e8eef8"/><stop offset=".78" stop-color="#8d98ad"/><stop offset="1" stop-color="#f4f7fc"/>
    </linearGradient>
    <linearGradient id="${u}rim2" x1="0" y1="1" x2="0" y2="0">
      <stop offset="0" stop-color="#ffffff"/><stop offset=".5" stop-color="#4a5468"/><stop offset="1" stop-color="#dfe6f2"/>
    </linearGradient>
    <radialGradient id="${u}disc" cx=".36" cy=".28" r=".85">
      <stop offset="0" stop-color="#4aa3ff"/><stop offset=".35" stop-color="#1557d6"/><stop offset=".75" stop-color="#062a86"/><stop offset="1" stop-color="#020d3a"/>
    </radialGradient>
    <linearGradient id="${u}chrome" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0" stop-color="#ffffff"/><stop offset=".3" stop-color="#e9f4ff"/><stop offset=".49" stop-color="#9fc4ef"/>
      <stop offset=".51" stop-color="#2d4f86"/><stop offset=".66" stop-color="#8fb6e6"/><stop offset="1" stop-color="#ffffff"/>
    </linearGradient>
    <linearGradient id="${u}side" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#0a1d4d"/><stop offset="1" stop-color="#000615"/></linearGradient>
    <linearGradient id="${u}sweep" x1="0" y1="0" x2="1" y2="0">
      <stop offset="0" stop-color="#fff" stop-opacity="0"/><stop offset=".45" stop-color="#fff" stop-opacity="0"/><stop offset=".5" stop-color="#fff" stop-opacity=".95"/>
      <stop offset=".55" stop-color="#fff" stop-opacity="0"/><stop offset="1" stop-color="#fff" stop-opacity="0"/>
    </linearGradient>
    <clipPath id="${u}clip"><circle cx="200" cy="200" r="150"/></clipPath>
    <filter id="${u}glow" x="-30%" y="-30%" width="160%" height="160%"><feGaussianBlur stdDeviation="6" result="b"/><feMerge><feMergeNode in="b"/><feMergeNode in="SourceGraphic"/></feMerge></filter>
  </defs>
  <circle cx="200" cy="200" r="194" fill="#01040d"/>
  <circle cx="200" cy="200" r="186" fill="url(#${u}rim)"/>
  <circle cx="200" cy="200" r="168" fill="url(#${u}rim2)"/>
  <circle cx="200" cy="200" r="158" fill="#020818"/>
  <circle cx="200" cy="200" r="152" fill="url(#${u}disc)"/>
  <g clip-path="url(#${u}clip)" opacity=".55">
    <g stroke="#7fc6ff" stroke-width="1" opacity=".35">
      ${Array.from({ length: 9 }, (_, i) => `<line x1="40" y1="${230 + i * i * 2.4}" x2="360" y2="${230 + i * i * 2.4}"/>`).join('')}
      ${Array.from({ length: 13 }, (_, i) => `<line x1="200" y1="226" x2="${-160 + i * 60}" y2="420"/>`).join('')}
    </g>
    <path d="M30 262 C 120 220, 250 170, 380 90" stroke="#2be4ff" stroke-width="7" fill="none" filter="url(#${u}glow)"/>
    <path d="M30 282 C 130 240, 260 194, 380 120" stroke="#ff3448" stroke-width="4" fill="none" opacity=".9"/>
  </g>
  <circle cx="200" cy="200" r="152" fill="none" stroke="#9fd4ff" stroke-opacity=".35" stroke-width="2"/>
  <g class="em-letters" transform="translate(200 214) skewX(-14)" font-family="Impact, 'Arial Black', 'Bahnschrift', sans-serif" font-size="186" text-anchor="middle" letter-spacing="-4">
    ${Array.from({ length: 10 }, (_, i) => `<text x="${10 - i}" y="${62 + 10 - i}" fill="url(#${u}side)">AI</text>`).join('')}
    <text x="0" y="62" fill="none" stroke="#000a24" stroke-width="12" stroke-linejoin="round">AI</text>
    <text x="0" y="62" fill="url(#${u}chrome)">AI</text>
    <text x="0" y="62" fill="none" stroke="#ffffff" stroke-opacity=".7" stroke-width="1.5">AI</text>
  </g>
  <g clip-path="url(#${u}clip)"><rect class="em-sweep" x="-400" y="0" width="400" height="400" fill="url(#${u}sweep)" transform="skewX(-20)"/></g>
  <g fill="#e9f1ff" font-family="Bahnschrift, 'Arial Narrow', sans-serif" font-weight="700" font-size="15" letter-spacing="5">
    <path id="${u}arc" d="M 72 200 A 128 128 0 0 1 328 200" fill="none"/>
  </g>
  <circle cx="200" cy="200" r="177" fill="none" stroke="#fff" stroke-opacity=".5" stroke-width="1"/>
  ${[0, 45, 90, 135, 180, 225, 270, 315].map(a => `<circle cx="${200 + Math.cos(a * Math.PI / 180) * 177}" cy="${200 + Math.sin(a * Math.PI / 180) * 177}" r="3.4" fill="#1d2433" stroke="#fff" stroke-opacity=".7"/>`).join('')}
</svg>`;
}
