# Trenches

A top-down trench warfare game for iPad and tablets, playable as a PWA.
You hold the left, the enemy the right. The field starts completely open: each side has only a small
supply bunker at its rear, where men and supplies come in. Every turn has two halves:

- **Night (plan):** time stops. With an Apple Pencil or finger you draw trenches, place dugouts,
  machine-gun posts and wire, and send sections to move or attack.
- **Day (resolve):** press **End night** and both sides' orders play out together for 40 seconds.

Take the enemy's supply bunker (hold it with no defenders nearby for 8 seconds) or wipe out their men to win.
The computer opponent gives orders through the same commands as you, so a human can later take
its seat for 1v1 (or 2v2) multiplayer.

## Play it

GitHub Pages serves it from this repo: **https://pyroxzz.github.io/Trenches/**

### Put it on the iPad home screen
1. Open the link above in **Safari** on the iPad.
2. Tap **Share**, then **Add to Home Screen**.
3. Launch it from the home screen icon. It runs full screen and works offline after the first load.

When you push changes, close the app fully and reopen it to get the new version.

## Controls

| Input | Action |
| --- | --- |
| Pencil | Draws with the selected tool. Trenches snap to the grid, straight or at 45°, and the squares that will be dug show while you draw. |
| Pencil hover (M2+ iPads) | Shows the grid and the squares a trench would start on |
| One finger | Draws, until a Pencil has been used. After that, one finger moves the map. |
| Two fingers | Pinch to zoom and pan |
| Tap a soldier | Shows his name, traits, what he's doing, health, fear and fatigue |
| Mouse | Left button draws, right button drags, wheel zooms |

Build tools: **Trench** (full fire trench), **Shallow** (crawl trench, quick to dig),
**Wire**, **Dugout** (deep shelter), **MG post** (covers the front with machine-gun fire, crewed by
two men), **Ammo** (store that speeds up nearby MGs), and **Erase** (removes unfinished chalk lines).
Mortars and artillery were taken out: they mostly made the men hide. Their code is still in the
engine, switched off.

Command tools:
- **Orders:** draw an arrow starting on one of your sections. End it in your lines to move there, or
  across no man's land (or on the enemy) to attack. Attack arrows are red.

**Look** pans only. **Swap** puts the toolbars on the other side for left-handed players.

## What's in the prototype

- **Supply:** everything costs supply, shown at the top. Each side starts with 150 and gets 50 a
  night from its bunker, plus 15 for every forward base it holds. Trench costs 0.4 a square,
  shallow trench 0.2, wire 0.3; a dugout 15, an MG post 30, an ammo store 20, a forward base 60.
  Erasing a plan you haven't started gives the supply back. There are no free reinforcements.
- **Shop:** at night, buy sections at the top of the screen (up to 6 sections):
  **Rifles** (9 men, 60), **Assault** (8 men, 75: short range but deadly close up, quicker, braver,
  strong hand to hand) and **Engineers** (6 men, 45: dig nearly twice as fast, poorer shots). New
  sections come in at your most forward base, or at the bunker if you have none.
- **Territory:** you hold your side up to no man's land, outlined in your colour at night.
  Works (posts, dugouts, bases) can only be built on ground you hold. A finished **forward base**
  claims everything within 16 squares (the nearest base wins where claims overlap), so you push
  the front by building bases further forward. A base falls when the enemy holds it for about ten
  seconds with none of its own men within seven squares: it is wrecked and its ground is lost.
  The computer builds one behind its line on turn 3 and pushes a second one into no man's land
  later, and goes for your forward bases when it attacks.
- **Trench pieces:** a planned trench is cut into pieces about three squares long. The men on a
  piece dig it together, the whole piece deepening at once. A piece can only be dug once it joins
  dug trench (or a dugout or pit), so lines grow piece by piece from their dug end. A line that joins
  nothing gets a starting piece at its rear end, and on your own side of no man's land every fifth
  piece is a starting piece too, so long lines go up in parallel. At night, pieces that can be dug
  now are drawn bright; pieces still waiting are faint.
- **Digging:** each man takes the nearest unclaimed job (trench, post or wire), preferring squares
  next to trench already dug: he stands down in the trench and cuts sideways into the next square,
  almost fully under cover, so a trench grows outward from its dug end like a sap. Soldiers claim chalked cells, dig them out with a full shovel animation and
  throw the dirt forward onto the parapet facing the enemy. They extend existing trench rather than starting
  random holes, and spread out along the line.
- **Utility AI:** every soldier scores dig, rest, idle, take cover, help the wounded and panic
  a few times a second. The scores depend on his traits (bravery, diligence, steadiness) and
  needs (fear, fatigue).
- **Attacks:** a section ordered to attack first forms up in a line in its most forward trench
  near the line of attack (the plan shows a dashed route and a red form-up bar). When most men are
  in place, and any other section forming up nearby is ready too, the sergeant blows his whistle
  and they go over together. Men keep a ragged line, the ones ahead easing to a jog, then sprint the
  last stretch, jump into the enemy trench and clear it along its length. Two sections sent at
  the same point attack side by side.
