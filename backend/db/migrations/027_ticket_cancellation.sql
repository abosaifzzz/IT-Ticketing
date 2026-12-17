-- Ticket cancellation. Employees may cancel their own open tickets and engineers or managers any open ticket, always with a reason.
-- A cancelled ticket is final. Note: the migration runner splits on semicolons, so comments must not contain them.
ALTER TABLE tickets
  MODIFY COLUMN status ENUM('new', 'assigned', 'in_progress', 'pending', 'resolved', 'closed', 'reopened', 'cancelled') NOT NULL DEFAULT 'new',
  ADD COLUMN cancelled_at DATETIME(3) NULL AFTER reopened_at,
  ADD COLUMN cancellation_reason VARCHAR(2000) NULL AFTER cancelled_at,
  ADD COLUMN cancelled_by_name VARCHAR(160) NULL AFTER cancellation_reason,
  ADD COLUMN cancelled_by_role ENUM('employee', 'technician', 'manager') NULL AFTER cancelled_by_name;

ALTER TABLE ticket_history MODIFY COLUMN type ENUM('status', 'assignment', 'claim', 'technician_note', 'comment', 'resolution', 'confirmation', 'reopened', 'asset_withdrawal', 'cancellation') NOT NULL;

ALTER TABLE notification_events MODIFY type ENUM('new_ticket','ticket_assignment','ticket_resolved','ticket_reopened','asset_event','ticket_started','ticket_pending','ticket_cancelled') NOT NULL;
