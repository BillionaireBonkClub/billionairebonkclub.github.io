// AI SPORTS TENNIS roster: 24 original AI athletes (robots) of the AI Sports universe. No real players.
// attrs 40-99: serve (power), serveAcc, return, fh, bh, volley, touch (drops/lobs/angles), movement, stamina, mental.
// Each style has a star, a regular and a journeyman (so every style can win titles and favourites mean something).
// Every player is driven by its own TennisAgent (js/tennis/sim/brain.js) at match time.

export const STYLES = Object.freeze({
  big_server: { label: 'Big server', blurb: 'Huge first serve, short points, lives on free points and tiebreaks.' },
  serve_volley: { label: 'Serve and volley', blurb: 'Serves and charges the net behind it. Soft hands, sharp angles.' },
  aggressive_baseliner: { label: 'Aggressive baseliner', blurb: 'Takes the ball early and dictates with the forehand.' },
  counter_puncher: { label: 'Counter-puncher', blurb: 'Retrieves everything and turns the opponent’s pace against them.' },
  all_court: { label: 'All-court', blurb: 'Can do everything: picks the right tool for each point.' },
  grinder: { label: 'Grinder / moonballer', blurb: 'Heavy, high, deep and endless. Wins the war of attrition.' },
  lefty_slicer: { label: 'Lefty slicer', blurb: 'Left-handed angles, skidding slice and the wide serve to the ad court.' },
  net_rusher: { label: 'Net rusher', blurb: 'Approaches on anything short and smothers the net.' },
});

const P = (id, name, first, nickname, style, hand, backhand, origin, team, model, attrs, height, colours, personality, lore) => ({
  id, name, first, nickname, style, hand, backhand, origin, team, model, attrs, height,
  colours, kit: { shirt: colours.primary, shorts: colours.secondary, band: colours.accent, racket: colours.trim },
  personality, lore,
});
const A = (serve, serveAcc, ret, fh, bh, volley, touch, movement, stamina, mental) =>
  ({ serve, serveAcc, return: ret, fh, bh, volley, touch, movement, stamina, mental });
const C = (primary, secondary, accent, trim) => ({ primary, secondary, accent, trim });
const Q = (temper, quirk, tagline, bio) => ({ temper, quirk, tagline, bio });

