-- AlterTable
ALTER TABLE "Feud" ADD COLUMN     "isTitle" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "showName" TEXT,
ADD COLUMN     "x" DOUBLE PRECISION,
ADD COLUMN     "y" DOUBLE PRECISION;

-- CreateTable
CREATE TABLE "Team" (
    "id" SERIAL NOT NULL,
    "name" TEXT,

    CONSTRAINT "Team_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "TeamMember" (
    "wrestlerId" INTEGER NOT NULL,
    "teamId" INTEGER NOT NULL,

    CONSTRAINT "TeamMember_pkey" PRIMARY KEY ("wrestlerId")
);

-- AddForeignKey
ALTER TABLE "TeamMember" ADD CONSTRAINT "TeamMember_wrestlerId_fkey" FOREIGN KEY ("wrestlerId") REFERENCES "Wrestler"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TeamMember" ADD CONSTRAINT "TeamMember_teamId_fkey" FOREIGN KEY ("teamId") REFERENCES "Team"("id") ON DELETE CASCADE ON UPDATE CASCADE;


-- Les feuds existants sont vidés (à la demande) avant le passage aux maps par show.
DELETE FROM "Feud";

-- Un feud permanent par ceinture de chaque show (titres relevés sur
-- thesmackdownhotel.com/roster/wwe en décembre 2026), alignés en haut de la map.
INSERT INTO "Feud" ("label", "showName", "isTitle", "x", "y") VALUES
    ('World Heavyweight Championship', 'Raw', true, 160, 70),
    ('Women''s World Championship', 'Raw', true, 480, 70),
    ('WWE Intercontinental Championship', 'Raw', true, 800, 70),
    ('WWE Women''s Intercontinental Championship', 'Raw', true, 1120, 70),
    ('World Tag Team Championship', 'Raw', true, 1440, 70),
    ('Undisputed WWE Championship', 'SmackDown', true, 160, 70),
    ('WWE Women''s Championship', 'SmackDown', true, 480, 70),
    ('WWE United States Championship', 'SmackDown', true, 800, 70),
    ('WWE Women''s United States Championship', 'SmackDown', true, 1120, 70),
    ('WWE Tag Team Championship', 'SmackDown', true, 1440, 70),
    ('WWE Women''s Tag Team Championship', 'SmackDown', true, 1760, 70),
    ('NXT Championship', 'NXT', true, 160, 70),
    ('NXT Women''s Championship', 'NXT', true, 480, 70),
    ('NXT North American Championship', 'NXT', true, 800, 70),
    ('NXT Women''s North American Championship', 'NXT', true, 1120, 70),
    ('NXT Tag Team Championship', 'NXT', true, 1440, 70);
