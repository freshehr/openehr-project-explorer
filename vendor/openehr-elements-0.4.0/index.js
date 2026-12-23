// openEHR web components shared by Noust and openEHR Project Explorer.
// Importing this module defines the elements (in a browser); rm.js and html.js have no DOM.
import { OeLozenge } from "./oe-lozenge.js";
import { OeTemplateTree } from "./oe-template-tree.js";

export { OeLozenge, OeTemplateTree };
export * from "./rm.js";
export * from "./html.js";
export const VERSION = "0.4.0";

if (globalThis.customElements) {
  if (!customElements.get("oe-lozenge")) customElements.define("oe-lozenge", OeLozenge);
  if (!customElements.get("oe-template-tree")) customElements.define("oe-template-tree", OeTemplateTree);
}
