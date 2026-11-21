/** Strength score 0-4 used by the strength meter (UI only; server enforces min length). */
export function passwordStrength(pw: string): 0 | 1 | 2 | 3 | 4 {
  if (!pw) return 0;
  let score = 0;
  if (pw.length >= 8) score++;
  if (pw.length >= 12) score++;
  if (/[a-z]/.test(pw) && /[A-Z]/.test(pw)) score++;
  if (/\d/.test(pw) && /[^A-Za-z0-9]/.test(pw)) score++;
  else if (/\d/.test(pw) && pw.length >= 10) score++;
  return Math.min(4, score) as 0 | 1 | 2 | 3 | 4;
}
