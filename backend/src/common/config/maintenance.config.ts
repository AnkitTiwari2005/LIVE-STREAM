/**
 * Central toggle for temporary site-wide maintenance mode.
 *
 * Flip `MAINTENANCE_DEFAULT_ENABLED` to `false` (or set `MAINTENANCE_MODE=false`
 * in Hostinger environment settings) to bring the platform back online cleanly.
 */
export const MAINTENANCE_DEFAULT_ENABLED = false;

const TRUE_VALUES = new Set(['1', 'true', 'yes', 'on']);
const FALSE_VALUES = new Set(['0', 'false', 'no', 'off']);

/**
 * Resolves whether temporary maintenance mode is active.
 * Explicit `MAINTENANCE_MODE` environment values override `MAINTENANCE_DEFAULT_ENABLED`.
 */
export function isMaintenanceModeEnabled(env: NodeJS.ProcessEnv = process.env): boolean {
  const raw = (env.MAINTENANCE_MODE || '').trim().toLowerCase();
  if (raw) {
    if (TRUE_VALUES.has(raw)) return true;
    if (FALSE_VALUES.has(raw)) return false;
  }
  return MAINTENANCE_DEFAULT_ENABLED;
}
