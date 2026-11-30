import { jsPDF } from 'jspdf';

export type PortalImagePresetId = 'photo-200x230' | 'signature-10kb' | 'custom';

export interface ProcessedImageResult {
  blob: Blob;
  dataUrl: string;
  fileName: string;
  width: number;
  height: number;
  sizeBytes: number;
  originalSizeBytes: number;
  targetMaxBytes: number;
  qualityUsed: number;
  metTarget: boolean;
}

export interface ProcessedPdfResult {
  blob: Blob;
  fileName: string;
  pageCount: number;
  sizeBytes: number;
  originalSizeBytes: number;
  targetMaxBytes: number;
  metTarget: boolean;
}

function loadImageElement(file: File): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const objectUrl = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      URL.revokeObjectURL(objectUrl);
      resolve(img);
    };
    img.onerror = () => {
      URL.revokeObjectURL(objectUrl);
      reject(new Error(`Could not decode image "${file.name}". Please choose a JPG, PNG, or WebP image.`));
    };
    img.src = objectUrl;
  });
}

function canvasToBlob(
  canvas: HTMLCanvasElement,
  mimeType: string,
  quality: number,
): Promise<Blob> {
  return new Promise((resolve, reject) => {
    canvas.toBlob(
      (blob) => {
        if (!blob) {
          reject(new Error('Browser could not encode the resized image.'));
          return;
        }
        resolve(blob);
      },
      mimeType,
      quality,
    );
  });
}

function blobToDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error('Could not read encoded image data.'));
    reader.readAsDataURL(blob);
  });
}

/**
 * 100% client-side image crop -> exact pixel resize -> binary-search KB compression.
 * Never uploads sensitive photos or signatures to any server.
 */
export async function preparePortalImage(
  file: File,
  options: {
    targetWidth: number;
    targetHeight: number;
    maxKb: number;
    grayscaleContrast?: boolean;
    outputBaseName?: string;
  },
): Promise<ProcessedImageResult> {
  const img = await loadImageElement(file);
  const targetWidth = Math.max(40, Math.round(options.targetWidth));
  const targetHeight = Math.max(20, Math.round(options.targetHeight));
  const targetMaxBytes = Math.max(3, options.maxKb) * 1024;

  const canvas = document.createElement('canvas');
  canvas.width = targetWidth;
  canvas.height = targetHeight;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('Canvas 2D context is unavailable in this browser.');
  }

  // Always fill clean white background first so transparent PNGs convert cleanly to JPEG.
  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(0, 0, targetWidth, targetHeight);
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';

  const srcAspect = img.naturalWidth / Math.max(1, img.naturalHeight);
  const dstAspect = targetWidth / targetHeight;

  if (options.grayscaleContrast) {
    // Fit signature cleanly inside box with padding without clipping strokes
    const scale = Math.min(
      (targetWidth - 8) / Math.max(1, img.naturalWidth),
      (targetHeight - 6) / Math.max(1, img.naturalHeight),
    );
    const drawW = Math.max(1, Math.round(img.naturalWidth * scale));
    const drawH = Math.max(1, Math.round(img.naturalHeight * scale));
    const offsetX = Math.round((targetWidth - drawW) / 2);
    const offsetY = Math.round((targetHeight - drawH) / 2);
    ctx.drawImage(img, offsetX, offsetY, drawW, drawH);

    // Lighten paper background & crisp up ink contrast for <10KB clarity
    const imgData = ctx.getImageData(0, 0, targetWidth, targetHeight);
    const data = imgData.data;
    for (let i = 0; i < data.length; i += 4) {
      const lum = 0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2];
      const boosted = lum > 175 ? 255 : Math.max(0, Math.round((lum - 35) * 1.15));
      data[i] = boosted;
      data[i + 1] = boosted;
      data[i + 2] = boosted;
    }
    ctx.putImageData(imgData, 0, 0);
  } else {
    // Center-crop to target aspect ratio (e.g. 200x230 passport portrait) BEFORE resizing
    let sx = 0;
    let sy = 0;
    let sWidth = img.naturalWidth;
    let sHeight = img.naturalHeight;
    if (srcAspect > dstAspect) {
      sWidth = Math.round(img.naturalHeight * dstAspect);
      sx = Math.round((img.naturalWidth - sWidth) / 2);
    } else if (srcAspect < dstAspect) {
      sHeight = Math.round(img.naturalWidth / dstAspect);
      // Bias slightly upward for portrait heads
      sy = Math.max(0, Math.round((img.naturalHeight - sHeight) * 0.3));
    }
    ctx.drawImage(img, sx, sy, sWidth, sHeight, 0, 0, targetWidth, targetHeight);
  }

  // Binary search JPEG quality to hit strictly <= targetMaxBytes with highest crispness
  let low = 0.12;
  let high = 0.94;
  let bestBlob = await canvasToBlob(canvas, 'image/jpeg', 0.8);
  let bestQuality = 0.8;

  if (bestBlob.size > targetMaxBytes) {
    let minQualityBlob = await canvasToBlob(canvas, 'image/jpeg', low);
    if (minQualityBlob.size >= targetMaxBytes) {
      bestBlob = minQualityBlob;
      bestQuality = low;
    } else {
      bestBlob = minQualityBlob;
      bestQuality = low;
      for (let step = 0; step < 8; step++) {
        const mid = (low + high) / 2;
        const candidate = await canvasToBlob(canvas, 'image/jpeg', mid);
        if (candidate.size <= targetMaxBytes) {
          bestBlob = candidate;
          bestQuality = mid;
          low = mid;
        } else {
          high = mid;
        }
      }
      minQualityBlob = bestBlob;
    }
  } else {
    // Can we raise quality even higher while remaining <= targetMaxBytes?
    const maxQualityBlob = await canvasToBlob(canvas, 'image/jpeg', 0.92);
    if (maxQualityBlob.size <= targetMaxBytes) {
      bestBlob = maxQualityBlob;
      bestQuality = 0.92;
    } else {
      low = 0.8;
      high = 0.92;
      for (let step = 0; step < 6; step++) {
        const mid = (low + high) / 2;
        const candidate = await canvasToBlob(canvas, 'image/jpeg', mid);
        if (candidate.size <= targetMaxBytes) {
          bestBlob = candidate;
          bestQuality = mid;
          low = mid;
        } else {
          high = mid;
        }
      }
    }
  }

  const dataUrl = await blobToDataUrl(bestBlob);
  const baseName =
    options.outputBaseName ||
    file.name.replace(/\.[^/.]+$/, '').replace(/[^a-zA-Z0-9_-]/g, '_') ||
    'portal_upload';

  return {
    blob: bestBlob,
    dataUrl,
    fileName: `${baseName}_${targetWidth}x${targetHeight}.jpg`,
    width: targetWidth,
    height: targetHeight,
    sizeBytes: bestBlob.size,
    originalSizeBytes: file.size,
    targetMaxBytes,
    qualityUsed: Math.round(bestQuality * 100),
    metTarget: bestBlob.size <= targetMaxBytes,
  };
}

