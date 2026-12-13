import {
  ContactPreference,
  FIELD_LIMITS,
  ITEM_CATEGORIES,
  ItemCategory,
  ReportType,
} from '../types/domain.js';

export interface ReportFormInput {
  type: ReportType;
  itemName: string;
  category: ItemCategory;
  description: string;
  dateTime: string;
  campusArea: string;
  approximateLat: number;
  approximateLng: number;
  primaryColor?: string;
  brandOrModel?: string;
  contactPreference: ContactPreference;
  contactValue?: string;
  hiddenCharacteristics: string;
  storageLocation?: string;
}

export interface ValidationResult {
  valid: boolean;
  errors: Record<string, string>;
}

export function sanitizeText(value: string, maxLen: number): string {
  const cleaned = Array.from(value)
    .filter((ch) => {
      const code = ch.charCodeAt(0);
      return (code >= 32 && code !== 127) || code === 9 || code === 10 || code === 13;
    })
    .join('');
  return cleaned.trim().slice(0, maxLen);
}

export function sanitizeForPrompt(value: string, maxLen = 800): string {
  const cleaned = sanitizeText(value, maxLen)
    .replace(/<\/?untrusted_user_input>/gi, '')
    .replace(/```/g, '');
  return `<untrusted_user_input>${cleaned}</untrusted_user_input>`;
}

export function validateReportInput(input: ReportFormInput): ValidationResult {
  const errors: Record<string, string> = {};
  const itemName = input.itemName?.trim() ?? '';
  const description = input.description?.trim() ?? '';
  const campusArea = input.campusArea?.trim() ?? '';
  const hidden = input.hiddenCharacteristics?.trim() ?? '';

  if (itemName.length < FIELD_LIMITS.itemNameMin || itemName.length > FIELD_LIMITS.itemNameMax) {
    errors.itemName = `Item name must be between ${FIELD_LIMITS.itemNameMin} and ${FIELD_LIMITS.itemNameMax} characters.`;
  }

  if (!ITEM_CATEGORIES.includes(input.category)) {
    errors.category = 'Select a valid item category.';
  }

  if (
    description.length < FIELD_LIMITS.descriptionMin ||
    description.length > FIELD_LIMITS.descriptionMax
  ) {
    errors.description = `Description must be between ${FIELD_LIMITS.descriptionMin} and ${FIELD_LIMITS.descriptionMax} characters.`;
  }

  if (!input.dateTime || Number.isNaN(Date.parse(input.dateTime))) {
    errors.dateTime = 'Provide a valid date and time.';
  }

  if (
    campusArea.length < FIELD_LIMITS.campusAreaMin ||
    campusArea.length > FIELD_LIMITS.campusAreaMax
  ) {
    errors.campusArea = `Campus building or area must be between ${FIELD_LIMITS.campusAreaMin} and ${FIELD_LIMITS.campusAreaMax} characters.`;
  }

  if (
    typeof input.approximateLat !== 'number' ||
    Number.isNaN(input.approximateLat) ||
    input.approximateLat < -90 ||
    input.approximateLat > 90 ||
    typeof input.approximateLng !== 'number' ||
    Number.isNaN(input.approximateLng) ||
    input.approximateLng < -180 ||
    input.approximateLng > 180
  ) {
    errors.location = 'Select a valid campus location on the map or zone selector.';
  }

  if (hidden.length < 4 || hidden.length > FIELD_LIMITS.hiddenCharacteristicsMax) {
    errors.hiddenCharacteristics = `Hidden verification characteristic must be 4–${FIELD_LIMITS.hiddenCharacteristicsMax} characters (kept private for ownership checks).`;
  }

  if (
    input.type === 'found' &&
    (input.storageLocation?.trim().length ?? 0) > FIELD_LIMITS.storageLocationMax
  ) {
    errors.storageLocation = `Storage location cannot exceed ${FIELD_LIMITS.storageLocationMax} characters.`;
  }

  if (input.contactPreference !== 'in_app' && !input.contactValue?.trim()) {
    errors.contactValue = 'Provide contact details for your selected contact preference.';
  }

  return {
    valid: Object.keys(errors).length === 0,
    errors,
  };
}

export const ALLOWED_IMAGE_MIME_TYPES = [
  'image/jpeg',
  'image/jpg',
  'image/png',
  'image/webp',
] as const;

export function validateImageFileMeta(file: { type: string; size: number; name?: string }): {
  valid: boolean;
  error?: string;
} {
  const normalizedType = (file.type || '').trim().toLowerCase();
  if (
    !ALLOWED_IMAGE_MIME_TYPES.includes(normalizedType as (typeof ALLOWED_IMAGE_MIME_TYPES)[number])
  ) {
    return { valid: false, error: 'Unsupported image format. Upload JPEG, PNG, or WebP.' };
  }
  if (file.size <= 0) {
    return { valid: false, error: 'Uploaded image file is empty.' };
  }
  if (file.size > FIELD_LIMITS.imageMaxBytes) {
    return { valid: false, error: 'Image exceeds the 5 MB upload limit.' };
  }
  return { valid: true };
}

export function generateReportCode(type: ReportType): string {
  const prefix = type === 'lost' ? 'LST' : 'FND';
  const timePart = Date.now().toString(36).toUpperCase().slice(-5);
  const randPart = Math.random()
    .toString(36)
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, '')
    .slice(0, 4)
    .padEnd(4, 'X');
  return `${prefix}-${timePart}-${randPart}`;
}

export function isDuplicateReportSubmission(
  candidate: { itemName: string; category: string; campusArea: string; type: ReportType },
  existing: Array<{
    itemName: string;
    category: string;
    campusArea: string;
    type: ReportType;
    createdAtMs: number;
  }>,
  nowMs = Date.now(),
  windowMs = 15 * 60 * 1000
): boolean {
  const normName = candidate.itemName.trim().toLowerCase();
  const normArea = candidate.campusArea.trim().toLowerCase();
  return existing.some(
    (item) =>
      item.type === candidate.type &&
      item.category === candidate.category &&
      item.itemName.trim().toLowerCase() === normName &&
      item.campusArea.trim().toLowerCase() === normArea &&
      nowMs - item.createdAtMs <= windowMs
  );
}
