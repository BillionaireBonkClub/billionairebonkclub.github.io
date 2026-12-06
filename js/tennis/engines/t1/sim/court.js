// Court geometry (metres). Origin = court centre on the ground; x across, z along (net at z = 0), y up.
export const COURT = Object.freeze({
  L: 11.885,        // half length (baseline |z|)
  W: 4.115,         // singles half width
  WD: 5.485,        // doubles half width (not in play)
  SL: 6.40,         // service line distance from the net
  NET_H: 0.914,     // net height at the centre strap
  NET_POST_H: 1.07, // net height at the posts
  NET_POST_X: 6.40, // posts (doubles posts; the court is drawn with doubles alleys)
});

// The box a server at end `serverEnd` (-1: server's baseline at z = -L) must hit, from the deuce or ad court.
// Deuce = the server's right-hand side. A server at z < 0 faces +z, so their right is -x: they stand at x < 0 and
// serve crosscourt into x > 0 on the far side.
export function serviceBox(serverEnd, deuce) {
  const sx = deuce ? -serverEnd : serverEnd;   // sign of the target box's x
  const sz = -serverEnd;                       // the box is on the other side
  return {
    x0: sx > 0 ? 0 : -COURT.W, x1: sx > 0 ? COURT.W : 0,
    z0: sz > 0 ? 0 : -COURT.SL, z1: sz > 0 ? COURT.SL : 0,
    sx, sz,
    stand: [-sx * 0.75, serverEnd * (COURT.L + 0.15)],
  };
}

export function isIn(x, z, receiverEnd) {
  // receiverEnd = sign of the receiving player's baseline
  return Math.abs(x) <= COURT.W && z * receiverEnd > 0 && Math.abs(z) <= COURT.L;
}

// net height at lateral position x (the net sags from 1.07 at the posts to 0.914 at the centre)
export function netHeightAt(x) {
  const a = Math.abs(x) / COURT.NET_POST_X;
  return COURT.NET_H + (COURT.NET_POST_H - COURT.NET_H) * (a > 1 ? 1 : a * a);
}
