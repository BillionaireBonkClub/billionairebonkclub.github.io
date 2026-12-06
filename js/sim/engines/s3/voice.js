// FROZEN SEASON-3 COPY (see engines/s3/engine.js). NEVER EDIT.
// Phrase banks for the agents' inner monologue (thought / tactic / corner events).
// Each key has an 'any' pool plus pools per personality voice:
// cocky | cold | philosophical | wild | respectful.
// Placeholders: {opp} {tech} {hand} {other} {sub} {dir} {n} {zone}

const B = {
  // ---------- habit reads (the opponent's real, latent habits, once detected) ----------
  read_jab_drop: {
    any: ['His {hand} hand comes home low after the jab. Countering over it.', 'Jab, then the {hand} hand drops. Every time. Waiting on it.'],
    cocky: ['He drops the {hand} after every jab. Rookie mistake. I am cashing that in.', 'Jab, hand down, jab, hand down. Thanks for the invite, {opp}.'],
    cold: ['Pattern confirmed: {hand} hand drops after the jab. Counter loaded.', 'Jab retraction is slow on the {hand} side. Exploiting.'],
    philosophical: ['His jab leaves a door open on the {hand} side. I will walk through it.', 'Every jab he throws, the {hand} hand forgets to come home.'],
    wild: ['HE DROPS THE {hand} HAND! I SAW IT! Next jab I am swinging OVER it!', 'Jab, drop, jab, drop! Ha! Free real estate!'],
    respectful: ['Small flaw: his {hand} hand drops after the jab. I have to make him pay for it.', 'Good jab, but the {hand} hand comes back low. That is my opening.'],
  },
  read_shoot_backed: {
    any: ['Every time he touches the fence he shoots. Staying off the cage and sprawling early.'],
    cocky: ['Back him up and he panics into a shot. Predictable. Sprawl ready.', 'He shoots the second his back hits the fence. Cute.'],
    cold: ['Correlation: fence contact, then a level change. Hips back when he is on the cage.', 'Trigger identified: fence. Response: takedown. Sprawl primed.'],
    philosophical: ['A cornered animal reaches for the legs. I will not stand where he can reach.'],
    wild: ['Push him to the fence and he DIVES at my legs! Not today!'],
    respectful: ['He goes for the legs when he feels the fence. Smart, but I see it now.'],
  },
  read_slow_kicks: {
    any: ['He is slow to reset after he kicks. Countering the kick.', 'After every kick his guard is open for half a second.'],
    cocky: ['He kicks and then just stands there admiring it. Thanks.', 'Lazy recovery on the kicks. I am going to punch him right in the follow-through.'],
    cold: ['Kick recovery: 0.3 seconds slow. Counter window is open.', 'Post-kick guard is low. Return fire on every kick.'],
    philosophical: ['His kicks are strong, but the leg returns late. The answer lives in that late moment.'],
    wild: ['He kicks and goes to SLEEP for a second! I am gonna wake him up!'],
    respectful: ['Heavy kicks, but he is slow getting back to stance. I will counter those.'],
  },
  read_circle: {
    any: ['He only circles to his {dir}. Cutting that side off.', 'Always to the {dir}. Stepping across to close the exit.'],
    cocky: ['He circles {dir}, {dir}, {dir}. I could do this blindfolded. Cutting him off.'],
    cold: ['Lateral movement is one-directional: {dir}. Cutting the cage.', 'Escape route mapped. He goes {dir}. Closing it.'],
    philosophical: ['Water always runs the same way downhill. He always runs to his {dir}.'],
    wild: ['He keeps running {dir}! Nowhere to run, buddy! I am PARKED there!'],
    respectful: ['He likes moving to his {dir}. I need to step across and trap him.'],
  },
  read_chin_combo: {
    any: ['His chin comes up when he throws combinations. Counter in the middle of them.'],
    cocky: ['Throws three and his chin is in the air on the third. That is a gift.'],
    cold: ['Chin elevation during combinations. Counter on the second strike.'],
    philosophical: ['In the middle of his flurry he forgets his chin. I will remind him.'],
    wild: ['He throws a combo and his chin goes UP! Pop goes the robot!'],
    respectful: ['He opens up on his combinations. I just have to be brave and fire back.'],
  },
  read_overhand: {
    any: ['He loads up the big right before he throws it. I can see it coming.', 'The overhand is telegraphed. Slip and counter.'],
    cocky: ['He winds up that overhand like it is a cartoon. Slip, counter, smile.'],
    cold: ['Overhand tell: shoulder dips first. Slipping inside it.'],
    philosophical: ['A storm announces itself with thunder. His overhand announces itself with the shoulder.'],
    wild: ['I can SEE the big one coming from a mile away! Duck and BANG!'],
    respectful: ['That overhand is dangerous but he shows it early. Stay disciplined.'],
  },
  read_lead_leg: {
    any: ['His lead leg is heavy and he does not check. Chopping the calf.', 'He never lifts the lead leg to check. Leg kicks all night.'],
    cocky: ['Not one check yet. His lead leg is a buffet.', 'He plants that lead leg like a lamp post. Timber.'],
    cold: ['Zero checks on the lead leg. Calf kicks are free damage.', 'Lead leg weight-bearing and unchecked. Targeting it.'],
    philosophical: ['A tree that cannot bend will fall. His lead leg cannot bend.'],
    wild: ['HE DOES NOT CHECK! The leg is MINE!'],
    respectful: ['He is not checking the leg kicks. I have to keep investing there.'],
  },
  read_bites_feints: {
    any: ['He bites on every feint. Feint, then fire.', 'He flinches at the feint. Using it to set up the real one.'],
    cocky: ['I twitch, he panics. This is too easy.', 'He jumps at shadows. Feint, feint, BANG.'],
    cold: ['Feint response rate is high. Using feints to open the guard.'],
    philosophical: ['He fears the punch that never comes. That fear is my weapon.'],
    wild: ['Ha! He flinched again! I did not even throw anything!'],
    respectful: ['He is reacting to my feints. Make him guess, then go.'],
  },
  read_tired_guard: {
    any: ['His hands are dropping as he tires. Head shots are open.'],
    cocky: ['Hands at his waist now. Tired little robot.'],
    cold: ['Guard height degrading with fatigue. Target the head.'],
    philosophical: ['When the body tires, the hands forget their duty.'],
    wild: ['His hands are DOWN! He is cooked! Light him UP!'],
    respectful: ['He is tired and his guard is low. This is the moment to work.'],
  },
  read_straight_back: {
    any: ['He retreats in straight lines. Following him to the fence.'],
    cocky: ['He backs up in a straight line. Nobody taught him angles.'],
    cold: ['Retreat vector is linear. He will hit the fence in two steps.'],
    philosophical: ['He walks backward as if the cage has no end. It does.'],
    wild: ['He keeps backing straight up! Fence is RIGHT THERE, genius!'],
    respectful: ['He goes straight back under pressure. I can walk him onto the cage.'],
  },
  // ---------- what lands / what hurts ----------
  works: {
    any: ['The {tech} is landing clean. Going back to it.', '{tech} keeps finding the target. More of that.'],
    cocky: ['My {tech} is a heat-seeking missile. He cannot see it.', 'He has no answer for the {tech}. None.'],
    cold: ['{tech} connect rate is high. Increasing volume.', '{tech} is efficient. Repeat.'],
    philosophical: ['The {tech} finds its home. I will keep knocking on that door.'],
    wild: ['The {tech} is WORKING! Again! AGAIN!'],
    respectful: ['The {tech} is my best weapon tonight. Stay with it.'],
  },
  missing: {
    any: ['My {tech} keeps missing. Set it up first.', 'He reads the {tech}. Disguise it.'],
    cocky: ['Okay, the {tech} is not landing. Yet. Mixing it up.'],
    cold: ['{tech} accuracy is poor. Reducing usage.'],
    philosophical: ['The {tech} meets only air. Change the question.'],
    wild: ['Why will the {tech} not LAND?! Fine. Something else!'],
    respectful: ['He is defending the {tech} well. Credit to him. Need a setup.'],
  },
  danger: {
    any: ['His {tech} is what is hurting me. Defend it.', 'Watch the {tech}. That is his money shot tonight.'],
    cocky: ['Fine, his {tech} has some sting. It will not happen again.'],
    cold: ['Threat assessment: his {tech}. Shelling against it.'],
    philosophical: ['His {tech} carries real weight. Respect it, then defeat it.'],
    wild: ['Okay that {tech} HURTS! Do not get hit by that again, idiot!'],
    respectful: ['That {tech} is very good. I have to keep my guard up for it.'],
  },
  opp_shoots: {
    any: ['He wants takedowns. Hips back, stay off the fence.', 'He keeps changing levels. Sprawl first, strike second.'],
    cocky: ['He wants to wrestle because he cannot box with me. Sprawl and laugh.'],
    cold: ['Takedown frequency is high. Defensive priority: hips.'],
    philosophical: ['He wants the ground. I prefer the sky.'],
    wild: ['STOP GRABBING MY LEGS! Okay, sprawl, sprawl, sprawl!'],
    respectful: ['He is a strong wrestler. I have to respect the shot every second.'],
  },
  opp_kicks_legs: {
    any: ['He is chopping my legs. Checking those kicks now.'],
    cocky: ['He wants my legs? Come take them. I am checking.'],
    cold: ['Leg damage accumulating. Checks engaged.'],
    philosophical: ['He attacks the roots. I must lift them.'],
    wild: ['Stop kicking my LEGS! Next one I am checking!'],
    respectful: ['Good leg kicks. I need to start checking them.'],
  },
  my_legs: {
    any: ['Lead leg is damaged. Switching stance to protect it.'],
    cocky: ['Leg is barking. Switching stance. Still better than him.'],
    cold: ['Lead leg integrity low. Stance switch.'],
    philosophical: ['My lead leg is wounded. The other leg will lead.'],
    wild: ['My leg is SCREAMING! Switch it up, switch it up!'],
    respectful: ['He hurt my leg. Switch stance and keep fighting.'],
  },
  opp_legs: {
    any: ['His lead leg is buckling. Keep chopping it.', 'He is limping. The leg kicks are paying off.'],
    cocky: ['He is limping. I did that. Timber in three, two...'],
    cold: ['Opponent leg integrity failing. Continue.'],
    philosophical: ['The roots are cut. The tree sways.'],
    wild: ['He is LIMPING! Kick it off! KICK IT OFF!'],
    respectful: ['His leg is hurt. Keep investing in it.'],
  },
  // ---------- damage ----------
  hurt: {
    any: ['I am hurt. Hands up, survive this.', 'Head is spinning. Tie up, buy time.', 'Legs went. Move, clinch, anything.', 'That one got through. Shell up and breathe.'],
    cocky: ['Okay. Okay. That one rang the bell. Hands UP.', 'Lucky shot. Survive, reset, then embarrass him.'],
    cold: ['Head systems compromised. Defensive mode.', 'Balance error. Cover, clinch, recover.'],
    philosophical: ['The world tilts. Breathe. Survive this storm.'],
    wild: ['WHOA. Okay. Everything is spinning. Grab something!'],
    respectful: ['He got me good. Stay calm, cover up, recover.'],
  },
  opp_hurt: {
    any: ['He is hurt! Going for the finish.', 'He is wobbling. Jump on him now.', 'His legs are gone. Pour it on.', 'He felt that one. Do not let him breathe.'],
    cocky: ['He is gone! This is my highlight reel!', 'Look at those legs. Lights out time.'],
    cold: ['Target is compromised. Finishing sequence.', 'Opponent balance failing. End it.'],
    philosophical: ['The tree is falling. I only need to push.'],
    wild: ['HE IS HURT! GO GO GO GO!', 'PAYDAY IS HERE! SWING!'],
    respectful: ['He is hurt. I have to finish this now, cleanly.'],
  },
  scored_kd: {
    any: ['He is down! Follow him or let him up?'],
    cocky: ['Down he goes! Told everyone.'],
    cold: ['Knockdown achieved.'],
    philosophical: ['He has met the floor. Will he rise?'],
    wild: ['DOWN GOES {opp}! DOWN GOES {opp}!'],
    respectful: ['He is down. Do not get careless now.'],
  },
  got_up: {
    any: ['Back on my feet. Clear the head, stay smart.'],
    cocky: ['That is all you have got? I am up.'],
    cold: ['Rebooted. Resume.'],
    philosophical: ['I have fallen and I have risen. That is the whole of fighting.'],
    wild: ['I AM UP! I AM UP! Is that all?!'],
    respectful: ['Great shot. I am up. Back to work.'],
  },
  tired: {
    any: ['Gas tank is low. Pick the shots carefully.', 'Running out of air. Slow the pace.'],
    cocky: ['Bit tired. Still twice the robot he is.'],
    cold: ['Power reserves low. Efficiency mode.'],
    philosophical: ['The body is tired. The will is not.'],
    wild: ['So... tired... still... SWINGING!'],
    respectful: ['I am tired. He is tough. Stay disciplined.'],
  },
  opp_tired: {
    any: ['He is breathing hard. Push the pace now.', 'He is fading. Make him work every second.'],
    cocky: ['He is gassed already? Pathetic. Turning it up.'],
    cold: ['Opponent fatigue detected. Increasing pace.'],
    philosophical: ['His fire is burning low. I will add no fuel, only wind.'],
    wild: ['He is TIRED! Look at him! Push, push, PUSH!'],
    respectful: ['He is getting tired. My conditioning can win this.'],
  },
  // ---------- grappling ----------
  stuffed: {
    any: ['Takedown stuffed. Set it up with strikes next time.', 'He read the shot. Need to touch his head first.', 'Shot was too far out. Get closer before I change levels.'],
    cocky: ['He got lucky with that sprawl.'],
    cold: ['Takedown failed. Insufficient setup. Adjusting entry.'],
    philosophical: ['He would not fall. I must first make him stand on one leg.'],
    wild: ['How did he stop that?! Again!'],
    respectful: ['Good sprawl. I need to hide the shot better.'],
  },
  td_defended: {
    any: ['Stuffed his shot. Make him pay for trying.', 'Hips back, whizzer in. He is not taking me down.', 'Saw that level change coming a mile away.'],
    cocky: ['Ha, stuffed. Wrestle with me? No thanks.'],
    cold: ['Takedown denied.'],
    philosophical: ['He reached for my roots and found stone.'],
    wild: ['NOPE! Not going down! Not TODAY!'],
    respectful: ['Strong shot, but I stopped it. Stay focused.'],
  },
  td_success: {
    any: ['Got him down. Now pass and control.', 'He is on his back. Stay heavy, kill his hips.', 'Takedown. Now make him carry my weight.'],
    cocky: ['And down he goes. My world now.'],
    cold: ['Takedown complete. Establishing control.'],
    philosophical: ['On the ground, he must learn a new language.'],
    wild: ['TIMBER! He is DOWN!'],
    respectful: ['Takedown landed. Stay heavy, stay safe.'],
  },
  bottom: {
    any: ['On my back. Tie him up, look for the sweep.', 'Bottom position. Hips moving, get back up.', 'Underhook, wall-walk, up. Do not stay here.'],
    cocky: ['I am on bottom. Doesn\'t matter, I am still in charge.'],
    cold: ['Bottom position. Priority: stand up or sweep.'],
    philosophical: ['The bottom is not defeat. The roots are at the bottom too.'],
    wild: ['GET OFF ME! Gonna buck him off!'],
    respectful: ['He got me down. Calm, frame, and work up.'],
  },
  top: {
    any: ['On top. Posture up and drop elbows.', 'Top position. Control first, then damage.', 'Pin the wrist, find the angle, then hammer.'],
    cocky: ['Comfy up here. Time to rearrange his face.'],
    cold: ['Top control. Ground and pound protocol.'],
    philosophical: ['Gravity is my ally now.'],
    wild: ['I am ON TOP! Hammer time!'],
    respectful: ['Good position. Stay tight and work.'],
  },
  back_take: {
    any: ['He turned his back. Hooks in, hunting the neck.'],
    cocky: ['He gave me his back. Big mistake.'],
    cold: ['Back control acquired. Neck exposed.'],
    philosophical: ['He turned away from me. I will follow him into the dark.'],
    wild: ['I GOT HIS BACK! Choke, choke, choke!'],
    respectful: ['I have the back. Patience. Find the neck.'],
  },
  sub_try: {
    any: ['Locking up the {sub}.', 'I see the {sub}. Going for it.', 'His arm is loose. {sub}, now.'],
    cocky: ['{sub}. Tap now and save us both the time.'],
    cold: ['{sub} available. Executing.'],
    philosophical: ['The {sub} reveals itself. I only accept it.'],
    wild: ['{sub}! {sub}! SQUEEZE!'],
    respectful: ['{sub} is there. Tight and careful.'],
  },
  sub_escape: {
    any: ['Out of the {sub}. That was close.', 'Hand fight, posture, out. The {sub} is gone.', 'He had the {sub} deep. Not deep enough.'],
    cocky: ['A {sub}? On me? Adorable.'],
    cold: ['{sub} escaped. Resume.'],
    philosophical: ['I was caught, and I slipped free. Like water.'],
    wild: ['NOT TAPPING! NEVER TAPPING!'],
    respectful: ['Tight {sub}. Credit to him. I am out.'],
  },
  fence: {
    any: ['My back is on the fence. Circle out now.'],
    cocky: ['Fence behind me? I like it here. Kidding. Moving.'],
    cold: ['Fence contact. Lateral exit.'],
    philosophical: ['The cage is at my back. A wall is also a door.'],
    wild: ['Fence! Fence! Get OFF the fence!'],
    respectful: ['He walked me to the fence well. Angle out.'],
  },
  ahead: {
    any: ['I am winning this round. Keep it clean.', 'Up on the cards, I think. Do not get greedy.'],
    cocky: ['Winning this round easily. Do not even need to try.'],
    cold: ['Round projection: mine. Maintain.'],
    philosophical: ['The round leans my way. Do not lean with it.'],
    wild: ['I am WINNING! Keep it rolling!'],
    respectful: ['I think I am ahead. Keep working, stay safe.'],
  },
  behind: {
    any: ['I am losing this round. Need to take risks.', 'He is ahead on output. I have to turn it up.'],
    cocky: ['The judges must be blind but fine, I will make it obvious.'],
    cold: ['Round projection: lost. Increasing risk tolerance.'],
    philosophical: ['The round slips away. Only courage brings it back.'],
    wild: ['I am LOSING?! Not for long!'],
    respectful: ['He is doing better this round. I have to fight harder.'],
  },
  counter_land: {
    any: ['Counter {tech} landed. He walks into it.', 'Caught him coming in with the {tech}.'],
    cocky: ['Counter {tech}. He made that too easy.'],
    cold: ['Counter {tech}: connect. Repeat the trap.'],
    philosophical: ['He brought his own force. I only returned it with the {tech}.'],
    wild: ['GOTCHA! Counter {tech}!'],
    respectful: ['Clean counter {tech}. Do it again when he comes in.'],
  },
  feint_bite: {
    any: ['He bit on the feint. Fire!'],
    cocky: ['Feint. He bought it. Now the real one.'],
    cold: ['Feint accepted. Opening.'],
    philosophical: ['He answered a question I never asked.'],
    wild: ['HA! Fooled him!'],
    respectful: ['The feint worked. Now commit.'],
  },
  clinch_win: {
    any: ['The knees are landing in the clinch. Hold the plum.'],
    cocky: ['He hates the clinch. Knees for days.'],
    cold: ['Clinch is productive. Stay tied up.'],
    philosophical: ['In the embrace, the knee speaks.'],
    wild: ['KNEES! KNEES! KNEES!'],
    respectful: ['Clinch work is good. Keep the head down and knee.'],
  },
  opening: {
    any: ['Touch gloves. Find the range first.', 'First thirty seconds: read him.'],
    cocky: ['Let him feel my speed. Then let him feel everything else.', 'Easy night. Let us give them a show.'],
    cold: ['Calibrating range. Collecting data.', 'Observe. Measure. Then strike.'],
    philosophical: ['A fight is a conversation. Let him speak first.'],
    wild: ['LET\'S GOOOOO!', 'Bell rang, time to SWING!'],
    respectful: ['Good opponent. Stay sharp, respect the power.'],
  },
};

