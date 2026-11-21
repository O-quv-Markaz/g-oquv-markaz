import { randomInt } from "node:crypto";

const LOWER = "abcdefghjkmnpqrstuvwxyz"; // no i, l, o
const UPPER = "ABCDEFGHJKLMNPQRSTUVWXYZ"; // no I, O
const DIGIT = "23456789"; // no 0, 1
const SYMBOL = "-_#@!";
const ALL = LOWER + UPPER + DIGIT;

const pick = (set: string) => set[randomInt(set.length)]!;

/** Strong, easy-to-read one-time password: 12 chars with lower, upper, digit and a symbol. */
export function generateTempPassword(length = 12): string {
  const chars = [pick(LOWER), pick(UPPER), pick(DIGIT), pick(SYMBOL)];
  while (chars.length < length) chars.push(pick(ALL));
  for (let i = chars.length - 1; i > 0; i--) {
    const j = randomInt(i + 1);
    [chars[i], chars[j]] = [chars[j]!, chars[i]!];
  }
  return chars.join("");
}
