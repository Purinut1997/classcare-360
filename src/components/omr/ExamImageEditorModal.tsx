import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Check,
  Crop,
  Eraser,
  FlipHorizontal2,
  FlipVertical2,
  Loader2,
  RefreshCw,
  RotateCcw,
  RotateCw,
  Sparkles,
  Trash2,
  Undo2,
  X,
} from 'lucide-react';

export interface ExamImageEditorModalProps {
  open: boolean;
  imageSrc: string;
  questionNumber: number;
  fileName?: string;
  saving?: boolean;
  onClose: () => void;
  onSave: (editedFile: File) => Promise<void> | void;
}

type ToolMode = 'crop' | 'whiteout';
type RotationDeg = 0 | 90 | 180 | 270;
type AspectPreset = 'free' | '1:1' | '4:3' | '3:2' | '16:9';
type TonePreset = 'original' | 'crisp_color' | 'bw_print' | 'line_art' | 'custom';
type CropHandle = 'nw' | 'n' | 'ne' | 'e' | 'se' | 's' | 'sw' | 'w' | 'move';

interface NormalizedRect {
  x: number;
  y: number;
  w: number;
  h: number;
}

interface WhiteoutBox extends NormalizedRect {
  id: string;
}

interface ToneSettings {
  brightness: number;
  contrast: number;
  saturation: number;
  grayscale: boolean;
  sharpen: boolean;
}

const MIN_CROP_FRACTION = 0.06;
const FULL_RECT: NormalizedRect = { x: 0, y: 0, w: 1, h: 1 };

const TONE_PRESETS: Record<Exclude<TonePreset, 'custom'>, { label: string; settings: ToneSettings }> = {
  original: {
    label: 'ต้นฉบับ',
    settings: { brightness: 100, contrast: 100, saturation: 100, grayscale: false, sharpen: false },
  },
  crisp_color: {
    label: 'สีสดคมชัด',
    settings: { brightness: 104, contrast: 118, saturation: 112, grayscale: false, sharpen: true },
  },
  bw_print: {
    label: 'ขาว-ดำถ่ายเอกสาร',
    settings: { brightness: 108, contrast: 138, saturation: 0, grayscale: true, sharpen: true },
  },
  line_art: {
    label: 'เส้นกราฟคมชัด',
    settings: { brightness: 116, contrast: 165, saturation: 0, grayscale: true, sharpen: true },
  },
};

const ASPECT_OPTIONS: Array<{ id: AspectPreset; label: string; ratio: number | null }> = [
  { id: 'free', label: 'อิสระ', ratio: null },
  { id: '1:1', label: '1:1', ratio: 1 },
  { id: '4:3', label: '4:3', ratio: 4 / 3 },
  { id: '3:2', label: '3:2', ratio: 3 / 2 },
  { id: '16:9', label: '16:9', ratio: 16 / 9 },
];

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

function rotateRectCW(rect: NormalizedRect): NormalizedRect {
  return {
    x: clamp(1 - (rect.y + rect.h), 0, 1),
    y: clamp(rect.x, 0, 1),
    w: clamp(rect.h, 0, 1),
    h: clamp(rect.w, 0, 1),
  };
}

function rotateRectCCW(rect: NormalizedRect): NormalizedRect {
  return {
    x: clamp(rect.y, 0, 1),
    y: clamp(1 - (rect.x + rect.w), 0, 1),
    w: clamp(rect.h, 0, 1),
    h: clamp(rect.w, 0, 1),
  };
}

function flipRectH(rect: NormalizedRect): NormalizedRect {
  return { ...rect, x: clamp(1 - (rect.x + rect.w), 0, 1) };
}

function flipRectV(rect: NormalizedRect): NormalizedRect {
  return { ...rect, y: clamp(1 - (rect.y + rect.h), 0, 1) };
}

function computeCenteredAspectRect(
  pixelRatio: number | null,
  transformedWidth: number,
  transformedHeight: number,
): NormalizedRect {
  if (!pixelRatio || transformedWidth <= 0 || transformedHeight <= 0) {
    return { ...FULL_RECT };
  }
  // In normalized [0..1] space: (w * tw) / (h * th) = pixelRatio => w / h = pixelRatio * (th / tw)
  const normRatio = pixelRatio * (transformedHeight / transformedWidth);
  if (normRatio <= 1) {
    const h = 1;
    const w = clamp(normRatio, MIN_CROP_FRACTION, 1);
    return { x: (1 - w) / 2, y: 0, w, h };
  }
  const w = 1;
  const h = clamp(1 / normRatio, MIN_CROP_FRACTION, 1);
  return { x: 0, y: (1 - h) / 2, w, h };
}

