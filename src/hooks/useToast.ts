import { useCallback, useEffect, useRef, useState } from 'react';

export function useToast(durationMs = 4500) {
  const [toastMessage, setToastMessage] = useState<string | null>(null);
  const timerRef = useRef<number | null>(null);

  const dismissToast = useCallback(() => {
    if (timerRef.current !== null) {
      window.clearTimeout(timerRef.current);
      timerRef.current = null;
    }
    setToastMessage(null);
  }, []);

  const showToast = useCallback(
    (msg: string) => {
      if (timerRef.current !== null) {
        window.clearTimeout(timerRef.current);
      }
      setToastMessage(msg);
      timerRef.current = window.setTimeout(() => {
        setToastMessage(null);
        timerRef.current = null;
      }, durationMs);
    },
    [durationMs]
  );

  useEffect(() => {
    return () => {
      if (timerRef.current !== null) {
        window.clearTimeout(timerRef.current);
      }
    };
  }, []);

  return { toastMessage, showToast, dismissToast };
}
