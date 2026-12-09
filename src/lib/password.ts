/**
 * Password policy shared by the API and the admin UI.
 *
 * Keeping the rules in one module means the strength meter in the browser
 * cannot disagree with what the server will actually accept.
 */

export const MIN_PASSWORD_LENGTH = 10;

export type PasswordIssue = { field: string; message: string };

export type StrengthLevel = 'empty' | 'weak' | 'fair' | 'good' | 'strong';

export type Strength = {
  score: number; // 0–4
  level: StrengthLevel;
  label: string;
  /** Concrete suggestions, shown under the meter. */
  tips: string[];
};

/**
 * Validates the *new* password. Does not check the current one — that needs a
 * DB round-trip and belongs in the route handler.
 */
export function validateNewPassword(
  password: string,
  confirmation: string,
): { ok: true } | { ok: false; issues: PasswordIssue[] } {
  const issues: PasswordIssue[] = [];

  if (password.length < MIN_PASSWORD_LENGTH) {
    issues.push({
      field: 'newPassword',
      message: `Kata sandi minimal ${MIN_PASSWORD_LENGTH} karakter.`,
    });
  }
  if (password.length > 200) {
    issues.push({ field: 'newPassword', message: 'Kata sandi maksimal 200 karakter.' });
  }
  if (password !== confirmation) {
    issues.push({ field: 'confirmPassword', message: 'Konfirmasi kata sandi tidak cocok.' });
  }

  return issues.length ? { ok: false, issues } : { ok: true };
}

/**
 * Heuristic strength estimate.
 *
 * Length dominates (it is what actually resists brute force), with a modest
 * bonus for character-class variety and a penalty for obvious patterns.
 */
export function passwordStrength(password: string): Strength {
  if (!password) {
    return { score: 0, level: 'empty', label: 'Belum diisi', tips: [] };
  }

  let score = 0;
  const tips: string[] = [];

  if (password.length >= MIN_PASSWORD_LENGTH) score += 1;
  else tips.push(`Tambahkan ${MIN_PASSWORD_LENGTH - password.length} karakter lagi.`);

  if (password.length >= 14) score += 1;
  else if (password.length >= MIN_PASSWORD_LENGTH) tips.push('14 karakter atau lebih lebih aman.');

  const classes = [/[a-z]/, /[A-Z]/, /[0-9]/, /[^A-Za-z0-9]/].filter((re) => re.test(password)).length;
  if (classes >= 3) score += 1;
  else tips.push('Campur huruf besar, huruf kecil, dan angka.');

  if (classes === 4) score += 1;
  else if (!/[^A-Za-z0-9]/.test(password)) tips.push('Tambahkan simbol seperti ! # $ %.');

  // Obvious patterns are worth flagging even when the length is fine.
  if (/^(.)\1+$/.test(password) || /^(1234567890|password|qwerty)/i.test(password)) {
    score = Math.min(score, 1);
    tips.unshift('Hindari pola yang mudah ditebak.');
  }

  score = Math.max(0, Math.min(4, score));

  const levels: StrengthLevel[] = ['empty', 'weak', 'fair', 'good', 'strong'];
  const labels = ['Belum diisi', 'Lemah', 'Cukup', 'Bagus', 'Kuat'];

  return { score, level: levels[score], label: labels[score], tips: tips.slice(0, 2) };
}
