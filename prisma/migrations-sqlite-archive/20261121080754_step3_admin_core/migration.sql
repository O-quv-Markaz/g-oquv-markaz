/*
  Warnings:

  - You are about to drop the `ScheduleSlot` table. If the table is not empty, all the data it contains will be lost.
  - You are about to drop the column `userId` on the `Enrollment` table. All the data in the column will be lost.
  - You are about to drop the column `active` on the `Group` table. All the data in the column will be lost.
  - You are about to drop the column `checkInCloseAfter` on the `Group` table. All the data in the column will be lost.
  - You are about to drop the column `checkInOpenBefore` on the `Group` table. All the data in the column will be lost.
  - You are about to drop the column `checkOutCloseAfter` on the `Group` table. All the data in the column will be lost.
  - You are about to drop the column `checkOutOpenBefore` on the `Group` table. All the data in the column will be lost.
  - Added the required column `studentId` to the `Enrollment` table without a default value. This is not possible if the table is not empty.
  - Added the required column `startDate` to the `Group` table without a default value. This is not possible if the table is not empty.
  - Added the required column `updatedAt` to the `Group` table without a default value. This is not possible if the table is not empty.

*/
-- DropTable
PRAGMA foreign_keys=off;
DROP TABLE "ScheduleSlot";
PRAGMA foreign_keys=on;

-- CreateTable
CREATE TABLE "GroupSchedule" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "groupId" TEXT NOT NULL,
    "weekday" INTEGER NOT NULL,
    "startTime" TEXT NOT NULL,
    "endTime" TEXT NOT NULL,
    CONSTRAINT "GroupSchedule_groupId_fkey" FOREIGN KEY ("groupId") REFERENCES "Group" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "AuditLog" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "actorId" TEXT NOT NULL,
    "action" TEXT NOT NULL,
    "entityType" TEXT NOT NULL,
    "entityId" TEXT NOT NULL,
    "metadata" TEXT NOT NULL DEFAULT '{}',
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "AuditLog_actorId_fkey" FOREIGN KEY ("actorId") REFERENCES "User" ("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

-- RedefineTables
PRAGMA defer_foreign_keys=ON;
PRAGMA foreign_keys=OFF;
CREATE TABLE "new_Enrollment" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "studentId" TEXT NOT NULL,
    "groupId" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'ACTIVE',
    "joinedAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "leftAt" DATETIME,
    "monthlyFeeOverride" INTEGER,
    "note" TEXT,
    CONSTRAINT "Enrollment_studentId_fkey" FOREIGN KEY ("studentId") REFERENCES "User" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "Enrollment_groupId_fkey" FOREIGN KEY ("groupId") REFERENCES "Group" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);
INSERT INTO "new_Enrollment" ("groupId", "id", "joinedAt", "leftAt") SELECT "groupId", "id", "joinedAt", "leftAt" FROM "Enrollment";
DROP TABLE "Enrollment";
ALTER TABLE "new_Enrollment" RENAME TO "Enrollment";
CREATE INDEX "Enrollment_studentId_status_idx" ON "Enrollment"("studentId", "status");
CREATE INDEX "Enrollment_groupId_status_idx" ON "Enrollment"("groupId", "status");
CREATE TABLE "new_Group" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "name" TEXT NOT NULL,
    "level" TEXT,
    "description" TEXT,
    "teacherId" TEXT,
    "room" TEXT,
    "capacity" INTEGER NOT NULL DEFAULT 15,
    "monthlyFee" INTEGER NOT NULL DEFAULT 0,
    "startDate" DATETIME NOT NULL,
    "endDate" DATETIME,
    "status" TEXT NOT NULL DEFAULT 'ACTIVE',
    "checkInOpensMinutesBefore" INTEGER NOT NULL DEFAULT 30,
    "checkInClosesMinutesAfter" INTEGER NOT NULL DEFAULT 20,
    "checkOutOpensMinutesBefore" INTEGER NOT NULL DEFAULT 10,
    "checkOutClosesMinutesAfter" INTEGER NOT NULL DEFAULT 20,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    CONSTRAINT "Group_teacherId_fkey" FOREIGN KEY ("teacherId") REFERENCES "User" ("id") ON DELETE SET NULL ON UPDATE CASCADE
);
INSERT INTO "new_Group" ("createdAt", "id", "level", "monthlyFee", "name", "teacherId") SELECT "createdAt", "id", "level", "monthlyFee", "name", "teacherId" FROM "Group";
DROP TABLE "Group";
ALTER TABLE "new_Group" RENAME TO "Group";
CREATE INDEX "Group_teacherId_status_idx" ON "Group"("teacherId", "status");
CREATE INDEX "Group_status_idx" ON "Group"("status");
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
    "updatedAt" DATETIME NOT NULL
);
INSERT INTO "new_User" ("address", "avatarUrl", "bio", "coverUrl", "createdAt", "dateOfBirth", "district", "email", "fullName", "gender", "guardianPhone", "id", "interests", "lastLoginAt", "onboardingCompletedAt", "passwordHash", "phone", "points", "preferredLocale", "preferredTheme", "qrToken", "region", "role", "streakDays", "updatedAt") SELECT "address", "avatarUrl", "bio", "coverUrl", "createdAt", "dateOfBirth", "district", "email", "fullName", "gender", "guardianPhone", "id", "interests", "lastLoginAt", "onboardingCompletedAt", "passwordHash", "phone", "points", "preferredLocale", "preferredTheme", "qrToken", "region", "role", "streakDays", "updatedAt" FROM "User";
DROP TABLE "User";
ALTER TABLE "new_User" RENAME TO "User";
CREATE UNIQUE INDEX "User_phone_key" ON "User"("phone");
CREATE UNIQUE INDEX "User_email_key" ON "User"("email");
CREATE UNIQUE INDEX "User_qrToken_key" ON "User"("qrToken");
CREATE INDEX "User_role_status_idx" ON "User"("role", "status");
CREATE INDEX "User_nameSearch_idx" ON "User"("nameSearch");
PRAGMA foreign_keys=ON;
PRAGMA defer_foreign_keys=OFF;

-- CreateIndex
CREATE INDEX "GroupSchedule_groupId_idx" ON "GroupSchedule"("groupId");

-- CreateIndex
CREATE INDEX "AuditLog_entityType_entityId_idx" ON "AuditLog"("entityType", "entityId");

-- CreateIndex
CREATE INDEX "AuditLog_createdAt_idx" ON "AuditLog"("createdAt");

-- Backfill portable search column (SQLite lower() is ASCII-only; app code keeps it fully normalized)
UPDATE "User" SET "nameSearch" = lower("fullName");
