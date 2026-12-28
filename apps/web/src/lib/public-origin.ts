import type { Locale } from '@/src/i18n/config';

/** Set only on the separate pilot app. */
export const isPilot = () => process.env.PILOT_AUTO_LOGIN === 'true';

/**
 * The address search engines should know this app by, or null when there is
 * none to give. Read it while answering a request: one image serves every
 * deployment, and WEB_ORIGIN is set when the container starts. The pilot is a
 * copy of the same homepage, so it never offers itself.
 */
export function publicOrigin(): string | null {
  if (isPilot() || !process.env.WEB_ORIGIN) return null;
  try {
    return new URL(process.env.WEB_ORIGIN).origin;
  } catch {
    return null;
  }
}

/** The homepage in each language. `/` picks one from the browser's settings. */
export function homeAddresses(origin: string): Record<Locale | 'x-default', string> {
  return { en: `${origin}/en`, ar: `${origin}/ar`, 'x-default': `${origin}/` };
}
