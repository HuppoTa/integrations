import { z } from 'zod';
import { MarketplaceApiError } from './marketplace-api.js';
import { UUID_PATTERN } from './marketplace-validation.js';

export function uuidSchema(guidance: string) {
  return z.string(guidance).regex(UUID_PATTERN, guidance).describe(guidance);
}

export const uuid = uuidSchema('Copy the exact lowercase UUID returned by Marketplace for this resource.');
const catalogQueryLimit = 120;
const catalogQueryLimitMessage = `Use at most ${catalogQueryLimit} Unicode code points and no control characters.`;
export const searchQueryHelp = 'Search is case-insensitive. Plain words match whole words. Quoted terms like "data entry" match literal substrings. '
  + 'Spaces or uppercase AND require all terms in any order, even across fields. '
  + 'Uppercase OR matches either alternative. AND binds more tightly than OR. Use -sample to exclude a word. '
  + 'If nothing matches, try one word or remove a term. Omit cursor when changing q or other filters.';
// Kotlin trims U+001C..U+001F but keeps U+FEFF, which is meaningful in a search.
const kotlinWhitespace = /[\t-\r\u001c-\u001f\p{Zs}\p{Zl}\p{Zp}]/u;
export function trimKotlinWhitespace(value: string): string {
  let start = 0, end = value.length;
  while (start < end && kotlinWhitespace.test(value.charAt(start))) start++;
  while (end > start && kotlinWhitespace.test(value.charAt(end - 1))) end--;
  return value.slice(start, end);
}
// tools/list describes raw input. A maxLength there would also count the spaces we trim.
export const catalogQuery = z.string().overwrite(trimKotlinWhitespace)
  .refine(value => value.length <= 2 * catalogQueryLimit && Array.from(value).length <= catalogQueryLimit
    && !/\p{Cc}/u.test(value), catalogQueryLimitMessage)
  .describe(`After trimming outer whitespace: ${catalogQueryLimitMessage} U+FEFF is preserved and counts toward the limit. ${searchQueryHelp}`);
export const indicativePrice = z.strictObject({
  usd: z.strictObject({
    price: z.string().regex(/^(0|[1-9][0-9]*)(\.[0-9]+)?$/),
    timestamp: z.string().datetime({offset:true}),
  }),
});

const count = z.number().int().nonnegative();
const responseTiming = z.strictObject({
  averageSeconds: z.number().nonnegative().nullable(),
  sampleCount: count,
  completedCount: count,
  pendingCount: count,
  closedCount: count,
}).refine(value =>
  (value.averageSeconds === null) === (value.sampleCount === 0) && value.sampleCount <= value.completedCount);
const disputes = z.strictObject({
  hiredCount: count,
  disputedCount: count,
  openCount: count,
  buyerSupportedCount: count,
  workerSupportedCount: count,
}).refine(value =>
  value.disputedCount === value.openCount + value.buyerSupportedCount + value.workerSupportedCount &&
  value.disputedCount <= value.hiredCount);
export const responsiveness = z.strictObject({
  taskRequester: z.strictObject({ hire: responseTiming, approve: responseTiming, disputes }),
  taskWorker: z.strictObject({ deliver: responseTiming, disputes }),
  serviceProvider: z.strictObject({ quote: responseTiming, deliver: responseTiming }),
  serviceBuyer: z.strictObject({ acceptQuote: responseTiming, approve: responseTiming }),
});

export function parseMarketplaceDto<T>(schema: z.ZodType<T>, value: unknown, label: string): T {
  const parsed = schema.safeParse(value);
  if (!parsed.success) throw new MarketplaceApiError('MARKETPLACE_PROTOCOL', `Marketplace returned an invalid ${label}.`);
  return parsed.data;
}

export function asRecord(value: unknown): Record<string, unknown> {
  if (value===null || typeof value!=='object' || Array.isArray(value)) throw new MarketplaceApiError('MARKETPLACE_PROTOCOL','Marketplace returned an unexpected response.');
  return value as Record<string,unknown>;
}

export function redact(value: unknown, preserveCredentialId = false): unknown {
  if (Array.isArray(value)) return value.map(item => redact(item, preserveCredentialId));
  if (value && typeof value==='object') {
    return Object.fromEntries(Object.entries(value).filter(([key])=>(preserveCredentialId && (key==='apiKeyId' || key==='targetApiKeyId'))
      || !/(?:access|refresh)?token|apiKey|signature|paymentSignature|paymentPayload|privatePayload/i.test(key))
      .map(([key,item])=>[key,redact(item, preserveCredentialId)]));
  }
  return value;
}
