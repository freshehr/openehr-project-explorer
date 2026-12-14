// The repository view: one repository's templates and archetypes in a list, and the
// selected one shown in the viewer beside it. Shareable as
// repo.html?repo=github.com/owner/repo[/tree/<branch>/<folder>]&file=<path>.

import "./vendor/openehr-elements-0.1.0/index.js";
import { viewUrlFor, resolveSourceUrl } from "./template.js?v=2026-12-14.14";
import { fileFormat, rmTypeOf, rmLozenge } from "./summary.js?v=2026-12-14.14";
import { HOST_LABEL, hostIcon } from "./hosts.js?v=2026-12-14.14";
import { parseRepoLink, fetchRepo, linkKey } from "./repos.js?v=2026-12-14.14";
import { baseName, relTime, indexReady, indexEntry, repoFiles, groupPaths, watchRows } from "./files.js?v=2026-12-14.14";

const $ = (id) => document.getElementById(id);
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;

const params = new URLSearchParams(location.search);
const state = { repo: null, file: params.get("file") || null, index: null };

/** This page's link for a file of the repository. */
const pageUrl = (path) => {
  const p = new URLSearchParams({ repo: linkKey(state.repo) });
  if (path) p.set("file", path);
  return `repo.html?${p}`;
};

// ---------- The repository ----------

/** The repository the link names: from the index when it covers it, so no API call is needed. */
async function resolveRepo(link) {
  const ix = await indexReady;
  state.index = ix;
  const e = indexEntry(link);
  if (e && (!link.ref || link.ref === e.ref)) {
    return { ...e, files: undefined, ref: link.ref ?? e.ref, pinned: !!link.ref, dir: link.dir || undefined };
  }
  return fetchRepo(link);
}

function renderHead(r, fromIndex) {
  document.title = `${r.owner}/${r.repo} · openEHR Project Explorer`;
  $("rv-head").innerHTML = `
    <h1 class="rv-title"><span class="owner">${esc(r.owner)} /</span> ${esc(r.repo)}
      <a class="host" href="${esc(r.url)}" target="_blank" rel="noopener" title="Open on ${esc(HOST_LABEL[r.host])}" aria-label="Open ${esc(r.owner)}/${esc(r.repo)} on ${esc(HOST_LABEL[r.host])}">${hostIcon(r.host, 18)}</a></h1>
    ${r.description?.trim() ? `<p class="repo-desc">${esc(r.description)}</p>` : ""}
    <p class="files-note">On <code>${esc(r.ref)}</code>${r.dir ? ` in <code>${esc(r.dir)}/</code>` : ""}${fromIndex
      ? ` · from the index, built ${esc(relTime(state.index.built))} · <button type="button" class="ghost" id="rv-live" title="List the files on ${esc(HOST_LABEL[r.host])} now and read each one">Read live</button>`
      : ""}</p>`;
  $("rv-live")?.addEventListener("click", () => loadFiles({ live: true }));
}

// ---------- The list ----------

function fileRow(path, info) {
  const r = state.repo;
  const [, name, desc, keywords, purpose, rootType] = info ?? [];
  const extra = [keywords, purpose].filter(Boolean).join(" ");
  const rm = /\.adls?$/i.test(path) ? rmTypeOf(path) : rootType;
  return `<li${info ? "" : ` data-src="${esc(resolveSourceUrl(viewUrlFor(r, path)).fetchUrl)}"`} data-path="${esc(path)}" data-host="${r.host}"${extra ? ` data-extra="${esc(extra)}"` : ""}>
    <div class="f-head">
      <a class="f-name" href="${esc(pageUrl(path))}"${name && name !== baseName(path) ? ` title="${esc(baseName(path))}"` : ""}>${esc(name || baseName(path))}</a>
      <span class="f-rm">${rmLozenge(rm)}</span>
      <span class="f-fmt">${esc(fileFormat(path))}</span>
    </div>
    ${info ? `<div class="f-desc${desc ? "" : " missing"}">${esc(desc || "No description.")}</div>` : `<div class="f-desc pending">…</div>`}
  </li>`;
}

const groupHtml = (kind, paths, infoFor) => paths.length ? `<section class="f-group ${kind}">
    <h3>${kind === "template" ? "Templates" : "Archetypes"} <span data-total="${paths.length}">${paths.length}</span></h3>
    <ul class="files-list">${paths.map((p) => fileRow(p, infoFor(p))).join("")}</ul>
  </section>` : "";

