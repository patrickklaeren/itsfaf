![ITSFAF key art featuring the orange Vortex GT on Sunset Coast](public/itsfaf.png)

# ITSFAF — It's Fast As Fuck

**Four lanes. Every headlight coming your way.**

You’re 56 metres from the first kilometre marker. The Vortex GT is doing 322 km/h, two cars are bearing down on you and the gap is barely wide enough. Do you lift, or hit Nitro?

ITSFAF is an endless arcade racer for desktop and mobile browsers. Chase your best distance on Sunset Coast or give five friends a room code and see who gets furthest.

| Find the gap | Miss the gap |
| :---: | :---: |
| ![The Vortex GT threads between two cars at 322 km/h on the approach to the bridge](docs/screenshots/cockpit.jpg) | ![A slow-motion crash sends the Vortex GT airborne over a fireball](docs/screenshots/crash.jpg) |

*Both screenshots were captured in-game.*

- **Pick your advantage.** All ten cars are unlocked. Slip through traffic with the Spectre, turn near misses into speed with the Solstice or push the Nemesis to 430 km/h.
- **Take the right seat.** Six cockpit designs put you behind everything from classic analogue dials to a racing yoke. Check the mirrors, watch the shift lights or switch to the bonnet or chase camera.
- **Go one more kilometre.** Traffic closes up as you drive. Every group leaves a way through. Get it wrong and the camera swings outside for the crash. Hit **R** to try the same gaps again in solo.

