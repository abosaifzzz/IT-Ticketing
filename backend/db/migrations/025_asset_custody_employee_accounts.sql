-- Asset custody names employee login accounts, including accounts that never signed in.
-- Each chosen account gets a linked custodian record in employee_directory with the same ID as the account,
-- so the existing asset, custody and group references and their history stay valid.
-- Most imported accounts have no department yet, so employee custody no longer requires one.
-- Note: the migration runner splits on semicolons, so comments must not contain them.
ALTER TABLE employee_directory
  MODIFY department_id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NULL,
  ADD COLUMN user_id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NULL,
  ADD UNIQUE KEY employee_directory_user_uk (user_id),
  ADD CONSTRAINT employee_directory_user_fk FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE RESTRICT;
ALTER TABLE am_assets DROP CHECK am_assets_chk_1;
ALTER TABLE am_assets ADD CONSTRAINT am_assets_custodian_ck CHECK (
  (custodian_type='employee' AND employee_id IS NOT NULL)
  OR (custodian_type='department' AND employee_id IS NULL AND department_id IS NOT NULL)
  OR (custodian_type='none' AND employee_id IS NULL));
ALTER TABLE am_custody MODIFY department_id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NULL;
