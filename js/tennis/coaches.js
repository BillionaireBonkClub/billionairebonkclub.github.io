// AI SPORTS TENNIS coaches: 24 original behind-the-scenes coach robots, one per player. They never sit in the corner
// during a match (owner rule): they appear backstage, in training (career.js picks the weekly focus with them) and in
// interviews. Data only. Voice notes describe HOW each one talks (no catch-phrases): TSHOW maps them to speech profiles.
// colours = the player's kit colours (the coach wears the team kit); look = a distinct coach-robot body.
import { ROSTER, getPlayer } from './roster.js';

export const SPECIALITIES = Object.freeze({
  serve: { label: 'Serve', blurb: 'Toss, rhythm, placement under pressure.' },
  fitness: { label: 'Fitness', blurb: 'Legs, lungs, recovery and staying healthy.' },
  mental: { label: 'Mental', blurb: 'Big points, nerves, resetting after a bad game.' },
  tactics: { label: 'Tactics', blurb: 'Scouting files, patterns, the plan for each opponent.' },
  net: { label: 'Net play', blurb: 'Approaches, volleys, closing the net and the smash.' },
});

// id, first, last, player, speciality, temper, blurb, body, head, extras, voice [gender, pitch, rate, accent, tone, notes], bio
const K = (id, first, last, player, speciality, temper, blurb, body, head, extras, voice, bio) => ({
  id, first, last, name: `${first} ${last}`, player, speciality, personality: { temper, blurb },
  body, head, extras, voice: { gender: voice[0], pitch: voice[1], rate: voice[2], accent: voice[3], tone: voice[4], notes: voice[5] }, bio,
});

