# Trenches

A top-down trench-building game prototype for iPad and tablets, playable as a PWA.
You draw trenches with an Apple Pencil (or a finger). Your soldiers dig them out,
build up the parapet, take cover, help each other, and react to shelling.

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
| Pencil | Draws with the selected tool. Pressure makes the trench wider. |
| Pencil hover (M2+ iPads) | Previews where the trench will go |
| One finger | Draws, until a Pencil has been used. After that, one finger moves the map. |
| Two fingers | Pinch to zoom and pan |
| Tap a soldier | Shows his name, traits, what he's doing, health, fear and fatigue |
| Mouse | Left button draws, right button drags, wheel zooms |

Tools: **Trench** (full fire trench), **Shallow** (crawl trench, quick to dig),
**Dugout** (deep shelter that gets a roof when finished), **Erase** (removes unfinished
chalk lines), and **Move** (pan only). **Swap** puts the toolbars on the other side for left-handed players.

## What's in the prototype

- **Digging:** soldiers claim chalked cells, dig them out with a full shovel animation and
  throw the dirt north onto the parapet. They extend existing trench rather than starting
  random holes, and spread out along the line.
- **Utility AI:** every soldier scores dig, rest, idle, take cover, help the wounded and panic
  a few times a second. The scores depend on his traits (bravery, diligence, steadiness) and
  needs (fear, fatigue).
- **Sergeants:** each section of 9 has an NCO who gives orders, calms his men, and calls cover and
  all-clear. If he falls, the bravest man takes over after a few seconds.
- **Signs of life:** head glances, chatting in pairs, smoking, checking rifles, sitting down when
  tired, flinching at blasts, diving prone when a shell whistles in, barks.
- **Artillery:** shells collapse trench walls (the chalk comes back, so men re-dig), make craters,
  and wound or kill. Shrapnel carries along straight open trench but is stopped by bends, so
  zigzags save lives. Dugouts protect until they take too many hits.
- **Wounded:** downed men call for a medic and crawl to cover. Mates run over and bandage them,
  and they limp on afterwards. Untreated wounded can bleed out.

## Testing hooks

URL parameters for quick testing:

- `?demo` sets up a sample trench line with a dugout.
- `?demo=barrage` does the same and starts a barrage.
- `?ff=60` fast-forwards 60 seconds of simulation.
- `?bar=5` starts a barrage, then fast-forwards 5 seconds.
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
src/game.js       loop, camera, artillery, squads, rendering
src/soldier.js    soldier AI (utility scoring, actions, movement)
src/drawSoldier.js procedural soldier animation
src/world.js      dig grid: depth, blueprint, spoil, craters, dugouts
src/terrain.js    ground rendering (redraws only changed cells): parapet sandbags, duckboards, stakes, puddles
src/art.js        sandbags and dugout artwork (cached per dugout)
src/path.js       A* pathfinding
src/input.js      Pencil, touch, mouse and pinch handling
src/effects.js    particles
src/audio.js      synthesized sound
```
