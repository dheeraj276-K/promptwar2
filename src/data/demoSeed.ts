import {
  AuditLog,
  ItemReport,
  MatchRecord,
  NotificationRecord,
  RecoveryRecord,
  ReportPrivateDetails,
  VerificationRequest,
} from '../types/domain';
import { evaluateDeterministicMatch } from '../utils/matchingEngine';

const NOW = Date.now();
const HOUR = 60 * 60 * 1000;

export const DEMO_USER = {
  uid: 'demo-student-01',
  displayName: 'Maya Lin (Demo Student)',
  email: 'maya.lin@campus.edu',
  role: 'student' as const,
};

export const DEMO_ADMIN = {
  uid: 'demo-admin-01',
  displayName: 'Campus Safety Admin (Demo)',
  email: 'dheerajkataru2007@gmail.com',
  role: 'admin' as const,
};

export const DEMO_LOST_REPORTS: ItemReport[] = [
  {
    id: 'demo-lost-backpack',
    type: 'lost',
    reportCode: 'LST-DEMO1-BK',
    reporterId: 'demo-student-01',
    reporterName: 'Maya Lin',
    itemName: 'Black Multi-Compartment Commuter Backpack',
    category: 'Bags',
    description:
      'Matte black nylon backpack with three front zip pockets and a bright red paracord zipper pull tag. Left near the north oak benches on the 2nd floor reading hall.',
    imageUrl: '/src/assets/images/sample_black_backpack_1796884589491.jpg',
    imageHash: 'demo-hash-backpack-01',
    aiMetadata: {
      category: 'Bags',
      objectType: 'Commuter Backpack',
      primaryColor: 'Black',
      secondaryColor: 'Red',
      shape: 'Rectangular multi-pocket pack',
      brandOrModel: 'Unknown',
      brandConfidence: 'unknown',
      distinguishingMarks: ['Red paracord zipper pull tag', 'Molle-style front webbing'],
      visibleAccessories: ['Black hydration bottle in side sleeve'],
      imageQuality: 'clear',
      observedSummary:
        'Matte black multi-compartment backpack with webbed front straps and a bright red braided paracord pull on the main upper zipper.',
      privacyRedactionWarning: false,
    },
    dateTime: new Date(NOW - 18 * HOUR).toISOString().slice(0, 16),
    campusArea: 'Campus Commons & Main Library',
    approximateLat: 37.8724,
    approximateLng: -122.2595,
    primaryColor: 'Black',
    brandOrModel: 'Aer Travel',
    status: 'matched',
    visibility: 'campus',
    isDemo: true,
    createdAtMs: NOW - 18 * HOUR,
    updatedAtMs: NOW - 12 * HOUR,
  },
  {
    id: 'demo-lost-laptop',
    type: 'lost',
    reportCode: 'LST-DEMO2-LP',
    reporterId: 'demo-student-02',
    reporterName: 'Jordan Patel',
    itemName: 'Silver 14-inch Ultrabook Laptop',
    category: 'Electronics',
    description:
      'Brushed silver aluminum laptop with a geometric blue mountain range sticker on the lid. Left inside lecture hall ENG-204 after afternoon systems seminar.',
    imageUrl: '/src/assets/images/sample_silver_laptop_1796884590534.jpg',
    imageHash: 'demo-hash-laptop-01',
    aiMetadata: {
      category: 'Electronics',
      objectType: 'Laptop Computer',
      primaryColor: 'Silver',
      secondaryColor: 'Blue',
      shape: 'Slim rectangular clamshell',
      brandOrModel: 'Unlabeled aluminum chassis',
      brandConfidence: 'uncertain',
      distinguishingMarks: ['Blue geometric mountain sticker centered on lid'],
      visibleAccessories: [],
      imageQuality: 'clear',
      observedSummary:
        'Brushed silver aluminum laptop closed on a wooden study table with a blue geometric mountain decal centered on the top lid.',
      privacyRedactionWarning: false,
    },
    dateTime: new Date(NOW - 30 * HOUR).toISOString().slice(0, 16),
    campusArea: 'Engineering & Innovation Hall',
    approximateLat: 37.8736,
    approximateLng: -122.2578,
    primaryColor: 'Silver',
    brandOrModel: 'MacBook Pro 14',
    status: 'verifying',
    visibility: 'campus',
    isDemo: true,
    createdAtMs: NOW - 30 * HOUR,
    updatedAtMs: NOW - 6 * HOUR,
  },
  {
    id: 'demo-lost-keys',
    type: 'lost',
    reportCode: 'LST-DEMO3-KY',
    reporterId: 'demo-student-01',
    reporterName: 'Maya Lin',
    itemName: 'Brass Dorm Keyring with Blue Lanyard',
    category: 'Keys & IDs',
    description:
      'Two brass keys and a silver mailbox key attached to a woven cobalt blue campus lanyard. Possibly dropped near the Student Union south steps.',
    dateTime: new Date(NOW - 50 * HOUR).toISOString().slice(0, 16),
    campusArea: 'Student Union & Dining Plaza',
    approximateLat: 37.8705,
    approximateLng: -122.2599,
    primaryColor: 'Blue',
    status: 'open',
    visibility: 'campus',
    isDemo: true,
    createdAtMs: NOW - 50 * HOUR,
    updatedAtMs: NOW - 50 * HOUR,
  },
];

