-- AlterTable
ALTER TABLE "PictureItem" ADD COLUMN     "sceneError" TEXT NOT NULL DEFAULT '',
ADD COLUMN     "sceneKey" TEXT,
ADD COLUMN     "scenePrompt" TEXT NOT NULL DEFAULT '',
ADD COLUMN     "sceneStatus" TEXT NOT NULL DEFAULT 'PENDING',
ADD COLUMN     "sceneVersion" INTEGER NOT NULL DEFAULT 0;