async function loadFiles({ live = false } = {}) {
  const r = state.repo;
  const box = $("rv-files");
  box.innerHTML = `<p class="files-note">Listing…</p>`;
  try {
    const { paths, infoFor, fromIndex } = await repoFiles(r, { live });
    renderHead(r, fromIndex);
    if (!paths.length) {
      box.innerHTML = `<p class="files-note">No .adl, .adls, .oet, .opt or .t.json files here.</p>`;
      return;
    }
    const { templates, archetypes } = groupPaths(paths);
    box.innerHTML = `<p class="files-note">${plural(templates.length, "template", "templates")}, ${plural(archetypes.length, "archetype", "archetypes")}</p>`
      + groupHtml("template", templates, infoFor) + groupHtml("archetype", archetypes, infoFor)
      + `<p class="files-note f-nomatch" hidden>No templates or archetypes match the filter.</p>`;
    filterFiles();
    watchRows(box);
    markSelected(true);
  } catch (e) {
    box.innerHTML = `<p class="files-note err">${esc(e.message)}</p>`;
  }
}

/** Shows only the rows whose name, class, format, path or description has every word. */
function filterFiles() {
  const box = $("rv-files");
  const words = $("file-filter").value.toLowerCase().split(/\s+/).filter(Boolean);
  let any = false;
  for (const group of box.querySelectorAll(".f-group")) {
    let shown = 0;
    const rows = group.querySelectorAll("li[data-path]");
    for (const li of rows) {
      const hay = `${li.textContent} ${li.dataset.path} ${li.querySelector(".f-name")?.title ?? ""} ${li.dataset.extra ?? ""}`.toLowerCase();
      const ok = words.every((w) => hay.includes(w));
      li.hidden = !ok;
      if (ok) shown++;
    }
    group.querySelector("h3 span").textContent = words.length ? `${shown} of ${rows.length}` : String(rows.length);
    group.hidden = !shown;
    any ||= shown > 0;
  }
  const none = box.querySelector(".f-nomatch");
  if (none) none.hidden = any;
}

// ---------- The selected file ----------

function markSelected(scroll = false) {
  for (const li of $("rv-files").querySelectorAll("li[data-path]")) {
    const on = li.dataset.path === state.file;
    li.classList.toggle("selected", on);
    if (on) {
      li.querySelector(".f-name").setAttribute("aria-current", "page");
      if (scroll) li.scrollIntoView({ block: "nearest" });
    } else {
      li.querySelector(".f-name").removeAttribute("aria-current");
    }
  }
}

function showFile(path, { push = true } = {}) {
  state.file = path;
  const frame = $("rv-frame");
  const bar = $("rv-file-bar");
  if (!path) {
    frame.hidden = true;
    frame.removeAttribute("src");
    delete frame.dataset.started;
    bar.hidden = true;
    $("rv-placeholder").hidden = false;
    markSelected();
    return;
  }
  const view = viewUrlFor(state.repo, path);
  const src = `./?url=${encodeURIComponent(view)}&embed=1`;
  // Swap the frame's page without a history entry of its own, so Back follows this page's list.
  if (frame.dataset.started) frame.contentWindow.location.replace(src);
  else { frame.src = src; frame.dataset.started = "1"; }
  frame.hidden = false;
  $("rv-placeholder").hidden = true;
  bar.hidden = false;
  $("rv-file-path").textContent = path;
  $("rv-open-full").href = `./?url=${encodeURIComponent(view)}`;
  markSelected();
  const url = pageUrl(path);
  if (push) history.pushState({ file: path }, "", url);
  else history.replaceState({ file: path }, "", url);
}

// ---------- Wiring ----------

async function init() {
  const link = parseRepoLink(params.get("repo") ?? "");
  if (!link) {
    $("rv-head").innerHTML = `<p class="files-note err">Give a repository: <code>repo.html?repo=github.com/owner/repo</code></p>`;
    return;
  }
  try {
    state.repo = await resolveRepo(link);
  } catch (e) {
    $("rv-head").innerHTML = `<p class="files-note err">${esc(e.message)}</p>`;
    return;
  }
  renderHead(state.repo, false);
  if (state.file) showFile(state.file, { push: false });
  else history.replaceState(null, "", pageUrl());
  await loadFiles();
}

$("rv-files").addEventListener("click", (e) => {
  const li = e.target.closest("li[data-path]");
  if (!li) return;
  // Let a modified click open the file's own link in a new tab.
  if (e.target.closest("a") && (e.metaKey || e.ctrlKey || e.shiftKey || e.button !== 0)) return;
  e.preventDefault();
  showFile(li.dataset.path);
});
$("filter-form").addEventListener("submit", (e) => e.preventDefault());
let filterTimer;
$("file-filter").addEventListener("input", () => {
  clearTimeout(filterTimer);
  filterTimer = setTimeout(filterFiles, 150);
});
window.addEventListener("popstate", () => {
  showFile(new URLSearchParams(location.search).get("file") || null, { push: false });
});

init();
