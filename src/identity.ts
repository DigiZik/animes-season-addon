export function isImdb(id: unknown): id is string {
    return typeof id === "string" && /^tt(?!0+$)\d{7,}$/.test(id);
}

export type Decisions = Map<string, { source: string; rejected?: string; reason?: string }>;
