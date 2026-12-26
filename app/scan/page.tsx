'use client';

import { useEffect, useRef, useState, type FormEvent } from 'react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import { ArrowLeft, Camera, QrCode, Search } from 'lucide-react';

type BarcodeDetectorLike = {
  detect: (source: HTMLVideoElement) => Promise<{ rawValue?: string }[]>;
};

export default function ScanHubPage() {
  const router = useRouter();
  const [code, setCode] = useState('');
  const [camActive, setCamActive] = useState(false);
  const [camError, setCamError] = useState('');
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const rafRef = useRef<number | null>(null);

  function stopCamera() {
    if (rafRef.current) cancelAnimationFrame(rafRef.current);
    streamRef.current?.getTracks().forEach((t) => t.stop());
    streamRef.current = null;
    setCamActive(false);
  }

  useEffect(() => () => stopCamera(), []);

  function goToCode(raw: string) {
    const cleaned = raw.trim();
    if (!cleaned) return;
    // Support full URL QR codes (/scan/KODE) as well as raw asset codes
    const match = cleaned.match(/\/scan\/([^/?#]+)/i);
    const finalCode = match ? decodeURIComponent(match[1]) : cleaned;
    stopCamera();
    router.push(`/scan/${encodeURIComponent(finalCode)}`);
  }

  async function startCamera() {
    setCamError('');
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: 'environment' },
      });
      streamRef.current = stream;
      if (videoRef.current) {
        videoRef.current.srcObject = stream;
        await videoRef.current.play();
      }
      setCamActive(true);

      const BD = (window as unknown as { BarcodeDetector?: new (o: { formats: string[] }) => BarcodeDetectorLike })
        .BarcodeDetector;
      if (!BD) {
        setCamError('Browser ini belum mendukung deteksi QR otomatis. Gunakan kamera bawaan HP atau ketik kode aset.');
        return;
      }
      const detector = new BD({ formats: ['qr_code'] });

      const loop = async () => {
        if (!videoRef.current || !streamRef.current) return;
        try {
          const results = await detector.detect(videoRef.current);
          const val = results?.[0]?.rawValue;
          if (val) {
            goToCode(val);
            return;
          }
        } catch {
          // ignore transient frame errors
        }
        rafRef.current = requestAnimationFrame(loop);
      };
      rafRef.current = requestAnimationFrame(loop);
    } catch {
      setCamError('Akses kamera ditolak atau tidak tersedia. Masukkan kode aset secara manual.');
    }
  }

  function handleSubmit(e: FormEvent) {
    e.preventDefault();
    goToCode(code);
  }

  return (
    <main className="scan-shell">
      <div className="scan-card">
        <div className="scan-head">
          <Link href="/" className="secondary-btn">
            <ArrowLeft size={16} /> Kembali
          </Link>
          <span className="pill accent">
            <QrCode size={14} /> Scanner QR
          </span>
        </div>

        <h1>Pindai Label QR Aset</h1>
        <p className="subtle">
          Arahkan kamera ke stiker QR pada barang, atau ketik kode aset secara manual (mis. <span className="mono">SMA-PRJ-014</span>).
        </p>

        <div className="scan-preview">
          <video ref={videoRef} playsInline muted className={camActive ? 'is-on' : ''} />
          {!camActive && (
            <div className="scan-placeholder">
              <Camera size={36} />
              <p>Kamera belum aktif</p>
              <button type="button" className="primary-btn" onClick={() => void startCamera()}>
                <Camera size={16} /> Aktifkan Kamera
              </button>
            </div>
          )}
        </div>

        {camActive && (
          <button type="button" className="secondary-btn full" onClick={stopCamera}>
            Hentikan Kamera
          </button>
        )}
        {camError && <p className="notice warn-msg">{camError}</p>}

        <form onSubmit={handleSubmit} className="scan-form">
          <label>
            Atau masukkan kode aset
            <div className="scan-input-row">
              <input
                value={code}
                onChange={(e) => setCode(e.target.value)}
                placeholder="Contoh: SMA-PRJ-014"
                autoFocus
              />
              <button type="submit" className="primary-btn">
                <Search size={16} /> Buka
              </button>
            </div>
          </label>
        </form>
      </div>
    </main>
  );
}