export const DEMO_FOUND_REPORTS: ItemReport[] = [
  {
    id: 'demo-found-backpack',
    type: 'found',
    reportCode: 'FND-DEMO1-BK',
    reporterId: 'demo-finder-09',
    reporterName: 'Samira Chen',
    itemName: 'Black Commuter Pack (Red Zipper Pull)',
    category: 'Bags',
    description:
      'Found unattended on the wooden bench near the library west windows. Multiple compartments, red braided tag on top zip, black bottle in side pocket.',
    imageUrl: '/src/assets/images/sample_black_backpack_1796884589491.jpg',
    imageHash: 'demo-hash-backpack-01',
    aiMetadata: {
      category: 'Bags',
      objectType: 'Commuter Backpack',
      primaryColor: 'Black',
      secondaryColor: 'Red',
      shape: 'Rectangular multi-pocket pack',
      brandOrModel: 'Unknown',
      brandConfidence: 'unknown',
      distinguishingMarks: ['Red paracord zipper pull tag', 'Horizontal front webbing'],
      visibleAccessories: ['Side water bottle'],
      imageQuality: 'clear',
      observedSummary:
        'Black multi-compartment backpack with a distinct red paracord zipper pull resting on an oak library bench.',
      privacyRedactionWarning: false,
    },
    dateTime: new Date(NOW - 14 * HOUR).toISOString().slice(0, 16),
    campusArea: 'Campus Commons & Main Library',
    approximateLat: 37.8725,
    approximateLng: -122.2593,
    primaryColor: 'Black',
    brandOrModel: 'Aer Travel',
    status: 'matched',
    visibility: 'campus',
    isDemo: true,
    createdAtMs: NOW - 14 * HOUR,
    updatedAtMs: NOW - 12 * HOUR,
  },
  {
    id: 'demo-found-laptop',
    type: 'found',
    reportCode: 'FND-DEMO2-LP',
    reporterId: 'demo-finder-11',
    reporterName: 'Campus Lab Assistant',
    itemName: 'Silver Laptop with Blue Mountain Decal',
    category: 'Electronics',
    description:
      'Turned in at Engineering Hall front desk after 4pm lab block. Silver body with geometric blue mountain sticker on cover.',
    imageUrl: '/src/assets/images/sample_silver_laptop_1796884590534.jpg',
    imageHash: 'demo-hash-laptop-01',
    aiMetadata: {
      category: 'Electronics',
      objectType: 'Laptop Computer',
      primaryColor: 'Silver',
      secondaryColor: 'Blue',
      shape: 'Slim rectangular clamshell',
      brandOrModel: 'Unlabeled aluminum chassis',
      brandConfidence: 'uncertain',
      distinguishingMarks: ['Blue geometric mountain sticker on lid'],
      visibleAccessories: [],
      imageQuality: 'clear',
      observedSummary:
        'Silver aluminum laptop with a blue geometric mountain decal centered on the top lid.',
      privacyRedactionWarning: false,
    },
    dateTime: new Date(NOW - 26 * HOUR).toISOString().slice(0, 16),
    campusArea: 'Engineering & Innovation Hall',
    approximateLat: 37.8735,
    approximateLng: -122.2579,
    primaryColor: 'Silver',
    brandOrModel: 'MacBook Pro 14',
    status: 'verifying',
    visibility: 'campus',
    isDemo: true,
    createdAtMs: NOW - 26 * HOUR,
    updatedAtMs: NOW - 6 * HOUR,
  },
  {
    id: 'demo-found-earbuds',
    type: 'found',
    reportCode: 'FND-DEMO3-EB',
    reporterId: 'demo-finder-14',
    reporterName: 'Devon Brooks',
    itemName: 'Matte White Earbuds Case with Navy Strap',
    category: 'Electronics',
    description:
      'Discovered on stone table outside Arts Auditorium cafe kiosk. White textured wireless charging case clipped to a woven dark navy lanyard.',
    imageUrl: '/src/assets/images/sample_wireless_earbuds_1796884591150.jpg',
    imageHash: 'demo-hash-earbuds-01',
    aiMetadata: {
      category: 'Electronics',
      objectType: 'Wireless Earbuds Charging Case',
      primaryColor: 'White',
      secondaryColor: 'Navy',
      shape: 'Rounded pebble charging case',
      brandOrModel: 'JBL',
      brandConfidence: 'observed',
      distinguishingMarks: ['Textured lower grip band', 'Amber LED front indicator'],
      visibleAccessories: ['Dark navy woven lanyard with metal clasp'],
      imageQuality: 'clear',
      observedSummary:
        'Matte white JBL wireless earbuds charging case attached to a dark navy woven lanyard via a dark metal clasp.',
      privacyRedactionWarning: false,
    },
    dateTime: new Date(NOW - 9 * HOUR).toISOString().slice(0, 16),
    campusArea: 'Arts & Humanities Auditorium',
    approximateLat: 37.8729,
    approximateLng: -122.2617,
    primaryColor: 'White',
    brandOrModel: 'JBL',
    status: 'open',
    visibility: 'campus',
    isDemo: true,
    createdAtMs: NOW - 9 * HOUR,
    updatedAtMs: NOW - 9 * HOUR,
  },
];

