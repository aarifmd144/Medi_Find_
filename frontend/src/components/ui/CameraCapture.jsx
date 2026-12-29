import { useEffect, useId, useRef, useState } from 'react';
import { Camera, ImagePlus, RefreshCw } from 'lucide-react';
import { Badge } from './Badge';
import { Button } from './Button';

export function CameraCapture({
  label = 'Capture prescription or shop photo',
  onCapture,
}) {
  const cameraFileInputId = useId();
  const galleryFileInputId = useId();
  const videoRef = useRef(null);
  const streamRef = useRef(null);
  const cameraFileRef = useRef(null);
  const galleryFileRef = useRef(null);

  const [streaming, setStreaming] = useState(false);
  const [capturedUrl, setCapturedUrl] = useState(null);
  const [photoSource, setPhotoSource] = useState(null);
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
      setCameraError('Live camera is unavailable in this browser. Use device camera or gallery upload below.');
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
      setCameraError('Camera permission denied or no camera detected. You can use gallery upload as a fallback.');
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
    setPhotoSource('camera');
    stopStream();

    if (typeof canvas.toBlob === 'function') {
      canvas.toBlob(
        (blob) => {
          const file = blob
            ? new File([blob], `shop-camera-${Date.now()}.jpg`, { type: 'image/jpeg' })
            : null;
          onCapture?.(dataUrl, { source: 'camera', file });
        },
        'image/jpeg',
        0.9
      );
    } else {
      onCapture?.(dataUrl, { source: 'camera', file: null });
    }
  };

  const handleFileInput = (source) => (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const url = URL.createObjectURL(file);
    setCapturedUrl(url);
    setPhotoSource(source);
    onCapture?.(file, { source, file });
  };

  return (
    <div className="mf-field">
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px' }}>
        <span className="mf-field__label">{label}</span>
        {photoSource === 'gallery_upload' && (
          <Badge variant="pending" showIcon={false}>
            gallery upload
          </Badge>
        )}
        {photoSource === 'camera' && (
          <Badge variant="verified" showIcon={false}>
            live camera
          </Badge>
        )}
      </div>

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
            type="button"
            variant="secondary"
            leftIcon={<Camera size={16} />}
            onClick={startCamera}
          >
            Start camera
          </Button>
        )}
        {streaming && (
          <Button
            type="button"
            variant="primary"
            leftIcon={<Camera size={16} />}
            onClick={takeSnapshot}
          >
            Capture photo
          </Button>
        )}
        {capturedUrl && (
          <Button
            type="button"
            variant="secondary"
            leftIcon={<RefreshCw size={16} />}
            onClick={() => {
              setCapturedUrl(null);
              setPhotoSource(null);
              startCamera();
            }}
          >
            Retake
          </Button>
        )}

        <label htmlFor={cameraFileInputId} className="mf-sr-only">
          Capture photo with device camera
        </label>
        <input
          ref={cameraFileRef}
          id={cameraFileInputId}
          type="file"
          accept="image/*"
          capture="environment"
          className="mf-sr-only"
          onChange={handleFileInput('camera')}
        />
        <Button
          type="button"
          variant="ghost"
          leftIcon={<Camera size={16} />}
          onClick={() => cameraFileRef.current?.click()}
        >
          Device camera
        </Button>

        <label htmlFor={galleryFileInputId} className="mf-sr-only">
          Upload from gallery fallback
        </label>
        <input
          ref={galleryFileRef}
          id={galleryFileInputId}
          type="file"
          accept="image/*"
          className="mf-sr-only"
          onChange={handleFileInput('gallery_upload')}
        />
        <Button
          type="button"
          variant="ghost"
          leftIcon={<ImagePlus size={16} />}
          onClick={() => galleryFileRef.current?.click()}
        >
          Gallery upload (fallback)
        </Button>
      </div>
    </div>
  );
}
