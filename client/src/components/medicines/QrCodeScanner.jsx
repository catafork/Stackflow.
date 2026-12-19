import { useCallback, useEffect, useRef, useState } from 'react';
import { AlertCircle, Camera, ImagePlus, Keyboard, Loader2, RefreshCw } from 'lucide-react';
import jsQR from 'jsqr';
import { usePreferences } from '../../context/PreferencesContext';

/**
 * Real browser & mobile camera QR scanner using `getUserMedia` + `BarcodeDetector`
 * with automatic `jsQR` canvas fallback, plus QR image file upload and manual code fallback.
 * Camera permission is requested ONLY when this scanner is explicitly activated.
 */
export function QrCodeScanner({ onDetected, onSwitchToManual }) {
  const { t } = usePreferences();
  const videoRef = useRef(null);
  const canvasRef = useRef(null);
  const streamRef = useRef(null);
  const rafRef = useRef(null);
  const detectedRef = useRef(false);
  const fileInputRef = useRef(null);

  const [cameraState, setCameraState] = useState('starting'); // 'starting' | 'active' | 'error'
  const [errorMsg, setErrorMsg] = useState('');

  const stopCamera = useCallback(() => {
    if (rafRef.current) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((tr) => {
        try {
          tr.stop();
        } catch {
          // Ignore
        }
      });
      streamRef.current = null;
    }
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
  }, []);

  const handleFoundText = useCallback(
    (rawText) => {
      if (!rawText || detectedRef.current) return;
      detectedRef.current = true;
      stopCamera();
      onDetected?.(rawText);
    },
    [onDetected, stopCamera]
  );

  const startScanner = useCallback(async () => {
    stopCamera();
    detectedRef.current = false;
    setErrorMsg('');
    setCameraState('starting');

    if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
      setCameraState('error');
      setErrorMsg(t('import.cameraUnsupported'));
      return;
    }

    let stream = null;
    try {
      stream = await navigator.mediaDevices.getUserMedia({
        video: {
          facingMode: { ideal: 'environment' },
          width: { ideal: 1280 },
          height: { ideal: 720 },
        },
        audio: false,
      });
    } catch (err) {
      // Retry with default camera if `environment` constraint isn't available on desktop
      if (err?.name === 'OverconstrainedError') {
        try {
          stream = await navigator.mediaDevices.getUserMedia({ video: true, audio: false });
        } catch (fallbackErr) {
          setCameraState('error');
          setErrorMsg(
            fallbackErr?.name === 'NotAllowedError'
              ? t('import.cameraDenied')
              : t('import.cameraUnavailable')
          );
          return;
        }
      } else {
        setCameraState('error');
        setErrorMsg(
          err?.name === 'NotAllowedError' || err?.name === 'PermissionDeniedError'
            ? t('import.cameraDenied')
            : t('import.cameraUnavailable')
        );
        return;
      }
    }

    streamRef.current = stream;
    const video = videoRef.current;
    if (!video) {
      stopCamera();
      return;
    }

    video.srcObject = stream;
    try {
      await video.play();
    } catch {
      // Autoplay handled by playsInline + muted
    }
    setCameraState('active');

    let barcodeDetector = null;
    if (typeof window !== 'undefined' && typeof window.BarcodeDetector === 'function') {
      try {
        barcodeDetector = new window.BarcodeDetector({ formats: ['qr_code'] });
      } catch {
        barcodeDetector = null;
      }
    }

    let lastScanAt = 0;
    const scanLoop = async (now) => {
      if (detectedRef.current || !streamRef.current) return;
      if (now - lastScanAt >= 200 && video.readyState >= 2 && video.videoWidth > 0) {
        lastScanAt = now;

        // 1. Try native BarcodeDetector when available
        if (barcodeDetector) {
          try {
            const codes = await barcodeDetector.detect(video);
            if (codes?.length > 0 && codes[0]?.rawValue) {
              handleFoundText(codes[0].rawValue);
              return;
            }
          } catch {
            // Fall through to jsQR
          }
        }

        // 2. Universal jsQR canvas frame decoder (works on iOS Safari, Firefox, WebView, APK)
        const canvas = canvasRef.current;
        if (canvas) {
          const width = Math.min(video.videoWidth, 640);
          const scale = width / video.videoWidth;
          const height = Math.round(video.videoHeight * scale);
          canvas.width = width;
          canvas.height = height;
          const ctx = canvas.getContext('2d', { willReadFrequently: true });
          if (ctx) {
            ctx.drawImage(video, 0, 0, width, height);
            const imageData = ctx.getImageData(0, 0, width, height);
            const decoded = jsQR(imageData.data, imageData.width, imageData.height, {
              inversionAttempts: 'dontInvert',
            });
            if (decoded?.data) {
              handleFoundText(decoded.data);
              return;
            }
          }
        }
      }

      rafRef.current = requestAnimationFrame(scanLoop);
    };

    rafRef.current = requestAnimationFrame(scanLoop);
  }, [handleFoundText, stopCamera, t]);

  useEffect(() => {
    startScanner();
    return () => stopCamera();
  }, [startScanner, stopCamera]);

  const handleImageUploadScan = (e) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setErrorMsg('');

    const reader = new FileReader();
    reader.onload = () => {
      const img = new Image();
      img.onload = () => {
        const canvas = canvasRef.current || document.createElement('canvas');
        const maxDim = 960;
        const scale = Math.min(1, maxDim / Math.max(img.width, img.height));
        canvas.width = Math.max(1, Math.round(img.width * scale));
        canvas.height = Math.max(1, Math.round(img.height * scale));
        const ctx = canvas.getContext('2d', { willReadFrequently: true });
        if (!ctx) return;
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
        const imageData = ctx.getImageData(0, 0, canvas.width, canvas.height);
        const decoded = jsQR(imageData.data, imageData.width, imageData.height);
        if (decoded?.data) {
          handleFoundText(decoded.data);
        } else {
          setErrorMsg(t('import.qrImageNotFound'));
        }
      };
      img.onerror = () => setErrorMsg(t('import.qrImageNotFound'));
      img.src = reader.result;
    };
    reader.readAsDataURL(file);
  };

  return (
    <div className="qr-scanner-wrap">
      <canvas ref={canvasRef} style={{ display: 'none' }} aria-hidden="true" />
      <input
        ref={fileInputRef}
        type="file"
        accept="image/*"
        style={{ display: 'none' }}
        onChange={handleImageUploadScan}
      />

      {cameraState !== 'error' ? (
        <div className="qr-video-frame">
          <video
            ref={videoRef}
            autoPlay
            playsInline
            muted
            className="qr-video-el"
          />
          <div className="qr-reticle" aria-hidden="true" />
          {cameraState === 'starting' && (
            <div className="qr-video-loading">
              <Loader2 size={24} className="spin" />
              <span>{t('import.openingCamera')}</span>
            </div>
          )}
        </div>
      ) : (
        <div className="qr-camera-error-box" role="alert">
          <AlertCircle size={22} />
          <div style={{ flex: 1 }}>
            <strong>{t('import.cameraErrorTitle')}</strong>
            <p className="text-sm" style={{ margin: '0.25rem 0 0' }}>
              {errorMsg}
            </p>
          </div>
        </div>
      )}

      {cameraState === 'active' && (
        <p className="text-muted text-sm" style={{ textAlign: 'center', margin: '0.35rem 0 0' }}>
          <Camera size={14} style={{ verticalAlign: 'middle', marginRight: '0.35rem' }} />
          {t('import.pointCameraHint')}
        </p>
      )}

      {errorMsg && cameraState !== 'error' && (
        <div className="location-error-box" role="alert" style={{ marginBottom: 0 }}>
          <AlertCircle size={16} />
          <span>{errorMsg}</span>
        </div>
      )}

      <div className="qr-scanner-footer">
        <button
          type="button"
          className="btn btn-secondary btn-sm"
          onClick={() => fileInputRef.current?.click()}
        >
          <ImagePlus size={15} />
          <span>{t('import.scanFromImage')}</span>
        </button>

        {cameraState === 'error' && (
          <button type="button" className="btn btn-secondary btn-sm" onClick={startScanner}>
            <RefreshCw size={15} />
            <span>{t('location.retry')}</span>
          </button>
        )}

        <button
          type="button"
          className="btn btn-ghost btn-sm"
          onClick={onSwitchToManual}
        >
          <Keyboard size={15} />
          <span>{t('import.useCodeInstead')}</span>
        </button>
      </div>
    </div>
  );
}
