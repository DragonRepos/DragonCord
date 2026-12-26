import { t } from "@core/i18n";
import { DragonBrandMark } from "@core/ui/dragon/DragonUI";
import { useEdgeInsets } from "@ui/insets";
import { type ReactNode, useEffect, useRef, useState } from "react";
import { Alert, Pressable, ScrollView, StyleSheet, TextInput, useWindowDimensions, View } from "react-native";

import { currentAccount, openChannel, openProfile, openServer, openStudio, personFor, toggleFavorite, useChatPreview, useHomeData, userLabel, useVoiceData } from "./host";
import { type GenesisTab } from "./model";
import { useGenesisPalette, useGenesisPreferences } from "./preferences";
import { AccentRails, BannerLabel, Constellation, Frame, GenesisPaletteContext, GenesisText, Glyph, IconButton, ink, Portrait, Reveal, statusColor, statusLabel } from "./visual";

type Run = (action: () => unknown, leave?: boolean) => void;

function tabName(tab: GenesisTab) {
    return tab === "home" ? t("Home") : tab === "chat" ? t("Chat") : tab === "voice" ? t("Voice") : t("Profiles");
}

const tabs: GenesisTab[] = ["home", "chat", "voice", "profiles"];

function DragonDock({ tab, select }: { tab: GenesisTab; select: (tab: GenesisTab) => void }) {
    const p = useGenesisPalette();
    return <View accessibilityRole="tablist" style={[s.dock, { backgroundColor: p.background, borderColor: p.border, borderRadius: p.radius }]}>
        {tabs.map(item => {
            const selected = tab === item;
            return <Pressable
                key={item} accessibilityRole="tab" accessibilityState={{ selected }} accessibilityLabel={tabName(item)}
                onPress={() => select(item)}
                android_ripple={{ color: ink(p.accent, 0.18) }}
                style={({ pressed }) => [s.dockTab, { borderRadius: Math.max(9, p.radius - 6),
                    borderColor: selected ? p.accent : "transparent",
                    backgroundColor: selected || pressed ? p.surfaceHigh : "transparent" }]}
            >
                <Glyph name={item} color={selected ? p.accent : p.muted} size={19} />
                <GenesisText tone={selected ? "accent" : "muted"} numberOfLines={1} style={{ fontSize: 11, fontWeight: "800" }}>{tabName(item)}</GenesisText>
            </Pressable>;
        })}
    </View>;
}

function Caption({ title, note }: { title: string; note?: string }) {
    return <View style={{ gap: 5 }}>
        <GenesisText accessibilityRole="header" style={s.sectionTitle}>{title}</GenesisText>
        {note && <GenesisText tone="muted" style={s.copy}>{note}</GenesisText>}
    </View>;
}

function Empty({ children }: { children: ReactNode }) {
    return <Frame><GenesisText tone="muted" style={s.copy}>{children}</GenesisText></Frame>;
}

