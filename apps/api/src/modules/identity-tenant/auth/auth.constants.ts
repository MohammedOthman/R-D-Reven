export const ACCESS_TOKEN_COOKIE = 'access_token';
export const REFRESH_TOKEN_COOKIE = 'refresh_token';

export const ACCESS_TOKEN_TTL_SECONDS = 15 * 60; // 15 minutes
export const REFRESH_TOKEN_TTL_SECONDS = 30 * 24 * 60 * 60; // 30 days
export const PASSWORD_RESET_TTL_SECONDS = 60 * 60; // 1 hour
/**
 * How long a just-rotated refresh token still works for the other tabs that
 * were holding it. Long enough for a renewal whose answer crawls back over a
 * bad connection: until it arrives, every other tab still sends the old one.
 */
export const REFRESH_ROTATION_GRACE_SECONDS = 60;
