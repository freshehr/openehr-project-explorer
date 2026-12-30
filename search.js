// Finds public repositories tagged with any of a set of topics (by default
// `openehr-content` and `openehr-knowledge-resources`) on GitHub, GitLab and Codeberg, and
// lists the templates and archetypes in each one, with the root node's
// description and a link to view them in the viewer. Runs in the browser.

import { esc } from "./vendor/openehr-elements-0.4.0/index.js";
import { viewUrlFor, resolveSourceUrl } from "./template.js?v=2026-12-30.4";
import { fileGroup, fileFormat, rmTypeOf, rmLozenge } from "./summary.js?v=2026-12-30.4";
import { cached, store, baseName, repoId, relTime, indexReady, indexed, repoFiles, groupPaths, watchRows } from "./files.js?v=2026-12-30.4";
import { HOST_LABEL, hostIcon } from "./hosts.js?v=2026-12-30.4";
import { SEARCH, parseRepoLink, fetchRepo, linkKey } from "./repos.js?v=2026-12-30.4";

const $ = (id) => document.getElementById(id);
const TOPIC_RE = /^[a-z0-9][a-z0-9-]{0,49}$/;
const DEFAULT_TOPICS = ["openehr-content", "openehr-knowledge-resources"];
const HOSTS = ["github", "gitlab", "codeberg"];
// Codeberg often limits searches, so it is only searched when turned on.
const DEFAULT_ON = ["github", "gitlab"];

const emptyRepos = () => Object.fromEntries(HOSTS.map((h) => [h, []]));
const state = { topics: DEFAULT_TOPICS, repos: emptyRepos(), status: {}, stale: {}, added: [], on: new Set(DEFAULT_ON) };

/** The providers being searched, in their usual order. */
const activeHosts = () => HOSTS.filter((h) => state.on.has(h));

// ---------- Repository search ----------


/** Repositories on `host` with any of the topics; a topic whose search fails is reported, the rest kept. */
async function searchHost(host) {
  const fn = SEARCH[host];
  const byId = new Map();
  const errors = [];
  for (const topic of state.topics) {
    const key = `oc-search:${host}:${topic}`;
    try {
      let repos = cached(key);
      if (!repos) { repos = await fn(topic); store(key, repos); }
      for (const r of repos) byId.set(`${r.owner}/${r.repo}`.toLowerCase(), r);
    } catch (e) {
      // Codeberg answers a throttled search with a 429 that carries no CORS header,
      // so the browser only sees a network error.
      errors.push(e instanceof TypeError
        ? (host === "codeberg" ? "Codeberg did not answer; it often limits API searches for a few minutes." : `Could not reach ${HOST_LABEL[host]}.`)
        : e.message);
    }
  }
  return { repos: [...byId.values()], error: errors[0], complete: !errors.length };
}

// ---------- Repositories added by link ----------


/** Adds the repository and opens its file list; returns an error message, if any. */
async function addRepo(text, { open = true } = {}) {
  const note = $("add-note");
  const link = parseRepoLink(text);
  if (!link) {
    note.textContent = `"${text}" is not a GitHub, GitLab or Codeberg repository link (e.g. https://github.com/owner/repo).`;
    note.className = "add-note err";
    return note.textContent;
  }
  note.textContent = `Reading ${link.owner}/${link.repo}…`;
  note.className = "add-note";
  try {
    const r = await fetchRepo(link);
    state.added = state.added.filter((a) => repoId(a) !== repoId(r));
    state.added.unshift(r);
    note.textContent = "";
    $("add-repo").value = "";
    render();
    syncUrl();
    if (open) {
      const el = $("results").querySelector(`.repo[data-id="${CSS.escape(repoId(r))}"]`);
      el?.querySelector("details[data-files]")?.setAttribute("open", "");
      el?.scrollIntoView({ block: "nearest" });
    }
  } catch (e) {
    note.textContent = e.message;
    note.className = "add-note err";
    return e.message;
  }
}