function MainAction({ title, sub, label, image, onPress }: { title: string; sub?: string; label?: string; image?: string; onPress: () => void }) {
    const p = useGenesisPalette();
    return <Pressable
        onPress={onPress} accessibilityRole="button" accessibilityLabel={label ?? title} accessibilityHint={sub}
        android_ripple={{ color: ink(p.accent, 0.15) }}
        style={({ pressed }) => [s.action, { borderColor: pressed ? p.accent : p.border, backgroundColor: pressed ? p.surfaceHigh : ink(p.surface, p.panelOpacity), borderRadius: p.radius }]}
    >
        <Portrait name={title.replace(/^#/, "")} source={image} size={36} />
        <View style={{ flex: 1, minWidth: 0, gap: 3 }}>
            <GenesisText numberOfLines={1} style={s.itemTitle}>{title}</GenesisText>
            {sub && <GenesisText tone="muted" style={s.copy}>{sub}</GenesisText>}
        </View>
        <Glyph name="arrow" color={p.accent} size={16} />
    </Pressable>;
}

function Home({ accountId, run, profiles }: { accountId: string; run: Run; profiles: (id: string) => void }) {
    const p = useGenesisPalette();
    const { particles } = useGenesisPreferences();
    const { friends, dms, servers, me } = useHomeData(accountId, true);
    const [showAll, setShowAll] = useState(false);
    const [query, setQuery] = useState("");
    const [serverLimit, setServerLimit] = useState(8);
    const savedServers = servers.filter(server => server.favorite);
    const serverList = showAll ? servers.filter(server => server.name.toLowerCase().includes(query.trim().toLowerCase())) : savedServers;
    return <View style={s.sections}>
        <Frame style={s.hero} bright>
            <Constellation enabled={particles} />
            <AccentRails width={48} />
            <BannerLabel>01 / DRAGONHOME</BannerLabel>
            <GenesisText accessibilityRole="header" style={s.heroTitle}>{me ? t("Welcome, {name}", { name: me.name }) : "DragonHome"}</GenesisText>
            <GenesisText tone="muted" style={s.copy}>{t("Your people, chats and favorite servers in one place.")}</GenesisText>
            <View style={s.heroBadges}>
                <View style={[s.badge, { borderColor: p.border }]}><GenesisText tone="accent" style={s.small}>{t("Friends online")}</GenesisText></View>
                <View style={[s.badge, { borderColor: p.border }]}><GenesisText tone="muted" style={s.small}>{t("Recent DMs")}</GenesisText></View>
            </View>
        </Frame>
        <Caption title={t("Friends online")} />
        {friends.length === 0 ? <Empty>{t("No online friends are available right now.")}</Empty> : <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 9, paddingBottom: 4 }}>
            {friends.map(friend => <Pressable
                key={friend.id}
                accessibilityRole="button"
                accessibilityLabel={`${friend.name}, ${statusLabel(friend.status)}`}
                onPress={() => profiles(friend.id)}
                android_ripple={{ color: ink(p.accent, 0.18) }}
                style={({ pressed }) => [s.friend, { borderRadius: p.radius, borderColor: pressed ? p.accent : p.border, backgroundColor: ink(p.surface, p.panelOpacity) }]}
            >
                <Portrait name={friend.name} source={friend.image} status={friend.status} />
                <GenesisText numberOfLines={1} style={s.friendName}>{friend.name}</GenesisText>
                <GenesisText tone="muted" numberOfLines={1} style={s.small}>{statusLabel(friend.status)}</GenesisText>
            </Pressable>)}
        </ScrollView>}
        <Caption title={t("Recent DMs")} />
        {!dms.length && <Empty>{t("Your recent direct messages will appear here.")}</Empty>}
        {dms.map(dm => <MainAction key={dm.id} title={dm.name} image={dm.image} sub={t("Open conversation")} onPress={() => run(() => openChannel(dm.id), true)} />)}
        <View style={s.headingRow}>
            <View style={{ flex: 1 }}><Caption title={t("Favorite servers")} /></View>
            <Pressable
                accessibilityRole="button"
                accessibilityState={{ expanded: showAll }}
                onPress={() => { setShowAll(!showAll); setQuery(""); setServerLimit(8); }}
                style={({ pressed }) => [s.shortButton, { backgroundColor: pressed ? p.surfaceHigh : p.surface, borderRadius: p.radius, borderColor: p.border }]}
            ><GenesisText tone="accent" style={s.small}>{showAll ? t("Favorites only") : t("Manage")}</GenesisText></Pressable>
        </View>
        {showAll && <View style={[s.searchBox, { backgroundColor: p.surface, borderColor: p.border, borderRadius: p.radius }]}>
            <Glyph name="search" color={p.accent} size={17} />
            <TextInput value={query} onChangeText={value => { setQuery(value); setServerLimit(8); }}
                accessibilityLabel={t("Search servers")} placeholder={t("Search servers")} placeholderTextColor={p.muted} maxLength={70} autoCorrect={false}
                style={{ flex: 1, color: p.text, fontFamily: p.fontFamily, minHeight: 44 }} />
        </View>}
        {!serverList.length && <Empty>{showAll ? t("No servers found.") : t("Add a star to a server to pin it here.")}</Empty>}
        {serverList.slice(0, serverLimit).map(server => <View key={server.id} style={s.headingRow}>
            <View style={{ flex: 1 }}><MainAction title={server.name} image={server.image} onPress={() => run(() => openServer(server.id), true)} /></View>
            <IconButton icon="favorite" label={server.favorite ? t("Remove {name} from favorites", { name: server.name }) : t("Add {name} to favorites", { name: server.name })}
                selected={server.favorite} onPress={() => run(() => toggleFavorite(accountId, server.id))} />
        </View>)}
        {serverList.length > serverLimit && <Pressable accessibilityRole="button" onPress={() => setServerLimit(n => n + 8)} style={[s.shortButton, { borderRadius: p.radius, borderColor: p.border }]}>
            <GenesisText tone="accent" style={s.small}>{t("Show more")}</GenesisText>
        </Pressable>}
    </View>;
}

