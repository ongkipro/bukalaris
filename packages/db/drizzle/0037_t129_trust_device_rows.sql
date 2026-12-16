-- ===== T-129 (D-59): no trusted devices.
-- The auth hook refuses a verify request that asks for a trust cookie, so none can be created from now on. A sign-in still
-- renews a trust cookie whose `trust-device-*` verification row exists, and skips the code. This deletes every such row a
-- database already holds (one written before T-129, or carried in an older dump), so a stale cookie meets no row, the code
-- is asked for, and Better Auth expires the cookie.
SET LOCAL lock_timeout = '5s';--> statement-breakpoint
delete from "verification" where "identifier" like 'trust-device-%';
