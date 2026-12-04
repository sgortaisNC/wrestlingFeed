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
}

interface NodeDTO {
    wrestlerId: number;
    x: number;
    y: number;
}

interface FeudDTO {
    id: number;
    label: string | null;
    members: number[];
}

interface FeudsState {
    wrestlers: WrestlerDTO[];
    nodes: NodeDTO[];
    feuds: FeudDTO[];
}

type Point = { x: number; y: number };
type DropTarget = { type: "card"; id: number } | { type: "hub"; id: number } | { type: "board" } | null;

interface DragData {
    kind: "board" | "list";
    id: number;
    startX: number;
    startY: number;
    /** Position de départ de la carte (tableau) — pour l'annuler. */
    origin: Point | null;
    /** Décalage pointeur → centre de la carte. */
    offset: Point;
    moved: boolean;
}

const BOARD_W = 2000;
const BOARD_H = 1200;
const CARD_W = 170;
const CARD_H = 52;
const DRAG_THRESHOLD = 5;

const SHOW_COLORS: Record<string, string> = {
    Raw: "#e53935",
    SmackDown: "#1565c0",
    NXT: "#6a1b9a",
};

const FEUD_COLORS = ["#f5a623", "#ff5c8a", "#4dd0e1", "#9ccc65", "#ba68c8", "#ff7043", "#ffd54f", "#64b5f6"];