function Chat({ accountId, run }: { accountId: string; run: Run }) {
    const p = useGenesisPalette();
    const { id, channel, entries, typing } = useChatPreview(accountId);
    return <View style={s.sections}>
        <Frame bright style={s.hero}>
            <AccentRails width={48} />
            <BannerLabel>02 / DRAGONCHAT</BannerLabel>
            <GenesisText accessibilityRole="header" style={s.heroTitle}>{channel ?? "DragonChat"}</GenesisText>
            <GenesisText tone="muted" style={s.copy}>{t("On-device preview of your current conversation. Open it to reply and use all chat controls.")}</GenesisText>
        </Frame>
        {!!typing.length && <Frame tight><View style={s.inline}>
            <View style={[s.dot, { backgroundColor: p.accent }]} />
            <GenesisText tone="accent" accessibilityLiveRegion="polite" style={s.small}>{t("Typing: {names}", { names: typing.map(person => person.name).join(", ") })}</GenesisText>
        </View></Frame>}
        {!entries.length && <Empty>{t("Open a conversation first to see its recent messages here.")}</Empty>}
        {entries.map(entry => <View key={entry.id} style={{
            alignSelf: entry.isMine ? "flex-end" : "flex-start", maxWidth: "90%", gap: 5,
            padding: 11, backgroundColor: ink(entry.isMine ? p.surfaceHigh : p.surface, p.panelOpacity),
            borderColor: entry.isMine ? p.accent : p.border, borderWidth: 1, borderRadius: p.radius,
            borderBottomRightRadius: entry.isMine ? 5 : p.radius, borderBottomLeftRadius: entry.isMine ? p.radius : 5,
        }}>
            <View style={[s.inline, { justifyContent: "space-between", flexWrap: "wrap" }]}>
                <GenesisText tone={entry.isMine ? "accent" : "muted"} numberOfLines={1} style={s.small}>{entry.isMine ? t("You") : userLabel(entry.authorId)}</GenesisText>
                {entry.timestamp !== undefined && <GenesisText tone="muted" style={s.small}>{new Date(entry.timestamp).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}</GenesisText>}
            </View>
            {!!entry.text && <GenesisText style={s.copy}>{entry.text}</GenesisText>}
            {entry.attachments > 0 && <GenesisText tone="accent" style={s.small}>{t("Attachments: {count}", { count: entry.attachments })}</GenesisText>}
        </View>)}
        {id && <MainAction title={t("Open conversation")} sub={t("Reply with the original composer")} onPress={() => run(() => openChannel(id), true)} />}
    </View>;
}

function Signal({ active }: { active: boolean }) {
    const p = useGenesisPalette();
    return <View pointerEvents="none" accessible={false} style={{ flexDirection: "row", gap: 3, alignItems: "center", height: 18 }}>
        {[6, 12, 17, 11, 5].map((height, i) => <View key={i} style={{
            width: 3, height: active ? height : 3, borderRadius: 2, backgroundColor: active ? p.accent : p.border,
        }} />)}
    </View>;
}

function Voice({ accountId, run }: { accountId: string; run: Run }) {
    const p = useGenesisPalette();
    const { id, channel, participants, toggleMute, toggleDeaf, disconnect, muted, deaf } = useVoiceData(accountId);
    return <View style={s.sections}>
        <Frame bright style={s.hero}>
            <AccentRails width={48} />
            <BannerLabel>03 / DRAGONVOICE</BannerLabel>
            <GenesisText accessibilityRole="header" style={s.heroTitle}>{channel ?? "DragonVoice"}</GenesisText>
            <View style={s.inline}><View style={[s.dot, { backgroundColor: id ? "#70e8ba" : p.muted }]} />
                <GenesisText tone={id ? "accent" : "muted"} style={s.copy}>{id ? t("Voice connected") : t("No active voice call.")}</GenesisText>
            </View>
        </Frame>
        {!id ? <Empty>{t("Join a call or voice channel to see live participants and controls here.")}</Empty> : <>
            <Frame>
                <Caption title={t("Voice controls")} />
                <View style={[s.inline, { flexWrap: "wrap" }]}>
                    <IconButton icon="mute" label={muted ? t("Unmute microphone") : t("Mute microphone")} selected={muted} onPress={toggleMute && (() => run(toggleMute))} />
                    <IconButton icon="deaf" label={deaf ? t("Turn hearing back on") : t("Deafen")} selected={deaf} onPress={toggleDeaf && (() => run(toggleDeaf))} />
                    <IconButton icon="leave" label={t("Disconnect")} danger onPress={disconnect && (() => Alert.alert(t("Disconnect"), t("Leave this voice call?"), [
                        { text: t("Cancel"), style: "cancel" },
                        { text: t("Disconnect"), style: "destructive", onPress: () => run(disconnect) },
                    ]))} />
                </View>
                {muted !== undefined && <GenesisText tone="muted" style={s.small}>{muted ? t("Microphone muted") : t("Microphone on")}</GenesisText>}
                {(!toggleMute || !toggleDeaf || !disconnect) && <GenesisText tone="muted" style={s.copy}>{t("Some controls are only available in the original call view.")}</GenesisText>}
            </Frame>
            <Caption title={t("Participants")} />
            {participants.map(person => <Frame key={person.id} tight bright={person.speaking}>
                <View style={s.inline}>
                    <Portrait name={person.name} source={person.image} size={38} highlight={person.speaking} />
                    <View style={{ flex: 1, gap: 3 }}>
                        <GenesisText style={s.itemTitle} numberOfLines={1}>{person.name}</GenesisText>
                        {person.speaking || person.muted
                            ? <GenesisText tone="muted" style={s.small}>{person.speaking ? t("Speaking") : t("Muted")}</GenesisText>
                            : null}
                    </View>
                    <Signal active={person.speaking} />
                </View>
            </Frame>)}
        </>}
    </View>;
}

