-- Migration 021: Allow work_orders.ship_date to be NULL.
-- Formerly 013_ship_date_nullable_asap.sql, which collided with 013_schema_migrations.sql.
-- Idempotent: databases that already applied the old 013 file (or got ship_asap from 014)
-- will run this as a no-op. The ship_asap column is handled by 014_ship_asap.sql.
-- Run against existing pands database:
--   npm run migrate 021_ship_date_nullable.sql

USE pands;

SET @is_nullable = (
  SELECT IS_NULLABLE FROM INFORMATION_SCHEMA.COLUMNS
  WHERE TABLE_SCHEMA = DATABASE()
    AND TABLE_NAME   = 'work_orders'
    AND COLUMN_NAME  = 'ship_date'
);
SET @sql = IF(@is_nullable = 'NO',
  'ALTER TABLE work_orders MODIFY COLUMN ship_date DATE NULL',
  'SELECT 1 -- ship_date already nullable, skipping'
);
PREPARE stmt FROM @sql;
EXECUTE stmt;
DEALLOCATE PREPARE stmt;
