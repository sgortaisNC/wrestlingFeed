"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import css from "./PersonalRanking.module.scss";

interface WrestlerLite {
    id: number;
    name: string;
    showName: string | null;
}

interface MatchDTO {
    id: number;
    round: number;
    slot: number;
    isThirdPlace: boolean;
    a: WrestlerLite | null;
    b: WrestlerLite | null;
    winnerId: number | null;
}

interface RankTier {
    label: string;
    wrestlers: WrestlerLite[];
}

interface TournamentState {
    gender: "male" | "female";
    tournament: { size: number; rounds: number; entrants: number; createdAt: string } | null;
    eligible: number;
    bracket: MatchDTO[];
    currentId: number | null;
    played: number;
    total: number;
    ranking: RankTier[];
    champion: WrestlerLite | null;
}

const SHOW_COLORS: Record<string, string> = {
    Raw: "#e53935",
    SmackDown: "#1565c0",
    NXT: "#6a1b9a",
};

const MEDALS: Record<string, string> = { "1er": "🥇", "2e": "🥈", "3e": "🥉" };

/** Nom du tour, compté depuis la finale (ex. 4 matchs restants → « Quarts de finale »). */
function roundLabel(round: number, rounds: number, isThirdPlace: boolean): string {
    if (isThirdPlace) return "Petite finale";
    if (round === 0) return "Barrages";
    const remaining = 2 ** (rounds - round + 1);
    if (remaining === 2) return "Finale";
    if (remaining === 4) return "Demi-finales";
    if (remaining === 8) return "Quarts de finale";
    return `Tableau des ${remaining}`;
}

