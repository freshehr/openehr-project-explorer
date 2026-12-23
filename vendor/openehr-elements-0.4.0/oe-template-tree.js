import { esc, rmLabel, rmOf, lozengeHtml, dtFamily } from "./rm.js";
import { bindingsOf, bindingsHtml, commentHtml, annotationsHtml } from "./html.js";

/**
 * `<oe-template-tree>`: an archetype or template as wt2xt lays it out. Each
 * archetype at entry level or above (composition, section, observation …) is a
 * section with a heading, its class and archetype id, and its description. Under it
 * is a Data item | Description | Allowed values table. Clusters and RM attribute
 * groups are full-width heading rows that fold.
 *
 * Properties:
 *   tree      the root node (see index.d.ts: TreeNode). Project Explorer's view tree
 *             and Noust's ViewNode both fit.
 *   selected  key of the selected node (rows get .sel)
 *   filter    text: only nodes whose name, description or coded values contain it are
 *             drawn, with their ancestors and everything under them ("" shows all)
 *   count     how many nodes are drawn, without the root and RM groups (read-only)
 * Attributes:
 *   technical        show paths and the codes of coded values
 *   path-style       aql (default) | wt (web template / FLAT) | both
 *   no-descriptions  hide the Description column and descriptions
 *   no-bindings      hide term bindings
 * Methods: expandAll(), collapseAll() (heading rows fold to their top level).
 * Events: oe-select { node } when a row or section heading is clicked.
 */

// Entry level and above: each is a section rather than a row.
const SECTION_RM = /^(COMPOSITION|SECTION|OBSERVATION|EVALUATION|INSTRUCTION|ACTION|ADMIN_ENTRY|GENERIC_ENTRY)$/;
/** Long code lists show this many values until "Show all" is clicked. */
const CODES_SHOWN = 7;

// Entry-level classes are always archetype roots, so the class alone makes a section
// (Noust's web template 2 nodes carry no archetype id). An unfilled slot is always a row.
const isSection = (n) => (!n.group && !n.slot && SECTION_RM.test(rmOf(n))) ||
  (!!n.slotGroup && (n.children ?? []).some((c) => !!c.archetypeId && SECTION_RM.test(rmOf(c))));
// "*" is Ocean Template Designer's placeholder; "@ internal @" marks archetype-internal nodes.
const usefulDesc = (n) => n.description && !/^(\*|@ internal @)$/.test(n.description.trim()) && n.description !== n.label ? n.description : "";
const keyOf = (n) => n.key ?? n.flatPath ?? n.wtPath ?? n.path ?? n.aqlPath;
/** Splits `openehr::125::Pressure` into its code prefix and its text. */
const splitTerm = (s) => {
  const m = /^([\w.-]+::[\w.-]+::)(.+)$/s.exec(s);
  return m ? { code: m[1], text: m[2] } : { code: "", text: s };
};
/** The code shown before a coded value's text when technical: at0004, 433, SNOMED-CT::123 … */
const codeOf = (c) => String(c.code).replace(/^local::/, "");
const indent = (depth) => `style="padding-left:${10 + depth * 16}px"`;
const termAbbr = (t) => (/^SNOMED/i.test(t ?? "") ? "SCT" : t || "code");

