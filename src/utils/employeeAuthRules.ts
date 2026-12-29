export const SELF_SERVICE_PROFILE_FIELDS = [
  'bloodType',
  'mobileNumber',
  'email',
  'residentialAddress',
  'emergencyContactName',
  'emergencyContactRelation',
  'emergencyContactPhone',
] as const;

export type SelfServiceProfileField = (typeof SELF_SERVICE_PROFILE_FIELDS)[number];

export function normalizeLoginIdentifier(raw: string): string {
  return String(raw || '')
    .trim()
    .toLowerCase()
    .slice(0, 120);
}

export function normalizeEmail(raw: string): string {
  const email = String(raw || '').trim().toLowerCase().slice(0, 180);
  if (!email) return '';
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return '';
  return email;
}

export function suggestEmployeeUsername(empNo: string, fullName: string, fallbackKey: string): string {
  const cleanEmp = String(empNo || '')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9._-]+/g, '');
  if (cleanEmp.length >= 3) return cleanEmp.slice(0, 40);

  const cleanName = String(fullName || '')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '.')
    .replace(/^\.+|\.+$/g, '');
  if (cleanName.length >= 3) return cleanName.slice(0, 40);

  return String(fallbackKey || 'employee')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9._-]+/g, '')
    .slice(0, 40) || 'employee';
}

export function validateEmployeeUsername(raw: string): { ok: boolean; value: string; error?: string } {
  const value = normalizeLoginIdentifier(raw);
  if (value.length < 3 || value.length > 60) {
    return { ok: false, value, error: 'Username must be 3 to 60 characters.' };
  }
  if (!/^[a-z0-9._@-]+$/.test(value)) {
    return {
      ok: false,
      value,
      error: 'Username may only contain letters, numbers, dots, underscores, hyphens, or @.',
    };
  }
  return { ok: true, value };
}

export function validateEmployeePassword(raw: string): { ok: boolean; error?: string } {
  const pwd = String(raw || '');
  if (pwd.length < 8) {
    return { ok: false, error: 'Password must be at least 8 characters long.' };
  }
  if (pwd.length > 128) {
    return { ok: false, error: 'Password must be 128 characters or fewer.' };
  }
  return { ok: true };
}

export function pickSelfServiceProfileFields(
  input: Record<string, unknown>
): Partial<Record<SelfServiceProfileField, string>> {
  const result: Partial<Record<SelfServiceProfileField, string>> = {};
  for (const field of SELF_SERVICE_PROFILE_FIELDS) {
    if (input[field] !== undefined) {
      const maxLen = field === 'residentialAddress' ? 300 : field === 'email' ? 160 : 80;
      const val = String(input[field] ?? '').trim().slice(0, maxLen);
      result[field] = field === 'email' && val ? normalizeEmail(val) : val;
    }
  }
  return result;
}