[Play locally](#play) · [Race with friends](#racing-with-friends) · [Run with Docker](#docker) · [Credits](#credits)

<details>
<summary><strong>Meet the ten cars</strong></summary>

| Car | Top speed before boosts | Ability |
| --- | ---: | --- |
| Vortex GT | 322 km/h | Nitro doubles thrust and raises the limit by 60 km/h. |
| Pico R | 275 km/h | Lane lock centres the car when you release the steering. |
| Zenith S | 298 km/h | Shield absorbs one impact. |
| Riot V8 | 331 km/h | Power shift adds up to 100 km/h in an instant. |
| Spectre | 342 km/h | Phase lets you pass through oncoming cars for two seconds. |
| Strata X | 286 km/h | Rally grip sharpens the steering and strengthens the brakes. |
| Solstice | 306 km/h | Slingshot adds 65 km/h per near miss until you hit the boost limit. |
| Apex RS | 290 km/h | Autopilot steers through traffic for five seconds. |
| Nemesis | 355 km/h | Warp takes you straight to 430 km/h. |
| Comet | 310 km/h | Air brake halves your speed, then restores it. |

</details>

## Play

Use Node.js 24.11 or newer and a browser that supports WebGL 2. For a fresh checkout run

```sh
npm ci
npm run build
npm start
```

Open [the game](http://localhost:8787). The Node server serves the compiled game, fonts and artwork locally, and accepts multiplayer WebSockets at `/ws`. Set `PORT` to use another port. After the initial build, `npm start` is enough until the source changes.

In the garage, click a thumbnail or use the left and right arrows to select a car. Drag the car to rotate it. Pick **Single player** to start.

The soundtrack starts in the garage and plays continuously through races, crashes and results. If your browser blocks autoplay, the first tap, click or keypress starts the music. Press **M** to mute or unmute. Switching tabs pauses the music until you come back.

| Action | Keyboard |
| --- | --- |
| Accelerate | W or ↑ |
| Steer | A and D or ← and → |
| Brake | S or ↓ |
| Activate the selected car’s ability | Space |
| Cycle cockpit, chase and bonnet views | C |
| Skip a crash sequence | Space or Esc |
| Retry the solo course | R |
| Pause solo or open the multiplayer menu | Esc |
| Toggle sound | M |

On touchscreens, hold the gas and steering buttons together. Tap the ability when its charge bar is full. Each car has its own top speed, acceleration, steering response and ability. The slip road guides you onto the highway. Once you merge, dodge the headlights. A collision ends the run unless an ability protects you.

The yellow bar fills once per kilometre. As you drive, traffic gets closer together and pairs and triples become more common. Every group leaves a gap. Three-car groups get a longer approach so even the slowest steering can reach the opening at full boost. The pattern changes with the run’s seed, and you can brake to give yourself more time.

## Racing with friends

1. Everyone opens the same server URL. On a local network, guests use the host’s LAN address and port, such as `http://192.168.1.20:8787`. Each device’s `localhost` points to itself.
2. Pick **Multiplayer**, enter your driver name and choose **Create room**. Share the four-character room code with friends.
3. Other drivers enter that code and select **Join**. The host can start when 2–6 players are in the room.

Each round has a shared countdown and identical traffic for everyone. Other players appear as ghosts and cannot knock you out. The furthest driver wins. There is no race time limit. A driver who fails to advance one metre in 30 seconds retires, with a warning for the last ten seconds. After a crash or retirement, you can watch a remaining driver. The round ends when everyone is out. The next connected driver inherits hosting if the host leaves.

Solo retries keep the same traffic sequence. Starting from the garage or starting a multiplayer rematch creates a new sequence. Solo best distance stays in that browser. A saved completion time from the original course counts as a 5 km best until you beat it. Rooms are held in server memory.

For friends on separate networks the same server needs a reachable host that forwards HTTP and WebSocket upgrades at `/ws`. Other drivers keep racing during your crash sequence.

### Sharing on Discord

Share the public game URL to show the [Sunset Coast cover](public/itsfaf.png) with the game title and description. The Node server builds absolute preview URLs from the request host. If a reverse proxy terminates HTTPS, forward the public `Host` and `X-Forwarded-Proto: https` headers or set `PUBLIC_ORIGIN` to the public origin, for example `https://race.example.com`. Discord needs public access to both the page and the image.

## Docker

From the project root, build and start the [Docker image](Dockerfile) with

```sh
docker build -t itsfaf:local .
docker run --rm -p 8787:8787 itsfaf:local
```

Open [the game](http://localhost:8787). If port 8787 is taken, change the host side of the mapping, for example `-p 8080:8787`, and open [port 8080](http://localhost:8080). The build runs the simulation, audio and server tests, checks TypeScript and compiles the client. The runtime runs as the unprivileged Node user. HTTP, multiplayer and the container health check share the same port. Keep a room’s players on the same container because rooms live in memory.

### GitHub Container Registry

The [publish workflow](.github/workflows/docker.yml) runs on default-branch pushes, tags starting with `v` and manual dispatches. It uses the repository’s `GITHUB_TOKEN` with read access to contents and write access to packages. Every build publishes a `sha-<short-commit>` tag, default-branch builds also publish `latest`, and release builds keep the Git tag. The package path uses the lowercase repository owner and name.

After the first default-branch build, run the published image with the command below. For a private package, sign in to GHCR with package read access first.

```sh
docker run --rm --pull=always -p 8787:8787 ghcr.io/patrickklaeren/itsfaf:latest
```

## Development and tests

With the production server stopped, run `npm run dev` for Vite with a WebSocket proxy to the game server. Restart it after editing the server or shared simulation so both sides use the same rules.

- `npm test` runs the deterministic simulation and real WebSocket tests.
- `npm run build` type-checks the project and builds into `dist`.
- `npm run test:ui` builds and runs Chromium tests against a temporary local server on a free port. Set `CHROMIUM_PATH` to an existing Chromium executable or install a compatible browser with `npx playwright-core install chromium`.

The simulation in [game.ts](src/game.ts) runs at 60 Hz in solo play and on the multiplayer server. The server sends authoritative snapshots at 20 Hz. The client predicts short gaps between snapshots. Three.js renders procedural vehicles and road geometry, and Web Audio synthesises the engine and effects.

## Credits

Music by <a href="https://pixabay.com/users/lnplusmusic-47631836/?utm_source=link-attribution&utm_medium=referral&utm_campaign=music&utm_content=610934">Andrii Poradovskyi</a> from <a href="https://pixabay.com//?utm_source=link-attribution&utm_medium=referral&utm_campaign=music&utm_content=610934">Pixabay</a>.

The [artwork notes](ART.md) include the prompts for the Sunset Coast backdrop and illustrated cover.
