import * as lib from "./vendor/ehrtslib-0.24.0-parser.min.js";
import { analyse, resolveSourceUrl, toMindmapData, toMarkdown, toAdl2 } from "./model.js?v=2026-12-30.4";
import { templateKind, prefetchListing } from "./template.js?v=2026-12-30.4";
import { hostIcon } from "./hosts.js?v=2026-12-30.4";
import { esc, linkify, rmOf, lozengeHtml as rmLozenge, bindingsHtml, commentHtml, annotationsHtml } from "./vendor/openehr-elements-0.4.0/index.js";
import { linkKey } from "./repos.js?v=2026-12-30.4";
import { highlight, languageOf, HIGHLIGHT_LIMIT } from "./syntax.js?v=2026-12-30.4";

const MARKMAP_URL = "https://cdn.jsdelivr.net/npm/markmap-view@0.18.13/+esm";
// The full ehrtslib bundle (template flattening, Web Template) is only loaded for templates.
const CORE_URL = "./vendor/ehrtslib-0.24.0-core.min.js";

const KIND_LABEL = { "t.json": "Template · Archetype Designer", oet: "Template · OET", opt: "Operational template", wt: "Web template" };

const $ = (sel) => document.querySelector(sel);
const state = { source: null, language: null, view: "tree", doc: null, result: null, mm: null, showContext: false, showSlots: false, showGroups: true };

// ---------- Documents ----------

/** An archetype: parsed on demand per language. */
function archetypeDoc(text) {
  const cache = new Map();
  const doc = {
    kind: "archetype",
    warnings: [],
    view(language) {
      const key = language ?? "";
      if (!cache.has(key)) cache.set(key, analyse(lib, text, language));
      const r = cache.get(key);
      doc.languages = r.languages;
      return r;
    },
  };
  return doc;
}

async function openDocument(text, src, localFiles = []) {
  const kind = templateKind(src.path, text);
  const what = kind ? "template" : "archetype";
  await showBusy(what);
  let doc;
  try {
    if (kind) {
      const [core, T] = await Promise.all([import(CORE_URL), import("./template.js?v=2026-12-30.4")]);
      doc = await T.loadTemplate(core, { src, text, localFiles, onProgress: () => showBusy(what) });
    } else {
      doc = archetypeDoc(text);
    }
  } catch (e) {
    console.error(e);
    return showStatus(`The file could not be read: ${esc(e.message)}`, true);
  }
  state.doc = doc;
  state.rootText = text;
  state.localFiles = localFiles;
  state.fileSet = null;
  // The original files, for the Source tab: the template's own first, then the archetypes it used.
  const name = (src.path ?? "").split("/").pop() || "file";
  state.sources = doc.files?.some((f) => f.text != null)
    ? doc.files.filter((f) => f.text != null).map((f) => ({ name: f.name, text: f.text, url: f.url, label: f.source === "root" ? "template" : f.repoLabel }))
    : [{ name, text, url: src.viewUrl }];
  state.sourceIndex = 0;
  state.adl2 = null;
  // A new file starts with no filter.
  $("#tree-filter").value = $("#tree").filter = "";
  state.adl2Index = 0;
  state.sourceDirty = true;
  $("#adl2-tab").hidden = !(doc.kind === "archetype" || state.sources.some((f) => /\.adls?$/i.test(f.name)));
  await showBusy(what);
  render();
}

// ---------- Loading ----------

