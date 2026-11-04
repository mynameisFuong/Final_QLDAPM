-- Add the platform-level role without changing existing accounts. Promote the
-- desired account explicitly after deploy (see README) so a migration never
-- grants global access to an arbitrary user.
ALTER TABLE `users`
  MODIFY `role` ENUM('superadmin', 'admin', 'member') NOT NULL DEFAULT 'member';
