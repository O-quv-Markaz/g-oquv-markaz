-- CreateTable
CREATE TABLE "GameCategory" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "builtIn" BOOLEAN NOT NULL DEFAULT false,
    "order" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "GameCategory_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "GameQuestion" (
    "id" TEXT NOT NULL,
    "categoryId" TEXT NOT NULL,
    "level" TEXT NOT NULL,
    "difficulty" INTEGER NOT NULL DEFAULT 1,
    "points" INTEGER NOT NULL DEFAULT 100,
    "text" TEXT NOT NULL,
    "answer" TEXT NOT NULL,
    "kind" TEXT NOT NULL DEFAULT 'MANUAL',
    "bookId" TEXT,
    "unit" INTEGER,
    "sourceKey" TEXT,
    "createdById" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "GameQuestion_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "GameCompetition" (
    "id" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "date" TIMESTAMP(3) NOT NULL,
    "description" TEXT NOT NULL DEFAULT '',
    "level" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'DRAFT',
    "createdById" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "finishedAt" TIMESTAMP(3),

    CONSTRAINT "GameCompetition_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "GameTeam" (
    "id" TEXT NOT NULL,
    "competitionId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "color" TEXT NOT NULL DEFAULT '#6c5ce7',
    "startScore" INTEGER NOT NULL DEFAULT 0,
    "order" INTEGER NOT NULL DEFAULT 0,
    "sourceGroupId" TEXT,
    "finalScore" INTEGER,
    "finalRank" INTEGER,
    "isWinner" BOOLEAN NOT NULL DEFAULT false,

    CONSTRAINT "GameTeam_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "GameTeamMember" (
    "id" TEXT NOT NULL,
    "competitionId" TEXT NOT NULL,
    "teamId" TEXT NOT NULL,
    "studentId" TEXT NOT NULL,

    CONSTRAINT "GameTeamMember_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "GameMatch" (
    "id" TEXT NOT NULL,
    "competitionId" TEXT NOT NULL,
    "type" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'PENDING',
    "config" TEXT NOT NULL DEFAULT '{}',
    "state" TEXT NOT NULL DEFAULT '{}',
    "order" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "finishedAt" TIMESTAMP(3),

    CONSTRAINT "GameMatch_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "GameMatchResult" (
    "id" TEXT NOT NULL,
    "matchId" TEXT NOT NULL,
    "teamId" TEXT NOT NULL,
    "score" INTEGER NOT NULL,
    "rank" INTEGER NOT NULL,
    "isWinner" BOOLEAN NOT NULL DEFAULT false,

    CONSTRAINT "GameMatchResult_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "GamePrize" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "active" BOOLEAN NOT NULL DEFAULT true,

    CONSTRAINT "GamePrize_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "GamePrizeAward" (
    "id" TEXT NOT NULL,
    "competitionId" TEXT NOT NULL,
    "prizeName" TEXT NOT NULL,
    "teamId" TEXT,
    "studentId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "GamePrizeAward_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "GameCategory_name_key" ON "GameCategory"("name");

-- CreateIndex
CREATE UNIQUE INDEX "GameQuestion_sourceKey_key" ON "GameQuestion"("sourceKey");

-- CreateIndex
CREATE INDEX "GameQuestion_categoryId_level_idx" ON "GameQuestion"("categoryId", "level");

-- CreateIndex
CREATE INDEX "GameCompetition_status_date_idx" ON "GameCompetition"("status", "date");

-- CreateIndex
CREATE INDEX "GameTeamMember_studentId_idx" ON "GameTeamMember"("studentId");

-- CreateIndex
CREATE UNIQUE INDEX "GameTeamMember_competitionId_studentId_key" ON "GameTeamMember"("competitionId", "studentId");

-- CreateIndex
CREATE UNIQUE INDEX "GameMatchResult_matchId_teamId_key" ON "GameMatchResult"("matchId", "teamId");

-- CreateIndex
CREATE UNIQUE INDEX "GamePrize_name_key" ON "GamePrize"("name");

-- AddForeignKey
ALTER TABLE "GameQuestion" ADD CONSTRAINT "GameQuestion_categoryId_fkey" FOREIGN KEY ("categoryId") REFERENCES "GameCategory"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "GameQuestion" ADD CONSTRAINT "GameQuestion_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "GameCompetition" ADD CONSTRAINT "GameCompetition_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "GameTeam" ADD CONSTRAINT "GameTeam_competitionId_fkey" FOREIGN KEY ("competitionId") REFERENCES "GameCompetition"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "GameTeamMember" ADD CONSTRAINT "GameTeamMember_competitionId_fkey" FOREIGN KEY ("competitionId") REFERENCES "GameCompetition"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "GameTeamMember" ADD CONSTRAINT "GameTeamMember_teamId_fkey" FOREIGN KEY ("teamId") REFERENCES "GameTeam"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "GameTeamMember" ADD CONSTRAINT "GameTeamMember_studentId_fkey" FOREIGN KEY ("studentId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "GameMatch" ADD CONSTRAINT "GameMatch_competitionId_fkey" FOREIGN KEY ("competitionId") REFERENCES "GameCompetition"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "GameMatchResult" ADD CONSTRAINT "GameMatchResult_matchId_fkey" FOREIGN KEY ("matchId") REFERENCES "GameMatch"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "GameMatchResult" ADD CONSTRAINT "GameMatchResult_teamId_fkey" FOREIGN KEY ("teamId") REFERENCES "GameTeam"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "GamePrizeAward" ADD CONSTRAINT "GamePrizeAward_competitionId_fkey" FOREIGN KEY ("competitionId") REFERENCES "GameCompetition"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "GamePrizeAward" ADD CONSTRAINT "GamePrizeAward_teamId_fkey" FOREIGN KEY ("teamId") REFERENCES "GameTeam"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "GamePrizeAward" ADD CONSTRAINT "GamePrizeAward_studentId_fkey" FOREIGN KEY ("studentId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;


-- Built-in English categories (the admin can add more)
INSERT INTO "GameCategory" ("id","name","builtIn","order") VALUES
 ('gcat_vocabulary','Vocabulary',true,1),('gcat_grammar','Grammar',true,2),('gcat_spelling','Spelling',true,3),
 ('gcat_translation','Translation',true,4),('gcat_idioms','Idioms',true,5),('gcat_speaking','Speaking',true,6),
 ('gcat_reading','Reading',true,7),('gcat_listening','Listening',true,8),('gcat_daily','Daily English',true,9),
 ('gcat_picture','Picture Questions',true,10);
