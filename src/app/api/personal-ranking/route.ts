import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/utils/prisma';

export const dynamic = 'force-dynamic';

const GENDERS = ['male', 'female'] as const;
type Gender = (typeof GENDERS)[number];

interface WrestlerLite {
    id: number;
    name: string;
    showName: string | null;
}

/** Un match du bracket tel que renvoyé au client. */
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

function parseGender(value: string | null): Gender {
    return value === 'female' ? 'female' : 'male';
}

/** Mélange de Fisher-Yates (en place). */
function shuffle<T>(items: T[]): T[] {
    for (let i = items.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [items[i], items[j]] = [items[j], items[i]];
    }
    return items;
}

/** Place occupée par les perdants d'un tour, ex. « 5-8 ». */
function tierLabel(from: number, to: number): string {
    if (from === to) return from === 1 ? '1er' : `${from}e`;
    return `${from}-${to}`;
}

/* ------------------------------------------------------------------ */
/*  Génération du bracket                                              */
/* ------------------------------------------------------------------ */

/**
 * Construit un arbre à élimination directe entièrement tiré au sort.
 *
 * Avec N catcheurs, on ramène le tableau à la puissance de 2 inférieure
 * (`size`) via un tour de barrage : N - size matchs préliminaires, les autres
 * catcheurs étant exempts. Les exempts et les vainqueurs de barrage sont
 * ensuite répartis au hasard dans les `size` places du tableau principal.
 */
function buildBracket(ids: number[]) {
    const pool = shuffle([...ids]);
    const entrantsCount = pool.length;
    const rounds = Math.floor(Math.log2(entrantsCount));
    const size = 2 ** rounds;
    const playIn = entrantsCount - size; // nombre de matchs de barrage

    const playInPlayers = pool.slice(0, playIn * 2);
    const byes = pool.slice(playIn * 2);

    // Une « place » du tableau principal : soit un exempt, soit un vainqueur de barrage.
    type Seat = { wrestlerId: number } | { fromPlayIn: number };
    const seats: Seat[] = shuffle([
        ...byes.map((wrestlerId) => ({ wrestlerId })),
        ...Array.from({ length: playIn }, (_, s) => ({ fromPlayIn: s })),
    ]);

    const matches: {
        round: number;
        slot: number;
        aId: number | null;
        bId: number | null;
        isThirdPlace: boolean;
        nextSlot: number | null;
        nextSide: number | null;
    }[] = [];

    // Tour 0 : les barrages.
    for (let s = 0; s < playIn; s++) {
        const seat = seats.findIndex((e) => 'fromPlayIn' in e && e.fromPlayIn === s);
        matches.push({
            round: 0,
            slot: s,
            aId: playInPlayers[2 * s],
            bId: playInPlayers[2 * s + 1],
            isThirdPlace: false,
            nextSlot: Math.floor(seat / 2),
            nextSide: seat % 2,
        });
    }

    // Tours 1..rounds : le tableau principal.
    for (let r = 1; r <= rounds; r++) {
        const count = size / 2 ** r;
        for (let s = 0; s < count; s++) {
            const seatA = r === 1 ? seats[2 * s] : null;
            const seatB = r === 1 ? seats[2 * s + 1] : null;
            matches.push({
                round: r,
                slot: s,
                aId: seatA && 'wrestlerId' in seatA ? seatA.wrestlerId : null,
                bId: seatB && 'wrestlerId' in seatB ? seatB.wrestlerId : null,
                isThirdPlace: false,
                nextSlot: r === rounds ? null : Math.floor(s / 2),
                nextSide: r === rounds ? null : s % 2,
            });
        }
    }

    // Petite finale : seulement s'il y a des demi-finales.
    if (rounds >= 2) {
        matches.push({
            round: rounds,
            slot: 1,
            aId: null,
            bId: null,
            isThirdPlace: true,
            nextSlot: null,
            nextSide: null,
        });
    }

    return { size, rounds, entrantsCount, matches };
}

/* ------------------------------------------------------------------ */
/*  Lecture de l'état                                                  */
/* ------------------------------------------------------------------ */