function Profiles({ accountId, selected, select, run }: { accountId: string; selected?: string; select: (id: string) => void; run: Run }) {
    const p = useGenesisPalette();
    const { particles } = useGenesisPreferences();
    const { friends, me } = useHomeData(accountId, false);
    const person = selected ? personFor(selected) ?? me : me;
    return <View style={s.sections}>
        <Reveal key={person?.id}>
            <Frame style={{ ...s.hero, paddingVertical: 19 }} bright>
                <Constellation enabled={particles} />
                <AccentRails width={48} />
                <BannerLabel>04 / DRAGONPROFILES</BannerLabel>
                {person ? <>
                    <View style={[s.inline, { gap: 14, marginTop: 7 }]}>
                        <Portrait name={person.name} source={person.image} status={person.status} size={62} highlight />
                        <View style={{ flex: 1, minWidth: 0, gap: 3 }}>
                            <GenesisText accessibilityRole="header" style={s.heroTitle} numberOfLines={2}>{person.name}</GenesisText>
                            {!!person.handle && <GenesisText tone="muted" style={s.copy} numberOfLines={1}>{`@${person.handle}`}</GenesisText>}
                        </View>
                    </View>
                    <View style={s.inline}><View style={[s.dot, { backgroundColor: statusColor(person.status, p) }]} />
                        <GenesisText tone="muted" style={s.copy}>{statusLabel(person.status)}</GenesisText>
                    </View>
                </> : <GenesisText tone="muted" style={s.copy}>{t("No profile is available.")}</GenesisText>}
            </Frame>
        </Reveal>
        {person && <MainAction title={t("Open full profile")} onPress={() => run(() => openProfile(person.id), true)} />}
        <Caption title={t("Profile switcher")} />
        {[...(me ? [me] : []), ...friends].map(friend => <MainAction key={friend.id} title={friend.name} image={friend.image}
            sub={friend.id === accountId ? t("Your profile") : statusLabel(friend.status)} onPress={() => select(friend.id)} />)}
    </View>;
}

