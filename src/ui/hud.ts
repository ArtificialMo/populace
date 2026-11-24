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
  bar.append(mark);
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
      ["Mouse", "look"],
    ].map(([k, v]) => {
      const s = h("span", "hint__item");
      s.append(h("kbd", "", k), document.createTextNode(` ${v}`));
      return s;
    }),
  );
  root.append(hint);
  document.body.append(root);

  const panel = buildPanel();
  mark.addEventListener("click", () => panel.open());
  window.addEventListener("keydown", (e) => {
    if (e.code === "KeyT" && !e.repeat && !(e.target instanceof HTMLInputElement)) panel.toggle();
    if (e.code === "Escape") panel.close();
  });

  return {
    ready(game: Game) {
      document.getElementById("loader")?.classList.add("is-done");
      setTimeout(() => document.getElementById("loader")?.remove(), 900);
      // Hide the controls hint once the player has clearly figured things out.
      let moved = 0;
      game.onFrame.push((dt) => {
        if (game.controller.speed > 0.5) moved += dt;
        if (moved > 2.5) hint.classList.add("is-hidden");
      });
      panel.onToggle = (open) => {
        game.input.enabled = !open;
        if (open && document.pointerLockElement) document.exitPointerLock();
      };
    },
  };
}

function buildPanel() {
  const overlay = h("div", "tt");
  overlay.hidden = true;
  overlay.setAttribute("role", "dialog");
  overlay.setAttribute("aria-modal", "true");
  overlay.setAttribute("aria-label", "Time travel: version history");
  const sheet = h("div", "tt__sheet");
  const head = h("header", "tt__head");
  const ht = h("div");
  ht.append(h("p", "tt__eyebrow", "Time travel"), h("h2", "tt__title", "Every version, forever playable"));
  const close = h("button", "tt__close", "×");
  close.type = "button";
  close.setAttribute("aria-label", "Close");
  head.append(ht, close);
  const intro = h(
    "p",
    "tt__intro",
    `${brand.name} is designed by the internet and built by AI. People suggest features in replies, likes are votes, and every release becomes a permanent playable snapshot.`,
  );
  const list = h("ol", "tt__list");
  const foot = h("footer", "tt__foot", brand.motto);
  sheet.append(head, intro, list, foot);
  overlay.append(sheet);
  document.body.append(overlay);

  let loaded = false;
  const api = {
    onToggle: (_open: boolean) => {},
    open() {
      overlay.hidden = false;
      requestAnimationFrame(() => overlay.classList.add("is-open"));
      api.onToggle(true);
      if (!loaded) {
        loaded = true;
        void load(list);
      }
      close.focus();
    },
    close() {
      if (overlay.hidden) return;
      overlay.classList.remove("is-open");
      api.onToggle(false);
      setTimeout(() => (overlay.hidden = true), 250);
    },
    toggle() {
      if (overlay.hidden) api.open();
      else api.close();
    },
  };
  close.addEventListener("click", () => api.close());
  overlay.addEventListener("click", (e) => {
    if (e.target === overlay) api.close();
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

  if (v.changes.length) {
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
      row.append(h("span", "tt__likes", `♥ ${win.likes.toLocaleString()}`), document.createTextNode(` ${win.summary} `));
      if (handle) {
        const a = h("a", "tt__handle", `@${handle}`);
        a.href = `https://x.com/${handle}`;
        a.target = "_blank";
        a.rel = "noopener noreferrer";
        row.append(a);
      }
      w.append(row);
    }
    li.append(w);
  }
  if (v.credits.length) {
    const c = h("p", "tt__credits");
    c.append(h("span", "tt__label", "Credits "));
    v.credits.forEach((cr, i) => {
      const handle = safeHandle(cr.handle);
      if (!handle) return;
      const a = h("a", "tt__handle", `@${handle}`);
      a.href = `https://x.com/${handle}`;
      a.target = "_blank";
      a.rel = "noopener noreferrer";
      a.title = cr.reason;
      if (i) c.append(document.createTextNode(" "));
      c.append(a);
    });
    li.append(c);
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
  li.append(foot);
  return li;
}
