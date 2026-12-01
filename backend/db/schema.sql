-- =====================================================================
-- Тэжээвэр амьтны үйлчилгээний нэгдсэн веб программ
-- Өгөгдлийн сангийн схем (PostgreSQL)
-- Эх сурвалж: баримт бичгийн Хавсралт В.
-- Баримтаас нэмсэн зүйлс "-- НЭМЭЛТ" гэж тэмдэглэгдсэн.
-- =====================================================================

-- Дахин ажиллуулахад алдаа гарахгүйн тулд хуучин хүснэгтүүдийг устгана.
DROP VIEW IF EXISTS current_health_records;
-- schema_migrations, provider_claims нь db/migrations/-аар үүсдэг.
DROP TABLE IF EXISTS schema_migrations, article_comments, expert_requests, provider_claims, audit_logs, articles, reports, reviews, price_items,
  service_providers, listing_replies, listings, reminders, health_records,
  vaccine_rules, pets, password_resets, users CASCADE;

-- 1. users (хэрэглэгч)
CREATE TABLE users (
  id              SERIAL PRIMARY KEY,
  name            VARCHAR(100) NOT NULL,
  email           VARCHAR(255) NOT NULL UNIQUE,
  phone           VARCHAR(30)  NULL,                       -- НЭМЭЛТ: зарт холбоо барих утас
  password_hash   VARCHAR(255) NOT NULL,
  role            VARCHAR(10)  NOT NULL DEFAULT 'user'
                  CHECK (role IN ('user', 'admin')),
  is_active       BOOLEAN      NOT NULL DEFAULT TRUE,
  consent_given   BOOLEAN      NOT NULL DEFAULT FALSE,
  failed_attempts INT          NOT NULL DEFAULT 0,
  locked_until    TIMESTAMP    NULL,
  created_at      TIMESTAMP    NOT NULL DEFAULT NOW()      -- НЭМЭЛТ
);

-- НЭМЭЛТ: нууц үг сэргээх 6 оронтой баталгаажуулах код (FR-14, UC-04.2)
-- Кодыг өөрийг нь биш, HMAC хэшийг нь хадгална. attempts — буруу оролдлогын тоо
-- (5 хүрвэл код хүчингүй болно — 6 оронтой кодыг таах боломжгүй болгоно).
CREATE TABLE password_resets (
  id          SERIAL PRIMARY KEY,
  user_id     INT          NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  code_hash   VARCHAR(255) NOT NULL,
  expires_at  TIMESTAMP    NOT NULL,
  attempts    INT          NOT NULL DEFAULT 0,
  used        BOOLEAN      NOT NULL DEFAULT FALSE,
  created_at  TIMESTAMP    NOT NULL DEFAULT NOW()
);
CREATE INDEX idx_resets_user ON password_resets (user_id);

-- 2. pets (тэжээвэр амьтан)
CREATE TABLE pets (
  id          SERIAL PRIMARY KEY,
  owner_id    INT          NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  name        VARCHAR(100) NOT NULL,
  species     VARCHAR(30)  NOT NULL,
  breed       VARCHAR(100) NULL,
  gender      VARCHAR(10)  NULL CHECK (gender IN ('male', 'female', 'unknown')),
  birth_date  DATE         NULL CHECK (birth_date <= CURRENT_DATE),
  photo       VARCHAR(255) NULL,
  color       VARCHAR(50)  NULL,                       -- НЭМЭЛТ: дижитал карт, зарт бөглөхөд
  notes       VARCHAR(500) NULL,                       -- НЭМЭЛТ: харшил, онцлог тэмдэглэл
  card_token  VARCHAR(32)  NULL UNIQUE,                -- НЭМЭЛТ: дижитал картын нийтийн холбоос (QR)
  created_at  TIMESTAMP    NOT NULL DEFAULT NOW()      -- НЭМЭЛТ
);
CREATE INDEX idx_pets_owner ON pets (owner_id);

-- 3. vaccine_rules (вакцин, туулгын дүрэм)
CREATE TABLE vaccine_rules (
  id             SERIAL PRIMARY KEY,
  type           VARCHAR(20)  NOT NULL CHECK (type IN ('vaccine', 'deworming')),
  name           VARCHAR(100) NOT NULL,
  interval_days  INT          NOT NULL CHECK (interval_days > 0)
);

