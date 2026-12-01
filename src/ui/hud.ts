import { brand } from "../config/brand.ts";
import { build, isArchivedView, siteRoot, versionLabel } from "../version/buildInfo.ts";
import type { Game } from "../game/game.ts";

/**
 * HUD + Time Travel. Deliberately framework-free DOM (tiny, fast, durable:
 * archived builds must keep working forever without dependencies).
 *
 * SECURITY: community text (winning suggestions, handles) is untrusted.
 * Only ever assign it via textContent / attributes validated below — never innerHTML.
 */

interface ManifestVersion {
  version: number;
  title: string;
  summary: string;
  publishedAt: string | null;
  changes: string[];
  fixes: string[];
  winners: Array<{ postId: string; author: string; summary: string; likes: number; kind: string }>;
  credits: Array<{ handle: string; reason: string }>;
  stats: { commentsConsidered: number; totalLikes: number };
  path: string;
  tweetUrl: string | null;
}
interface Manifest {
  schema: 1;
  latest: number;
  versions: ManifestVersion[];
}

const h = <K extends keyof HTMLElementTagNameMap>(tag: K, cls?: string, text?: string): HTMLElementTagNameMap[K] => {
  const el = document.createElement(tag);
  if (cls) el.className = cls;
  if (text !== undefined) el.textContent = text;
  return el;
};
const safeHandle = (s: string) => (/^[A-Za-z0-9_]{1,15}$/.test(s) ? s : null);
const safeHttpsUrl = (s: string | null) => {
  if (!s) return null;
  try {
    const u = new URL(s);
    return u.protocol === "https:" && /(^|\.)(x|twitter)\.com$/.test(u.hostname) ? u.href : null;
  } catch {
    return null;
  }
};
const fmtDate = (iso: string | null) =>
  iso ? new Date(iso).toLocaleDateString(undefined, { year: "numeric", month: "short", day: "numeric" }) : "In development";

export interface Hud {
  ready(game: Game): void;
}

