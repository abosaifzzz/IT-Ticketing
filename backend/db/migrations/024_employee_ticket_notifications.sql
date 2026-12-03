-- Employee-facing ticket progress notifications: engineer assigned/started and ticket suspended.
-- Note: the migration runner splits on semicolons, so comments must not contain them.
ALTER TABLE notification_events MODIFY type ENUM('new_ticket','ticket_assignment','ticket_resolved','ticket_reopened','asset_event','ticket_started','ticket_pending') NOT NULL;