async function loadFromUrl(input) {
  const src = resolveSourceUrl(input);
  state.source = src;
  const isTemplate = !!templateKind(src.path ?? "", "");
  if (isTemplate) {
    // These take as long as the template itself: start them alongside it.
    import(CORE_URL).catch(() => { /* reported when it is needed */ });
    prefetchListing(src);
  }
  showBusy(isTemplate ? "template" : /\.adls?$/i.test(src.path ?? "") ? "archetype" : "");
  let res;
  try {
    res = await fetch(src.fetchUrl, { cache: "no-cache" });
  } catch {
    return showStatus(`Could not fetch the file. The site may not allow browsers to read it (CORS), or the link is wrong.<br><small>${esc(src.fetchUrl)}</small>`, true);
  }
  if (res.status === 429) {
    const host = { github: "GitHub", gitlab: "GitLab", codeberg: "Codeberg" }[src.host] ?? "The server";
    return showStatus(`${host} is limiting requests from your network right now (too many requests). Try again later; for GitLab this can take up to an hour.<br><small>${esc(src.fetchUrl)}</small>`, true);
  }
  if (!res.ok) {
    return showStatus(`The server answered ${res.status}${res.statusText ? ` ${esc(res.statusText)}` : ""}${res.status === 404 ? " (not found)" : ""}. Check the link, branch name and that the repository is public.<br><small>${esc(src.fetchUrl)}</small>`, true);
  }
  openDocument(await res.text(), src);
}

async function loadFromFiles(fileList) {
  const files = await Promise.all([...fileList].map(async (f) => ({ path: f.name, text: await f.text() })));
  // The template (if any) is the root; the other files supply its archetypes.
  const root = files.find((f) => templateKind(f.path, f.text)) ?? files[0];
  const others = files.filter((f) => f !== root);
  state.source = { viewUrl: null, path: root.path, local: true };
  openDocument(root.text, state.source, others);
}

// ---------- Rendering ----------

/**
 * The tree without its RM attribute groups (data, state, protocol …): their contents
 * move up to the group's parent. Makes a copy; the document keeps its own tree.
 */
function withoutGroups(n) {
  const kids = (n.children ?? []).flatMap((c) => (c.group ? withoutGroups(c).children : [withoutGroups(c)]));
  return { ...n, children: kids };
}

function render() {
  const doc = state.doc;
  if (!doc) return;
  let r;
  try {
    r = doc.view(state.language, { showContext: state.showContext, showSlots: state.showSlots });
  } catch (e) {
    console.error(e);
    return showStatus(`The file could not be read: ${esc(e.message)}`, true);
  }
  if (r.tree && !state.showGroups) r = { ...r, tree: withoutGroups(r.tree) };
  if (!r.tree) {
    return showStatus(`The parser reported errors:<ul>${(r.errors ?? []).map((x) => `<li>${esc(typeof x === "string" ? x : JSON.stringify(x))}</li>`).join("")}</ul>`, true);
  }
  state.result = r;
  state.language = r.language;
  $("#empty").hidden = true;
  $("#status").hidden = true;
  $("#result").hidden = false;
  $("#ctx-toggle").hidden = !["t.json", "opt", "wt"].includes(doc.kind);
  $("#slots-toggle").hidden = !["t.json", "oet"].includes(doc.kind);
  renderHead(r, doc);
  renderDownload(doc);
  renderTree(r.tree);
  const nBind = countBindings(r.tree);
  $("#show-bindings").disabled = !nBind;
  $("#bind-toggle").title = nBind ? `Show the ${nBind} term binding${nBind === 1 ? "" : "s"} (SNOMED CT, LOINC …) in this ${doc.kind === "archetype" ? "archetype" : "template"}` : "No term bindings in this file";
  renderFiles(doc);
  renderWarnings([...(doc.warnings ?? []), ...(r.errors ?? []), ...(r.warnings ?? [])]);
  state.mmDirty = true;
  setView(state.view);
}

