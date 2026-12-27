-- CreateTable
CREATE TABLE "UserStats" (
    "userId" TEXT NOT NULL PRIMARY KEY,
    "totalXp" INTEGER NOT NULL DEFAULT 0,
    "level" INTEGER NOT NULL DEFAULT 1,
    "updatedAt" DATETIME NOT NULL,
    CONSTRAINT "UserStats_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "Notification" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "userId" TEXT NOT NULL,
    "type" TEXT NOT NULL,
    "payload" TEXT NOT NULL DEFAULT '{}',
    "readAt" DATETIME,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "Notification_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "CardState" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "userId" TEXT NOT NULL,
    "vocabularyItemId" TEXT NOT NULL,
    "box" INTEGER NOT NULL DEFAULT 1,
    "dueAt" DATETIME NOT NULL,
    "reps" INTEGER NOT NULL DEFAULT 0,
    "lapses" INTEGER NOT NULL DEFAULT 0,
    "lastReviewedAt" DATETIME,
    CONSTRAINT "CardState_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "CardState_vocabularyItemId_fkey" FOREIGN KEY ("vocabularyItemId") REFERENCES "VocabularyItem" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "ReviewLog" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "userId" TEXT NOT NULL,
    "vocabularyItemId" TEXT NOT NULL,
    "kind" TEXT NOT NULL DEFAULT 'FLASHCARD',
    "rating" TEXT NOT NULL,
    "boxBefore" INTEGER NOT NULL,
    "boxAfter" INTEGER NOT NULL,
    "dayKey" TEXT NOT NULL,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "ReviewLog_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- RedefineTables
PRAGMA defer_foreign_keys=ON;
PRAGMA foreign_keys=OFF;
CREATE TABLE "new_User" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "role" TEXT NOT NULL DEFAULT 'STUDENT',
    "phone" TEXT NOT NULL,
    "email" TEXT,
    "passwordHash" TEXT NOT NULL,
    "fullName" TEXT NOT NULL,
    "avatarUrl" TEXT,
    "coverUrl" TEXT,
    "bio" TEXT,
    "dateOfBirth" DATETIME,
    "gender" TEXT,
    "region" TEXT NOT NULL DEFAULT 'jizzakh',
    "district" TEXT NOT NULL DEFAULT 'Baxmal',
    "address" TEXT,
    "guardianPhone" TEXT,
    "interests" TEXT NOT NULL DEFAULT '[]',
    "preferredLocale" TEXT NOT NULL DEFAULT 'en',
    "preferredTheme" TEXT NOT NULL DEFAULT 'light',
    "qrToken" TEXT NOT NULL,
    "points" INTEGER NOT NULL DEFAULT 0,
    "streakDays" INTEGER NOT NULL DEFAULT 0,
    "status" TEXT NOT NULL DEFAULT 'ACTIVE',
    "mustChangePassword" BOOLEAN NOT NULL DEFAULT false,
    "nameSearch" TEXT NOT NULL DEFAULT '',
    "onboardingCompletedAt" DATETIME,
    "lastLoginAt" DATETIME,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    "leaderboardVisible" BOOLEAN NOT NULL DEFAULT true
);
INSERT INTO "new_User" ("address", "avatarUrl", "bio", "coverUrl", "createdAt", "dateOfBirth", "district", "email", "fullName", "gender", "guardianPhone", "id", "interests", "lastLoginAt", "mustChangePassword", "nameSearch", "onboardingCompletedAt", "passwordHash", "phone", "points", "preferredLocale", "preferredTheme", "qrToken", "region", "role", "status", "streakDays", "updatedAt") SELECT "address", "avatarUrl", "bio", "coverUrl", "createdAt", "dateOfBirth", "district", "email", "fullName", "gender", "guardianPhone", "id", "interests", "lastLoginAt", "mustChangePassword", "nameSearch", "onboardingCompletedAt", "passwordHash", "phone", "points", "preferredLocale", "preferredTheme", "qrToken", "region", "role", "status", "streakDays", "updatedAt" FROM "User";
DROP TABLE "User";
ALTER TABLE "new_User" RENAME TO "User";
CREATE UNIQUE INDEX "User_phone_key" ON "User"("phone");
CREATE UNIQUE INDEX "User_email_key" ON "User"("email");
CREATE UNIQUE INDEX "User_qrToken_key" ON "User"("qrToken");
CREATE INDEX "User_role_status_idx" ON "User"("role", "status");
CREATE INDEX "User_nameSearch_idx" ON "User"("nameSearch");
CREATE TABLE "new_XpEvent" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "userId" TEXT NOT NULL,
    "points" INTEGER NOT NULL,
    "reason" TEXT NOT NULL,
    "source" TEXT NOT NULL DEFAULT 'LEGACY',
    "entityType" TEXT,
    "entityId" TEXT,
    "dedupeKey" TEXT,
    "dayKey" TEXT NOT NULL DEFAULT '',
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "XpEvent_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);
INSERT INTO "new_XpEvent" ("createdAt", "id", "points", "reason", "userId") SELECT "createdAt", "id", "points", "reason", "userId" FROM "XpEvent";
DROP TABLE "XpEvent";
ALTER TABLE "new_XpEvent" RENAME TO "XpEvent";
CREATE UNIQUE INDEX "XpEvent_dedupeKey_key" ON "XpEvent"("dedupeKey");
CREATE INDEX "XpEvent_userId_createdAt_idx" ON "XpEvent"("userId", "createdAt");
CREATE INDEX "XpEvent_createdAt_userId_points_idx" ON "XpEvent"("createdAt", "userId", "points");
CREATE INDEX "XpEvent_userId_source_dayKey_idx" ON "XpEvent"("userId", "source", "dayKey");
PRAGMA foreign_keys=ON;
PRAGMA defer_foreign_keys=OFF;

-- CreateIndex
CREATE INDEX "UserStats_totalXp_idx" ON "UserStats"("totalXp");

-- CreateIndex
CREATE INDEX "Notification_userId_readAt_idx" ON "Notification"("userId", "readAt");

-- CreateIndex
CREATE INDEX "Notification_userId_createdAt_idx" ON "Notification"("userId", "createdAt");

-- CreateIndex
CREATE INDEX "CardState_userId_dueAt_idx" ON "CardState"("userId", "dueAt");

-- CreateIndex
CREATE UNIQUE INDEX "CardState_userId_vocabularyItemId_key" ON "CardState"("userId", "vocabularyItemId");

-- CreateIndex
CREATE INDEX "ReviewLog_userId_createdAt_idx" ON "ReviewLog"("userId", "createdAt");

-- CreateIndex
CREATE INDEX "ReviewLog_userId_dayKey_idx" ON "ReviewLog"("userId", "dayKey");