export default function GenesisDashboard({ accountId, initialTab = "home", close }: { accountId: string; initialTab?: GenesisTab; close: () => void }) {
    const p = useGenesisPalette();
    const [tab, setTab] = useState<GenesisTab>(initialTab);
    const [selected, setSelected] = useState<string>();
    const [error, setError] = useState(false);
    const active = useRef(true);
    const busy = useRef(false);
    const scroll = useRef<ScrollView>(null);
    const { bottom, top, left, right } = useEdgeInsets();
    const { width } = useWindowDimensions();
    useEffect(() => { active.current = true; return () => { active.current = false; }; }, []);

    const choose = (next: GenesisTab) => {
        if (next === tab) return;
        setError(false);
        setTab(next);
        scroll.current?.scrollTo({ y: 0, animated: false });
    };
    const run: Run = (fn, leave) => {
        if (busy.current) return;
        setError(false);
        busy.current = true;
        Promise.resolve().then(() => {
            // Validate again on the tap, never act for an account that has since signed out or switched.
            if (currentAccount() !== accountId) throw new Error("Account changed");
            return fn();
        }).then(() => {
            if (active.current && leave) close();
        }).catch(() => {
            if (active.current) setError(true);
        }).finally(() => { busy.current = false; });
    };

    return <GenesisPaletteContext.Provider value={p}><View style={[s.screen, {
        backgroundColor: p.canvas,
        paddingTop: Math.max(15, top + 8),
        paddingLeft: Math.max(12, left + 6),
        paddingRight: Math.max(12, right + 6),
        paddingBottom: Math.max(12, bottom + 6),
    }]}>
        <View style={[s.workspace, width >= 660 && { width: 620, alignSelf: "center" }]}>
            <View style={[s.topbar, { borderBottomColor: p.border }]}>
                <DragonBrandMark size={44} />
                <View style={{ flex: 1, gap: 2 }}>
                    <BannerLabel>GENESIS / 01</BannerLabel>
                    <GenesisText accessibilityRole="header" style={s.appTitle}>DragonCord</GenesisText>
                </View>
                <IconButton icon="studio" label="DragonUI Studio" onPress={() => run(openStudio, true)} />
                <IconButton icon="close" label={t("Close")} onPress={close} />
            </View>
            {error && <View style={[s.notice, { borderColor: p.border, backgroundColor: p.surface }]}><GenesisText tone="accent" accessibilityRole="alert" style={s.copy}>{t("This action is unavailable on this version.")}</GenesisText></View>}
            <ScrollView ref={scroll} style={{ flex: 1 }} keyboardShouldPersistTaps="handled" contentContainerStyle={s.content}>
                <Reveal key={tab}>
                    {tab === "home" && <Home accountId={accountId} run={run} profiles={id => { setSelected(id); choose("profiles"); }} />}
                    {tab === "chat" && <Chat accountId={accountId} run={run} />}
                    {tab === "voice" && <Voice accountId={accountId} run={run} />}
                    {tab === "profiles" && <Profiles accountId={accountId} selected={selected} select={setSelected} run={run} />}
                </Reveal>
            </ScrollView>
            <DragonDock tab={tab} select={choose} />
        </View>
    </View></GenesisPaletteContext.Provider>;
}

const s = StyleSheet.create({
    screen: { flex: 1 },
    workspace: { flex: 1, gap: 10 },
    topbar: { flexDirection: "row", alignItems: "center", gap: 9, borderBottomWidth: 1, paddingBottom: 11 },
    appTitle: { fontSize: 22, fontWeight: "900", letterSpacing: 0.25 },
    content: { paddingTop: 3, paddingBottom: 14 },
    sections: { gap: 10 },
    hero: { padding: 18, overflow: "hidden", gap: 8 },
    heroTitle: { fontSize: 27, fontWeight: "900", letterSpacing: -0.5 },
    heroBadges: { flexDirection: "row", flexWrap: "wrap", gap: 7, marginTop: 4 },
    badge: { borderWidth: 1, borderRadius: 20, paddingHorizontal: 9, paddingVertical: 4 },
    sectionTitle: { fontSize: 17, fontWeight: "800", marginTop: 3 },
    itemTitle: { fontSize: 14, fontWeight: "800" },
    copy: { fontSize: 13, lineHeight: 19 },
    small: { fontSize: 11, fontWeight: "700" },
    friend: { width: 93, minHeight: 106, gap: 6, padding: 8, borderWidth: 1, alignItems: "center", justifyContent: "center", overflow: "hidden" },
    friendName: { width: "100%", textAlign: "center", fontSize: 12, fontWeight: "800" },
    action: { minHeight: 56, flexDirection: "row", gap: 9, alignItems: "center", padding: 8, borderWidth: 1, overflow: "hidden" },
    headingRow: { flexDirection: "row", alignItems: "center", gap: 8 },
    shortButton: { minHeight: 44, justifyContent: "center", alignItems: "center", paddingHorizontal: 10, borderWidth: 1 },
    searchBox: { minHeight: 44, flexDirection: "row", alignItems: "center", gap: 7, paddingHorizontal: 10, borderWidth: 1 },
    inline: { flexDirection: "row", alignItems: "center", gap: 9 },
    dot: { width: 7, height: 7, borderRadius: 4 },
    dock: { flexDirection: "row", gap: 5, padding: 5, borderWidth: 1 },
    dockTab: { minHeight: 49, minWidth: 0, flex: 1, borderWidth: 1, gap: 4, paddingHorizontal: 3, alignItems: "center", justifyContent: "center", overflow: "hidden" },
    notice: { borderWidth: 1, borderRadius: 10, paddingHorizontal: 11, paddingVertical: 7 },
});