export function mountHud(): Hud {
  const root = h("div", "hud");
  const bar = h("div", "hud__bar");
  const mark = h("button", "brand");
  mark.type = "button";
  mark.setAttribute("aria-label", "Open version history");
  const word = h("span", "brand__word", brand.name);
  const chip = h("span", "brand__chip", `Post ${versionLabel(build.version)}`);
  const title = h("span", "brand__title", build.title);
  mark.append(word, chip, title);
  // Pause button (touch devices; desktop uses Esc).
  const pauseBtn = h("button", "pause-btn");
  pauseBtn.type = "button";
  pauseBtn.setAttribute("aria-label", "Pause");
  pauseBtn.title = "Pause (Esc)";
  pauseBtn.append(h("span"), h("span"));
  // Sound toggle (M).
  const muteBtn = h("button", "mute-btn");
  muteBtn.type = "button";
  muteBtn.innerHTML =
    '<svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"><path d="M4 9h4l5-4v14l-5-4H4z" fill="currentColor"/><path class="mute-btn__waves" d="M16 9a4 4 0 0 1 0 6M18.5 6.5a7.5 7.5 0 0 1 0 11" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/><path class="mute-btn__x" d="M16 9l5 6M21 9l-5 6" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>';
  const pill = h("div", "hud__pill");
  pill.append(pauseBtn, muteBtn, h("span", "divider"), mark);
  const how = h("button", "hud__action", "How it works?");
  how.type = "button";
  how.setAttribute("aria-haspopup", "dialog");
  mark.setAttribute("aria-haspopup", "dialog");
  const group = h("div", "hud__group");
  group.append(pill, how);
  bar.append(group);
  const side = h("div", "hud__side");
  const compute = h("a", "hud__action", "Contribute spare compute to Populace 😄");
  compute.href = brand.computeUrl;
  const arrow = h("span", "hud__arrow", "→");
  arrow.setAttribute("aria-hidden", "true");
  compute.append(arrow);
  const perf = h("div", "perf");
  perf.setAttribute("aria-hidden", "true");
  side.append(compute, perf);
  bar.append(side);
  root.append(bar);

  if (isArchivedView()) {
    const banner = h("a", "archive-banner");
    banner.href = siteRoot();
    banner.append(h("span", "", `You are playing ${versionLabel(build.version)}, an archived version.`), h("strong", "", " Play the latest →"));
    root.append(banner);
  }

  const hint = h("div", "hint");
  hint.append(
    ...[
      ["WASD", "move"],
      ["Shift", "run"],
      ["Space", "jump"],
      ["E", "flip / trick"],
      ["Mouse", "look"],
      ["Esc", "pause"],
      ["M", "sound"],
    ].map(([k, v]) => {
      const s = h("span", "hint__item");
      s.append(h("kbd", "", k), document.createTextNode(` ${v}`));
      return s;
    }),
  );
  root.append(hint);

  // Live combo meter: action label, multiplier, score, draining chain bar, and session best.
  const trickBanner = h("div", "trick-hud");
  trickBanner.setAttribute("aria-live", "polite");
  const trickTop = h("div", "trick-hud__top");
  const trickName = h("span", "trick-hud__name", "");
  const trickCombo = h("span", "trick-hud__combo", "");
  trickTop.append(trickName, trickCombo);
  const trickScoreRow = h("div", "trick-hud__score-row");
  const trickScore = h("span", "trick-hud__score", "");
  const trickBest = h("span", "trick-hud__best", "");
  trickScoreRow.append(trickScore, trickBest);
  const trickBar = h("div", "trick-hud__bar");
  const trickFill = h("div", "trick-hud__fill");
  trickBar.append(trickFill);
  trickBanner.append(trickTop, trickScoreRow, trickBar);
  root.append(trickBanner);

  // Pause screen.
  const pauseScreen = h("div", "pause");
  pauseScreen.hidden = true;
  pauseScreen.setAttribute("role", "dialog");
  pauseScreen.setAttribute("aria-modal", "true");
  pauseScreen.setAttribute("aria-label", "Paused");
  const card = h("div", "pause__card");
  const resumeBtn = h("button", "pause__resume", "Resume");
  resumeBtn.type = "button";
  card.append(h("p", "pause__title", "Paused"), resumeBtn, h("p", "pause__tip pause__tip--desktop", "Press Esc to resume"));
  pauseScreen.append(card);
  root.append(pauseScreen);
  document.body.append(root);

  const panel = buildPanel();
  mark.addEventListener("click", () => panel.open("history"));
  how.addEventListener("click", () => panel.open("how"));
  let gameRef: Game | null = null;
  let paused = false;
  let lastPauseChange = 0;
  let ownUnlock = false;
  const setPaused = (on: boolean) => {
    pauseBtn.setAttribute("aria-label", on ? "Resume" : "Pause");
    pauseBtn.title = on ? "Resume (Esc)" : "Pause (Esc)";
    if (!gameRef || on === paused) return;
    paused = on;
    lastPauseChange = performance.now();
    gameRef.paused = on;
    gameRef.sound.setPaused(on);
    gameRef.input.enabled = !on && !panel.isOpen;
    pauseScreen.hidden = !on;
    pauseBtn.setAttribute("aria-pressed", String(on));
    if (on && document.pointerLockElement) {
      ownUnlock = true;
      document.exitPointerLock();
    }
    if (on) resumeBtn.focus();
    else resumeBtn.blur();
  };
  pauseBtn.addEventListener("click", () => setPaused(!paused));
  const syncMute = () => {
    const m = gameRef?.sound.muted ?? false;
    muteBtn.setAttribute("aria-pressed", String(m));
    muteBtn.setAttribute("aria-label", m ? "Unmute" : "Mute");
    muteBtn.title = m ? "Unmute (M)" : "Mute (M)";
  };
  const toggleMute = () => {
    if (!gameRef) return;
    gameRef.sound.muted = !gameRef.sound.muted;
    syncMute();
  };
  muteBtn.addEventListener("click", toggleMute);
  resumeBtn.addEventListener("click", () => setPaused(false));
  pauseScreen.addEventListener("pointerdown", (e) => {
    if (e.target === pauseScreen) setPaused(false);
  });
  const isEditable = (target: EventTarget | null) =>
    target instanceof HTMLInputElement || target instanceof HTMLTextAreaElement || target instanceof HTMLSelectElement || (target instanceof HTMLElement && target.isContentEditable);
  window.addEventListener("keydown", (e) => {
    const noMod = !e.metaKey && !e.ctrlKey && !e.altKey;
    if (e.code === "KeyT" && noMod && !e.repeat && !isEditable(e.target)) panel.toggle();
    if (e.code === "KeyM" && noMod && !e.repeat && !isEditable(e.target)) toggleMute();
    if (e.code === "Escape" && !e.repeat) {
      if (panel.isOpen) panel.close();
      // A pointer-lock release already paused on this very press: don't flip it back.
      else if (performance.now() - lastPauseChange > 250) setPaused(!paused);
    }
  });
  // While the mouse is captured, the browser eats Esc to release it: pause when that happens.
  document.addEventListener("pointerlockchange", () => {
    if (document.pointerLockElement) return;
    if (ownUnlock) ownUnlock = false;
    else if (!panel.isOpen) setPaused(true);
  });
  document.addEventListener("visibilitychange", () => {
    if (document.hidden) setPaused(true);
  });

  return {
    ready(game: Game) {
      document.getElementById("loader")?.classList.add("is-done");
      setTimeout(() => document.getElementById("loader")?.remove(), 900);
      // Hide the controls hint once the player has clearly figured things out.
      let moved = 0;
      const trackHint = (dt: number) => {
        if (game.controller.speed > 0.5) moved += dt;
        if (moved > 2.5) {
          hint.classList.add("is-hidden");
          const idx = game.onFrame.indexOf(trackHint);
          if (idx !== -1) game.onFrame.splice(idx, 1);
        }
      };
      game.onFrame.push(trackHint);
      let bankedHold = 0;
      let prevCombo = 0;
      let prevLabel = "";
      let prevBanked = 0;
      game.onFrame.push((dt: number) => {
        const c = game.controller;
        if (c.combo > 0) {
          bankedHold = 0;
          const label = c.lastTrickLabel || "RAIL GRIND";
          if (label !== prevLabel || c.combo !== prevCombo) {
            prevLabel = label;
            prevCombo = c.combo;
            trickName.textContent = label;
            trickCombo.textContent = `×${c.combo}`;
            trickBanner.classList.remove("is-pop", "is-banked");
            void trickBanner.offsetWidth;
            trickBanner.classList.add("is-pop");
          }
          trickScore.textContent = `${c.comboScore.toLocaleString()} PTS`;
          trickBest.textContent = c.bestCombo > 0 ? `BEST ${c.bestCombo.toLocaleString()}` : "";
          trickFill.style.transform = `scaleX(${Math.max(0, Math.min(1, c.comboMeter))})`;
          trickBanner.dataset.tier = c.combo >= 6 ? "fire" : c.combo >= 3 ? "hot" : "base";
          trickBanner.classList.add("is-visible");
        } else if (c.lastBankedScore > 0 && c.lastBankedScore !== prevBanked) {
          prevBanked = c.lastBankedScore;
          prevCombo = 0;
          prevLabel = "";
          bankedHold = 1.6;
          const isBest = c.lastBankedScore >= c.bestCombo && c.bestCombo > 0;
          trickName.textContent = isBest ? "NEW BEST COMBO!" : "COMBO BANKED";
          trickCombo.textContent = `+${c.lastBankedScore.toLocaleString()}`;
          trickScore.textContent = `BEST ${c.bestCombo.toLocaleString()}`;
          trickBest.textContent = "";
          trickFill.style.transform = "scaleX(0)";
          trickBanner.dataset.tier = isBest ? "fire" : "base";
          trickBanner.classList.add("is-visible", "is-banked");
        } else if (bankedHold > 0) {
          bankedHold -= dt;
          if (bankedHold <= 0) trickBanner.classList.remove("is-visible", "is-banked");
        } else {
          trickBanner.classList.remove("is-visible");
        }
      });
      startPerfOverlay(game, perf);
      gameRef = game;
      syncMute();
      panel.onToggle = (open) => {
        game.input.enabled = !open && !paused;
        if (open && document.pointerLockElement) {
          ownUnlock = true;
          document.exitPointerLock();
        }
      };
    },
  };
}