const flags = (n) => [
  n.missing ? `<span class="flag missing">not found</span>` : "",
  n.hidden ? `<span class="flag">hidden on form</span>` : "",
].join("");
const slotLozenge = (n) => lozengeHtml("", {
  family: "slot",
  label: `Slot · ${n.slotGroup.count} alternatives`,
  title: `Slot ${n.nodeId ?? ""} · allows ${(n.slotGroup?.includes ?? []).join(", ")}`,
});
/** A coded value's bindings: a small marker naming the terminology; the codes show when it is clicked. */
const valueBindingsHtml = (list) => {
  const bs = bindingsOf(list);
  if (!bs.length) return "";
  const abbr = [...new Set(bs.map((b) => termAbbr(b.terminology)))].join(" · ");
  return `<span class="vbind"><button type="button" class="vbind-btn" aria-expanded="false" title="Show the binding: ${esc(bs.map((b) => b.label).join(", "))}">${esc(abbr)}</button>` +
    `${bindingsHtml(bs, "bindings inline vbind-list")}</span>`;
};
/** A value that may be a term (`openehr::125::Pressure`): its code shows only when technical. */
const termHtml = (x) => {
  const { code, text } = splitTerm(String(x));
  return `${code ? `<span class="ccode">${esc(code)}</span>` : ""}${esc(text)}`;
};
/** One allowed-values detail: a labelled list ("Valid units:" + items) or a plain note. */
const detailHtml = (d) =>
  typeof d === "string"
    ? `<p class="vnote">${esc(d)}</p>`
    : d.items.length === 1 && String(d.items[0]).length < 40
      ? `<p class="vgroup"><span class="vlabel">${esc(d.label)}:</span> ${termHtml(d.items[0])}</p>`
      : `<p class="vgroup"><span class="vlabel">${esc(d.label)}:</span></p><ul class="vlist">${d.items.map((x) => `<li>${termHtml(x)}</li>`).join("")}</ul>`;

/** Does the node itself (not its children) contain the lower-case text q? */
const matches = (n, q) => [n.label, n.description, ...(n.dataTypes ?? []).flatMap((d) => [d.terminology, ...(d.codes ?? []).map((c) => c.text)])]
  .some((s) => String(s ?? "").toLowerCase().includes(q));
const countNodes = (n) => (n.children ?? []).reduce((a, c) => a + (c.group ? 0 : 1) + countNodes(c), 0);

export class OeTemplateTree extends HTMLElement {
  static observedAttributes = ["path-style"];
  #tree = null;
  #selected = undefined;
  #filter = "";
  #shown = null;
  /** The page's own node for each copy made by the filter, for oe-select. */
  #originals = new WeakMap();
  #nodes = new WeakMap();

