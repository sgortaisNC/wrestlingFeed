import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/utils/prisma';

export const dynamic = 'force-dynamic';

const NO_STORE = { 'Cache-Control': 'no-store' };
const LABEL_MAX = 60;

async function getState() {
    const [wrestlers, nodes, feuds] = await Promise.all([
        prisma.wrestler.findMany({
            select: { id: true, name: true, showName: true, gender: true, active: true, photo: true },
            orderBy: { name: 'asc' },
        }),
        prisma.feudNode.findMany(),
        prisma.feud.findMany({
            include: { members: { select: { wrestlerId: true } } },
            orderBy: { createdAt: 'asc' },
        }),
    ]);

    return {
        wrestlers,
        nodes,
        feuds: feuds.map((f) => ({
            id: f.id,
            label: f.label,
            members: f.members.map((m) => m.wrestlerId),
        })),
    };
}

function json(data: unknown, status = 200) {
    return NextResponse.json(data, { status, headers: NO_STORE });
}

/** Supprime les feuds qui n'ont plus au moins deux membres. */
async function pruneFeuds() {
    const small = await prisma.feud.findMany({
        where: { members: { none: {} } },
        select: { id: true },
    });
    const single = await prisma.feudMember.groupBy({
        by: ['feudId'],
        _count: { wrestlerId: true },
        having: { wrestlerId: { _count: { lt: 2 } } },
    });
    const ids = [...small.map((f) => f.id), ...single.map((g) => g.feudId)];
    if (ids.length) await prisma.feud.deleteMany({ where: { id: { in: ids } } });
}

function toInt(value: unknown): number | null {
    const n = Number(value);
    return Number.isInteger(n) ? n : null;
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
 * - `place`  { wrestlerId, x, y }            : pose / déplace un catcheur sur le tableau
 * - `unplace`{ wrestlerId }                  : retire le catcheur du tableau et de ses feuds
 * - `link`   { sourceId, targetId?, feudId? }: ajoute `sourceId` au feud `feudId`, sinon au
 *                                              feud le plus récent de `targetId`, sinon crée
 *                                              un feud avec les deux
 * - `label`  { feudId, label }               : renomme un feud (vide = sans libellé)
 * - `leave`  { feudId, wrestlerId }          : retire un membre (le feud disparaît sous 2 membres)
 */
export async function POST(request: NextRequest) {
    try {
        const body = await request.json();

        switch (body?.action) {
            case 'place': {
                const wrestlerId = toInt(body.wrestlerId);
                const x = Number(body.x);
                const y = Number(body.y);
                if (wrestlerId == null || !Number.isFinite(x) || !Number.isFinite(y)) {
                    return json({ error: 'Position invalide' }, 400);
                }
                await prisma.feudNode.upsert({
                    where: { wrestlerId },
                    create: { wrestlerId, x, y },
                    update: { x, y },
                });
                return json({ ok: true });
            }

            case 'unplace': {
                const wrestlerId = toInt(body.wrestlerId);
                if (wrestlerId == null) return json({ error: 'Catcheur invalide' }, 400);
                await prisma.$transaction([
                    prisma.feudMember.deleteMany({ where: { wrestlerId } }),
                    prisma.feudNode.deleteMany({ where: { wrestlerId } }),
                ]);
                await pruneFeuds();
                return json(await getState());
            }

            case 'link': {
                const sourceId = toInt(body.sourceId);
                const targetId = toInt(body.targetId);
                let feudId = toInt(body.feudId);
                if (sourceId == null || (targetId == null && feudId == null) || sourceId === targetId) {
                    return json({ error: 'Lien invalide' }, 400);
                }

                if (feudId == null && targetId != null) {
                    const shared = await prisma.feud.findFirst({
                        where: {
                            AND: [
                                { members: { some: { wrestlerId: sourceId } } },
                                { members: { some: { wrestlerId: targetId } } },
                            ],
                        },
                    });
                    if (shared) return json(await getState());

                    const latest = await prisma.feud.findFirst({
                        where: { members: { some: { wrestlerId: targetId } } },
                        orderBy: { createdAt: 'desc' },
                    });
                    if (latest) {
                        feudId = latest.id;
                    } else {
                        await prisma.feud.create({
                            data: {
                                members: { create: [{ wrestlerId: targetId }, { wrestlerId: sourceId }] },
                            },
                        });
                        return json(await getState());
                    }
                }

                await prisma.feudMember.upsert({
                    where: { feudId_wrestlerId: { feudId: feudId!, wrestlerId: sourceId } },
                    create: { feudId: feudId!, wrestlerId: sourceId },
                    update: {},
                });
                return json(await getState());
            }

            case 'label': {
                const feudId = toInt(body.feudId);
                if (feudId == null) return json({ error: 'Feud invalide' }, 400);
                const label = String(body.label ?? '').trim().slice(0, LABEL_MAX);
                await prisma.feud.update({ where: { id: feudId }, data: { label: label || null } });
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

            default:
                return json({ error: 'Action inconnue' }, 400);
        }
    } catch (error) {
        console.error('Erreur lors de la mise à jour des feuds:', error);
        return json({ error: 'Erreur serveur' }, 500);
    }
}

/** Supprime un feud entier (`?id=`). Les catcheurs restent sur le tableau. */
export async function DELETE(request: NextRequest) {
    try {
        const id = toInt(request.nextUrl.searchParams.get('id'));
        if (id == null) return json({ error: 'Feud invalide' }, 400);
        await prisma.feud.deleteMany({ where: { id } });
        return json(await getState());
    } catch (error) {
        console.error('Erreur lors de la suppression du feud:', error);
        return json({ error: 'Erreur serveur' }, 500);
    }
}