function applyCropResize(
  start: NormalizedRect,
  handle: CropHandle,
  dx: number,
  dy: number,
  normRatio: number | null,
): NormalizedRect {
  if (handle === 'move') {
    return {
      x: clamp(start.x + dx, 0, 1 - start.w),
      y: clamp(start.y + dy, 0, 1 - start.h),
      w: start.w,
      h: start.h,
    };
  }

  let left = start.x;
  let top = start.y;
  let right = start.x + start.w;
  let bottom = start.y + start.h;

  if (normRatio === null) {
    if (handle.includes('w')) left = clamp(start.x + dx, 0, right - MIN_CROP_FRACTION);
    if (handle.includes('e')) right = clamp(start.x + start.w + dx, left + MIN_CROP_FRACTION, 1);
    if (handle.includes('n')) top = clamp(start.y + dy, 0, bottom - MIN_CROP_FRACTION);
    if (handle.includes('s')) bottom = clamp(start.y + start.h + dy, top + MIN_CROP_FRACTION, 1);
    return { x: left, y: top, w: right - left, h: bottom - top };
  }

  // Aspect-locked resize
  const minW = Math.max(MIN_CROP_FRACTION, MIN_CROP_FRACTION * normRatio);
  const minH = minW / normRatio;

  if (handle === 'nw' || handle === 'ne' || handle === 'se' || handle === 'sw') {
    const anchorX = handle.includes('w') ? right : left;
    const anchorY = handle.includes('n') ? bottom : top;
    const maxW = handle.includes('w') ? anchorX : 1 - anchorX;
    const maxH = handle.includes('n') ? anchorY : 1 - anchorY;
    const cappedMaxW = Math.min(maxW, maxH * normRatio);

    const rawW = handle.includes('w') ? start.w - dx : start.w + dx;
    const rawH = handle.includes('n') ? start.h - dy : start.h + dy;
    const proposedW = Math.abs(dx) >= Math.abs(dy) ? rawW : rawH * normRatio;
    const nextW = clamp(proposedW, Math.min(minW, cappedMaxW), cappedMaxW);
    const nextH = Math.max(minH, nextW / normRatio);

    return {
      x: handle.includes('w') ? anchorX - nextW : anchorX,
      y: handle.includes('n') ? anchorY - nextH : anchorY,
      w: nextW,
      h: nextH,
    };
  }

  if (handle === 'w' || handle === 'e') {
    const anchorX = handle === 'w' ? right : left;
    const centerY = (top + bottom) / 2;
    const maxWByX = handle === 'w' ? anchorX : 1 - anchorX;
    const maxHByY = 2 * Math.min(centerY, 1 - centerY);
    const cappedMaxW = Math.min(maxWByX, maxHByY * normRatio);
    const rawW = handle === 'w' ? start.w - dx : start.w + dx;
    const nextW = clamp(rawW, Math.min(minW, cappedMaxW), cappedMaxW);
    const nextH = nextW / normRatio;
    return {
      x: handle === 'w' ? anchorX - nextW : anchorX,
      y: clamp(centerY - nextH / 2, 0, 1 - nextH),
      w: nextW,
      h: nextH,
    };
  }

  // 'n' or 's'
  const anchorY = handle === 'n' ? bottom : top;
  const centerX = (left + right) / 2;
  const maxHByY = handle === 'n' ? anchorY : 1 - anchorY;
  const maxWByX = 2 * Math.min(centerX, 1 - centerX);
  const cappedMaxH = Math.min(maxHByY, maxWByX / normRatio);
  const rawH = handle === 'n' ? start.h - dy : start.h + dy;
  const nextH = clamp(rawH, Math.min(minH, cappedMaxH), cappedMaxH);
  const nextW = nextH * normRatio;
  return {
    x: clamp(centerX - nextW / 2, 0, 1 - nextW),
    y: handle === 'n' ? anchorY - nextH : anchorY,
    w: nextW,
    h: nextH,
  };
}

function applyPixelAdjustments(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  tone: ToneSettings,
) {
  const needsColorPass =
    tone.brightness !== 100 ||
    tone.contrast !== 100 ||
    tone.saturation !== 100 ||
    tone.grayscale;

  const imgData = ctx.getImageData(0, 0, width, height);
  const data = imgData.data;

  if (needsColorPass) {
    const bFactor = tone.brightness / 100;
    const cFactor = tone.contrast / 100;
    const sFactor = tone.grayscale ? 0 : tone.saturation / 100;

    for (let i = 0; i < data.length; i += 4) {
      let r = data[i];
      let g = data[i + 1];
      let b = data[i + 2];

      // Brightness
      r *= bFactor;
      g *= bFactor;
      b *= bFactor;

      // Contrast around mid-gray
      r = (r - 128) * cFactor + 128;
      g = (g - 128) * cFactor + 128;
      b = (b - 128) * cFactor + 128;

      // Saturation / Grayscale (Rec. 709 luma)
      if (sFactor !== 1) {
        const luma = 0.2126 * r + 0.7152 * g + 0.0722 * b;
        r = luma + (r - luma) * sFactor;
        g = luma + (g - luma) * sFactor;
        b = luma + (b - luma) * sFactor;
      }

      data[i] = clamp(Math.round(r), 0, 255);
      data[i + 1] = clamp(Math.round(g), 0, 255);
      data[i + 2] = clamp(Math.round(b), 0, 255);
    }
  }

  if (tone.sharpen && width > 2 && height > 2) {
    const copy = new Uint8ClampedArray(data);
    const amount = 0.35;
    const centerWeight = 1 + 4 * amount;
    const rowStride = width * 4;

    for (let y = 1; y < height - 1; y += 1) {
      for (let x = 1; x < width - 1; x += 1) {
        const idx = (y * width + x) * 4;
        for (let ch = 0; ch < 3; ch += 1) {
          const val =
            copy[idx + ch] * centerWeight -
            amount *
              (copy[idx - 4 + ch] +
                copy[idx + 4 + ch] +
                copy[idx - rowStride + ch] +
                copy[idx + rowStride + ch]);
          data[idx + ch] = clamp(Math.round(val), 0, 255);
        }
      }
    }
  }

  ctx.putImageData(imgData, 0, 0);
}

function drawTransformedImage(
  canvas: HTMLCanvasElement,
  img: HTMLImageElement,
  rotation: RotationDeg,
  flipH: boolean,
  flipV: boolean,
  workW: number,
  workH: number,
) {
  canvas.width = workW;
  canvas.height = workH;
  const ctx = canvas.getContext('2d');
  if (!ctx) return;

  const swapAxes = rotation === 90 || rotation === 270;
  const drawW = swapAxes ? workH : workW;
  const drawH = swapAxes ? workW : workH;

  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, workW, workH);
  ctx.save();
  ctx.translate(workW / 2, workH / 2);
  ctx.scale(flipH ? -1 : 1, flipV ? -1 : 1);
  ctx.rotate((rotation * Math.PI) / 180);
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(img, -drawW / 2, -drawH / 2, drawW, drawH);
  ctx.restore();
}

