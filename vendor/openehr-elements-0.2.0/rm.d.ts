export declare const esc: (s: unknown) => string;
export declare const isDataType: (t: string | undefined) => boolean;
export declare const rmFamily: (t: string | undefined) => "composition" | "section" | "entry" | "cluster" | "structure";
export declare const dtFamily: (t: string) => "coded" | "quantity" | "time" | "text" | "identifier" | "media" | "other";
export declare const rmLabel: (t: string | undefined) => string;
export declare const rmOf: (n: { rmType?: string; archetypeId?: string }) => string;
export declare const familyOf: (t: string | undefined) => string;
export declare const lozengeHtml: (type?: string, opts?: { label?: string; family?: string; title?: string }) => string;
