-- Asset groups become reusable templates (for example a complete computer setup = 1 case + 1 keyboard + 1 mouse + 1 monitor).
-- A TEMPLATE lists asset types and quantities and holds no units or custody.
-- Each assignment of a template creates a SETUP row whose members are the units taken from the shared inventory.
-- Returning a SETUP puts every unit back into inventory. BUNDLE keeps the earlier behavior for groups that already hold units.
-- Note: the migration runner splits on semicolons, so comments must not contain them.
ALTER TABLE am_workstations
  ADD COLUMN group_kind ENUM('BUNDLE','TEMPLATE','SETUP') NOT NULL DEFAULT 'BUNDLE',
  ADD COLUMN template_id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NULL,
  ADD COLUMN created_at DATETIME(3) NULL,
  ADD CONSTRAINT am_workstations_template_fk FOREIGN KEY (template_id) REFERENCES am_workstations(id),
  ADD INDEX am_workstations_template_idx (template_id, archived_at);

UPDATE am_workstations w SET w.group_kind = 'TEMPLATE'
  WHERE w.employee_id IS NULL AND w.department_id IS NULL
    AND NOT EXISTS (SELECT 1 FROM am_assets a WHERE a.workstation_id = w.id)
    AND NOT EXISTS (SELECT 1 FROM am_group_components g WHERE g.group_id = w.id AND g.removed_at IS NULL);

CREATE TABLE am_group_template_items (
  id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin PRIMARY KEY,
  group_id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  category_id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  quantity INT UNSIGNED NOT NULL,
  created_by CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NULL,
  created_at DATETIME(3) NOT NULL,
  UNIQUE KEY uq_group_template_item (group_id, category_id),
  CONSTRAINT am_group_template_items_quantity_ck CHECK (quantity BETWEEN 1 AND 100),
  FOREIGN KEY (group_id) REFERENCES am_workstations(id),
  FOREIGN KEY (category_id) REFERENCES am_categories(id),
  FOREIGN KEY (created_by) REFERENCES users(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