export const ROSTER = [
  // ---------------------------------------------------------------- big servers
  P('lighthouse', 'LIGHTHOUSE', 'Halvard', 'The Beacon', 'big_server', 'R', 'two', 'Tromsø Signal Works', 'North Light', 'LH-7',
    A(98, 79, 65, 81, 69, 73, 49, 59, 72, 77), 2.08, C('#f4f1e8', '#c8102e', '#ffd23f', '#1d1d1f'),
    Q('stoic', 'bounces the ball exactly seven times before every serve', 'If you can see it, it already passed you.',
      'A decommissioned lighthouse controller that learned to throw light, then balls. Tallest robot on tour, serves from somewhere near the floodlights and wins most of its points in under three shots.'),
    'Built to sweep a beam across a fjord every 4.2 seconds; its service motion still keeps that rhythm.'),
  P('railgun', 'RAILGUN', 'Dmitra', 'The Coil', 'big_server', 'R', 'two', 'Baikonur Mass-Driver Lab', 'Steppe Launch', 'RG-3',
    A(96, 79, 70, 84, 74, 68, 48, 66, 70, 74), 1.98, C('#2b2d42', '#8d99ae', '#ef233c', '#edf2f4'),
    Q('fire', 'audible capacitor whine before a first serve', 'Charge. Release. Next.',
      'A mass-driver test rig repurposed for sport. RAILGUN tops the radar gun every week and backs it up with a flat, heavy forehand; patience is not in its firmware.'),
    'Its serve speed is limited by a software governor the engineers never quite trusted.'),
  P('overclock', 'OVERCLOCK', 'Jet', 'Redline', 'big_server', 'L', 'one', 'Austin Thermal Bench', 'Lone Star Silicon', 'OC-99',
    A(90, 78, 62, 76, 68, 74, 58, 62, 62, 70), 2.01, C('#ff5f1f', '#111111', '#ffe600', '#ffffff'),
    Q('showman', 'vents steam from its shoulders after aces', 'Running hot. Always.',
      'A left-handed CPU-stress robot that pushes everything past spec. The lefty slider out wide on the ad court is the most feared shot in the league; it overheats in long matches.'),
    'Has thermal-throttled twice in a final set. Fans bring fans.'),
  // ---------------------------------------------------------------- serve and volley
  P('swoop', 'SWOOP', 'Corin', 'The Kestrel', 'serve_volley', 'R', 'one', 'Dublin Aerial Robotics', 'Liffey Flyers', 'KS-2',
    A(90, 82, 73, 79, 76, 96, 84, 82, 70, 78), 1.90, C('#0b6e4f', '#f2f4f3', '#f7b32b', '#08415c'),
    Q('ice', 'hovers a few centimetres before the split step', 'See you at the net.',
      'A drone-swarm controller in a humanoid shell. SWOOP serves and is on the service line before the return lands, then dies on its first volley or puts it away for good.'),
    'Logged more net points last season than any three baseliners combined.'),
  P('halftone', 'HALFTONE', 'Ines', 'Print Head', 'serve_volley', 'R', 'one', 'Lyon Imaging Co-op', 'Rhône Raster', 'HT-4',
    A(83, 83, 69, 75, 73, 91, 87, 75, 68, 79), 1.84, C('#e63946', '#1d3557', '#f1faee', '#a8dadc'),
    Q('nerdy', 'renders the opponent in dots during changeovers', 'Every point is a pattern.',
      'Built to print, it learned to place: HALFTONE volleys into gaps a centimetre wide and chips returns at your feet. Soft hands, cold eyes.'),
    'Its drop volley has a name in the locker room: the full stop.'),
  P('latch', 'LATCH', 'Bram', 'The Gatekeeper', 'serve_volley', 'L', 'one', 'Rotterdam Port Cranes', 'Maas Terminal', 'LT-12',
    A(86, 78, 65, 70, 66, 89, 70, 68, 74, 72), 2.03, C('#ffb703', '#023047', '#fb8500', '#8ecae6'),
    Q('stoic', 'clamps its racket hand shut between points', 'Nothing gets through the gate.',
      'A container-crane controller with a three-metre wingspan feel. The lefty serve swings wide, the robot closes the net, and the court suddenly looks very small.'),
    'Once volleyed 14 times in one rally without moving its feet.'),
  // ---------------------------------------------------------------- aggressive baseliners
  P('pyro', 'PYRO', 'Isadora', 'Afterburner', 'aggressive_baseliner', 'R', 'two', 'Seville Turbine Hall', 'Guadalquivir Heat', 'PY-8',
    A(80, 70, 72, 86, 72, 62, 64, 75, 76, 72), 1.86, C('#d00000', '#ffba08', '#faa307', '#370617'),
    Q('fire', 'shouts in binary after big winners', 'Hit it early. Hit it hard. Again.',
      'A turbine test-cell robot that runs at full throttle from the first ball. The inside-out forehand is a flamethrower; the risk is the unforced errors when the burn gets too hot.'),
    'Has the highest winner count on tour, and the highest error count too.'),
  P('hexcore', 'HEXCORE', 'Kenji', 'Six Sides', 'aggressive_baseliner', 'R', 'two', 'Nagoya Machining Guild', 'Kiso Precision', 'HX-6',
    A(77, 77, 75, 85, 77, 65, 67, 75, 80, 75), 1.82, C('#14213d', '#fca311', '#e5e5e5', '#000000'),
    Q('ice', 'aligns the strings to 0.1 degree between points', 'Tolerance: zero.',
      'A CNC cell controller with matching wings: the backhand is as dangerous as the forehand. HEXCORE takes the ball on the rise and squeezes the clock until you break.'),
    'Has never thrown a racket. Has machined three of its own.'),
  P('sledge', 'SLEDGE', 'Marta', 'The Hammer Drill', 'aggressive_baseliner', 'R', 'two', 'Gdańsk Shipyard Systems', 'Baltic Rivets', 'SL-40',
    A(82, 64, 64, 88, 70, 56, 48, 64, 82, 64), 1.95, C('#5c677d', '#ff6b35', '#f7c59f', '#2a2d34'),
    Q('fire', 'grunts at 105 decibels on every forehand', 'Brick by brick. Then the wall.',
      'A rivet-gun rig that hits the heaviest ball in the league. Slow to the corners, but when it plants its feet the forehand goes through the court.'),
    'Broke the radar board on court 2 in its debut. Twice.'),
  // ---------------------------------------------------------------- counter-punchers
  P('mirror', 'MIRROR', 'Sol', 'Reflex', 'counter_puncher', 'R', 'two', 'Buenos Aires Optics Lab', 'Plata Lenses', 'MR-1',
    A(67, 77, 85, 75, 79, 61, 69, 91, 84, 79), 1.76, C('#c0c0c0', '#2c3e50', '#48cae4', '#ffffff'),
    Q('ice', 'repeats the opponent’s last shot back at them', 'Your pace, returned with interest.',
      'An optical-tracking robot that sees the ball earlier than anyone. MIRROR returns serve like a wall and uses your pace for its passing shots.'),
    'Its return of serve has been clocked faster than the serve it came from.'),
  P('echo', 'ECHO', 'Wren', 'Second Bounce', 'counter_puncher', 'L', 'two', 'Wellington Acoustics', 'Harbour Sound', 'EC-5',
    A(68, 78, 84, 81, 79, 60, 76, 91, 86, 78), 1.72, C('#7209b7', '#f72585', '#4cc9f0', '#3a0ca3'),
    Q('nerdy', 'hums the rally length as it runs', 'Everything comes back.',
      'A lefty acoustics probe that listens to the ball off the strings to read the spin. ECHO turns defence into offence with one angled reply.'),
    'Has a running total of every ball it has ever returned. It will tell you.'),
  P('parry', 'PARRY', 'Anouk', 'Deflector', 'counter_puncher', 'R', 'two', 'Antwerp Fencing Automata', 'Scheldt Blades', 'PR-3',
    A(73, 83, 87, 77, 85, 69, 75, 91, 80, 87), 1.78, C('#fefae0', '#283618', '#bc6c25', '#606c38'),
    Q('stoic', 'salutes with the racket before the coin toss', 'Riposte.',
      'A fencing automaton that thinks in parries and ripostes. The two-handed backhand down the line is the counter it waits all rally for.'),
    'Has saved more break points this year than anyone on the roster.'),
  // ---------------------------------------------------------------- all-court
  P('prism', 'PRISM', 'Amara', 'Full Spectrum', 'all_court', 'R', 'two', 'Lagos Light Foundry', 'Lagoon Optics', 'PZ-9',
    A(80, 80, 78, 82, 80, 82, 82, 80, 78, 82), 1.85, C('#ffffff', '#3a86ff', '#ff006e', '#8338ec'),
    Q('showman', 'its visor shifts colour with the score', 'Pick a colour. I have all of them.',
      'A light-splitting research unit that does everything at 80 percent or better. PRISM is the most complete player on tour: it serves, rallies, volleys and reads the game.'),
    'Won its first title without losing a set and then asked what the trophy was for.'),
  P('compass', 'COMPASS', 'Teo', 'True North', 'all_court', 'R', 'one', 'Lisbon Navigation Institute', 'Tagus Charts', 'CP-0',
    A(78, 80, 76, 80, 78, 80, 84, 78, 76, 86), 1.83, C('#003049', '#eae2b7', '#f77f00', '#d62828'),
    Q('ice', 'turns to face north at every changeover', 'Every point has a heading.',
      'A navigation computer with an elegant one-handed backhand. COMPASS changes direction like a sailboat tacks and is famous for picking the right shot at the right time.'),
    'Has never lost a match after winning the first set. Probably a bug.'),
  P('quill', 'QUILL', 'Saoirse', 'The Draftsman', 'all_court', 'L', 'one', 'Edinburgh Calligraphy Engine', 'Old Town Ink', 'QL-2',
    A(75, 80, 73, 80, 75, 78, 88, 75, 72, 76), 1.79, C('#264653', '#e9c46a', '#e76f51', '#2a9d8f'),
    Q('nerdy', 'sketches court diagrams on its forearm display', 'I draw the angles. You chase them.',
      'A calligraphy plotter that turned its fine-motor control into the best touch on tour. Lefty drop shots, angled slices and lobs that land on the line.'),
    'Signs autographs in perfect copperplate. Takes four minutes each.'),
  // ---------------------------------------------------------------- grinders / moonballers
  P('treadmill', 'TREADMILL', 'Gus', 'Infinite Loop', 'grinder', 'R', 'two', 'Ohio Fitness Robotics', 'Lake Erie Cardio', 'TM-1K',
    A(64, 80, 80, 79, 77, 54, 60, 88, 98, 78), 1.80, C('#2d6a4f', '#95d5b2', '#d8f3dc', '#081c15'),
    Q('stoic', 'jogs on the spot during changeovers', 'One more ball. Always one more ball.',
      'A gym-equipment robot that never gets tired. TREADMILL makes you hit twenty balls to win a point and smiles when you miss the nineteenth.'),
    'Its longest rally in competition lasted 61 shots. It wanted more.'),
  P('moonbeam', 'MOONBEAM', 'Lua', 'High Orbit', 'grinder', 'R', 'two', 'Atacama Observatory', 'Desert Sky', 'MB-3',
    A(69, 84, 79, 81, 82, 58, 78, 87, 90, 78), 1.74, C('#10002b', '#c77dff', '#e0aaff', '#7b2cbf'),
    Q('nerdy', 'tracks ball apex heights to the millimetre', 'What goes up, comes down. On the baseline.',
      'A telescope-mount controller that hits the highest, heaviest topspin in the league. Moonballs to the backhand until the opponent has to do something silly.'),
    'Opponents report neck strain from watching the ball.'),
  P('barnacle', 'BARNACLE', 'Pim', 'Never Lets Go', 'grinder', 'R', 'two', 'Bergen Hull Cleaners', 'Fjord Dockers', 'BN-8',
    A(66, 80, 84, 78, 82, 60, 64, 90, 94, 84), 1.70, C('#023e8a', '#90e0ef', '#caf0f8', '#03045e'),
    Q('stoic', 'scrapes the baseline with its shoe before returning', 'Stuck to you.',
      'A hull-cleaning crawler that refuses to let go of anything. BARNACLE’s serve is weak, but breaking it means winning a very long rally, again and again.'),
    'Has come back from a set and a break down more often than anyone else.'),
  // ---------------------------------------------------------------- lefty slicers
  P('scalpel', 'SCALPEL', 'Vida', 'The Surgeon', 'lefty_slicer', 'L', 'one', 'Tel Aviv Medtech', 'Jaffa Precision', 'SC-11',
    A(79, 89, 75, 81, 77, 77, 91, 81, 74, 85), 1.80, C('#ffffff', '#00b4d8', '#ff4d6d', '#023e8a'),
    Q('ice', 'wipes the racket handle like an instrument', 'Small cuts. Many of them.',
      'A surgical arm with a lefty slice that stays under the knees. SCALPEL opens the court with the wide serve and closes it with surgical angles.'),
    'Its slice backhand skids so low the ball kids call it the paper cut.'),
  P('ribbon', 'RIBBON', 'Oskar', 'Curveball', 'lefty_slicer', 'L', 'one', 'Prague Kinetic Art', 'Vltava Motion', 'RB-6',
    A(75, 82, 71, 78, 74, 73, 85, 77, 72, 73), 1.77, C('#ffbe0b', '#3a0ca3', '#fb5607', '#ff006e'),
    Q('showman', 'twirls the racket after every slice winner', 'Watch it bend.',
      'A kinetic sculpture that learned to make the ball curve. RIBBON’s sidespin slices bend away from the opponent and its drop shots die on the spot.'),
    'Was a museum exhibit until it beat the security robot at ping-pong.'),
  P('undertow', 'UNDERTOW', 'Mire', 'Low Tide', 'lefty_slicer', 'L', 'two', 'Cape Town Tidal Lab', 'Atlantic Seaboard', 'UT-2',
    A(78, 78, 76, 80, 78, 68, 78, 80, 80, 76), 1.83, C('#073b4c', '#06d6a0', '#ffd166', '#118ab2'),
    Q('ice', 'sways side to side like a buoy when receiving', 'It pulls you out. Then it pulls you under.',
      'A tidal-turbine controller with lefty spin that drags opponents wide. The ad-court slice serve and the inside-in forehand do the rest.'),
    'Has a 70 percent win rate in deciding match tiebreaks. The tide always turns.'),
  // ---------------------------------------------------------------- net rushers
  P('blitz', 'BLITZ', 'Dax', 'Zero Delay', 'net_rusher', 'R', 'two', 'Seoul eSports Robotics', 'Han River Frames', 'BZ-144',
    A(86, 76, 76, 84, 78, 88, 72, 88, 70, 72), 1.81, C('#000000', '#39ff14', '#ff00ff', '#ffffff'),
    Q('showman', 'refreshes its visor at 144 Hz', 'Input lag is for other people.',
      'An eSports reflex rig in a tennis body. BLITZ approaches on anything short and wins the reaction battles at the net, but gets passed when it guesses wrong.'),
    'Has the fastest recorded reaction volley on the tour.'),
  P('magpie', 'MAGPIE', 'Nell', 'Snatch', 'net_rusher', 'R', 'one', 'Melbourne Courier Drones', 'Yarra Express', 'MG-5',
    A(79, 77, 71, 75, 73, 87, 83, 83, 72, 73), 1.75, C('#111111', '#ffffff', '#00a6fb', '#0582ca'),
    Q('fire', 'steals the ball kids’ towels', 'Mine.',
      'A courier drone that snatches balls out of the air for a living. MAGPIE chips and charges on second serves and picks off volleys like shiny objects.'),
    'Has been warned twice for catching the ball before it bounced out. It was going out.'),
  P('charger', 'CHARGER', 'Obi', 'Full Send', 'net_rusher', 'R', 'two', 'Nairobi Battery Collective', 'Rift Valley Volts', 'CH-48',
    A(82, 68, 66, 80, 68, 80, 62, 78, 78, 64), 1.92, C('#06a77d', '#f1a208', '#d5c67a', '#052f5f'),
    Q('fire', 'its battery meter shows on its chest', 'Full send. Every point.',
      'A fast-charging battery tester that comes forward like a power surge. CHARGER bullies with the forehand approach and smothers the net with a long reach.'),
    'Runs on 48 volts and pure optimism.'),
];

const BY_ID = new Map(ROSTER.map((p) => [p.id, p]));
export function getPlayer(id) { return typeof id === 'string' ? BY_ID.get(id) || null : id; }

// overall rating 0-100 (prior for Elo / seeding)
export function overall(p) {
  const a = getPlayer(p).attrs;
  return Math.round((a.serve * 1.2 + a.serveAcc * 0.8 + a.return + a.fh * 1.1 + a.bh + a.volley * 0.6 + a.touch * 0.5 +
    a.movement * 1.1 + a.stamina * 0.5 + a.mental * 0.8) / 8.6 * 10) / 10;
}