/**
 * Small performance readout (top right): FPS, average frame time, 1% low, CPU time,
 * render scale and draw calls. Measured from real wall-clock frame intervals and
 * refreshed twice a second so it stays cheap and readable.
 */
function startPerfOverlay(game: Game, el: HTMLElement): void {
  const [fps, avgEl, low, cpu, scale, draws] = ["FPS", "avg", "1% low", "CPU", "scale", "draws"].map((label) => {
    const row = h("div", "perf__row");
    const value = h("span", "perf__value", "–");
    row.append(h("span", "perf__label", label), value);
    el.append(row);
    return value;
  });
  const intervals: number[] = [];
  let last = performance.now();
  let lastPaint = last;
  const tick = (now: number) => {
    const dt = now - last;
    last = now;
    if (!document.hidden && dt > 0 && dt < 250) intervals.push(dt);
    if (now - lastPaint >= 500 && intervals.length > 0) {
      lastPaint = now;
      const sum = intervals.reduce((a, b) => a + b, 0);
      const avg = sum / intervals.length;
      const sorted = [...intervals].sort((a, b) => b - a);
      const worst = sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * 0.01))] ?? avg;
      const s = game.stats();
      fps!.textContent = String(Math.round(1000 / avg));
      avgEl!.textContent = `${avg.toFixed(1)} ms`;
      low!.textContent = `${Math.round(1000 / worst)} fps`;
      cpu!.textContent = `${s.cpuMs.toFixed(2)} ms`;
      scale!.textContent = `${Math.round(s.renderScale * 100)}%`;
      draws!.textContent = String(s.drawCalls);
      el.dataset.tier = avg <= 1000 / 55 ? "good" : avg <= 1000 / 30 ? "ok" : "bad";
      intervals.length = 0;
    }
    requestAnimationFrame(tick);
  };
  requestAnimationFrame(tick);
}

