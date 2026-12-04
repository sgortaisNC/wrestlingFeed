-- CreateTable
CREATE TABLE "Feud" (
    "id" SERIAL NOT NULL,
    "label" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Feud_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "FeudMember" (
    "feudId" INTEGER NOT NULL,
    "wrestlerId" INTEGER NOT NULL,

    CONSTRAINT "FeudMember_pkey" PRIMARY KEY ("feudId","wrestlerId")
);

-- CreateTable
CREATE TABLE "FeudNode" (
    "wrestlerId" INTEGER NOT NULL,
    "x" DOUBLE PRECISION NOT NULL,
    "y" DOUBLE PRECISION NOT NULL,

    CONSTRAINT "FeudNode_pkey" PRIMARY KEY ("wrestlerId")
);

-- AddForeignKey
ALTER TABLE "FeudMember" ADD CONSTRAINT "FeudMember_feudId_fkey" FOREIGN KEY ("feudId") REFERENCES "Feud"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FeudMember" ADD CONSTRAINT "FeudMember_wrestlerId_fkey" FOREIGN KEY ("wrestlerId") REFERENCES "Wrestler"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FeudNode" ADD CONSTRAINT "FeudNode_wrestlerId_fkey" FOREIGN KEY ("wrestlerId") REFERENCES "Wrestler"("id") ON DELETE CASCADE ON UPDATE CASCADE;

