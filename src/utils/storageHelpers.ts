import { FIELD_LIMITS } from '../types/domain.js';

export class StorageUploadError extends Error {
  readonly code: string;
  readonly serverResponse?: string;

  constructor(
    code: string,
    message: string,
    options?: { cause?: unknown; serverResponse?: string }
  ) {
    super(message, { cause: options?.cause });
    this.name = 'StorageUploadError';
    this.code = code;
    this.serverResponse = options?.serverResponse;
  }
}

export interface MappedStorageError {
  code: string;
  userMessage: string;
  serverResponse?: string;
  isBucketMissingSuspected: boolean;
}

const KNOWN_STORAGE_CODE_RE = /storage\/[a-z0-9-]+/i;

export function buildReportStoragePath(
  uid: string,
  originalFileName: string,
  timestampMs = Date.now()
): string {
  const safeUid = uid.replace(/[^a-zA-Z0-9_-]/g, '');
  if (!safeUid) {
    throw new StorageUploadError(
      'storage/unauthenticated',
      'Sign in with a verified account before uploading item photographs.'
    );
  }

  const tsPart = String(Math.max(0, Math.floor(timestampMs)));
  const maxBaseLength = Math.max(12, 100 - tsPart.length - 1);
  const trimmedName = (originalFileName || 'photo.jpg').trim() || 'photo.jpg';
  const sanitized = trimmedName.replace(/[^a-zA-Z0-9._-]/g, '_').replace(/\.{2,}/g, '.');
  const clipped = (sanitized || 'photo.jpg').slice(0, maxBaseLength);
  const finalFileName = `${tsPart}_${clipped}`.slice(0, 100);
  return `lost-found/${safeUid}/${finalFileName}`;
}

