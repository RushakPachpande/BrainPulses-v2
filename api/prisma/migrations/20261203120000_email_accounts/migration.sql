-- CreateEnum
CREATE TYPE "EmailProvider" AS ENUM ('microsoft', 'google', 'zoho');

-- CreateEnum
CREATE TYPE "EmailConnectionStatus" AS ENUM ('not_connected', 'connected', 'needs_reconnect');

-- CreateEnum
CREATE TYPE "ZohoDataCenter" AS ENUM ('com', 'eu', 'in', 'com_au', 'jp', 'ca', 'sa');

-- CreateEnum
CREATE TYPE "EmailLogStatus" AS ENUM ('pending', 'queued', 'sent', 'skipped', 'failed');

-- AlterTable
ALTER TABLE "contest_registration_forms"
ADD COLUMN "email_enabled" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN "email_subject" VARCHAR(160),
ADD COLUMN "email_body" TEXT,
ADD COLUMN "email_account_id" UUID;

-- CreateTable
CREATE TABLE "email_accounts" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "name" VARCHAR(80) NOT NULL,
    "provider" "EmailProvider" NOT NULL,
    "client_id" VARCHAR(200) NOT NULL,
    "client_secret_encrypted" TEXT NOT NULL,
    "tenant_id" VARCHAR(80),
    "zoho_data_center" "ZohoDataCenter",
    "zoho_account_id" VARCHAR(80),
    "sender_name" VARCHAR(120) NOT NULL,
    "connected_address" VARCHAR(320),
    "refresh_token_encrypted" TEXT,
    "access_token_encrypted" TEXT,
    "access_token_expires_at" TIMESTAMPTZ(3),
    "is_default" BOOLEAN NOT NULL DEFAULT false,
    "enabled" BOOLEAN NOT NULL DEFAULT true,
    "connection_status" "EmailConnectionStatus" NOT NULL DEFAULT 'not_connected',
    "secret_expires_on" DATE,
    "last_test_at" TIMESTAMPTZ(3),
    "last_test_error" VARCHAR(500),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "email_accounts_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "email_oauth_states" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "account_id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "state_hash" VARCHAR(64) NOT NULL,
    "code_verifier_encrypted" TEXT NOT NULL,
    "expires_at" TIMESTAMPTZ(3) NOT NULL,
    "used_at" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "email_oauth_states_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "contest_email_logs" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "form_id" UUID NOT NULL,
    "submission_id" UUID NOT NULL,
    "rule_id" VARCHAR(80),
    "account_id" UUID,
    "kind" VARCHAR(20) NOT NULL DEFAULT 'registration',
    "status" "EmailLogStatus" NOT NULL DEFAULT 'pending',
    "reason" VARCHAR(500),
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "sent_at" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "contest_email_logs_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "email_accounts_organization_id_created_at_idx" ON "email_accounts"("organization_id", "created_at");

-- CreateIndex
CREATE UNIQUE INDEX "email_oauth_states_state_hash_key" ON "email_oauth_states"("state_hash");

-- CreateIndex
CREATE INDEX "email_oauth_states_account_id_idx" ON "email_oauth_states"("account_id");

-- CreateIndex
CREATE INDEX "email_oauth_states_expires_at_idx" ON "email_oauth_states"("expires_at");

-- CreateIndex
CREATE INDEX "contest_email_logs_organization_id_form_id_created_at_idx" ON "contest_email_logs"("organization_id", "form_id", "created_at");

-- CreateIndex
CREATE INDEX "contest_email_logs_submission_id_kind_idx" ON "contest_email_logs"("submission_id", "kind");

-- One in-flight or sent registration email per submission. Failed rows can be updated in place.
CREATE UNIQUE INDEX "contest_email_logs_registration_once" ON "contest_email_logs"("submission_id") WHERE "kind" = 'registration' AND "status" IN ('pending'::"EmailLogStatus", 'queued'::"EmailLogStatus", 'sent'::"EmailLogStatus");

-- CreateIndex
CREATE INDEX "contest_registration_forms_organization_id_email_account_id_idx" ON "contest_registration_forms"("organization_id", "email_account_id");

-- AddForeignKey
ALTER TABLE "contest_registration_forms" ADD CONSTRAINT "contest_registration_forms_email_account_id_fkey" FOREIGN KEY ("email_account_id") REFERENCES "email_accounts"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "email_accounts" ADD CONSTRAINT "email_accounts_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "email_oauth_states" ADD CONSTRAINT "email_oauth_states_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "email_oauth_states" ADD CONSTRAINT "email_oauth_states_account_id_fkey" FOREIGN KEY ("account_id") REFERENCES "email_accounts"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "email_oauth_states" ADD CONSTRAINT "email_oauth_states_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "contest_email_logs" ADD CONSTRAINT "contest_email_logs_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "contest_email_logs" ADD CONSTRAINT "contest_email_logs_form_id_fkey" FOREIGN KEY ("form_id") REFERENCES "contest_registration_forms"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "contest_email_logs" ADD CONSTRAINT "contest_email_logs_submission_id_fkey" FOREIGN KEY ("submission_id") REFERENCES "contest_form_submissions"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "contest_email_logs" ADD CONSTRAINT "contest_email_logs_account_id_fkey" FOREIGN KEY ("account_id") REFERENCES "email_accounts"("id") ON DELETE SET NULL ON UPDATE CASCADE;
