# Adrift

A single-player first-person ocean game for desktop browsers. The Windows launcher uses the copy of Node.js installed on this PC. The production build includes its own assets, shader compilers, fonts and audio.

## Play

Double-click **Play Adrift.cmd** or run **node serve.mjs** in the project folder. Open [the game](http://127.0.0.1:5184/) in a hardware-accelerated desktop browser. Edge with WebGPU is the primary tested configuration. Use the same address and browser profile each time to keep your voyage. Press Escape before closing a tab. Open the game in one tab at a time.

One voyage is stored locally in IndexedDB. Drowning deletes it permanently. Graphics and sound preferences survive. Private windows and clearing browser data can discard the voyage.

To start over, press **Esc** and choose **Reset game**, or use the same button on the title screen when you have a saved voyage. Confirming permanently erases your progress and restores all settings to their defaults. Select **Begin voyage** to start back on deck in daylight with full health, air and scuba tank.

To keep your cursor free, open [Adrift with mouse capture disabled](http://127.0.0.1:5184/?noLock). Click and drag to look around. It uses the same save. In the standard game, Escape releases the mouse and pauses the voyage.

## Automatic updates

In a built Git checkout, **Play Adrift.cmd**, `npm start`, `npm run preview` and `node serve.mjs` check the current branch's upstream at launch and every three minutes while the server runs. Use a trusted upstream with noninteractive Git access. Pulled code and npm install scripts run with your account's permissions. Use a dedicated checkout since local edits can affect the build or block a pull.

The launcher uses a fast-forward-only pull. When HEAD advances it runs `npm ci` and `npm run build` in the background, then restarts the server on the same port. The game saves and reloads to the title screen when safe. Choose **Continue voyage** to resume. If saving is unavailable, the game keeps the session open. Failed installs and builds leave the previous game running and retry on the next check.

Set `ADRIFT_AUTO_UPDATE=0` before launching to disable updates. The standalone ZIP and `npm run dev` do not pull from Git.

## A first trip

- Walk or swim with WASD or the arrow keys, turn with the mouse, and hold Shift to move faster. Hold Tab for nearby stations. Press E to interact and Q to step away. Escape pauses and opens controls and settings.
- Walk through the sliding doors to the helm. Press E, then R to start the engines. W/S or ↑/↓ change throttle, A/D or ←/→ steer, Space shifts to neutral, and L toggles cabin lights. Q releases the wheel. Throttle stays where you left it.
- Stop the yacht. At the left corner of the aft deck, press E to take the rod. Hold the left mouse button or Space until the cast percentage rises, then release. When the distance appears, wait for “Strike now” and press again. Pressing early retrieves the line. Reel in short bursts, releasing when tension rises.
- Take the catch to the port galley. Follow the station name above the view and press E. Hold the left mouse button or Space for each step. Release and hold again to begin the next step. For scaling and knife work, moving the mouse back and forth while holding speeds up the strokes. Use the wheel to adjust stove heat. The pan keeps cooking if you step away. Sit at the starboard table for dinner.
- Take the stairs on the right of the stern down to the swim platform. G equips scuba gear. Use E or Space to enter the ocean. C dives, Space ascends and F toggles the dive light. Return to the surface by the stern ladder and press E. Stow the tank on deck with G to refill it.
- The other starboard stairs lead to the observation deck. The lower cabins are down the port stairs at the helm. The bedroom lets you rest until dawn.

## Drinking water

1. Stop the yacht and walk to the center of the swim platform. Press **F**, then hold the left mouse button or **Space** for two seconds to lower the pail and collect seawater.
2. Carry the pail to the port galley sink. Press **E** and hold the same button for four seconds to pour the seawater into the desalination unit and work the hand pump.
3. Release and hold again for two seconds to drink. Each trip makes one glass. You can also press **Q** to leave it on the rack and return with **E** later.

Releasing the button pauses the action. Stepping away or reloading keeps the last completed step. Rinse or refrigerate a fresh catch first to free your hands. Drinking is optional and has no effect on health or movement.

## A deep dive

Bring the yacht to a stop. Take the stern stairs down to the swim platform, then walk across it to the orange diving bell at the port end. Press **E** when the boarding prompt appears. The hatch opens and seals behind you. The cabin has its own air supply. You can walk with WASD, look through three portholes and check the instruments below the front window.

| Key | Action inside the bell |
| --- | --- |
| C | Start descending |
| Space | Start ascending |
| X | Brake and hold depth |
| R | Switch between survey and express speeds |
| F | Toggle the exterior floodlights |
| L | Toggle the cabin lights |
| E | Step back onto the platform once docked |

Tap a direction once. The winch slows and stops at the surface and above the seabed at 6,000 m. Express mode compresses the journey to about two minutes each way. The hatch stays locked underwater. Continuing a saved dive after reloading holds the bell at the saved depth until you select a direction.

## Build and verification

The Windows zip contains the release build and launcher. The project folder also has the source, tests and developer tools. To rebuild from source, use Node.js 26 and npm. Run `npm ci`, `npm test`, then `npm run build`. For live updates, start `npm run dev` with the release server stopped. Both use the same local address for save continuity.

The test scripts under tools use headless Edge with an isolated browser profile. They block native mouse capture before each page loads and simulate relative input inside the page when needed. With the dev server running, `node tools/playtest.mjs` checks the activity sequence by moving to stations and advancing simulation time. Navigation is tested independently. `node tools/casting.mjs` and `node tools/casting.mjs unlocked` exercise both input modes. `node tools/scaling.mjs` tests swipes, holding, releasing and resuming. `node tools/bell.mjs` checks the full dive, saved voyages and the return to the yacht. Append `webgl` to run it on the fallback renderer.

The default output is native resolution up to 3840 × 2160. Graphics remain at native detail when performance dips. Camera sway and shadow quality are adjustable. A WebGL 2 fallback is available via the query string `?webgl`.

Run `node tools/water.mjs` with the dev server running to check collection, pumping, drinking, input and saved progress. Append `webgl` for the fallback renderer.

Run `node tools/reset.mjs` with the dev server running to test resetting progress and settings from both menus, cancellation, and protection against stale tabs in an isolated browser profile.

### Performance checks

Run `node tools/benchmark.mjs yacht` to measure seven scenes at 1920 × 955 in a temporary Edge profile. It starts a local test server on port 5194. The report in `qa-output/yacht/performance.json` includes average FPS, 95th and 99th percentile frame times, frames over 25 ms, median draw calls and CPU frame times. All times are in milliseconds. CPU time covers the engine's frame callback, including any wait for the driver.

Run `node tools/benchmark.mjs yacht gpu` separately to collect GPU timings where WebGPU timestamp queries are available. This adds measurement overhead. Use `node tools/benchmark.mjs views` for fixed-step PNG comparisons in `qa-output/views`. Append `webgl` to test the fallback. Set `ADRIFT_OUTPUT` to keep runs in separate directories.

On WebGPU, a worker prepares upcoming wave samples. Missed samples are computed synchronously at the same simulation time. WebGL uses the synchronous path. Both paths share wave data between the displayed surface and yacht buoyancy.

The current version has one fish and one meal. The yacht, galley tools and animation rigs are authored in code. Steps use guided motions and inverse kinematics, with discrete food stages and approximate contact. Room dressing includes static furniture. See [asset credits](dist/credits.txt).