async function getState(gender: Gender) {
    const tournament = await prisma.tournament.findUnique({
        where: { gender },
        include: { matches: { orderBy: [{ round: 'asc' }, { slot: 'asc' }] } },
    });

    if (!tournament) {
        // Le décompte n'a d'intérêt que sur l'écran de lancement.
        const eligible = await prisma.wrestler.count({ where: { gender, active: true } });
        return { gender, tournament: null, eligible, bracket: [], currentId: null, played: 0, total: 0, ranking: [], champion: null };
    }

    const ids = new Set<number>();
    for (const m of tournament.matches) {
        if (m.aId) ids.add(m.aId);
        if (m.bId) ids.add(m.bId);
    }
    const rows = await prisma.wrestler.findMany({
        where: { id: { in: [...ids] } },
        select: { id: true, name: true, showName: true },
    });
    const byId = new Map(rows.map((w) => [w.id, w]));
    const w = (id: number | null): WrestlerLite | null => (id ? byId.get(id) ?? null : null);

    const bracket: MatchDTO[] = tournament.matches.map((m) => ({
        id: m.id,
        round: m.round,
        slot: m.slot,
        isThirdPlace: m.isThirdPlace,
        a: w(m.aId),
        b: w(m.bId),
        winnerId: m.winnerId,
    }));

    // Ordre de jeu : tour par tour, la petite finale juste avant la finale.
    const playOrder = [...tournament.matches].sort(
        (x, y) =>
            x.round - y.round ||
            Number(y.isThirdPlace) - Number(x.isThirdPlace) ||
            x.slot - y.slot,
    );
    const current = playOrder.find((m) => !m.winnerId && m.aId != null && m.bId != null);

    const played = tournament.matches.filter((m) => m.winnerId).length;

    return {
        gender,
        tournament: {
            size: tournament.size,
            rounds: tournament.rounds,
            entrants: tournament.entrants,
            createdAt: tournament.createdAt,
        },
        eligible: tournament.entrants,
        bracket,
        currentId: current?.id ?? null,
        played,
        total: tournament.matches.length,
        ranking: buildRanking(tournament.matches, tournament.rounds, tournament.size, tournament.entrants, w),
        champion: w(tournament.matches.find((m) => m.round === tournament.rounds && !m.isThirdPlace)?.winnerId ?? null),
    };
}

/**
 * Classement déduit de l'arbre : on est classé selon le tour où l'on a été
 * éliminé. Le podium est exact grâce à la petite finale, les places suivantes
 * sont des ex aequo par tour (5-8, 9-16, …), comme dans tout tournoi à
 * élimination directe.
 */
function buildRanking(
    matches: { round: number; slot: number; isThirdPlace: boolean; aId: number | null; bId: number | null; winnerId: number | null }[],
    rounds: number,
    size: number,
    entrants: number,
    w: (id: number | null) => WrestlerLite | null,
): RankTier[] {
    const tiers: RankTier[] = [];
    const loser = (m: (typeof matches)[number]) =>
        m.winnerId ? w(m.winnerId === m.aId ? m.bId : m.aId) : null;
    const push = (label: string, list: (WrestlerLite | null)[]) => {
        const clean = list.filter((x): x is WrestlerLite => x != null);
        if (clean.length) tiers.push({ label, wrestlers: clean });
    };

    const final = matches.find((m) => m.round === rounds && !m.isThirdPlace);
    const third = matches.find((m) => m.isThirdPlace);

    if (final?.winnerId) {
        push('1er', [w(final.winnerId)]);
        push('2e', [loser(final)]);
    }
    if (third?.winnerId) {
        push('3e', [w(third.winnerId)]);
        push('4e', [loser(third)]);
    }

    // Perdants des tours intermédiaires : le tour r vaut les places 2^(rounds-r)+1 .. 2^(rounds-r+1).
    for (let r = rounds - 2; r >= 1; r--) {
        const from = 2 ** (rounds - r) + 1;
        push(
            tierLabel(from, 2 ** (rounds - r + 1)),
            matches.filter((m) => m.round === r && m.winnerId).map(loser),
        );
    }

    // Perdants du barrage : les dernières places.
    push(
        tierLabel(size + 1, entrants),
        matches.filter((m) => m.round === 0 && m.winnerId).map(loser),
    );

    return tiers;
}

/* ------------------------------------------------------------------ */
/*  Handlers                                                           */
/* ------------------------------------------------------------------ */

