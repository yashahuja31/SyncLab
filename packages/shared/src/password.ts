export const PASSWORD_MIN_LENGTH = 10;
export const PASSWORD_MAX_LENGTH = 128;

/** A short list of passwords that satisfy the length rule but are trivially guessable. */
const COMMON = new Set([
  'password123',
  'password1234',
  'qwertyuiop',
  '1234567890',
  '0123456789',
  'iloveyou123',
  'letmein1234',
  'welcome123',
  'administrator',
  'synclab123',
]);

export type PasswordContext = { username?: string; email?: string };

/**
 * Returns human-readable problems with a password (empty when acceptable). The policy follows
 * NIST SP 800-63B: a minimum length, a maximum to bound hashing cost, and a block list, with no
 * arbitrary composition rules.
 */
export function passwordProblems(password: string, ctx: PasswordContext = {}): string[] {
  const problems: string[] = [];
  if (password.length < PASSWORD_MIN_LENGTH) {
    problems.push(`Use at least ${PASSWORD_MIN_LENGTH} characters.`);
  }
  if (password.length > PASSWORD_MAX_LENGTH) {
    problems.push(`Use at most ${PASSWORD_MAX_LENGTH} characters.`);
  }
  const lower = password.toLowerCase();
  if (COMMON.has(lower) || /^(.)\1+$/.test(password)) {
    problems.push('This password is too easy to guess.');
  }
  const username = ctx.username?.toLowerCase();
  const emailLocal = ctx.email?.toLowerCase().split('@')[0];
  if (
    (username && lower.includes(username)) ||
    (emailLocal && emailLocal.length >= 3 && lower.includes(emailLocal))
  ) {
    problems.push('Do not include your username or email in the password.');
  }
  return problems;
}
