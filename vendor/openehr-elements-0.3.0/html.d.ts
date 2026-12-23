import type { TreeBinding, TreeNode } from "./index.js";

export declare const linkify: (escapedHtml: string) => string;
export declare const bindingsOf: (list?: TreeBinding[]) => Exclude<TreeBinding, string>[];
export declare const bindingsHtml: (list?: TreeBinding[], cls?: string) => string;
export declare const commentHtml: (n: Pick<TreeNode, "comment">) => string;
export declare const annotationsHtml: (annotations?: Record<string, unknown>) => string;
