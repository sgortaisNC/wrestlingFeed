-- AlterTable : le classement ELO est remplacé par le tournoi à élimination directe.
ALTER TABLE "Wrestler" DROP COLUMN IF EXISTS "personalScore";
ALTER TABLE "Wrestler" DROP COLUMN IF EXISTS "personalVotes";

-- CreateTable
CREATE TABLE "Tournament" (
    "id" SERIAL NOT NULL,
    "gender" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "size" INTEGER NOT NULL,
    "rounds" INTEGER NOT NULL,
    "entrants" INTEGER NOT NULL,

    CONSTRAINT "Tournament_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "TournamentMatch" (
    "id" SERIAL NOT NULL,
    "tournamentId" INTEGER NOT NULL,
    "round" INTEGER NOT NULL,
    "slot" INTEGER NOT NULL,
    "aId" INTEGER,
    "bId" INTEGER,
    "winnerId" INTEGER,
    "isThirdPlace" BOOLEAN NOT NULL DEFAULT false,
    "nextSlot" INTEGER,
    "nextSide" INTEGER,

    CONSTRAINT "TournamentMatch_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "Tournament_gender_key" ON "Tournament"("gender");

-- CreateIndex
CREATE UNIQUE INDEX "TournamentMatch_tournamentId_round_slot_key" ON "TournamentMatch"("tournamentId", "round", "slot");

-- AddForeignKey
ALTER TABLE "TournamentMatch" ADD CONSTRAINT "TournamentMatch_tournamentId_fkey" FOREIGN KEY ("tournamentId") REFERENCES "Tournament"("id") ON DELETE CASCADE ON UPDATE CASCADE;
