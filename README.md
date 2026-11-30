# Populace

*Imagined by humans. Built by machines.*

A 3D browser game where the internet decides what the game becomes. People reply
to each numbered release post on X with features, balance changes and bug reports.
Likes are votes. An AI studio (Claude Code / Codex) implements the winners, tests,
archives, deploys and posts the next version, crediting the people whose ideas
shipped. **Every version stays playable forever**, so someone arriving hundreds of
updates from now can travel back to a little robot standing alone in an empty world.

## Post #001: The Beginning

A little robot in an endless world. Walk, run, turn, jump. Nothing else, yet.

![Post 001](docs/media/post-001.png)

| Desktop | Mobile | Gamepad |
|---|---|---|
| WASD / arrows: move | Left stick: move (gentle → walk, edge → run) | Left stick: move |
| Shift: run | Right stick: camera | Right stick: camera |
| Space: jump (hold = higher) | Jump button | A: jump, L3/RT: run |
| Mouse: camera (click for pointer lock), wheel: zoom | Multitouch: all at once | Bumpers: zoom |
| T: time travel | Tap the title chip: time travel | |

## URLs

| Path | What |
|---|---|
| `/` | Latest version |
| `/v/001/`, `/v/002/`, … | Every published version, permanent and self-contained |
| `/history/` | Static history page (changelogs, winners, credits, posts) |
| `/versions.json` | Public machine-readable history (schema 1, append-only) |

## Stack (and why)

| Choice | Why |
|---|---|
| **Babylon.js 9, WebGPU only** | Native WGSL shaders for PBR, shadows and post (no GLSL transpiler download); render bundles and modern GPU features for future growth; excellent TypeScript API that AI agents handle well |
| **TypeScript + Vite 8** | Fast builds, tree-shaking, relative-base self-contained builds |
| **Procedural character + animation** | Original IP, zero asset bytes, animation always matches physics; GLB/KTX2 pipeline reserved for when the community asks for richer assets |
| **Kinematic controller (no Havok yet)** | A flat world needs no rigid-body solver; Havok's ~2 MB wasm would dominate load time. The `World` interface is the plug-in point |
| **Cloudflare Pages + Pages Function + R2** | Latest version served statically from the edge; every historical version in R2 behind `/v/NNN/`, so deploy size stays constant forever |
| **Playwright (WebGPU via SwiftShader) + Vitest** | Real-browser e2e, deterministic simulation API, visual inspection tooling for agents |
| **GitHub Actions** | Privilege-separated autonomous cycle (see `AGENTS.md` §2) |

Current footprint: **~464 KB brotli** total download, **29 draw calls**, **~77k triangles**,
120 Hz fixed-step simulation, adaptive resolution.

## Develop

```bash
npm ci
npm run dev          # http://localhost:5173 (needs a WebGPU browser)
npm run check        # typecheck + unit + build + e2e + performance gate
npm run release:dry  # whole release pipeline, no side effects
```

Read **[AGENTS.md](AGENTS.md)** for architecture, rules and the release process.

## The autonomous cycle

```
reply + like on X ─▶ collect ─▶ sanitise · screen · cluster · rank ─▶ AI plans + builds
      ▲                                                                   │
      │            policy guard · tests · e2e · perf gate · visual check ◀┘
      │                                   │
 post #NNN + credits ◀─ verify ◀─ deploy ◀─ archive to R2 (immutable)
```

Configurable voting window, release limits, dry-run mode, automatic rollback,
prompt-injection screening, and a policy guard that blocks any autonomous change
outside gameplay code. Setup: **[docs/CREDENTIALS.md](docs/CREDENTIALS.md)**.

## Launch post

> I'm giving the internet its own game studio.
>
> The developers? AI.
> The game designers? You.
>
> Comment features. Vote with likes. Report bugs.
> AI will build, fix, test, deploy and tweet every new version.
>
> Every previous version stays playable, so you can travel back in time and see how the internet built a game.
>
> Post #001.
> A little robot in an endless world.
> Here's your robot. Now make a game.
>
> https://populace.fun/

(That text is longer than 280 characters. It needs X Premium long posts, or split it:
post 1 ends at "…every new version." and post 2 starts at "Every previous version…". Attach
`og.png` or rely on the link card.)

## Name

For a supervised release, run **Release cycle** with dry run off and leave the
reviewed run ID blank. After the run succeeds, review its patch and validation
artifacts. The repository owner can then run **Release cycle** again with dry run
off and the reviewed run ID set to that run. It publishes only when the reviewed
run validated the current commit on `main`. Scheduled runs are paused during rollout.

*Populace*: the people of a place. Here, everyone on the internet who helps build the game.
See [the naming notes](docs/NAME_RESEARCH.md) for the project’s current names and links.