function buildPanel() {
  const overlay = h("div", "tt");
  overlay.hidden = true;
  overlay.setAttribute("role", "dialog");
  overlay.setAttribute("aria-modal", "true");
  overlay.setAttribute("aria-labelledby", "sheet-title");
  const sheet = h("div", "tt__sheet");
  const head = h("header", "tt__head");
  const ht = h("div");
  const eyebrow = h("p", "tt__eyebrow", "Time travel");
  const title = h("h2", "tt__title", "Every version, playable");
  title.id = "sheet-title";
  ht.append(eyebrow, title);
  const close = h("button", "tt__close", "×");
  close.type = "button";
  close.setAttribute("aria-label", "Close");
  head.append(ht, close);
  const intro = h(
    "p",
    "tt__intro",
    `People suggest features in replies, likes are votes, and every release becomes a permanent playable snapshot.`,
  );
  const list = h("ol", "tt__list");
  const history = h("div");
  history.append(intro, list);
  const how = h("div", "tt__about");
  const x = h("a", "tt__handle", `@${brand.xHandle}`);
  x.href = `https://x.com/${brand.xHandle}`;
  x.target = "_blank";
  x.rel = "noopener noreferrer";
  const voting = h("p");
  voting.append("Reply to the latest release post on X with an idea. Likes count as votes during the 3-hour window. Find the post at ", x, ".");
  const seeCompute = h("a", "hud__action", "See how to help →");
  seeCompute.href = brand.computeUrl;
  how.append(
    h("h3", "tt__name", "Suggest and vote"),
    voting,
    h("h3", "tt__name", "Play the updates"),
    h("p", "", "AI agents build features from the winning ideas. You can replay any published version from History."),
    h("h3", "tt__name", "Help build the game"),
    h("p", "", "Give your coding agent a Populace task and help build the next update."),
    seeCompute,
  );
  const foot = h("footer", "tt__foot", brand.motto);
  sheet.append(head, history, how, foot);
  overlay.append(sheet);
  document.body.append(overlay);

  let loaded = false;
  let view: "history" | "how" = "history";
  let returnFocus: HTMLElement | null = null;
  // Logical open state (the is-open class is added a frame later, for the slide-in transition).
  let opened = false;
  const api = {
    onToggle: (_open: boolean) => {},
    get isOpen() {
      return opened;
    },
    open(next: typeof view) {
      if (!opened) returnFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null;
      view = next;
      const showHistory = view === "history";
      eyebrow.hidden = !showHistory;
      title.textContent = showHistory ? "Every version, playable" : "How it works?";
      history.hidden = !showHistory;
      how.hidden = showHistory;
      sheet.scrollTop = 0;
      opened = true;
      overlay.hidden = false;
      requestAnimationFrame(() => {
        if (opened) overlay.classList.add("is-open");
      });
      api.onToggle(true);
      if (showHistory && !loaded) {
        loaded = true;
        void load(list);
      }
      close.focus();
    },
    close() {
      if (!opened) return;
      opened = false;
      overlay.classList.remove("is-open");
      api.onToggle(false);
      returnFocus?.focus();
      setTimeout(() => {
        if (!opened) overlay.hidden = true;
      }, 250);
    },
    toggle() {
      if (!opened || view !== "history") api.open("history");
      else api.close();
    },
  };
  close.addEventListener("click", () => api.close());
  overlay.addEventListener("click", (e) => {
    if (e.target === overlay) api.close();
  });
  overlay.addEventListener("keydown", (e) => {
    if (e.key !== "Tab") return;
    const focusable = Array.from(sheet.querySelectorAll<HTMLElement>("button, a[href]:not([aria-current]), summary"))
      .filter((element) => element.getClientRects().length > 0);
    const first = focusable[0];
    const last = focusable.at(-1);
    if (e.shiftKey && document.activeElement === first) {
      e.preventDefault();
      last?.focus();
    } else if (!e.shiftKey && document.activeElement === last) {
      e.preventDefault();
      first?.focus();
    }
  });
  return api;
}

