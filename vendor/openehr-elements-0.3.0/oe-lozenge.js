import { familyOf, rmLabel } from "./rm.js";

/**
 * `<oe-lozenge type="OBSERVATION">` → a coloured "Observation" lozenge.
 * `type` is any openEHR class or data type name (DV_CODED_TEXT → "Coded text").
 * `label` and `family` override the text and colour; `title` defaults to the type.
 * Light DOM, styled by elements.css (`oe-lozenge[data-family=…]`).
 */
export class OeLozenge extends HTMLElement {
  static observedAttributes = ["type", "label", "family"];

  connectedCallback() {
    this.#update();
  }

  attributeChangedCallback() {
    if (this.isConnected) this.#update();
  }

  #update() {
    const type = this.getAttribute("type") ?? "";
    this.dataset.family = this.getAttribute("family") ?? (type ? familyOf(type) : "other");
    this.textContent = this.getAttribute("label") ?? rmLabel(type);
    // A title given by the page stays; one taken from the type follows it.
    if (!this.hasAttribute("title") || this.dataset.autoTitle) {
      if (type) { this.setAttribute("title", type); this.dataset.autoTitle = "1"; }
    }
  }
}
