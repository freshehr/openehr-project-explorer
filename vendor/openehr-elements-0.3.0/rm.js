// openEHR class and data type names: families (for colour) and labels.
// No DOM, so it also runs in Node and in workers.

const ENTRY_RM = /^(OBSERVATION|EVALUATION|INSTRUCTION|ACTION|ADMIN_ENTRY|GENERIC_ENTRY)$/;
const DATA_TYPE = /^(DV_|CODE_PHRASE$|PARTY_PROXY$|PARTY_IDENTIFIED$|PARTY_SELF$|STRING$|INTEGER$|BOOLEAN$|REAL$|DOUBLE$|ISO8601)/;

export const esc = (s) =>
  String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);

/** Is this the name of a data type (DV_TEXT, CODE_PHRASE …) rather than a structural class? */
export const isDataType = (t) => DATA_TYPE.test(t ?? "");

/** Colour family of a structural class: composition, section, entry, cluster or structure. */
export const rmFamily = (t) =>
  t === "COMPOSITION" ? "composition" : t === "SECTION" ? "section" : t === "CLUSTER" ? "cluster" :
  ENTRY_RM.test(t ?? "") ? "entry" : "structure";

/** Colour family of a data type: coded, quantity, time, text, identifier, media or other. */
export const dtFamily = (t) =>
  /CODED|ORDINAL|SCALE|CODE_PHRASE|BOOLEAN/.test(t) ? "coded" :
  /QUANTITY|COUNT|PROPORTION|DURATION/.test(t) ? "quantity" :
  /DATE|TIME/.test(t) ? "time" :
  /TEXT|PARSABLE/.test(t) ? "text" :
  /IDENTIFIER|URI/.test(t) ? "identifier" :
  /MULTIMEDIA/.test(t) ? "media" : "other";

/** A node's class: its rmType, or the one in its archetype id. */
export const rmOf = (n) => n.rmType ?? /^openEHR-EHR-([A-Z_]+)\./.exec(n.archetypeId ?? "")?.[1] ?? "";

/** OBSERVATION → Observation, ADMIN_ENTRY → Admin entry, DV_CODED_TEXT → Coded text. */
export const rmLabel = (t) =>
  String(t ?? "").replace(/^DV_/, "").toLowerCase().replace(/_/g, " ").replace(/^./, (c) => c.toUpperCase());

/** Family of any class or data type name. */
export const familyOf = (t) => (isDataType(t) ? dtFamily(t) : rmFamily(t));

/** An `<oe-lozenge>` as HTML text, for pages that build HTML strings. Empty for no type. */
export const lozengeHtml = (type, { label, family, title } = {}) =>
  type || label
    ? `<oe-lozenge${type ? ` type="${esc(type)}"` : ""}${family ? ` family="${esc(family)}"` : ""}${label ? ` label="${esc(label)}"` : ""}${title ? ` title="${esc(title)}"` : ""}></oe-lozenge>`
    : "";
