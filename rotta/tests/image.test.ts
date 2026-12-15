import { test } from 'node:test';
import assert from 'node:assert/strict';
import sharp from 'sharp';
import { normalizeImage, ImageRejected } from '../src/media/image.js';

const jpegWithGps = (): Promise<Buffer> =>
  sharp({ create: { width: 64, height: 48, channels: 3, background: '#3366aa' } })
    .withExif({
      IFD0: { Make: 'TestCam', Model: 'X1' },
      IFD3: {
        GPSLatitudeRef: 'N',
        GPSLatitude: '44/1 29/1 4180/100',
        GPSLongitudeRef: 'E',
        GPSLongitude: '11/1 20/1 3337/100',
      },
    })
    .jpeg()
    .toBuffer();

test('снимката излиза WebP без EXIF и без GPS (инв. 23)', async () => {
  const input = await jpegWithGps();
  assert.ok((await sharp(input).metadata()).exif, 'входът наистина има EXIF');
  const out = await normalizeImage(input);
  assert.equal(out.mime, 'image/webp');
  const meta = await sharp(out.data).metadata();
  assert.equal(meta.format, 'webp');
  assert.equal(meta.exif, undefined);
  assert.equal(meta.icc, undefined);
  assert.equal(meta.xmp, undefined);
  assert.ok(!out.data.includes(Buffer.from('TestCam')));
});

test('не-изображение → UNSUPPORTED_MEDIA (проверка по байтове, не по заглавка)', async () => {
  await assert.rejects(normalizeImage(Buffer.from('%PDF-1.7 ...')), (e: unknown) => {
    assert.ok(e instanceof ImageRejected);
    assert.equal(e.code, 'UNSUPPORTED_MEDIA');
    return true;
  });
});

test('GIF, SVG и TIFF не минават; WebP на входа минава', async () => {
  const svg = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="10" height="10"/>');
  const gif = Buffer.concat([Buffer.from('GIF89a'), Buffer.alloc(32)]);
  const tiff = await sharp({ create: { width: 8, height: 8, channels: 3, background: '#fff' } })
    .tiff()
    .toBuffer();
  for (const bad of [svg, gif, tiff]) {
    await assert.rejects(normalizeImage(bad), (e: unknown) => {
      assert.ok(e instanceof ImageRejected);
      assert.equal(e.code, 'UNSUPPORTED_MEDIA');
      return true;
    });
  }
  const webp = await sharp({ create: { width: 8, height: 8, channels: 3, background: '#0f0' } })
    .webp()
    .toBuffer();
  assert.equal((await normalizeImage(webp)).mime, 'image/webp');
});

test('над тавана на пикселите → TOO_LARGE (decompression bomb, H7)', async () => {
  const png = await sharp({ create: { width: 40, height: 40, channels: 3, background: '#000' } })
    .png()
    .toBuffer();
  await assert.rejects(normalizeImage(png, { maxPixels: 1000 }), (e: unknown) => {
    assert.ok(e instanceof ImageRejected);
    assert.equal(e.code, 'TOO_LARGE');
    return true;
  });
});

test('над тавана на байтовете → TOO_LARGE', async () => {
  const png = await sharp({ create: { width: 8, height: 8, channels: 3, background: '#fff' } })
    .png()
    .toBuffer();
  await assert.rejects(normalizeImage(png, { maxBytes: 10 }), (e: unknown) => {
    assert.ok(e instanceof ImageRejected);
    assert.equal(e.code, 'TOO_LARGE');
    return true;
  });
});

test('maxSide смалява по-голямата страна и пази пропорцията; малките не се уголемяват', async () => {
  const wide = await sharp({
    create: { width: 1200, height: 600, channels: 3, background: '#123' },
  })
    .png()
    .toBuffer();
  const out = await normalizeImage(wide, { maxSide: 512 });
  assert.deepEqual([out.width, out.height], [512, 256]);
  const small = await sharp({ create: { width: 100, height: 40, channels: 3, background: '#123' } })
    .png()
    .toBuffer();
  const same = await normalizeImage(small, { maxSide: 512 });
  assert.deepEqual([same.width, same.height], [100, 40]);
});

test('точно на тавана (байтове и пиксели) се приема; един байт или пиксел отгоре → TOO_LARGE', async () => {
  const png = await sharp({ create: { width: 40, height: 25, channels: 3, background: '#fff' } })
    .png()
    .toBuffer();
  const ok = await normalizeImage(png, { maxBytes: png.length, maxPixels: 40 * 25 });
  assert.equal(ok.mime, 'image/webp');
  assert.equal(ok.width * ok.height, 1000);
  for (const limits of [
    { maxBytes: png.length - 1, maxPixels: 1000 },
    { maxBytes: png.length, maxPixels: 999 },
  ]) {
    await assert.rejects(normalizeImage(png, limits), (e: unknown) => {
      assert.ok(e instanceof ImageRejected);
      assert.equal(e.code, 'TOO_LARGE');
      return true;
    });
  }
});
