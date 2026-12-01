-- =====================================================================
-- 003: Байгууллагын төрлийг бүртгэлийн үед сонгоно
--   clinic   — мал эмнэлэг (тусгай зөвшөөрөл заавал)
--   grooming — салон
--   boarding — өдөр өнжүүлэх
--   shop     — дэлгүүр
-- "Миний байгууллага" маягтын анхдагч төрөл, "Энэ минийх" хайлтын эрэмбэд ашиглана.
-- Газар бүртгэхдээ өөр төрөл сонгож болно (service_providers.category).
-- Нэмэлт өөрчлөлт — өгөгдөл устахгүй.
-- =====================================================================
ALTER TABLE users ADD COLUMN IF NOT EXISTS org_category VARCHAR(30) NULL;
ALTER TABLE users DROP CONSTRAINT IF EXISTS users_org_category_check;
ALTER TABLE users ADD CONSTRAINT users_org_category_check
  CHECK (org_category IS NULL OR org_category IN ('clinic', 'grooming', 'boarding', 'shop'));