/**
 * 100% client-side readable Marksheet / Certificate PDF compressor (strictly <= targetMaxKb).
 * Scales image pages down gracefully in DPI + JPEG quality so grades remain sharp.
 */
export async function buildCompressedMarksheetPdf(
  files: File[],
  maxKb = 300,
): Promise<ProcessedPdfResult> {
  if (files.length === 0) {
    throw new Error('Select at least one marksheet image (JPG or PNG).');
  }

  const targetMaxBytes = Math.max(50, maxKb) * 1024;
  const originalSizeBytes = files.reduce((sum, f) => sum + f.size, 0);
  const loadedImages = await Promise.all(files.map((f) => loadImageElement(f)));

  // Try progressive readability-preserving passes until total PDF fits <= targetMaxBytes
  const passes = [
    { maxLongEdge: 1400, quality: 0.78 },
    { maxLongEdge: 1200, quality: 0.66 },
    { maxLongEdge: 1050, quality: 0.54 },
    { maxLongEdge: 900, quality: 0.44 },
    { maxLongEdge: 760, quality: 0.36 },
  ];

  let finalBlob: Blob | null = null;

  for (const pass of passes) {
    const doc = new jsPDF({ unit: 'pt', format: 'a4', compress: true });
    const pageW = doc.internal.pageSize.getWidth();
    const pageH = doc.internal.pageSize.getHeight();
    const margin = 18;

    for (let i = 0; i < loadedImages.length; i++) {
      const img = loadedImages[i];
      if (i > 0) doc.addPage();

      const scale = Math.min(
        1,
        pass.maxLongEdge / Math.max(img.naturalWidth, img.naturalHeight, 1),
      );
      const cw = Math.max(200, Math.round(img.naturalWidth * scale));
      const ch = Math.max(200, Math.round(img.naturalHeight * scale));

      const canvas = document.createElement('canvas');
      canvas.width = cw;
      canvas.height = ch;
      const ctx = canvas.getContext('2d');
      if (!ctx) continue;

      ctx.fillStyle = '#FFFFFF';
      ctx.fillRect(0, 0, cw, ch);
      ctx.imageSmoothingEnabled = true;
      ctx.imageSmoothingQuality = 'high';
      ctx.drawImage(img, 0, 0, cw, ch);

      const jpegDataUrl = canvas.toDataURL('image/jpeg', pass.quality);
      const availW = pageW - margin * 2;
      const availH = pageH - margin * 2;
      const fitScale = Math.min(availW / cw, availH / ch);
      const drawW = cw * fitScale;
      const drawH = ch * fitScale;
      const x = (pageW - drawW) / 2;
      const y = (pageH - drawH) / 2;

      doc.addImage(jpegDataUrl, 'JPEG', x, y, drawW, drawH, undefined, 'FAST');
    }

    const pdfBlob = doc.output('blob');
    finalBlob = pdfBlob;
    if (pdfBlob.size <= targetMaxBytes) {
      break;
    }
  }

  if (!finalBlob) {
    throw new Error('Could not generate PDF.');
  }

  const baseName =
    files[0].name.replace(/\.[^/.]+$/, '').replace(/[^a-zA-Z0-9_-]/g, '_') ||
    'marksheet';

  return {
    blob: finalBlob,
    fileName: `${baseName}_under_${maxKb}KB.pdf`,
    pageCount: loadedImages.length,
    sizeBytes: finalBlob.size,
    originalSizeBytes,
    targetMaxBytes,
    metTarget: finalBlob.size <= targetMaxBytes,
  };
}

export function triggerBlobDownload(blob: Blob, fileName: string) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = fileName;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}
