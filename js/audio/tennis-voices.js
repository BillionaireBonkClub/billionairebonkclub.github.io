// AI SPORTS TENNIS voice profiles (docs/voice-api.md): every tennis speaker has its own voice, distinct from MMA's booth.
// Lines carry `who` = one of these keys (the caption + the voice); `speaker` stays the old slot for the HD/Kokoro paths.
// Vince Valentine (the AI Sports announcer) has no profile on purpose: the same voice across every sport.
export const TENNIS_VOICES = {
  hal: { name: 'Hal Brennan', short: 'HAL', role: 'Play-by-play', color: '#2be4ff', gender: 'm', locale: 'en-GB',
    prefer: ['Ryan', 'Thomas', 'George', 'Oliver', 'Arthur', 'Daniel', 'Brian'], rate: 0.96, pitch: 0.88, volume: 0.92, excite: 0.7, wps: 2.6, slot: 'rex' },
  tessa: { name: 'Tessa Quill', short: 'TESSA', role: 'Analyst', color: '#ffc940', gender: 'f', locale: 'en-GB',
    prefer: ['Sonia', 'Libby', 'Maisie', 'Hazel', 'Natasha', 'Emma'], rate: 1.0, pitch: 1.1, volume: 0.9, excite: 0.3, wps: 2.6, slot: 'nina' },
  ump: { name: 'Chair umpire', short: 'UMPIRE', role: 'Umpire', color: '#9ff0b8', gender: 'm', locale: 'en-AU',
    prefer: ['William', 'Liam', 'Connor', 'Mitchell', 'Steffan', 'Eric'], rate: 0.92, pitch: 1.0, volume: 0.85, excite: 0.05, wps: 2.4, slot: 'vince', style: 'announcer' },
  rep: { name: 'Juno Park', short: 'JUNO', role: 'Courtside reporter', color: '#ff7ab8', gender: 'f', locale: 'en-US',
    prefer: ['Jenny', 'Michelle', 'Ava', 'Emma', 'Ana', 'Clara'], rate: 1.06, pitch: 1.14, volume: 0.92, excite: 0.45, wps: 2.75, slot: 'nina' },
  // the two players of a match: robot voices (flat, low), told apart by pitch
  player0: { name: 'Player', short: 'PLAYER', role: 'Player', color: '#b9f6ff', robot: true, locale: 'en-US',
    prefer: ['Guy', 'Eric', 'Christopher', 'David', 'Mark'], rate: 0.94, pitch: 0.5, volume: 0.95, excite: 0.15, wps: 2.5, slot: 'rex' },
  player1: { name: 'Player', short: 'PLAYER', role: 'Player', color: '#ffd0a8', robot: true, locale: 'en-GB',
    prefer: ['Aria', 'Zira', 'Susan', 'Hazel', 'Natasha'], rate: 0.95, pitch: 0.72, volume: 0.95, excite: 0.15, wps: 2.5, slot: 'nina' },
  // the two coaches (each player's own): grounded, slower
  coach0: { name: 'Coach', short: 'COACH', role: 'Coach', color: '#c8a2ff', gender: 'm', locale: 'en-IE',
    prefer: ['Connor', 'Liam', 'William', 'Prabhat', 'Roger', 'Davis'], rate: 0.93, pitch: 0.8, volume: 0.9, excite: 0.35, wps: 2.5, slot: 'rex' },
  coach1: { name: 'Coach', short: 'COACH', role: 'Coach', color: '#8be28b', gender: 'f', locale: 'en-AU',
    prefer: ['Natasha', 'Molly', 'Catherine', 'Clara', 'Emily', 'Ana'], rate: 0.95, pitch: 0.96, volume: 0.9, excite: 0.35, wps: 2.5, slot: 'nina' },
};
