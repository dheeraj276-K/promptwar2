import {
  addDoc,
  collection,
  doc,
  getDoc,
  getDocs,
  limit,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  Timestamp,
  updateDoc,
  where,
  type QueryDocumentSnapshot,
} from 'firebase/firestore';
import {
  deleteObject,
  getDownloadURL,
  ref,
  uploadBytesResumable,
  type UploadTaskSnapshot,
} from 'firebase/storage';
import type { User } from 'firebase/auth';
import {
  auth,
  db,
  handleFirestoreError,
  isStorageConfigured,
  OperationType,
  storage,
} from '../firebase';
import type {
  AiImageMetadata,
  AuditLog,
  ItemCategory,
  ItemReport,
  MatchRecord,
  NotificationRecord,
  RecoveryRecord,
  ReportPrivateDetails,
  ReportStatus,
  ReportType,
  VerificationRequest,
} from '../types/domain';
import { applyPublicLocationPrivacy } from '../utils/locationIntelligence';
import { resolveAuthorizedUserRole } from '../utils/authHelpers';
import {
  buildReportStoragePath,
  decodeBase64ToBytes,
  mapFirebaseStorageError,
  StorageUploadError,
} from '../utils/storageHelpers';
import {
  generateReportCode,
  sanitizeText,
  validateImageFileMeta,
  type ReportFormInput,
} from '../utils/validation';
import {
  buildAiMetadataPayload,
  buildMatchFirestorePayload,
  buildNotificationFirestorePayload,
  buildRecoveryFirestorePayload,
  buildReportUpdatePayload,
  buildVerificationFirestorePayload,
} from './firestorePayloads';

function tsToMs(val: unknown): number {
  if (val instanceof Timestamp) return val.toMillis();
  if (typeof val === 'number') return val;
  return Date.now();
}

function mapDatedDoc<T extends object>(
  d: QueryDocumentSnapshot
): T & {
  id: string;
  createdAtMs: number;
  updatedAtMs: number;
} {
  const raw = d.data();
  return {
    ...(raw as T),
    id: d.id,
    createdAtMs: tsToMs(raw.createdAt),
    updatedAtMs: tsToMs(raw.updatedAt),
  };
}

function mergeDualSnapshotDocs<T extends { id: string }>(
  firstDocs: QueryDocumentSnapshot[],
  secondDocs: QueryDocumentSnapshot[],
  mapper: (d: QueryDocumentSnapshot) => T
): T[] {
  const byId: Record<string, T> = {};
  for (const d of [...firstDocs, ...secondDocs]) {
    byId[d.id] = mapper(d);
  }
  return Object.values(byId);
}

