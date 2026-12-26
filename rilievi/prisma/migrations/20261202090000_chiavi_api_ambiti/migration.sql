-- Правата на ключа за API (ERP Ascensori, етап 2 — src/api/chiavi.ts): картите и/или офертите. Ключовете отпреди
-- остават само за картите — даден за Excel ключ не започва сам да чете цени и клиенти.
ALTER TABLE "ChiaveApi" ADD COLUMN "ambiti" TEXT[] NOT NULL DEFAULT ARRAY['schede']::TEXT[];
ALTER TABLE "ChiaveApi" ADD CONSTRAINT "ChiaveApi_ambiti_check" CHECK (
  cardinality("ambiti") >= 1 AND "ambiti" <@ ARRAY['schede', 'preventivi']::TEXT[]
);
