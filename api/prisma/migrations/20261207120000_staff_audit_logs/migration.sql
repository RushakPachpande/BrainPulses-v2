-- Append-only staff audit log. No foreign keys.

CREATE TABLE "staff_audit_logs" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "actor_user_id" UUID NOT NULL,
    "actor_name" TEXT NOT NULL,
    "actor_email" TEXT NOT NULL,
    "actor_role" TEXT NOT NULL,
    "action" TEXT NOT NULL,
    "target_type" TEXT NOT NULL,
    "target_id" TEXT,
    "summary" TEXT NOT NULL,
    "changes" JSONB NOT NULL,
    "snapshot" JSONB,
    "reversible" BOOLEAN NOT NULL,
    "reason" TEXT,
    "search_text" TEXT NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "staff_audit_logs_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "staff_audit_logs_organization_id_created_at_idx" ON "staff_audit_logs"("organization_id", "created_at");
CREATE INDEX "staff_audit_logs_organization_id_actor_user_id_idx" ON "staff_audit_logs"("organization_id", "actor_user_id");
CREATE INDEX "staff_audit_logs_organization_id_action_idx" ON "staff_audit_logs"("organization_id", "action");
CREATE INDEX "staff_audit_logs_organization_id_target_type_target_id_idx" ON "staff_audit_logs"("organization_id", "target_type", "target_id");

CREATE OR REPLACE FUNCTION staff_audit_logs_append_only()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  RAISE EXCEPTION 'staff_audit_logs is append-only';
END;
$$;

CREATE TRIGGER staff_audit_logs_no_update
BEFORE UPDATE ON staff_audit_logs
FOR EACH ROW
EXECUTE PROCEDURE staff_audit_logs_append_only();

CREATE TRIGGER staff_audit_logs_no_delete
BEFORE DELETE ON staff_audit_logs
FOR EACH ROW
EXECUTE PROCEDURE staff_audit_logs_append_only();
