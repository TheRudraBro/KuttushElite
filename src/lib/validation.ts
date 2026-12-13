import { z } from 'zod';

export const NAME_RE = /^[A-Za-z][A-Za-z .'-]{0,11}$/;
export const FULL_NAME_RE = /^[\p{L}][\p{L}\s.'-]{1,59}$/u;
export const NUMBER_RE = /^(?:[0-9]|[1-9][0-9])$/;
export const PHONE_RE = /^(?:\+?88)?01[3-9]\d{8}$/;
export const TRX_RE = /^[A-Za-z0-9]{8,14}$/;

const UNSAFE_MARKUP_RE = /<[^>]*>|[<>]|javascript:|data:|vbscript:|on\w+\s*=|&#/i;

export function isSafeText(value: string): boolean {
  return !UNSAFE_MARKUP_RE.test(value);
}

const safeText = (min: number, max: number, minMsg: string) =>
  z
    .string()
    .trim()
    .min(min, minMsg)
    .max(max, `Maximum ${max} characters allowed`)
    .refine((v) => isSafeText(v), {
      message: 'HTML tags, script tags, or unsafe characters (<, >) are not allowed.',
    });

export const BLOCKED_EMAIL_DOMAINS = new Set([
  'tempmail.com',
  'temp-mail.org',
  'temp-mail.io',
  '10minutemail.com',
  '10minutemail.net',
  'mailinator.com',
  'yopmail.com',
  'yopmail.fr',
  'yopmail.net',
  'guerrillamail.com',
  'guerrillamail.net',
  'guerrillamail.org',
  'sharklasers.com',
  'throwawaymail.com',
  'fakeinbox.com',
  'trashmail.com',
  'getnada.com',
  'dispostable.com',
  'maildrop.cc',
  'mintemail.com',
  'emailondeck.com',
  'mohmal.com',
  'trash-mail.com',
  'mytemp.email',
  'example.com',
  'example.org',
  'example.net',
  'test.com',
  'fake.com',
  'invalid.com',
]);

export function validateEmailAddress(email: string): string | null {
  const cleaned = email.trim().toLowerCase();
  const parts = cleaned.split('@');
  if (parts.length !== 2 || !parts[0] || !parts[1]) {
    return 'Enter a valid email address.';
  }
  const domain = parts[1];
  if (!domain.includes('.') || domain.startsWith('.') || domain.endsWith('.') || domain.includes('..')) {
    return 'Enter a valid email domain.';
  }
  const tld = domain.split('.').pop() || '';
  if (tld.length < 2) {
    return 'Enter a valid email domain.';
  }
  if (BLOCKED_EMAIL_DOMAINS.has(domain)) {
    return 'Disposable, temporary, or fake email addresses are not allowed.';
  }
  return null;
}

export const nameField = z.string().trim().regex(NAME_RE, 'Use 1 to 12 letters (spaces, . \' - allowed).');
export const numberField = z.string().trim().regex(NUMBER_RE, 'Enter a number from 0 to 99.');

export const customizeSchema = z
  .object({
    sleeve: z.enum(['half', 'full']),
    size: z.string().min(1, 'Choose a size'),
    mode: z.enum(['none', 'imported', 'custom']),
    importedId: z.string().optional(),
    customName: z.string().optional(),
    customNumber: z.string().optional(),
    patchIds: z.array(z.string()),
    quantity: z.number().int().min(1).max(10),
  })
  .superRefine((v, ctx) => {
    if (v.mode === 'imported' && !v.importedId) ctx.addIssue({ code: 'custom', path: ['importedId'], message: 'Choose a player' });
    if (v.mode === 'custom') {
      if (!NAME_RE.test((v.customName ?? '').trim())) ctx.addIssue({ code: 'custom', path: ['customName'], message: 'Use 1 to 12 letters (spaces, . \' - allowed).' });
      if (!NUMBER_RE.test((v.customNumber ?? '').trim())) ctx.addIssue({ code: 'custom', path: ['customNumber'], message: 'Enter a number from 0 to 99.' });
    }
  });
export type CustomizeValues = z.infer<typeof customizeSchema>;

export const customerSchema = z.object({
  fullName: z
    .string()
    .trim()
    .min(2, 'Enter your full name')
    .max(60, 'Full name must be 60 characters or less')
    .refine((v) => isSafeText(v), {
      message: 'HTML or script tags are not allowed in your name.',
    })
    .refine((v) => FULL_NAME_RE.test(v), {
      message: 'Enter a valid name using letters, spaces, dots (.), hyphens (-), or apostrophes only.',
    }),
  phone: z.string().trim().regex(PHONE_RE, 'Enter a valid Bangladesh mobile number, e.g. 017XXXXXXXX'),
  email: z
    .string()
    .trim()
    .email('Enter a valid email')
    .refine((v) => validateEmailAddress(v) === null, {
      message: 'Please use a valid, non-disposable email address',
    }),
});
export const addressSchema = z.object({
  division: safeText(1, 50, 'Choose a division'),
  district: safeText(1, 50, 'Choose a district'),
  thana: safeText(2, 80, 'Enter your thana or upazila'),
  road: safeText(2, 120, 'Enter road or area'),
  house: safeText(1, 80, 'Enter house number or building'),
  instructions: z
    .string()
    .trim()
    .max(300, 'Instructions must be 300 characters or less')
    .refine((v) => !v || isSafeText(v), {
      message: 'HTML or script tags are not allowed in instructions.',
    })
    .optional(),
});
export const paymentSchema = z.object({
  transactionId: z.string().trim().regex(TRX_RE, 'Enter the bKash transaction ID (8 to 14 letters and numbers).'),
});
export const checkoutSchema = customerSchema.merge(addressSchema).merge(paymentSchema);
export type CheckoutValues = z.infer<typeof checkoutSchema>;