  constructor() {
    super();
    this.addEventListener("click", (e) => this.#onClick(e));
  }

  get tree() { return this.#tree; }
  set tree(t) { this.#tree = t; this.#render(); }

  get selected() { return this.#selected; }
  set selected(k) {
    this.#selected = k;
    for (const el of this.querySelectorAll(".sel")) el.classList.remove("sel");
    if (k === undefined) return;
    for (const el of this.querySelectorAll("[data-key]")) if (el.dataset.key === String(k)) el.classList.add("sel");
  }

  get filter() { return this.#filter; }
  set filter(v) {
    const q = String(v ?? "");
    const changed = q.trim().toLowerCase() !== this.#filter.trim().toLowerCase();
    this.#filter = q;
    if (changed) this.#render();
  }

  get count() { return this.#shown ? countNodes(this.#shown) : 0; }

  get pathStyle() { return this.getAttribute("path-style") ?? "aql"; }
  set pathStyle(v) { this.setAttribute("path-style", v); }

  attributeChangedCallback() { if (this.#tree) this.#render(); }

  expandAll() {
    this.querySelectorAll("details").forEach((d) => (d.open = true));
    this.querySelectorAll("tr.hrow").forEach((r) => this.#setRowOpen(r, true));
  }

  /** Fold every heading row to its top level; sections stay open so their tables show. */
  collapseAll() {
    this.querySelectorAll("tr.hrow").forEach((r) => r.classList.add("closed"));
    this.querySelectorAll("tr.hrow[data-depth='0']").forEach((r) => this.#setRowOpen(r, false));
  }

  // ---------- Rendering ----------

  #render() {
    this.innerHTML = "";
    this.#shown = this.#tree && this.#filtered(this.#tree);
    if (this.#shown) this.#section(this, this.#shown, 2, true);
    if (this.#filter.trim() && this.#tree?.children?.length && !this.#shown.children.length) {
      const p = document.createElement("p");
      p.className = "no-match";
      p.textContent = `No data items match “${this.#filter.trim()}”.`;
      this.append(p);
    }
    if (this.#selected !== undefined) this.selected = this.#selected;
  }

  /** The tree cut down to the nodes that match the filter, with their ancestors. */
  #filtered(root) {
    const q = this.#filter.trim().toLowerCase();
    if (!q) return root;
    const withKids = (n, children) => {
      const copy = { ...n, children };
      this.#originals.set(copy, n);
      return copy;
    };
    const pruneKids = (n) => (n.children ?? []).map(prune).filter(Boolean);
    const prune = (n) => {
      if (matches(n, q)) return n;
      const kids = pruneKids(n);
      return kids.length ? withKids(n, kids) : null;
    };
    return withKids(root, pruneKids(root));
  }

  #pathHtml(n, tag = "div") {
    const aql = n.path ?? n.aqlPath;
    const wt = n.wtPath ?? n.flatPath;
    const style = this.pathStyle;
    const one = (p, label) => p
      ? `<${tag} class="path">${label ? `<span class="plabel">${label}</span>` : ""}<code>${esc(p)}</code><button type="button" class="copy-path" title="Copy path" aria-label="Copy path">⧉</button></${tag}>`
      : "";
    if (style === "both") return one(aql, "AQL") + one(wt, "FLAT");
    return one(style === "wt" ? wt ?? aql : aql);
  }

  #section(parent, n, level, isRoot = false) {
    let body = parent;
    if (!isRoot) {
      const det = document.createElement("details");
      det.className = "section";
      det.open = true;
      det.dataset.key = keyOf(n) ?? "";
      this.#nodes.set(det, n);
      const h = Math.min(level, 6);
      det.innerHTML = `<summary><h${h} class="sec-title"><span class="name">${esc(n.label)}</span>` +
        `${n.occurrences ? ` <span class="occ">[${esc(n.occurrences)}]</span>` : ""}${n.slotGroup ? ` ${slotLozenge(n)}` : ""}${flags(n)}</h${h}></summary>` +
        `${n.slotGroup ? "" : `<p class="sec-id">${lozengeHtml(rmOf(n))}${n.archetypeId ? ` <code><em>${esc(n.hrid ?? n.archetypeId)}</em></code>` : ""}`}` +
        `${n.renamedFrom ? ` <span class="muted">archetype name: ${esc(n.renamedFrom)}</span>` : ""}${n.slotGroup ? "" : "</p>"}` +
        `${bindingsHtml(n.bindings)}` +
        `${usefulDesc(n) ? `<p class="sec-desc">${esc(usefulDesc(n))}</p>` : ""}${n.comment ? `<div class="sec-desc">${commentHtml(n)}</div>` : ""}` +
        `${this.#pathHtml(n, "p")}`;
      parent.appendChild(det);
      body = det;
    }
    let tbody = null;
    const rows = () => {
      if (!tbody) {
        const wrap = document.createElement("div");
        wrap.className = "table-wrap";
        wrap.innerHTML = `<table class="items"><colgroup><col class="c-item"><col class="c-desc"><col class="c-vals"></colgroup>` +
          `<thead><tr><th>Data item</th><th class="c-desc">Description</th><th>Allowed values</th></tr></thead><tbody></tbody></table>`;
        body.appendChild(wrap);
        tbody = wrap.querySelector("tbody");
      }
      return tbody;
    };
    const walk = (c, depth) => {
      if (isSection(c)) { tbody = null; this.#section(body, c, level + 1); return; }
      if (c.children?.length) {
        rows().appendChild(this.#headerRow(c, depth));
        for (const x of c.children) walk(x, depth + 1);
      } else {
        rows().appendChild(this.#dataRow(c, depth));
      }
    };
    for (const c of n.children ?? []) walk(c, 0);
  }

  #headerRow(n, depth) {
    const tr = document.createElement("tr");
    tr.className = `hrow${n.group ? " grp" : ""}${n.slotGroup ? " slotgrp" : ""}${n.hidden ? " is-hidden" : ""}`;
    tr.dataset.depth = depth;
    tr.dataset.key = keyOf(n) ?? "";
    this.#nodes.set(tr, n);
    tr.innerHTML = `<td colspan="3" ${indent(depth)}><span class="twisty"></span><span class="name">${esc(n.label)}</span>` +
      `${n.occurrences && !n.group ? ` <span class="occ">[${esc(n.occurrences)}]</span>` : ""}` +
      `${n.slotGroup ? ` ${slotLozenge(n)}` : !n.group && rmOf(n) ? ` ${lozengeHtml(rmOf(n))}` : ""}` +
      `${n.archetypeId ? ` <span class="arch">${esc(n.hrid ?? n.archetypeId)}</span>` : ""}${flags(n)}` +
      `${bindingsHtml(n.bindings)}` +
      `${!n.group && usefulDesc(n) ? `<div class="hdesc">${esc(usefulDesc(n))}</div>` : ""}` +
      `${!n.group && n.comment ? `<div class="hdesc">${commentHtml(n)}</div>` : ""}` +
      `${!n.group ? this.#pathHtml(n) : ""}</td>`;
    return tr;
  }

  #dataRow(n, depth) {
    const tr = document.createElement("tr");
    tr.className = `drow${n.hidden ? " is-hidden" : ""}${n.missing ? " is-missing" : ""}${n.context ? " is-context" : ""}`;
    tr.dataset.depth = depth;
    tr.dataset.key = keyOf(n) ?? "";
    this.#nodes.set(tr, n);
    const types = n.dataTypes ?? [];
    const item = [
      `<span class="name">${esc(n.label)}</span>${n.occurrences ? ` <span class="occ">${esc(n.occurrences)}</span>` : ""}`,
      `<div class="types">${types.map((d) => lozengeHtml(d.type, { family: dtFamily(d.type) })).join("")}` +
        `${n.slot ? lozengeHtml("", { family: "slot", label: `${rmLabel(n.rmType)} Slot` }) : ""}` +
        `${n.ism ? lozengeHtml("", { family: "time", label: `${n.ism.state ?? "?"}${n.ism.transition ? ` · ${n.ism.transition}` : ""}`, title: "ISM state" }) : ""}` +
        `${!types.length && !n.slot && !n.ism && n.rmType && !n.group ? lozengeHtml(n.rmType) : ""}` +
        `${n.archetypeId ? `<span class="arch">${esc(n.hrid ?? n.archetypeId)}</span>` : ""}${flags(n)}</div>`,
      bindingsHtml(n.bindings),
      this.#pathHtml(n),
    ].join("");

    const desc = [];
    if (usefulDesc(n)) desc.push(`<p>${esc(usefulDesc(n))}</p>`);
    if (n.comment) desc.push(commentHtml(n));
    if (n.renamedFrom) desc.push(`<p class="muted">Archetype name: ${esc(n.renamedFrom)}</p>`);

    const vals = [];
    for (const d of types) {
      const codes = d.codes ?? [];
      const details = d.details ?? [];
      if (types.length > 1 && (codes.length || details.length || d.terminology)) vals.push(`<p class="vtype">${esc(rmLabel(d.type))}</p>`);
      if (d.terminology) vals.push(`<p class="vgroup"><span class="vlabel">Terminology:</span> ${esc(d.terminology)}</p>`);
      if (codes.length) {
        const long = codes.length > CODES_SHOWN;
        vals.push(`<ul class="codes${long ? " clipped" : ""}">${codes.map((c, i) => {
          const cd = c.description && c.description !== c.text ? c.description : "";
          return `<li${cd ? ` title="${esc(cd)}"` : ""}${i >= CODES_SHOWN ? ' class="extra"' : ""}>${c.value !== undefined ? `<span class="ord">[${esc(c.value)}]</span> ` : ""}` +
            `${c.code ? `<span class="ccode">${esc(codeOf(c))}::</span>` : ""}${esc(c.text)}${valueBindingsHtml(c.bindings)}</li>`;
        }).join("")}${long ? `<li class="more">… ${codes.length - CODES_SHOWN} more</li>` : ""}</ul>` +
          (long ? `<button type="button" class="show-all" data-n="${codes.length}">Show all ${codes.length}</button>` : ""));
      }
      if (details.length) vals.push(details.map(detailHtml).join(""));
    }
    if (n.annotations) vals.push(annotationsHtml(n.annotations));
    if (n.slot) {
      const inc = n.slot.includes?.length ? n.slot.includes : ["any"];
      vals.push(`<p class="vgroup"><span class="vlabel">Allowed archetypes:</span></p><ul class="vlist slots">${inc.map((i) => `<li><code>${esc(i)}</code></li>`).join("")}</ul>`);
      if (n.slot.excludes?.length) vals.push(`<p class="vgroup"><span class="vlabel">Excluded archetypes:</span></p><ul class="vlist slots">${n.slot.excludes.map((i) => `<li><code>${esc(i)}</code></li>`).join("")}</ul>`);
    }

    tr.innerHTML = `<td class="c-item" ${indent(depth)}>${item}</td><td class="c-desc">${desc.join("")}</td><td class="c-vals">${vals.join("")}</td>`;
    return tr;
  }

  // ---------- Interaction ----------

  /** Fold or unfold the rows under a heading row (deeper rows up to the next row at its depth). */
  #setRowOpen(hrow, open) {
    hrow.classList.toggle("closed", !open);
    const d = +hrow.dataset.depth;
    let r = hrow.nextElementSibling;
    const closedAbove = [];
    while (r && +r.dataset.depth > d) {
      const rd = +r.dataset.depth;
      while (closedAbove.length && closedAbove.at(-1) >= rd) closedAbove.pop();
      r.hidden = !open || closedAbove.length > 0;
      if (r.classList.contains("hrow") && r.classList.contains("closed")) closedAbove.push(rd);
      r = r.nextElementSibling;
    }
  }

  async #onClick(e) {
    const t = e.target;
    const copy = t.closest?.(".copy-path");
    if (copy) {
      e.preventDefault();
      const ok = await copyText(copy.previousElementSibling.textContent);
      copy.textContent = ok ? "✓" : "!";
      copy.classList.toggle("done", ok);
      setTimeout(() => { copy.textContent = "⧉"; copy.classList.remove("done"); }, 1200);
      return;
    }
    const all = t.closest?.(".show-all");
    if (all) {
      e.preventDefault();
      const open = all.previousElementSibling.classList.toggle("clipped") === false;
      all.textContent = open ? "Show fewer" : `Show all ${all.dataset.n}`;
      return;
    }
    const vb = t.closest?.(".vbind-btn");
    if (vb) {
      vb.setAttribute("aria-expanded", String(vb.parentElement.classList.toggle("open")));
      return;
    }
    if (t.closest?.("a")) return;
    const hrow = t.closest?.("tr.hrow");
    if (hrow) this.#setRowOpen(hrow, hrow.classList.contains("closed"));
    const el = t.closest?.("tr[data-key], details.section[data-key]");
    // A section heading only when its summary was clicked, not anything inside it.
    if (el?.matches("details") && !t.closest("summary, .sec-id")) return;
    const node = el && this.#nodes.get(el);
    if (node) this.dispatchEvent(new CustomEvent("oe-select", { detail: { node: this.#originals.get(node) ?? node, key: el.dataset.key }, bubbles: true }));
  }
}

async function copyText(text) {
  try { await navigator.clipboard.writeText(text); return true; }
  catch {
    // Older browsers, or no clipboard permission: copy through a hidden text box.
    const t = Object.assign(document.createElement("textarea"), { value: text });
    t.style.cssText = "position:fixed;opacity:0";
    document.body.append(t); t.select();
    const ok = document.execCommand("copy"); t.remove();
    return ok;
  }
}
