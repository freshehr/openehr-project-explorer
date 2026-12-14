// Listing a repository's templates and archetypes, shared by the search page and the
// repository view: the prebuilt index, a live listing when the index doesn't cover the
// repository, and reading each file's name and description as its row scrolls into view.

import { listRepoPaths } from "./template.js?v=2026-12-14.12";
import { summarise, fileGroup, rmTypeOf, rmLozenge } from "./summary.js?v=2026-12-14.12";
import { HOST_LABEL } from "./hosts.js?v=2026-12-14.12";

// Descriptions are shown in the browser's language when a file has it.
export const LANG = (navigator.language || "en").split("-")[0].toLowerCase();

const CACHE_MS = 10 * 60 * 1000;

// ---------- Session cache ----------

export function cached(key) {
  try {
    const hit = JSON.parse(sessionStorage.getItem(key) ?? "null");
    if (hit && Date.now() - hit.t < CACHE_MS) return hit.data;
  } catch { /* storage unavailable */ }
  return undefined;
}
export function store(key, data) {
  try { sessionStorage.setItem(key, JSON.stringify({ t: Date.now(), data })); } catch { /* quota */ }
}

// ---------- Small helpers ----------

export const baseName = (p) => p.split("/").pop().replace(/\.(adls?|oet|opt|t\.json)$/i, "");
export const repoId = (r) => `${r.host}:${r.owner}/${r.repo}`;

export function relTime(iso) {
  if (!iso) return "";
  const days = Math.floor((Date.now() - Date.parse(iso)) / 86400000);
  if (days < 1) return "today";
  if (days < 2) return "yesterday";
  if (days < 60) return `${days} days ago`;
  if (days < 730) return `${Math.round(days / 30)} months ago`;
  return `${Math.round(days / 365)} years ago`;
}

// ---------- Prebuilt index ----------

// The openEHR content index (https://github.com/ehrfixian/openehr-content-index), rebuilt nightly: every template and
// archetype in the topic repositories (and its extra-repos.txt) with its name,
// description, keywords, purpose and (templates) root class, so lists and the file
// filter need no API calls. Each file is [path, name, description, keywords, purpose,
// root class], trailing blanks dropped.
let indexById;
export const INDEX_URL = "https://ehrfixian.github.io/openehr-content-index/index.json";
export const INDEX_REPO = "https://github.com/ehrfixian/openehr-content-index";
export const indexReady = fetch(INDEX_URL, { cache: "no-cache" })
  .then((res) => (res.ok ? res.json() : undefined))
  .catch(() => undefined)
  .then((ix) => {
    if (ix) indexById = new Map(ix.repos.map((e) => [repoId(e).toLowerCase(), e]));
    return ix;
  });

/** The index's entry for a repository, whatever its branch. */
export const indexEntry = (r) => indexById?.get(repoId(r).toLowerCase());

/** The repository's files from the index, when the index covers its branch and folder. */
export function indexed(r) {
  const e = indexEntry(r);
  if (!e || !r.ref || (r.pinned && r.ref !== e.ref)) return undefined;
  if (e.dir && !(r.dir && (r.dir === e.dir || r.dir.startsWith(`${e.dir}/`)))) return undefined;
  const files = r.dir ? e.files.filter((f) => f[0].startsWith(`${r.dir}/`)) : e.files;
  return { ...e, files };
}

/**
 * The repository's templates and archetypes: { paths, infoFor, fromIndex }, from the
 * index unless `live`, otherwise listed on the host. `infoFor(path)` is the index row.
 */
export async function repoFiles(r, { live = false } = {}) {
  await indexReady;
  const ix = live ? undefined : indexed(r);
  if (ix) {
    const byPath = new Map(ix.files.map((f) => [f[0], f]));
    return { paths: [...byPath.keys()], infoFor: (p) => byPath.get(p), fromIndex: true };
  }
  const all = await listRepoPaths({ host: r.host, owner: r.owner, repo: r.repo, ref: r.ref });
  return { paths: r.dir ? all.filter((p) => p.startsWith(`${r.dir}/`)) : all, infoFor: () => undefined, fromIndex: false };
}

/** Templates by name; archetypes by class, then name. */
export function groupPaths(paths) {
  return {
    templates: paths.filter((p) => fileGroup(p) === "template").sort((a, b) => baseName(a).localeCompare(baseName(b))),
    archetypes: paths.filter((p) => fileGroup(p) === "archetype")
      .sort((a, b) => (rmTypeOf(a) ?? "").localeCompare(rmTypeOf(b) ?? "") || baseName(a).localeCompare(baseName(b))),
  };
}

// ---------- Reading descriptions as rows come into view ----------

// Rows are <li data-src data-path data-host> with .f-name, .f-rm and .f-desc inside.
// Each file is fetched only when its row scrolls into view, a few at a time.
const observer = new IntersectionObserver((entries) => {
  for (const e of entries) {
    if (!e.isIntersecting) continue;
    observer.unobserve(e.target);
    enqueue(e.target);
  }
}, { rootMargin: "200px" });

/** Reads the name and description of every row in `container` that still needs them. */
export function watchRows(container) {
  for (const li of container.querySelectorAll("li[data-src]")) observer.observe(li);
}

const queue = [];
let running = 0;
function enqueue(li) {
  queue.push(li);
  pump();
}
function pump() {
  while (running < 6 && queue.length) {
    const li = queue.shift();
    running++;
    describe(li).finally(() => { running--; pump(); });
  }
}

// When a host answers 429, stop reading files from it for a while instead of
// adding to the limit (GitLab then blocks the whole network for up to an hour).
const pausedUntil = {};
const PAUSE_MS = 10 * 60 * 1000;
const pausedNote = (host) => `Description paused: ${HOST_LABEL[host]} is limiting requests from your network. Reopen the list later to try again.`;

async function describe(li) {
  const { src, path, host } = li.dataset;
  const key = `oc-sum2:${LANG}:${src}`;
  let sum = cached(key);
  if (!sum && Date.now() < (pausedUntil[host] ?? 0)) {
    sum = { paused: true };
  } else if (!sum) {
    try {
      const res = await fetch(src);
      if (res.status === 429) {
        pausedUntil[host] = Date.now() + PAUSE_MS;
        sum = { paused: true };
      } else {
        if (!res.ok) throw new Error(`${res.status}`);
        sum = summarise(path, await res.text(), LANG);
        store(key, sum);
      }
    } catch {
      sum = { failed: true };
    }
  }
  const desc = li.querySelector(".f-desc");
  if (desc) {
    desc.classList.remove("pending");
    desc.textContent = sum.paused ? pausedNote(host) : sum.failed ? "Could not read the file." : sum.description ?? "No description.";
    desc.classList.toggle("missing", !!(sum.paused || sum.failed) || !sum.description);
  }
  if (sum.paused) {
    // Let the row try again the next time the list is opened.
    li.closest("details")?.removeAttribute("data-loaded");
    return;
  }
  if (sum.rmType && fileGroup(path) === "template") li.querySelector(".f-rm").innerHTML = rmLozenge(sum.rmType);
  if (sum.name) {
    const a = li.querySelector(".f-name");
    if (sum.name !== a.textContent) {
      a.title = baseName(path);
      a.textContent = sum.name;
    }
  }
}