export function ExamImageEditorModal({
  open,
  imageSrc,
  questionNumber,
  fileName,
  saving = false,
  onClose,
  onSave,
}: ExamImageEditorModalProps) {
  const [loadedResult, setLoadedResult] = useState<{
    src: string;
    img: HTMLImageElement | null;
    error: string | null;
  } | null>(null);

  const [toolMode, setToolMode] = useState<ToolMode>('crop');
  const [rotation, setRotation] = useState<RotationDeg>(0);
  const [flipH, setFlipH] = useState(false);
  const [flipV, setFlipV] = useState(false);
  const [aspectPreset, setAspectPreset] = useState<AspectPreset>('free');
  const [cropRect, setCropRect] = useState<NormalizedRect>({ ...FULL_RECT });
  const [whiteoutBoxes, setWhiteoutBoxes] = useState<WhiteoutBox[]>([]);
  const [draftWhiteout, setDraftWhiteout] = useState<NormalizedRect | null>(null);
  const [activePreset, setActivePreset] = useState<TonePreset>('original');
  const [tone, setTone] = useState<ToneSettings>({ ...TONE_PRESETS.original.settings });
  const [exportError, setExportError] = useState<string | null>(null);

  const stageRef = useRef<HTMLDivElement | null>(null);
  const previewCanvasRef = useRef<HTMLCanvasElement | null>(null);

  const cropDragRef = useRef<{
    handle: CropHandle;
    startClientX: number;
    startClientY: number;
    startRect: NormalizedRect;
    stageWidth: number;
    stageHeight: number;
  } | null>(null);

  const whiteoutDragRef = useRef<{
    startXNorm: number;
    startYNorm: number;
  } | null>(null);

  // Load image cleanly with CORS-safe Blob fetch for remote http(s) URLs
  useEffect(() => {
    if (!open || !imageSrc) return;

    let cancelled = false;
    let revokedObjectUrl: string | null = null;

    const loadImage = async () => {
      let usableSrc = imageSrc;
      const isRemote = imageSrc.startsWith('http://') || imageSrc.startsWith('https://');
      if (isRemote) {
        try {
          const response = await fetch(imageSrc);
          if (response.ok) {
            const blob = await response.blob();
            revokedObjectUrl = URL.createObjectURL(blob);
            usableSrc = revokedObjectUrl;
          }
        } catch {
          // Fall back to crossOrigin anonymous below
        }
      }

      if (cancelled) {
        if (revokedObjectUrl) URL.revokeObjectURL(revokedObjectUrl);
        return;
      }

      const img = new Image();
      if (usableSrc.startsWith('http://') || usableSrc.startsWith('https://')) {
        img.crossOrigin = 'anonymous';
      }
      img.onload = () => {
        if (cancelled) return;
        setLoadedResult({ src: imageSrc, img, error: null });
      };
      img.onerror = () => {
        if (cancelled) return;
        setLoadedResult({
          src: imageSrc,
          img: null,
          error: 'ไม่สามารถโหลดภาพเข้าสู่ตัวแก้ไขได้ กรุณาลองใหม่อีกครั้ง',
        });
      };
      img.src = usableSrc;
    };

    void loadImage();

    return () => {
      cancelled = true;
      if (revokedObjectUrl) {
        URL.revokeObjectURL(revokedObjectUrl);
      }
    };
  }, [open, imageSrc]);

  // Escape closes modal when not saving
  useEffect(() => {
    if (!open) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !saving) {
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [open, saving, onClose]);

  const loadedImage = loadedResult?.src === imageSrc ? loadedResult.img : null;
  const loadError = loadedResult?.src === imageSrc ? loadedResult.error : null;
  const isLoading = open && Boolean(imageSrc) && loadedResult?.src !== imageSrc;

  const transformedDims = useMemo(() => {
    if (!loadedImage) return { width: 800, height: 600 };
    const nw = loadedImage.naturalWidth || loadedImage.width || 800;
    const nh = loadedImage.naturalHeight || loadedImage.height || 600;
    const swapAxes = rotation === 90 || rotation === 270;
    return {
      width: swapAxes ? nh : nw,
      height: swapAxes ? nw : nh,
    };
  }, [loadedImage, rotation]);

  const outputPixelDims = useMemo(() => {
    const sw = Math.max(1, Math.round(cropRect.w * transformedDims.width));
    const sh = Math.max(1, Math.round(cropRect.h * transformedDims.height));
    const scale = Math.min(1, 1600 / sw, 1600 / sh);
    return {
      width: Math.max(1, Math.round(sw * scale)),
      height: Math.max(1, Math.round(sh * scale)),
    };
  }, [cropRect.w, cropRect.h, transformedDims.width, transformedDims.height]);

  // Render preview canvas whenever image or orientation changes
  useEffect(() => {
    const canvas = previewCanvasRef.current;
    if (!open || !canvas || !loadedImage) return;

    const maxPreviewSide = 1200;
    const scale = Math.min(1, maxPreviewSide / Math.max(transformedDims.width, transformedDims.height));
    const previewW = Math.max(1, Math.round(transformedDims.width * scale));
    const previewH = Math.max(1, Math.round(transformedDims.height * scale));
    drawTransformedImage(canvas, loadedImage, rotation, flipH, flipV, previewW, previewH);
  }, [open, loadedImage, rotation, flipH, flipV, transformedDims.width, transformedDims.height]);

  const currentNormRatio = useMemo(() => {
    const found = ASPECT_OPTIONS.find((item) => item.id === aspectPreset);
    if (!found?.ratio) return null;
    return found.ratio * (transformedDims.height / transformedDims.width);
  }, [aspectPreset, transformedDims.height, transformedDims.width]);

  const previewCssFilter = useMemo(() => {
    const parts = [
      `brightness(${tone.brightness}%)`,
      `contrast(${tone.contrast}%)`,
      `saturate(${tone.grayscale ? 0 : tone.saturation}%)`,
    ];
    if (tone.grayscale) parts.push('grayscale(100%)');
    return parts.join(' ');
  }, [tone.brightness, tone.contrast, tone.saturation, tone.grayscale]);

  const handleResetAll = () => {
    setToolMode('crop');
    setRotation(0);
    setFlipH(false);
    setFlipV(false);
    setAspectPreset('free');
    setCropRect({ ...FULL_RECT });
    setWhiteoutBoxes([]);
    setDraftWhiteout(null);
    setActivePreset('original');
    setTone({ ...TONE_PRESETS.original.settings });
    setExportError(null);
  };

  const handleRotate = (dir: 'cw' | 'ccw') => {
    const oddFlip = flipH !== flipV;
    const nextRotation = (
      dir === 'cw'
        ? (rotation + (oddFlip ? 270 : 90)) % 360
        : (rotation + (oddFlip ? 90 : 270)) % 360
    ) as RotationDeg;

    setRotation(nextRotation);
    setWhiteoutBoxes((prev) =>
      prev.map((box) => ({
        id: box.id,
        ...(dir === 'cw' ? rotateRectCW(box) : rotateRectCCW(box)),
      })),
    );
    setCropRect({ ...FULL_RECT });
    setAspectPreset('free');
  };

  const handleFlip = (axis: 'h' | 'v') => {
    if (axis === 'h') {
      setFlipH((prev) => !prev);
      setWhiteoutBoxes((prev) => prev.map((box) => ({ id: box.id, ...flipRectH(box) })));
    } else {
      setFlipV((prev) => !prev);
      setWhiteoutBoxes((prev) => prev.map((box) => ({ id: box.id, ...flipRectV(box) })));
    }
    setCropRect({ ...FULL_RECT });
  };

  const handleSelectAspect = (presetId: AspectPreset) => {
    setAspectPreset(presetId);
    const found = ASPECT_OPTIONS.find((item) => item.id === presetId);
    setCropRect(
      computeCenteredAspectRect(
        found?.ratio ?? null,
        transformedDims.width,
        transformedDims.height,
      ),
    );
  };

  const handleSelectTonePreset = (presetId: Exclude<TonePreset, 'custom'>) => {
    setActivePreset(presetId);
    setTone({ ...TONE_PRESETS[presetId].settings });
  };

  const handleToneChange = (patch: Partial<ToneSettings>) => {
    setActivePreset('custom');
    setTone((prev) => ({ ...prev, ...patch }));
  };

  // Pointer handlers for crop handles
  const startCropDrag = (handle: CropHandle, event: React.PointerEvent<HTMLElement>) => {
    if (toolMode !== 'crop' || !stageRef.current) return;
    event.preventDefault();
    event.stopPropagation();
    const bounds = stageRef.current.getBoundingClientRect();
    if (bounds.width <= 0 || bounds.height <= 0) return;

    event.currentTarget.setPointerCapture(event.pointerId);
    cropDragRef.current = {
      handle,
      startClientX: event.clientX,
      startClientY: event.clientY,
      startRect: cropRect,
      stageWidth: bounds.width,
      stageHeight: bounds.height,
    };
  };

  const moveCropDrag = (event: React.PointerEvent<HTMLElement>) => {
    const drag = cropDragRef.current;
    if (!drag) return;
    const dx = (event.clientX - drag.startClientX) / drag.stageWidth;
    const dy = (event.clientY - drag.startClientY) / drag.stageHeight;
    setCropRect(applyCropResize(drag.startRect, drag.handle, dx, dy, currentNormRatio));
  };

  const endCropDrag = (event: React.PointerEvent<HTMLElement>) => {
    if (!cropDragRef.current) return;
    cropDragRef.current = null;
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId);
    }
  };

  // Pointer handlers for whiteout box drawing
  const startWhiteoutDrag = (event: React.PointerEvent<HTMLDivElement>) => {
    if (toolMode !== 'whiteout' || !stageRef.current) return;
    if ((event.target as HTMLElement).dataset.whiteoutRemove === 'true') return;
    const bounds = stageRef.current.getBoundingClientRect();
    if (bounds.width <= 0 || bounds.height <= 0) return;

    event.preventDefault();
    event.currentTarget.setPointerCapture(event.pointerId);
    const xNorm = clamp((event.clientX - bounds.left) / bounds.width, 0, 1);
    const yNorm = clamp((event.clientY - bounds.top) / bounds.height, 0, 1);
    whiteoutDragRef.current = { startXNorm: xNorm, startYNorm: yNorm };
    setDraftWhiteout({ x: xNorm, y: yNorm, w: 0, h: 0 });
  };

  const moveWhiteoutDrag = (event: React.PointerEvent<HTMLDivElement>) => {
    const drag = whiteoutDragRef.current;
    if (!drag || !stageRef.current) return;
    const bounds = stageRef.current.getBoundingClientRect();
    if (bounds.width <= 0 || bounds.height <= 0) return;

    const currX = clamp((event.clientX - bounds.left) / bounds.width, 0, 1);
    const currY = clamp((event.clientY - bounds.top) / bounds.height, 0, 1);
    const x = Math.min(drag.startXNorm, currX);
    const y = Math.min(drag.startYNorm, currY);
    const w = Math.abs(currX - drag.startXNorm);
    const h = Math.abs(currY - drag.startYNorm);
    setDraftWhiteout({ x, y, w, h });
  };

  const endWhiteoutDrag = (event: React.PointerEvent<HTMLDivElement>) => {
    if (!whiteoutDragRef.current) return;
    whiteoutDragRef.current = null;
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId);
    }
    if (draftWhiteout && draftWhiteout.w >= 0.01 && draftWhiteout.h >= 0.01) {
      setWhiteoutBoxes((prev) => [
        ...prev,
        {
          id: `wo-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          ...draftWhiteout,
        },
      ]);
    }
    setDraftWhiteout(null);
  };

  const handleSaveClick = async () => {
    if (!loadedImage || saving) return;
    setExportError(null);

    try {
      const workCap = 2400;
      const maxTrans = Math.max(transformedDims.width, transformedDims.height);
      const workScale = maxTrans > workCap ? workCap / maxTrans : 1;
      const workW = Math.max(1, Math.round(transformedDims.width * workScale));
      const workH = Math.max(1, Math.round(transformedDims.height * workScale));

      const transformedCanvas = document.createElement('canvas');
      drawTransformedImage(transformedCanvas, loadedImage, rotation, flipH, flipV, workW, workH);

      const sx = clamp(Math.round(cropRect.x * workW), 0, workW - 1);
      const sy = clamp(Math.round(cropRect.y * workH), 0, workH - 1);
      const sw = clamp(Math.round(cropRect.w * workW), 1, workW - sx);
      const sh = clamp(Math.round(cropRect.h * workH), 1, workH - sy);

      const outScale = Math.min(1, 1600 / sw, 1600 / sh);
      const outW = Math.max(1, Math.round(sw * outScale));
      const outH = Math.max(1, Math.round(sh * outScale));

      const outCanvas = document.createElement('canvas');
      outCanvas.width = outW;
      outCanvas.height = outH;
      const outCtx = outCanvas.getContext('2d');
      if (!outCtx) {
        throw new Error('เบราว์เซอร์ไม่รองรับการสร้างภาพแคนวาส');
      }

      outCtx.fillStyle = '#ffffff';
      outCtx.fillRect(0, 0, outW, outH);
      outCtx.imageSmoothingEnabled = true;
      outCtx.imageSmoothingQuality = 'high';
      outCtx.drawImage(transformedCanvas, sx, sy, sw, sh, 0, 0, outW, outH);

      // Apply brightness / contrast / saturation / B&W / sharpen across all browsers including Safari
      applyPixelAdjustments(outCtx, outW, outH, tone);

      // Paint whiteout boxes AFTER tone adjustments so they remain pure #ffffff
      if (whiteoutBoxes.length > 0) {
        outCtx.fillStyle = '#ffffff';
        for (const box of whiteoutBoxes) {
          const bx = ((box.x - cropRect.x) / cropRect.w) * outW;
          const by = ((box.y - cropRect.y) / cropRect.h) * outH;
          const bw = (box.w / cropRect.w) * outW;
          const bh = (box.h / cropRect.h) * outH;
          if (bx + bw > 0 && by + bh > 0 && bx < outW && by < outH) {
            outCtx.fillRect(bx, by, bw, bh);
          }
        }
      }

      const encodeBlob = (mime: string, quality?: number) =>
        new Promise<Blob | null>((resolve) => {
          outCanvas.toBlob((blob) => resolve(blob), mime, quality);
        });

      const webpBlob = (await encodeBlob('image/webp', 0.88)) || (await encodeBlob('image/png'));
      if (!webpBlob) {
        throw new Error('ไม่สามารถส่งออกไฟล์ภาพได้');
      }

      const rawStem = (fileName || `q${questionNumber}`)
        .replace(/\.[^.]+$/, '')
        .replace(/-edited$/, '');
      const ext = webpBlob.type === 'image/png' ? 'png' : 'webp';
      const editedFile = new File([webpBlob], `${rawStem}-edited.${ext}`, {
        type: webpBlob.type || 'image/webp',
      });

      await onSave(editedFile);
    } catch (err) {
      setExportError(err instanceof Error ? err.message : 'ไม่สามารถบันทึกภาพที่แก้ไขได้');
    }
  };

  if (!open) return null;

  const isCropped =
    cropRect.x > 0.002 || cropRect.y > 0.002 || cropRect.w < 0.996 || cropRect.h < 0.996;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={`ครอบตัดและตกแต่งภาพประกอบข้อ ${questionNumber}`}
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-3 backdrop-blur-[2px] sm:p-4"
      onClick={() => {
        if (!saving) onClose();
      }}
    >
      <div
        className="flex max-h-[94vh] w-full max-w-5xl flex-col overflow-hidden rounded-[28px] bg-[#fafbf9] shadow-2xl ring-1 ring-[#dce3d7]"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-center justify-between gap-3 border-b border-[#e5eae2] bg-white px-5 py-3.5">
          <div className="flex items-center gap-2.5">
            <span className="flex h-9 w-9 items-center justify-center rounded-xl border border-[#cfe2d5] bg-[#eaf5ef] text-[#1c573d]">
              <Crop size={17} aria-hidden="true" />
            </span>
            <div>
              <h3 className="text-sm font-extrabold text-[#1f2924]">
                ครอบตัดและตกแต่งภาพประกอบ · ข้อที่ {questionNumber}
              </h3>
              <p className="text-[11px] font-medium text-[#66736b]">
                {toolMode === 'crop'
                  ? 'ลากมุมกรอบหรือขอบเพื่อครอบตัดเฉพาะส่วนที่ต้องการ'
                  : 'ลากบนภาพเพื่อวางแถบสีขาวปิดเฉลย/ข้อความที่ไม่ต้องการ'}
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={saving || isLoading || !loadedImage}
              onClick={handleResetAll}
              className="inline-flex h-8 items-center gap-1 rounded-full border border-[#dce3d7] bg-white px-3 text-[11px] font-bold text-[#4c5751] transition hover:bg-[#f2f5f0] disabled:opacity-45"
            >
              <RefreshCw size={12} aria-hidden="true" />
              <span>รีเซ็ต</span>
            </button>
            <button
              type="button"
              disabled={saving}
              onClick={onClose}
              aria-label="ปิดหน้าต่าง"
              className="grid h-8 w-8 place-items-center rounded-full text-[#75827a] hover:bg-[#f2f4ef] disabled:opacity-45"
            >
              <X size={16} aria-hidden="true" />
            </button>
          </div>
        </div>

        {/* Body */}
        <div className="grid flex-1 grid-cols-1 overflow-y-auto lg:grid-cols-[minmax(0,1fr)_320px]">
          {/* Stage */}
          <div className="flex min-h-[300px] items-center justify-center bg-[#eef2ec] p-4 sm:p-6">
            {isLoading ? (
              <div className="flex flex-col items-center gap-2 text-xs font-bold text-[#4c5751]">
                <Loader2 size={24} className="animate-spin text-[#2f7d5b]" aria-hidden="true" />
                <span>กำลังโหลดภาพต้นฉบับ…</span>
              </div>
            ) : loadError ? (
              <div className="max-w-sm rounded-2xl border border-rose-200 bg-rose-50 px-4 py-3 text-center text-xs font-bold text-rose-700">
                {loadError}
              </div>
            ) : (
              <div
                ref={stageRef}
                onPointerDown={toolMode === 'whiteout' ? startWhiteoutDrag : undefined}
                onPointerMove={toolMode === 'whiteout' ? moveWhiteoutDrag : undefined}
                onPointerUp={toolMode === 'whiteout' ? endWhiteoutDrag : undefined}
                className={`relative inline-block max-w-full overflow-hidden rounded-lg bg-white shadow-md ring-1 ring-black/10 select-none touch-none ${
                  toolMode === 'whiteout' ? 'cursor-crosshair' : ''
                }`}
              >
                <canvas
                  ref={previewCanvasRef}
                  style={{ filter: previewCssFilter }}
                  className="block max-h-[54vh] max-w-full object-contain"
                />

                {/* Committed Whiteout Boxes */}
                {whiteoutBoxes.map((box) => (
                  <div
                    key={box.id}
                    style={{
                      left: `${box.x * 100}%`,
                      top: `${box.y * 100}%`,
                      width: `${box.w * 100}%`,
                      height: `${box.h * 100}%`,
                    }}
                    className={`group absolute bg-white ${
                      toolMode === 'whiteout'
                        ? 'ring-1 ring-[#2f7d5b]/70 hover:ring-2 hover:ring-rose-500'
                        : ''
                    }`}
                  >
                    {toolMode === 'whiteout' ? (
                      <button
                        type="button"
                        data-whiteout-remove="true"
                        title="ลบแถบสีขาวนี้"
                        onPointerDown={(e) => e.stopPropagation()}
                        onClick={(e) => {
                          e.stopPropagation();
                          setWhiteoutBoxes((prev) => prev.filter((item) => item.id !== box.id));
                        }}
                        className="absolute -right-2 -top-2 hidden h-4 w-4 items-center justify-center rounded-full bg-rose-600 text-[10px] font-bold text-white shadow group-hover:flex"
                      >
                        ×
                      </button>
                    ) : null}
                  </div>
                ))}

                {/* Live Whiteout Drawing Box */}
                {draftWhiteout && draftWhiteout.w > 0 && draftWhiteout.h > 0 ? (
                  <div
                    style={{
                      left: `${draftWhiteout.x * 100}%`,
                      top: `${draftWhiteout.y * 100}%`,
                      width: `${draftWhiteout.w * 100}%`,
                      height: `${draftWhiteout.h * 100}%`,
                    }}
                    className="pointer-events-none absolute border border-dashed border-[#2f7d5b] bg-white/90"
                  />
                ) : null}

                {/* Crop Overlay */}
                {toolMode === 'crop' && loadedImage ? (
                  <div className="pointer-events-none absolute inset-0">
                    {/* Top backdrop */}
                    <div
                      style={{ left: 0, top: 0, right: 0, height: `${cropRect.y * 100}%` }}
                      className="absolute bg-slate-950/55"
                    />
                    {/* Bottom backdrop */}
                    <div
                      style={{
                        left: 0,
                        right: 0,
                        bottom: 0,
                        top: `${(cropRect.y + cropRect.h) * 100}%`,
                      }}
                      className="absolute bg-slate-950/55"
                    />
                    {/* Left backdrop */}
                    <div
                      style={{
                        left: 0,
                        top: `${cropRect.y * 100}%`,
                        width: `${cropRect.x * 100}%`,
                        height: `${cropRect.h * 100}%`,
                      }}
                      className="absolute bg-slate-950/55"
                    />
                    {/* Right backdrop */}
                    <div
                      style={{
                        left: `${(cropRect.x + cropRect.w) * 100}%`,
                        top: `${cropRect.y * 100}%`,
                        right: 0,
                        height: `${cropRect.h * 100}%`,
                      }}
                      className="absolute bg-slate-950/55"
                    />

                    {/* Active Crop Box */}
                    <div
                      onPointerDown={(e) => startCropDrag('move', e)}
                      onPointerMove={moveCropDrag}
                      onPointerUp={endCropDrag}
                      onPointerCancel={endCropDrag}
                      style={{
                        left: `${cropRect.x * 100}%`,
                        top: `${cropRect.y * 100}%`,
                        width: `${cropRect.w * 100}%`,
                        height: `${cropRect.h * 100}%`,
                      }}
                      className="pointer-events-auto absolute cursor-move border-2 border-white shadow-[0_0_0_1px_rgba(47,125,91,0.9)]"
                    >
                      {/* Rule-of-thirds guides */}
                      <div className="pointer-events-none absolute inset-0 grid grid-cols-3 grid-rows-3">
                        <div className="border-r border-b border-white/35" />
                        <div className="border-r border-b border-white/35" />
                        <div className="border-b border-white/35" />
                        <div className="border-r border-b border-white/35" />
                        <div className="border-r border-b border-white/35" />
                        <div className="border-b border-white/35" />
                        <div className="border-r border-white/35" />
                        <div className="border-r border-white/35" />
                        <div />
                      </div>

                      {/* 8 Resize Handles */}
                      {(
                        [
                          { handle: 'nw', cls: '-left-1.5 -top-1.5 cursor-nwse-resize' },
                          { handle: 'n', cls: 'left-1/2 -top-1.5 -translate-x-1/2 cursor-ns-resize' },
                          { handle: 'ne', cls: '-right-1.5 -top-1.5 cursor-nesw-resize' },
                          { handle: 'e', cls: '-right-1.5 top-1/2 -translate-y-1/2 cursor-ew-resize' },
                          { handle: 'se', cls: '-bottom-1.5 -right-1.5 cursor-nwse-resize' },
                          { handle: 's', cls: '-bottom-1.5 left-1/2 -translate-x-1/2 cursor-ns-resize' },
                          { handle: 'sw', cls: '-bottom-1.5 -left-1.5 cursor-nesw-resize' },
                          { handle: 'w', cls: '-left-1.5 top-1/2 -translate-y-1/2 cursor-ew-resize' },
                        ] as const
                      ).map((item) => (
                        <div
                          key={item.handle}
                          onPointerDown={(e) => startCropDrag(item.handle, e)}
                          onPointerMove={moveCropDrag}
                          onPointerUp={endCropDrag}
                          onPointerCancel={endCropDrag}
                          className={`absolute h-3.5 w-3.5 rounded-full border-2 border-[#1c573d] bg-white shadow ${item.cls}`}
                        />
                      ))}
                    </div>
                  </div>
                ) : null}
              </div>
            )}
          </div>

          {/* Controls Sidebar */}
          <div className="space-y-4 border-t border-[#e5eae2] bg-white p-4 lg:border-t-0 lg:border-l">
            {/* Tool Mode Switch */}
            <div>
              <div className="mb-1.5 text-[11px] font-extrabold text-[#4c5751]">เครื่องมือหลัก</div>
              <div className="grid grid-cols-2 gap-1.5 rounded-2xl bg-[#f2f5f0] p-1">
                <button
                  type="button"
                  onClick={() => setToolMode('crop')}
                  className={`inline-flex h-8 items-center justify-center gap-1.5 rounded-xl text-xs font-extrabold transition ${
                    toolMode === 'crop'
                      ? 'bg-white text-[#1c573d] shadow-xs'
                      : 'text-[#5c6861] hover:text-[#1f2924]'
                  }`}
                >
                  <Crop size={13} aria-hidden="true" />
                  <span>ครอบตัดภาพ</span>
                </button>
                <button
                  type="button"
                  onClick={() => setToolMode('whiteout')}
                  className={`inline-flex h-8 items-center justify-center gap-1.5 rounded-xl text-xs font-extrabold transition ${
                    toolMode === 'whiteout'
                      ? 'bg-white text-[#1c573d] shadow-xs'
                      : 'text-[#5c6861] hover:text-[#1f2924]'
                  }`}
                >
                  <Eraser size={13} aria-hidden="true" />
                  <span>ป้ายขาวปิดข้อความ</span>
                </button>
              </div>
            </div>

            {toolMode === 'crop' ? (
              <div>
                <div className="mb-1.5 flex items-center justify-between text-[11px] font-extrabold text-[#4c5751]">
                  <span>สัดส่วนครอบตัด</span>
                  {isCropped ? (
                    <button
                      type="button"
                      onClick={() => handleSelectAspect('free')}
                      className="text-[11px] font-bold text-[#2f7d5b] hover:underline"
                    >
                      ใช้เต็มภาพ
                    </button>
                  ) : null}
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {ASPECT_OPTIONS.map((opt) => (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => handleSelectAspect(opt.id)}
                      className={`h-7 rounded-full px-3 text-[11px] font-extrabold transition ${
                        aspectPreset === opt.id
                          ? 'bg-[#2f7d5b] text-white'
                          : 'bg-[#f5f7f3] text-[#4c5751] ring-1 ring-[#dce3d7] hover:bg-[#eaf5ef]'
                      }`}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
              </div>
            ) : (
              <div className="rounded-2xl border border-[#dce6dc] bg-[#f8fbf7] p-3">
                <p className="text-[11px] font-bold text-[#355244]">
                  ลากเมาส์บนภาพเพื่อสร้างแถบสีขาวทับเฉลยหรือข้อความที่ไม่ต้องการ ({whiteoutBoxes.length} จุด)
                </p>
                {whiteoutBoxes.length > 0 ? (
                  <div className="mt-2 flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => setWhiteoutBoxes((prev) => prev.slice(0, -1))}
                      className="inline-flex h-7 items-center gap-1 rounded-full border border-[#dce3d7] bg-white px-2.5 text-[11px] font-bold text-[#4c5751] hover:bg-[#f2f4ef]"
                    >
                      <Undo2 size={11} aria-hidden="true" />
                      <span>ย้อนกลับ</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setWhiteoutBoxes([])}
                      className="inline-flex h-7 items-center gap-1 rounded-full border border-rose-200 bg-white px-2.5 text-[11px] font-bold text-rose-600 hover:bg-rose-50"
                    >
                      <Trash2 size={11} aria-hidden="true" />
                      <span>ล้างทั้งหมด</span>
                    </button>
                  </div>
                ) : null}
              </div>
            )}

            {/* Rotate & Flip */}
            <div>
              <div className="mb-1.5 text-[11px] font-extrabold text-[#4c5751]">หมุนและพลิกภาพ</div>
              <div className="grid grid-cols-4 gap-1.5">
                <button
                  type="button"
                  title="หมุนซ้าย 90 องศา"
                  onClick={() => handleRotate('ccw')}
                  className="inline-flex h-9 flex-col items-center justify-center gap-0.5 rounded-xl border border-[#dce3d7] bg-[#fafbf9] text-[10px] font-bold text-[#3f4b44] transition hover:bg-[#eaf5ef]"
                >
                  <RotateCcw size={13} aria-hidden="true" />
                  <span>ซ้าย 90°</span>
                </button>
                <button
                  type="button"
                  title="หมุนขวา 90 องศา"
                  onClick={() => handleRotate('cw')}
                  className="inline-flex h-9 flex-col items-center justify-center gap-0.5 rounded-xl border border-[#dce3d7] bg-[#fafbf9] text-[10px] font-bold text-[#3f4b44] transition hover:bg-[#eaf5ef]"
                >
                  <RotateCw size={13} aria-hidden="true" />
                  <span>ขวา 90°</span>
                </button>
                <button
                  type="button"
                  title="พลิกแนวนอน"
                  onClick={() => handleFlip('h')}
                  className={`inline-flex h-9 flex-col items-center justify-center gap-0.5 rounded-xl border text-[10px] font-bold transition ${
                    flipH
                      ? 'border-[#2f7d5b] bg-[#eaf5ef] text-[#1c573d]'
                      : 'border-[#dce3d7] bg-[#fafbf9] text-[#3f4b44] hover:bg-[#eaf5ef]'
                  }`}
                >
                  <FlipHorizontal2 size={13} aria-hidden="true" />
                  <span>พลิกข้าง</span>
                </button>
                <button
                  type="button"
                  title="พลิกแนวตั้ง"
                  onClick={() => handleFlip('v')}
                  className={`inline-flex h-9 flex-col items-center justify-center gap-0.5 rounded-xl border text-[10px] font-bold transition ${
                    flipV
                      ? 'border-[#2f7d5b] bg-[#eaf5ef] text-[#1c573d]'
                      : 'border-[#dce3d7] bg-[#fafbf9] text-[#3f4b44] hover:bg-[#eaf5ef]'
                  }`}
                >
                  <FlipVertical2 size={13} aria-hidden="true" />
                  <span>กลับหัว</span>
                </button>
              </div>
            </div>

            {/* Print Enhancement Presets */}
            <div>
              <div className="mb-1.5 flex items-center gap-1 text-[11px] font-extrabold text-[#4c5751]">
                <Sparkles size={12} className="text-[#2f7d5b]" aria-hidden="true" />
                <span>ตกแต่งภาพสำหรับพิมพ์ข้อสอบ</span>
              </div>
              <div className="grid grid-cols-2 gap-1.5">
                {(Object.keys(TONE_PRESETS) as Array<Exclude<TonePreset, 'custom'>>).map(
                  (presetKey) => (
                    <button
                      key={presetKey}
                      type="button"
                      onClick={() => handleSelectTonePreset(presetKey)}
                      className={`h-8 rounded-xl px-2.5 text-[11px] font-extrabold transition ${
                        activePreset === presetKey
                          ? 'bg-[#2f7d5b] text-white'
                          : 'bg-[#f5f7f3] text-[#4c5751] ring-1 ring-[#dce3d7] hover:bg-[#eaf5ef]'
                      }`}
                    >
                      {TONE_PRESETS[presetKey].label}
                    </button>
                  ),
                )}
              </div>
            </div>

            {/* Fine Tone Sliders */}
            <div className="space-y-2.5 rounded-2xl border border-[#e5eae2] bg-[#fafbf9] p-3">
              <div>
                <div className="mb-1 flex justify-between text-[11px] font-bold text-[#4c5751]">
                  <span>ความสว่าง</span>
                  <span>{tone.brightness}%</span>
                </div>
                <input
                  type="range"
                  min={60}
                  max={150}
                  value={tone.brightness}
                  onChange={(e) => handleToneChange({ brightness: Number(e.target.value) })}
                  className="h-1.5 w-full cursor-pointer accent-[#2f7d5b]"
                />
              </div>

              <div>
                <div className="mb-1 flex justify-between text-[11px] font-bold text-[#4c5751]">
                  <span>ความคมชัด (Contrast)</span>
                  <span>{tone.contrast}%</span>
                </div>
                <input
                  type="range"
                  min={60}
                  max={200}
                  value={tone.contrast}
                  onChange={(e) => handleToneChange({ contrast: Number(e.target.value) })}
                  className="h-1.5 w-full cursor-pointer accent-[#2f7d5b]"
                />
              </div>

              <div>
                <div className="mb-1 flex justify-between text-[11px] font-bold text-[#4c5751]">
                  <span>ความสดสี</span>
                  <span>{tone.grayscale ? 'ขาว-ดำ' : `${tone.saturation}%`}</span>
                </div>
                <input
                  type="range"
                  min={0}
                  max={160}
                  disabled={tone.grayscale}
                  value={tone.grayscale ? 0 : tone.saturation}
                  onChange={(e) => handleToneChange({ saturation: Number(e.target.value) })}
                  className="h-1.5 w-full cursor-pointer accent-[#2f7d5b] disabled:opacity-40"
                />
              </div>

              <div className="space-y-1.5 pt-1 text-[11px] font-bold text-[#3f4b44]">
                <label className="flex cursor-pointer items-center gap-2">
                  <input
                    type="checkbox"
                    checked={tone.grayscale}
                    onChange={(e) =>
                      handleToneChange({
                        grayscale: e.target.checked,
                        saturation: e.target.checked ? 0 : 100,
                      })
                    }
                    className="h-3.5 w-3.5 rounded accent-[#2f7d5b]"
                  />
                  <span>โหมดขาว-ดำ (เหมาะพิมพ์/ถ่ายเอกสาร)</span>
                </label>
                <label className="flex cursor-pointer items-center gap-2">
                  <input
                    type="checkbox"
                    checked={tone.sharpen}
                    onChange={(e) => handleToneChange({ sharpen: e.target.checked })}
                    className="h-3.5 w-3.5 rounded accent-[#2f7d5b]"
                  />
                  <span>เพิ่มความคมเส้นและตัวอักษร</span>
                </label>
              </div>
            </div>
          </div>
        </div>

        {/* Footer */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[#e5eae2] bg-white px-5 py-3">
          <div className="text-[11px] font-bold text-[#5c6861]">
            {exportError ? (
              <span className="text-rose-600">{exportError}</span>
            ) : (
              <span>
                ขนาดหลังครอบตัด: {outputPixelDims.width} × {outputPixelDims.height} px · บันทึกเป็น .webp
              </span>
            )}
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={saving}
              onClick={onClose}
              className="h-9 rounded-full border border-[#dce3d7] bg-white px-4 text-xs font-bold text-[#5c6861] hover:bg-[#f5f7f3] disabled:opacity-45"
            >
              ยกเลิก
            </button>
            <button
              type="button"
              disabled={saving || isLoading || !loadedImage}
              onClick={() => void handleSaveClick()}
              className="inline-flex h-9 items-center gap-1.5 rounded-full bg-[#2f7d5b] px-5 text-xs font-extrabold text-white shadow-2xs transition hover:brightness-105 disabled:opacity-50"
            >
              {saving ? (
                <Loader2 size={14} className="animate-spin" aria-hidden="true" />
              ) : (
                <Check size={14} aria-hidden="true" />
              )}
              <span>{saving ? 'กำลังอัปโหลด .webp...' : 'บันทึกภาพที่แต่งแล้ว'}</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