export function decodeBase64ToBytes(
  base64OrDataUrl: string,
  maxBytes = FIELD_LIMITS.imageMaxBytes
): Uint8Array {
  const stripped = base64OrDataUrl.includes(',')
    ? base64OrDataUrl.split(',')[1] || ''
    : base64OrDataUrl;
  const cleaned = stripped.trim();
  if (!cleaned) {
    throw new StorageUploadError('storage/invalid-argument', 'Uploaded image file is empty.');
  }

  let binary: string;
  try {
    binary = atob(cleaned);
  } catch (err) {
    throw new StorageUploadError(
      'storage/invalid-argument',
      'Uploaded image could not be decoded. Please select a valid JPEG, PNG, or WebP photograph.',
      { cause: err }
    );
  }

  if (binary.length === 0) {
    throw new StorageUploadError('storage/invalid-argument', 'Uploaded image file is empty.');
  }
  if (binary.length > maxBytes) {
    throw new StorageUploadError(
      'storage/invalid-argument',
      'Compressed image exceeds the 5 MB upload limit. Please select a smaller photograph.'
    );
  }

  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

export function extractFirebaseStorageErrorDetails(error: unknown): {
  code: string;
  rawMessage: string;
  serverResponse?: string;
} {
  let code = '';
  let serverResponse: string | undefined;

  if (error && typeof error === 'object') {
    const errObj = error as {
      code?: unknown;
      message?: unknown;
      serverResponse?: unknown;
      customData?: { serverResponse?: unknown };
    };
    if (typeof errObj.code === 'string' && errObj.code.trim()) {
      code = errObj.code.trim().toLowerCase();
    }
    if (typeof errObj.customData?.serverResponse === 'string' && errObj.customData.serverResponse) {
      serverResponse = errObj.customData.serverResponse;
    } else if (typeof errObj.serverResponse === 'string' && errObj.serverResponse) {
      serverResponse = errObj.serverResponse;
    }
  }

  const rawMessage =
    error instanceof Error ? error.message : typeof error === 'string' ? error : '';
  if (!code) {
    const match = rawMessage.match(KNOWN_STORAGE_CODE_RE);
    if (match) {
      code = match[0].toLowerCase();
    } else if (
      /network-request-failed|failed to fetch|networkerror|err_network|client is offline|offline/i.test(
        rawMessage
      )
    ) {
      code = 'storage/network-error';
    } else {
      code = 'storage/unknown';
    }
  }

  return { code, rawMessage, serverResponse };
}

export function mapFirebaseStorageError(error: unknown): MappedStorageError {
  const { code, rawMessage, serverResponse } = extractFirebaseStorageErrorDetails(error);
  const combinedServerText = `${rawMessage} ${serverResponse || ''}`;
  const isBucketMissingSuspected =
    code === 'storage/bucket-not-found' ||
    code === 'storage/project-not-found' ||
    (code === 'storage/unknown' &&
      (!serverResponse ||
        /(404|not found|bucket.*does not exist|no such bucket|service account|precondition|unknown error)/i.test(
          combinedServerText
        )));

  switch (code) {
    case 'storage/unauthorized':
      return {
        code,
        userMessage:
          'Permission denied while uploading photograph. Ensure you are signed in with a verified account and the image is a JPEG, PNG, or WebP file under 5 MB.',
        serverResponse,
        isBucketMissingSuspected: false,
      };
    case 'storage/unauthenticated':
      return {
        code,
        userMessage:
          'Your authentication session expired or your email is unverified. Sign in again before uploading.',
        serverResponse,
        isBucketMissingSuspected: false,
      };
    case 'storage/retry-limit-exceeded':
      return {
        code,
        userMessage:
          'Image upload timed out due to a slow or unstable network connection. Please retry or submit without a photo.',
        serverResponse,
        isBucketMissingSuspected: false,
      };
    case 'storage/canceled':
      return {
        code,
        userMessage:
          'Image upload was cancelled before completion. Your draft details are preserved.',
        serverResponse,
        isBucketMissingSuspected: false,
      };
    case 'storage/quota-exceeded':
      return {
        code,
        userMessage:
          'Storage quota exceeded for this project. Submit the report without a photograph or contact an administrator.',
        serverResponse,
        isBucketMissingSuspected: false,
      };
    case 'storage/bucket-not-found':
    case 'storage/project-not-found':
      return {
        code,
        userMessage:
          'Photo storage is not yet initialized for this project. Enable Firebase Storage and deploy storage.rules, or submit the report without a photograph.',
        serverResponse,
        isBucketMissingSuspected: true,
      };
    case 'storage/network-error':
      return {
        code,
        userMessage:
          'Network error interrupted photograph upload. Check your connection and retry, or submit without a photo.',
        serverResponse,
        isBucketMissingSuspected: false,
      };
    case 'storage/invalid-argument':
    case 'storage/invalid-checksum':
      return {
        code,
        userMessage:
          'The selected photograph could not be verified for upload. Please choose another JPEG, PNG, or WebP file.',
        serverResponse,
        isBucketMissingSuspected: false,
      };
    case 'storage/unknown':
    default:
      return {
        code,
        userMessage: isBucketMissingSuspected
          ? 'Firebase Storage is not yet enabled or storage.rules are not deployed for this project. Enable Storage in Firebase Console (Build > Storage > Get started) or submit your report without a photograph below.'
          : 'Unable to upload photograph to Firebase Storage due to an unexpected server error. Please retry or submit without a photo.',
        serverResponse,
        isBucketMissingSuspected,
      };
  }
}

const RECOVERABLE_STORAGE_CODES = new Set([
  'storage/unknown',
  'storage/bucket-not-found',
  'storage/project-not-found',
  'storage/quota-exceeded',
  'storage/retry-limit-exceeded',
  'storage/network-error',
  'storage/unauthorized',
]);

export function isRecoverableWithoutPhoto(error: unknown): boolean {
  if (error instanceof StorageUploadError) {
    return RECOVERABLE_STORAGE_CODES.has(error.code);
  }
  const { code } = extractFirebaseStorageErrorDetails(error);
  return RECOVERABLE_STORAGE_CODES.has(code);
}
