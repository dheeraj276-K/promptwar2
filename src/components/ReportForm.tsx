import { useEffect, useRef, useState, type ChangeEvent, type FormEvent } from 'react';
import { AlertCircle, CheckCircle2, Sparkles, Upload, X } from 'lucide-react';
import type { User } from 'firebase/auth';
import {
  AiImageMetadata,
  ContactPreference,
  FIELD_LIMITS,
  ITEM_CATEGORIES,
  ItemCategory,
  ItemReport,
  ReportPrivateDetails,
  ReportType,
} from '../types/domain';
import { authorizedApiRequest } from '../services/apiClient';
import { compressImageFile } from '../utils/imageCompression';
import { isRecoverableWithoutPhoto } from '../utils/storageHelpers';
import {
  generateReportCode,
  isDuplicateReportSubmission,
  validateImageFileMeta,
  validateReportInput,
} from '../utils/validation';
import { LocationPicker } from './LocationPicker';

interface ReportFormProps {
  mode: ReportType;
  user: User | null;
  existingReports: ItemReport[];
  onSubmitReport: (params: {
    report: ItemReport;
    privateDetails: ReportPrivateDetails;
    file?: File | null;
    compressedBase64?: string;
    onUploadProgress?: (percent: number) => void;
    signal?: AbortSignal;
  }) => Promise<void>;
  onCancel: () => void;
}