export const DEMO_PRIVATE_DETAILS: Record<string, ReportPrivateDetails> = {
  'demo-found-backpack': {
    reporterId: 'demo-finder-09',
    contactPreference: 'in_app',
    hiddenCharacteristics:
      'Inside front zip pocket contains a spiral yellow graph-paper notebook and a green metallic USB-C drive; right shoulder strap has small frayed stitching.',
    storageLocation: 'Library Security Desk Locker #4',
    updatedAtMs: NOW - 14 * HOUR,
  },
  'demo-found-laptop': {
    reporterId: 'demo-finder-11',
    contactPreference: 'in_app',
    hiddenCharacteristics:
      'Serial ends in 9K4M; inside keyboard deck has a small teal GitHub Octocat sticker below the left wrist rest.',
    storageLocation: 'ENG-204 Equipment Safe B',
    updatedAtMs: NOW - 26 * HOUR,
  },
  'demo-found-earbuds': {
    reporterId: 'demo-finder-14',
    contactPreference: 'in_app',
    hiddenCharacteristics:
      'Left earbud has medium white silicone tip, right earbud has small grey replacement tip; lanyard clip has initials DB scratched faintly.',
    storageLocation: 'Student Union Lost & Found Drawer 2',
    updatedAtMs: NOW - 9 * HOUR,
  },
};

