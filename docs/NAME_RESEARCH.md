# Name research

**Recommendation: BOTHO** (pronounced *BOH-toh*). Working name in the code, changed in one
place: `src/config/brand.ts` (+ `wrangler.toml`, `cycle.config.json`, `public/manifest.webmanifest`).

## Why Botho

- *Botho* is the Setswana/Sesotho word for **humanity / humanness**, the Sotho-Tswana
  counterpart of *ubuntu*, often summed up as *"motho ke motho ka batho"*: **a person is a
  person through other people**. A game that only exists through other people is the
  same idea.
- It literally begins with **Bot**, so robot plus humanity in five letters. It covers the
  brief's inspiration words (*Robot, Human, Be(ing), Samaritan*: compassion, people
  helping people).
- Short, two syllables, easy to say in most languages, unusual in gaming.

**Sensitivity note:** botho is a living ethical concept in Botswana and Lesotho (and
names Botho University in Gaborone). Comparable use exists (Canonical's *Ubuntu*), but
use it respectfully: explain the meaning on the site, never parody it, and consider
asking Setswana speakers for input. If that feels wrong for the project, choose a
coined fallback (below).

## Candidates and findings (web research, 24 Nov 2026)

| Name | Origin | Finding | Verdict |
|---|---|---|---|
| **Botho** | Bot + Setswana "humanity" | No exact USPTO mark found; no game found; Botho University exists (education, Botswana) | **Recommended** |
| Humbo | Hum(an) + bo(t/y) | **Live pending USPTO application "HUMBO", serial 99076202, filed Mar 2025, includes Class 41 (entertainment)** | Rejected: trademark conflict |
| Botling | "little bot" | Existing game **Botlings** (Epic/GOG) | Rejected |
| Artibo | Artificial + bot/boy | **Pending USPTO "ARTIBO" serial 99470307 (Class 9), a kids' robot by Cubroid** | Rejected |
| Humbot | Human + robot | "Humbot AI" app and a "Humbot" ed-tech product exist | Weak |
| Roboy | Robot + boy | TU Munich humanoid robot project | Rejected |
| Robotboy | | Cartoon Network series | Rejected |
| Botto | | Decentralised AI artist (similar crowd concept) | Rejected |
| Bemo / Beebo / Bebo | Be + bo | Close to BMO (Adventure Time), Beebo (DC), Bebo (social network) | Rejected |
| Aiboy | AI + boy | Too close to Sony **aibo** | Rejected |
| Mabo | Man + boy | Landmark Australian native-title case (Eddie Mabo) | Rejected (sensitive) |
| Sambo | Samaritan | Racial slur in English | Rejected |
| Hubo | Human + bot | KAIST humanoid robot | Rejected |

Sources: trademark aggregators mirroring USPTO data (Justia, Markinton,
trademarkregistration.app), store searches via web search. Aggregators can lag:
confirm in USPTO's own search before filing.

## Not verifiable from the build sandbox (do before launch)

The sandbox's network blocks RDAP, `*.pages.dev`, x.com, Steam and itch, so
availability is **unverified**:

1. `node scripts/dev/check-name.ts botho playbotho botho-game` (domains + pages.dev)
2. X handles: `@botho`, `@playbotho`, `@bothogame`
3. USPTO search (Classes 9, 28, 41), EUIPO/WIPO Global Brand Database
4. App stores, Steam, itch.io for exact title
5. Social handles you care about (TikTok, YouTube, Instagram, Discord vanity)

Suggested fallbacks if any blocker appears: **Bothy** (also Scots for a shelter
open to everyone), **Motho** (Setswana "person"), or keep the project name
*The Internet's Game* with Botho as the robot's name.
