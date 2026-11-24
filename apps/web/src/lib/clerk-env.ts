/**
 * Optional Clerk sign-in (D25). Enabled at build time by VITE_CLERK_PUBLISHABLE_KEY in the root
 * .env. Without it, SyncLab uses its own built-in accounts only and makes no third-party requests.
 */
const raw = (import.meta.env.VITE_CLERK_PUBLISHABLE_KEY as string | undefined)?.trim() ?? '';

export const CLERK_PUBLISHABLE_KEY = /^pk_(test|live)_/.test(raw) ? raw : '';
export const clerkEnabled = CLERK_PUBLISHABLE_KEY !== '';
