import { useEffect, useRef } from 'react';
import QRCode from 'qrcode';

/** QR върху canvas (никога SVG): кодът за активиране на телефона, настройката на TOTP. */
export function QrCanvas({
  text,
  label,
  size = 220,
}: {
  text: string;
  label: string;
  size?: number;
}) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    if (!ref.current) return;
    QRCode.toCanvas(ref.current, text, {
      width: size,
      margin: 2,
      errorCorrectionLevel: 'M',
      color: { dark: '#0d1b2a', light: '#ffffff' },
    }).catch(() => {
      // No 2D context (a locked-down browser): the canvas stays blank instead of an unhandled rejection.
    });
  }, [text, size]);
  return (
    <canvas
      ref={ref}
      role="img"
      aria-label={label}
      width={size}
      height={size}
      className="rounded-2xl"
    />
  );
}