// The last complete answer per host and topic set, kept across visits so a
// throttled search still shows something (marked with its age).
const lastKey = (host) => `oc-last:${host}:${state.topics.join(",")}`;

async function load(host) {
  const topics = state.topics;
  state.status[host] = "loading";
  state.stale[host] = undefined;
  renderStatus();
  const { repos, error, complete } = await searchHost(host);
  if (topics !== state.topics) return; // The topics changed meanwhile; their own search is under way.
  state.repos[host] = repos;
  state.status[host] = error ?? "ok";
  if (complete) {
    try { localStorage.setItem(lastKey(host), JSON.stringify({ t: Date.now(), data: repos })); } catch { /* storage unavailable */ }
  } else if (!repos.length) {
    let last;
    try { last = JSON.parse(localStorage.getItem(lastKey(host)) ?? "null"); } catch { /* storage unavailable */ }
    state.repos[host] = last?.data ?? [];
    state.stale[host] = last?.t;
    if (!state.repos[host].length) {
      // Nothing saved in this browser: use the repositories the index found.
      const ix = await indexReady;
      if (topics !== state.topics) return;
      const fromIndex = (ix?.repos ?? []).filter((e) => e.host === host && e.listed === "topic"
        && e.topics.some((t) => state.topics.includes(t.toLowerCase())));
      if (fromIndex.length) {
        state.repos[host] = fromIndex;
        state.stale[host] = Date.parse(ix.built);
      }
    }
  }
  renderStatus();
  render();
}

// ---------- Prebuilt index ----------

indexReady.then((ix) => { state.index = ix; }).finally(() => { state.indexSettled = true; renderSearching(); });

/** Text the file filter matches for an indexed file (same fields as a row on screen, plus keywords and purpose). */
const indexHay = (f) => `${f[0]} ${baseName(f[0])} ${f[1] ?? ""} ${rmTypeOf(f[0]) ?? f[5] ?? ""} ${fileFormat(f[0])} ${f[2] ?? ""} ${f[3] ?? ""} ${f[4] ?? ""}`.toLowerCase();

// ---------- Rendering: repositories ----------

/** The spinner: on while any host is searched, or while a file filter waits for the index. */
function renderSearching() {
  const hosts = activeHosts().filter((h) => state.status[h] === "loading").map((h) => HOST_LABEL[h]);
  const waiting = !state.indexSettled && !!$("file-filter").value.trim();
  const text = hosts.length ? `Searching ${hosts.join(", ").replace(/, ([^,]*)$/, " and $1")}…`
    : waiting ? "Searching templates and archetypes…" : "";
  $("searching").hidden = !text;
  if ($("searching-text").textContent !== text) $("searching-text").textContent = text;
}

function renderStatus() {
  renderSearching();
  $("source-status").innerHTML = activeHosts().map((h) => {
    const s = state.status[h];
    const n = state.repos[h].length;
    const count = `${n} ${n === 1 ? "repository" : "repositories"}`;
    if (s === "loading") return `<span>${hostIcon(h)} searching…</span>`;
    if (s === "ok") return `<span>${hostIcon(h)} ${count}</span>`;
    if (!s) return "";
    const shown = state.stale[h] ? ` Showing the ${count} found ${esc(relTime(new Date(state.stale[h]).toISOString()))}.`
      : n ? ` Showing ${count} from the topics that answered.` : "";
    return `<span class="err">${hostIcon(h)} ${esc(s)}${shown} <button class="ghost" data-retry="${h}">Retry</button></span>`;
  }).join("");
}

function matches(r, q) {
  if (!q) return true;
  const hay = `${r.owner}/${r.repo} ${r.description} ${r.topics.join(" ")}`.toLowerCase();
  return q.toLowerCase().split(/\s+/).filter(Boolean).every((w) => hay.includes(w));
}