// game-plan lines (tactic events)
const PLAN = {
  kung_fu_flow: {
    any: ['Flow. Long kicks, never square.'],
  },
  pressure: {
    any: ['Pressure. Walk him down.'],
    cocky: ['Turning up the heat. He cannot handle me in his face.'],
    cold: ['Plan: forward pressure. Cut the cage.'],
    philosophical: ['Advance like the tide.'],
    wild: ['Forward! Forward! FORWARD!'],
    respectful: ['Time to press forward and make him work.'],
  },
  counter: {
    any: ['Counter mode. Let him lead.'],
    cocky: ['Let him come to me. He will regret it.'],
    cold: ['Plan: counter. Reacting only.'],
    philosophical: ['I will be still. He will make the mistake.'],
    wild: ['Come on, swing at me! I DARE you!'],
    respectful: ['Patient now. Let him come, then counter.'],
  },
  outpoint: {
    any: ['Outpoint him. Stick, move, stay safe.'],
    cocky: ['Just tag him and stroll. Easy money.'],
    cold: ['Plan: outpoint. Minimise risk.'],
    philosophical: ['Touch and vanish. Leave him chasing echoes.'],
    wild: ['Hit and run! Hit and RUN!'],
    respectful: ['Box smart. Score and stay out of trouble.'],
  },
  wrestle: {
    any: ['Wrestle. Get him down.'],
    cocky: ['He cannot wrestle. Time to prove it.'],
    cold: ['Plan: takedowns. Control the clock.'],
    philosophical: ['Bring him down to the earth.'],
    wild: ['TAKEDOWN TIME! Grab the legs!'],
    respectful: ['Wrestling is my edge here. Go to it.'],
  },
  clinch_work: {
    any: ['Clinch work. Tie him up and knee.'],
    cocky: ['Gonna hug him and knee him in the ribs. Romantic.'],
    cold: ['Plan: clinch. Close distance, knees and elbows.'],
    philosophical: ['Close the distance. Speak with elbows.'],
    wild: ['Grab him and KNEE him!'],
    respectful: ['Close the distance and work the clinch.'],
  },
  body_attack: {
    any: ['Go to the body. The head will follow.'],
    cocky: ['Ribs first, then his chin. In that order.'],
    cold: ['Plan: body attack. Drain his reserves.'],
    philosophical: ['Kill the body and the head will fall.'],
    wild: ['Body! Body! BODY!'],
    respectful: ['Invest in the body. It pays off later.'],
  },
  leg_attack: {
    any: ['Attack the legs. Take his base away.'],
    cocky: ['I am going to kick his legs until he sits down.'],
    cold: ['Plan: legs. Compromise mobility.'],
    philosophical: ['Cut the roots.'],
    wild: ['KICK HIS LEGS OFF!'],
    respectful: ['Leg kicks. Slow him down.'],
  },
  survive: {
    any: ['Survive. Clear the head.'],
    cocky: ['Tactical retreat. Totally on purpose.'],
    cold: ['Plan: survive. Defensive priority.'],
    philosophical: ['Bend, do not break.'],
    wild: ['Hold on, hold on, HOLD ON!'],
    respectful: ['Survive this. Stay calm.'],
  },
  finish: {
    any: ['Finish it. Now.'],
    cocky: ['Time to end this and pose for the cameras.'],
    cold: ['Plan: finish. Commit everything.'],
    philosophical: ['The ending has arrived. Greet it.'],
    wild: ['FINISH HIM! FINISH HIM!'],
    respectful: ['He is in trouble. Finish it clean.'],
  },
};


