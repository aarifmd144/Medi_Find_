import { useId, useRef, useState } from 'react';
import { FileText, Trash2, UploadCloud } from 'lucide-react';
import { Button } from './Button';

export function FileUpload({
  label = 'Upload document',
  accept = 'image/*,.pdf',
  helperText = 'PNG, JPG or PDF up to 5 MB',
  onFileSelect,
}) {
  const inputId = useId();
  const inputRef = useRef(null);
  const [fileInfo, setFileInfo] = useState(null);
  const [previewUrl, setPreviewUrl] = useState(null);
  const [dragActive, setDragActive] = useState(false);

  const handleFile = (file) => {
    if (!file) return;
    if (previewUrl) URL.revokeObjectURL(previewUrl);
    setFileInfo({
      name: file.name,
      size: `${(file.size / 1024).toFixed(1)} KB`,
      isImage: file.type.startsWith('image/'),
    });
    setPreviewUrl(file.type.startsWith('image/') ? URL.createObjectURL(file) : null);
    onFileSelect?.(file);
  };

  const clearFile = () => {
    if (previewUrl) URL.revokeObjectURL(previewUrl);
    setFileInfo(null);
    setPreviewUrl(null);
    if (inputRef.current) inputRef.current.value = '';
    onFileSelect?.(null);
  };

  return (
    <div className="mf-field">
      <label htmlFor={inputId} className="mf-field__label">
        {label}
      </label>
      <div
        role="button"
        tabIndex={0}
        className={`mf-dropzone ${dragActive ? 'mf-dropzone--active' : ''}`}
        onClick={() => inputRef.current?.click()}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            inputRef.current?.click();
          }
        }}
        onDragOver={(e) => {
          e.preventDefault();
          setDragActive(true);
        }}
        onDragLeave={() => setDragActive(false)}
        onDrop={(e) => {
          e.preventDefault();
          setDragActive(false);
          handleFile(e.dataTransfer.files?.[0]);
        }}
      >
        <input
          ref={inputRef}
          id={inputId}
          type="file"
          accept={accept}
          className="mf-sr-only"
          onChange={(e) => handleFile(e.target.files?.[0])}
        />
        <UploadCloud
          size={28}
          style={{ color: 'var(--mf-primary-text)', marginBottom: '8px' }}
          aria-hidden="true"
        />
        <div style={{ fontSize: 'var(--mf-text-sm)', fontWeight: 500 }}>
          Click to browse or drag and drop
        </div>
        <div className="mf-field__helper" style={{ marginTop: '4px' }}>
          {helperText}
        </div>
      </div>

      {fileInfo && (
        <div className="mf-preview-box">
          {previewUrl ? (
            <img
              src={previewUrl}
              alt={`Preview of ${fileInfo.name}`}
              className="mf-preview-thumb"
            />
          ) : (
            <div
              className="mf-preview-thumb"
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                backgroundColor: 'var(--mf-primary-tint)',
                color: 'var(--mf-primary-text)',
              }}
            >
              <FileText size={22} aria-hidden="true" />
            </div>
          )}
          <div style={{ flex: 1, minWidth: 0 }}>
            <div
              style={{
                fontSize: 'var(--mf-text-sm)',
                fontWeight: 500,
                overflow: 'hidden',
                textOverflow: 'ellipsis',
                whiteSpace: 'nowrap',
              }}
            >
              {fileInfo.name}
            </div>
            <div className="mf-field__helper">{fileInfo.size}</div>
          </div>
          <Button
            variant="ghost"
            size="sm"
            onClick={clearFile}
            aria-label="Remove uploaded file"
          >
            <Trash2 size={16} />
          </Button>
        </div>
      )}
    </div>
  );
}