function render() {
  const q = $("filter").value.trim();
  const sort = $("sort").value;
  const addedIds = new Set(state.added.map(repoId));
  const found = activeHosts().flatMap((h) => state.repos[h]);
  const foundIds = new Set(found.map((r) => repoId(r).toLowerCase()));
  const list = [...found, ...extraRepos().filter((r) => !foundIds.has(repoId(r).toLowerCase()))]
    .filter((r) => !addedIds.has(repoId(r)) && state.on.has(r.host) && matches(r, q));
  list.sort((a, b) =>
    sort === "stars" ? b.stars - a.stars || a.repo.localeCompare(b.repo)
    : sort === "name" ? `${a.owner}/${a.repo}`.localeCompare(`${b.owner}/${b.repo}`, undefined, { sensitivity: "base" })
    : Date.parse(b.updated ?? 0) - Date.parse(a.updated ?? 0));

  const busy = activeHosts().some((h) => state.status[h] === "loading");
  const none = list.length || busy ? "" : `<p class="none">${!state.on.size ? "Choose at least one provider to search." : q ? "No repositories match the filter." : "No repositories found with these topics."}</p>`;
  // Keep open file lists open across re-renders.
  const wasOpen = new Set([...$("results").querySelectorAll(".repo")].filter((a) => a.querySelector("details[data-files]")?.open).map((a) => a.dataset.id));
  $("results").innerHTML = [...state.added, ...list].map((r) => `<article class="repo${r.added ? " added" : ""}" data-id="${esc(repoId(r))}">
      <div class="repo-top">
        <button type="button" class="repo-name" data-toggle-files aria-expanded="${wasOpen.has(repoId(r))}" title="Show the templates and archetypes"><span class="owner">${esc(r.owner)} /</span> ${esc(r.repo)}</button>
        <a class="host" href="${esc(r.url)}" target="_blank" rel="noopener" title="Open on ${esc(HOST_LABEL[r.host])}" aria-label="Open ${esc(r.owner)}/${esc(r.repo)} on ${esc(HOST_LABEL[r.host])}">${hostIcon(r.host, 18)}</a>
        ${r.added ? `<span class="chip added">added by link</span>` : ""}
        ${r.listed === "extra" ? `<span class="chip" title="Listed in the content index's extra-repos.txt, without the topics">listed</span>` : ""}
        ${r.archived ? `<span class="chip">archived</span>` : ""}
      </div>
      <span class="repo-meta"><a href="repo.html?repo=${encodeURIComponent(linkKey(r))}" title="Browse this repository's templates and archetypes beside the viewer">Browse</a> · <a href="${esc(r.readme ?? `${r.url}#readme`)}" target="_blank" rel="noopener">README</a>${r.stars != null ? ` · ★ ${r.stars}` : ""}${r.updated ? ` · updated ${esc(relTime(r.updated))}` : ""}${r.added ? ` · <button type="button" class="ghost" data-remove="${esc(repoId(r))}" title="Remove from this list">Remove</button>` : ""}</span>
      ${r.description.trim()
        ? `<p class="repo-desc">${esc(r.description)}</p>`
        : `<p class="repo-desc missing">No description on ${HOST_LABEL[r.host]}.</p>`}
      <div class="topics">${r.topics.map((t) => `<button type="button" class="${state.topics.includes(t.toLowerCase()) ? "searched" : ""}" data-topic="${esc(t)}" title="Filter by ${esc(t)}">${esc(t)}</button>`).join("")}</div>
      <details data-files${wasOpen.has(repoId(r)) ? " open" : ""}><summary>Templates and archetypes</summary><div class="files-body"><p class="files-note">Listing…</p></div></details>
    </article>`).join("") + none;
  for (const el of $("results").querySelectorAll("details[data-files]")) {
    el.addEventListener("toggle", () => {
      el.closest(".repo").querySelector("[data-toggle-files]")?.setAttribute("aria-expanded", String(el.open));
      if (el.open) showFiles(el);
    });
    if (el.open) showFiles(el);
  }
  if ($("file-filter").value.trim()) filterAllFiles();
}

/** Repositories the explorer lists by hand (the content index's extra-repos.txt), shown with the default topics. */
function extraRepos() {
  if (state.topics.join(",") !== DEFAULT_TOPICS.join(",")) return [];
  return (state.index?.repos ?? []).filter((e) => e.listed === "extra");
}

// ---------- Rendering: files in a repository ----------

const repoById = (id) => [...state.added, ...HOSTS.flatMap((h) => state.repos[h]), ...extraRepos()].find((r) => repoId(r) === id);
const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;

/** A file's row; `info` is its entry from the index, if the list came from there. */
function fileRow(r, path, info) {
  const view = viewUrlFor(r, path);
  const [, name, desc, keywords, purpose, rootType] = info ?? [];
  // Archetypes: the class in the file name. Templates: their root archetype's class, from the index or the file.
  const rm = fileGroup(path) === "archetype" ? rmTypeOf(path) : rootType;
  const extra = [keywords, purpose].filter(Boolean).join(" ");
  return `<li${info ? "" : ` data-src="${esc(resolveSourceUrl(view).fetchUrl)}"`} data-path="${esc(path)}" data-host="${r.host}"${extra ? ` data-extra="${esc(extra)}"` : ""}>
    <div class="f-head">
      <a class="f-name" href="./?url=${encodeURIComponent(view)}"${name && name !== baseName(path) ? ` title="${esc(baseName(path))}"` : ""}>${esc(name || baseName(path))}</a>
      <span class="f-rm">${rmLozenge(rm)}</span>
      <span class="f-fmt">${esc(fileFormat(path))}</span>
    </div>
    ${info ? `<div class="f-desc${desc ? "" : " missing"}">${esc(desc || "No description.")}</div>` : `<div class="f-desc pending">…</div>`}
    ${keywords ? `<div class="f-kw">${esc(keywords)}</div>` : ""}
    <div class="f-path">${esc(path)}</div>
  </li>`;
}

function fileGroupHtml(r, kind, paths, infoFor) {
  if (!paths.length) return "";
  return `<section class="f-group ${kind}">
    <h3>${kind === "template" ? "Templates" : "Archetypes"} <span data-total="${paths.length}">${paths.length}</span></h3>
    <ul class="files-list">${paths.map((p) => fileRow(r, p, infoFor?.(p))).join("")}</ul>
  </section>`;
}

async function showFiles(details) {
  if (details.dataset.loaded) return;
  details.dataset.loaded = "1";
  const body = details.querySelector(".files-body");
  const r = repoById(details.closest(".repo").dataset.id);
  if (!r.ref) {
    body.innerHTML = `<p class="files-note">This repository is empty.</p>`;
    return;
  }
  try {
    const { paths, infoFor, fromIndex: ix } = await repoFiles(r, { live: !!details.dataset.live });
    const where = `<code>${esc(r.ref)}</code>${r.dir ? ` in <code>${esc(r.dir)}/</code>` : ""}`
      + (ix ? ` · from the index, built ${esc(relTime(state.index.built))} · <button type="button" class="ghost" data-live title="List the files on ${esc(HOST_LABEL[r.host])} now and read each one">Read live</button>` : "");
    if (!paths.length) {
      body.innerHTML = `<p class="files-note">No .adl, .adls, .oet, .opt or .t.json files on ${where}.</p>`;
      return;
    }
    const { templates, archetypes } = groupPaths(paths);
    details.querySelector("summary").textContent =
      `Templates and archetypes: ${plural(templates.length, "template", "templates")}, ${plural(archetypes.length, "archetype", "archetypes")}`;
    body.innerHTML = `<p class="files-note">On ${where}</p>`
      + fileGroupHtml(r, "template", templates, infoFor) + fileGroupHtml(r, "archetype", archetypes, infoFor)
      + `<p class="files-note f-nomatch" hidden>No templates or archetypes match the filter.</p>`;
    filterFiles(body, $("file-filter").value);
    watchRows(body);
  } catch (e) {
    delete details.dataset.loaded;
    body.innerHTML = `<p class="files-note">${esc(e.message)}</p>`;
  }
}

/**
 * Applies the page's file filter. Indexed repositories are searched whole: those with
 * matches open their list, the others are hidden. Repositories not in the index are
 * filtered only where their list is open.
 */
function filterAllFiles() {
  const text = $("file-filter").value;
  const words = text.toLowerCase().split(/\s+/).filter(Boolean);
  let files = 0, repos = 0, unindexed = 0;
  for (const article of $("results").querySelectorAll(".repo")) {
    const details = article.querySelector("details[data-files]");
    const r = repoById(article.dataset.id);
    const ix = r && !details.dataset.live ? indexed(r) : undefined;
    if (!words.length) {
      article.hidden = false;
      if (details.dataset.auto) { delete details.dataset.auto; details.open = false; }
    } else if (ix) {
      const n = ix.files.filter((f) => { const hay = indexHay(f); return words.every((w) => hay.includes(w)); }).length;
      article.hidden = n === 0;
      if (n) {
        files += n; repos++;
        if (!details.open) { details.dataset.auto = "1"; details.open = true; }
      }
    } else {
      article.hidden = false;
      unindexed++;
    }
    const body = details.querySelector(".files-body");
    if (body.querySelector(".f-group")) filterFiles(body, text);
  }
  const status = $("file-status");
  if (!words.length || !state.index) { status.hidden = true; return; }
  status.hidden = false;
  status.innerHTML = `<b>${files}</b> ${files === 1 ? "template or archetype matches" : "templates and archetypes match"} “${esc(text.trim())}” in ${plural(repos, "repository", "repositories")}`
    + ` (from the index built ${esc(relTime(state.index.built))})`
    + (unindexed ? `. ${plural(unindexed, "repository is", "repositories are")} not in the index; ${unindexed === 1 ? "it is" : "they are"} filtered only when opened.` : ".");
}

/** Shows only the rows whose name, RM type, format, path or (once read) description has every word. */
function filterFiles(body, text) {
  const words = text.toLowerCase().split(/\s+/).filter(Boolean);
  let any = false;
  for (const group of body.querySelectorAll(".f-group")) {
    let shown = 0;
    const rows = group.querySelectorAll("li[data-path]");
    for (const li of rows) {
      const hay = `${li.textContent} ${li.querySelector(".f-name")?.title ?? ""} ${li.dataset.extra ?? ""}`.toLowerCase();
      const ok = words.every((w) => hay.includes(w));
      li.hidden = !ok;
      if (ok) shown++;
    }
    const count = group.querySelector("h3 span");
    count.textContent = words.length ? `${shown} of ${rows.length}` : String(rows.length);
    group.hidden = !shown;
    any ||= shown > 0;
  }
  body.querySelector(".f-nomatch").hidden = any;
}

// ---------- Wiring ----------

function parseTopics(s) {
  const list = [...new Set(String(s ?? "").toLowerCase().split(/[\s,]+/).filter(Boolean))];
  return list.length && list.length <= 5 && list.every((t) => TOPIC_RE.test(t)) ? list : undefined;
}

function syncUrl() {
  const p = new URLSearchParams();
  if (state.topics.join(",") !== DEFAULT_TOPICS.join(",")) p.set("topic", state.topics.join(","));
  if ($("filter").value.trim()) p.set("q", $("filter").value.trim());
  if ($("file-filter").value.trim()) p.set("files", $("file-filter").value.trim());
  const on = activeHosts().join(",");
  if (on !== DEFAULT_ON.join(",")) p.set("host", on || "none");
  if ($("sort").value !== "updated") p.set("sort", $("sort").value);
  for (const r of [...state.added].reverse()) p.append("repo", linkKey(r));
  const qs = p.toString();
  history.replaceState(null, "", qs ? `?${qs}` : location.pathname);
}

function setTopics(topics) {
  state.topics = topics;
  $("topic").value = topics.join(", ");
  state.repos = emptyRepos();
  state.status = {};
  for (const h of activeHosts()) load(h);
  if (!state.on.size) { renderStatus(); render(); }
}

/** The providers named in a link's `host` (comma-separated, or "none"); the default ones if it names none. */
function parseHosts(s) {
  if (s === "none") return [];
  const list = String(s ?? "").toLowerCase().split(",").map((h) => h.trim()).filter((h) => HOSTS.includes(h));
  return list.length ? list : DEFAULT_ON;
}

function renderProviders() {
  for (const b of $("providers").querySelectorAll("[data-provider]")) b.setAttribute("aria-pressed", String(state.on.has(b.dataset.provider)));
}

/** Turns a provider on, searching it unless its results are already here, or off, hiding them. */
function toggleProvider(host) {
  if (!state.on.delete(host)) {
    state.on.add(host);
    if (!["ok", "loading"].includes(state.status[host])) load(host);
  }
  renderProviders();
  renderStatus();
  render();
  syncUrl();
}

function init() {
  const p = new URLSearchParams(location.search);
  $("filter").value = p.get("q") ?? "";
  $("file-filter").value = p.get("files") ?? "";
  let filterTimer;
  $("file-filter").addEventListener("input", () => {
    clearTimeout(filterTimer);
    filterTimer = setTimeout(() => { renderSearching(); filterAllFiles(); syncUrl(); }, 200);
  });
  state.on = new Set(parseHosts(p.get("host")));
  for (const b of $("providers").querySelectorAll("[data-provider]")) {
    b.querySelector(".provider-icon").innerHTML = hostIcon(b.dataset.provider);
    b.addEventListener("click", () => toggleProvider(b.dataset.provider));
  }
  renderProviders();
  if (["stars", "name"].includes(p.get("sort"))) $("sort").value = p.get("sort");

  $("search-form").addEventListener("submit", (e) => e.preventDefault());
  $("add-form").addEventListener("submit", (e) => { e.preventDefault(); addRepo($("add-repo").value); });
  for (const id of ["filter", "sort"]) $(id).addEventListener("input", () => { render(); syncUrl(); });
  $("topic").addEventListener("change", () => {
    const t = parseTopics($("topic").value);
    if (!t) { $("topic").value = state.topics.join(", "); return; }
    setTopics(t);
    syncUrl();
  });
  $("results").addEventListener("click", (e) => {
    const live = e.target.closest("[data-live]");
    if (live) {
      const details = live.closest("details[data-files]");
      details.dataset.live = "1";
      delete details.dataset.loaded;
      showFiles(details);
      return;
    }
    const name = e.target.closest("[data-toggle-files]");
    if (name) {
      const details = name.closest(".repo").querySelector("details[data-files]");
      details.open = !details.open;
      return;
    }
    const rm = e.target.closest("[data-remove]");
    if (rm) {
      state.added = state.added.filter((r) => repoId(r) !== rm.dataset.remove);
      render();
      syncUrl();
      return;
    }
    const t = e.target.closest("[data-topic]");
    if (!t) return;
    $("filter").value = t.dataset.topic;
    render();
    syncUrl();
  });
  $("source-status").addEventListener("click", (e) => {
    const b = e.target.closest("[data-retry]");
    if (b) load(b.dataset.retry);
  });

  setTopics(parseTopics(p.get("topic")) ?? DEFAULT_TOPICS);
  indexReady.then((ix) => { if (ix) render(); });
  // Repositories added by link (shareable as ?repo=github.com/owner/repo), in order, each opened.
  (async () => {
    const errors = [];
    for (const link of p.getAll("repo").slice(0, 10)) {
      const err = await addRepo(link, { open: true });
      if (err) errors.push(err);
    }
    if (errors.length) { $("add-note").textContent = errors.join(" "); $("add-note").className = "add-note err"; }
  })();
}

init();
