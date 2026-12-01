-- =====================================================================
-- 004: Мэргэжилтэн (малын эмч) — зөвлөгөө, нийтлэл бичих эрх (UC-03 өргөтгөл)
--   - users.role-д 'expert'
--   - expert_requests: "Мэргэжилтэн болох" хүсэлт (үнэмлэх/диплом, ажлын газар)
--   - articles: зохиогч, төлөв (мэргэжилтний эхний нийтлэлийг админ шалгана)
--   - article_comments: нийтлэлийн сэтгэгдэл, асуулт
-- Нэмэлт өөрчлөлт — өгөгдөл устахгүй. Одоо байгаа нийтлэлүүд 'published' хэвээр.
-- =====================================================================

ALTER TABLE users DROP CONSTRAINT IF EXISTS users_role_check;
ALTER TABLE users ADD CONSTRAINT users_role_check CHECK (role IN ('user', 'admin', 'org', 'expert'));

-- Баталгаажсан мэргэжилтний мэдээлэл (нийтлэл дээр харагдана)
ALTER TABLE users
  ADD COLUMN IF NOT EXISTS expert_clinic      VARCHAR(150) NULL,   -- ажилладаг эмнэлэг
  ADD COLUMN IF NOT EXISTS expert_provider_id INT          NULL REFERENCES service_providers (id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS expert_verified_at TIMESTAMP    NULL;

CREATE TABLE IF NOT EXISTS expert_requests (
  id            SERIAL PRIMARY KEY,
  user_id       INT          NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  license_no    VARCHAR(100) NOT NULL,                 -- малын эмчийн үнэмлэх / дипломын дугаар
  clinic_name   VARCHAR(150) NOT NULL,                 -- ажилладаг эмнэлэг (текстээр)
  provider_id   INT          NULL REFERENCES service_providers (id) ON DELETE SET NULL, -- сайт дээрх эмнэлэг (байвал)
  document      VARCHAR(255) NOT NULL,                 -- үнэмлэх/дипломын зураг (ХААЛТТАЙ хавтсанд, файлын нэр)
  note          VARCHAR(500) NULL,
  endorsed_at   TIMESTAMP    NULL,                     -- ажилладаг эмнэлэг нь "манай ажилтан" гэж баталсан
  status        VARCHAR(10)  NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'rejected')),
  review_note   VARCHAR(255) NULL,
  created_at    TIMESTAMP    NOT NULL DEFAULT NOW(),
  decided_at    TIMESTAMP    NULL
);
-- Нэг хэрэглэгч нэг удаад нэг л хүлээгдэж буй хүсэлттэй
CREATE UNIQUE INDEX IF NOT EXISTS uq_expert_request_pending ON expert_requests (user_id) WHERE status = 'pending';
CREATE INDEX IF NOT EXISTS idx_expert_requests_provider ON expert_requests (provider_id);

-- Нийтлэлийн зохиогч, төлөв
ALTER TABLE articles
  ADD COLUMN IF NOT EXISTS author_id   INT          NULL REFERENCES users (id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS status      VARCHAR(10)  NOT NULL DEFAULT 'published',
  ADD COLUMN IF NOT EXISTS review_note VARCHAR(255) NULL,
  ADD COLUMN IF NOT EXISTS updated_at  TIMESTAMP    NULL;
ALTER TABLE articles DROP CONSTRAINT IF EXISTS articles_status_check;
ALTER TABLE articles ADD CONSTRAINT articles_status_check CHECK (status IN ('published', 'pending', 'rejected'));
CREATE INDEX IF NOT EXISTS idx_articles_author ON articles (author_id);
CREATE INDEX IF NOT EXISTS idx_articles_status ON articles (status, published_at);

-- Нийтлэлийн сэтгэгдэл, асуулт
CREATE TABLE IF NOT EXISTS article_comments (
  id          SERIAL PRIMARY KEY,
  article_id  INT       NOT NULL REFERENCES articles (id) ON DELETE CASCADE,
  user_id     INT       NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  body        TEXT      NOT NULL,
  created_at  TIMESTAMP NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_article_comments_article ON article_comments (article_id, created_at);