export function ReportForm({
  mode,
  user,
  existingReports,
  onSubmitReport,
  onCancel,
}: ReportFormProps) {
  const [itemName, setItemName] = useState('');
  const [category, setCategory] = useState<ItemCategory>('Bags');
  const [description, setDescription] = useState('');
  const [dateTime, setDateTime] = useState(() => new Date().toISOString().slice(0, 16));
  const [campusArea, setCampusArea] = useState('Campus Commons & Main Library');
  const [lat, setLat] = useState(37.8724);
  const [lng, setLng] = useState(-122.2595);
  const [primaryColor, setPrimaryColor] = useState('');
  const [brandOrModel, setBrandOrModel] = useState('');
  const [contactPreference, setContactPreference] = useState<ContactPreference>('in_app');
  const [contactValue, setContactValue] = useState('');
  const [hiddenCharacteristics, setHiddenCharacteristics] = useState('');
  const [storageLocation, setStorageLocation] = useState('');

  // Image & Image Detective AI state
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string>('');
  const [compressedBase64, setCompressedBase64] = useState<string>('');
  const [imageHash, setImageHash] = useState<string>('');
  const [imageError, setImageError] = useState<string | null>(null);
  const [aiAnalyzing, setAiAnalyzing] = useState(false);
  const [aiMetadata, setAiMetadata] = useState<AiImageMetadata | null>(null);
  const [aiCacheByHash, setAiCacheByHash] = useState<Record<string, AiImageMetadata>>({});
  const [aiStatusMessage, setAiStatusMessage] = useState<string | null>(null);

  const [errors, setErrors] = useState<Record<string, string>>({});
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [canSubmitWithoutPhoto, setCanSubmitWithoutPhoto] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [uploadProgress, setUploadProgress] = useState<number | null>(null);
  const [submittedCode, setSubmittedCode] = useState<string | null>(null);
  const aiAbortRef = useRef<AbortController | null>(null);
  const submitAbortRef = useRef<AbortController | null>(null);

  useEffect(() => {
    return () => {
      aiAbortRef.current?.abort();
      submitAbortRef.current?.abort();
    };
  }, []);

  const handleImageChange = async (e: ChangeEvent<HTMLInputElement>) => {
    setImageError(null);
    setSubmitError(null);
    setCanSubmitWithoutPhoto(false);
    setAiStatusMessage(null);
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    const validation = validateImageFileMeta(file);
    if (!validation.valid) {
      setImageError(validation.error || 'Invalid image file.');
      return;
    }

    try {
      const compressed = await compressImageFile(file);
      setSelectedFile(file);
      setPreviewUrl(compressed.dataUrl);
      setCompressedBase64(compressed.base64);
      setImageHash(compressed.sha256);
      setAiMetadata(null);
    } catch (err) {
      setImageError(err instanceof Error ? err.message : 'Failed to process image.');
    }
  };

  const handleRunImageDetective = async () => {
    if (!compressedBase64) {
      setImageError('Upload a photograph first before running Image Detective AI.');
      return;
    }
    if (aiAnalyzing) return;

    if (imageHash && aiCacheByHash[imageHash]) {
      setAiMetadata(aiCacheByHash[imageHash]);
      setAiStatusMessage('Reused cached Image Detective analysis for this photograph.');
      return;
    }

    if (!user) {
      setAiStatusMessage(
        'Sign in with Google to run live Gemini Image Detective analysis on uploaded photos.'
      );
      return;
    }
    setAiAnalyzing(true);
    setAiStatusMessage(null);
    setImageError(null);
    aiAbortRef.current?.abort();
    const controller = new AbortController();
    aiAbortRef.current = controller;

    try {
      const result = await authorizedApiRequest<{
        metadata?: AiImageMetadata;
        imageHash?: string;
        cacheHit?: boolean;
      }>({
        url: '/api/agents/image-detective',
        method: 'POST',
        user,
        body: {
          imageBase64: compressedBase64,
          mimeType: 'image/jpeg',
        },
        timeoutMs: 25_000,
        signal: controller.signal,
      });
      if (!result.ok || !result.data?.metadata) {
        throw new Error(result.error || 'Image analysis failed.');
      }
      const metadata = result.data.metadata;
      setAiMetadata(metadata);
      if (imageHash) {
        setAiCacheByHash((prev) => ({ ...prev, [imageHash]: metadata }));
      }
      if (ITEM_CATEGORIES.includes(metadata.category as ItemCategory)) {
        setCategory(metadata.category as ItemCategory);
      }
      if (!primaryColor && metadata.primaryColor) {
        setPrimaryColor(metadata.primaryColor);
      }
      if (!brandOrModel && metadata.brandOrModel && metadata.brandConfidence === 'observed') {
        setBrandOrModel(metadata.brandOrModel);
      }
      if (!itemName && metadata.objectType) {
        setItemName(`${metadata.primaryColor} ${metadata.objectType}`.trim());
      }
      setAiStatusMessage(
        result.data.cacheHit
          ? 'Loaded cached Image Detective analysis (SHA-256 deduplicated).'
          : 'Image Detective Agent extracted structured visual traits.'
      );
    } catch (err) {
      setAiStatusMessage(
        err instanceof Error ? err.message : 'Unable to complete Gemini Image Detective scan.'
      );
    } finally {
      setAiAnalyzing(false);
    }
  };

  const submitReportInternal = async (skipPhotoUpload = false) => {
    setSubmitError(null);
    setCanSubmitWithoutPhoto(false);

    const validation = validateReportInput({
      type: mode,
      itemName,
      category,
      description,
      dateTime,
      campusArea,
      approximateLat: lat,
      approximateLng: lng,
      primaryColor,
      brandOrModel,
      contactPreference,
      contactValue,
      hiddenCharacteristics,
      storageLocation,
    });

    if (!validation.valid) {
      setErrors(validation.errors);
      return;
    }

    if (
      isDuplicateReportSubmission({ itemName, category, campusArea, type: mode }, existingReports)
    ) {
      setSubmitError(
        'A very similar report for this item and campus area was submitted recently. Check My Reports to avoid duplicates.'
      );
      return;
    }

    if (submitting) return;
    setErrors({});
    setSubmitting(true);
    const hasPhotoToUpload = !skipPhotoUpload && Boolean(selectedFile && compressedBase64 && user);
    setUploadProgress(hasPhotoToUpload ? 0 : null);
    submitAbortRef.current?.abort();
    const controller = new AbortController();
    submitAbortRef.current = controller;

    try {
      const nowMs = Date.now();
      const reportCode = generateReportCode(mode);
      const reportId = `${mode}-${nowMs.toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
      const reporterId = user?.uid || 'demo-student-01';
      const reporterName = user?.displayName || user?.email?.split('@')[0] || 'Maya Lin (Sandbox)';

      const report: ItemReport = {
        id: reportId,
        type: mode,
        reportCode,
        reporterId,
        reporterName,
        itemName: itemName.trim(),
        category,
        description: description.trim(),
        imageUrl: skipPhotoUpload ? undefined : previewUrl || undefined,
        imageHash: imageHash || undefined,
        aiMetadata: aiMetadata || undefined,
        dateTime,
        campusArea: campusArea.trim(),
        approximateLat: lat,
        approximateLng: lng,
        primaryColor: primaryColor.trim() || undefined,
        brandOrModel: brandOrModel.trim() || undefined,
        status: 'open',
        visibility: 'campus',
        isDemo: !user,
        createdAtMs: nowMs,
        updatedAtMs: nowMs,
      };

      const privateDetails: ReportPrivateDetails = {
        reporterId,
        contactPreference,
        contactValue: contactValue.trim() || undefined,
        hiddenCharacteristics: hiddenCharacteristics.trim(),
        storageLocation: mode === 'found' ? storageLocation.trim() || undefined : undefined,
        updatedAtMs: nowMs,
      };

      await onSubmitReport({
        report,
        privateDetails,
        file: skipPhotoUpload ? null : selectedFile,
        compressedBase64: skipPhotoUpload ? undefined : compressedBase64 || undefined,
        onUploadProgress: (pct) => setUploadProgress(pct),
        signal: controller.signal,
      });

      if (skipPhotoUpload) {
        setSelectedFile(null);
        setPreviewUrl('');
        setCompressedBase64('');
      }
      setSubmittedCode(reportCode);
    } catch (err) {
      setSubmitError(err instanceof Error ? err.message : 'Failed to submit report.');
      setCanSubmitWithoutPhoto(Boolean(selectedFile && isRecoverableWithoutPhoto(err)));
    } finally {
      setSubmitting(false);
      setUploadProgress(null);
      if (submitAbortRef.current === controller) {
        submitAbortRef.current = null;
      }
    }
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    await submitReportInternal(false);
  };

  if (submittedCode) {
    return (
      <div
        role="status"
        aria-live="polite"
        className="max-w-2xl bg-white border border-slate-200 rounded-xl p-8 space-y-4"
      >
        <div className="flex items-center gap-3 text-emerald-700">
          <CheckCircle2 className="w-6 h-6 shrink-0" aria-hidden="true" />
          <h2 className="text-xl font-semibold text-slate-900">
            {mode === 'lost' ? 'Lost Item Report Filed' : 'Found Item Report Filed'}
          </h2>
        </div>
        <p className="text-sm text-slate-600">
          Your report has been logged and entered into the multi-agent matching pipeline.
        </p>
        <div className="bg-slate-50 border border-slate-200 rounded-lg p-4 flex items-center justify-between">
          <span className="text-xs font-medium text-slate-600">Unique Report Reference ID</span>
          <span className="font-mono text-sm font-semibold text-slate-900 tabular-nums">
            {submittedCode}
          </span>
        </div>
        <div className="flex flex-wrap gap-3 pt-2">
          <button
            type="button"
            onClick={onCancel}
            className="px-4 py-2 bg-blue-700 text-white text-sm font-medium rounded-lg hover:bg-blue-800 transition-colors"
          >
            View Smart Matches
          </button>
          <button
            type="button"
            onClick={() => {
              setSubmittedCode(null);
              setItemName('');
              setDescription('');
              setHiddenCharacteristics('');
              setPreviewUrl('');
              setSelectedFile(null);
              setCompressedBase64('');
              setImageHash('');
              setImageError(null);
              setSubmitError(null);
              setUploadProgress(null);
              setAiMetadata(null);
            }}
            className="px-4 py-2 border border-slate-300 text-slate-700 text-sm font-medium rounded-lg hover:bg-slate-50 transition-colors"
          >
            Submit Another Report
          </button>
        </div>
      </div>
    );
  }

  return (
    <section aria-labelledby="report-form-title" className="max-w-4xl space-y-6">
      <div>
        <h2 id="report-form-title" className="text-2xl font-display font-semibold text-slate-900">
          {mode === 'lost' ? 'Report a Lost Item' : 'Report a Found Item'}
        </h2>
        <p className="text-sm text-slate-600 mt-1">
          {mode === 'lost'
            ? 'Provide accurate details and a reference photo if available. Private identifying traits stay hidden to protect against false claims.'
            : 'Upload a clear photo of the found item. Never disclose exact storage rooms or hidden serial numbers in the public description.'}
        </p>
      </div>

      <form onSubmit={(e) => void handleSubmit(e)} noValidate className="space-y-6">
        {/* Image Upload & Image Detective Panel */}
        <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h3 className="text-sm font-semibold text-slate-900">
                Item Photograph {mode === 'found' ? '(Recommended)' : '(Optional)'}
              </h3>
              <p className="text-xs text-slate-600 mt-0.5">
                JPEG, PNG, or WebP up to 5 MB. Compressed client-side and hashed to prevent
                duplicate AI processing.
              </p>
            </div>
            {previewUrl && (
              <button
                type="button"
                onClick={() => void handleRunImageDetective()}
                disabled={aiAnalyzing}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 bg-slate-900 text-white text-xs font-medium rounded-lg hover:bg-slate-800 transition-colors disabled:opacity-60"
              >
                <Sparkles className="w-3.5 h-3.5" aria-hidden="true" />
                {aiAnalyzing ? 'Analyzing photo...' : 'Analyze with Image Detective AI'}
              </button>
            )}
          </div>

          <div className="grid grid-cols-1 md:grid-cols-12 gap-4 items-start">
            <div className="md:col-span-5">
              {previewUrl ? (
                <div className="relative rounded-lg overflow-hidden border border-slate-200 aspect-[4/3] bg-slate-100">
                  <img
                    src={previewUrl}
                    alt="Uploaded item preview"
                    className="w-full h-full object-cover"
                  />
                  <button
                    type="button"
                    disabled={submitting}
                    onClick={() => {
                      setPreviewUrl('');
                      setSelectedFile(null);
                      setCompressedBase64('');
                      setImageHash('');
                      setImageError(null);
                      setSubmitError(null);
                      setAiMetadata(null);
                    }}
                    aria-label="Remove uploaded image"
                    className="absolute top-2 right-2 p-1.5 rounded-md bg-slate-900/80 text-white hover:bg-slate-900 disabled:opacity-50"
                  >
                    <X className="w-4 h-4" aria-hidden="true" />
                  </button>
                </div>
              ) : (
                <label className="flex flex-col items-center justify-center border border-dashed border-slate-300 rounded-lg p-6 text-center cursor-pointer hover:border-blue-500 hover:bg-slate-50 focus-within:border-blue-600 focus-within:ring-2 focus-within:ring-blue-600/20 focus-within:bg-slate-50 transition-colors aspect-[4/3]">
                  <Upload className="w-6 h-6 text-slate-400 mb-2" aria-hidden="true" />
                  <span className="text-xs font-medium text-slate-700">
                    Click to select item photograph
                  </span>
                  <span className="text-xs text-slate-600 mt-1">JPG, PNG, WebP · Max 5 MB</span>
                  <input
                    type="file"
                    aria-label="Upload item photograph"
                    accept="image/jpeg,image/jpg,image/png,image/webp"
                    disabled={submitting}
                    onChange={(e) => void handleImageChange(e)}
                    className="sr-only"
                  />
                </label>
              )}
              {imageError && (
                <p className="mt-2 text-xs text-red-700" role="alert" aria-live="assertive">
                  {imageError}
                </p>
              )}
              {aiStatusMessage && (
                <p className="mt-2 text-xs text-blue-700" role="status" aria-live="polite">
                  {aiStatusMessage}
                </p>
              )}
            </div>

            <div className="md:col-span-7">
              {aiMetadata ? (
                <div className="bg-slate-50 border border-slate-200 rounded-lg p-4 space-y-2.5 text-xs">
                  <div className="flex items-center justify-between">
                    <span className="font-semibold text-slate-900">
                      Image Detective Structured Analysis
                    </span>
                    <span className="font-mono text-slate-600">
                      Quality: {aiMetadata.imageQuality}
                    </span>
                  </div>
                  {aiMetadata.privacyRedactionWarning && (
                    <div className="bg-amber-50 border border-amber-200 text-amber-900 rounded p-2">
                      Privacy notice:{' '}
                      {aiMetadata.privacyNotes || 'Sensitive personal content detected in frame.'}
                    </div>
                  )}
                  <div className="grid grid-cols-2 gap-2 text-slate-700">
                    <div>
                      <span className="text-slate-600">Object:</span> {aiMetadata.objectType}
                    </div>
                    <div>
                      <span className="text-slate-600">Color:</span> {aiMetadata.primaryColor}
                      {aiMetadata.secondaryColor ? ` / ${aiMetadata.secondaryColor}` : ''}
                    </div>
                    <div>
                      <span className="text-slate-600">Brand ({aiMetadata.brandConfidence}):</span>{' '}
                      {aiMetadata.brandOrModel || 'Unknown'}
                    </div>
                    <div>
                      <span className="text-slate-600">Category:</span> {aiMetadata.category}
                    </div>
                  </div>
                  <p className="text-slate-700">{aiMetadata.observedSummary}</p>
                  {aiMetadata.distinguishingMarks.length > 0 && (
                    <div className="text-slate-600">
                      <span className="font-medium text-slate-800">Observed marks:</span>{' '}
                      {aiMetadata.distinguishingMarks.join(' · ')}
                    </div>
                  )}
                  {aiMetadata.uncertainPredictions &&
                    aiMetadata.uncertainPredictions.length > 0 && (
                      <div className="text-slate-600">
                        <span className="font-medium">Uncertain predictions:</span>{' '}
                        {aiMetadata.uncertainPredictions.join(' · ')}
                      </div>
                    )}
                </div>
              ) : (
                <div className="border border-slate-200 rounded-lg p-4 text-xs text-slate-600 space-y-1.5">
                  <div className="font-medium text-slate-700">How Image Detective helps</div>
                  <p>
                    When you upload a photo and click Analyze, Gemini extracts visible color, object
                    type, brand cues, and distinguishing marks into structured attributes for
                    accurate cross-report matching.
                  </p>
                </div>
              )}
            </div>
          </div>
        </div>

        {/* Core Item Details */}
        <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-4">
          <h3 className="text-sm font-semibold text-slate-900">Public Listing Details</h3>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label
                htmlFor="report-item-name"
                className="block text-sm font-medium text-slate-800 mb-1"
              >
                Item Name <span className="text-red-600">*</span>
              </label>
              <input
                id="report-item-name"
                type="text"
                value={itemName}
                aria-invalid={Boolean(errors.itemName)}
                aria-describedby={errors.itemName ? 'err-item-name' : undefined}
                onChange={(e) => setItemName(e.target.value)}
                maxLength={FIELD_LIMITS.itemNameMax}
                placeholder="e.g., Matte Black Commuter Backpack"
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-600/20"
              />
              {errors.itemName && (
                <p id="err-item-name" className="mt-1 text-xs text-red-700" role="alert">
                  {errors.itemName}
                </p>
              )}
            </div>

            <div>
              <label
                htmlFor="report-category"
                className="block text-sm font-medium text-slate-800 mb-1"
              >
                Item Category <span className="text-red-600">*</span>
              </label>
              <select
                id="report-category"
                value={category}
                onChange={(e) => setCategory(e.target.value as ItemCategory)}
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-600/20"
              >
                {ITEM_CATEGORIES.map((cat) => (
                  <option key={cat} value={cat}>
                    {cat}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div>
              <label
                htmlFor="report-datetime"
                className="block text-sm font-medium text-slate-800 mb-1"
              >
                {mode === 'lost' ? 'Approximate Lost Date & Time' : 'Found Date & Time'}{' '}
                <span className="text-red-600">*</span>
              </label>
              <input
                id="report-datetime"
                type="datetime-local"
                value={dateTime}
                aria-invalid={Boolean(errors.dateTime)}
                aria-describedby={errors.dateTime ? 'err-datetime' : undefined}
                onChange={(e) => setDateTime(e.target.value)}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-600/20"
              />
              {errors.dateTime && (
                <p id="err-datetime" className="mt-1 text-xs text-red-700" role="alert">
                  {errors.dateTime}
                </p>
              )}
            </div>

            <div>
              <label
                htmlFor="report-color"
                className="block text-sm font-medium text-slate-800 mb-1"
              >
                Primary Color
              </label>
              <input
                id="report-color"
                type="text"
                value={primaryColor}
                onChange={(e) => setPrimaryColor(e.target.value)}
                maxLength={FIELD_LIMITS.primaryColorMax}
                placeholder="e.g., Black, Silver, Navy"
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-600/20"
              />
            </div>

            <div>
              <label
                htmlFor="report-brand"
                className="block text-sm font-medium text-slate-800 mb-1"
              >
                Brand or Model (if visible)
              </label>
              <input
                id="report-brand"
                type="text"
                value={brandOrModel}
                onChange={(e) => setBrandOrModel(e.target.value)}
                maxLength={FIELD_LIMITS.brandOrModelMax}
                placeholder="e.g., JBL, Aer, Apple"
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-600/20"
              />
            </div>
          </div>

          <div>
            <label
              htmlFor="report-description"
              className="block text-sm font-medium text-slate-800 mb-1"
            >
              Detailed Description <span className="text-red-600">*</span>
            </label>
            <textarea
              id="report-description"
              rows={3}
              value={description}
              aria-invalid={Boolean(errors.description)}
              aria-describedby="report-desc-help"
              onChange={(e) => setDescription(e.target.value)}
              maxLength={FIELD_LIMITS.descriptionMax}
              placeholder="Describe general appearance, size, outer wear, and where on campus it was last seen."
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-600/20"
            />
            <div className="flex justify-between text-xs text-slate-600 mt-1">
              <span id="report-desc-help">
                {errors.description ? (
                  <span className="text-red-700" role="alert">
                    {errors.description}
                  </span>
                ) : (
                  'Minimum 10 characters'
                )}
              </span>
              <span className="tabular-nums">
                {description.length}/{FIELD_LIMITS.descriptionMax}
              </span>
            </div>
          </div>

          <LocationPicker
            campusArea={campusArea}
            lat={lat}
            lng={lng}
            user={user}
            onChange={(next) => {
              setCampusArea(next.campusArea);
              setLat(next.lat);
              setLng(next.lng);
            }}
            error={errors.campusArea || errors.location}
          />
        </div>

        {/* Isolated Private Details */}
        <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-4">
          <div>
            <h3 className="text-sm font-semibold text-slate-900">
              Private Verification &amp; Contact Information
            </h3>
            <p className="text-xs text-slate-600 mt-0.5">
              Stored in an isolated private record. Never shown in public listings, maps, or
              notifications.
            </p>
          </div>

          <div>
            <label
              htmlFor="report-hidden"
              className="block text-sm font-medium text-slate-800 mb-1"
            >
              Hidden Identifying Characteristics <span className="text-red-600">*</span>
            </label>
            <textarea
              id="report-hidden"
              rows={2}
              value={hiddenCharacteristics}
              aria-invalid={Boolean(errors.hiddenCharacteristics)}
              aria-describedby={errors.hiddenCharacteristics ? 'err-hidden' : undefined}
              onChange={(e) => setHiddenCharacteristics(e.target.value)}
              maxLength={FIELD_LIMITS.hiddenCharacteristicsMax}
              placeholder={
                mode === 'lost'
                  ? 'e.g., Inside front pocket has a yellow graph notebook and initials ML on the care tag.'
                  : 'e.g., Contents inside pocket, inner sticker, or last 4 digits of serial number.'
              }
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-600/20"
            />
            {errors.hiddenCharacteristics && (
              <p id="err-hidden" className="mt-1 text-xs text-red-700" role="alert">
                {errors.hiddenCharacteristics}
              </p>
            )}
          </div>

          {mode === 'found' && (
            <div>
              <label
                htmlFor="report-storage"
                className="block text-sm font-medium text-slate-800 mb-1"
              >
                Private Storage Location (only visible to you &amp; Campus Safety Admin)
              </label>
              <input
                id="report-storage"
                type="text"
                value={storageLocation}
                onChange={(e) => setStorageLocation(e.target.value)}
                maxLength={FIELD_LIMITS.storageLocationMax}
                placeholder="e.g., Campus Commons Security Desk Locker #4"
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-blue-600 focus:outline-none"
              />
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label
                htmlFor="report-contact-pref"
                className="block text-sm font-medium text-slate-800 mb-1"
              >
                Contact Preference
              </label>
              <select
                id="report-contact-pref"
                value={contactPreference}
                onChange={(e) => setContactPreference(e.target.value as ContactPreference)}
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-blue-600 focus:outline-none"
              >
                <option value="in_app">In-App Verification &amp; Handover (Recommended)</option>
                <option value="campus_email">Campus Email</option>
                <option value="phone">Phone / SMS</option>
              </select>
            </div>

            {contactPreference !== 'in_app' && (
              <div>
                <label
                  htmlFor="report-contact-val"
                  className="block text-sm font-medium text-slate-800 mb-1"
                >
                  {contactPreference === 'campus_email' ? 'Campus Email' : 'Phone Number'}{' '}
                  <span className="text-red-600">*</span>
                </label>
                <input
                  id="report-contact-val"
                  type="text"
                  value={contactValue}
                  aria-invalid={Boolean(errors.contactValue)}
                  aria-describedby={errors.contactValue ? 'err-contact-val' : undefined}
                  onChange={(e) => setContactValue(e.target.value)}
                  maxLength={FIELD_LIMITS.contactValueMax}
                  placeholder={
                    contactPreference === 'campus_email' ? 'name@campus.edu' : '(555) 123-4567'
                  }
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-600/20"
                />
                {errors.contactValue && (
                  <p id="err-contact-val" className="mt-1 text-xs text-red-700" role="alert">
                    {errors.contactValue}
                  </p>
                )}
              </div>
            )}
          </div>
        </div>

        {submitting && uploadProgress !== null && (
          <div
            className="bg-slate-50 border border-slate-200 rounded-xl p-4 space-y-2"
            role="status"
            aria-live="polite"
          >
            <div className="flex items-center justify-between text-xs font-medium text-slate-700">
              <span>
                {uploadProgress < 100
                  ? 'Uploading photograph to Firebase Storage...'
                  : 'Photograph uploaded. Saving report...'}
              </span>
              <span className="font-mono tabular-nums text-slate-900">{uploadProgress}%</span>
            </div>
            <div
              role="progressbar"
              aria-label="Photograph upload progress"
              aria-valuemin={0}
              aria-valuemax={100}
              aria-valuenow={uploadProgress}
              className="w-full h-2 bg-slate-200 rounded-full overflow-hidden"
            >
              <div
                className="h-full bg-blue-700 transition-all duration-150"
                style={{ width: `${uploadProgress}%` }}
              />
            </div>
          </div>
        )}

        {submitError && (
          <div
            className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 bg-red-50 border border-red-200 text-red-800 rounded-xl p-4 text-sm"
            role="alert"
          >
            <div className="flex items-start gap-2.5">
              <AlertCircle className="w-4 h-4 mt-0.5 shrink-0" aria-hidden="true" />
              <span>{submitError}</span>
            </div>
            {canSubmitWithoutPhoto && (
              <button
                type="button"
                disabled={submitting}
                onClick={() => void submitReportInternal(true)}
                className="shrink-0 px-3.5 py-2 bg-white border border-red-300 text-red-900 text-xs font-semibold rounded-lg hover:bg-red-100 transition-colors disabled:opacity-60"
              >
                Submit Report Without Photo
              </button>
            )}
          </div>
        )}

        <div className="flex flex-wrap items-center justify-end gap-3">
          <button
            type="button"
            disabled={submitting}
            onClick={onCancel}
            className="px-4 py-2.5 border border-slate-300 text-slate-700 text-sm font-medium rounded-lg hover:bg-slate-50 transition-colors disabled:opacity-60"
          >
            Cancel
          </button>
          <button
            type="submit"
            disabled={submitting}
            className="px-5 py-2.5 bg-blue-700 text-white text-sm font-semibold rounded-lg hover:bg-blue-800 transition-colors disabled:opacity-60"
          >
            {submitting
              ? uploadProgress !== null && uploadProgress < 100
                ? `Uploading Photo (${uploadProgress}%)...`
                : 'Submitting Report...'
              : mode === 'lost'
                ? 'Submit Lost Item Report'
                : 'Submit Found Item Report'}
          </button>
        </div>
      </form>
    </section>
  );
}