- **Aim (stability):** each man's aim steadies while he is still, fastest lying down or braced on a
  trench fire step, and is thrown off by running, by each shot and by near misses.
  Defenders in a trench shoot well; men firing on the run mostly miss. Suppress a trench before
  going over.
- **Covering fire:** while your men charge, your MG posts rake the trench they're attacking even
  when nobody shows, keeping heads down and spoiling the defenders' aim. Running men are hard to
  hit, and men charging in with the bayonet have the edge hand to hand. Best of all, sap close first.
- **Dug in:** posts, dugouts and ammo stores joined to a trench take about a third of the damage,
  and an MG traverses faster. At night, works that aren't joined show "NOT DUG IN".
- **Dig anywhere:** trenches, shallow trenches and wire can be planned anywhere on the map, even
  across no man's land or behind the enemy line. Posts, dugouts and bases need ground you hold.
- **Barbed wire** (Wire tool): draw a belt; men put it up like digging. Anyone crossing it is slowed
  to a crawl, and pathfinding goes round it. Shells cut it, and the owners repair it. Leave gaps.
- **Ammo store** (Ammo): MG posts within 16 squares fire faster. If it's
  destroyed, the stored shells go up.
- **Trenches** are hard to destroy: a shell caves in part of the wall rather than levelling it; the
  men dig it out again.
- **The dead** lie where they fell for about 12 seconds, then fade away; any left at nightfall are
  carried off overnight, so the field doesn't clutter up.
- **Merging:** at the end of each day, a section down to one or two men joins the nearest other
  section, so the section cap doesn't fill up with scraps.
- **Sergeants:** each section of 9 has an NCO who gives orders, calms his men, and calls cover and
  all-clear. If he falls, the bravest man takes over after a few seconds.
- **Signs of life:** head glances, chatting in pairs, smoking, checking rifles, sitting down when
  tired, flinching at blasts, diving prone when a shell whistles in, barks.
- **Explosions** (an ammo store going up) collapse trench walls, make craters and wound or kill.
  Shrapnel carries along straight open trench but is stopped by bends, so zigzags save lives.
- **Trenches are real cover:** a man crouched in a full trench can't be hit by rifle or MG fire
  from outside it; standing up to fire shows only head and shoulders. Men stoop when moving along
  a trench and are drawn sunk into it. Climbing out or dropping in takes about a second, so paths
  follow the trench lines and men only go over the top when it's really the shorter way.
- **Ranges:** rifle 26 cells, MG 40.
- **Combat:** riflemen pick the most exposed target in range, come up on the fire step to shoot and
  duck to reload. Near misses frighten men; frightened men keep their heads down. Attackers run
  forward, stop to fire, and go to ground when pinned. MG posts fire bursts across their arc,
  and men who meet in a trench fight hand to hand.
- **Wounded:** downed men call for a medic and crawl to cover. Mates run over and bandage them,
  and they limp on afterwards. Untreated wounded can bleed out.

## Testing hooks

URL parameters for quick testing:

- `?demo` orders a sample line: a zigzag trench and an MG post, with both sections sent up.
- `?nohint` hides the intro card.
- `?pentest` shows a half-drawn zigzag stroke, to check the snapped preview.
- `?demo=attack` also orders 1st Section to attack.
- `?ff=20` ends the first night and plays 20 seconds of the day.
- `?turns=5` plays five whole turns instantly. Add `&aiboth` to let the AI command your side too.
- The default map is 120×70; `?map=small` (100×60), `?map=medium` (140×80) and `?map=large` (240×120) give other sizes.
- `?demo=sap` digs a sap across no man's land between two manned lines.
- `?demo=support` is the same with two MG posts giving covering fire.
- `?demo=close` attacks from a trench sapped to eight squares from the enemy.
- `?demo=assault` sets up two manned trench lines with your two sections ordered to attack.
- `?seed=7` fixes the random seed so a battle replays the same way.
- `?debug` prints a summary of both sides, structures, sections and the command log.
- `?zoom=4` sets the camera zoom.
- `?nosw` skips the service worker.

Errors are shown in a red box on screen, because a home-screen app has no console.

## Tech

Plain JavaScript ES modules with Canvas 2D. There is no build step: push to `main` and Pages serves it.
All sound is synthesized with WebAudio.

```
index.html        page and UI markup
styles.css
sw.js             network-first service worker (offline support)
src/main.js       entry point
src/game.js       turns, commands, combat, MG/mortar posts, artillery, squads, rendering
src/ai.js         computer opponent (issues the same commands as a player)
src/soldier.js    soldier AI (utility scoring, actions, movement)
src/drawSoldier.js procedural soldier animation
src/world.js      dig grid: depth, blueprint, owner, spoil, craters, structures
src/terrain.js    ground rendering (redraws only changed cells): parapet sandbags, duckboards, stakes, puddles
src/art.js        sandbags, dugout and gun-pit artwork (cached)
src/path.js       A* pathfinding
src/input.js      Pencil, touch, mouse and pinch handling
src/effects.js    particles
src/audio.js      synthesized sound
```
