/**
 * Name availability check (run on an unrestricted network; the build sandbox blocks these hosts).
 *   node scripts/dev/check-name.ts populace populace_fun
 * Checks RDAP domain registration for common TLDs and whether NAME.pages.dev is taken.
 * X handles and trademarks need manual checks (links printed).
 */
const names = process.argv.slice(2);
if (!names.length) {
  console.error("usage: check-name.ts <name> [...]");
  process.exit(2);
}
const TLDS = ["com", "gg", "game", "io", "app", "dev", "net"];
async function probe(url: string): Promise<number | string> {
  try {
    return (await fetch(url, { redirect: "manual", signal: AbortSignal.timeout(10_000) })).status;
  } catch (e) {
    return (e as Error).name;
  }
}
for (const n of names) {
  console.log(`\n== ${n}`);
  for (const tld of TLDS) {
    const s = await probe(`https://rdap.org/domain/${n}.${tld}`);
    console.log(`  ${`${n}.${tld}`.padEnd(22)} ${s === 404 ? "AVAILABLE (no RDAP record)" : s === 200 || s === 302 ? "registered" : `unknown (${s})`}`);
  }
  const p = await probe(`https://${n}.pages.dev/`);
  console.log(`  ${`${n}.pages.dev`.padEnd(22)} ${p === 200 || p === 301 || p === 302 ? "taken (serves a site)" : `likely free (${p})`}`);
  console.log(`  X handle:              https://x.com/${n}  (check manually)`);
  console.log(`  US trademarks:         https://tmsearch.uspto.gov/search/search-results?query=${n}`);
  console.log(`  EU/WIPO trademarks:    https://branddb.wipo.int/en/similarname?esearch=${n}`);
  console.log(`  Games:                 https://store.steampowered.com/search/?term=${n}  https://itch.io/search?q=${n}`);
}
export {};
