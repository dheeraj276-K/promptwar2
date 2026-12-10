export interface CompressedImageResult {
  dataUrl: string;
  base64: string;
  mimeType: 'image/jpeg';
  sha256: string;
  width: number;
  height: number;
  sizeBytes: number;
}

export async function compressImageFile(
  file: File,
  maxDimension = 960,
  quality = 0.82
): Promise<CompressedImageResult> {
  const objectUrl = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('Could not decode uploaded image file.'));
      el.src = objectUrl;
    });

    const scale = Math.min(1, maxDimension / Math.max(img.width, img.height));
    const targetW = Math.max(1, Math.round(img.width * scale));
    const targetH = Math.max(1, Math.round(img.height * scale));

    const canvas = document.createElement('canvas');
    canvas.width = targetW;
    canvas.height = targetH;
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      throw new Error('Canvas 2D context unavailable for image compression.');
    }
    ctx.drawImage(img, 0, 0, targetW, targetH);

    const dataUrl = canvas.toDataURL('image/jpeg', quality);
    const base64 = dataUrl.split(',')[1] || '';
    const binary = atob(base64);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) {
      bytes[i] = binary.charCodeAt(i);
    }

    let sha256 = '';
    if (typeof crypto !== 'undefined' && crypto.subtle) {
      const digest = await crypto.subtle.digest('SHA-256', bytes);
      sha256 = Array.from(new Uint8Array(digest))
        .map((b) => b.toString(16).padStart(2, '0'))
        .join('');
    } else {
      sha256 = `${bytes.length}-${base64.slice(0, 24)}`;
    }

    return {
      dataUrl,
      base64,
      mimeType: 'image/jpeg',
      sha256,
      width: targetW,
      height: targetH,
      sizeBytes: bytes.length,
    };
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}
