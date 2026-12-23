CREATE UNIQUE INDEX users_single_system_admin ON users ((CASE WHEN role = 'admin' THEN 1 ELSE NULL END));
