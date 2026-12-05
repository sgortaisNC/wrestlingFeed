import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/utils/prisma';

export const dynamic = 'force-dynamic';

const NO_STORE = { 'Cache-Control': 'no-store' };
const LABEL_MAX = 60;

async function getState() {
    const [wrestlers, nodes, feuds, teams] = await Promise.all([
        prisma.wrestler.findMany({
            select: { id: true, name: true, showName: true, gender: true, active: true, photo: true },
            orderBy: { name: 'asc' },
        }),
        prisma.feudNode.findMany(),
        prisma.feud.findMany({
            include: { members: { select: { wrestlerId: true } } },
            orderBy: { createdAt: 'asc' },
        }),
        prisma.team.findMany({ include: { members: { select: { wrestlerId: true } } } }),
    ]);

    return {
        wrestlers,
        nodes,
        feuds: feuds.map((f) => ({
            id: f.id,
            label: f.label,
            showName: f.showName,
            isTitle: f.isTitle,
            x: f.x,
            y: f.y,
            members: f.members.map((m) => m.wrestlerId),
        })),
        teams: teams.map((t) => ({ id: t.id, name: t.name, members: t.members.map((m) => m.wrestlerId) })),
    };
}

function json(data: unknown, status = 200) {
    return NextResponse.json(data, { status, headers: NO_STORE });
}

/** Supprime les feuds ordinaires qui n'ont plus au moins deux membres (les ceintures restent). */
async function pruneFeuds() {
    const feuds = await prisma.feud.findMany({
        where: { isTitle: false },
        select: { id: true, _count: { select: { members: true } } },
    });
    const ids = feuds.filter((f) => f._count.members < 2).map((f) => f.id);
    if (ids.length) await prisma.feud.deleteMany({ where: { id: { in: ids } } });
}

/** Dissout les équipes réduites à moins de deux membres. */
async function pruneTeams() {
    const teams = await prisma.team.findMany({ select: { id: true, _count: { select: { members: true } } } });
    const ids = teams.filter((t) => t._count.members < 2).map((t) => t.id);
    if (ids.length) await prisma.team.deleteMany({ where: { id: { in: ids } } });
}

function toInt(value: unknown): number | null {
    const n = Number(value);
    return Number.isInteger(n) ? n : null;
}

function toIds(value: unknown): number[] {
    return Array.isArray(value) ? value.map(toInt).filter((n): n is number => n != null) : [];
}

export async function GET() {
    try {
        return json(await getState());
    } catch (error) {
        console.error('Erreur lors de la récupération des feuds:', error);
        return json({ error: 'Erreur serveur' }, 500);
    }
}

/**
 * Body selon `action` :
 * - `place`    { nodes: [{ wrestlerId, x, y }] }      : pose / déplace des catcheurs sur leur map
 * - `unplace`  { wrestlerId }                         : retire le catcheur de la map, de ses feuds et de son équipe
 * - `link`     { sourceIds, targetId?, feudId? }      : ajoute `sourceIds` au feud `feudId`, sinon au feud
 *                                                      le plus récent de `targetId`, sinon crée un feud
 * - `label`    { feudId, label }                      : renomme un feud ordinaire (vide = sans libellé)
 * - `leave`    { feudId, wrestlerId }                 : retire un membre (un feud ordinaire disparaît sous 2 membres)
 * - `moveFeud` { feudId, x, y }                       : déplace le nœud d'une ceinture
 * - `team`     { sourceId, targetId }                 : forme une équipe, ou y ajoute celui des deux qui n'en a pas
 * - `leaveTeam`{ wrestlerId }                         : retire un catcheur de son équipe (dissoute sous 2 membres)
 * - `teamName` { teamId, name }                       : renomme une équipe (vide = sans nom)
 */