export async function ensureUserProfile(user: User): Promise<'student' | 'admin'> {
  const userRef = doc(db, 'users', user.uid);
  const privateRef = doc(db, 'users', user.uid, 'private', 'profile');

  try {
    const snap = await getDoc(userRef);
    if (!snap.exists()) {
      await setDoc(userRef, {
        uid: user.uid,
        displayName: sanitizeText(
          user.displayName || user.email?.split('@')[0] || 'Campus User',
          80
        ),
        role: 'student',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
    const privSnap = await getDoc(privateRef);
    if (!privSnap.exists()) {
      await setDoc(privateRef, {
        uid: user.uid,
        email: sanitizeText(user.email || '', 160),
        updatedAt: serverTimestamp(),
      });
    }

    if (!user.emailVerified) {
      return 'student';
    }

    const tokenResult = await user.getIdTokenResult();
    if (tokenResult.claims?.admin === true) {
      return resolveAuthorizedUserRole({
        emailVerified: user.emailVerified,
        claims: tokenResult.claims,
      });
    }

    const adminSnap = await getDoc(doc(db, 'admins', user.uid));
    return resolveAuthorizedUserRole({
      emailVerified: user.emailVerified,
      claims: tokenResult.claims,
      adminDocExists: adminSnap.exists(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `users/${user.uid}`);
  }
}

export interface UploadReportImageResult {
  downloadUrl: string;
  storagePath: string;
}

export interface UploadReportImageOptions {
  onProgress?: (percent: number) => void;
  signal?: AbortSignal;
}

export async function uploadReportImage(
  file: File,
  compressedBase64: string,
  user: User,
  options?: UploadReportImageOptions
): Promise<UploadReportImageResult> {
  if (!auth.currentUser || auth.currentUser.uid !== user.uid) {
    throw new StorageUploadError(
      'storage/unauthenticated',
      'Sign in with your Google account before uploading item photographs.'
    );
  }
  if (!user.emailVerified) {
    throw new StorageUploadError(
      'storage/unauthenticated',
      'Please verify your email address before uploading item photographs.'
    );
  }
  if (!isStorageConfigured() || !storage.app.options.storageBucket) {
    throw new StorageUploadError(
      'storage/bucket-not-found',
      'Firebase Storage bucket is not configured for this project.'
    );
  }

  const metaCheck = validateImageFileMeta(file);
  if (!metaCheck.valid) {
    throw new StorageUploadError(
      'storage/invalid-argument',
      metaCheck.error || 'Invalid image file.'
    );
  }

  const bytes = decodeBase64ToBytes(compressedBase64);
  const storagePath = buildReportStoragePath(user.uid, file.name);
  const storageRef = ref(storage, storagePath);

  try {
    // Ensure a valid Firebase ID token is ready before uploading to Storage
    await user.getIdToken();
    if (options?.signal?.aborted) {
      throw new StorageUploadError(
        'storage/canceled',
        'Image upload was cancelled before completion. Your draft details are preserved.'
      );
    }

    options?.onProgress?.(0);

    const downloadUrl = await new Promise<string>((resolve, reject) => {
      const uploadTask = uploadBytesResumable(storageRef, bytes, {
        contentType: 'image/jpeg',
        customMetadata: {
          uploaderUid: user.uid,
          originalName: sanitizeText(file.name, 80),
        },
      });

      const onAbort = () => {
        uploadTask.cancel();
      };
      if (options?.signal) {
        options.signal.addEventListener('abort', onAbort, { once: true });
      }

      const cleanupSignal = () => {
        if (options?.signal) {
          options.signal.removeEventListener('abort', onAbort);
        }
      };

      uploadTask.on(
        'state_changed',
        (snapshot: UploadTaskSnapshot) => {
          if (snapshot.totalBytes > 0) {
            const pct = Math.min(
              100,
              Math.max(0, Math.round((snapshot.bytesTransferred / snapshot.totalBytes) * 100))
            );
            options?.onProgress?.(pct);
          }
        },
        (taskError) => {
          cleanupSignal();
          reject(taskError);
        },
        () => {
          cleanupSignal();
          options?.onProgress?.(100);
          getDownloadURL(uploadTask.snapshot.ref).then(resolve, reject);
        }
      );
    });

    if (!downloadUrl || typeof downloadUrl !== 'string') {
      throw new StorageUploadError(
        'storage/unknown',
        'Upload finished without a valid download URL.'
      );
    }

    return { downloadUrl, storagePath };
  } catch (err) {
    if (err instanceof StorageUploadError) {
      throw err;
    }
    const mapped = mapFirebaseStorageError(err);
    console.warn('Firebase Storage Upload Warning:', {
      code: mapped.code,
      storagePath,
      bucket: storage.app.options.storageBucket,
      serverResponse: mapped.serverResponse,
      message: err instanceof Error ? err.message : String(err),
    });
    throw new StorageUploadError(mapped.code, mapped.userMessage, {
      cause: err,
      serverResponse: mapped.serverResponse,
    });
  }
}

export async function deleteStorageObjectByPath(storagePath: string): Promise<void> {
  if (!storagePath || !auth.currentUser) return;
  await deleteObject(ref(storage, storagePath));
}

export async function createFirestoreReport(params: {
  user: User;
  input: ReportFormInput;
  imageUrl?: string;
  imageHash?: string;
  aiMetadata?: AiImageMetadata;
}): Promise<ItemReport> {
  const colName = params.input.type === 'lost' ? 'lostReports' : 'foundReports';
  const reportCode = generateReportCode(params.input.type);
  const approx = applyPublicLocationPrivacy(
    params.input.approximateLat,
    params.input.approximateLng
  );

  const publicPayload: Record<string, unknown> = {
    reportCode,
    reporterId: params.user.uid,
    reporterName: sanitizeText(
      params.user.displayName || params.user.email?.split('@')[0] || 'Student',
      80
    ),
    itemName: sanitizeText(params.input.itemName, 120),
    category: params.input.category,
    description: sanitizeText(params.input.description, 1200),
    dateTime: sanitizeText(params.input.dateTime, 40),
    campusArea: sanitizeText(params.input.campusArea, 120),
    approximateLat: approx.lat,
    approximateLng: approx.lng,
    status: 'open',
    visibility: 'campus',
    isDemo: false,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };

  if (params.imageUrl) publicPayload.imageUrl = sanitizeText(params.imageUrl, 500);
  if (params.imageHash) publicPayload.imageHash = sanitizeText(params.imageHash, 128);
  if (params.input.primaryColor)
    publicPayload.primaryColor = sanitizeText(params.input.primaryColor, 40);
  if (params.input.brandOrModel)
    publicPayload.brandOrModel = sanitizeText(params.input.brandOrModel, 80);
  if (params.aiMetadata) {
    publicPayload.aiMetadata = buildAiMetadataPayload(params.aiMetadata);
  }

  try {
    const refDoc = await addDoc(collection(db, colName), publicPayload);
    const privateRef = doc(db, colName, refDoc.id, 'private', 'details');
    await setDoc(privateRef, {
      reporterId: params.user.uid,
      contactPreference: params.input.contactPreference,
      contactValue: sanitizeText(params.input.contactValue || '', 120),
      hiddenCharacteristics: sanitizeText(params.input.hiddenCharacteristics, 600),
      storageLocation: sanitizeText(params.input.storageLocation || '', 200),
      updatedAt: serverTimestamp(),
    });

    await writeAuditLog({
      actorId: params.user.uid,
      actorEmail: params.user.email || '',
      action: `${params.input.type.toUpperCase()}_REPORT_CREATED`,
      targetCollection: colName,
      targetId: refDoc.id,
      summary: `Created ${params.input.type} report ${reportCode} for ${params.input.itemName}`,
    });

    const nowMs = Date.now();
    return {
      id: refDoc.id,
      type: params.input.type,
      reportCode,
      reporterId: params.user.uid,
      reporterName: publicPayload.reporterName as string,
      itemName: publicPayload.itemName as string,
      category: params.input.category,
      description: publicPayload.description as string,
      imageUrl: params.imageUrl,
      imageHash: params.imageHash,
      aiMetadata: params.aiMetadata,
      dateTime: publicPayload.dateTime as string,
      campusArea: publicPayload.campusArea as string,
      approximateLat: approx.lat,
      approximateLng: approx.lng,
      primaryColor: params.input.primaryColor,
      brandOrModel: params.input.brandOrModel,
      status: 'open',
      visibility: 'campus',
      isDemo: false,
      createdAtMs: nowMs,
      updatedAtMs: nowMs,
    };
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, colName);
  }
}

export async function fetchCampusReports(type: ReportType): Promise<ItemReport[]> {
  const colName = type === 'lost' ? 'lostReports' : 'foundReports';
  try {
    const q = query(
      collection(db, colName),
      where('visibility', '==', 'campus'),
      orderBy('createdAt', 'desc'),
      limit(60)
    );
    const snap = await getDocs(q);
    return snap.docs.map((d) => {
      const data = d.data();
      return {
        id: d.id,
        type,
        reportCode: String(data.reportCode || ''),
        reporterId: String(data.reporterId || ''),
        reporterName: String(data.reporterName || 'Student'),
        itemName: String(data.itemName || ''),
        category: data.category,
        description: String(data.description || ''),
        imageUrl: data.imageUrl ? String(data.imageUrl) : undefined,
        imageHash: data.imageHash ? String(data.imageHash) : undefined,
        aiMetadata: data.aiMetadata,
        dateTime: String(data.dateTime || ''),
        campusArea: String(data.campusArea || ''),
        approximateLat: Number(data.approximateLat || 0),
        approximateLng: Number(data.approximateLng || 0),
        primaryColor: data.primaryColor ? String(data.primaryColor) : undefined,
        brandOrModel: data.brandOrModel ? String(data.brandOrModel) : undefined,
        status: data.status as ReportStatus,
        visibility: data.visibility,
        isDemo: Boolean(data.isDemo),
        createdAtMs: tsToMs(data.createdAt),
        updatedAtMs: tsToMs(data.updatedAt),
      };
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, colName);
  }
}

export async function fetchReportPrivateDetails(
  type: ReportType,
  reportId: string
): Promise<ReportPrivateDetails | null> {
  const colName = type === 'lost' ? 'lostReports' : 'foundReports';
  const pathStr = `${colName}/${reportId}/private/details`;
  try {
    const snap = await getDoc(doc(db, colName, reportId, 'private', 'details'));
    if (!snap.exists()) return null;
    const d = snap.data();
    return {
      reporterId: String(d.reporterId),
      contactPreference: d.contactPreference,
      contactValue: d.contactValue ? String(d.contactValue) : undefined,
      hiddenCharacteristics: String(d.hiddenCharacteristics || ''),
      storageLocation: d.storageLocation ? String(d.storageLocation) : undefined,
      updatedAtMs: tsToMs(d.updatedAt),
    };
  } catch (err) {
    handleFirestoreError(err, OperationType.GET, pathStr);
  }
}

export async function updateFirestoreReportDetails(params: {
  report: ItemReport;
  updates: {
    itemName: string;
    category: ItemCategory;
    description: string;
    campusArea: string;
    primaryColor?: string;
    brandOrModel?: string;
  };
  user: User;
}): Promise<void> {
  const colName = params.report.type === 'lost' ? 'lostReports' : 'foundReports';
  try {
    await updateDoc(doc(db, colName, params.report.id), {
      ...buildReportUpdatePayload(params.updates),
      updatedAt: serverTimestamp(),
    });
    await writeAuditLog({
      actorId: params.user.uid,
      actorEmail: params.user.email || '',
      action: 'REPORT_EDITED',
      targetCollection: colName,
      targetId: params.report.id,
      summary: `Updated details on ${params.report.reportCode}`,
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `${colName}/${params.report.id}`);
  }
}

export async function updateReportStatus(
  type: ReportType,
  reportId: string,
  status: ReportStatus
): Promise<void> {
  const colName = type === 'lost' ? 'lostReports' : 'foundReports';
  try {
    await updateDoc(doc(db, colName, reportId), {
      status,
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `${colName}/${reportId}`);
  }
}

export async function saveMatchToFirestore(
  match: Omit<MatchRecord, 'id' | 'createdAtMs' | 'updatedAtMs'>
): Promise<string> {
  try {
    const docRef = await addDoc(collection(db, 'matches'), {
      ...buildMatchFirestorePayload(match),
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    return docRef.id;
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, 'matches');
  }
}

export async function fetchUserMatches(uid: string, isAdmin: boolean): Promise<MatchRecord[]> {
  try {
    if (isAdmin) {
      const snap = await getDocs(query(collection(db, 'matches'), limit(60)));
      return snap.docs.map((d) =>
        mapDatedDoc<Omit<MatchRecord, 'id' | 'createdAtMs' | 'updatedAtMs'>>(d)
      );
    }
    const [lostSnap, foundSnap] = await Promise.all([
      getDocs(query(collection(db, 'matches'), where('lostReporterId', '==', uid), limit(30))),
      getDocs(query(collection(db, 'matches'), where('foundReporterId', '==', uid), limit(30))),
    ]);
    return mergeDualSnapshotDocs(lostSnap.docs, foundSnap.docs, (d) =>
      mapDatedDoc<Omit<MatchRecord, 'id' | 'createdAtMs' | 'updatedAtMs'>>(d)
    );
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, 'matches');
  }
}

export async function fetchUserNotifications(uid: string): Promise<NotificationRecord[]> {
  try {
    const q = query(
      collection(db, 'notifications'),
      where('recipientId', '==', uid),
      orderBy('createdAt', 'desc'),
      limit(40)
    );
    const snap = await getDocs(q);
    return snap.docs.map((d) =>
      mapDatedDoc<Omit<NotificationRecord, 'id' | 'createdAtMs' | 'updatedAtMs'>>(d)
    );
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, 'notifications');
  }
}

export async function createNotificationInFirestore(
  draft: Omit<NotificationRecord, 'id' | 'createdAtMs' | 'updatedAtMs'>
): Promise<string> {
  try {
    const refDoc = await addDoc(collection(db, 'notifications'), {
      ...buildNotificationFirestorePayload(draft),
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    return refDoc.id;
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, 'notifications');
  }
}

export async function markNotificationRead(notificationId: string): Promise<void> {
  try {
    await updateDoc(doc(db, 'notifications', notificationId), {
      read: true,
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `notifications/${notificationId}`);
  }
}

export async function submitVerificationAndMarkMatch(
  verification: VerificationRequest
): Promise<void> {
  try {
    await setDoc(doc(db, 'verificationRequests', verification.id), {
      ...buildVerificationFirestorePayload(verification),
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    await updateDoc(doc(db, 'matches', verification.matchId), {
      status: 'verifying',
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `verificationRequests/${verification.id}`);
  }
}

export async function applyAdminVerificationDecision(params: {
  verification: VerificationRequest;
  decision: 'approved' | 'rejected';
  note: string;
  adminUser: User;
  recovery?: RecoveryRecord;
}): Promise<void> {
  try {
    await updateDoc(doc(db, 'verificationRequests', params.verification.id), {
      status: params.decision,
      reviewedBy: params.adminUser.uid,
      reviewNote: sanitizeText(params.note, 300),
      updatedAt: serverTimestamp(),
    });
    await updateDoc(doc(db, 'matches', params.verification.matchId), {
      status: params.decision === 'approved' ? 'verified' : 'rejected',
      updatedAt: serverTimestamp(),
    });
    if (params.recovery) {
      await setDoc(doc(db, 'recoveryRecords', params.recovery.id), {
        ...buildRecoveryFirestorePayload(params.recovery),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
    await writeAuditLog({
      actorId: params.adminUser.uid,
      actorEmail: params.adminUser.email || '',
      action: `VERIFICATION_${params.decision.toUpperCase()}`,
      targetCollection: 'verificationRequests',
      targetId: params.verification.id,
      summary: `Admin ${params.decision} verification ${params.verification.id}`,
    });
  } catch (err) {
    handleFirestoreError(
      err,
      OperationType.UPDATE,
      `verificationRequests/${params.verification.id}`
    );
  }
}

export async function updateRecoveryAndSyncReports(recovery: RecoveryRecord): Promise<void> {
  try {
    await updateDoc(doc(db, 'recoveryRecords', recovery.id), {
      ownerConfirmed: Boolean(recovery.ownerConfirmed),
      finderConfirmed: Boolean(recovery.finderConfirmed),
      status: recovery.status,
      updatedAt: serverTimestamp(),
    });
    if (recovery.status === 'completed') {
      await Promise.all([
        updateReportStatus('lost', recovery.lostReportId, 'recovered'),
        updateReportStatus('found', recovery.foundReportId, 'recovered'),
        updateDoc(doc(db, 'matches', recovery.matchId), {
          status: 'recovered',
          updatedAt: serverTimestamp(),
        }),
      ]);
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `recoveryRecords/${recovery.id}`);
  }
}

export async function fetchVerificationRequests(
  uid: string,
  isAdmin: boolean
): Promise<VerificationRequest[]> {
  try {
    if (isAdmin) {
      const snap = await getDocs(query(collection(db, 'verificationRequests'), limit(60)));
      return snap.docs.map((d) =>
        mapDatedDoc<Omit<VerificationRequest, 'id' | 'createdAtMs' | 'updatedAtMs'>>(d)
      );
    }
    const [claimSnap, findSnap] = await Promise.all([
      getDocs(
        query(collection(db, 'verificationRequests'), where('claimantId', '==', uid), limit(30))
      ),
      getDocs(
        query(collection(db, 'verificationRequests'), where('finderId', '==', uid), limit(30))
      ),
    ]);
    return mergeDualSnapshotDocs(claimSnap.docs, findSnap.docs, (d) =>
      mapDatedDoc<Omit<VerificationRequest, 'id' | 'createdAtMs' | 'updatedAtMs'>>(d)
    );
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, 'verificationRequests');
  }
}

export async function fetchRecoveryRecords(
  uid: string,
  isAdmin: boolean
): Promise<RecoveryRecord[]> {
  try {
    if (isAdmin) {
      const snap = await getDocs(query(collection(db, 'recoveryRecords'), limit(60)));
      return snap.docs.map((d) =>
        mapDatedDoc<Omit<RecoveryRecord, 'id' | 'createdAtMs' | 'updatedAtMs'>>(d)
      );
    }
    const [ownSnap, findSnap] = await Promise.all([
      getDocs(query(collection(db, 'recoveryRecords'), where('ownerId', '==', uid), limit(30))),
      getDocs(query(collection(db, 'recoveryRecords'), where('finderId', '==', uid), limit(30))),
    ]);
    return mergeDualSnapshotDocs(ownSnap.docs, findSnap.docs, (d) =>
      mapDatedDoc<Omit<RecoveryRecord, 'id' | 'createdAtMs' | 'updatedAtMs'>>(d)
    );
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, 'recoveryRecords');
  }
}

export async function fetchAuditLogs(): Promise<AuditLog[]> {
  try {
    const q = query(collection(db, 'auditLogs'), orderBy('createdAt', 'desc'), limit(50));
    const snap = await getDocs(q);
    return snap.docs.map((d) => {
      const raw = d.data();
      return {
        ...(raw as Omit<AuditLog, 'id' | 'createdAtMs'>),
        id: d.id,
        createdAtMs: tsToMs(raw.createdAt),
      };
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, 'auditLogs');
  }
}

export async function writeAuditLog(entry: {
  actorId: string;
  actorEmail?: string;
  action: string;
  targetCollection: string;
  targetId: string;
  summary: string;
}): Promise<void> {
  if (!auth.currentUser) return;
  try {
    await addDoc(collection(db, 'auditLogs'), {
      actorId: entry.actorId,
      actorEmail: sanitizeText(entry.actorEmail || '', 160),
      action: sanitizeText(entry.action, 80),
      targetCollection: sanitizeText(entry.targetCollection, 64),
      targetId: sanitizeText(entry.targetId, 128),
      summary: sanitizeText(entry.summary, 300),
      createdAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, 'auditLogs');
  }
}
