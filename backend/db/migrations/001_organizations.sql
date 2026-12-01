-- =====================================================================
-- 001: Байгууллагын бүртгэл (UC-02 өргөтгөл)
--   - Шинэ хэрэглэгчийн төрөл: 'org' (мал эмнэлэг, салон, асрамж, дэлгүүр)
--   - service_providers: эзэн (owner_id), төлөв (pending/approved/rejected),
--     баталгаажуулах мэдээлэл, зураг, тайлбар, үзсэн тоо
--   - provider_claims: "Энэ миний байгууллага" хүсэлт
-- Бүх өөрчлөлт нэмэлт (IF NOT EXISTS) — одоо байгаа өгөгдөл устахгүй.
-- Админы оруулсан одоо байгаа газрууд 'approved' (нийтлэгдсэн) хэвээр үлдэнэ.
-- =====================================================================

-- Хэрэглэгчийн эрх: user | admin | org
ALTER TABLE users DROP CONSTRAINT IF EXISTS users_role_check;
ALTER TABLE users ADD CONSTRAINT users_role_check CHECK (role IN ('user', 'admin', 'org'));

ALTER TABLE service_providers
  ADD COLUMN IF NOT EXISTS owner_id        INT           NULL REFERENCES users (id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS status          VARCHAR(10)   NOT NULL DEFAULT 'approved',
  ADD COLUMN IF NOT EXISTS registration_no VARCHAR(50)   NULL,   -- улсын бүртгэлийн дугаар
  ADD COLUMN IF NOT EXISTS license_no      VARCHAR(100)  NULL,   -- тусгай зөвшөөрлийн дугаар
  ADD COLUMN IF NOT EXISTS description     VARCHAR(1000) NULL,
  ADD COLUMN IF NOT EXISTS photo           VARCHAR(255)  NULL,
  ADD COLUMN IF NOT EXISTS verified_at     TIMESTAMP     NULL,   -- админ эзэмшлийг баталгаажуулсан огноо ("✔ Баталгаажсан")
  ADD COLUMN IF NOT EXISTS review_note     VARCHAR(255)  NULL,   -- татгалзсан шалтгаан
  ADD COLUMN IF NOT EXISTS view_count      INT           NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS created_at      TIMESTAMP     NOT NULL DEFAULT NOW();

ALTER TABLE service_providers DROP CONSTRAINT IF EXISTS service_providers_status_check;
ALTER TABLE service_providers ADD CONSTRAINT service_providers_status_check
  CHECK (status IN ('pending', 'approved', 'rejected'));

-- Нэг байгууллагын бүртгэл нэг л газар эзэмшинэ
CREATE UNIQUE INDEX IF NOT EXISTS uq_provider_owner ON service_providers (owner_id) WHERE owner_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_providers_status ON service_providers (status);

-- "Энэ миний байгууллага" — админы оруулсан газрыг эзэмших хүсэлт
CREATE TABLE IF NOT EXISTS provider_claims (
  id              SERIAL PRIMARY KEY,
  provider_id     INT          NOT NULL REFERENCES service_providers (id) ON DELETE CASCADE,
  user_id         INT          NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  registration_no VARCHAR(50)  NOT NULL,
  license_no      VARCHAR(100) NULL,
  note            VARCHAR(500) NULL,
  status          VARCHAR(10)  NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'rejected')),
  review_note     VARCHAR(255) NULL,
  created_at      TIMESTAMP    NOT NULL DEFAULT NOW(),
  decided_at      TIMESTAMP    NULL
);
-- Нэг хэрэглэгч нэг удаад нэг л хүлээгдэж буй хүсэлттэй
CREATE UNIQUE INDEX IF NOT EXISTS uq_claim_pending ON provider_claims (user_id) WHERE status = 'pending';
CREATE INDEX IF NOT EXISTS idx_claims_provider ON provider_claims (provider_id);