// ---------- v2: spectacular moves, ground progression, memory across fights ----------
const V2 = {
  spec_try: {
    any: ['{tech}. Give them something to remember.', 'He is set square. {tech}, now.'],
    cocky: ['Highlight reel time. {tech}.', 'Watch this. {tech}.'],
    cold: ['Low-probability, high-yield: {tech}. Executing.'],
    philosophical: ['The {tech} is a question he has never been asked.'],
    wild: ['{tech}! FOR THE CROWD!', 'Gonna try the {tech}! YEAH!'],
    respectful: ['Risky, but the {tech} is there. Commit.'],
  },
  spec_land: {
    any: ['The {tech} landed clean. He did not see it.', '{tech}. Right on the button.'],
    cocky: ['Did you SEE that {tech}? Put it on the poster.', 'Ten out of ten on the {tech}.'],
    cold: ['{tech}: connect. Damage significant.'],
    philosophical: ['The {tech} arrived like a falling leaf. Heavy leaf.'],
    wild: ['{tech}! {tech}! THEY ARE GOING CRAZY!'],
    respectful: ['That {tech} landed. Do not get greedy now.'],
  },
  spec_miss: {
    any: ['Missed the {tech}. Hands up, reset.', 'The {tech} hit air. He saw it.'],
    cocky: ['Missed. Still looked amazing.'],
    cold: ['{tech} missed. Exposure window. Recover guard.'],
    philosophical: ['The {tech} found only wind. So be it.'],
    wild: ['WHIFF! Okay, okay, again later!'],
    respectful: ['He read the {tech}. Fair enough. Back to basics.'],
  },
  flip: {
    any: ['Backflip out. He hit air.', 'Flipped out of range. Reset the distance.'],
    cocky: ['Backflip. Because I can.'],
    cold: ['Evasion: backflip. Range restored.'],
    philosophical: ['When the river is blocked, it goes over.'],
    wild: ['WHEEE! Missed me!'],
    respectful: ['Too close. Flip out, reset.'],
  },
  blitz_stop: {
    any: ['He comes in on straight lines. Kick him on the way in.'],
    cocky: ['He keeps running in. I keep my foot out. Simple.'],
    cold: ['Entry pattern detected. Stop-kick on the entry.'],
    philosophical: ['He rushes toward the door; I close it with my foot.'],
    wild: ['Run in again! I DARE you!'],
    respectful: ['He is blitzing in. Time the side kick on the entry.'],
  },
  escape: {
    any: ['Out from under. Better position.', 'Bridged out. Keep moving, keep framing.'],
    cocky: ['He thought he had me. Cute.'],
    cold: ['Position improved. Continue escape sequence.'],
    philosophical: ['The weight shifts. So do I.'],
    wild: ['GET OFF ME! Ha, out!'],
    respectful: ['Good escape. Keep working to the feet.'],
  },
  passed: {
    any: ['Passed to {gpos}. Heavy hips, pin him.', 'Into {gpos}. Now make him carry the weight.'],
    cocky: ['{gpos}. He has no idea where he is.'],
    cold: ['Position: {gpos}. Advancing.'],
    philosophical: ['Step by step, {gpos}. The mountain is climbed slowly.'],
    wild: ['{gpos}! I am climbing him like a ladder!'],
    respectful: ['Good pass to {gpos}. Stay tight.'],
  },
  mounted: {
    any: ['Mount. Posture up and let them rain.', 'Full mount. Make the ref take a look.'],
    cocky: ['Mounted. Sit back and enjoy the show.'],
    cold: ['Mount secured. Ground and pound protocol: maximum.'],
    philosophical: ['From the summit, everything below is mine.'],
    wild: ['MOUNT! MOUNT! Hammer TIME!'],
    respectful: ['Mount. Stay balanced, strike carefully.'],
  },
  got_passed: {
    any: ['He passed to {gpos}. Frame, bridge, get to half.', '{gpos}. Do not panic. Frames and hips.'],
    cocky: ['{gpos}? I like it down here. No I do not.'],
    cold: ['Opponent in {gpos}. Escape sequence engaged.'],
    philosophical: ['He is in {gpos}. The bottom also has doors.'],
    wild: ['He is in {gpos}! GET HIM OFF!'],
    respectful: ['Nice pass from him. Calm. Work back to guard.'],
  },
  reversed: {
    any: ['Reversal! I am on top now.', 'Rolled him. My turn up here.'],
    cocky: ['Rolled him like a carpet. My turn.'],
    cold: ['Reversal complete. Top position.'],
    philosophical: ['The bottom becomes the top. Everything turns.'],
    wild: ['FLIPPED HIM! I AM ON TOP!'],
    respectful: ['Got the reversal. Now be careful up here.'],
  },
  gnp_burst: {
    any: ['Let them go. {n} shots, make the ref look.', 'Bursts now. Hands, elbows, hammer.'],
    cocky: ['Rearranging his face, {n} at a time.'],
    cold: ['Ground strikes: burst of {n}.'],
    philosophical: ['Rain does not ask permission.'],
    wild: ['HAMMER! HAMMER! HAMMER!'],
    respectful: ['Strike in bursts. Stay in position.'],
  },
  // ---- memory: fights before this one (always built from real stored facts) ----
  mem_hurt_last: {
    any: ['Last time he caught me with {a_tech} at {clock} of round {round}. {tip}'],
    cocky: ['He got lucky with {a_tech} at {clock} of round {round} last time. {tip}'],
    cold: ['Archive: {tech} at {clock}, round {round}, last meeting. {tip}'],
    philosophical: ['At {clock} of round {round}, last time, his {tech} found me. {tip}'],
    wild: ['That {tech} at {clock} of round {round} last time? NOT AGAIN! {tip}'],
    respectful: ['He hurt me with {a_tech} at {clock} of round {round} last time. {tip}'],
  },
  mem_recipe: {
    any: ['My {tech} landed {pct}% against him in our last fight. Same recipe.'],
    cocky: ['{pct}% with the {tech} last time. He never figured it out. Same recipe.'],
    cold: ['Last meeting: {tech} accuracy {pct}%. Repeat the recipe.'],
    philosophical: ['The {tech} found him {pct}% of the time before. The door is still there.'],
    wild: ['{tech} hit him {pct}% last time! Do it AGAIN!'],
    respectful: ['The {tech} worked, {pct}% last time. Start with it.'],
  },
  mem_sub_last: {
    any: ['He finished me with a {sub} in round {round} last time. Do not feed him that position.'],
    cocky: ['He caught me in a {sub} once. Once.'],
    cold: ['Last result: {sub}, round {round}. Grappling exchanges are high risk.'],
    philosophical: ['His {sub} closed my eyes last time. Tonight I keep my arms home.'],
    wild: ['A {sub}?! Never again! Stay OFF the mat!'],
    respectful: ['His {sub} beat me last time. Respect the ground game.'],
  },
  mem_cards_last: {
    any: ['He beat me on the cards last time, {detail}. I need more volume.'],
    cocky: ['The judges gave it to him last time. Not leaving it to them tonight.'],
    cold: ['Last meeting lost on the scorecards: {detail}. Increase output.'],
    philosophical: ['Last time the judges chose him. Tonight I leave no question.'],
    wild: ['Robbed on the cards last time! This time I make it OBVIOUS!'],
    respectful: ['He outworked me last time, {detail}. I have to be busier.'],
  },
  mem_won_last: {
    any: ['I beat him by {method} last time, {detail}. He will have changed something.'],
    cocky: ['Beat him by {method} last time. He knows it, I know it.'],
    cold: ['Previous result: win by {method}. Expect adjustments.'],
    philosophical: ['I won last time. The river is never the same twice.'],
    wild: ['Beat him once by {method}, gonna do it TWICE!'],
    respectful: ['I won last time, but he is a pro. He will come back better.'],
  },
  mem_habit: {
    any: ['Last fight he {habit}. Watching for it from the first bell.'],
    cocky: ['Last time he {habit}. Bet he still does.'],
    cold: ['Stored pattern: he {habit}. Testing it early.'],
    philosophical: ['Last time he {habit}. Habits are hard to unlearn.'],
    wild: ['He {habit} last time! I remember EVERYTHING!'],
    respectful: ['Last fight he {habit}. Let us see if he fixed it.'],
  },
  mem_td_last: {
    any: ['He took me down {n} times in our last fight. Hips back from the first bell.'],
    cocky: ['{n} takedowns last time. He will not get one tonight.'],
    cold: ['Last meeting: {n} takedowns conceded. Sprawl priority raised.'],
    philosophical: ['He brought me to the earth {n} times. Tonight my roots go deep.'],
    wild: ['{n} TAKEDOWNS last time! Not today! SPRAWL!'],
    respectful: ['He put me down {n} times last fight. Takedown defence first.'],
  },
  mem_plan: {
    any: ['Last time I tried to {old} and it did not work. New plan: {plan}.'],
    cocky: ['{old} did not work last time. Fine. {plan}.'],
    cold: ['Previous strategy failed: {old}. Revised strategy: {plan}.'],
    philosophical: ['Last time I chose to {old}. That road ended. Tonight: {plan}.'],
    wild: ['Forget {old}! Tonight we {plan}!'],
    respectful: ['{old} was the wrong plan last time. Tonight: {plan}.'],
  },
  mem_camp: {
    any: ['{camp}'],
  },
  mem_style: {
    any: ['{style} have put me down {n} times a fight lately. Hips heavy.', 'Against {style} I am {w}-{l} lately. {tip}'],
  },
  mem_style_rec: {
    any: ['Against {style} I am {w}-{l} lately. {tip}'],
  },
  mem_prior: {
    any: ['My {tech} lands {pct}% over my recent fights. Building the attack around it.'],
    cocky: ['My {tech}: {pct}% lately. Best in the league. Building around it.'],
    cold: ['Rolling accuracy, {tech}: {pct}%. Primary weapon.'],
    philosophical: ['The {tech} has been honest with me: {pct}%. I will trust it.'],
    wild: ['My {tech} is landing {pct}%! Feed it to him!'],
    respectful: ['The {tech} is landing {pct}% for me lately. Lean on it.'],
  },
  mem_confirm: {
    any: ['Same as last time: he still {habit}.', 'He has not fixed it. He still {habit}.'],
    cocky: ['Still {habit}. Nobody in his camp noticed? Thanks.'],
    cold: ['Pattern from the archive confirmed: he {habit}.'],
    philosophical: ['Same habit as before: he {habit}. People rarely change.'],
    wild: ['HE STILL {habit}! I KNEW IT!'],
    respectful: ['He still {habit}. Make him pay for it.'],
  },
  mem_fixed: {
    any: ['He fixed it. He no longer {habit}. Adjusting.', 'Not this time: he no longer {habit}. Good camp for him.'],
    cocky: ['Oh, he finally learned. Doesn\'t matter.'],
    cold: ['Archived pattern invalid: he no longer {habit}. Purging.'],
    philosophical: ['He has changed. The old map is useless; draw a new one.'],
    wild: ['He FIXED it?! Fine! Plan B!'],
    respectful: ['Credit to his camp. He no longer {habit}.'],
  },
  mem_watch: {
    any: ['There it is again, the {tech}. Saw it coming this time.'],
    cocky: ['Same {tech} as last time. Not falling for it twice.'],
    cold: ['{tech} predicted from the archive. Defended.'],
    philosophical: ['The same {tech}, but I am not the same fighter.'],
    wild: ['HA! The {tech} again! I was WAITING for it!'],
    respectful: ['He went back to the {tech}. Read it this time.'],
  },
  mem_camp_pays: {
    any: ['That is the camp paying off. {text}'],
  },
};
for (const k in V2) B[k] = V2[k];

