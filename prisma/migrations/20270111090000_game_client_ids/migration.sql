-- AlterTable
ALTER TABLE "GameCompetition" ADD COLUMN     "clientId" TEXT;

-- AlterTable
ALTER TABLE "GameMatch" ADD COLUMN     "clientId" TEXT;

-- AlterTable
ALTER TABLE "GamePrizeAward" ADD COLUMN     "clientId" TEXT;

-- AlterTable
ALTER TABLE "GameQuestion" ADD COLUMN     "clientId" TEXT;

-- AlterTable
ALTER TABLE "GameTeam" ADD COLUMN     "clientId" TEXT;

-- CreateIndex
CREATE UNIQUE INDEX "GameCompetition_clientId_key" ON "GameCompetition"("clientId");

-- CreateIndex
CREATE UNIQUE INDEX "GameMatch_clientId_key" ON "GameMatch"("clientId");

-- CreateIndex
CREATE UNIQUE INDEX "GamePrizeAward_clientId_key" ON "GamePrizeAward"("clientId");

-- CreateIndex
CREATE UNIQUE INDEX "GameQuestion_clientId_key" ON "GameQuestion"("clientId");

-- CreateIndex
CREATE UNIQUE INDEX "GameTeam_clientId_key" ON "GameTeam"("clientId");