export async function POST(request: NextRequest) {
    try {
        const body = await request.json();

        switch (body?.action) {
            case 'place': {
                const nodes = Array.isArray(body.nodes) ? body.nodes : [];
                const valid = nodes
                    .map((n: { wrestlerId: unknown; x: unknown; y: unknown }) => ({
                        wrestlerId: toInt(n?.wrestlerId),
                        x: Number(n?.x),
                        y: Number(n?.y),
                    }))
                    .filter(
                        (n: { wrestlerId: number | null; x: number; y: number }) =>
                            n.wrestlerId != null && Number.isFinite(n.x) && Number.isFinite(n.y),
                    );
                if (!valid.length || valid.length !== nodes.length) {
                    return json({ error: 'Position invalide' }, 400);
                }
                await prisma.$transaction(
                    valid.map(({ wrestlerId, x, y }: { wrestlerId: number; x: number; y: number }) =>
                        prisma.feudNode.upsert({
                            where: { wrestlerId },
                            create: { wrestlerId, x, y },
                            update: { x, y },
                        }),
                    ),
                );
                return json({ ok: true });
            }

            case 'unplace': {
                const wrestlerId = toInt(body.wrestlerId);
                if (wrestlerId == null) return json({ error: 'Catcheur invalide' }, 400);
                await prisma.$transaction([
                    prisma.feudMember.deleteMany({ where: { wrestlerId } }),
                    prisma.feudNode.deleteMany({ where: { wrestlerId } }),
                    prisma.teamMember.deleteMany({ where: { wrestlerId } }),
                ]);
                await pruneFeuds();
                await pruneTeams();
                return json(await getState());
            }

            case 'link': {
                const sourceIds = toIds(body.sourceIds);
                const targetId = toInt(body.targetId);
                let feudId = toInt(body.feudId);
                if (!sourceIds.length || (targetId == null && feudId == null) || sourceIds.includes(targetId!)) {
                    return json({ error: 'Lien invalide' }, 400);
                }

                if (feudId == null && targetId != null) {
                    const latest = await prisma.feud.findFirst({
                        where: { members: { some: { wrestlerId: targetId } } },
                        orderBy: { createdAt: 'desc' },
                    });
                    if (latest) {
                        feudId = latest.id;
                    } else {
                        const target = await prisma.wrestler.findUnique({
                            where: { id: targetId },
                            select: { showName: true },
                        });
                        await prisma.feud.create({
                            data: {
                                showName: target?.showName ?? null,
                                members: {
                                    create: [targetId, ...sourceIds].map((wrestlerId) => ({ wrestlerId })),
                                },
                            },
                        });
                        return json(await getState());
                    }
                }

                await prisma.feudMember.createMany({
                    data: sourceIds.map((wrestlerId) => ({ feudId: feudId!, wrestlerId })),
                    skipDuplicates: true,
                });
                return json(await getState());
            }

            case 'label': {
                const feudId = toInt(body.feudId);
                if (feudId == null) return json({ error: 'Feud invalide' }, 400);
                const label = String(body.label ?? '').trim().slice(0, LABEL_MAX);
                await prisma.feud.updateMany({
                    where: { id: feudId, isTitle: false },
                    data: { label: label || null },
                });
                return json(await getState());
            }

            case 'leave': {
                const feudId = toInt(body.feudId);
                const wrestlerId = toInt(body.wrestlerId);
                if (feudId == null || wrestlerId == null) return json({ error: 'Membre invalide' }, 400);
                await prisma.feudMember.deleteMany({ where: { feudId, wrestlerId } });
                await pruneFeuds();
                return json(await getState());
            }

            case 'moveFeud': {
                const feudId = toInt(body.feudId);
                const x = Number(body.x);
                const y = Number(body.y);
                if (feudId == null || !Number.isFinite(x) || !Number.isFinite(y)) {
                    return json({ error: 'Position invalide' }, 400);
                }
                await prisma.feud.updateMany({ where: { id: feudId, isTitle: true }, data: { x, y } });
                return json({ ok: true });
            }

            case 'team': {
                const sourceId = toInt(body.sourceId);
                const targetId = toInt(body.targetId);
                if (sourceId == null || targetId == null || sourceId === targetId) {
                    return json({ error: 'Équipe invalide' }, 400);
                }
                const [source, target] = await Promise.all([
                    prisma.teamMember.findUnique({ where: { wrestlerId: sourceId } }),
                    prisma.teamMember.findUnique({ where: { wrestlerId: targetId } }),
                ]);
                if (source && target) {
                    if (source.teamId === target.teamId) return json(await getState());
                    return json({ error: 'Déjà en équipe' }, 409);
                }
                if (source || target) {
                    // Celui qui n'a pas d'équipe rejoint celle de l'autre.
                    await prisma.teamMember.create({
                        data: source
                            ? { teamId: source.teamId, wrestlerId: targetId }
                            : { teamId: target!.teamId, wrestlerId: sourceId },
                    });
                } else {
                    await prisma.team.create({
                        data: { members: { create: [{ wrestlerId: targetId }, { wrestlerId: sourceId }] } },
                    });
                }
                return json(await getState());
            }

            case 'leaveTeam': {
                const wrestlerId = toInt(body.wrestlerId);
                if (wrestlerId == null) return json({ error: 'Catcheur invalide' }, 400);
                await prisma.teamMember.deleteMany({ where: { wrestlerId } });
                await pruneTeams();
                return json(await getState());
            }

            case 'teamName': {
                const teamId = toInt(body.teamId);
                if (teamId == null) return json({ error: 'Équipe invalide' }, 400);
                const name = String(body.name ?? '').trim().slice(0, LABEL_MAX);
                await prisma.team.update({ where: { id: teamId }, data: { name: name || null } });
                return json(await getState());
            }

            default:
                return json({ error: 'Action inconnue' }, 400);
        }
    } catch (error) {
        console.error('Erreur lors de la mise à jour des feuds:', error);
        return json({ error: 'Erreur serveur' }, 500);
    }
}

/**
 * `?id=`   : supprime un feud ordinaire (les ceintures ne se suppriment pas).
 * `?team=` : dissout une équipe. Les catcheurs restent sur la map.
 */
export async function DELETE(request: NextRequest) {
    try {
        const params = request.nextUrl.searchParams;
        const teamId = toInt(params.get('team'));
        if (params.has('team')) {
            if (teamId == null) return json({ error: 'Équipe invalide' }, 400);
            await prisma.team.deleteMany({ where: { id: teamId } });
            return json(await getState());
        }
        const id = toInt(params.get('id'));
        if (id == null) return json({ error: 'Feud invalide' }, 400);
        await prisma.feud.deleteMany({ where: { id, isTitle: false } });
        return json(await getState());
    } catch (error) {
        console.error('Erreur lors de la suppression:', error);
        return json({ error: 'Erreur serveur' }, 500);
    }
}