function renderHead(r, doc) {
  const m = r.meta;
  // A template is titled by its template id; its root node's name (the composition's
  // name, e.g. at0000.1) goes on the line below with the root's class and archetype.
  const isTemplate = !!KIND_LABEL[doc.kind] && !!m.archetypeId;
  const title = isTemplate ? m.archetypeId : r.tree.label;
  document.title = `${title} · openEHR Project Explorer`;
  $("#concept").textContent = title;
  $("#archetype-id").textContent = (isTemplate ? r.tree.hrid ?? r.tree.archetypeId : m.hrid ?? m.archetypeId) ?? "";
  $("#archetype-id").hidden = !$("#archetype-id").textContent;
  // A .t.json template has an id of its own beside its root archetype's.
  $("#template-hrid").textContent = isTemplate ? (m.hrid ?? "") : "";
  $("#template-hrid-box").hidden = !$("#template-hrid").textContent;
  const rootName = $("#root-name");
  rootName.hidden = !isTemplate;
  rootName.innerHTML = isTemplate ? `${rmLozenge(rmOf(r.tree))} <span class="root-label">${esc(r.tree.label ?? "")}</span>` : "";
  const kind = $("#kind");
  kind.textContent = KIND_LABEL[doc.kind] ?? "";
  kind.hidden = !KIND_LABEL[doc.kind];
  const lc = $("#lifecycle");
  lc.textContent = (m.lifecycle ?? "").replace(/_/g, " ");
  lc.hidden = !m.lifecycle;
  lc.dataset.state = (m.lifecycle ?? "").toLowerCase();
  const link = $("#source-link");
  if (state.source?.viewUrl) { link.href = state.source.viewUrl; link.hidden = false; link.innerHTML = sourceLabel(state.source); }
  else { link.hidden = true; }
  const repoLink = $("#repo-link");
  const src = state.source;
  repoLink.hidden = !(src?.host && src.owner && src.repo && src.ref);
  if (!repoLink.hidden) {
    const key = linkKey({ host: src.host, owner: src.owner, repo: src.repo, ref: src.ref, pinned: true });
    repoLink.href = `repo.html?repo=${encodeURIComponent(key)}${src.path ? `&file=${encodeURIComponent(src.path)}` : ""}`;
  }
  $("#author").textContent = [m.author?.name, m.author?.organisation].filter(Boolean).join(", ");
  $("#root-bindings").innerHTML = bindingsHtml(r.tree.bindings);
  $("#concept-desc").textContent = r.tree.description ?? "";
  $("#concept-comment").innerHTML = (r.tree.comment ? commentHtml(r.tree) : "") +
    (r.tree.annotations && Object.keys(r.tree.annotations).length ? `<div class="tree">${annotationsHtml(r.tree.annotations)}</div>` : "");

  const rows = [
    ["Purpose", m.purpose], ["Use", m.use], ["Misuse", m.misuse],
    ["Keywords", m.keywords?.length ? m.keywords.join(", ") : null],
    ["References", m.other?.references], ["Revision", m.other?.revision],
    ["Translations", m.translations?.length ? m.translations.map((t) => [t.language, t.author].filter(Boolean).join(": ")).join("; ") : null],
    ["Copyright", m.copyright], ["Licence", m.other?.licence],
  ].filter(([, val]) => val);
  $("#about-list").innerHTML = rows.map(([k, val]) => `<dt>${k}</dt><dd>${linkify(esc(val)).replace(/\n/g, "<br>")}</dd>`).join("");
  $("#about").hidden = !rows.length;

  const sel = $("#lang");
  const langs = r.languages ?? [];
  sel.innerHTML = langs.map((l) => `<option value="${esc(l)}"${l === r.language ? " selected" : ""}>${esc(l)}</option>`).join("");
  sel.disabled = langs.length < 2;
}

function sourceLabel(s) {
  if (s.host && s.owner) return `${hostIcon(s.host, 14)} ${esc(`${s.owner}/${s.repo}@${s.ref}`)}`;
  return "source";
}

/** For templates: the files that were loaded, with links, and the archetypes that weren't found. */
function renderFiles(doc) {
  const box = $("#files");
  const files = doc.files ?? [];
  const missing = doc.unresolved ?? [];
  box.hidden = !(files.length > 1 || missing.length);
  if (box.hidden) return;
  const opt = doc.kind === "opt" || doc.kind === "wt";
  box.querySelector("summary").textContent = `Files used (${files.length})${missing.length ? ` · ${missing.length} ${opt ? "archetype sources" : ""} not found`.replace("  ", " ") : ""}`;
  const li = files.map((f) => {
    const viewer = f.url && /\.adls?$/i.test(f.name) ? ` · <a href="?url=${encodeURIComponent(f.url)}">view</a>` : "";
    const name = f.url ? `<a href="${esc(f.url)}" target="_blank" rel="noopener">${esc(f.name)}</a>` : esc(f.name);
    return `<li>${name} <span class="muted">${esc(f.source === "root" ? "template" : f.repoLabel)}</span>${viewer}</li>`;
  });
  // An OPT or Web Template already contains its archetypes: their sources only add slot names.
  const optional = doc.kind === "opt" || doc.kind === "wt";
  const why = optional ? "source not found (only used to name filled slots)" : "not found in the repository or the CKM mirror";
  const miss = missing.map((id) => `<li class="missing${optional ? " optional" : ""}">${esc(id)} <span class="muted">${why}</span></li>`);
  box.querySelector("ul").innerHTML = [...li, ...miss].join("");
  if (missing.length && !optional) box.open = true;
}

