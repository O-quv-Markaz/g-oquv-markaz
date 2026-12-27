-- AlterTable
ALTER TABLE "BookSection" ADD COLUMN     "source" TEXT NOT NULL DEFAULT 'TEXT',
ADD COLUMN     "storyMarks" TEXT NOT NULL DEFAULT '',
ADD COLUMN     "storyPages" TEXT NOT NULL DEFAULT '',
ADD COLUMN     "wordPages" TEXT NOT NULL DEFAULT '';

-- AlterTable
ALTER TABLE "PictureBook" ADD COLUMN     "number" INTEGER;