export const TECH_NAMES = {
  jab: 'jab', cross: 'cross', hook: 'hook', rear_hook: 'rear hook', uppercut: 'uppercut', overhand: 'overhand',
  superman_punch: 'superman punch', spinning_backfist: 'spinning backfist', teep: 'teep', leg_kick: 'leg kick',
  calf_kick: 'calf kick', body_kick: 'body kick', head_kick: 'head kick', spinning_back_kick: 'spinning back kick',
  knee: 'knee', flying_knee: 'flying knee', elbow: 'elbow', gnp_punch: 'ground punch', gnp_elbow: 'ground elbow',
  double_leg: 'double leg', single_leg: 'single leg', body_lock_trip: 'body-lock trip', hip_throw: 'hip throw',
  guillotine: 'guillotine', arm_triangle: 'arm triangle', rear_naked_choke: 'rear-naked choke', armbar: 'armbar',
  triangle: 'triangle', kimura: 'kimura',
  palm_strike: 'palm strike', side_kick: 'side kick', axe_kick: 'axe kick', spinning_hook_kick: 'spinning hook kick',
  crane_kick: 'crane kick', tornado_kick: 'tornado kick', cage_kick: 'cage kick', backflip: 'backflip', somersault_kick: 'somersault kick',
  gnp_hammerfist: 'hammerfist', gnp_body: 'ground body shot', upkick: 'upkick', pass_guard: 'guard pass',
  take_back: 'back take', bridge_escape: 'bridge escape', posture: 'posture', pressure: 'pressure', tie_up: 'tie-up', hip_escape: 'hip escape', pounce: 'pounce', sweep: 'sweep', stand_up: 'stand-up', clinch_entry: 'clinch entry',
};