const LIST = [
  K('coach-varg', 'Ingrid', 'Varg', 'lighthouse', 'mental', 'calm', 'Speaks in short, level sentences; never raises the volume.',
    'tall', 'lens', ['long coat', 'clipboard'], ['f', 0.92, 0.88, 'en-GB', 'low and even', 'long pauses, counts things out, says the score before the advice'],
    'Ran night-shift traffic control for a fjord harbour. Keeps LIGHTHOUSE calm when the serve stops landing.'),
  K('coach-oduya', 'Pavel', 'Oduya', 'railgun', 'tactics', 'fiery', 'Talks fast, taps the tablet, wants the point over in three shots.',
    'broad', 'visor', ['tablet', 'headset'], ['m', 0.86, 1.12, 'en-US', 'clipped and urgent', 'rapid bursts, numbers first, rarely finishes a sentence slowly'],
    'A launch-schedule optimiser who sees every rally as a countdown. Built RAILGUN\'s first-strike patterns.'),
  K('coach-reyes-kalt', 'Mara', 'Reyes-Kalt', 'overclock', 'fitness', 'warm', 'Laughs easily, worries about heat, carries cooling packs everywhere.',
    'compact', 'dome', ['cooling vest', 'stopwatch'], ['f', 1.08, 1.02, 'en-US', 'bright and chatty', 'friendly, asks questions back, talks about temperature and recovery'],
    'Thermal engineer turned trainer. Her job is to keep OVERCLOCK under the redline in a third set.'),
  K('coach-fenwick', 'Tobias', 'Fenwick', 'swoop', 'net', 'old_school', 'Believes every point should end at the net; talks about angles like poetry.',
    'slim', 'visor', ['flat cap', 'chalk'], ['m', 0.95, 0.94, 'en-IE', 'soft and lilting', 'unhurried, describes shots with his hands, warm humour'],
    'An old aerial-display pilot. Taught SWOOP to close the net before the returner has finished swinging.'),
  K('coach-delacroix', 'Amandine', 'Delacroix', 'halftone', 'tactics', 'analytical', 'Precise, quiet, quotes percentages to one decimal place.',
    'slim', 'lens', ['notebook', 'reading glasses'], ['f', 1.0, 0.92, 'en-GB', 'crisp and precise', 'measured, clause by clause, corrects herself to be exact'],
    'A print-registration specialist. Finds the centimetre-wide gaps HALFTONE volleys into.'),
  K('coach-brandt', 'Joost', 'Brandt', 'latch', 'serve', 'dry', 'Deadpan; says one thing and lets it sit.',
    'broad', 'block', ['hi-vis vest', 'radio'], ['m', 0.8, 0.86, 'en-GB', 'deep and dry', 'few words, flat delivery, the joke is always hidden'],
    'Crane foreman. Drilled LATCH\'s lefty slice serve until it swung like a load on a cable.'),
  K('coach-almonte', 'Rocio', 'Almonte', 'pyro', 'mental', 'fiery', 'Passionate and loud in practice, gentle after losses.',
    'compact', 'visor', ['track jacket', 'whistle'], ['f', 1.05, 1.08, 'en-US', 'passionate', 'rising energy, short exclamations, switches to soft and slow when consoling'],
    'Former turbine-hall supervisor who learned to manage fire. Channels PYRO\'s temper into first strikes.'),
  K('coach-sakamoto', 'Ren', 'Sakamoto', 'hexcore', 'tactics', 'calm', 'Polite, exact, believes in repetition.',
    'slim', 'lens', ['apron', 'gauge'], ['m', 0.98, 0.9, 'en-US', 'quiet and exact', 'polite, numbered steps, never interrupts'],
    'A machining-tolerance inspector. Plans HEXCORE\'s rallies like toolpaths: same groove, every ball.'),
  K('coach-kowal-hale', 'Danuta', 'Kowal-Hale', 'sledge', 'fitness', 'old_school', 'No-nonsense; believes the legs win what the forehand starts.',
    'broad', 'block', ['weighted vest', 'rope'], ['f', 0.9, 1.0, 'en-GB', 'gruff and warm', 'blunt, practical, the occasional dry compliment'],
    'Shipyard rigger. Built SLEDGE\'s engine so the big forehand still lands in the third set.'),
  K('coach-ibarra', 'Lucio', 'Ibarra', 'mirror', 'mental', 'warm', 'Philosophical, talks about patience as a weapon.',
    'tall', 'dome', ['scarf', 'notebook'], ['m', 0.94, 0.86, 'en-US', 'warm and reflective', 'slow, smiling delivery, asks the player what they felt'],
    'An optics researcher who loves long problems. Teaches MIRROR to wait for the ball it wants.'),
  K('coach-tane', 'Hemi', 'Tane', 'echo', 'net', 'calm', 'Gentle, rhythmic; pushes ECHO to finish points forward.',
    'compact', 'lens', ['headphones', 'tuning fork'], ['m', 1.0, 0.92, 'en-AU', 'gentle and rhythmic', 'musical cadence, encouraging, uses sound metaphors'],
    'Acoustic engineer. Wants the counter-puncher to finish at the net once the opponent is out of position.'),
  K('coach-vandermeer', 'Sanne', 'Vandermeer', 'parry', 'tactics', 'analytical', 'Fencing logic: feint, read, riposte.',
    'slim', 'visor', ['fencing mask (on the bench)', 'tablet'], ['f', 1.02, 0.96, 'en-GB', 'sharp and composed', 'short logical chains: if this, then that; rarely emotional'],
    'A fencing-automaton designer. Turns PARRY\'s defence into counter-attacks by reading the opponent\'s tells.'),
  K('coach-adebayo', 'Kemi', 'Adebayo', 'prism', 'serve', 'warm', 'Big laugh, bigger standards; loves a clean first serve.',
    'tall', 'dome', ['sunglasses', 'towel'], ['f', 1.06, 1.0, 'en-GB', 'rich and upbeat', 'confident, playful, emphasises key words'],
    'A light-foundry founder. Keeps PRISM\'s all-court game anchored by a reliable first serve.'),
  K('coach-carvalho', 'Duarte', 'Carvalho', 'compass', 'mental', 'calm', 'Navigator\'s calm: always knows where the match is going.',
    'tall', 'lens', ['sextant charm', 'cardigan'], ['m', 0.88, 0.88, 'en-GB', 'deep and steady', 'patient, uses bearings and headings as images'],
    'Former navigation instructor. Keeps COMPASS steady on the big points.'),
  K('coach-mccrae', 'Fiona', 'McCrae', 'quill', 'net', 'dry', 'Wry and quick; thinks the drop volley is an art form.',
    'slim', 'visor', ['ink-stained gloves', 'flask'], ['f', 1.04, 1.04, 'en-GB', 'quick and wry', 'dry jokes, quick follow-ups, precise vocabulary'],
    'A calligraphy-robot programmer. Brings QUILL forward to finish with touch.'),
  K('coach-whitfield', 'Gus', 'Whitfield', 'treadmill', 'fitness', 'old_school', 'Counts reps out loud; trusts mileage.',
    'broad', 'block', ['stopwatch', 'whistle', 'cap'], ['m', 0.84, 0.98, 'en-US', 'gravelly and folksy', 'plain talk, sports-camp energy, repeats the drill names'],
    'A gym-equipment tester. Made TREADMILL the fittest robot on tour.'),
  K('coach-quispe', 'Alma', 'Quispe', 'moonbeam', 'tactics', 'analytical', 'Star charts and heat maps; talks softly but very fast.',
    'slim', 'lens', ['star map tablet', 'shawl'], ['f', 1.1, 1.06, 'en-US', 'soft and fast', 'quiet, data-rich, gets excited about patterns'],
    'Observatory scheduler. Plots MOONBEAM\'s high-ball patterns like orbits.'),
  K('coach-nordahl', 'Erik', 'Nordahl', 'barnacle', 'mental', 'dry', 'Says very little; the silence is the coaching.',
    'broad', 'dome', ['wool hat', 'thermos'], ['m', 0.82, 0.84, 'en-GB', 'low and sparse', 'minimal words, long gaps, sudden warmth'],
    'Hull-cleaning crew chief. Taught BARNACLE that the other robot always lets go first.'),
  K('coach-galil', 'Noa', 'Galil', 'scalpel', 'serve', 'analytical', 'Clinical; every serve has a target and a reason.',
    'slim', 'visor', ['surgical gloves', 'laser pointer'], ['f', 1.0, 0.98, 'en-US', 'clinical and calm', 'exact terms, short steps, a rare smile in the voice'],
    'A surgical-robot calibrator. Made SCALPEL\'s lefty serve the most accurate on tour.'),
  K('coach-hrubes', 'Karel', 'Hrubes', 'ribbon', 'net', 'fiery', 'Theatrical; wants the crowd on its feet.',
    'compact', 'dome', ['scarf', 'baton'], ['m', 1.04, 1.1, 'en-GB', 'theatrical', 'big gestures in the voice, rolls words, quick laughter'],
    'A kinetic-sculpture showman. Pushes RIBBON to finish its slice patterns at the net.'),
  K('coach-mokoena', 'Thandi', 'Mokoena', 'undertow', 'fitness', 'warm', 'Steady and kind; tides, breath and recovery.',
    'tall', 'lens', ['wetsuit jacket', 'water bottle'], ['f', 0.96, 0.92, 'en-GB', 'warm and steady', 'calm encouragement, breathing cues, ocean images'],
    'Tidal-lab diver. Keeps UNDERTOW fresh enough to drag rallies into deep water.'),
  K('coach-han', 'Jiwoo', 'Han', 'blitz', 'tactics', 'fiery', 'Speaks in frame counts; hates wasted inputs.',
    'compact', 'visor', ['gaming headset', 'energy drink'], ['n', 1.12, 1.14, 'en-US', 'hyped and fast', 'clipped gamer slang without catch-phrases, counts milliseconds'],
    'eSports analyst. Drills BLITZ\'s approach patterns until the reactions are automatic.'),
  K('coach-oconnell', 'Bridie', 'O\'Connell', 'magpie', 'net', 'warm', 'Cheeky, quick-witted, loves a stolen volley.',
    'slim', 'dome', ['courier bag', 'cap'], ['f', 1.12, 1.06, 'en-AU', 'cheeky and quick', 'teasing, fast, warm laugh, short punchlines'],
    'A courier dispatcher. Taught MAGPIE to chip, charge and snatch the volley.'),
  K('coach-kamau', 'Baraka', 'Kamau', 'charger', 'mental', 'calm', 'Big, calm presence; slows CHARGER down between points.',
    'broad', 'lens', ['battery pack', 'beads'], ['m', 0.86, 0.9, 'en-GB', 'deep and reassuring', 'slow, steady, reassuring repetition of the plan'],
    'Battery-collective elder. Keeps CHARGER\'s full-send game from burning out on the big points.'),
];

export const COACHES = Object.freeze(LIST.map((c) => {
  const p = getPlayer(c.player);
  const colours = { ...p.colours };
  return Object.freeze({
    id: c.id, name: c.name, first: c.first, last: c.last, player: c.player, speciality: c.speciality,
    personality: c.personality, colours, look: { body: c.body, head: c.head, ...colours, extras: c.extras.slice() },
    voice: c.voice, bio: c.bio, notes: [c.personality.blurb, c.voice.notes],
  });
}));
const BY_ID = new Map(COACHES.map((c) => [c.id, c]));
const BY_PLAYER = new Map(COACHES.map((c) => [c.player, c]));
export function getCoach(id) { return BY_ID.get(id) || null; }
export function coachFor(playerId) { return BY_PLAYER.get(typeof playerId === 'string' ? playerId : playerId?.id) || null; }
if (COACHES.length !== ROSTER.length || ROSTER.some((p) => !BY_PLAYER.has(p.id))) throw new Error('coaches: one coach per player');