export default function PersonalRankingPage() {
    const [gender, setGender] = useState<"male" | "female">("male");
    const [state, setState] = useState<TournamentState | null>(null);
    const [loading, setLoading] = useState(true);
    const [busy, setBusy] = useState(false);
    const [chosenId, setChosenId] = useState<number | null>(null);
    const [error, setError] = useState(false);
    const currentRef = useRef<HTMLDivElement | null>(null);
    const scrollRef = useRef<HTMLDivElement | null>(null);

    const fetchState = useCallback(async (g: "male" | "female") => {
        try {
            const res = await fetch(`/api/personal-ranking?gender=${g}`, { cache: "no-store" });
            if (!res.ok) throw new Error(`HTTP ${res.status}`);
            setState(await res.json());
        } catch (err) {
            console.error("Erreur chargement du tournoi:", err);
            setError(true);
        } finally {
            setLoading(false);
        }
    }, []);

    useEffect(() => {
        setLoading(true);
        fetchState(gender);
    }, [gender, fetchState]);

    const currentMatch = useMemo(
        () => state?.bracket.find((m) => m.id === state.currentId) ?? null,
        [state],
    );

    // Centre le match en cours dans l'arbre — en scrollant le conteneur seul,
    // pour ne pas faire sauter toute la page à chaque match.
    useEffect(() => {
        const box = scrollRef.current;
        const el = currentRef.current;
        if (!box || !el) return;
        box.scrollTo({
            top: el.offsetTop - box.clientHeight / 2 + el.clientHeight / 2,
            left: el.offsetLeft - box.clientWidth / 2 + el.clientWidth / 2,
            behavior: "smooth",
        });
    }, [state?.currentId]);

    const handleStart = async () => {
        if (busy) return;
        if (state?.tournament && !confirm("Relancer un nouveau tirage ? Le tableau en cours sera perdu.")) return;
        setBusy(true);
        setError(false);
        try {
            const res = await fetch("/api/personal-ranking", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ gender, action: "start" }),
            });
            if (!res.ok) throw new Error(`HTTP ${res.status}`);
            setState(await res.json());
        } catch (err) {
            console.error("Erreur lancement du tournoi:", err);
            setError(true);
        } finally {
            setBusy(false);
        }
    };

    const handleChoice = async (match: MatchDTO, winner: WrestlerLite) => {
        if (busy || match.winnerId) return;
        setBusy(true);
        setError(false);
        setChosenId(winner.id);
        try {
            const res = await fetch("/api/personal-ranking", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ gender, matchId: match.id, winnerId: winner.id }),
            });
            if (!res.ok) throw new Error(`HTTP ${res.status}`);
            // Petit délai pour laisser respirer l'animation du choix.
            await new Promise((r) => setTimeout(r, 220));
            setState(await res.json());
        } catch (err) {
            console.error("Erreur enregistrement du match:", err);
            setError(true);
        } finally {
            setChosenId(null);
            setBusy(false);
        }
    };

    // Raccourcis clavier : ← pour le catcheur du haut, → pour celui du bas.
    useEffect(() => {
        const onKey = (e: KeyboardEvent) => {
            if (!currentMatch?.a || !currentMatch.b || busy) return;
            if (e.key === "ArrowLeft") handleChoice(currentMatch, currentMatch.a);
            if (e.key === "ArrowRight") handleChoice(currentMatch, currentMatch.b);
        };
        window.addEventListener("keydown", onKey);
        return () => window.removeEventListener("keydown", onKey);
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [currentMatch, busy]);

    if (loading) {
        return (
            <div className={css.container}>
                <div className={css.loading}>Chargement...</div>
            </div>
        );
    }

    const showBadge = (w: WrestlerLite) => {
        if (!w.showName) return null;
        const color = SHOW_COLORS[w.showName];
        return (
            <span
                className={css.showBadge}
                style={{ background: color ? `${color}33` : undefined, borderColor: color ?? undefined }}
            >
                {w.showName}
            </span>
        );
    };

    const renderDuelCard = (match: MatchDTO, w: WrestlerLite) => {
        const isChosen = chosenId === w.id;
        const isDimmed = chosenId !== null && chosenId !== w.id;
        return (
            <button
                type="button"
                className={`${css.duelCard} ${isChosen ? css.chosen : ""} ${isDimmed ? css.dimmed : ""}`}
                onClick={() => handleChoice(match, w)}
                disabled={busy}
            >
                <span className={css.duelName}>{w.name}</span>
                {showBadge(w)}
            </button>
        );
    };

    const rounds = state?.tournament?.rounds ?? 0;
    const columns = state?.tournament
        ? Array.from({ length: rounds + 1 }, (_, r) =>
              state.bracket
                  .filter((m) => m.round === r && !m.isThirdPlace)
                  .sort((x, y) => x.slot - y.slot),
          ).filter((col) => col.length > 0)
        : [];
    const thirdPlace = state?.bracket.find((m) => m.isThirdPlace) ?? null;

    return (
        <div className={css.container}>
            <header className={css.header}>
                <h1>Mon Tournoi</h1>
                <p className={css.subtitle}>
                    Un arbre à élimination directe tiré au sort. Un seul survivant : ton catcheur préféré.
                </p>
                <div className={css.genderTabs}>
                    <button
                        type="button"
                        className={gender === "male" ? css.tabActive : css.tab}
                        onClick={() => setGender("male")}
                        disabled={busy}
                    >
                        Hommes
                    </button>
                    <button
                        type="button"
                        className={gender === "female" ? css.tabActive : css.tab}
                        onClick={() => setGender("female")}
                        disabled={busy}
                    >
                        Femmes
                    </button>
                </div>
                {error && <span className={css.errorBadge}>Une erreur est survenue</span>}
            </header>

            {!state?.tournament ? (
                <div className={css.startPanel}>
                    <span className={css.emptyIcon}>🏆</span>
                    <p>Aucun tournoi en cours pour cette division.</p>
                    <p className={css.emptyHint}>
                        {state?.eligible ?? 0} catcheurs prêts à être tirés au sort.
                    </p>
                    <button type="button" className={css.startBtn} onClick={handleStart} disabled={busy}>
                        Lancer le tirage
                    </button>
                </div>
            ) : (
                <div className={css.layout}>
                    {/* Colonne gauche : le match en cours */}
                    <section className={css.duelColumn}>
                        {state.champion ? (
                            <div className={css.duel}>
                                <h2 className={css.duelTitle}>Ton préféré</h2>
                                <div className={css.champion}>
                                    <span className={css.championCrown}>👑</span>
                                    <span className={css.championName}>{state.champion.name}</span>
                                    {showBadge(state.champion)}
                                </div>
                                <div className={css.duelActions}>
                                    <button type="button" className={css.skipBtn} onClick={handleStart} disabled={busy}>
                                        Nouveau tirage
                                    </button>
                                </div>
                            </div>
                        ) : currentMatch?.a && currentMatch.b ? (
                            <div className={css.duel} key={currentMatch.id}>
                                <span className={css.roundBadge}>
                                    {roundLabel(currentMatch.round, rounds, currentMatch.isThirdPlace)}
                                </span>
                                <h2 className={css.duelTitle}>Qui passe le tour&nbsp;?</h2>
                                <div className={css.duelArena}>
                                    {renderDuelCard(currentMatch, currentMatch.a)}
                                    <span className={css.vs}>VS</span>
                                    {renderDuelCard(currentMatch, currentMatch.b)}
                                </div>
                                <div className={css.duelActions}>
                                    <span className={css.duelHint}>Astuce&nbsp;: utilise les flèches ← →</span>
                                </div>
                                <div className={css.progress}>
                                    <div
                                        className={css.progressBar}
                                        style={{ width: `${(state.played / state.total) * 100}%` }}
                                    />
                                </div>
                                <p className={css.duelCount}>
                                    Match {state.played + 1} / {state.total} · {state.tournament.entrants} engagés
                                </p>
                            </div>
                        ) : (
                            <div className={css.duel}>
                                <p className={css.emptyDuel}>Tournoi terminé.</p>
                            </div>
                        )}

                        <div className={css.rankColumn}>
                            <div className={css.rankHeader}>
                                <h2>Classement</h2>
                                <button type="button" className={css.resetBtn} onClick={handleStart} disabled={busy}>
                                    Retirer au sort
                                </button>
                            </div>
                            {state.ranking.length === 0 ? (
                                <p className={css.emptyHint}>Le classement se remplit à mesure des éliminations.</p>
                            ) : (
                                <ol className={css.list}>
                                    {state.ranking.map((tier) => (
                                        <li key={tier.label} className={css.item}>
                                            <span className={css.rank}>{MEDALS[tier.label] ?? tier.label}</span>
                                            <span className={css.tierNames}>
                                                {tier.wrestlers.map((w) => w.name).join(", ")}
                                            </span>
                                        </li>
                                    ))}
                                </ol>
                            )}
                        </div>
                    </section>

                    {/* Colonne droite : l'arbre */}
                    <section className={css.bracketColumn}>
                        <div className={css.bracketScroll} ref={scrollRef}>
                            {columns.map((col, i) => (
                                <div className={css.bracketRound} key={col[0].round}>
                                    <h3 className={css.bracketRoundTitle}>
                                        {roundLabel(col[0].round, rounds, false)}
                                    </h3>
                                    <div className={css.bracketMatches}>
                                        {col.map((m) => (
                                            <BracketMatch
                                                key={m.id}
                                                match={m}
                                                isCurrent={m.id === state.currentId}
                                                ref={m.id === state.currentId ? currentRef : undefined}
                                            />
                                        ))}
                                    </div>
                                    {i === columns.length - 1 && thirdPlace && (
                                        <>
                                            <h3 className={css.bracketRoundTitle}>Petite finale</h3>
                                            <div className={css.bracketMatches}>
                                                <BracketMatch
                                                    match={thirdPlace}
                                                    isCurrent={thirdPlace.id === state.currentId}
                                                    ref={thirdPlace.id === state.currentId ? currentRef : undefined}
                                                />
                                            </div>
                                        </>
                                    )}
                                </div>
                            ))}
                        </div>
                    </section>
                </div>
            )}
        </div>
    );
}

/** Une case de l'arbre : deux lignes, le vainqueur mis en avant. */
function BracketMatch({
    match,
    isCurrent,
    ref,
}: {
    match: MatchDTO;
    isCurrent: boolean;
    ref?: React.Ref<HTMLDivElement>;
}) {
    const line = (w: WrestlerLite | null) => (
        <span
            className={`${css.bracketSlot} ${
                w && match.winnerId === w.id ? css.bracketWinner : ""
            } ${w && match.winnerId && match.winnerId !== w.id ? css.bracketLoser : ""}`}
        >
            {w?.name ?? "—"}
        </span>
    );
    return (
        <div ref={ref} className={`${css.bracketMatch} ${isCurrent ? css.bracketCurrent : ""}`}>
            {line(match.a)}
            {line(match.b)}
        </div>
    );
}
