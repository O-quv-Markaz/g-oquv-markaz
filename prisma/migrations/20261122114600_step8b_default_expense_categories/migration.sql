-- Default expense categories (names are translated in the UI from the key). "salaries" is system-managed (payroll).
INSERT INTO "ExpenseCategory" ("id", "key", "name", "isDefault", "isActive", "createdAt") VALUES
  ('cat_rent', 'rent', NULL, true, true, CURRENT_TIMESTAMP),
  ('cat_utilities', 'utilities', NULL, true, true, CURRENT_TIMESTAMP),
  ('cat_internet', 'internet', NULL, true, true, CURRENT_TIMESTAMP),
  ('cat_salaries', 'salaries', NULL, true, true, CURRENT_TIMESTAMP),
  ('cat_marketing', 'marketing', NULL, true, true, CURRENT_TIMESTAMP),
  ('cat_materials', 'materials', NULL, true, true, CURRENT_TIMESTAMP),
  ('cat_equipment', 'equipment', NULL, true, true, CURRENT_TIMESTAMP),
  ('cat_repairs', 'repairs', NULL, true, true, CURRENT_TIMESTAMP),
  ('cat_taxes', 'taxes', NULL, true, true, CURRENT_TIMESTAMP),
  ('cat_other', 'other', NULL, true, true, CURRENT_TIMESTAMP);
