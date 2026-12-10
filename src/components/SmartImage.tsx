import { useState } from 'react';
import { Package } from 'lucide-react';
import { sanitizeSafeImageSrc } from '../services/apiClient';

interface SmartImageProps {
  src?: string;
  alt: string;
  className?: string;
  fallbackLabel?: string;
}

export function SmartImage({ src, alt, className = '', fallbackLabel }: SmartImageProps) {
  const [failed, setFailed] = useState(false);
  const safeSrc = sanitizeSafeImageSrc(src);

  if (!safeSrc || failed) {
    return (
      <div
        role="img"
        aria-label={alt}
        className={`flex flex-col items-center justify-center bg-slate-100 text-slate-600 border border-slate-200 ${className}`}
      >
        <Package className="w-7 h-7 text-slate-500 mb-1.5" aria-hidden="true" />
        <span className="text-xs font-medium text-slate-600 px-3 text-center truncate max-w-full">
          {fallbackLabel || 'No photo attached'}
        </span>
      </div>
    );
  }

  return (
    <img
      src={safeSrc}
      alt={alt}
      referrerPolicy="no-referrer"
      loading="lazy"
      decoding="async"
      onError={() => setFailed(true)}
      className={className}
    />
  );
}
