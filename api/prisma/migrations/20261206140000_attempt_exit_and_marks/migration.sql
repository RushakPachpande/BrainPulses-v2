ALTER TYPE "AttemptStatus" ADD VALUE IF NOT EXISTS 'abandoned';

ALTER TABLE "attempt_responses" ADD COLUMN "awarded_points" DECIMAL(10, 2);
