import type { ExtractResult } from '../shared/types';
import { parseEmail } from './verify/syntax';

const CANDIDATE = /(?:mailto:)?[^\s<>"'()[\]{},;\\]+@[^\s<>"'()[\]{},;\\]+/gi;

function cleanCandidate(raw: string) {
  return raw.replace(/^[<("'\[]+/, '').replace(/[>)"'\].,;:!?]+$/g, '').trim();
}

export function extractFromText(input: string): ExtractResult {
  const text = input.replace(/^\uFEFF/, '');
  const seen = new Set<string>();
  const emails: string[] = [];
  let found = 0;
  let extracted = 0;
  let duplicates = 0;
  let invalid = 0;

  for (const match of text.matchAll(CANDIDATE)) {
    const raw = cleanCandidate(match[0]);
    if (!raw.includes('@')) continue;
    found++;
    const parsed = parseEmail(raw);
    if (!parsed.ok) { invalid++; continue; }
    extracted++;
    if (seen.has(parsed.email)) { duplicates++; continue; }
    seen.add(parsed.email);
    emails.push(parsed.email);
  }

  emails.sort((a, b) => a.localeCompare(b));
  return { emails, found, extracted, unique: emails.length, duplicates, invalid };
}
