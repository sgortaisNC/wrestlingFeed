"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type React from "react";
import css from "./Feuds.module.scss";

interface WrestlerDTO {
    id: number;
    name: string;
    showName: string | null;
    gender: string;
    active: boolean;
    photo: string | null;
}

interface NodeDTO {
    wrestlerId: number;
    x: number;
    y: number;
}

interface FeudDTO {
    id: number;
    label: string | null;
    showName: string | null;
    isTitle: boolean;
    x: number | null;
    y: number | null;
    members: number[];
}

interface TeamDTO {
    id: number;
    name: string | null;
    members: number[];
}

interface FeudsState {
    wrestlers: WrestlerDTO[];
    nodes: NodeDTO[];
    feuds: FeudDTO[];
    teams: TeamDTO[];
}

type Point = { x: number; y: number };
type Show = (typeof SHOWS)[number];
type Mode = "feud" | "team";
type DropTarget = { type: "card"; id: number } | { type: "hub"; id: number } | { type: "board" } | null;
type Selection = { type: "feud"; id: number } | { type: "team"; id: number } | null;

interface DragData {
    kind: "board" | "list" | "hub";
    /** Catcheur saisi (board / list) ou feud (hub). */
    id: number;
    /** Catcheurs déplacés ensemble : le catcheur et son équipier éventuel. */
    group: number[];
    origins: Record<number, Point>;
    startX: number;
    startY: number;
    startBoard: Point | null;
    moved: boolean;
}

const SHOWS = ["Raw", "SmackDown", "NXT"] as const;

const BOARD_W = 2000;
const BOARD_H = 1200;
const CARD_W = 170;
const CARD_H = 52;
const TEAM_GAP = 6;
const DRAG_THRESHOLD = 5;
const NOTICE_MS = 3500;

const SHOW_COLORS: Record<string, string> = {
    Raw: "#e53935",
    SmackDown: "#1565c0",
    NXT: "#6a1b9a",
};

const FEUD_COLORS = ["#f5a623", "#ff5c8a", "#4dd0e1", "#9ccc65", "#ba68c8", "#ff7043", "#ffd54f", "#64b5f6"];

function clampBy(p: Point, w: number, h: number): Point {
    return {
        x: Math.min(BOARD_W - w / 2, Math.max(w / 2, p.x)),
        y: Math.min(BOARD_H - h / 2, Math.max(h / 2, p.y)),
    };
}

const clamp = (p: Point) => clampBy(p, CARD_W, CARD_H);

/** Limite un déplacement pour que toutes les cartes du groupe restent dans la map. */
function clampDelta(origins: Point[], d: Point): Point {
    let { x, y } = d;
    for (const o of origins) {
        x = Math.min(BOARD_W - CARD_W / 2 - o.x, Math.max(CARD_W / 2 - o.x, x));
        y = Math.min(BOARD_H - CARD_H / 2 - o.y, Math.max(CARD_H / 2 - o.y, y));
    }
    return { x, y };
}

/** Place à droite de la carte la plus à droite d'une équipe (ou dessous si la map est trop étroite). */
function besideOf(points: Point[]): Point {
    const last = points.reduce((a, b) => (b.x > a.x ? b : a));
    const right = last.x + CARD_W + TEAM_GAP;
    if (right <= BOARD_W - CARD_W / 2) return { x: right, y: last.y };
    return { x: points[0].x, y: Math.max(...points.map((p) => p.y)) + CARD_H + TEAM_GAP };
}

function initials(name: string): string {
    return name
        .split(/\s+/)
        .filter(Boolean)
        .slice(0, 2)
        .map((part) => part[0]?.toUpperCase() ?? "")
        .join("");
}

function toNodeMap(nodes: NodeDTO[]): Record<number, Point> {
    return Object.fromEntries(nodes.map((n) => [n.wrestlerId, { x: n.x, y: n.y }]));
}

/** Cible de dépôt sous le pointeur ; les cartes déplacées sont ignorées. */
function dropTargetAt(clientX: number, clientY: number, excluded: number[]): DropTarget {
    const el = document.elementFromPoint(clientX, clientY) as HTMLElement | null;
    if (!el) return null;
    const card = el.closest<HTMLElement>("[data-drop-card]");
    if (card) {
        const id = Number(card.dataset.dropCard);
        return excluded.includes(id) ? { type: "board" } : { type: "card", id };
    }
    const hub = el.closest<HTMLElement>("[data-drop-hub]");
    if (hub) return { type: "hub", id: Number(hub.dataset.dropHub) };
    if (el.closest("[data-drop-board]")) return { type: "board" };
    return null;
}