async function load(list: HTMLOListElement): Promise<void> {
  list.replaceChildren(h("li", "tt__loading", "Loading history…"));
  let manifest: Manifest | null = null;
  // Prefer the site-wide manifest (always current, even from old builds), then this build's own copy.
  for (const url of [`${siteRoot()}versions.json`, "./versions.json"]) {
    try {
      const res = await fetch(url, { cache: "no-cache" });
      if (res.ok) {
        const m = (await res.json()) as Manifest;
        if (m && m.schema === 1 && Array.isArray(m.versions)) {
          manifest = m;
          break;
        }
      }
    } catch {
      /* try next */
    }
  }
  if (!manifest) {
    list.replaceChildren(h("li", "tt__loading", "History is unavailable offline."));
    return;
  }
  list.replaceChildren(...manifest.versions.map((v) => renderVersion(v, manifest!.latest)));
}

function renderVersion(v: ManifestVersion, latest: number): HTMLLIElement {
  const li = h("li", "tt__item");
  if (v.version === build.version) li.classList.add("is-current");
  const top = h("div", "tt__row");
  const num = h("span", "tt__num", versionLabel(v.version));
  const meta = h("div", "tt__meta");
  meta.append(h("h3", "tt__name", v.title), h("p", "tt__date", fmtDate(v.publishedAt)));
  const play = h("a", "tt__play", v.version === build.version ? "Playing" : "Play");
  play.href = v.version === latest ? siteRoot() : `${siteRoot()}v/${String(v.version).padStart(3, "0")}/`;
  if (v.version === build.version) play.setAttribute("aria-current", "page");
  top.append(num, meta, play);
  li.append(top, h("p", "tt__summary", v.summary));

  if (v.changes.length || v.fixes.length) {
    const ul = h("ul", "tt__changes");
    for (const c of v.changes) ul.append(h("li", "", c));
    for (const f of v.fixes) ul.append(h("li", "is-fix", `Fixed: ${f}`));
    li.append(ul);
  }
  if (v.winners.length) {
    const w = h("div", "tt__winners");
    w.append(h("p", "tt__label", "Winning suggestions"));
    for (const win of v.winners) {
      const row = h("p", "tt__winner");
      const handle = safeHandle(win.author);
      const postId = /^\d{1,20}$/.test(win.postId) ? win.postId : null;
      row.append(h("span", "tt__likes", `♥ ${win.likes.toLocaleString()}`), document.createTextNode(` ${win.summary} `));
      if (postId || handle) {
        const a = h("a", "tt__handle", postId ? `${handle ? `@${handle}` : "Original reply"} ↗` : `@${handle}`);
        a.href = postId ? `https://x.com/${handle ?? "i"}/status/${postId}` : `https://x.com/${handle}`;
        if (postId && handle) a.setAttribute("aria-label", `Original reply by @${handle}`);
        a.target = "_blank";
        a.rel = "noopener noreferrer";
        row.append(a);
      }
      w.append(row);
    }
    li.append(w);
  }
  const tweet = safeHttpsUrl(v.tweetUrl);
  const foot = h("p", "tt__stats");
  foot.textContent = v.stats.commentsConsidered ? `${v.stats.commentsConsidered.toLocaleString()} replies · ${v.stats.totalLikes.toLocaleString()} votes` : "";
  if (tweet) {
    const a = h("a", "tt__tweet", "Original post ↗");
    a.href = tweet;
    a.target = "_blank";
    a.rel = "noopener noreferrer";
    foot.append(a);
  }
  if (foot.childNodes.length) li.append(foot);
  li.append(renderCredits(v));
  return li;
}

function renderCredits(v: ManifestVersion): HTMLDetailsElement {
  const details = h("details", "tt__credits");
  details.append(h("summary", "tt__credits-toggle", "Credits"));

  const list = h("ul", "tt__credit-list");
  for (const credit of v.credits ?? []) {
    const handle = safeHandle(credit.handle);
    if (!handle) continue;
    const item = h("li");
    const profile = h("a", "tt__handle", `@${handle}`);
    profile.href = `https://x.com/${handle}`;
    profile.target = "_blank";
    profile.rel = "noopener noreferrer";
    item.append(profile);
    if (credit.reason) item.append(h("span", "tt__credit-reason", credit.reason));
    list.append(item);
  }
  details.append(list.childElementCount ? list : h("p", "tt__credit-empty", "No release credits yet."));

  if (Number.isSafeInteger(v.version) && v.version > 0) {
    const volunteers = h("a", "tt__tweet", "Volunteer test credits ↗");
    volunteers.href = new URL(`credits/?post=${v.version}`, brand.computeUrl).href;
    volunteers.target = "_blank";
    volunteers.rel = "noopener noreferrer";
    details.append(volunteers);
  }
  return details;
}