function renderWarnings(items) {
  const box = $("#warnings");
  box.hidden = !items.length;
  box.querySelector("ul").innerHTML = items.map((w) => `<li>${esc(typeof w === "string" ? w : JSON.stringify(w))}</li>`).join("");
}

// ---------- Tree ----------
// The tree itself is <oe-template-tree>, shared with Noust (vendor/openehr-elements-*).
// So are the helpers that draw the root's bindings, comment and annotations in the header.

function renderTree(tree) {
  const el = $("#tree");
  el.pathStyle = state.pathStyle;
  el.tree = tree;
}

/** How many bindings a tree has, on nodes and on coded values. */
const countBindings = (n) => (n.bindings?.length ?? 0) +
  (n.dataTypes ?? []).reduce((a, d) => a + (d.codes ?? []).reduce((b, c) => b + (c.bindings?.length ?? 0), 0), 0) +
  (n.children ?? []).reduce((a, c) => a + countBindings(c), 0);

// ---------- Mind map ----------

let markmapModule;
async function renderMindmap() {
  if (!state.result) return;
  const svg = $("#mm-svg-el");
  try {
    markmapModule ??= await import(MARKMAP_URL);
  } catch {
    $("#mindmap").insertAdjacentHTML("afterbegin", `<p class="status error">Could not load the mind-map library from the CDN.</p>`);
    return;
  }
  const { Markmap, deriveOptions } = markmapModule;
  const data = toMindmapData(state.result.tree, {
    showValues: $("#mm-values").checked, showCodes: $("#show-paths").checked,
    showOccurrences: $("#mm-occ").checked, showTypes: $("#mm-types").checked, showArchetypeIds: $("#mm-arch").checked,
  });
  if (!state.mm) {
    svg.innerHTML = "";
    state.mm = Markmap.create(svg, deriveOptions({ initialExpandLevel: -1, spacingVertical: 6, paddingX: 10, duration: 300, maxWidth: 320, color: ["#9aa3ad"] }), data);
    if (!state.mmObserved) {
      new ResizeObserver(() => fitSoon()).observe($("#mindmap"));
      state.mmObserved = true;
    }
  } else {
    await state.mm.setData(data);
  }
  state.mmDirty = false;
  fitSoon();
}

// Markmap measures labels asynchronously; fitting straight away can place the map off-screen.
let fitTimer;
function fitSoon() {
  clearTimeout(fitTimer);
  fitTimer = setTimeout(() => {
    if (!state.mm || $("#mindmap").hidden) return;
    requestAnimationFrame(() => requestAnimationFrame(() => state.mm.fit()));
  }, 150);
}

/** Hover tooltip for mind-map labels and code-list rows (descriptions live in data-desc). */
function wireTooltip() {
  const host = $("#mindmap");
  const tip = $("#mm-tip");
  host.addEventListener("mousemove", (e) => {
    const el = e.target.closest?.("[data-desc]");
    if (!el || !host.contains(el)) { tip.hidden = true; return; }
    tip.textContent = el.dataset.desc;
    tip.hidden = false;
    const box = host.getBoundingClientRect();
    let x = e.clientX - box.left + 14, y = e.clientY - box.top + 16;
    const w = tip.offsetWidth, h = tip.offsetHeight;
    if (x + w > box.width - 8) {
      const left = e.clientX - box.left - w - 14;
      x = left >= 8 ? left : Math.max(8, box.width - w - 8);
    }
    if (y + h > box.height - 8) y = Math.max(8, e.clientY - box.top - h - 12);
    tip.style.transform = `translate(${x}px, ${y}px)`;
  });
  host.addEventListener("mouseleave", () => (tip.hidden = true));
}

