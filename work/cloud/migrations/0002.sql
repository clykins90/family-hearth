ALTER TABLE devices ADD COLUMN current_version INTEGER;
ALTER TABLE devices ADD COLUMN update_status TEXT;
ALTER TABLE devices ADD COLUMN update_error TEXT;
ALTER TABLE devices ADD COLUMN update_reported_at INTEGER;
