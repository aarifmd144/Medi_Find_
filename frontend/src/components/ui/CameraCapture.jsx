import { useEffect, useId, useRef, useState } from 'react';
import { Camera, RefreshCw, Upload } from 'lucide-react';
import { Button } from './Button';

export function CameraCapture({
  label = 'Capture prescription or shop photo',
  onCapture,
}) {
  const fallbackInputId = useId();
  const videoRef = useRef(null);
  const streamRef = useRef(null);
  const fallbackRef = useRef(null);

  const [streaming, setStreaming] = useState(false);
  const [capturedUrl, setCapturedUrl] = useState(null);
  const [cameraError, setCameraError] = useState('');

  const stopStream = () => {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((track) => track.stop());
      streamRef.current = null;
    }
    setStreaming(false);
  };

  useEffect(() => {
    return () => {
      stopStream();
      if (capturedUrl) URL.revokeObjectURL(capturedUrl);
    };
  }, [capturedUrl]);

  const startCamera = async () => {
    setCameraError('');
    if (!navigator.mediaDevices?.getUserMedia) {
      setCameraError('Live camera is unavailable in this browser. Use photo upload below.');
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: 'environment' },
      });
      streamRef.current = stream;
      if (videoRef.current) {
        videoRef.current.srcObject = stream;
      }
      setStreaming(true);
    } catch {
      setCameraError('Camera permission denied or no camera detected. You can upload a photo instead.');
    }
  };

  const takeSnapshot = () => {
    const video = videoRef.current;
    if (!video) return;
    const canvas = document.createElement('canvas');
    canvas.width = video.videoWidth || 640;
    canvas.height = video.videoHeight || 400;
    const ctx = canvas.getContext('2d');
    ctx?.drawImage(video, 0, 0, canvas.width, canvas.height);
    const dataUrl = canvas.toDataURL('image/jpeg', 0.9);
    setCapturedUrl(dataUrl);
    stopStream();
    onCapture?.(dataUrl);
  };

  const handleFallbackFile = (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const url = URL.createObjectURL(file);
    setCapturedUrl(url);
    onCapture?.(file);
  };

  return (
    <div className="mf-field">
      <span className="mf-field__label">{label}</span>
      <div className="mf-camera-frame">
        {capturedUrl ? (
          <img src={capturedUrl} alt="Captured snapshot" className="mf-camera-img" />
        ) : streaming ? (
          <video
            ref={videoRef}
            autoPlay
            playsInline
            muted
            className="mf-camera-video"
          />
        ) : (
          <div
            style={{
              textAlign: 'center',
              color: '#cbd5e1',
              padding: 'var(--mf-space-4)',
            }}
          >
            <Camera size={32} style={{ marginBottom: '8px' }} aria-hidden="true" />
            <div style={{ fontSize: 'var(--mf-text-sm)' }}>
              Camera preview ready
            </div>
          </div>
        )}
      </div>

      {cameraError && (
        <span className="mf-field__helper" role="status">
          {cameraError}
        </span>
      )}

      <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px', marginTop: '4px' }}>
        {!streaming && !capturedUrl && (
          <Button
            variant="secondary"
            leftIcon={<Camera size={16} />}
            onClick={startCamera}
          >
            Start camera
          </Button>
        )}
        {streaming && (
          <Button
            variant="primary"
            leftIcon={<Camera size={16} />}
            onClick={takeSnapshot}
          >
            Capture photo
          </Button>
        )}
        {capturedUrl && (
          <Button
            variant="secondary"
            leftIcon={<RefreshCw size={16} />}
            onClick={() => {
              setCapturedUrl(null);
              startCamera();
            }}
          >
            Retake
          </Button>
        )}
        <label htmlFor={fallbackInputId} className="mf-sr-only">
          Choose photo from device
        </label>
        <input
          ref={fallbackRef}
          id={fallbackInputId}
          type="file"
          accept="image/*"
          capture="environment"
          className="mf-sr-only"
          onChange={handleFallbackFile}
        />
        <Button
          variant="ghost"
          leftIcon={<Upload size={16} />}
          onClick={() => fallbackRef.current?.click()}
        >
          From device
        </Button>
      </div>
    </div>
  );
}
