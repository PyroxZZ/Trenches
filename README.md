# Trenches

A top-down trench warfare game for iPad and tablets, playable as a PWA.
You hold the left, the enemy the right. The field starts completely open: each side has only a small
supply bunker at its rear, where men and reinforcements come in. Every turn has two halves:

- **Night (plan):** time stops. With an Apple Pencil or finger you draw trenches, place dugouts,
  machine-gun posts and mortars, send sections to move or attack, mark mortar targets and call barrages.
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
**Dugout** (deep shelter), **MG post** (covers the front with machine-gun fire, crewed by two men),
**Mortar** (lobs rounds up to 70 cells), **Artillery** (a field gun that fires your barrages), and **Erase** (removes unfinished chalk lines).

Command tools:
- **Orders:** draw an arrow starting on one of your sections. End it in your lines to move there, or
  across no man's land (or on the enemy) to attack. Attack arrows are red.
- **Fire:** tap a point. Every mortar in range fires on it next day, walking its rounds in.
- **Barrage:** tap a point and every crewed, loaded field gun fires 9 rounds on it next day. Build
  **Artillery** first; each gun then needs two turns to reload. The badge shows guns ready.

**Look** pans only. **Swap** puts the toolbars on the other side for left-handed players.

## What's in the prototype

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
  trench fire step, and is thrown off by running, by each shot, by near misses and by shellfire.
  Defenders in a trench shoot well; men firing on the run mostly miss. Suppress a trench before
  going over.
- **Barrages lift:** sections forming up for an attack wait while their own guns shell the
  objective, go over during the last rounds, and the guns stop as the infantry closes in.
- **Dug in:** posts, dugouts and ammo stores joined to a trench take about a third of the damage,
  and an MG traverses faster. At night, works that aren't joined show "NOT DUG IN".
- **Dig anywhere:** trenches, shallow trenches and wire can be planned anywhere on the map, even
  across no man's land or behind the enemy line. Posts, dugouts and guns still go in your own half.
- **Barbed wire** (Wire tool): draw a belt; men put it up like digging. Anyone crossing it is slowed
  to a crawl, and pathfinding goes round it. Shells cut it, and the owners repair it. Leave gaps.
- **Observation post** (Observe): one spotter. Within 30 squares of it your mortars reach 40%
  further and mortar and gun fire falls tighter.
- **Ammo store** (Ammo): posts within 16 squares fire faster and guns reload a turn sooner. If it's
  destroyed, the stored shells go up.
- **Trenches** are hard to destroy: a shell caves in part of the wall rather than levelling it; the
  men dig it out again.
- **Merging:** at the end of each day, a section down to one or two men joins the nearest other
  section, so the section cap doesn't fill up with scraps and reinforcements keep coming.
- **Sergeants:** each section of 9 has an NCO who gives orders, calms his men, and calls cover and
  all-clear. If he falls, the bravest man takes over after a few seconds.
- **Signs of life:** head glances, chatting in pairs, smoking, checking rifles, sitting down when
  tired, flinching at blasts, diving prone when a shell whistles in, barks.
- **Artillery:** shells collapse trench walls (the chalk comes back, so men re-dig), make craters,
  and wound or kill. Shrapnel carries along straight open trench but is stopped by bends, so
  zigzags save lives. Dugouts take about eight heavy shells to wreck and are shored up again between bombardments.
- **Trenches are real cover:** a man crouched in a full trench can't be hit by rifle or MG fire
  from outside it; standing up to fire shows only head and shoulders. Men stoop when moving along
  a trench and are drawn sunk into it. Climbing out or dropping in takes about a second, so paths
  follow the trench lines and men only go over the top when it's really the shorter way.
- **Ranges:** rifle 26 cells, MG 40, mortar 70.
- **Combat:** riflemen pick the most exposed target in range, come up on the fire step to shoot and
  duck to reload. Near misses frighten men; frightened men keep their heads down. Attackers run
  forward, stop to fire, and go to ground when pinned. MG posts fire bursts across their arc,
  mortars range in on their targets, and men who meet in a trench fight hand to hand.
- **Wounded:** downed men call for a medic and crawl to cover. Mates run over and bandage them,
  and they limp on afterwards. Untreated wounded can bleed out.

## Testing hooks

URL parameters for quick testing:

- `?demo` orders a sample line: a zigzag trench, an MG post and a mortar, with both sections sent up.
- `?nohint` hides the intro card.
- `?pentest` shows a half-drawn zigzag stroke, to check the snapped preview.
- `?demo=attack` also orders 1st Section to attack behind a barrage.
- `?ff=20` ends the first night and plays 20 seconds of the day.
- `?turns=5` plays five whole turns instantly. Add `&aiboth` to let the AI command your side too.
- The default map is 120×70; `?map=small` (100×60), `?map=medium` (140×80) and `?map=large` (240×120) give other sizes.
- `?demo=sap` digs a sap across no man's land between two manned lines.
- `?demo=support` is the same with two guns shelling the objective first.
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
