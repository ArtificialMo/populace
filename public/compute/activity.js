const VOTING_HOURS = 3;
const claimed = document.querySelector("#claimed-count");
const claimedNote = document.querySelector("#claimed-note");
const codingSummary = document.querySelector("#coding-summary");
const credited = document.querySelector("#credited-count");
const onlineEls = document.querySelectorAll("[data-online-count]");
const details = document.querySelector(".contributor-details");
const cycleBanner = document.querySelector("#cycle-banner");
const cycleBadge = document.querySelector("#cycle-badge");
const cycleStatus = document.querySelector("#cycle-status");
const cycleTimer = document.querySelector("#cycle-timer");
const cycleLink = document.querySelector("#cycle-link");

let creditsLoaded = false;
let latestVersion = null;
let latestPublishedMs = null;
let latestTweetUrl = "https://x.com/populace_fun";
let queueState = { waiting: 0, busy: 0, online: 0 };

async function readCounter(path) {
  const response = await fetch(path, { signal: AbortSignal.timeout(8_000) });
  if (!response.ok) throw new Error("Counter unavailable");
  return response.json();
}

function setOnline(text) {
  for (const el of onlineEls) el.textContent = text;
}

function padVersion(n) {
  return `#${String(n).padStart(3, "0")}`;
}

function formatDuration(ms) {
  const totalSec = Math.max(0, Math.floor(ms / 1000));
  const h = String(Math.floor(totalSec / 3600)).padStart(2, "0");
  const m = String(Math.floor((totalSec % 3600) / 60)).padStart(2, "0");
  const s = String(totalSec % 60).padStart(2, "0");
  return `${h}:${m}:${s}`;
}

function renderCycleBanner() {
  if (!cycleBanner || !cycleBadge || !cycleStatus || !cycleTimer || !cycleLink) return;
  if (latestVersion === null || latestPublishedMs === null) return;

  const currentTag = padVersion(latestVersion);
  const nextTag = padVersion(latestVersion + 1);
  const votingEndsMs = latestPublishedMs + VOTING_HOURS * 3600 * 1000;
  const remaining = votingEndsMs - Date.now();
  cycleLink.href = latestTweetUrl || "https://x.com/populace_fun";

  if (remaining > 0) {
    cycleBanner.dataset.phase = "voting";
    cycleBadge.textContent = `Voting open · ${currentTag}`;
    cycleStatus.textContent = `Voting on ${currentTag} ends in`;
    cycleTimer.textContent = formatDuration(remaining);
    cycleTimer.hidden = false;
    cycleLink.innerHTML = 'Vote on X <span aria-hidden="true">↗</span>';
    return;
  }

  cycleBanner.dataset.phase = "dev";
  cycleTimer.hidden = true;
  if (queueState.busy > 0) {
    cycleBadge.textContent = `Development started · ${nextTag}`;
    cycleStatus.textContent = `Development started — AI is building ${nextTag} right now.`;
    cycleLink.innerHTML = 'View tweet <span aria-hidden="true">↗</span>';
  } else if (queueState.waiting > 0) {
    cycleBadge.textContent = `Development started · ${nextTag}`;
    cycleStatus.textContent = `Development started — ${nextTag} is queued for a contributor.`;
    cycleLink.innerHTML = 'View tweet <span aria-hidden="true">↗</span>';
  } else {
    cycleBadge.textContent = `Development started · ${nextTag}`;
    cycleStatus.textContent = `Development started — waiting for top replies to build ${nextTag}.`;
    cycleLink.innerHTML = 'Reply on X <span aria-hidden="true">↗</span>';
  }
}

async function refreshVersions() {
  if (document.hidden) return;
  try {
    const data = await readCounter("/versions.json");
    const versions = Array.isArray(data.versions) ? data.versions : [];
    const latest = versions.find((v) => v.version === data.latest) ?? versions[0];
    if (latest && Number.isSafeInteger(latest.version) && latest.publishedAt) {
      const parsed = Date.parse(latest.publishedAt);
      if (Number.isFinite(parsed)) {
        latestVersion = latest.version;
        latestPublishedMs = parsed;
        latestTweetUrl = typeof latest.tweetUrl === "string" && latest.tweetUrl.startsWith("https://")
          ? latest.tweetUrl
          : "https://x.com/populace_fun";
        renderCycleBanner();
      }
    }
  } catch {
    if (cycleBadge && latestVersion === null) {
      cycleBadge.textContent = "Cycle status unavailable";
      if (cycleStatus) cycleStatus.textContent = "Check @populace_fun on X for the latest update.";
    }
  }
}

async function refreshClaims() {
  if (document.hidden) return;
  try {
    const { waiting, busy, online: standby } = await readCounter("/v1/coding/status");
    const active = Number.isSafeInteger(busy) ? busy : null;
    queueState = {
      waiting: Number.isSafeInteger(waiting) ? waiting : 0,
      busy: active ?? 0,
      online: Number.isSafeInteger(standby) ? standby : 0,
    };
    claimed.textContent = active !== null ? active.toLocaleString() : "—";
    if (claimedNote) {
      claimedNote.textContent =
        active === null ? "Status unavailable" : active === 0 ? "No active tasks" : active === 1 ? "Coding on 1 task" : `Coding on ${active.toLocaleString()} tasks`;
    }
    if (codingSummary) {
      codingSummary.textContent = active && active > 0 ? ` · ${active.toLocaleString()} coding` : "";
    }
    setOnline(Number.isSafeInteger(standby) ? standby.toLocaleString() : "—");
    renderCycleBanner();
  } catch {
    claimed.textContent = "—";
    if (claimedNote) claimedNote.textContent = "Status unavailable";
    if (codingSummary) codingSummary.textContent = "";
    setOnline("—");
  }
}

async function showCredits() {
  try {
    let total = 0;
    for (let page = 1; ; page++) {
      const { contributors, more } = await readCounter(`/v1/credits?page=${page}`);
      total += contributors.length;
      if (!more) break;
    }
    credited.textContent = total.toLocaleString();
    creditsLoaded = true;
  } catch {
    credited.textContent = "—";
  }
}

details.addEventListener("toggle", () => {
  if (!details.open) return;
  refreshClaims();
  if (!creditsLoaded) showCredits();
});

refreshVersions();
refreshClaims();
setInterval(renderCycleBanner, 1_000);
setInterval(refreshClaims, 30_000);
setInterval(refreshVersions, 60_000);
document.addEventListener("visibilitychange", () => {
  refreshClaims();
  refreshVersions();
});
