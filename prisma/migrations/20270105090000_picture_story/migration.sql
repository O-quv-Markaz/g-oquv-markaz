-- CreateTable
CREATE TABLE "PictureBook" (
    "id" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "originalName" TEXT NOT NULL,
    "pages" INTEGER NOT NULL,
    "sizeBytes" INTEGER NOT NULL,
    "createdById" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "PictureBook_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "BookSection" (
    "id" TEXT NOT NULL,
    "bookId" TEXT NOT NULL,
    "unit" INTEGER NOT NULL,
    "wordList" TEXT NOT NULL,
    "storyText" TEXT NOT NULL,
    "warnings" TEXT NOT NULL DEFAULT '',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "BookSection_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "BookWord" (
    "id" TEXT NOT NULL,
    "sectionId" TEXT NOT NULL,
    "word" TEXT NOT NULL,
    "phonetic" TEXT NOT NULL DEFAULT '',
    "pos" TEXT NOT NULL DEFAULT '',
    "order" INTEGER NOT NULL,

    CONSTRAINT "BookWord_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PictureExercise" (
    "id" TEXT NOT NULL,
    "sectionId" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'SELECTING',
    "character" TEXT NOT NULL DEFAULT '',
    "report" TEXT NOT NULL DEFAULT '{}',
    "error" TEXT NOT NULL DEFAULT '',
    "createdById" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "publishedAt" TIMESTAMP(3),

    CONSTRAINT "PictureExercise_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PictureExerciseGroup" (
    "id" TEXT NOT NULL,
    "exerciseId" TEXT NOT NULL,
    "groupId" TEXT NOT NULL,

    CONSTRAINT "PictureExerciseGroup_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PictureItem" (
    "id" TEXT NOT NULL,
    "exerciseId" TEXT NOT NULL,
    "order" INTEGER NOT NULL,
    "sentence" TEXT NOT NULL,
    "marks" TEXT NOT NULL DEFAULT '[]',
    "selected" BOOLEAN NOT NULL DEFAULT true,
    "question" TEXT NOT NULL DEFAULT '',

    CONSTRAINT "PictureItem_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PictureOption" (
    "id" TEXT NOT NULL,
    "itemId" TEXT NOT NULL,
    "order" INTEGER NOT NULL,
    "kind" TEXT NOT NULL,
    "isCorrect" BOOLEAN NOT NULL DEFAULT false,
    "text" TEXT NOT NULL,
    "imagePrompt" TEXT NOT NULL,
    "note" TEXT NOT NULL DEFAULT '',
    "imageKey" TEXT,
    "imageStatus" TEXT NOT NULL DEFAULT 'PENDING',
    "imageError" TEXT NOT NULL DEFAULT '',
    "imageVersion" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "PictureOption_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PictureAttempt" (
    "id" TEXT NOT NULL,
    "exerciseId" TEXT NOT NULL,
    "studentId" TEXT NOT NULL,
    "startedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "finishedAt" TIMESTAMP(3),
    "score" INTEGER,
    "total" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "PictureAttempt_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PictureAnswer" (
    "id" TEXT NOT NULL,
    "attemptId" TEXT NOT NULL,
    "itemId" TEXT NOT NULL,
    "optionId" TEXT NOT NULL,
    "correct" BOOLEAN NOT NULL,
    "answeredAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "PictureAnswer_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "BookSection_bookId_unit_key" ON "BookSection"("bookId", "unit");

-- CreateIndex
CREATE INDEX "BookWord_sectionId_idx" ON "BookWord"("sectionId");

-- CreateIndex
CREATE INDEX "PictureExercise_status_idx" ON "PictureExercise"("status");

-- CreateIndex
CREATE INDEX "PictureExercise_sectionId_idx" ON "PictureExercise"("sectionId");

-- CreateIndex
CREATE INDEX "PictureExerciseGroup_groupId_idx" ON "PictureExerciseGroup"("groupId");

-- CreateIndex
CREATE UNIQUE INDEX "PictureExerciseGroup_exerciseId_groupId_key" ON "PictureExerciseGroup"("exerciseId", "groupId");

-- CreateIndex
CREATE INDEX "PictureItem_exerciseId_order_idx" ON "PictureItem"("exerciseId", "order");

-- CreateIndex
CREATE INDEX "PictureOption_itemId_order_idx" ON "PictureOption"("itemId", "order");

-- CreateIndex
CREATE INDEX "PictureAttempt_exerciseId_studentId_idx" ON "PictureAttempt"("exerciseId", "studentId");

-- CreateIndex
CREATE UNIQUE INDEX "PictureAnswer_attemptId_itemId_key" ON "PictureAnswer"("attemptId", "itemId");

-- AddForeignKey
ALTER TABLE "PictureBook" ADD CONSTRAINT "PictureBook_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "BookSection" ADD CONSTRAINT "BookSection_bookId_fkey" FOREIGN KEY ("bookId") REFERENCES "PictureBook"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "BookWord" ADD CONSTRAINT "BookWord_sectionId_fkey" FOREIGN KEY ("sectionId") REFERENCES "BookSection"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PictureExercise" ADD CONSTRAINT "PictureExercise_sectionId_fkey" FOREIGN KEY ("sectionId") REFERENCES "BookSection"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PictureExercise" ADD CONSTRAINT "PictureExercise_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PictureExerciseGroup" ADD CONSTRAINT "PictureExerciseGroup_exerciseId_fkey" FOREIGN KEY ("exerciseId") REFERENCES "PictureExercise"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PictureExerciseGroup" ADD CONSTRAINT "PictureExerciseGroup_groupId_fkey" FOREIGN KEY ("groupId") REFERENCES "Group"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PictureItem" ADD CONSTRAINT "PictureItem_exerciseId_fkey" FOREIGN KEY ("exerciseId") REFERENCES "PictureExercise"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PictureOption" ADD CONSTRAINT "PictureOption_itemId_fkey" FOREIGN KEY ("itemId") REFERENCES "PictureItem"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PictureAttempt" ADD CONSTRAINT "PictureAttempt_exerciseId_fkey" FOREIGN KEY ("exerciseId") REFERENCES "PictureExercise"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PictureAttempt" ADD CONSTRAINT "PictureAttempt_studentId_fkey" FOREIGN KEY ("studentId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PictureAnswer" ADD CONSTRAINT "PictureAnswer_attemptId_fkey" FOREIGN KEY ("attemptId") REFERENCES "PictureAttempt"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PictureAnswer" ADD CONSTRAINT "PictureAnswer_itemId_fkey" FOREIGN KEY ("itemId") REFERENCES "PictureItem"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PictureAnswer" ADD CONSTRAINT "PictureAnswer_optionId_fkey" FOREIGN KEY ("optionId") REFERENCES "PictureOption"("id") ON DELETE CASCADE ON UPDATE CASCADE;

