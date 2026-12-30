// Shows this repository's README.md, formatted, so the text is kept in one place.

const REPO = "https://github.com/freshehr/openehr-project-explorer";
const MARKED_URL = "https://cdn.jsdelivr.net/npm/marked@18.4.5/+esm";

const $ = (id) => document.getElementById(id);

/** The id GitHub gives a heading: lower case, punctuation dropped, spaces as hyphens; repeats are numbered. */
function headingId(text, seen) {
  const base = text.trim().toLowerCase().replace(/[^\p{L}\p{M}\p{N}\p{Pc}\- ]/gu, "").replace(/ /g, "-");
  const n = seen.get(base) ?? 0;
  seen.set(base, n + 1);
  return n ? `${base}-${n}` : base;
}

function prepare(root) {
  const seen = new Map();
  for (const h of root.querySelectorAll("h1, h2, h3, h4, h5, h6")) h.id = headingId(h.textContent, seen);
  for (const a of root.querySelectorAll("a[href]")) {
    const href = a.getAttribute("href");
    if (href.startsWith("#")) continue;
    // Links to files in the repository open on GitHub.
    a.href = new URL(href, `${REPO}/blob/main/`).href;
    a.target = "_blank";
    a.rel = "noopener";
  }
  // Wide tables scroll inside themselves.
  for (const table of root.querySelectorAll("table")) {
    const box = document.createElement("div");
    box.className = "table-box";
    table.replaceWith(box);
    box.append(table);
  }
}

function goToSection() {
  let id = location.hash.slice(1);
  try { id = decodeURIComponent(id); } catch { /* not encoded */ }
  if (id) document.getElementById(id)?.scrollIntoView();
}

async function readReadme() {
  const res = await fetch("README.md", { cache: "no-cache" });
  if (!res.ok) throw new Error(`README.md: ${res.status}`);
  return res.text();
}

try {
  const [{ marked }, text] = await Promise.all([import(MARKED_URL), readReadme()]);
  const page = document.createElement("template");
  page.innerHTML = marked.parse(text);
  prepare(page.content);
  $("readme").replaceChildren(page.content);
  $("readme").hidden = false;
  $("status").hidden = true;
  goToSection();
} catch (e) {
  console.error(e);
  $("status").className = "status error";
  $("status").innerHTML = `The README could not be shown here. <a href="${REPO}#readme" target="_blank" rel="noopener">Read it on GitHub</a>.`;
}