function downloadSvg() {
  const live = $("#mm-svg-el");
  const svg = live.cloneNode(true);
  svg.setAttribute("xmlns", "http://www.w3.org/2000/svg");
  const bbox = live.getBBox();
  svg.setAttribute("viewBox", `${bbox.x - 20} ${bbox.y - 20} ${bbox.width + 40} ${bbox.height + 40}`);
  // Carry the box/label styles into the file.
  const css = [...document.styleSheets].flatMap((s) => { try { return [...s.cssRules]; } catch { return []; } })
    .map((r) => r.cssText).filter((t) => /\.mm-/.test(t)).join("\n");
  svg.insertAdjacentHTML("afterbegin", `<style>${css}</style>`);
  const blob = new Blob([svg.outerHTML], { type: "image/svg+xml" });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = `${state.result.meta.archetypeId ?? "archetype"}.svg`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

// ---------- Download the file set ----------

const PARENT_RE = /\bspeciali[sz]e\s+(openEHR-[A-Za-z0-9_]+-[A-Za-z0-9_]+\.[A-Za-z0-9_\-]+\.v[\w.\-]+)/;

/** Offered for templates that use archetypes, and for specialised archetypes. */
function renderDownload(doc) {
  const btn = $("#download-set");
  const isTemplate = ["t.json", "oet", "opt", "wt"].includes(doc.kind);
  const parent = !isTemplate && doc.kind === "archetype" ? PARENT_RE.exec(state.rootText ?? "")?.[1] : null;
  btn.hidden = !isTemplate && !parent;
  btn.disabled = false;
  btn.textContent = "Download files (.zip)";
  btn.title = isTemplate
    ? "The template and every archetype it uses (and their parents), as a zip"
    : `This archetype, the archetype it specialises (${parent}) and that one's parents, as a zip`;
}

async function downloadFileSet() {
  const btn = $("#download-set");
  const doc = state.doc;
  const src = state.source ?? {};
  btn.disabled = true;
  btn.textContent = "Collecting files…";
  try {
    let set = state.fileSet;
    if (!set && doc.files?.length && doc.files.every((f) => f.text != null)) {
      set = { files: doc.files, unresolved: doc.unresolved ?? [] };
    }
    if (!set) {
      const [core, T] = await Promise.all([import(CORE_URL), import("./template.js?v=2026-12-30.4")]);
      set = await T.collectFileSet(core, { src, text: state.rootText, localFiles: state.localFiles ?? [], onProgress: (m) => (btn.textContent = m) });
    }
    state.fileSet = set;
    btn.textContent = "Zipping…";
    const { makeZip } = await import("./zip.js?v=2026-12-30.4");
    const used = new Set();
    const entries = set.files.map((f) => {
      const folder = /\.adls?$/i.test(f.name) ? "archetypes" : "templates";
      let name = `${folder}/${f.name}`;
      for (let i = 2; used.has(name.toLowerCase()); i++) name = `${folder}/${f.name.replace(/(\.[^.]+)$/, `-${i}$1`)}`;
      used.add(name.toLowerCase());
      return { name, text: f.text, f };
    });
    const lines = [
      `Files for ${state.result?.tree?.label ?? src.path ?? "this file"}, collected by openEHR Project Explorer`,
      `https://freshehr.github.io/openehr-project-explorer/`,
      `on ${new Date().toISOString().slice(0, 10)}.`,
      "",
      ...entries.map((e) => `${e.name}  ←  ${e.f.source === "root" ? "opened file" : e.f.repoLabel}${e.f.url ? `  ${e.f.url}` : ""}`),
    ];
    if (set.unresolved?.length) lines.push("", "Not found in the repository or the openEHR CKM mirror:", ...set.unresolved.map((id) => `  ${id}`));
    const blob = await makeZip([...entries.map(({ name, text }) => ({ name, text })), { name: "FILES.txt", text: `${lines.join("\n")}\n` }]);
    const base = (src.path ?? "files").split("/").pop().replace(/\.(t\.json|oet|adls?|json)$/i, "");
    const a = Object.assign(document.createElement("a"), { href: URL.createObjectURL(blob), download: `${base}-files.zip` });
    document.body.append(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 10_000);
    btn.textContent = `Downloaded ${entries.length} file${entries.length === 1 ? "" : "s"}${set.unresolved?.length ? ` · ${set.unresolved.length} not found` : ""}`;
  } catch (e) {
    console.error(e);
    btn.textContent = "Download failed";
    btn.title = e.message;
  } finally {
    btn.disabled = false;
    setTimeout(() => { if (!btn.disabled) btn.textContent = "Download files (.zip)"; }, 4000);
  }
}

// ---------- Source ----------

/**
 * The files as ADL 2: an archetype converted by ehrtslib, or each archetype a
 * template uses, with its original_namespace as its namespace. Built when the
 * ADL2 tab is first opened. (ehrtslib 0.21's OPT2 writer still writes ADL 1.4
 * headers, so the template itself is not shown.)
 */
function adl2Files() {
  if (state.adl2) return state.adl2;
  const out = [];
  const doc = state.doc;
  const archetypes = doc?.kind === "archetype" ? (state.sources ?? []).slice(0, 1) : (state.sources ?? []).filter((f) => /\.adls?$/i.test(f.name));
  for (const f of archetypes) {
    try {
      const c = toAdl2(lib, f.text);
      const notes = [
        c.converted ? "Converted from ADL 1.4 by ehrtslib." : "Already ADL 2.",
        c.namespace ? `Namespace ${c.namespace}, from original_namespace.` : "No original_namespace, so no namespace.",
        ...c.warnings,
        ...c.errors.map((e) => `Error: ${typeof e === "string" ? e : e.message ?? JSON.stringify(e)}`),
      ];
      out.push({ name: `${c.id ?? f.name.replace(/\.adls?$/i, "")}.adls`, label: f.label, text: c.text, notes });
    } catch (e) {
      out.push({ name: f.name, label: f.label, text: "", notes: [`Could not convert: ${e.message}`] });
    }
  }
  return (state.adl2 = out);
}

/** The files shown by the current tab: the originals (Source) or their ADL 2 (ADL2). */
const shownFiles = () => (state.view === "adl2" ? adl2Files() : state.sources ?? []);
const shownIndex = () => (state.view === "adl2" ? state.adl2Index : state.sourceIndex) ?? 0;

/** The original file, or its ADL 2, highlighted, with a picker when a template brought in other files. */
function renderSource() {
  const files = shownFiles();
  const idx = shownIndex();
  const f = files[idx] ?? files[0];
  const sel = $("#src-file");
  sel.innerHTML = files.map((x, i) => `<option value="${i}"${i === idx ? " selected" : ""}>${esc(x.name)}${x.label ? ` (${esc(x.label)})` : ""}</option>`).join("");
  $("#src-file-box").hidden = files.length < 2;
  const link = $("#src-open");
  link.hidden = !f?.url;
  if (f?.url) link.href = f.url;
  if (!f) { $("#source").innerHTML = state.view === "adl2" ? `<p class="muted src-note">No archetypes to show as ADL 2.</p>` : ""; return; }
  const lang = languageOf(f.name, f.text);
  const big = f.text.length > HIGHLIGHT_LIMIT;
  const notes = f.notes?.length
    ? `<details class="src-notes"><summary>${esc(f.notes[0])}${f.notes.length > 1 ? ` ${esc(f.notes[1])}` : ""}${f.notes.length > 2 ? ` <span class="muted">(${f.notes.length - 2} conversion note${f.notes.length === 3 ? "" : "s"})</span>` : ""}</summary><ul>${f.notes.slice(2).map((n) => `<li>${esc(n)}</li>`).join("")}</ul></details>`
    : "";
  $("#source").innerHTML = notes + (big ? `<p class="muted src-note">This file is large, so it is shown without colours.</p>` : "") +
    `<pre class="code lang-${lang}"><code>${highlight(f.text, lang)}</code></pre>`;
  state.sourceDirty = false;
  state.sourceShown = state.view;
}

// ---------- View switching & URL ----------

const VIEWS = ["tree", "mindmap", "source", "adl2"];

function setView(view) {
  state.view = VIEWS.includes(view) ? view : "tree";
  for (const b of document.querySelectorAll("[role=tab]")) b.setAttribute("aria-selected", String(b.dataset.view === state.view));
  $("#tree").hidden = state.view !== "tree";
  $("#mindmap").hidden = state.view !== "mindmap";
  $(".tree-tools").hidden = state.view !== "tree";
  $(".mm-tools").hidden = state.view !== "mindmap";
  if (state.view === "adl2" && $("#adl2-tab").hidden) state.view = "source";
  const isSource = state.view === "source" || state.view === "adl2";
  $("#source").hidden = !isSource;
  $(".src-tools").hidden = !isSource;
  $(".toolbar").classList.toggle("is-source", isSource);
  if (isSource && (state.sourceDirty || state.sourceShown !== state.view)) renderSource();
  if (state.view === "mindmap" && (state.mmDirty || !state.mm)) renderMindmap();
  else if (state.view === "mindmap") fitSoon();
  updateLocation();
}

function updateLocation() {
  const p = new URLSearchParams();
  const input = $("#url").value.trim();
  if (input && !state.source?.local) p.set("url", input);
  const langs = state.result?.languages ?? [];
  if (state.language && langs.length && state.language !== langs[0]) p.set("lang", state.language);
  if (state.view !== "tree") p.set("view", state.view);
  if ($("#show-paths").checked) p.set("technical", "1");
  if ($("#show-paths").checked && state.pathStyle === "wt") p.set("paths", "wt");
  if (!$("#show-bindings").checked) p.set("bindings", "0");
  if (!state.showGroups) p.set("groups", "0");
  if (state.showSlots) p.set("slots", "1");
  const qs = p.toString();
  history.replaceState(null, "", qs ? `?${qs}` : location.pathname);
}

function showStatus(html, isError = false) {
  const s = $("#status");
  s.innerHTML = html;
  s.className = `status${isError ? " error" : ""}`;
  s.hidden = false;
  if (isError) { $("#result").hidden = true; $("#empty").hidden = true; }
}

/**
 * A spinner with a wait message while a view is built; `render` or an error takes it away.
 * `what`: template or archetype. Building blocks the page, so await this to have it on screen first.
 */
function showBusy(what) {
  $("#result").hidden = true;
  $("#empty").hidden = true;
  return busy(`Building the ${what ? `${what} ` : ""}view, please wait…`);
}

/** The same over the view shown now, for a change that builds it again. */
async function rerender() {
  await busy("Updating the view, please wait…", true);
  render();
}

function busy(message, over = false) {
  const s = $("#status");
  // Kept between steps, so that the spinner turns on without a jump.
  if (!s.querySelector(".spinner")) s.innerHTML = `<span class="spinner" aria-hidden="true"></span><p></p>`;
  const p = s.querySelector("p");
  if (p.textContent !== message) p.textContent = message;
  s.className = `status busy${over ? " over" : ""}`;
  s.hidden = false;
  // Resolves once painted; a hidden tab gets no frames, so do not wait for one there.
  return new Promise((done) => {
    requestAnimationFrame(() => setTimeout(done));
    setTimeout(done, 100);
  });
}

// ---------- Wiring ----------

$("#load-form").addEventListener("submit", (e) => {
  e.preventDefault();
  const u = $("#url").value.trim();
  if (u) { state.language = null; loadFromUrl(u); }
});
$("#file").addEventListener("change", (e) => {
  const fl = e.target.files;
  if (fl?.length) { $("#url").value = ""; state.language = null; loadFromFiles(fl); }
});
for (const a of document.querySelectorAll("[data-example]")) {
  a.href = `?url=${encodeURIComponent(a.dataset.example)}`;
  a.addEventListener("click", (e) => { e.preventDefault(); $("#url").value = a.dataset.example; state.language = null; loadFromUrl(a.dataset.example); });
}
for (const b of document.querySelectorAll("[role=tab]")) b.addEventListener("click", () => setView(b.dataset.view));
$("#lang").addEventListener("change", (e) => { state.language = e.target.value; rerender(); });
$("#show-desc").addEventListener("change", (e) => $("#tree").toggleAttribute("no-descriptions", !e.target.checked));
$("#show-bindings").addEventListener("change", (e) => {
  $("#result").classList.toggle("no-bindings", !e.target.checked);
  $("#tree").toggleAttribute("no-bindings", !e.target.checked);
  updateLocation();
});
$("#show-paths").addEventListener("change", (e) => {
  $("#tree").toggleAttribute("technical", e.target.checked);
  $("#path-style-box").hidden = !e.target.checked;
  state.mmDirty = true;
  if (state.view === "mindmap") renderMindmap();
  updateLocation();
});
$("#path-style").addEventListener("change", (e) => { state.pathStyle = e.target.value; render(); updateLocation(); });
$("#show-ctx").addEventListener("change", (e) => { state.showContext = e.target.checked; render(); });
$("#show-slots").addEventListener("change", (e) => { state.showSlots = e.target.checked; rerender().then(updateLocation); });
$("#show-groups").addEventListener("change", (e) => { state.showGroups = e.target.checked; render(); updateLocation(); });
$("#tree-filter").addEventListener("input", (e) => ($("#tree").filter = e.target.value));
$("#expand-all").addEventListener("click", () => $("#tree").expandAll());
// Collapse folds every heading row to its top level; sections stay open so their tables show.
$("#collapse-all").addEventListener("click", () => $("#tree").collapseAll());
$("#mm-fit").addEventListener("click", () => fitSoon());
for (const id of ["#mm-values", "#mm-occ", "#mm-types", "#mm-arch"]) $(id).addEventListener("change", () => renderMindmap());
$("#mm-svg").addEventListener("click", downloadSvg);
$("#mm-copy").addEventListener("click", async (e) => {
  await navigator.clipboard.writeText(toMarkdown(state.result.tree, state.result.meta));
  const b = e.currentTarget; const t = b.textContent; b.textContent = "Copied"; setTimeout(() => (b.textContent = t), 1200);
});
wireTooltip();
$("#download-set").addEventListener("click", downloadFileSet);
$("#src-file").addEventListener("change", (e) => {
  state[state.view === "adl2" ? "adl2Index" : "sourceIndex"] = Number(e.target.value);
  renderSource();
});
$("#src-wrap").addEventListener("change", (e) => $("#source").classList.toggle("wrap", e.target.checked));
$("#src-copy").addEventListener("click", async (e) => {
  const f = shownFiles()[shownIndex()];
  if (!f) return;
  const b = e.currentTarget;
  try { await navigator.clipboard.writeText(f.text); b.textContent = "Copied"; }
  catch { b.textContent = "Copy failed"; }
  setTimeout(() => (b.textContent = "Copy"), 1200);
});
$("#src-download").addEventListener("click", () => {
  const f = shownFiles()[shownIndex()];
  if (!f) return;
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob([f.text], { type: "text/plain;charset=utf-8" }));
  a.download = f.name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
});

// Initial load from the query string.
const params = new URLSearchParams(location.search);
// Shown inside the repository view: no page header or footer.
if (params.get("embed") === "1") document.documentElement.classList.add("embed");
state.language = params.get("lang");
state.view = VIEWS.includes(params.get("view")) ? params.get("view") : "tree";
if (params.get("technical") === "1" || params.get("paths")) { $("#show-paths").checked = true; $("#tree").setAttribute("technical", ""); $("#path-style-box").hidden = false; }
state.pathStyle = params.get("paths") === "wt" ? "wt" : "aql";
state.showGroups = params.get("groups") !== "0";
$("#show-groups").checked = state.showGroups;
state.showSlots = params.get("slots") === "1";
$("#show-slots").checked = state.showSlots;
if (params.get("bindings") === "0") { $("#show-bindings").checked = false; $("#result").classList.add("no-bindings"); $("#tree").setAttribute("no-bindings", ""); }
$("#path-style").value = state.pathStyle;
const initial = params.get("url");
if (initial) { $("#url").value = initial; loadFromUrl(initial); }
