import { useEffect, useId, useRef, useState } from 'react';
import { Html5Qrcode } from 'html5-qrcode';
import { QrCode, StopCircle } from 'lucide-react';
import { Button } from './Button';

export function BarcodeScanner({ onScan, label = 'Scan Medicine Barcode' }) {
  const elementId = useId().replace(/:/g, '_');
  const scannerRef = useRef(null);
  const [scanning, setScanning] = useState(false);
  const [error, setError] = useState('');

  const stopScanner = async () => {
    if (scannerRef.current) {
      try {
        await scannerRef.current.stop();
        scannerRef.current.clear();
      } catch {
        // Ignore stop errors
      }
      scannerRef.current = null;
    }
    setScanning(false);
  };

  useEffect(() => {
    return () => {
      stopScanner();
    };
  }, []);

  const startScanner = async () => {
    setError('');
    try {
      const scanner = new Html5Qrcode(elementId);
      scannerRef.current = scanner;
      setScanning(true);
      await scanner.start(
        { facingMode: 'environment' },
        { fps: 10, qrbox: { width: 240, height: 120 } },
        (decodedText) => {
          onScan?.(decodedText);
          stopScanner();
        },
        () => {
          // Ignore per-frame decode misses
        }
      );
    } catch {
      setScanning(false);
      setError('Camera barcode scanner unavailable here. Enter barcode or medicine name below.');
    }
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
      <span className="mf-field__label">{label}</span>
      <div
        id={elementId}
        style={{
          width: '100%',
          minHeight: scanning ? '180px' : '0px',
          borderRadius: 'var(--mf-radius-md)',
          overflow: 'hidden',
        }}
      />
      {error && (
        <span className="mf-field__helper" role="status">
          {error}
        </span>
      )}
      <div style={{ display: 'flex', gap: '8px' }}>
        {!scanning ? (
          <Button type="button" size="sm" variant="secondary" leftIcon={<QrCode size={15} />} onClick={startScanner}>
            Start Barcode Camera
          </Button>
        ) : (
          <Button type="button" size="sm" variant="ghost" leftIcon={<StopCircle size={15} />} onClick={stopScanner}>
            Stop Scanner
          </Button>
        )}
      </div>
    </div>
  );
}