function clamp(p: Point): Point {
    return {
        x: Math.min(BOARD_W - CARD_W / 2, Math.max(CARD_W / 2, p.x)),
        y: Math.min(BOARD_H - CARD_H / 2, Math.max(CARD_H / 2, p.y)),
    };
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

/** Cible de dépôt sous le pointeur (la carte déplacée est ignorée via pointer-events). */
function dropTargetAt(clientX: number, clientY: number, draggedId: number): DropTarget {
    const el = document.elementFromPoint(clientX, clientY) as HTMLElement | null;
    if (!el) return null;
    const card = el.closest<HTMLElement>("[data-drop-card]");
    if (card) {
        const id = Number(card.dataset.dropCard);
        return id === draggedId ? { type: "board" } : { type: "card", id };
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
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState(false);

    const [query, setQuery] = useState("");
    const [gender, setGender] = useState<"male" | "female">("male");
    const [activeOnly, setActiveOnly] = useState(true);

    const [selectedFeudId, setSelectedFeudId] = useState<number | null>(null);
    const [labelDraft, setLabelDraft] = useState("");

    const [draggingId, setDraggingId] = useState<number | null>(null);
    const [dragKind, setDragKind] = useState<"board" | "list" | null>(null);
    const [ghost, setGhost] = useState<Point | null>(null);
    const [over, setOver] = useState<DropTarget>(null);

    const dragRef = useRef<DragData | null>(null);
    const nodesRef = useRef(nodes);
    nodesRef.current = nodes;
    const boardRef = useRef<HTMLDivElement | null>(null);
    const scrollRef = useRef<HTMLDivElement | null>(null);

    const applyState = useCallback((state: FeudsState) => {
        setWrestlers(state.wrestlers);
        setNodes(toNodeMap(state.nodes));
        setFeuds(state.feuds);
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

    /** Appel API ; les actions autres que `place` renvoient l'état complet. */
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

    const place = useCallback(
        (wrestlerId: number, p: Point) => {
            const pos = clamp(p);
            setNodes((prev) => ({ ...prev, [wrestlerId]: pos }));
            return post({ action: "place", wrestlerId, x: Math.round(pos.x), y: Math.round(pos.y) });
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

    const hubs = useMemo(
        () =>
            feuds
                .map((feud) => {
                    const points = feud.members.map((id) => nodes[id]).filter(Boolean);
                    if (points.length < 2) return null;
                    const center = {
                        x: points.reduce((s, p) => s + p.x, 0) / points.length,
                        y: points.reduce((s, p) => s + p.y, 0) / points.length,
                    };
                    return { feud, center, color: FEUD_COLORS[feud.id % FEUD_COLORS.length] };
                })
                .filter((h): h is NonNullable<typeof h> => h != null),
        [feuds, nodes],
    );

    const feudCount = useMemo(() => {
        const count = new Map<number, number>();
        for (const f of feuds) for (const id of f.members) count.set(id, (count.get(id) ?? 0) + 1);
        return count;
    }, [feuds]);

    const list = useMemo(() => {
        const q = query.trim().toLowerCase();
        return wrestlers.filter(
            (w) =>
                w.gender === gender &&
                (!activeOnly || w.active || nodes[w.id]) &&
                (!q || w.name.toLowerCase().includes(q)),
        );
    }, [wrestlers, gender, activeOnly, query, nodes]);

    const selectedHub = hubs.find((h) => h.feud.id === selectedFeudId) ?? null;

    useEffect(() => {
        if (selectedFeudId != null && !feuds.some((f) => f.id === selectedFeudId)) setSelectedFeudId(null);
    }, [feuds, selectedFeudId]);

    /* ------------------------------------------------------------------ */
    /*  Glisser-déposer (pointer events : souris et tactile)               */
    /* ------------------------------------------------------------------ */

    const endDrag = () => {
        dragRef.current = null;
        setDraggingId(null);
        setDragKind(null);
        setGhost(null);
        setOver(null);
    };

    const startDrag = (e: React.PointerEvent, kind: "board" | "list", id: number) => {
        if (e.button !== 0 || dragRef.current) return;
        const origin = nodesRef.current[id] ?? null;
        const offset =
            kind === "board" && origin && boardRef.current
                ? (() => {
                      const p = boardPoint(e.clientX, e.clientY);
                      return { x: p.x - origin.x, y: p.y - origin.y };
                  })()
                : { x: 0, y: 0 };
        dragRef.current = { kind, id, startX: e.clientX, startY: e.clientY, origin, offset, moved: false };
    };

    useEffect(() => {
        const onMove = (e: PointerEvent) => {
            const drag = dragRef.current;
            if (!drag) return;
            if (!drag.moved) {
                if (Math.hypot(e.clientX - drag.startX, e.clientY - drag.startY) < DRAG_THRESHOLD) return;
                drag.moved = true;
                setDraggingId(drag.id);
                setDragKind(drag.kind);
                setSelectedFeudId(null);
            }
            e.preventDefault();
            if (drag.kind === "board") {
                const p = boardPoint(e.clientX, e.clientY);
                setNodes((prev) => ({ ...prev, [drag.id]: clamp({ x: p.x - drag.offset.x, y: p.y - drag.offset.y }) }));
            } else {
                setGhost({ x: e.clientX, y: e.clientY });
            }
            setOver(dropTargetAt(e.clientX, e.clientY, drag.id));
        };

        const onUp = async (e: PointerEvent) => {
            const drag = dragRef.current;
            if (!drag) return;
            if (!drag.moved) {
                dragRef.current = null;
                return;
            }
            const target = dropTargetAt(e.clientX, e.clientY, drag.id);
            const current = nodesRef.current;
            endDrag();

            if (drag.kind === "board") {
                if (target?.type === "card" || target?.type === "hub") {
                    // Déposé sur un autre catcheur / un feud : la carte reprend sa place.
                    if (drag.origin) setNodes((prev) => ({ ...prev, [drag.id]: drag.origin! }));
                    await post({
                        action: "link",
                        sourceId: drag.id,
                        ...(target.type === "card" ? { targetId: target.id } : { feudId: target.id }),
                    });
                } else {
                    const pos = current[drag.id];
                    if (pos) await place(drag.id, pos);
                }
                return;
            }

            // Depuis la liste.
            if (target?.type === "card" || target?.type === "hub") {
                if (!current[drag.id]) {
                    const anchor =
                        target.type === "card"
                            ? current[target.id]
                            : hubs.find((h) => h.feud.id === target.id)?.center;
                    if (anchor && !(await place(drag.id, { x: anchor.x + 40, y: anchor.y + CARD_H + 40 }))) return;
                }
                await post({
                    action: "link",
                    sourceId: drag.id,
                    ...(target.type === "card" ? { targetId: target.id } : { feudId: target.id }),
                });
            } else if (target?.type === "board") {
                await place(drag.id, boardPoint(e.clientX, e.clientY));
            }
        };

        const onCancel = () => {
            const drag = dragRef.current;
            if (drag?.kind === "board" && drag.origin) {
                const origin = drag.origin;
                setNodes((prev) => ({ ...prev, [drag.id]: origin }));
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
    }, [hubs, place, post]);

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
        place(id, p);
    };

    const removeFromBoard = (id: number) => {
        const name = byId.get(id)?.name ?? "ce catcheur";
        if (feudCount.get(id) && !confirm(`Retirer ${name} du tableau ? Il quittera aussi ses feuds.`)) return;
        setNodes((prev) => {
            const next = { ...prev };
            delete next[id];
            return next;
        });
        post({ action: "unplace", wrestlerId: id });
    };

    /** Enregistre le libellé en cours d'édition s'il a changé. */
    const saveLabel = () => {
        if (!selectedHub) return;
        const feudId = selectedHub.feud.id;
        const label = labelDraft.trim();
        if ((selectedHub.feud.label ?? "") === label) return;
        setFeuds((prev) => prev.map((f) => (f.id === feudId ? { ...f, label: label || null } : f)));
        post({ action: "label", feudId, label });
    };

    const closePanel = () => {
        saveLabel();
        setSelectedFeudId(null);
    };

    const selectFeud = (feud: FeudDTO) => {
        closePanel();
        if (selectedFeudId === feud.id) return;
        setSelectedFeudId(feud.id);
        setLabelDraft(feud.label ?? "");
    };

    const deleteFeud = (id: number) => {
        if (!confirm("Supprimer ce feud ?")) return;
        setSelectedFeudId(null);
        api({ method: "DELETE" }, `/api/feuds?id=${id}`);
    };

    // Échap ferme le panneau du feud.
    const closePanelRef = useRef(closePanel);
    closePanelRef.current = closePanel;
    useEffect(() => {
        const onKey = (e: KeyboardEvent) => {
            if (e.key === "Escape") closePanelRef.current();
        };
        window.addEventListener("keydown", onKey);
        return () => window.removeEventListener("keydown", onKey);
    }, []);

    /* ------------------------------------------------------------------ */
    /*  Rendu                                                              */
    /* ------------------------------------------------------------------ */

    const avatar = (w: WrestlerDTO) => {
        const color = (w.showName && SHOW_COLORS[w.showName]) || "#546e7a";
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

    const placedIds = Object.keys(nodes).map(Number);
    const draggedWrestler = draggingId != null ? byId.get(draggingId) : null;
    const selectedMembers = new Set(selectedHub?.feud.members ?? []);

    return (
        <div className={css.container}>
            <header className={css.header}>
                <h1>Feuds</h1>
                <p className={css.subtitle}>
                    Glisse un catcheur sur un autre pour créer un feud (ou l&apos;ajouter à son feud). Clique sur
                    le nœud d&apos;un feud pour le renommer, en retirer un membre ou le supprimer.
                </p>
                {error && <span className={css.errorBadge}>Une erreur est survenue</span>}
            </header>

            <div className={css.layout}>
                <aside className={css.sidebar}>
                    <div className={css.genderTabs}>
                        <button
                            type="button"
                            className={gender === "male" ? css.tabActive : css.tab}
                            onClick={() => setGender("male")}
                        >
                            Hommes
                        </button>
                        <button
                            type="button"
                            className={gender === "female" ? css.tabActive : css.tab}
                            onClick={() => setGender("female")}
                        >
                            Femmes
                        </button>
                    </div>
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
                        {list.map((w) => {
                            const placed = Boolean(nodes[w.id]);
                            return (
                                <li
                                    key={w.id}
                                    className={`${css.listItem} ${placed ? css.placed : ""} ${
                                        draggingId === w.id && dragKind === "list" ? css.listDragging : ""
                                    }`}
                                    onPointerDown={(e) => startDrag(e, "list", w.id)}
                                >
                                    {avatar(w)}
                                    <span className={css.listName}>{w.name}</span>
                                    {placed ? (
                                        <span className={css.placedMark} title="Sur le tableau">
                                            ✓
                                        </span>
                                    ) : (
                                        <button
                                            type="button"
                                            className={css.addBtn}
                                            title="Poser sur le tableau"
                                            onPointerDown={(e) => e.stopPropagation()}
                                            onClick={() => addToBoard(w.id)}
                                        >
                                            +
                                        </button>
                                    )}
                                </li>
                            );
                        })}
                        {list.length === 0 && <li className={css.emptyList}>Aucun catcheur</li>}
                    </ul>
                </aside>

                <div className={css.boardScroll} ref={scrollRef}>
                    <div
                        className={css.board}
                        ref={boardRef}
                        data-drop-board
                        style={{ width: BOARD_W, height: BOARD_H }}
                        onPointerDown={(e) => {
                            if (e.target === e.currentTarget && selectedFeudId != null) closePanel();
                        }}
                    >
                        {placedIds.length === 0 && (
                            <div className={css.boardHint}>Glisse des catcheurs depuis la liste pour commencer</div>
                        )}

                        <svg className={css.links} width={BOARD_W} height={BOARD_H}>
                            {hubs.map(({ feud, center, color }) =>
                                feud.members.map((id) => {
                                    const p = nodes[id];
                                    if (!p) return null;
                                    return (
                                        <g key={`${feud.id}-${id}`} onClick={() => selectFeud(feud)}>
                                            <line
                                                className={css.linkHit}
                                                x1={center.x}
                                                y1={center.y}
                                                x2={p.x}
                                                y2={p.y}
                                            />
                                            <line
                                                className={`${css.link} ${
                                                    selectedFeudId === feud.id ? css.linkSelected : ""
                                                }`}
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

                        {placedIds.map((id) => {
                            const w = byId.get(id);
                            const p = nodes[id];
                            if (!w || !p) return null;
                            const isDragging = draggingId === id && dragKind === "board";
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
                                        title="Retirer du tableau"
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
                            return (
                                <button
                                    type="button"
                                    key={feud.id}
                                    data-drop-hub={feud.id}
                                    className={`${css.hub} ${isOver ? css.dropOver : ""} ${
                                        selectedFeudId === feud.id ? css.hubSelected : ""
                                    }`}
                                    style={{ left: center.x, top: center.y, borderColor: color }}
                                    onClick={() => selectFeud(feud)}
                                    title="Modifier le feud"
                                >
                                    {feud.label || (feud.members.length > 2 ? `${feud.members.length} ⚔` : "VS")}
                                </button>
                            );
                        })}

                        {selectedHub && (
                            <div
                                className={css.panel}
                                style={{
                                    left: Math.min(BOARD_W - 280, Math.max(10, selectedHub.center.x - 130)),
                                    top: Math.min(BOARD_H - 260, selectedHub.center.y + 26),
                                }}
                            >
                                <div className={css.panelHeader}>
                                    <span>Feud</span>
                                    <button
                                        type="button"
                                        className={css.panelClose}
                                        onClick={closePanel}
                                        aria-label="Fermer"
                                    >
                                        ×
                                    </button>
                                </div>
                                <input
                                    className={css.labelInput}
                                    placeholder="Libellé (optionnel)"
                                    maxLength={60}
                                    value={labelDraft}
                                    onChange={(e) => setLabelDraft(e.target.value)}
                                    onBlur={saveLabel}
                                    onKeyDown={(e) => {
                                        if (e.key === "Enter") (e.target as HTMLInputElement).blur();
                                    }}
                                />
                                <ul className={css.members}>
                                    {selectedHub.feud.members.map((id) => (
                                        <li key={id}>
                                            <span>{byId.get(id)?.name ?? `#${id}`}</span>
                                            <button
                                                type="button"
                                                title="Retirer du feud"
                                                onClick={() =>
                                                    post({ action: "leave", feudId: selectedHub.feud.id, wrestlerId: id })
                                                }
                                            >
                                                ×
                                            </button>
                                        </li>
                                    ))}
                                </ul>
                                <button
                                    type="button"
                                    className={css.deleteBtn}
                                    onClick={() => deleteFeud(selectedHub.feud.id)}
                                >
                                    Supprimer le feud
                                </button>
                            </div>
                        )}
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
