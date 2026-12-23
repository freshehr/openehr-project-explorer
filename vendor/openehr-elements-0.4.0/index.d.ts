export * from "./rm.js";
export * from "./html.js";
export declare const VERSION: string;

/** A term binding: Project Explorer's object, or Noust's `TERMINOLOGY::code` string. */
export type TreeBinding = string | { label: string; url?: string; title?: string; terminology?: string };

export interface TreeCode {
  code?: string;
  text: string;
  value?: number | string;
  description?: string;
  bindings?: TreeBinding[];
}

export interface TreeDataType {
  type: string;
  /** The terminology its codes come from, or the name of its value set. Shown above the codes. */
  terminology?: string;
  codes?: TreeCode[];
  /** A note, or a labelled list such as { label: "Valid units", items: [...] }. */
  details?: (string | { label: string; items: string[] })[];
}

/**
 * One node of the tree. Project Explorer's view tree and Noust's ViewNode both fit:
 * paths may be path/wtPath (Explorer) or aqlPath/flatPath (Noust).
 */
export interface TreeNode {
  key?: string;
  label: string;
  description?: string;
  comment?: string;
  rmType?: string;
  nodeId?: string;
  archetypeId?: string;
  /** The ADL2 id to show in place of archetypeId: namespace::id.vX.Y.Z. */
  hrid?: string;
  occurrences?: string;
  path?: string;
  wtPath?: string;
  aqlPath?: string;
  flatPath?: string;
  dataTypes?: TreeDataType[];
  children?: TreeNode[];
  group?: boolean;
  context?: boolean;
  hidden?: boolean;
  missing?: boolean;
  renamedFrom?: string;
  bindings?: TreeBinding[];
  annotations?: Record<string, unknown>;
  slot?: { includes?: string[]; excludes?: string[] };
  slotGroup?: { count: number; includes?: string[] };
  ism?: { state?: string; transition?: string };
}

export declare class OeLozenge extends HTMLElement {}

export declare class OeTemplateTree extends HTMLElement {
  tree: TreeNode | null;
  selected: string | undefined;
  /** Draw only the nodes that contain this text, with their ancestors. */
  filter: string;
  /** Nodes drawn, without the root and RM groups. */
  readonly count: number;
  pathStyle: "aql" | "wt" | "both";
  expandAll(): void;
  collapseAll(): void;
}

declare global {
  interface HTMLElementTagNameMap {
    "oe-lozenge": OeLozenge;
    "oe-template-tree": OeTemplateTree;
  }
  interface HTMLElementEventMap {
    "oe-select": CustomEvent<{ node: TreeNode; key: string }>;
  }
}
