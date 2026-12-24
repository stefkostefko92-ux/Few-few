-- Мастър панелът (docs/specs/platform-settings.md): настройките и логото на платформата.
-- Платформени, без клиент: RLS БЕЗ политика (като AuditCheckpoint) — приложението (chatchat_app)
-- няма право изобщо; чете и пише само системната роля (services/platform/*) след проверката на правата.

CREATE TABLE "PlatformSettings" (
    "id" TEXT NOT NULL,
    "values" JSONB NOT NULL DEFAULT '{}',
    "secrets" TEXT,
    "version" INTEGER NOT NULL DEFAULT 1,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "updatedById" TEXT,

    CONSTRAINT "PlatformSettings_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "PlatformAsset" (
    "key" TEXT NOT NULL,
    "mime" TEXT NOT NULL,
    "bytes" BYTEA NOT NULL,
    "sha256" TEXT NOT NULL,
    "width" INTEGER NOT NULL,
    "height" INTEGER NOT NULL,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "PlatformAsset_pkey" PRIMARY KEY ("key")
);

ALTER TABLE "PlatformSettings" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "PlatformAsset" ENABLE ROW LEVEL SECURITY;

-- Правата — само през chatchat_apply_grants(): същата функция + двете платформени таблици отнети
-- от приложението.
CREATE OR REPLACE FUNCTION chatchat_apply_grants() RETURNS void
  LANGUAGE plpgsql SET search_path = public, pg_temp
  AS $$
BEGIN
  REVOKE ALL ON FUNCTION chatchat_tenant_by_session(text) FROM PUBLIC;
  REVOKE ALL ON FUNCTION chatchat_tenant_by_email(text) FROM PUBLIC;
  REVOKE ALL ON FUNCTION chatchat_tenant_by_reset(text) FROM PUBLIC;
  REVOKE ALL ON FUNCTION chatchat_tenant_by_sso_domain(text) FROM PUBLIC;
  REVOKE ALL ON FUNCTION chatchat_tenant_by_sso_state(text) FROM PUBLIC;
  REVOKE ALL ON FUNCTION chatchat_tenant_by_helpdesk_inbound(text) FROM PUBLIC;
  REVOKE ALL ON FUNCTION chatchat_audit_prev_hash() FROM PUBLIC;
  REVOKE ALL ON FUNCTION chatchat_search_conversation_messages(tsquery) FROM PUBLIC;
  REVOKE ALL ON FUNCTION chatchat_search_case_messages(tsquery) FROM PUBLIC;
  REVOKE ALL ON FUNCTION chatchat_sso_domains_taken(text[], text) FROM PUBLIC;
  REVOKE ALL ON FUNCTION chatchat_sso_release_claims(text) FROM PUBLIC;
  REVOKE ALL ON FUNCTION chatchat_apply_grants() FROM PUBLIC;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'chatchat_app') THEN
    GRANT USAGE ON SCHEMA public TO chatchat_app;
    GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO chatchat_app;
    GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO chatchat_app;
    REVOKE ALL ON TABLE "_prisma_migrations" FROM chatchat_app;
    REVOKE ALL ON TABLE "AuditCheckpoint" FROM chatchat_app;
    REVOKE ALL ON SEQUENCE "AuditCheckpoint_id_seq" FROM chatchat_app;
    REVOKE ALL ON TABLE "PlatformSettings" FROM chatchat_app;
    REVOKE ALL ON TABLE "PlatformAsset" FROM chatchat_app;
    REVOKE UPDATE, DELETE ON TABLE "AuditEvent" FROM chatchat_app;
    REVOKE INSERT, UPDATE, DELETE ON TABLE "Tenant" FROM chatchat_app;
    GRANT EXECUTE ON FUNCTION chatchat_tenant_by_session(text) TO chatchat_app;
    GRANT EXECUTE ON FUNCTION chatchat_tenant_by_email(text) TO chatchat_app;
    GRANT EXECUTE ON FUNCTION chatchat_tenant_by_reset(text) TO chatchat_app;
    GRANT EXECUTE ON FUNCTION chatchat_tenant_by_sso_domain(text) TO chatchat_app;
    GRANT EXECUTE ON FUNCTION chatchat_tenant_by_sso_state(text) TO chatchat_app;
    GRANT EXECUTE ON FUNCTION chatchat_tenant_by_helpdesk_inbound(text) TO chatchat_app;
    GRANT EXECUTE ON FUNCTION chatchat_audit_prev_hash() TO chatchat_app;
    GRANT EXECUTE ON FUNCTION chatchat_search_conversation_messages(tsquery) TO chatchat_app;
    GRANT EXECUTE ON FUNCTION chatchat_search_case_messages(tsquery) TO chatchat_app;
    GRANT EXECUTE ON FUNCTION chatchat_sso_domains_taken(text[], text) TO chatchat_app;
    GRANT EXECUTE ON FUNCTION chatchat_sso_release_claims(text) TO chatchat_app;
    ALTER DEFAULT PRIVILEGES IN SCHEMA public
      GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO chatchat_app;
    ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT USAGE, SELECT ON SEQUENCES TO chatchat_app;
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'chatchat_system') THEN
    GRANT USAGE ON SCHEMA public TO chatchat_system;
    GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO chatchat_system;
    GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO chatchat_system;
    REVOKE ALL ON TABLE "_prisma_migrations" FROM chatchat_system;
    -- Одитът от CLI-тата и ретенцията (контролната точка) — същата верига.
    GRANT EXECUTE ON FUNCTION chatchat_audit_prev_hash() TO chatchat_system;
    -- Аварийното доказване на домейн от CLI (sso:verify-domain) — същото освобождаване на заявките.
    GRANT EXECUTE ON FUNCTION chatchat_sso_release_claims(text) TO chatchat_system;
    ALTER DEFAULT PRIVILEGES IN SCHEMA public
      GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO chatchat_system;
    ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT USAGE, SELECT ON SEQUENCES TO chatchat_system;
  END IF;
END
$$;

SELECT chatchat_apply_grants();