export default function FeudsPage() {
    const [wrestlers, setWrestlers] = useState<WrestlerDTO[]>([]);
    const [nodes, setNodes] = useState<Record<number, Point>>({});
    const [feuds, setFeuds] = useState<FeudDTO[]>([]);
    const [teams, setTeams] = useState<TeamDTO[]>([]);
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState(false);
    const [notice, setNotice] = useState<string | null>(null);

    const [show, setShow] = useState<Show>("Raw");
    const [mode, setMode] = useState<Mode>("feud");
    const [query, setQuery] = useState("");
    const [activeOnly, setActiveOnly] = useState(true);

    const [selected, setSelected] = useState<Selection>(null);
    const [labelDraft, setLabelDraft] = useState("");

    const [dragging, setDragging] = useState<{ kind: DragData["kind"]; ids: number[] } | null>(null);
    const [ghost, setGhost] = useState<Point | null>(null);
    const [over, setOver] = useState<DropTarget>(null);

    const dragRef = useRef<DragData | null>(null);
    const suppressClickRef = useRef(false);
    const nodesRef = useRef(nodes);
    nodesRef.current = nodes;
    const feudsRef = useRef(feuds);
    feudsRef.current = feuds;
    const boardRef = useRef<HTMLDivElement | null>(null);
    const scrollRef = useRef<HTMLDivElement | null>(null);

    const applyState = useCallback((state: FeudsState) => {
        setWrestlers(state.wrestlers);
        setNodes(toNodeMap(state.nodes));
        setFeuds(state.feuds);
        setTeams(state.teams);
    }, []);

    useEffect(() => {
        (async () => {
            try {
                const res = await fetch("/api/feuds", { cache: "no-store" });
                if (!res.ok) throw new Error(`HTTP ${res.status}`);
                applyState(await res.json());
            } catch (err) {
                console.error("Erreur chargement des feuds:", err);
                setError(true);
            } finally {
                setLoading(false);
            }
        })();
    }, [applyState]);

    useEffect(() => {
        if (!notice) return;
        const t = setTimeout(() => setNotice(null), NOTICE_MS);
        return () => clearTimeout(t);
    }, [notice]);

    /** Appel API ; les actions qui modifient les liens renvoient l'état complet. */
    const api = useCallback(
        async (init: RequestInit, url = "/api/feuds") => {
            setError(false);
            try {
                const res = await fetch(url, {
                    headers: { "Content-Type": "application/json" },
                    ...init,
                });
                if (!res.ok) throw new Error(`HTTP ${res.status}`);
                const data = await res.json();
                if (data?.wrestlers) applyState(data);
                return true;
            } catch (err) {
                console.error("Erreur mise à jour des feuds:", err);
                setError(true);
                return false;
            }
        },
        [applyState],
    );

    const post = useCallback(
        (body: Record<string, unknown>) => api({ method: "POST", body: JSON.stringify(body) }),
        [api],
    );

    /** Pose / déplace des catcheurs et enregistre leurs positions. */
    const place = useCallback(
        (positions: Record<number, Point>) => {
            const entries = Object.entries(positions).map(([id, p]) => [Number(id), clamp(p)] as const);
            setNodes((prev) => ({ ...prev, ...Object.fromEntries(entries) }));
            return post({
                action: "place",
                nodes: entries.map(([wrestlerId, p]) => ({ wrestlerId, x: Math.round(p.x), y: Math.round(p.y) })),
            });
        },
        [post],
    );

    const boardPoint = (clientX: number, clientY: number): Point => {
        const rect = boardRef.current!.getBoundingClientRect();
        return { x: clientX - rect.left, y: clientY - rect.top };
    };

    /* ------------------------------------------------------------------ */
    /*  Données dérivées                                                   */
    /* ------------------------------------------------------------------ */

    const byId = useMemo(() => new Map(wrestlers.map((w) => [w.id, w])), [wrestlers]);

    const teamOf = useMemo(() => {
        const map = new Map<number, TeamDTO>();
        for (const t of teams) for (const id of t.members) map.set(id, t);
        return map;
    }, [teams]);

    /** Catcheurs posés sur la map du show affiché. */
    const visibleIds = useMemo(
        () =>
            Object.keys(nodes)
                .map(Number)
                .filter((id) => byId.get(id)?.showName === show),
        [nodes, byId, show],
    );

    const hubs = useMemo(
        () =>
            feuds
                .filter((feud) => feud.showName === show)
                .map((feud) => {
                    const color = feud.isTitle ? "#f5c518" : FEUD_COLORS[feud.id % FEUD_COLORS.length];
                    if (feud.isTitle) {
                        return { feud, color, center: { x: feud.x ?? BOARD_W / 2, y: feud.y ?? 70 } };
                    }
                    const points = feud.members.map((id) => nodes[id]).filter(Boolean);
                    if (points.length < 2) return null;
                    const center = {
                        x: points.reduce((s, p) => s + p.x, 0) / points.length,
                        y: points.reduce((s, p) => s + p.y, 0) / points.length,
                    };
                    return { feud, color, center };
                })
                .filter((h): h is NonNullable<typeof h> => h != null),
        [feuds, nodes, show],
    );
    const hubsRef = useRef(hubs);
    hubsRef.current = hubs;

    const teamFrames = useMemo(
        () =>
            teams
                .map((team) => {
                    const points = team.members.filter((id) => visibleIds.includes(id)).map((id) => nodes[id]);
                    if (points.length < 2) return null;
                    const xs = points.map((p) => p.x);
                    const ys = points.map((p) => p.y);
                    return {
                        team,
                        left: Math.min(...xs) - CARD_W / 2 - 6,
                        top: Math.min(...ys) - CARD_H / 2 - 6,
                        width: Math.max(...xs) - Math.min(...xs) + CARD_W + 12,
                        height: Math.max(...ys) - Math.min(...ys) + CARD_H + 12,
                    };
                })
                .filter((f): f is NonNullable<typeof f> => f != null),
        [teams, nodes, visibleIds],
    );

    const inFeud = useMemo(() => new Set(feuds.flatMap((f) => f.members)), [feuds]);

    const list = useMemo(() => {
        const q = query.trim().toLowerCase();
        // Les catcheurs déjà posés sur la map ne sont plus proposés dans la liste.
        return wrestlers.filter(
            (w) =>
                !nodes[w.id] &&
                w.showName === show &&
                (!activeOnly || w.active) &&
                (!q || w.name.toLowerCase().includes(q)),
        );
    }, [wrestlers, activeOnly, query, nodes, show]);

    const selectedHub = selected?.type === "feud" ? hubs.find((h) => h.feud.id === selected.id) ?? null : null;
    const selectedFrame =
        selected?.type === "team" ? teamFrames.find((f) => f.team.id === selected.id) ?? null : null;

    useEffect(() => {
        if (selected?.type === "feud" && !selectedHub) setSelected(null);
        if (selected?.type === "team" && !selectedFrame) setSelected(null);
    }, [selected, selectedHub, selectedFrame]);

    /* ------------------------------------------------------------------ */
    /*  Glisser-déposer (pointer events : souris et tactile)               */
    /* ------------------------------------------------------------------ */

    const endDrag = () => {
        dragRef.current = null;
        setDragging(null);
        setGhost(null);
        setOver(null);
    };

    const startDrag = (e: React.PointerEvent, kind: DragData["kind"], id: number) => {
        if (e.button !== 0 || dragRef.current) return;
        let group: number[] = [];
        let origins: Record<number, Point> = {};
        if (kind === "board") {
            const team = teamOf.get(id);
            group = team ? team.members.filter((m) => nodesRef.current[m]) : [id];
            origins = Object.fromEntries(group.map((m) => [m, nodesRef.current[m]]));
        } else if (kind === "hub") {
            const hub = hubsRef.current.find((h) => h.feud.id === id);
            if (!hub) return;
            origins = { [id]: hub.center };
        } else {
            group = [id];
        }
        dragRef.current = {
            kind,
            id,
            group,
            origins,
            startX: e.clientX,
            startY: e.clientY,
            startBoard: boardRef.current ? boardPoint(e.clientX, e.clientY) : null,
            moved: false,
        };
    };

    useEffect(() => {
        const onMove = (e: PointerEvent) => {
            const drag = dragRef.current;
            if (!drag) return;
            if (!drag.moved) {
                if (Math.hypot(e.clientX - drag.startX, e.clientY - drag.startY) < DRAG_THRESHOLD) return;
                drag.moved = true;
                setDragging({ kind: drag.kind, ids: drag.kind === "hub" ? [] : drag.group });
                setSelected(null);
            }
            e.preventDefault();

            if (drag.kind === "list") {
                setGhost({ x: e.clientX, y: e.clientY });
                setOver(dropTargetAt(e.clientX, e.clientY, drag.group));
                return;
            }

            const p = boardPoint(e.clientX, e.clientY);
            const raw = { x: p.x - drag.startBoard!.x, y: p.y - drag.startBoard!.y };

            if (drag.kind === "hub") {
                const pos = clampBy(
                    { x: drag.origins[drag.id].x + raw.x, y: drag.origins[drag.id].y + raw.y },
                    40,
                    30,
                );
                setFeuds((prev) => prev.map((f) => (f.id === drag.id ? { ...f, x: pos.x, y: pos.y } : f)));
                return;
            }

            const d = clampDelta(Object.values(drag.origins), raw);
            setNodes((prev) => {
                const next = { ...prev };
                for (const id of drag.group) next[id] = { x: drag.origins[id].x + d.x, y: drag.origins[id].y + d.y };
                return next;
            });
            setOver(dropTargetAt(e.clientX, e.clientY, drag.group));
        };

        const linkTo = (sourceIds: number[], target: { type: "card" | "hub"; id: number }) =>
            post({
                action: "link",
                sourceIds,
                ...(target.type === "card" ? { targetId: target.id } : { feudId: target.id }),
            });

        /**
         * Forme une équipe avec `sourceId` et `targetId`, ou fait entrer celui des deux qui n'en a pas
         * dans l'équipe de l'autre ; il vient se coller à droite de ses nouveaux équipiers.
         * `positions` : positions à jour des cartes qui viennent d'être remises en place.
         */
        const makeTeam = async (sourceId: number, targetId: number, positions: Record<number, Point> = {}) => {
            const sourceTeam = teamOf.get(sourceId);
            const targetTeam = teamOf.get(targetId);
            if (sourceTeam && targetTeam) {
                if (sourceTeam.id !== targetTeam.id) {
                    setNotice("Ils sont déjà dans deux équipes différentes : retire l'un d'eux de son équipe d'abord.");
                }
                return;
            }
            const joinerId = sourceTeam ? targetId : sourceId;
            const team = sourceTeam ?? targetTeam;
            const anchors = (team ? team.members : [targetId])
                .map((id) => positions[id] ?? nodesRef.current[id])
                .filter(Boolean);
            if (!anchors.length) return;
            if (!(await place({ [joinerId]: besideOf(anchors) }))) return;
            if (await post({ action: "team", sourceId, targetId })) {
                const joiner = byId.get(joinerId)?.name;
                setNotice(
                    team
                        ? `${joiner} rejoint ${team.name || "l'équipe"}`
                        : `Équipe formée : ${byId.get(targetId)?.name} & ${byId.get(sourceId)?.name}`,
                );
            }
        };

        const onUp = async (e: PointerEvent) => {
            const drag = dragRef.current;
            if (!drag) return;
            if (!drag.moved) {
                dragRef.current = null;
                return;
            }
            const current = nodesRef.current;
            const target = drag.kind === "hub" ? null : dropTargetAt(e.clientX, e.clientY, drag.group);
            endDrag();

            if (drag.kind === "hub") {
                // Le clic qui suit le relâchement ne doit pas ouvrir le panneau.
                suppressClickRef.current = true;
                const feud = feudsRef.current.find((f) => f.id === drag.id);
                if (feud?.x != null && feud.y != null) {
                    await post({ action: "moveFeud", feudId: drag.id, x: Math.round(feud.x), y: Math.round(feud.y) });
                }
                return;
            }

            if (drag.kind === "board") {
                const onTarget = target?.type === "card" || target?.type === "hub";
                if (!onTarget) {
                    await place(Object.fromEntries(drag.group.map((id) => [id, current[id]])));
                    return;
                }
                // Déposé sur un autre catcheur / un feud : les cartes reprennent leur place.
                setNodes((prev) => ({ ...prev, ...drag.origins }));
                if (mode === "team" && target.type === "card") {
                    await makeTeam(drag.id, target.id, drag.origins);
                    return;
                }
                await linkTo(drag.group, target);
                return;
            }

            // Depuis la liste.
            if (target?.type === "card") {
                if (mode === "team") {
                    await makeTeam(drag.id, target.id);
                    return;
                }
                const anchor = current[target.id];
                if (anchor && !(await place({ [drag.id]: { x: anchor.x + 40, y: anchor.y + CARD_H + 40 } }))) return;
                await linkTo([drag.id], target);
            } else if (target?.type === "hub") {
                const hub = hubsRef.current.find((h) => h.feud.id === target.id);
                if (hub) {
                    const n = hub.feud.members.length;
                    const p = { x: hub.center.x + (n % 2 ? 1 : -1) * 60 * Math.ceil(n / 2), y: hub.center.y + 110 };
                    if (!(await place({ [drag.id]: p }))) return;
                }
                await linkTo([drag.id], target);
            } else if (target?.type === "board") {
                await place({ [drag.id]: boardPoint(e.clientX, e.clientY) });
            }
        };

        const onCancel = () => {
            const drag = dragRef.current;
            if (drag?.kind === "board" && drag.moved) setNodes((prev) => ({ ...prev, ...drag.origins }));
            if (drag?.kind === "hub" && drag.moved) {
                const o = drag.origins[drag.id];
                setFeuds((prev) => prev.map((f) => (f.id === drag.id ? { ...f, x: o.x, y: o.y } : f)));
            }
            endDrag();
        };

        window.addEventListener("pointermove", onMove, { passive: false });
        window.addEventListener("pointerup", onUp);
        window.addEventListener("pointercancel", onCancel);
        return () => {
            window.removeEventListener("pointermove", onMove);
            window.removeEventListener("pointerup", onUp);
            window.removeEventListener("pointercancel", onCancel);
        };
    }, [place, post, mode, byId, teamOf]);

    /* ------------------------------------------------------------------ */
    /*  Actions                                                            */
    /* ------------------------------------------------------------------ */

    /** Pose un catcheur au centre de la zone visible (bouton « + », utile au tactile). */
    const addToBoard = (id: number) => {
        const box = scrollRef.current;
        const jitter = () => (Math.random() - 0.5) * 120;
        const p = box
            ? { x: box.scrollLeft + box.clientWidth / 2 + jitter(), y: box.scrollTop + box.clientHeight / 2 + jitter() }
            : { x: BOARD_W / 2, y: BOARD_H / 2 };
        place({ [id]: p });
    };

    const removeFromBoard = (id: number) => {
        const name = byId.get(id)?.name ?? "ce catcheur";
        if (
            (inFeud.has(id) || teamOf.has(id)) &&
            !confirm(`Retirer ${name} de la map ? Il quittera aussi ses feuds et son équipe.`)
        ) {
            return;
        }
        setNodes((prev) => {
            const next = { ...prev };
            delete next[id];
            return next;
        });
        post({ action: "unplace", wrestlerId: id });
    };

    /** Enregistre le libellé (feud) ou le nom (équipe) en cours d'édition s'il a changé. */
    const saveLabel = () => {
        const value = labelDraft.trim();
        if (selectedHub && !selectedHub.feud.isTitle) {
            const feudId = selectedHub.feud.id;
            if ((selectedHub.feud.label ?? "") === value) return;
            setFeuds((prev) => prev.map((f) => (f.id === feudId ? { ...f, label: value || null } : f)));
            post({ action: "label", feudId, label: value });
        }
        if (selectedFrame) {
            const teamId = selectedFrame.team.id;
            if ((selectedFrame.team.name ?? "") === value) return;
            setTeams((prev) => prev.map((t) => (t.id === teamId ? { ...t, name: value || null } : t)));
            post({ action: "teamName", teamId, name: value });
        }
    };

    const closePanel = () => {
        saveLabel();
        setSelected(null);
    };

    const select = (next: NonNullable<Selection>, label: string | null) => {
        if (suppressClickRef.current) {
            suppressClickRef.current = false;
            return;
        }
        const same = selected?.type === next.type && selected.id === next.id;
        closePanel();
        if (same) return;
        setSelected(next);
        setLabelDraft(label ?? "");
    };

    const deleteFeud = (id: number) => {
        if (!confirm("Supprimer ce feud ?")) return;
        setSelected(null);
        api({ method: "DELETE" }, `/api/feuds?id=${id}`);
    };

    /** Retire un catcheur de son équipe ; sa carte se décale sous l'équipe. */
    const leaveTeam = async (id: number) => {
        const p = nodes[id];
        if (p && !(await place({ [id]: { x: p.x, y: p.y + CARD_H + 40 } }))) return;
        post({ action: "leaveTeam", wrestlerId: id });
    };

    const dissolveTeam = (id: number) => {
        setSelected(null);
        api({ method: "DELETE" }, `/api/feuds?team=${id}`);
    };

    // Échap ferme le panneau ouvert.
    const closePanelRef = useRef(closePanel);
    closePanelRef.current = closePanel;
    useEffect(() => {
        const onKey = (e: KeyboardEvent) => {
            if (e.key === "Escape") closePanelRef.current();
        };
        window.addEventListener("keydown", onKey);
        return () => window.removeEventListener("keydown", onKey);
    }, []);

    const changeShow = (next: Show) => {
        closePanel();
        setShow(next);
        scrollRef.current?.scrollTo({ left: 0, top: 0 });
    };

    /* ------------------------------------------------------------------ */
    /*  Rendu                                                              */
    /* ------------------------------------------------------------------ */

    const avatar = (w: WrestlerDTO) => {
        const color = (w.showName && SHOW_COLORS[w.showName]) || "#546e7a";
        if (w.photo) {
            return (
                <span
                    className={`${css.avatar} ${css.avatarPhoto}`}
                    style={{ backgroundImage: `url(${w.photo})`, borderColor: color }}
                    role="img"
                    aria-label={w.name}
                />
            );
        }
        return (
            <span className={css.avatar} style={{ background: color }}>
                {initials(w.name)}
            </span>
        );
    };

    if (loading) {
        return (
            <div className={css.container}>
                <div className={css.loading}>Chargement...</div>
            </div>
        );
    }

    const draggedWrestler = dragging?.kind === "list" ? byId.get(dragging.ids[0]) : null;
    const selectedMembers = new Set([
        ...(selectedHub?.feud.members ?? []),
        ...(selectedFrame?.team.members ?? []),
    ]);
    const panelAnchor = selectedHub
        ? { x: selectedHub.center.x, y: selectedHub.center.y + 26 }
        : selectedFrame
          ? { x: selectedFrame.left + selectedFrame.width / 2, y: selectedFrame.top + selectedFrame.height + 8 }
          : null;

    const hubText = (feud: FeudDTO) =>
        feud.isTitle
            ? `🏆 ${feud.label}`
            : feud.label || (feud.members.length > 2 ? `VS ×${feud.members.length}` : "VS");

    return (
        <div className={css.container}>
            <header className={css.header}>
                <h1>Feuds</h1>
                <div className={css.showTabs}>
                    {SHOWS.map((s) => (
                        <button
                            key={s}
                            type="button"
                            className={show === s ? css.showTabActive : css.showTab}
                            style={show === s ? { background: SHOW_COLORS[s] } : undefined}
                            onClick={() => changeShow(s)}
                        >
                            {s}
                        </button>
                    ))}
                </div>
                {error && <span className={css.errorBadge}>Une erreur est survenue</span>}
            </header>

            <div className={css.layout}>
                <aside className={css.sidebar}>
                    <input
                        type="search"
                        className={css.search}
                        placeholder="Rechercher…"
                        value={query}
                        onChange={(e) => setQuery(e.target.value)}
                    />
                    <label className={css.toggle}>
                        <input type="checkbox" checked={activeOnly} onChange={(e) => setActiveOnly(e.target.checked)} />
                        Actifs seulement
                    </label>
                    <ul className={css.list}>
                        {list.map((w) => (
                            <li
                                key={w.id}
                                className={`${css.listItem} ${
                                    dragging?.kind === "list" && dragging.ids[0] === w.id ? css.listDragging : ""
                                }`}
                                onPointerDown={(e) => startDrag(e, "list", w.id)}
                            >
                                {avatar(w)}
                                <span className={css.listName}>{w.name}</span>
                                <button
                                    type="button"
                                    className={css.addBtn}
                                    title="Poser sur la map"
                                    onPointerDown={(e) => e.stopPropagation()}
                                    onClick={() => addToBoard(w.id)}
                                >
                                    +
                                </button>
                            </li>
                        ))}
                        {list.length === 0 && <li className={css.emptyList}>Aucun catcheur</li>}
                    </ul>
                </aside>

                <div className={css.boardColumn}>
                    <div className={css.toolbar}>
                        <div className={css.modeToggle} role="radiogroup" aria-label="Action du glisser-déposer">
                            <button
                                type="button"
                                role="radio"
                                aria-checked={mode === "feud"}
                                className={mode === "feud" ? css.modeActive : css.mode}
                                onClick={() => setMode("feud")}
                            >
                                🥊 Feud
                            </button>
                            <button
                                type="button"
                                role="radio"
                                aria-checked={mode === "team"}
                                className={mode === "team" ? css.modeActive : css.mode}
                                onClick={() => setMode("team")}
                            >
                                🤝 Équipe
                            </button>
                        </div>
                        <span className={css.toolbarHint}>
                            {mode === "feud"
                                ? "Glisse un catcheur (ou une équipe) sur un autre ou sur une ceinture pour créer / rejoindre un feud."
                                : "Glisse un catcheur sur un autre (ou sur un membre d'une équipe) pour former ou agrandir une équipe."}
                        </span>
                        {notice && <span className={css.notice}>{notice}</span>}
                    </div>

                    <div className={css.boardScroll} ref={scrollRef}>
                        <div
                            className={css.board}
                            ref={boardRef}
                            data-drop-board
                            style={{ width: BOARD_W, height: BOARD_H }}
                            onPointerDown={(e) => {
                                if (e.target === e.currentTarget && selected) closePanel();
                            }}
                        >
                            {visibleIds.length === 0 && (
                                <div className={css.boardHint}>
                                    Glisse des catcheurs de {show} depuis la liste pour commencer
                                </div>
                            )}

                            <svg className={css.links} width={BOARD_W} height={BOARD_H}>
                                {hubs.map(({ feud, center, color }) =>
                                    feud.members.map((id) => {
                                        const p = visibleIds.includes(id) ? nodes[id] : null;
                                        if (!p) return null;
                                        const isSelected = selected?.type === "feud" && selected.id === feud.id;
                                        return (
                                            <g key={`${feud.id}-${id}`} onClick={() => select({ type: "feud", id: feud.id }, feud.label)}>
                                                <line
                                                    className={css.linkHit}
                                                    x1={center.x}
                                                    y1={center.y}
                                                    x2={p.x}
                                                    y2={p.y}
                                                />
                                                <line
                                                    className={`${css.link} ${isSelected ? css.linkSelected : ""}`}
                                                    x1={center.x}
                                                    y1={center.y}
                                                    x2={p.x}
                                                    y2={p.y}
                                                    stroke={color}
                                                />
                                            </g>
                                        );
                                    }),
                                )}
                            </svg>

                            {teamFrames.map(({ team, left, top, width, height }) => (
                                <div
                                    key={team.id}
                                    className={`${css.teamFrame} ${
                                        selected?.type === "team" && selected.id === team.id ? css.teamFrameSelected : ""
                                    }`}
                                    style={{ left, top, width, height }}
                                >
                                    <button
                                        type="button"
                                        className={css.teamName}
                                        onClick={() => select({ type: "team", id: team.id }, team.name)}
                                        title="Modifier l'équipe"
                                    >
                                        🤝 {team.name || "Équipe"}
                                    </button>
                                </div>
                            ))}

                            {visibleIds.map((id) => {
                                const w = byId.get(id);
                                const p = nodes[id];
                                if (!w || !p) return null;
                                const isDragging = dragging?.kind === "board" && dragging.ids.includes(id);
                                const isOver = over?.type === "card" && over.id === id;
                                return (
                                    <div
                                        key={id}
                                        data-drop-card={id}
                                        className={`${css.card} ${isDragging ? css.cardDragging : ""} ${
                                            isOver ? css.dropOver : ""
                                        } ${selectedMembers.has(id) ? css.cardSelected : ""}`}
                                        style={{
                                            left: p.x - CARD_W / 2,
                                            top: p.y - CARD_H / 2,
                                            width: CARD_W,
                                            height: CARD_H,
                                        }}
                                        onPointerDown={(e) => startDrag(e, "board", id)}
                                    >
                                        {avatar(w)}
                                        <span className={css.cardName}>{w.name}</span>
                                        <button
                                            type="button"
                                            className={css.removeBtn}
                                            title="Retirer de la map"
                                            onPointerDown={(e) => e.stopPropagation()}
                                            onClick={() => removeFromBoard(id)}
                                        >
                                            ×
                                        </button>
                                    </div>
                                );
                            })}

                            {hubs.map(({ feud, center, color }) => {
                                const isOver = over?.type === "hub" && over.id === feud.id;
                                const isSelected = selected?.type === "feud" && selected.id === feud.id;
                                return (
                                    <button
                                        type="button"
                                        key={feud.id}
                                        data-drop-hub={feud.id}
                                        className={`${css.hub} ${feud.isTitle ? css.titleHub : ""} ${
                                            isOver ? css.dropOver : ""
                                        } ${isSelected ? css.hubSelected : ""}`}
                                        style={{ left: center.x, top: center.y, borderColor: color }}
                                        onPointerDown={feud.isTitle ? (e) => startDrag(e, "hub", feud.id) : undefined}
                                        onClick={() => select({ type: "feud", id: feud.id }, feud.label)}
                                        title={feud.isTitle ? "Ceinture : glisser pour déplacer, cliquer pour gérer" : "Modifier le feud"}
                                    >
                                        {hubText(feud)}
                                    </button>
                                );
                            })}

                            {panelAnchor && (selectedHub || selectedFrame) && (
                                <div
                                    className={css.panel}
                                    style={{
                                        left: Math.min(BOARD_W - 280, Math.max(10, panelAnchor.x - 130)),
                                        top: Math.min(BOARD_H - 260, panelAnchor.y),
                                    }}
                                >
                                    <div className={css.panelHeader}>
                                        <span>
                                            {selectedFrame ? "Équipe" : selectedHub?.feud.isTitle ? "Ceinture" : "Feud"}
                                        </span>
                                        <button
                                            type="button"
                                            className={css.panelClose}
                                            onClick={closePanel}
                                            aria-label="Fermer"
                                        >
                                            ×
                                        </button>
                                    </div>
                                    {selectedHub?.feud.isTitle ? (
                                        <strong className={css.panelTitle}>🏆 {selectedHub.feud.label}</strong>
                                    ) : (
                                        <input
                                            className={css.labelInput}
                                            placeholder={selectedFrame ? "Nom de l'équipe (optionnel)" : "Libellé (optionnel)"}
                                            maxLength={60}
                                            value={labelDraft}
                                            onChange={(e) => setLabelDraft(e.target.value)}
                                            onBlur={saveLabel}
                                            onKeyDown={(e) => {
                                                if (e.key === "Enter") (e.target as HTMLInputElement).blur();
                                            }}
                                        />
                                    )}

                                    {selectedHub && (
                                        <>
                                            <ul className={css.members}>
                                                {selectedHub.feud.members.map((id) => (
                                                    <li key={id}>
                                                        <span>{byId.get(id)?.name ?? `#${id}`}</span>
                                                        <button
                                                            type="button"
                                                            title="Retirer du feud"
                                                            onClick={() =>
                                                                post({
                                                                    action: "leave",
                                                                    feudId: selectedHub.feud.id,
                                                                    wrestlerId: id,
                                                                })
                                                            }
                                                        >
                                                            ×
                                                        </button>
                                                    </li>
                                                ))}
                                                {selectedHub.feud.members.length === 0 && (
                                                    <li className={css.membersEmpty}>
                                                        Glisse des catcheurs sur la ceinture
                                                    </li>
                                                )}
                                            </ul>
                                            {!selectedHub.feud.isTitle && (
                                                <button
                                                    type="button"
                                                    className={css.deleteBtn}
                                                    onClick={() => deleteFeud(selectedHub.feud.id)}
                                                >
                                                    Supprimer le feud
                                                </button>
                                            )}
                                        </>
                                    )}

                                    {selectedFrame && (
                                        <>
                                            <ul className={css.members}>
                                                {selectedFrame.team.members.map((id) => (
                                                    <li key={id}>
                                                        <span>{byId.get(id)?.name ?? `#${id}`}</span>
                                                        <button
                                                            type="button"
                                                            title="Retirer de l'équipe"
                                                            onClick={() => leaveTeam(id)}
                                                        >
                                                            ×
                                                        </button>
                                                    </li>
                                                ))}
                                            </ul>
                                            <button
                                                type="button"
                                                className={css.deleteBtn}
                                                onClick={() => dissolveTeam(selectedFrame.team.id)}
                                            >
                                                Dissoudre l&apos;équipe
                                            </button>
                                        </>
                                    )}
                                </div>
                            )}
                        </div>
                    </div>
                </div>
            </div>

            {ghost && draggedWrestler && (
                <div
                    className={`${css.card} ${css.ghost}`}
                    style={{ left: ghost.x - CARD_W / 2, top: ghost.y - CARD_H / 2, width: CARD_W, height: CARD_H }}
                >
                    {avatar(draggedWrestler)}
                    <span className={css.cardName}>{draggedWrestler.name}</span>
                </div>
            )}
        </div>
    );
}
