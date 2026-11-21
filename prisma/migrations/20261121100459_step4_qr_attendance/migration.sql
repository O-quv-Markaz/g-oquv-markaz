/*
  Warnings:

  - You are about to drop the `AttendanceRecord` table. If the table is not empty, all the data it contains will be lost.
  - You are about to drop the `Lesson` table. If the table is not empty, all the data it contains will be lost.

*/
-- DropIndex
DROP INDEX "AttendanceRecord_lessonId_userId_key";

-- DropIndex
DROP INDEX "Lesson_groupId_startsAt_idx";

-- DropTable
PRAGMA foreign_keys=off;
DROP TABLE "AttendanceRecord";
PRAGMA foreign_keys=on;

-- DropTable
PRAGMA foreign_keys=off;
DROP TABLE "Lesson";
PRAGMA foreign_keys=on;

-- CreateTable
CREATE TABLE "Attendance" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "studentId" TEXT NOT NULL,
    "groupId" TEXT NOT NULL,
    "scheduleId" TEXT NOT NULL,
    "lessonDate" TEXT NOT NULL,
    "startTime" TEXT NOT NULL,
    "endTime" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'ABSENT',
    "checkInAt" DATETIME,
    "checkOutAt" DATETIME,
    "lateMinutes" INTEGER NOT NULL DEFAULT 0,
    "noCheckOut" BOOLEAN NOT NULL DEFAULT false,
    "source" TEXT NOT NULL DEFAULT 'QR',
    "markedById" TEXT,
    "note" TEXT,
    "checkInLocationStatus" TEXT NOT NULL DEFAULT 'NOT_CHECKED',
    "checkInDistanceMeters" INTEGER,
    "checkInReviewStatus" TEXT,
    "checkOutLocationStatus" TEXT NOT NULL DEFAULT 'NOT_CHECKED',
    "checkOutDistanceMeters" INTEGER,
    "checkOutReviewStatus" TEXT,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    CONSTRAINT "Attendance_studentId_fkey" FOREIGN KEY ("studentId") REFERENCES "User" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "Attendance_groupId_fkey" FOREIGN KEY ("groupId") REFERENCES "Group" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "LessonException" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "groupId" TEXT NOT NULL,
    "scheduleId" TEXT NOT NULL,
    "lessonDate" TEXT NOT NULL,
    "type" TEXT NOT NULL DEFAULT 'CANCELLED',
    "reason" TEXT NOT NULL,
    "createdById" TEXT NOT NULL,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "LessonException_groupId_fkey" FOREIGN KEY ("groupId") REFERENCES "Group" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "Setting" (
    "key" TEXT NOT NULL PRIMARY KEY,
    "value" TEXT NOT NULL,
    "updatedAt" DATETIME NOT NULL
);

-- RedefineTables
PRAGMA defer_foreign_keys=ON;
PRAGMA foreign_keys=OFF;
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
    "checkOutPolicy" TEXT NOT NULL DEFAULT 'REQUIRED',
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    CONSTRAINT "Group_teacherId_fkey" FOREIGN KEY ("teacherId") REFERENCES "User" ("id") ON DELETE SET NULL ON UPDATE CASCADE
);
INSERT INTO "new_Group" ("capacity", "checkInClosesMinutesAfter", "checkInOpensMinutesBefore", "checkOutClosesMinutesAfter", "checkOutOpensMinutesBefore", "createdAt", "description", "endDate", "id", "level", "monthlyFee", "name", "room", "startDate", "status", "teacherId", "updatedAt") SELECT "capacity", "checkInClosesMinutesAfter", "checkInOpensMinutesBefore", "checkOutClosesMinutesAfter", "checkOutOpensMinutesBefore", "createdAt", "description", "endDate", "id", "level", "monthlyFee", "name", "room", "startDate", "status", "teacherId", "updatedAt" FROM "Group";
DROP TABLE "Group";
ALTER TABLE "new_Group" RENAME TO "Group";
CREATE INDEX "Group_teacherId_status_idx" ON "Group"("teacherId", "status");
CREATE INDEX "Group_status_idx" ON "Group"("status");
PRAGMA foreign_keys=ON;
PRAGMA defer_foreign_keys=OFF;

-- CreateIndex
CREATE INDEX "Attendance_groupId_lessonDate_idx" ON "Attendance"("groupId", "lessonDate");

-- CreateIndex
CREATE INDEX "Attendance_studentId_lessonDate_idx" ON "Attendance"("studentId", "lessonDate");

-- CreateIndex
CREATE UNIQUE INDEX "Attendance_studentId_groupId_scheduleId_lessonDate_key" ON "Attendance"("studentId", "groupId", "scheduleId", "lessonDate");

-- CreateIndex
CREATE UNIQUE INDEX "LessonException_groupId_scheduleId_lessonDate_key" ON "LessonException"("groupId", "scheduleId", "lessonDate");