export function createDemoMatches(): MatchRecord[] {
  const backpackMatch = evaluateDeterministicMatch(DEMO_LOST_REPORTS[0], DEMO_FOUND_REPORTS[0]);
  const laptopMatch = evaluateDeterministicMatch(DEMO_LOST_REPORTS[1], DEMO_FOUND_REPORTS[1]);

  return [
    {
      id: 'demo-match-backpack',
      lostReportId: DEMO_LOST_REPORTS[0].id,
      foundReportId: DEMO_FOUND_REPORTS[0].id,
      lostReporterId: DEMO_LOST_REPORTS[0].reporterId,
      foundReporterId: DEMO_FOUND_REPORTS[0].reporterId,
      score: backpackMatch.score,
      confidence: backpackMatch.confidence,
      breakdown: backpackMatch.breakdown,
      matchingCharacteristics: backpackMatch.matchingCharacteristics,
      differences: backpackMatch.differences,
      distanceMeters: backpackMatch.distanceMeters,
      aiExplanation:
        'Strong visual and spatial alignment: both reports describe a matte black multi-compartment backpack with a red paracord zipper pull reported 18–14 hours ago within 22 meters at Campus Commons & Main Library.',
      status: 'pending',
      isDemo: true,
      createdAtMs: NOW - 12 * HOUR,
      updatedAtMs: NOW - 12 * HOUR,
    },
    {
      id: 'demo-match-laptop',
      lostReportId: DEMO_LOST_REPORTS[1].id,
      foundReportId: DEMO_FOUND_REPORTS[1].id,
      lostReporterId: DEMO_LOST_REPORTS[1].reporterId,
      foundReporterId: DEMO_FOUND_REPORTS[1].reporterId,
      score: laptopMatch.score,
      confidence: laptopMatch.confidence,
      breakdown: laptopMatch.breakdown,
      matchingCharacteristics: laptopMatch.matchingCharacteristics,
      differences: laptopMatch.differences,
      distanceMeters: laptopMatch.distanceMeters,
      aiExplanation:
        'High visual & timeline alignment: brushed silver 14-inch laptop with blue geometric mountain decal reported within 15 meters at Engineering & Innovation Hall.',
      status: 'verifying',
      isDemo: true,
      createdAtMs: NOW - 24 * HOUR,
      updatedAtMs: NOW - 6 * HOUR,
    },
  ];
}

export const DEMO_VERIFICATIONS: VerificationRequest[] = [
  {
    id: 'demo-verif-laptop',
    matchId: 'demo-match-laptop',
    lostReportId: 'demo-lost-laptop',
    foundReportId: 'demo-found-laptop',
    claimantId: 'demo-student-02',
    finderId: 'demo-finder-11',
    questions: [
      'Describe any unique scratch, sticker, engraving, or hidden mark on your electronics item that is not visible in the public listing.',
      'Provide a non-sensitive lock-screen wallpaper description, case interior color, or serial suffix (last 4 characters).',
    ],
    answers: [
      'Teal Octocat sticker on the left wrist rest inside the keyboard deck.',
      'Serial ends in 9K4M and wallpaper is a dark topographic ridge.',
    ],
    deterministicScore: 88,
    aiAssessment:
      'Claimant provided specific internal sticker placement and exact serial suffix aligning with private intake notes. Ready for administrator handover approval.',
    recommendation: 'pass',
    status: 'under_admin_review',
    isDemo: true,
    createdAtMs: NOW - 8 * HOUR,
    updatedAtMs: NOW - 6 * HOUR,
  },
];

export const DEMO_NOTIFICATIONS: NotificationRecord[] = [
  {
    id: 'demo-notif-1',
    recipientId: 'demo-student-01',
    type: 'potential_match',
    title: 'Potential match found for Black Commuter Backpack',
    message:
      'Agent pipeline detected a high-confidence match at Campus Commons & Main Library. Complete ownership verification to claim.',
    relatedMatchId: 'demo-match-backpack',
    relatedReportId: 'demo-lost-backpack',
    dedupeKey: 'potential_match:demo-student-01:demo-match-backpack',
    read: false,
    createdAtMs: NOW - 12 * HOUR,
    updatedAtMs: NOW - 12 * HOUR,
  },
];

export const DEMO_RECOVERIES: RecoveryRecord[] = [];

export const DEMO_AUDIT_LOGS: AuditLog[] = [
  {
    id: 'demo-audit-1',
    actorId: 'demo-admin-01',
    actorEmail: 'dheerajkataru2007@gmail.com',
    action: 'VERIFICATION_ROUTED',
    targetCollection: 'verificationRequests',
    targetId: 'demo-verif-laptop',
    summary: 'Demo verification request routed to Campus Safety Admin review queue.',
    createdAtMs: NOW - 6 * HOUR,
  },
];
