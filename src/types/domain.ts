export type ItemCategory =
  | 'Electronics'
  | 'Bags'
  | 'Keys & IDs'
  | 'Books & Notes'
  | 'Clothing'
  | 'Accessories'
  | 'Sports & Gear'
  | 'Other';

export const ITEM_CATEGORIES: ItemCategory[] = [
  'Electronics',
  'Bags',
  'Keys & IDs',
  'Books & Notes',
  'Clothing',
  'Accessories',
  'Sports & Gear',
  'Other',
];

export type ReportType = 'lost' | 'found';

export type ReportStatus =
  | 'open'
  | 'matched'
  | 'verifying'
  | 'recovered'
  | 'flagged'
  | 'archived';

export type VisibilityMode = 'campus' | 'private';

export type ContactPreference = 'in_app' | 'campus_email' | 'phone';

export interface AiImageMetadata {
  category: string;
  objectType: string;
  primaryColor: string;
  secondaryColor?: string;
  shape?: string;
  brandOrModel?: string;
  brandConfidence: 'observed' | 'uncertain' | 'unknown';
  distinguishingMarks: string[];
  visibleAccessories: string[];
  imageQuality: 'clear' | 'blurry' | 'low_light' | 'occluded';
  observedSummary: string;
  uncertainPredictions?: string[];
  privacyRedactionWarning?: boolean;
  privacyNotes?: string;
}

export interface ItemReport {
  id: string;
  type: ReportType;
  reportCode: string;
  reporterId: string;
  reporterName: string;
  itemName: string;
  category: ItemCategory;
  description: string;
  imageUrl?: string;
  imageHash?: string;
  aiMetadata?: AiImageMetadata;
  dateTime: string;
  campusArea: string;
  approximateLat: number;
  approximateLng: number;
  primaryColor?: string;
  brandOrModel?: string;
  status: ReportStatus;
  visibility: VisibilityMode;
  isDemo: boolean;
  createdAtMs: number;
  updatedAtMs: number;
}

export interface ReportPrivateDetails {
  reporterId: string;
  contactPreference: ContactPreference;
  contactValue?: string;
  hiddenCharacteristics: string;
  storageLocation?: string;
  updatedAtMs: number;
}

export interface MatchBreakdown {
  image: number;
  description: number;
  category: number;
  distinguishing: number;
  location: number;
  time: number;
}

export type MatchConfidence = 'high' | 'medium' | 'low';
export type MatchStatus = 'pending' | 'verifying' | 'verified' | 'disputed' | 'rejected' | 'recovered';

export interface MatchRecord {
  id: string;
  lostReportId: string;
  foundReportId: string;
  lostReporterId: string;
  foundReporterId: string;
  score: number;
  confidence: MatchConfidence;
  breakdown: MatchBreakdown;
  matchingCharacteristics: string[];
  differences: string[];
  distanceMeters: number;
  aiExplanation: string;
  status: MatchStatus;
  isDemo?: boolean;
  createdAtMs: number;
  updatedAtMs: number;
}

export type VerificationRecommendation = 'pending' | 'pass' | 'manual_review' | 'fail';
export type VerificationStatus =
  | 'pending_answers'
  | 'submitted'
  | 'under_admin_review'
  | 'approved'
  | 'rejected';

export interface VerificationRequest {
  id: string;
  matchId: string;
  lostReportId: string;
  foundReportId: string;
  claimantId: string;
  finderId: string;
  questions: string[];
  answers: string[];
  deterministicScore: number;
  aiAssessment?: string;
  recommendation: VerificationRecommendation;
  status: VerificationStatus;
  reviewedBy?: string;
  reviewNote?: string;
  isDemo?: boolean;
  createdAtMs: number;
  updatedAtMs: number;
}

export type NotificationType =
  | 'potential_match'
  | 'verification_requested'
  | 'verification_result'
  | 'admin_review'
  | 'recovery_confirmed'
  | 'status_change';

export interface NotificationRecord {
  id: string;
  recipientId: string;
  type: NotificationType;
  title: string;
  message: string;
  relatedMatchId?: string;
  relatedReportId?: string;
  dedupeKey: string;
  read: boolean;
  createdAtMs: number;
  updatedAtMs: number;
}

export type RecoveryStatus = 'scheduled' | 'completed' | 'cancelled';

export interface RecoveryRecord {
  id: string;
  matchId: string;
  lostReportId: string;
  foundReportId: string;
  ownerId: string;
  finderId: string;
  verifiedByAdminId?: string;
  handoverLocation: string;
  handoverCode: string;
  ownerConfirmed: boolean;
  finderConfirmed: boolean;
  status: RecoveryStatus;
  createdAtMs: number;
  updatedAtMs: number;
}

export interface AuditLog {
  id: string;
  actorId: string;
  actorEmail?: string;
  action: string;
  targetCollection: string;
  targetId: string;
  summary: string;
  createdAtMs: number;
}

export interface CampusZone {
  id: string;
  name: string;
  buildingCode: string;
  lat: number;
  lng: number;
  description: string;
}

// Synchronized validation bounds from firebase-blueprint.json
export const FIELD_LIMITS = {
  itemNameMin: 2,
  itemNameMax: 120,
  descriptionMin: 10,
  descriptionMax: 1200,
  campusAreaMin: 2,
  campusAreaMax: 120,
  hiddenCharacteristicsMax: 600,
  storageLocationMax: 200,
  contactValueMax: 120,
  primaryColorMax: 40,
  brandOrModelMax: 80,
  imageMaxBytes: 5 * 1024 * 1024,
} as const;

export const CAMPUS_CENTER = { lat: 37.8719, lng: -122.2585 };

export const CAMPUS_ZONES: CampusZone[] = [
  {
    id: 'commons-library',
    name: 'Campus Commons & Main Library',
    buildingCode: 'LIB-101',
    lat: 37.8724,
    lng: -122.2595,
    description: 'Central reading hall, study tables, and ground-floor commons.',
  },
  {
    id: 'engineering-quad',
    name: 'Engineering & Innovation Hall',
    buildingCode: 'ENG-204',
    lat: 37.8736,
    lng: -122.2578,
    description: 'Computer labs, robotics atrium, and north courtyard benches.',
  },
  {
    id: 'student-union',
    name: 'Student Union & Dining Plaza',
    buildingCode: 'STU-110',
    lat: 37.8705,
    lng: -122.2599,
    description: 'Cafeteria tables, locker bank, and main campus transit stop.',
  },
  {
    id: 'science-center',
    name: 'Life Sciences & Lecture Pavilion',
    buildingCode: 'SCI-302',
    lat: 37.8712,
    lng: -122.2562,
    description: 'Tiered lecture halls 1–4 and outdoor study terrace.',
  },
  {
    id: 'athletics-rec',
    name: 'Recreation & Athletics Center',
    buildingCode: 'REC-050',
    lat: 37.8694,
    lng: -122.2614,
    description: 'Gymnasium lobby, fitness floor, and west bike racks.',
  },
  {
    id: 'arts-auditorium',
    name: 'Arts & Humanities Auditorium',
    buildingCode: 'ART-118',
    lat: 37.8729,
    lng: -122.2617,
    description: 'Music rehearsal wing, auditorium seating, and cafe kiosk.',
  },
];