-- 4. health_records (эрүүл мэндийн бүртгэл)
CREATE TABLE health_records (
  id             SERIAL PRIMARY KEY,
  pet_id         INT          NOT NULL REFERENCES pets (id) ON DELETE CASCADE,
  rule_id        INT          NULL REFERENCES vaccine_rules (id) ON DELETE SET NULL,
  type           VARCHAR(20)  NOT NULL CHECK (type IN ('vaccine', 'deworming')),
  name           VARCHAR(100) NOT NULL,
  date           DATE         NOT NULL CHECK (date <= CURRENT_DATE),
  next_due_date  DATE         NULL
);
CREATE INDEX idx_hr_pet      ON health_records (pet_id);
CREATE INDEX idx_hr_rule     ON health_records (rule_id);
CREATE INDEX idx_hr_next_due ON health_records (next_due_date);

-- 5. reminders (сануулга)
CREATE TABLE reminders (
  id         SERIAL PRIMARY KEY,
  record_id  INT         NOT NULL REFERENCES health_records (id) ON DELETE CASCADE,
  due_date   DATE        NOT NULL,
  channel    VARCHAR(10) NOT NULL CHECK (channel IN ('email', 'system')),
  status     VARCHAR(10) NOT NULL DEFAULT 'pending'
             CHECK (status IN ('pending', 'sent', 'failed')),
  sent_at    TIMESTAMP   NULL,
  read_at    TIMESTAMP   NULL,                         -- НЭМЭЛТ: систем доторх мэдэгдлийг уншсан огноо
  CONSTRAINT uq_reminder_once UNIQUE (record_id, due_date, channel)
);
CREATE INDEX idx_reminders_status_due ON reminders (status, due_date);

-- НЭМЭЛТ: Амьтан бүрийн вакцин/туулга тус бүрийн ХАМГИЙН СҮҮЛИЙН бүртгэл.
-- Жишээ нь галзуугийн вакциныг 2025, 2026 онд хийсэн бол зөвхөн 2026 оных
-- "одоогийн" гэж тооцогдоно. Сануулга, хугацааны төлөвийг үүгээр тооцно.
CREATE VIEW current_health_records AS
SELECT hr.*
FROM health_records hr
WHERE NOT EXISTS (
  SELECT 1 FROM health_records newer
  WHERE newer.pet_id = hr.pet_id
    AND LOWER(newer.name) = LOWER(hr.name)
    AND (newer.date > hr.date OR (newer.date = hr.date AND newer.id > hr.id))
);

-- 6. listings (алдсан/олдсон зар)
CREATE TABLE listings (
  id           SERIAL PRIMARY KEY,
  user_id      INT          NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  pet_id       INT          NULL REFERENCES pets (id) ON DELETE SET NULL,
  type         VARCHAR(10)  NOT NULL CHECK (type IN ('lost', 'found')),
  species      VARCHAR(30)  NOT NULL,
  color        VARCHAR(50)  NULL,
  features     VARCHAR(255) NULL,
  location     VARCHAR(255) NOT NULL,
  lat          NUMERIC(9,6) NULL CHECK (lat BETWEEN -90 AND 90),    -- НЭМЭЛТ: газрын зураг (UC-01.3)
  lng          NUMERIC(9,6) NULL CHECK (lng BETWEEN -180 AND 180),  -- НЭМЭЛТ
  event_date   DATE         NOT NULL,
  description  TEXT         NULL,
  photo        VARCHAR(255) NULL,
  status       VARCHAR(10)  NOT NULL DEFAULT 'active'
               CHECK (status IN ('active', 'found', 'returned', 'closed', 'hidden')),
  created_at   TIMESTAMP    NOT NULL DEFAULT NOW()
);
CREATE INDEX idx_listings_user   ON listings (user_id);
CREATE INDEX idx_listings_pet    ON listings (pet_id);
CREATE INDEX idx_listings_search ON listings (status, type, species, created_at);

-- 7. listing_replies (зарын хариу)
CREATE TABLE listing_replies (
  id          SERIAL PRIMARY KEY,
  listing_id  INT       NOT NULL REFERENCES listings (id) ON DELETE CASCADE,
  user_id     INT       NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  message     TEXT      NOT NULL,
  created_at  TIMESTAMP NOT NULL DEFAULT NOW(),
  read_at     TIMESTAMP NULL                          -- НЭМЭЛТ: зарын эзэн уншсан огноо (🔔 мэдэгдэл)
);
CREATE INDEX idx_replies_listing ON listing_replies (listing_id);
CREATE INDEX idx_replies_user    ON listing_replies (user_id);

