// Download the latest OSHA Severe Injury Reports file. The dashboard page links one ZIP whose
// name carries the date range (e.g. January2015toJanuary2026.zip); we read the link from the page.
import fs from "node:fs";
import { execFileSync } from "node:child_process";

const PAGE = "https://www.osha.gov/severe-injury-reports";
const HEADERS = { "User-Agent": "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36", Accept: "*/*", Referer: PAGE };

const html = await (await fetch(PAGE, { headers: HEADERS })).text();
const m = /href="([^"]*\/sites\/default\/files\/[^"]+\.zip)"/i.exec(html);
if (!m) throw new Error("no SIR zip link on " + PAGE);
const url = new URL(m[1], PAGE).href;
fs.mkdirSync("data/sir", { recursive: true });
const zip = "data/sir/" + url.split("/").pop();
if (!fs.existsSync(zip)) {
  const r = await fetch(url, { headers: HEADERS });
  if (!r.ok) throw new Error(`${r.status} for ${url}`);
  fs.writeFileSync(zip, Buffer.from(await r.arrayBuffer()));
}
execFileSync("unzip", ["-o", "-q", zip, "-d", "data/sir"]);
const csv = fs.readdirSync("data/sir").filter((f) => f.endsWith(".csv")).map((f) => "data/sir/" + f).sort((a, b) => fs.statSync(b).mtimeMs - fs.statSync(a).mtimeMs)[0];
fs.writeFileSync("data/sir/LATEST", csv);
console.log(`${url} -> ${csv} (${(fs.statSync(zip).size / 1e6).toFixed(1)} MB zip)`);
