-- CreateEnum
CREATE TYPE "results_visibility" AS ENUM ('always', 'afterResponse', 'never');

-- AlterTable
ALTER TABLE "polls" ADD COLUMN     "results_visibility" "results_visibility" NOT NULL DEFAULT 'always';
