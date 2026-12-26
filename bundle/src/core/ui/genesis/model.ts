export type GenesisTab = "home" | "chat" | "voice" | "profiles";

export const HOME_FRIENDS = 8;
export const HOME_DMS = 6;
export const SAVED_SERVERS = 24;
export const CHAT_PREVIEW_LIMIT = 12;
export const VOICE_PARTICIPANTS = 24;

export type Presence = "online" | "idle" | "dnd";
const STATUS_PRIORITY: Record<Presence, number> = { online: 0, idle: 1, dnd: 2 };

export const validId = (id: unknown): id is string => typeof id === "string" && /^[1-9]\d{0,19}$/.test(id);

export function distinctIds(values: unknown, limit: number): string[] {
    if (!Array.isArray(values)) return [];
    const result = new Set<string>();
    for (const id of values) {
        if (result.size >= limit) break;
        if (validId(id)) result.add(id);
    }
    return [...result];
}

export function asPresence(value: unknown): Presence | undefined {
    return value === "online" || value === "idle" || value === "dnd" ? value : undefined;
}

export function sortFriends<T extends { id: string; name: string; status: Presence }>(friends: T[], limit = HOME_FRIENDS): T[] {
    return [...friends].sort((a, b) => STATUS_PRIORITY[a.status] - STATUS_PRIORITY[b.status] || a.name.localeCompare(b.name) || a.id.localeCompare(b.id)).slice(0, limit);
}

export function recentIds(session: unknown, native: unknown): string[] {
    // A channel opened from the dock is first; do not resurrect a DM not in the signed-in user's active list.
    const active = new Set(distinctIds(native, 120));
    return distinctIds([...distinctIds(session, HOME_DMS).filter(id => active.has(id)), ...active], HOME_DMS);
}

export function favoriteIds(accounts: unknown, accountId: string): string[] {
    if (!validId(accountId) || !accounts || typeof accounts !== "object" || Array.isArray(accounts) || !Object.prototype.hasOwnProperty.call(accounts, accountId)) return [];
    return distinctIds((accounts as Record<string, unknown>)[accountId], SAVED_SERVERS);
}

export function changeFavorite(value: unknown, accountId: string, guildId: string): Record<string, string[]> | undefined {
    if (!validId(accountId) || !validId(guildId)) return undefined;
    const ids = favoriteIds(value, accountId);
    const next = ids.includes(guildId) ? ids.filter(id => id !== guildId) : [guildId, ...ids].slice(0, SAVED_SERVERS);
    const accounts = value && typeof value === "object" && !Array.isArray(value) ? Object.keys(value).filter(id => validId(id) && id !== accountId).slice(-7) : [];
    return Object.fromEntries([...accounts.map(id => [id, favoriteIds(value, id)]), [accountId, next]]);
}

export interface PreviewEntry {
    id: string;
    authorId: string;
    text: string;
    attachments: number;
    timestamp?: number;
    isMine: boolean;
}

export function readMessagePreview(raw: unknown, accountId: string, canShow: (authorId: string) => boolean): PreviewEntry[] {
    if (!Array.isArray(raw) || !validId(accountId)) return [];
    const result: PreviewEntry[] = [], seen = new Set<string>();
    for (let i = raw.length - 1; i >= Math.max(0, raw.length - 40) && result.length < CHAT_PREVIEW_LIMIT; i--) {
        const message = raw[i];
        const id = message?.id;
        const authorId = message?.author?.id;
        // Only ordinary messages/replies already visible to the user. Never reveal blocked content, spoilers or edits in progress.
        if (!validId(id) || !validId(authorId) || seen.has(id) || message.state === "SENDING" || message.state === "SEND_FAILED" || (Number(message.flags) & 64) !== 0 || !(message.type === 0 || message.type === 19) || !canShow(authorId)) continue;
        seen.add(id);
        const text = typeof message.content === "string"
            ? message.content.slice(0, 4096)
                .replace(/\|\|[\s\S]*?(\|\||$)/g, "▰▰▰")
                .replace(/<[@#][!&]?\d+>/g, "…")
                .replace(/\s+/g, " ").trim()
            : "";
        // Keep only an attachment count; filenames, URLs and media are left to the original message.
        const attachments = Array.isArray(message.attachments) ? Math.min(20, message.attachments.length) : 0;
        if (!text && attachments === 0) continue;
        const time = typeof message.timestamp === "string" || message.timestamp instanceof Date ? Date.parse(String(message.timestamp)) : NaN;
        result.push({ id, authorId, text: text.length > 200 ? `${text.slice(0, 199)}…` : text, attachments, timestamp: Number.isFinite(time) ? time : undefined, isMine: authorId === accountId });
    }
    return result.reverse();
}

export function speakerOn(value: unknown): boolean {
    // Some releases emit a boolean, some bit flags. Screen sharing by itself (flag 2) is not speaking.
    return value === true || typeof value === "number" && (value & 1) !== 0;
}
