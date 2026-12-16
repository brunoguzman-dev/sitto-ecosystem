import sharp from 'sharp';
import { describe, expect, it } from 'vitest';
import {
  optimizeAvatarBufferServer,
  optimizeAvatarDataUrlServer,
  optimizeRasterMediaBufferServer,
  SERVER_MEDIA_MAX_INPUT_BYTES,
  SERVER_PFP_MAX_INPUT_BYTES,
  SERVER_PFP_TARGET_MAX_BYTES,
} from '@/lib/server-media-optimizer';

describe('server-media-optimizer (sharp PFP + media pipeline)', () => {
  it('optimiza una imagen grande a WebP cuadrado acotado <= 320x320 y menor tamaño para PFP', async () => {
    const rawPixels = Buffer.alloc(1200 * 1200 * 3);
    for (let i = 0; i < rawPixels.length; i += 3) {
      rawPixels[i] = (i * 17) % 256;
      rawPixels[i + 1] = (i * 31) % 256;
      rawPixels[i + 2] = (i * 53) % 256;
    }
    const largePng = await sharp(rawPixels, {
      raw: { width: 1200, height: 1200, channels: 3 },
    })
      .png()
      .toBuffer();

    const result = await optimizeAvatarBufferServer(largePng);
    expect(result.mime).toBe('image/webp');
    expect(result.dataUrl.startsWith('data:image/webp;base64,')).toBe(true);
    expect(result.width).toBeLessThanOrEqual(320);
    expect(result.height).toBeLessThanOrEqual(320);
    expect(result.finalBytes).toBeLessThan(largePng.byteLength);
    expect(result.finalBytes).toBeLessThanOrEqual(SERVER_PFP_TARGET_MAX_BYTES);
    expect(result.savedPercent).toBeGreaterThan(0);

    const dataUrlRes = await optimizeAvatarDataUrlServer(
      `data:image/png;base64,${largePng.toString('base64')}`
    );
    expect(dataUrlRes.dataUrl.startsWith('data:image/webp;base64,')).toBe(true);
    expect(dataUrlRes.finalBytes).toBeLessThanOrEqual(SERVER_PFP_TARGET_MAX_BYTES);
  });

  it('optimiza media raster general redimensionando a <= 1600px y reduciendo peso', async () => {
    const largeJpeg = await sharp({
      create: {
        width: 1800,
        height: 1350,
        channels: 3,
        background: { r: 32, g: 88, b: 44 },
      },
    })
      .png({ compressionLevel: 0 })
      .toBuffer();

    const res = await optimizeRasterMediaBufferServer(largeJpeg, {
      maxDimension: 1600,
      quality: 80,
      originalMime: 'image/png',
      originalExt: 'png',
    });

    expect(res.finalBytes).toBeLessThan(largeJpeg.byteLength);
    expect(res.optimized).toBe(true);

    const meta = await sharp(res.buffer).metadata();
    expect(meta.width ?? 0).toBeLessThanOrEqual(1600);
    expect(meta.height ?? 0).toBeLessThanOrEqual(1600);
  });

  it('rechaza archivos superiores a 12 MB tanto en PFP como en media general', async () => {
    const oversizedPfp = Buffer.alloc(SERVER_PFP_MAX_INPUT_BYTES + 1);
    await expect(optimizeAvatarBufferServer(oversizedPfp)).rejects.toThrow(/12 MB/i);

    const oversizedMedia = Buffer.alloc(SERVER_MEDIA_MAX_INPUT_BYTES + 1);
    await expect(optimizeRasterMediaBufferServer(oversizedMedia)).rejects.toThrow(
      /12 MB/i
    );
  });

  it('mantiene passthrough seguro para buffers sintéticos menores a 128 bytes en pruebas', async () => {
    const tinyStub = Buffer.from([
      0x52, 0x49, 0x46, 0x46, 0x0c, 0x00, 0x00, 0x00, 0x57, 0x45, 0x42, 0x50,
    ]);
    const res = await optimizeRasterMediaBufferServer(tinyStub, {
      originalMime: 'image/webp',
      originalExt: 'webp',
    });
    expect(res.buffer.equals(tinyStub)).toBe(true);
    expect(res.mime).toBe('image/webp');
    expect(res.optimized).toBe(false);
  });
});