export async function GET(request: NextRequest) {
    try {
        const gender = parseGender(request.nextUrl.searchParams.get('gender'));
        const state = await getState(gender);
        return NextResponse.json(state, { headers: { 'Cache-Control': 'no-store' } });
    } catch (error) {
        console.error('Erreur lors de la récupération du tournoi:', error);
        return NextResponse.json({ error: 'Erreur serveur' }, { status: 500 });
    }
}

/**
 * Body `{ gender, action: 'start' }` : tire un nouveau tableau au sort.
 * Body `{ gender, matchId, winnerId }` : valide un match et propage le vainqueur.
 */
export async function POST(request: NextRequest) {
    try {
        const body = await request.json();
        const gender = parseGender(body?.gender);

        if (body?.action === 'start') {
            const roster = await prisma.wrestler.findMany({
                where: { gender, active: true },
                select: { id: true },
            });
            if (roster.length < 2) {
                return NextResponse.json({ error: 'Pas assez de catcheurs' }, { status: 400 });
            }

            const { size, rounds, entrantsCount, matches } = buildBracket(roster.map((r) => r.id));

            await prisma.tournament.deleteMany({ where: { gender } });
            await prisma.tournament.create({
                data: {
                    gender,
                    size,
                    rounds,
                    entrants: entrantsCount,
                    matches: { createMany: { data: matches } },
                },
            });

            return NextResponse.json(await getState(gender), {
                headers: { 'Cache-Control': 'no-store' },
            });
        }

        const matchId = Number(body?.matchId);
        const winnerId = Number(body?.winnerId);
        if (!Number.isInteger(matchId) || !Number.isInteger(winnerId)) {
            return NextResponse.json({ error: 'Match invalide' }, { status: 400 });
        }

        const match = await prisma.tournamentMatch.findUnique({
            where: { id: matchId },
            include: { tournament: true },
        });
        if (!match) {
            return NextResponse.json({ error: 'Match introuvable' }, { status: 404 });
        }
        if (match.winnerId) {
            return NextResponse.json({ error: 'Match déjà joué' }, { status: 409 });
        }
        if (winnerId !== match.aId && winnerId !== match.bId) {
            return NextResponse.json({ error: 'Vainqueur invalide' }, { status: 400 });
        }

        const loserId = winnerId === match.aId ? match.bId : match.aId;
        const { tournamentId, round, slot, nextSlot, nextSide } = match;
        const writes = [
            prisma.tournamentMatch.update({ where: { id: matchId }, data: { winnerId } }),
        ];

        // Le vainqueur monte d'un tour.
        if (nextSlot != null && nextSide != null) {
            writes.push(
                prisma.tournamentMatch.update({
                    where: { tournamentId_round_slot: { tournamentId, round: round + 1, slot: nextSlot } },
                    data: nextSide === 0 ? { aId: winnerId } : { bId: winnerId },
                }),
            );
        }

        // Le perdant d'une demi-finale bascule en petite finale.
        const isSemi = match.tournament.rounds >= 2 && round === match.tournament.rounds - 1;
        if (isSemi && loserId) {
            writes.push(
                prisma.tournamentMatch.update({
                    where: {
                        tournamentId_round_slot: { tournamentId, round: match.tournament.rounds, slot: 1 },
                    },
                    data: slot === 0 ? { aId: loserId } : { bId: loserId },
                }),
            );
        }

        await prisma.$transaction(writes);

        return NextResponse.json(
            { ...(await getState(match.tournament.gender as Gender)), lastWinnerId: winnerId },
            { headers: { 'Cache-Control': 'no-store' } },
        );
    } catch (error) {
        console.error('Erreur lors de l’enregistrement du match:', error);
        return NextResponse.json({ error: 'Erreur serveur' }, { status: 500 });
    }
}

/** Annule le tournoi en cours pour un genre donné. */
export async function DELETE(request: NextRequest) {
    try {
        const gender = parseGender(request.nextUrl.searchParams.get('gender'));
        await prisma.tournament.deleteMany({ where: { gender } });
        return NextResponse.json(await getState(gender), {
            headers: { 'Cache-Control': 'no-store' },
        });
    } catch (error) {
        console.error('Erreur lors de la réinitialisation du tournoi:', error);
        return NextResponse.json({ error: 'Erreur serveur' }, { status: 500 });
    }
}