function fill(s, vars) {
  return s.replace(/\{(\w+)\}/g, (m, k) => (vars && vars[k] !== undefined ? vars[k] : m));
}
function cap(s) { return s.charAt(0).toUpperCase() + s.slice(1); }

function choose(bank, voice, rng, used, strict) {
  const own = bank[voice] || [];
  const any = bank.any || [];
  const pool = (own.length && (rng.next() < 0.72 || !any.length)) ? own : any;
  if (!pool.length) return '';
  // avoid repeating a line inside the same fight; strict = say nothing rather than repeat
  let s = pool[Math.floor(rng.next() * pool.length)];
  if (used && used.has(s)) {
    const all = own.concat(any);
    let found = false;
    const off = Math.floor(rng.next() * all.length);
    for (let i = 0; i < all.length; i++) {
      const c = all[(i + off) % all.length];
      if (!used.has(c)) { s = c; found = true; break; }
    }
    if (!found && strict) return '';
  }
  if (used) used.add(s);
  return s;
}

export function line(voice, key, vars, rng, used, strict) {
  const bank = B[key];
  if (!bank) return '';
  const s = choose(bank, voice, rng, used, strict);
  return s ? cap(fill(s, vars)) : '';
}

export function planLine(voice, plan, rng, used) {
  const bank = PLAN[plan];
  if (!bank) return '';
  return choose(bank, voice, rng, used);
}
