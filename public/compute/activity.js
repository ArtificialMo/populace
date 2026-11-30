const claimed = document.querySelector("#claimed-count");
const credited = document.querySelector("#credited-count");
const details = document.querySelector(".contributor-details");
let creditsLoaded = false;

async function readCounter(path) {
  const response = await fetch(path, { signal: AbortSignal.timeout(8_000) });
  if (!response.ok) throw new Error("Counter unavailable");
  return response.json();
}

async function refreshClaims() {
  if (document.hidden || !details.open) return;
  try {
    const { busy } = await readCounter("/v1/coding/status");
    claimed.textContent = Number.isSafeInteger(busy) ? busy.toLocaleString() : "—";
  } catch {
    claimed.textContent = "—";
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

function revealFaq() {
  if (location.hash === "#faq") details.open = true;
}

details.addEventListener("toggle", () => {
  if (!details.open) return;
  refreshClaims();
  if (!creditsLoaded) showCredits();
});
revealFaq();
window.addEventListener("hashchange", revealFaq);
setInterval(refreshClaims, 30_000);
document.addEventListener("visibilitychange", refreshClaims);
