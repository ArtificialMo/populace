const claimed = document.querySelector("#claimed-count");
const claimedNote = document.querySelector("#claimed-note");
const codingSummary = document.querySelector("#coding-summary");
const credited = document.querySelector("#credited-count");
const onlineEls = document.querySelectorAll("[data-online-count]");
const details = document.querySelector(".contributor-details");
let creditsLoaded = false;

async function readCounter(path) {
  const response = await fetch(path, { signal: AbortSignal.timeout(8_000) });
  if (!response.ok) throw new Error("Counter unavailable");
  return response.json();
}

function setOnline(text) {
  for (const el of onlineEls) el.textContent = text;
}

async function refreshClaims() {
  if (document.hidden) return;
  try {
    const { busy, online: standby } = await readCounter("/v1/coding/status");
    const active = Number.isSafeInteger(busy) ? busy : null;
    claimed.textContent = active !== null ? active.toLocaleString() : "—";
    if (claimedNote) {
      claimedNote.textContent =
        active === null ? "Status unavailable" : active === 0 ? "No active tasks" : active === 1 ? "Coding on 1 task" : `Coding on ${active.toLocaleString()} tasks`;
    }
    if (codingSummary) {
      codingSummary.textContent = active && active > 0 ? ` · ${active.toLocaleString()} coding` : "";
    }
    setOnline(Number.isSafeInteger(standby) ? standby.toLocaleString() : "—");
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
refreshClaims();
setInterval(refreshClaims, 30_000);
document.addEventListener("visibilitychange", refreshClaims);