-- 8. service_providers (үйлчилгээний байгууллага)
CREATE TABLE service_providers (
  id          SERIAL PRIMARY KEY,
  name        VARCHAR(150) NOT NULL,
  category    VARCHAR(30)  NOT NULL,
  address     VARCHAR(255) NOT NULL,
  phone       VARCHAR(30)  NULL,
  work_hours  VARCHAR(100) NULL,
  lat         NUMERIC(9,6) NOT NULL CHECK (lat BETWEEN -90 AND 90),
  lng         NUMERIC(9,6) NOT NULL CHECK (lng BETWEEN -180 AND 180),
  updated_at  TIMESTAMP    NOT NULL DEFAULT NOW()
);
CREATE INDEX idx_providers_category ON service_providers (category);
CREATE INDEX idx_providers_geo      ON service_providers (lat, lng);

-- 9. price_items (үнийн мэдээлэл)
CREATE TABLE price_items (
  id            SERIAL PRIMARY KEY,
  provider_id   INT          NOT NULL REFERENCES service_providers (id) ON DELETE CASCADE,
  service_name  VARCHAR(150) NOT NULL,
  source        VARCHAR(255) NULL,
  price         INT          NOT NULL CHECK (price >= 0),
  updated_at    TIMESTAMP    NOT NULL DEFAULT NOW()
);
CREATE INDEX idx_price_provider ON price_items (provider_id);

-- 10. reviews (сэтгэгдэл, үнэлгээ)
CREATE TABLE reviews (
  id           SERIAL PRIMARY KEY,
  provider_id  INT         NOT NULL REFERENCES service_providers (id) ON DELETE CASCADE,
  user_id      INT         NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  rating       SMALLINT    NOT NULL CHECK (rating BETWEEN 1 AND 5),
  comment      TEXT        NOT NULL,
  status       VARCHAR(10) NOT NULL DEFAULT 'visible' CHECK (status IN ('visible', 'hidden')),
  created_at   TIMESTAMP   NOT NULL DEFAULT NOW(),
  updated_at   TIMESTAMP   NULL,                         -- НЭМЭЛТ: засагдсан бол "(зассан)" гэж харуулна
  CONSTRAINT uq_review_once UNIQUE (provider_id, user_id)
);
CREATE INDEX idx_reviews_user ON reviews (user_id);

-- 11. reports (зохисгүй зар, сэтгэгдлийн мэдээлэл)
-- target_id нь target_type-аас хамаарч listings эсвэл reviews-ийг заана.
CREATE TABLE reports (
  id           SERIAL PRIMARY KEY,
  reporter_id  INT          NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  target_type  VARCHAR(10)  NOT NULL CHECK (target_type IN ('listing', 'review')),
  target_id    INT          NOT NULL,
  reason       VARCHAR(255) NOT NULL,
  status       VARCHAR(10)  NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'closed')),
  created_at   TIMESTAMP    NOT NULL DEFAULT NOW()
);
CREATE INDEX idx_reports_reporter ON reports (reporter_id);
CREATE INDEX idx_reports_status   ON reports (status, created_at);
CREATE INDEX idx_reports_target   ON reports (target_type, target_id);

-- 12. articles (зөвлөгөө, нийтлэл)
CREATE TABLE articles (
  id            SERIAL PRIMARY KEY,
  title         VARCHAR(200) NOT NULL,
  topic         VARCHAR(30)  NOT NULL,
  content       TEXT         NOT NULL,
  photo         VARCHAR(255) NULL,
  published_at  TIMESTAMP    NOT NULL DEFAULT NOW()
);
CREATE INDEX idx_articles_topic ON articles (topic, published_at);

-- 13. audit_logs (админы үйлдлийн бүртгэл)
-- Түүхийг хадгалахын тулд админыг устгахыг хориглоно (RESTRICT).
CREATE TABLE audit_logs (
  id          SERIAL PRIMARY KEY,
  admin_id    INT          NOT NULL REFERENCES users (id) ON DELETE RESTRICT,
  action      VARCHAR(255) NOT NULL,
  target_id   INT          NULL,
  created_at  TIMESTAMP    NOT NULL DEFAULT NOW()
);
