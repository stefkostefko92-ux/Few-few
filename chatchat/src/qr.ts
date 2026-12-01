import QRCode from 'qrcode';

/**
 * QR като PNG data URL (пакетът `qrcode`): за TOTP (otpauth://) и етикета на таблото. PNG, не SVG —
 * правилото на собственика „никога SVG“ (04.11; и наличния — 27.11). UI го показва през
 * <img src="data:image/png;base64,…"> — не като вграден HTML. Мащабът е за печат на етикет.
 */
export function qrPng(text: string): Promise<string> {
  return QRCode.toDataURL(text, {
    type: 'image/png',
    margin: 1,
    errorCorrectionLevel: 'M',
    scale: 8,
  });
}
