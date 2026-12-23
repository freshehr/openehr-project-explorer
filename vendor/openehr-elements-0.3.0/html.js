// HTML text for the parts of a node that pages also show outside the tree (a page
// header, say): bindings, comment and annotations. No DOM, like rm.js.
import { esc } from "./rm.js";

/** Turns web addresses into links. Takes HTML text, so escape it first. */
export const linkify = (s) => s.replace(/https?:\/\/[^\s<]+[^\s<.,;)]/g, (u) => `<a href="${u}" target="_blank" rel="noopener">${u}</a>`);

/** Bindings as { label, url?, title }; a plain string (Noust) is its own label. */
export const bindingsOf = (list) => (list ?? []).map((b) => (typeof b === "string" ? { label: b, title: b } : b));

/** Term bindings (SNOMED CT, LOINC …) as chips, linked when they have a url. Empty for none. */
export const bindingsHtml = (list, cls = "bindings") => {
  const bs = bindingsOf(list);
  return bs.length
    ? `<div class="${cls}">${bs.map((b) => b.url
      ? `<a class="bind" href="${esc(b.url)}" target="_blank" rel="noopener" title="${esc(b.title ?? b.label)}">${esc(b.label)}</a>`
      : `<span class="bind" title="${esc(b.title ?? b.label)}">${esc(b.label)}</span>`).join("")}</div>`
    : "";
};

/** A node's comment, marked as such (wt2xt prints it as *comment*: under the description). */
export const commentHtml = (n) => (n.comment ? `<div class="node-comment"><span class="clabel">Comment</span>${esc(n.comment)}</div>` : "");

/** A node's annotations (key: value) as a labelled list. Empty for none. */
export const annotationsHtml = (ann) => {
  const entries = Object.entries(ann ?? {});
  return entries.length
    ? `<p class="vgroup"><span class="vlabel">Annotations:</span></p><ul class="vlist annotations">${entries
      .map(([k, val]) => `<li><span class="akey">${esc(k)}:</span> ${linkify(esc(typeof val === "string" ? val : JSON.stringify(val)))}</li>`)
      .join("")}</ul>`
    : "";
};
