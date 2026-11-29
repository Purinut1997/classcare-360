import jsQR from 'jsqr';
import type { UnifiedOmrGeometry, OmrPoint } from './omrGeometry';
import type { ScannedAnswerDetail } from '../types/omr';

export interface QuadDetectionResult {
  detected: boolean;
  corners: [OmrPoint, OmrPoint, OmrPoint, OmrPoint] | null; // ordered CW around centroid
  concentricCount: number;
  areaRatio: number;
  qualityScore: number; // 0..1
  recoveredFourthCorner?: boolean;
  reconstructedIndex?: number; // index 0..3 in corners that was mathematically reconstructed
}

export interface DecodedQrResult {
  raw: string;
  parsed: Record<string, unknown> | null;
}

export interface PerspectiveWarpOutput {
  warpedCanvas: HTMLCanvasElement;
  perspectiveCorrected: boolean;
  recoveredFourthCorner: boolean;
  detectedOrientation: 0 | 90 | 180 | 270;
  quadDetection: QuadDetectionResult;
}

export interface RowAlignmentOffset {
  dx: number;
  dy: number;
  confidence: number;
}

/**
 * 8-DOF Planar Homography Matrix mapping destination (u, v) -> source (x, y).
 * Computed by solving A * h = b via Gaussian elimination with partial pivoting.
 */
export function computeHomography(
  dstPts: [OmrPoint, OmrPoint, OmrPoint, OmrPoint],
  srcPts: [OmrPoint, OmrPoint, OmrPoint, OmrPoint]
): number[] | null {
  // We solve 8 unknowns [h0, h1, h2, h3, h4, h5, h6, h7] with h8 = 1
  const a: number[][] = [];
  const b: number[] = [];

  for (let i = 0; i < 4; i++) {
    const u = dstPts[i].x;
    const v = dstPts[i].y;
    const x = srcPts[i].x;
    const y = srcPts[i].y;

    a.push([u, v, 1, 0, 0, 0, -u * x, -v * x]);
    b.push(x);

    a.push([0, 0, 0, u, v, 1, -u * y, -v * y]);
    b.push(y);
  }

  const n = 8;
  for (let col = 0; col < n; col++) {
    let pivotRow = col;
    let maxVal = Math.abs(a[col][col]);
    for (let r = col + 1; r < n; r++) {
      const val = Math.abs(a[r][col]);
      if (val > maxVal) {
        maxVal = val;
        pivotRow = r;
      }
    }

    if (maxVal < 1e-9) return null;

    if (pivotRow !== col) {
      [a[col], a[pivotRow]] = [a[pivotRow], a[col]];
      [b[col], b[pivotRow]] = [b[pivotRow], b[col]];
    }

    const pivot = a[col][col];
    for (let j = col; j < n; j++) a[col][j] /= pivot;
    b[col] /= pivot;

    for (let r = 0; r < n; r++) {
      if (r === col) continue;
      const factor = a[r][col];
      if (Math.abs(factor) < 1e-12) continue;
      for (let j = col; j < n; j++) a[r][j] -= factor * a[col][j];
      b[r] -= factor * b[col];
    }
  }

  return [...b, 1];
}

export function applyHomography(h: number[], u: number, v: number): OmrPoint {
  const denom = h[6] * u + h[7] * v + h[8];
  if (Math.abs(denom) < 1e-8) return { x: 0, y: 0 };
  return {
    x: (h[0] * u + h[1] * v + h[2]) / denom,
    y: (h[3] * u + h[4] * v + h[5]) / denom,
  };
}

interface DarkComponent {
  id: number;
  area: number;
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
  cx: number;
  cy: number;
  width: number;
  height: number;
  isConcentric: boolean;
  score: number;
}

function buildGrayscaleBuffer(imageData: ImageData): Uint8Array {
  const { data, width, height } = imageData;
  const gray = new Uint8Array(width * height);
  for (let i = 0, p = 0; i < data.length; i += 4, p++) {
    gray[p] = (0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2]) | 0;
  }
  return gray;
}

function buildIntegralImage(gray: Uint8Array, width: number, height: number): Int32Array {
  const w1 = width + 1;
  const integral = new Int32Array(w1 * (height + 1));
  for (let y = 0; y < height; y++) {
    let rowSum = 0;
    const grayOffset = y * width;
    const prevOffset = y * w1;
    const curOffset = (y + 1) * w1;
    for (let x = 0; x < width; x++) {
      rowSum += gray[grayOffset + x];
      integral[curOffset + x + 1] = integral[prevOffset + x + 1] + rowSum;
    }
  }
  return integral;
}

function adaptiveBinarize(
  gray: Uint8Array,
  integral: Int32Array,
  width: number,
  height: number,
  thresholdFactor = 0.86,
  maxLum = 210,
  windowScale = 0.04
): Uint8Array {
  const binary = new Uint8Array(width * height);
  const w1 = width + 1;
  const halfWin = Math.max(10, Math.round(Math.min(width, height) * windowScale));

  for (let y = 0; y < height; y++) {
    const y0 = Math.max(0, y - halfWin);
    const y1 = Math.min(height - 1, y + halfWin);
    const r0 = y0 * w1;
    const r1 = (y1 + 1) * w1;
    const yOff = y * width;

    for (let x = 0; x < width; x++) {
      const x0 = Math.max(0, x - halfWin);
      const x1 = Math.min(width - 1, x + halfWin);
      const count = (x1 - x0 + 1) * (y1 - y0 + 1);
      const sum = integral[r1 + x1 + 1] - integral[r0 + x1 + 1] - integral[r1 + x0] + integral[r0 + x0];
      const localMean = sum / count;
      const lum = gray[yOff + x];
      if (lum < localMean * thresholdFactor && lum < maxLum) {
        binary[yOff + x] = 1;
      }
    }
  }
  return binary;
}

function cross(o: OmrPoint, a: OmrPoint, b: OmrPoint): number {
  return (a.x - o.x) * (b.y - o.y) - (a.y - o.y) * (b.x - o.x);
}

function isConvexQuad(pts: [OmrPoint, OmrPoint, OmrPoint, OmrPoint]): boolean {
  let sign = 0;
  for (let i = 0; i < 4; i++) {
    const c = cross(pts[i], pts[(i + 1) % 4], pts[(i + 2) % 4]);
    if (Math.abs(c) < 1e-4) return false;
    const s = c > 0 ? 1 : -1;
    if (sign === 0) sign = s;
    else if (s !== sign) return false;
  }
  return true;
}

function quadArea(pts: [OmrPoint, OmrPoint, OmrPoint, OmrPoint]): number {
  let s = 0;
  for (let i = 0; i < 4; i++) {
    const j = (i + 1) % 4;
    s += pts[i].x * pts[j].y - pts[j].x * pts[i].y;
  }
  return Math.abs(s) * 0.5;
}

function orderClockwise(pts: [OmrPoint, OmrPoint, OmrPoint, OmrPoint]): [OmrPoint, OmrPoint, OmrPoint, OmrPoint] {
  const cx = (pts[0].x + pts[1].x + pts[2].x + pts[3].x) / 4;
  const cy = (pts[0].y + pts[1].y + pts[2].y + pts[3].y) / 4;
  const sorted = [...pts].sort(
    (a, b) => Math.atan2(a.y - cy, a.x - cx) - Math.atan2(b.y - cy, b.x - cx)
  );
  return [sorted[0], sorted[1], sorted[2], sorted[3]];
}

function dist(a: OmrPoint, b: OmrPoint): number {
  return Math.hypot(a.x - b.x, a.y - b.y);
}

function runFiducialDetectionPass(
  gray: Uint8Array,
  integral: Int32Array,
  w: number,
  h: number,
  scale: number,
  passCfg: {
    thresholdFactor: number;
    maxLum: number;
    windowScale: number;
    maxOppRatio: number;
    minAspect: number;
    maxAspect: number;
  }
): QuadDetectionResult {
  const binary = adaptiveBinarize(
    gray,
    integral,
    w,
    h,
    passCfg.thresholdFactor,
    passCfg.maxLum,
    passCfg.windowScale
  );

  // Iterative 4-connected CCL
  const labels = new Int32Array(w * h);
  const queue = new Int32Array(w * h);
  const components: DarkComponent[] = [];
  let nextLabel = 1;

  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const startIdx = y * w + x;
      if (binary[startIdx] !== 1 || labels[startIdx] !== 0) continue;

      const label = nextLabel++;
      labels[startIdx] = label;
      let qHead = 0;
      let qTail = 0;
      queue[qTail++] = startIdx;

      let area = 0;
      let minX = x;
      let maxX = x;
      let minY = y;
      let maxY = y;
      let sumX = 0;
      let sumY = 0;

      while (qHead < qTail) {
        const idx = queue[qHead++];
        const py = (idx / w) | 0;
        const px = idx - py * w;
        area++;
        if (px < minX) minX = px;
        if (px > maxX) maxX = px;
        if (py < minY) minY = py;
        if (py > maxY) maxY = py;
        sumX += px;
        sumY += py;

        if (px > 0 && binary[idx - 1] === 1 && labels[idx - 1] === 0) {
          labels[idx - 1] = label;
          queue[qTail++] = idx - 1;
        }
        if (px + 1 < w && binary[idx + 1] === 1 && labels[idx + 1] === 0) {
          labels[idx + 1] = label;
          queue[qTail++] = idx + 1;
        }
        if (py > 0 && binary[idx - w] === 1 && labels[idx - w] === 0) {
          labels[idx - w] = label;
          queue[qTail++] = idx - w;
        }
        if (py + 1 < h && binary[idx + w] === 1 && labels[idx + w] === 0) {
          labels[idx + w] = label;
          queue[qTail++] = idx + w;
        }
      }

      const bw = maxX - minX + 1;
      const bh = maxY - minY + 1;
      if (area >= 4 && bw <= w * 0.14 && bh <= h * 0.14 && bw >= 3 && bh >= 3) {
        components.push({
          id: label,
          area,
          minX,
          maxX,
          minY,
          maxY,
          cx: sumX / area,
          cy: sumY / area,
          width: bw,
          height: bh,
          isConcentric: false,
          score: 0,
        });
      }
    }
  }

  // Filter potential outer fiducial targets & check concentric inner-dot matches
  const minTargetSize = Math.max(6, Math.min(w, h) * 0.013);
  const maxTargetSize = Math.min(w, h) * 0.11;
  const candidates: DarkComponent[] = [];

  for (const outer of components) {
    if (outer.width < minTargetSize || outer.height < minTargetSize) continue;
    if (outer.width > maxTargetSize || outer.height > maxTargetSize) continue;
    const aspect = outer.width / outer.height;
    if (aspect < passCfg.minAspect || aspect > passCfg.maxAspect) continue;

    // Look for an inner dark dot nested strictly inside outer's bounding box around same centroid
    let hasInnerDot = false;
    const tol = Math.max(2.5, Math.max(outer.width, outer.height) * 0.25);
    for (const inner of components) {
      if (inner.id === outer.id) continue;
      if (
        inner.minX > outer.minX &&
        inner.maxX < outer.maxX &&
        inner.minY > outer.minY &&
        inner.maxY < outer.maxY &&
        inner.area < outer.area * 0.68
      ) {
        const dCenter = Math.hypot(inner.cx - outer.cx, inner.cy - outer.cy);
        if (dCenter <= tol) {
          hasInnerDot = true;
          break;
        }
      }
    }

    // Ring check also verifies centroid dark pixel & brighter annulus around r ~ 0.30*size
    const cxInt = Math.min(w - 1, Math.max(0, Math.round(outer.cx)));
    const cyInt = Math.min(h - 1, Math.max(0, Math.round(outer.cy)));
    const cLum = gray[cyInt * w + cxInt];
    const rMidX = Math.max(2, Math.round(outer.width * 0.30));
    const rMidY = Math.max(2, Math.round(outer.height * 0.30));
    const rx0 = Math.max(0, cxInt - rMidX);
    const rx1 = Math.min(w - 1, cxInt + rMidX);
    const ry0 = Math.max(0, cyInt - rMidY);
    const ry1 = Math.min(h - 1, cyInt + rMidY);
    const ringAvg =
      (gray[cyInt * w + rx0] +
        gray[cyInt * w + rx1] +
        gray[ry0 * w + cxInt] +
        gray[ry1 * w + cxInt]) /
      4;

    const ringContrast = ringAvg - cLum;
    const isConcentric = hasInnerDot || (ringContrast > 24 && outer.area < outer.width * outer.height * 0.74);

    // Compute compactness for solid-square fallback compatibility
    const fillRatio = outer.area / (outer.width * outer.height);
    const isSolidCornerFallback = !isConcentric && fillRatio > 0.50 && outer.width >= minTargetSize * 1.1;

    if (isConcentric || isSolidCornerFallback) {
      outer.isConcentric = isConcentric;
      outer.score = (isConcentric ? 3.5 : 1.0) * (1 - Math.abs(1 - aspect) * 0.32);
      candidates.push(outer);
    }
  }

  // Deduplicate concentric pairs whose centroids coincide (keep the outer ring)
  const deduped: DarkComponent[] = [];
  candidates
    .sort((a, b) => b.area - a.area)
    .forEach((cand) => {
      const duplicate = deduped.find((d) => Math.hypot(d.cx - cand.cx, d.cy - cand.cy) < Math.max(d.width, cand.width) * 0.65);
      if (!duplicate) {
        deduped.push(cand);
      } else if (cand.isConcentric && !duplicate.isConcentric) {
        duplicate.isConcentric = true;
        duplicate.score = Math.max(duplicate.score, cand.score);
      }
    });

  // Collect extreme-corner pool of up to 14 best candidates across diagonal & cardinal directions
  const poolSet = new Map<number, DarkComponent>();
  const concentricList = deduped.filter((c) => c.isConcentric);

  concentricList.slice(0, 12).forEach((c) => poolSet.set(c.id, c));

  // If fewer than 4 concentric marks detected (e.g. thumb/fold on 1 corner), add directional extremes
  if (poolSet.size < 8) {
    const dirs: Array<(c: DarkComponent) => number> = [
      (c) => -c.cx - c.cy,
      (c) => c.cx - c.cy,
      (c) => c.cx + c.cy,
      (c) => -c.cx + c.cy,
      (c) => -c.cx,
      (c) => c.cx,
      (c) => -c.cy,
      (c) => c.cy,
    ];
    for (const proj of dirs) {
      let bestC: DarkComponent | null = null;
      let bestMetric = -Infinity;
      for (const c of deduped) {
        const metric = proj(c) + (c.isConcentric ? Math.min(w, h) * 0.28 : 0);
        if (metric > bestMetric) {
          bestMetric = metric;
          bestC = c;
        }
      }
      if (bestC) poolSet.set(bestC.id, bestC);
    }
  }

  const pool = Array.from(poolSet.values()).slice(0, 14);
  const frameArea = w * h;
  let bestQuad: [OmrPoint, OmrPoint, OmrPoint, OmrPoint] | null = null;
  let bestObjective = -Infinity;
  let bestAreaRatio = 0;
  let bestConcentricCount = 0;

  if (pool.length >= 4) {
    for (let i = 0; i < pool.length; i++) {
      for (let j = i + 1; j < pool.length; j++) {
        for (let k = j + 1; k < pool.length; k++) {
          for (let m = k + 1; m < pool.length; m++) {
            const pts: [OmrPoint, OmrPoint, OmrPoint, OmrPoint] = orderClockwise([
              { x: pool[i].cx, y: pool[i].cy },
              { x: pool[j].cx, y: pool[j].cy },
              { x: pool[k].cx, y: pool[k].cy },
              { x: pool[m].cx, y: pool[m].cy },
            ]);

            if (!isConvexQuad(pts)) continue;

            const area = quadArea(pts);
            const ratio = area / frameArea;
            if (ratio < 0.12) continue;

            const e0 = dist(pts[0], pts[1]);
            const e1 = dist(pts[1], pts[2]);
            const e2 = dist(pts[2], pts[3]);
            const e3 = dist(pts[3], pts[0]);
            const minE = Math.min(e0, e1, e2, e3);
            const maxE = Math.max(e0, e1, e2, e3);
            if (minE < Math.min(w, h) * 0.16 || maxE / minE > 3.5) continue;

            const oppRatio1 = Math.max(e0, e2) / Math.max(1, Math.min(e0, e2));
            const oppRatio2 = Math.max(e1, e3) / Math.max(1, Math.min(e1, e3));
            if (oppRatio1 > passCfg.maxOppRatio || oppRatio2 > passCfg.maxOppRatio) continue;

            const concCount =
              (pool[i].isConcentric ? 1 : 0) +
              (pool[j].isConcentric ? 1 : 0) +
              (pool[k].isConcentric ? 1 : 0) +
              (pool[m].isConcentric ? 1 : 0);

            if (concentricList.length >= 2 && concCount < 2) continue;

            const concBonus = 0.35 + (concCount / 4) * 1.85;
            const oppPenalty = 1 / (1 + Math.abs(oppRatio1 - 1) * 0.42 + Math.abs(oppRatio2 - 1) * 0.42);
            const objective = ratio * concBonus * oppPenalty;

            if (objective > bestObjective) {
              bestObjective = objective;
              bestAreaRatio = ratio;
              bestConcentricCount = concCount;
              bestQuad = [
                { x: pts[0].x / scale, y: pts[0].y / scale },
                { x: pts[1].x / scale, y: pts[1].y / scale },
                { x: pts[2].x / scale, y: pts[2].y / scale },
                { x: pts[3].x / scale, y: pts[3].y / scale },
              ];
            }
          }
        }
      }
    }
  }

  // 3-Corner Parallelogram Reconstruction: if 1 corner was obscured by a thumb, fold, or crop
  // (only fires when we couldn't lock 4 true concentric targets, and we have >=3 true concentric targets!)
  if (concentricList.length >= 3 && bestConcentricCount < 4) {
    let bestRecQuad: [OmrPoint, OmrPoint, OmrPoint, OmrPoint] | null = null;
    let bestRecIndex = -1;
    let bestRecScore = -Infinity;
    let bestRecAreaRatio = 0;

    const topConc = concentricList.slice(0, 8);
    for (let i = 0; i < topConc.length; i++) {
      for (let j = i + 1; j < topConc.length; j++) {
        for (let k = j + 1; k < topConc.length; k++) {
          const tri: [OmrPoint, OmrPoint, OmrPoint] = [
            { x: topConc[i].cx, y: topConc[i].cy },
            { x: topConc[j].cx, y: topConc[j].cy },
            { x: topConc[k].cx, y: topConc[k].cy },
          ];

          // Try each vertex as the right-angle pivot B so missing 4th corner D = A + C - B
          for (let pivot = 0; pivot < 3; pivot++) {
            const B = tri[pivot];
            const A = tri[(pivot + 1) % 3];
            const C = tri[(pivot + 2) % 3];

            const v1x = A.x - B.x;
            const v1y = A.y - B.y;
            const v2x = C.x - B.x;
            const v2y = C.y - B.y;
            const len1 = Math.hypot(v1x, v1y);
            const len2 = Math.hypot(v2x, v2y);
            if (len1 < Math.min(w, h) * 0.2 || len2 < Math.min(w, h) * 0.2) continue;

            // Angle at B should be reasonably close to 90 deg (allowing steep tilt 50..130 deg)
            const cosAngle = (v1x * v2x + v1y * v2y) / (len1 * len2);
            if (Math.abs(cosAngle) > 0.64) continue;

            const D: OmrPoint = { x: A.x + C.x - B.x, y: A.y + C.y - B.y };
            // Allow D slightly near or slightly beyond frame boundary (clipped corner)
            if (D.x < -w * 0.15 || D.x > w * 1.15 || D.y < -h * 0.15 || D.y > h * 1.15) continue;

            const ordered = orderClockwise([A, B, C, D]);
            if (!isConvexQuad(ordered)) continue;

            const area = quadArea(ordered);
            const ratio = area / frameArea;
            if (ratio < 0.14 || ratio > 1.15) continue;

            const aspectEdge = Math.max(len1, len2) / Math.min(len1, len2);
            if (aspectEdge > 2.6) continue;

            const orthoBonus = 1 - Math.abs(cosAngle) * 0.65;
            const recScore = ratio * orthoBonus;
            if (recScore > bestRecScore) {
              bestRecScore = recScore;
              bestRecAreaRatio = ratio;
              const scaledPts: [OmrPoint, OmrPoint, OmrPoint, OmrPoint] = [
                { x: ordered[0].x / scale, y: ordered[0].y / scale },
                { x: ordered[1].x / scale, y: ordered[1].y / scale },
                { x: ordered[2].x / scale, y: ordered[2].y / scale },
                { x: ordered[3].x / scale, y: ordered[3].y / scale },
              ];
              bestRecQuad = scaledPts;
              bestRecIndex = ordered.findIndex((p) => Math.hypot(p.x - D.x, p.y - D.y) < 1e-3);
            }
          }
        }
      }
    }

    // Prefer 3-corner reconstruction when we didn't find 4 concentric targets AND reconstructed area beats noisy fallback
    if (bestRecQuad && (!bestQuad || bestConcentricCount < 3 || bestRecAreaRatio > bestAreaRatio * 1.08)) {
      return {
        detected: true,
        corners: bestRecQuad,
        concentricCount: 3,
        areaRatio: Math.round(bestRecAreaRatio * 1000) / 1000,
        qualityScore: Math.min(0.92, 0.72 + Math.min(1, bestRecAreaRatio / 0.55) * 0.2),
        recoveredFourthCorner: true,
        reconstructedIndex: bestRecIndex,
      };
    }
  }

  if (!bestQuad) {
    return {
      detected: false,
      corners: null,
      concentricCount: concentricList.length,
      areaRatio: 0,
      qualityScore: 0,
      recoveredFourthCorner: false,
    };
  }

  const qualityScore = Math.min(1, bestConcentricCount * 0.2 + Math.min(1, bestAreaRatio / 0.55) * 0.2);

  return {
    detected: true,
    corners: bestQuad,
    concentricCount: bestConcentricCount,
    areaRatio: Math.round(bestAreaRatio * 1000) / 1000,
    qualityScore,
    recoveredFourthCorner: false,
  };
}

/**
 * Detects the 4 concentric fiducial corner targets of an OMR sheet even when tilted up to ~45 deg,
 * skewed in 3D perspective, crumpled, rotated 0..360 deg, unevenly lit, or missing 1 occluded corner.
 */
export function detectFiducialCorners(
  sourceCanvas: HTMLCanvasElement
): QuadDetectionResult {
  const srcW = sourceCanvas.width;
  const srcH = sourceCanvas.height;
  if (srcW < 40 || srcH < 40) {
    return { detected: false, corners: null, concentricCount: 0, areaRatio: 0, qualityScore: 0 };
  }

  const maxDim = 760;
  const scale = Math.min(1, maxDim / Math.max(srcW, srcH));
  const w = Math.max(40, Math.round(srcW * scale));
  const h = Math.max(40, Math.round(srcH * scale));

  const workCanvas = document.createElement('canvas');
  workCanvas.width = w;
  workCanvas.height = h;
  const wCtx = workCanvas.getContext('2d', { willReadFrequently: true });
  if (!wCtx) {
    return { detected: false, corners: null, concentricCount: 0, areaRatio: 0, qualityScore: 0 };
  }
  wCtx.drawImage(sourceCanvas, 0, 0, w, h);

  const imgData = wCtx.getImageData(0, 0, w, h);
  const gray = buildGrayscaleBuffer(imgData);
  const integral = buildIntegralImage(gray, w, h);

  // Pass 1: Crisp standard detection
  const pass1 = runFiducialDetectionPass(gray, integral, w, h, scale, {
    thresholdFactor: 0.86,
    maxLum: 210,
    windowScale: 0.04,
    maxOppRatio: 2.15,
    minAspect: 0.52,
    maxAspect: 1.92,
  });

  if (pass1.detected && pass1.concentricCount >= 4 && !pass1.recoveredFourthCorner) {
    return pass1;
  }

  // Pass 2: High-sensitivity pass for harsh fold shadows, glare, or extreme camera tilt (~45 deg)
  const pass2 = runFiducialDetectionPass(gray, integral, w, h, scale, {
    thresholdFactor: 0.91,
    maxLum: 230,
    windowScale: 0.055,
    maxOppRatio: 2.55,
    minAspect: 0.42,
    maxAspect: 2.35,
  });

  if (!pass1.detected) return pass2;
  if (!pass2.detected) return pass1;
  if (pass2.concentricCount > pass1.concentricCount) return pass2;
  if (pass2.concentricCount === pass1.concentricCount && pass2.qualityScore > pass1.qualityScore) return pass2;
  return pass1;
}

/**
 * Refines a detected fiducial corner to sub-pixel precision on the full-resolution source image
 * by locking onto the weighted dark centroid of the concentric bullseye center dot.
 */
function refineFiducialCornerSubpixel(
  srcImg: Uint8ClampedArray,
  srcW: number,
  srcH: number,
  pt: OmrPoint
): OmrPoint {
  const cx0 = Math.round(pt.x);
  const cy0 = Math.round(pt.y);
  const rSearch = 12;
  const x0 = Math.max(0, cx0 - rSearch);
  const x1 = Math.min(srcW - 1, cx0 + rSearch);
  const y0 = Math.max(0, cy0 - rSearch);
  const y1 = Math.min(srcH - 1, cy0 + rSearch);
  if (x1 <= x0 || y1 <= y0) return pt;

  // Estimate local white annulus luminance
  let maxLum = 0;
  let minLum = 255;
  for (let y = y0; y <= y1; y++) {
    const rowOff = y * srcW;
    for (let x = x0; x <= x1; x++) {
      const idx = (rowOff + x) * 4;
      const lum = 0.299 * srcImg[idx] + 0.587 * srcImg[idx + 1] + 0.114 * srcImg[idx + 2];
      if (lum > maxLum) maxLum = lum;
      if (lum < minLum) minLum = lum;
    }
  }
  if (maxLum - minLum < 35) return pt;

  const cutoff = minLum + (maxLum - minLum) * 0.42;
  const innerR = 7.5;
  let wSum = 0;
  let wxSum = 0;
  let wySum = 0;
  for (let y = Math.max(0, cy0 - 8); y <= Math.min(srcH - 1, cy0 + 8); y++) {
    const dy = y - pt.y;
    const rowOff = y * srcW;
    for (let x = Math.max(0, cx0 - 8); x <= Math.min(srcW - 1, cx0 + 8); x++) {
      const dx = x - pt.x;
      if (dx * dx + dy * dy > innerR * innerR) continue;
      const idx = (rowOff + x) * 4;
      const lum = 0.299 * srcImg[idx] + 0.587 * srcImg[idx + 1] + 0.114 * srcImg[idx + 2];
      if (lum <= cutoff) {
        const weight = cutoff - lum + 1;
        wSum += weight;
        wxSum += x * weight;
        wySum += y * weight;
      }
    }
  }

  if (wSum <= 0) return pt;
  const rx = wxSum / wSum;
  const ry = wySum / wSum;
  if (Math.hypot(rx - pt.x, ry - pt.y) > 4.5) return pt;
  return { x: rx, y: ry };
}

function sampleSrcMeanLuminance(
  srcData: Uint8ClampedArray,
  srcW: number,
  srcH: number,
  hMat: number[],
  uCenter: number,
  vCenter: number,
  radius: number
): number {
  let sum = 0;
  let count = 0;
  const r2 = radius * radius;
  const rCeil = Math.ceil(radius);

  for (let dv = -rCeil; dv <= rCeil; dv += 1) {
    for (let du = -rCeil; du <= rCeil; du += 1) {
      if (du * du + dv * dv > r2) continue;
      const srcPt = applyHomography(hMat, uCenter + du, vCenter + dv);
      const sx = Math.round(srcPt.x);
      const sy = Math.round(srcPt.y);
      if (sx < 0 || sx >= srcW || sy < 0 || sy >= srcH) continue;
      const idx = (sy * srcW + sx) * 4;
      sum += 0.299 * srcData[idx] + 0.587 * srcData[idx + 1] + 0.114 * srcData[idx + 2];
      count++;
    }
  }

  return count > 0 ? sum / count : 255;
}

/**
 * Given detected CW quad corners and canonical OMR geometry, resolves the exact
 * 0/90/180/270 orientation deterministically using the asymmetric Top-Left anchor
 * and warps the sheet onto a crisp canonical canvas using bilinear resampling.
 */
export function warpPerspectiveToCanvas(
  sourceCanvas: HTMLCanvasElement,
  geometry: UnifiedOmrGeometry
): PerspectiveWarpOutput {
  const quad = detectFiducialCorners(sourceCanvas);
  const { width: dstW, height: dstH, fiducials, anchorProbes, orientationAnchor } = geometry;

  if (!quad.detected || !quad.corners) {
    // Fallback canvas without perspective quad (exact proportional aspect crop/fit)
    const fallbackCanvas = document.createElement('canvas');
    fallbackCanvas.width = dstW;
    fallbackCanvas.height = dstH;
    const fCtx = fallbackCanvas.getContext('2d', { willReadFrequently: true });
    if (fCtx) {
      fCtx.fillStyle = '#ffffff';
      fCtx.fillRect(0, 0, dstW, dstH);
      fCtx.drawImage(sourceCanvas, 0, 0, dstW, dstH);
    }
    return {
      warpedCanvas: fallbackCanvas,
      perspectiveCorrected: false,
      recoveredFourthCorner: false,
      detectedOrientation: 0,
      quadDetection: quad,
    };
  }

  const sCtx = sourceCanvas.getContext('2d', { willReadFrequently: true });
  if (!sCtx) {
    const empty = document.createElement('canvas');
    empty.width = dstW;
    empty.height = dstH;
    return {
      warpedCanvas: empty,
      perspectiveCorrected: false,
      recoveredFourthCorner: false,
      detectedOrientation: 0,
      quadDetection: quad,
    };
  }

  const srcW = sourceCanvas.width;
  const srcH = sourceCanvas.height;
  const srcImg = sCtx.getImageData(0, 0, srcW, srcH).data;
  const canonicalCorners: [OmrPoint, OmrPoint, OmrPoint, OmrPoint] = [
    { x: fiducials.tl.cx, y: fiducials.tl.cy },
    { x: fiducials.tr.cx, y: fiducials.tr.cy },
    { x: fiducials.br.cx, y: fiducials.br.cy },
    { x: fiducials.bl.cx, y: fiducials.bl.cy },
  ];
  const canonAspect = (fiducials.tr.cx - fiducials.tl.cx) / (fiducials.bl.cy - fiducials.tl.cy);

  // Refine detected (non-reconstructed) fiducial corners to sub-pixel precision on full-res image
  const cwCorners: [OmrPoint, OmrPoint, OmrPoint, OmrPoint] = quad.corners.map((pt, idx) =>
    quad.recoveredFourthCorner && quad.reconstructedIndex === idx
      ? pt
      : refineFiducialCornerSubpixel(srcImg, srcW, srcH, pt)
  ) as [OmrPoint, OmrPoint, OmrPoint, OmrPoint];

  // Test all 4 cyclic corner mappings: pick the one aligning physical TL anchor to anchorProbes.tl
  let bestShift = 0;
  let bestH: number[] | null = null;
  let bestScore = -Infinity;

  for (let shift = 0; shift < 4; shift++) {
    const mappedSrc: [OmrPoint, OmrPoint, OmrPoint, OmrPoint] = [
      cwCorners[shift % 4],
      cwCorners[(shift + 1) % 4],
      cwCorners[(shift + 2) % 4],
      cwCorners[(shift + 3) % 4],
    ];

    const hMat = computeHomography(canonicalCorners, mappedSrc);
    if (!hMat) continue;

    // Aspect consistency check (edge pairs horizontally vs vertically)
    const topW = dist(mappedSrc[0], mappedSrc[1]);
    const botW = dist(mappedSrc[3], mappedSrc[2]);
    const leftH = dist(mappedSrc[0], mappedSrc[3]);
    const rightH = dist(mappedSrc[1], mappedSrc[2]);
    const obsAspect = ((topW + botW) * 0.5) / Math.max(1, (leftH + rightH) * 0.5);
    const aspectErr = Math.abs(Math.log(obsAspect / canonAspect));

    // Sample asymmetric orientation anchor probe at TL vs symmetric blank spots at TR/BR/BL
    const probeR = Math.max(4, orientationAnchor.r * 0.65);
    const lumTl = sampleSrcMeanLuminance(srcImg, srcW, srcH, hMat, anchorProbes.tl.x, anchorProbes.tl.y, probeR);
    const lumTr = sampleSrcMeanLuminance(srcImg, srcW, srcH, hMat, anchorProbes.tr.x, anchorProbes.tr.y, probeR);
    const lumBr = sampleSrcMeanLuminance(srcImg, srcW, srcH, hMat, anchorProbes.br.x, anchorProbes.br.y, probeR);
    const lumBl = sampleSrcMeanLuminance(srcImg, srcW, srcH, hMat, anchorProbes.bl.x, anchorProbes.bl.y, probeR);

    const anchorContrast = (lumTr + lumBr + lumBl) / 3 - lumTl;
    // Also require aspect ratio to be within reasonable range unless perspective is extreme
    const score = anchorContrast - aspectErr * 120;

    if (score > bestScore) {
      bestScore = score;
      bestShift = shift;
      bestH = hMat;
    }
  }

  if (!bestH) {
    bestH = computeHomography(canonicalCorners, cwCorners);
  }

  // Perspective-Aware 4th-Corner Optimization:
  // When 1 corner was occluded/folded and reconstructed by parallelogram completion,
  // perspective skew (trapezoid foreshortening) shifts the true 4th corner away from the parallelogram point.
  // Refine (Dx, Dy) directly against printed bubble rings in source image (<5ms, zero extra warp!).
  if (quad.recoveredFourthCorner && quad.reconstructedIndex !== undefined && quad.reconstructedIndex >= 0 && bestH) {
    const recSlot = (quad.reconstructedIndex - bestShift + 4) % 4;
    const baseMappedSrc: [OmrPoint, OmrPoint, OmrPoint, OmrPoint] = [
      { ...cwCorners[bestShift % 4] },
      { ...cwCorners[(bestShift + 1) % 4] },
      { ...cwCorners[(bestShift + 2) % 4] },
      { ...cwCorners[(bestShift + 3) % 4] },
    ];

    // Sample up to 16 well-distributed bubbles (heavily weighted toward outer/lower rows)
    const rows = geometry.answerRows;
    const probeBubbles: Array<{ cx: number; cy: number; r: number }> = [];
    const stride = Math.max(1, Math.floor(rows.length / 8));
    for (let i = 0; i < rows.length; i += stride) {
      const r = rows[i];
      if (r.bubbles.length > 0) {
        probeBubbles.push(r.bubbles[0]);
        probeBubbles.push(r.bubbles[r.bubbles.length - 1]);
      }
    }
    // Always include the very last row bubbles near bottom-right
    const lastRow = rows[rows.length - 1];
    if (lastRow && lastRow.bubbles.length > 0) {
      probeBubbles.push(lastRow.bubbles[0]);
      probeBubbles.push(lastRow.bubbles[lastRow.bubbles.length - 1]);
    }

    const ringDirs: Array<[number, number]> = [
      [1, 0], [0.707, 0.707], [0, 1], [-0.707, 0.707],
      [-1, 0], [-0.707, -0.707], [0, -1], [0.707, -0.707],
    ];
    const readSrcLum = (x: number, y: number): number => {
      const ix = Math.round(x);
      const iy = Math.round(y);
      if (ix < 0 || ix >= srcW || iy < 0 || iy >= srcH) return 245;
      const o = (iy * srcW + ix) * 4;
      return 0.299 * srcImg[o] + 0.587 * srcImg[o + 1] + 0.114 * srcImg[o + 2];
    };

    const scoreFourthCorner = (ox: number, oy: number): number => {
      const cand: [OmrPoint, OmrPoint, OmrPoint, OmrPoint] = [
        baseMappedSrc[0],
        baseMappedSrc[1],
        baseMappedSrc[2],
        baseMappedSrc[3],
      ];
      cand[recSlot] = { x: baseMappedSrc[recSlot].x + ox, y: baseMappedSrc[recSlot].y + oy };
      if (!isConvexQuad(cand)) return -1e9;
      const hTry = computeHomography(canonicalCorners, cand);
      if (!hTry) return -1e9;

      let totalContrast = 0;
      for (let i = 0; i < probeBubbles.length; i++) {
        const b = probeBubbles[i];
        let ringSum = 0;
        for (let k = 0; k < ringDirs.length; k++) {
          const sp = applyHomography(hTry, b.cx + ringDirs[k][0] * b.r, b.cy + ringDirs[k][1] * b.r);
          ringSum += readSrcLum(sp.x, sp.y);
        }
        const topP = applyHomography(hTry, b.cx, b.cy - b.r * 1.45);
        const botP = applyHomography(hTry, b.cx, b.cy + b.r * 1.45);
        const outerLum = (readSrcLum(topP.x, topP.y) + readSrcLum(botP.x, botP.y)) * 0.5;
        totalContrast += Math.max(0, outerLum - ringSum / ringDirs.length);
      }
      return totalContrast / Math.max(1, probeBubbles.length);
    };

    const sheetDiag = dist(baseMappedSrc[0], baseMappedSrc[2]);
    const coarseSpan = Math.min(220, Math.max(100, Math.round(sheetDiag * 0.18)));
    const coarseStep = Math.max(14, Math.round(coarseSpan / 7));

    let bestOx = 0;
    let bestOy = 0;
    let bestFit = scoreFourthCorner(0, 0);

    // Stage 1: Coarse search across perspective envelope
    for (let oy = -coarseSpan; oy <= coarseSpan; oy += coarseStep) {
      for (let ox = -coarseSpan; ox <= coarseSpan; ox += coarseStep) {
        const sc = scoreFourthCorner(ox, oy);
        if (sc > bestFit) {
          bestFit = sc;
          bestOx = ox;
          bestOy = oy;
        }
      }
    }

    // Stage 2: Medium search around coarse peak
    const medSpan = coarseStep;
    const medStep = Math.max(4, Math.round(medSpan / 3));
    const m0x = bestOx;
    const m0y = bestOy;
    for (let oy = m0y - medSpan; oy <= m0y + medSpan; oy += medStep) {
      for (let ox = m0x - medSpan; ox <= m0x + medSpan; ox += medStep) {
        const sc = scoreFourthCorner(ox, oy);
        if (sc > bestFit) {
          bestFit = sc;
          bestOx = ox;
          bestOy = oy;
        }
      }
    }

    // Stage 3: Fine 2px refinement
    const f0x = bestOx;
    const f0y = bestOy;
    for (let oy = f0y - medStep; oy <= f0y + medStep; oy += 2) {
      for (let ox = f0x - medStep; ox <= f0x + medStep; ox += 2) {
        const sc = scoreFourthCorner(ox, oy);
        if (sc > bestFit) {
          bestFit = sc;
          bestOx = ox;
          bestOy = oy;
        }
      }
    }

    const refinedSrc: [OmrPoint, OmrPoint, OmrPoint, OmrPoint] = [
      baseMappedSrc[0],
      baseMappedSrc[1],
      baseMappedSrc[2],
      baseMappedSrc[3],
    ];
    refinedSrc[recSlot] = {
      x: baseMappedSrc[recSlot].x + bestOx,
      y: baseMappedSrc[recSlot].y + bestOy,
    };
    const refinedH = computeHomography(canonicalCorners, refinedSrc);
    if (refinedH) {
      bestH = refinedH;
    }
  }

  const warpedCanvas = document.createElement('canvas');
  warpedCanvas.width = dstW;
  warpedCanvas.height = dstH;
  const dCtx = warpedCanvas.getContext('2d', { willReadFrequently: true });
  if (!dCtx || !bestH) {
    return {
      warpedCanvas,
      perspectiveCorrected: false,
      recoveredFourthCorner: false,
      detectedOrientation: 0,
      quadDetection: quad,
    };
  }

  // Bilinear perspective warp from sourceCanvas -> canonical (dstW x dstH)
  const dstImg = dCtx.createImageData(dstW, dstH);
  const dstData = dstImg.data;
  const h0 = bestH[0], h1 = bestH[1], h2 = bestH[2];
  const h3 = bestH[3], h4 = bestH[4], h5 = bestH[5];
  const h6 = bestH[6], h7 = bestH[7], h8 = bestH[8];

  for (let v = 0; v < dstH; v++) {
    const rowBaseX = h1 * v + h2;
    const rowBaseY = h4 * v + h5;
    const rowBaseD = h7 * v + h8;
    const dstRowOffset = v * dstW * 4;

    for (let u = 0; u < dstW; u++) {
      const denom = h6 * u + rowBaseD;
      const sx = (h0 * u + rowBaseX) / denom;
      const sy = (h3 * u + rowBaseY) / denom;
      const outIdx = dstRowOffset + u * 4;

      if (sx < 0 || sx >= srcW - 1 || sy < 0 || sy >= srcH - 1) {
        dstData[outIdx] = 255;
        dstData[outIdx + 1] = 255;
        dstData[outIdx + 2] = 255;
        dstData[outIdx + 3] = 255;
        continue;
      }

      const x0 = sx | 0;
      const y0 = sy | 0;
      const fx = sx - x0;
      const fy = sy - y0;
      const fx1 = 1 - fx;
      const fy1 = 1 - fy;

      const w00 = fx1 * fy1;
      const w10 = fx * fy1;
      const w01 = fx1 * fy;
      const w11 = fx * fy;

      const p00 = (y0 * srcW + x0) * 4;
      const p10 = p00 + 4;
      const p01 = p00 + srcW * 4;
      const p11 = p01 + 4;

      dstData[outIdx] = (srcImg[p00] * w00 + srcImg[p10] * w10 + srcImg[p01] * w01 + srcImg[p11] * w11) | 0;
      dstData[outIdx + 1] = (srcImg[p00 + 1] * w00 + srcImg[p10 + 1] * w10 + srcImg[p01 + 1] * w01 + srcImg[p11 + 1] * w11) | 0;
      dstData[outIdx + 2] = (srcImg[p00 + 2] * w00 + srcImg[p10 + 2] * w10 + srcImg[p01 + 2] * w01 + srcImg[p11 + 2] * w11) | 0;
      dstData[outIdx + 3] = 255;
    }
  }

  dCtx.putImageData(dstImg, 0, 0);

  // Estimate dominant camera rotation from which CW corner mapped to canonical TL
  const tlCorner = cwCorners[bestShift % 4];
  const trCorner = cwCorners[(bestShift + 1) % 4];
  const angleDeg = ((Math.atan2(trCorner.y - tlCorner.y, trCorner.x - tlCorner.x) * 180) / Math.PI + 360) % 360;
  let detectedOrientation: 0 | 90 | 180 | 270 = 0;
  if (angleDeg >= 45 && angleDeg < 135) detectedOrientation = 90;
  else if (angleDeg >= 135 && angleDeg < 225) detectedOrientation = 180;
  else if (angleDeg >= 225 && angleDeg < 315) detectedOrientation = 270;
  else detectedOrientation = 0;

  return {
    warpedCanvas,
    perspectiveCorrected: true,
    recoveredFourthCorner: Boolean(quad.recoveredFourthCorner),
    detectedOrientation,
    quadDetection: quad,
  };
}

/**
 * Decodes QR Code payload from the sheet QR box (plus full-image fallback).
 */
export function decodeSheetQr(
  warpedCanvas: HTMLCanvasElement,
  geometry: UnifiedOmrGeometry,
  sourceCanvasFallback?: HTMLCanvasElement
): DecodedQrResult | null {
  const tryDecodeRegion = (canvas: HTMLCanvasElement, sx: number, sy: number, sw: number, sh: number): DecodedQrResult | null => {
    const padX = Math.max(0, Math.round(sx));
    const padY = Math.max(0, Math.round(sy));
    const w = Math.min(canvas.width - padX, Math.round(sw));
    const h = Math.min(canvas.height - padY, Math.round(sh));
    if (w < 24 || h < 24) return null;

    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    if (!ctx) return null;
    const imgData = ctx.getImageData(padX, padY, w, h);
    const decoded = jsQR(imgData.data, w, h, { inversionAttempts: 'attemptBoth' });
    if (!decoded?.data) return null;

    let parsed: Record<string, unknown> | null = null;
    try {
      const candidate = JSON.parse(decoded.data);
      if (candidate && typeof candidate === 'object') {
        parsed = candidate as Record<string, unknown>;
      }
    } catch {
      parsed = null;
    }
    return { raw: decoded.data, parsed };
  };

  const { qrBox } = geometry;
  const margin = 22;
  const fromCrop = tryDecodeRegion(
    warpedCanvas,
    qrBox.x - margin,
    qrBox.y - margin,
    qrBox.width + margin * 2,
    qrBox.height + margin * 2
  );
  if (fromCrop) return fromCrop;

  // Try warped full canvas or source fallback downscaled to <= 900px
  const fallbackTargets = [warpedCanvas, ...(sourceCanvasFallback ? [sourceCanvasFallback] : [])];
  for (const target of fallbackTargets) {
    const scale = Math.min(1, 900 / Math.max(target.width, target.height));
    const rw = Math.round(target.width * scale);
    const rh = Math.round(target.height * scale);
    if (rw < 40 || rh < 40) continue;
    const temp = document.createElement('canvas');
    temp.width = rw;
    temp.height = rh;
    const tCtx = temp.getContext('2d', { willReadFrequently: true });
    if (!tCtx) continue;
    tCtx.drawImage(target, 0, 0, rw, rh);
    const res = tryDecodeRegion(temp, 0, 0, rw, rh);
    if (res) return res;
  }

  return null;
}

/**
 * Computes per-row local (dx, dy) micro-alignment offsets on the warped canvas to cancel
 * non-planar paper deformation (crumples, folds, wave bends, or slight photocopy stretch).
 * Locks onto the real printed circular bubble rings & inter-bubble white gaps, then applies
 * vertical column-continuity smoothing so physical waves track smoothly with zero jitter.
 */
export function computeRowLocalAlignments(
  imgData: Uint8ClampedArray,
  width: number,
  height: number,
  geometry: UnifiedOmrGeometry
): Map<number, RowAlignmentOffset> {
  const result = new Map<number, RowAlignmentOffset>();
  if (imgData.length === 0 || geometry.answerRows.length === 0) return result;

  const sampleLum = (x: number, y: number): number => {
    const ix = Math.round(x);
    const iy = Math.round(y);
    if (ix < 0 || ix >= width || iy < 0 || iy >= height) return 245;
    const idx = (iy * width + ix) * 4;
    return 0.299 * imgData[idx] + 0.587 * imgData[idx + 1] + 0.114 * imgData[idx + 2];
  };

  // Precompute 8 unit-circle perimeter directions for crisp ring lock
  const ringDirs: Array<[number, number]> = [
    [1, 0], [0.707, 0.707], [0, 1], [-0.707, 0.707],
    [-1, 0], [-0.707, -0.707], [0, -1], [0.707, -0.707],
  ];

  const maxShiftX = Math.min(12, Math.max(6, Math.floor(geometry.choicePitch * 0.34)));
  const maxShiftY = Math.min(10, Math.max(5, Math.floor(geometry.rowPitch * 0.32)));

  const scoreRowShift = (row: UnifiedOmrGeometry['answerRows'][number], dx: number, dy: number): number => {
    let ringDarkSum = 0;
    let gapLightSum = 0;
    let gapCount = 0;
    const r = row.bubbles[0]?.r ?? geometry.bubbleRadius;

    for (let bi = 0; bi < row.bubbles.length; bi++) {
      const b = row.bubbles[bi];
      const cx = b.cx + dx;
      const cy = b.cy + dy;

      // Perimeter ring darkness: printed circles (empty or filled) are darker right at radius r
      let pSum = 0;
      for (let k = 0; k < ringDirs.length; k++) {
        pSum += sampleLum(cx + ringDirs[k][0] * r, cy + ringDirs[k][1] * r);
      }
      const ringLum = pSum / ringDirs.length;

      // White paper directly outside bubble (top/bottom at 1.42*r)
      const outerLum =
        (sampleLum(cx, cy - r * 1.42) + sampleLum(cx, cy + r * 1.42)) * 0.5;
      ringDarkSum += Math.max(0, outerLum - ringLum);

      // Inter-bubble horizontal gap should be bright paper
      if (bi + 1 < row.bubbles.length) {
        const midX = (cx + (row.bubbles[bi + 1].cx + dx)) * 0.5;
        gapLightSum += sampleLum(midX, cy);
        gapCount++;
      }
    }

    const avgRingContrast = ringDarkSum / Math.max(1, row.bubbles.length);
    const avgGapLum = gapCount > 0 ? gapLightSum / gapCount : 240;
    // Gentle distance prior prevents flat sheets from drifting away from (0, 0)
    const distPenalty = (dx * dx + dy * dy) * 0.14;
    return avgRingContrast + (avgGapLum - 180) * 0.18 - distPenalty;
  };

  // Group rows by column so we can smooth vertical fold continuity within each column
  const byCol = new Map<number, UnifiedOmrGeometry['answerRows']>();
  for (const row of geometry.answerRows) {
    const arr = byCol.get(row.columnIndex) || [];
    arr.push(row);
    byCol.set(row.columnIndex, arr);
  }

  for (const colRows of byCol.values()) {
    colRows.sort((a, b) => a.rowInColumn - b.rowInColumn);
    const rawOffsets: RowAlignmentOffset[] = [];

    for (const row of colRows) {
      const baseScore = scoreRowShift(row, 0, 0);
      let bestDx = 0;
      let bestDy = 0;
      let bestScore = baseScore;

      // Coarse 2px grid search
      for (let dy = -maxShiftY; dy <= maxShiftY; dy += 2) {
        for (let dx = -maxShiftX; dx <= maxShiftX; dx += 2) {
          const s = scoreRowShift(row, dx, dy);
          if (s > bestScore) {
            bestScore = s;
            bestDx = dx;
            bestDy = dy;
          }
        }
      }

      // Fine 1px local refinement around coarse winner
      const cDx = bestDx;
      const cDy = bestDy;
      for (let dy = cDy - 1; dy <= cDy + 1; dy += 1) {
        for (let dx = cDx - 1; dx <= cDx + 1; dx += 1) {
          if (Math.abs(dx) > maxShiftX || Math.abs(dy) > maxShiftY) continue;
          const s = scoreRowShift(row, dx, dy);
          if (s > bestScore) {
            bestScore = s;
            bestDx = dx;
            bestDy = dy;
          }
        }
      }

      // Only accept non-zero shift if it meaningfully improves ring lock over (0, 0)
      const improvement = bestScore - baseScore;
      if (improvement < 4.5) {
        rawOffsets.push({ dx: 0, dy: 0, confidence: 1 });
      } else {
        rawOffsets.push({
          dx: bestDx,
          dy: bestDy,
          confidence: Math.min(1, 0.55 + improvement / 40),
        });
      }
    }

    // 3-row continuity smoothing (paper folds deform smoothly across neighboring rows)
    for (let i = 0; i < colRows.length; i++) {
      const prev = rawOffsets[Math.max(0, i - 1)];
      const cur = rawOffsets[i];
      const next = rawOffsets[Math.min(colRows.length - 1, i + 1)];
      const smoothDx = Math.round((prev.dx * 0.22 + cur.dx * 0.56 + next.dx * 0.22) * 10) / 10;
      const smoothDy = Math.round((prev.dy * 0.22 + cur.dy * 0.56 + next.dy * 0.22) * 10) / 10;

      // Snap tiny sub-1px jitter to 0
      const finalDx = Math.abs(smoothDx) < 1.1 ? 0 : smoothDx;
      const finalDy = Math.abs(smoothDy) < 1.1 ? 0 : smoothDy;
      result.set(colRows[i].questionNumber, {
        dx: finalDx,
        dy: finalDy,
        confidence: cur.confidence,
      });
    }
  }

  return result;
}

/**
 * Samples a single circular bubble using local surrounding paper reference (85th percentile ring)
 * to eliminate uneven lighting, desk shadows, fold creases, and faded print contrast.
 * Detects solid 2B shading, lighter pencil, AND high-contrast pen X/check strokes.
 */
export function sampleBubbleLocalContrast(
  imgData: Uint8ClampedArray,
  width: number,
  height: number,
  cx: number,
  cy: number,
  r: number
): number {
  const coreR = Math.max(2, r * 0.72);
  const coreR2 = coreR * coreR;
  const ringInnerR2 = (r * 1.32) * (r * 1.32);
  const ringOuterR = Math.ceil(r * 2.15);
  const ringOuterR2 = ringOuterR * ringOuterR;

  const x0 = Math.max(0, Math.floor(cx - ringOuterR));
  const x1 = Math.min(width - 1, Math.ceil(cx + ringOuterR));
  const y0 = Math.max(0, Math.floor(cy - ringOuterR));
  const y1 = Math.min(height - 1, Math.ceil(cy + ringOuterR));

  const ringLums: number[] = [];
  const coreLums: number[] = [];

  for (let py = y0; py <= y1; py++) {
    const dy = py - cy;
    const dy2 = dy * dy;
    const rowOff = py * width;
    for (let px = x0; px <= x1; px++) {
      const dx = px - cx;
      const d2 = dx * dx + dy2;
      if (d2 <= coreR2) {
        const idx = (rowOff + px) * 4;
        coreLums.push(0.299 * imgData[idx] + 0.587 * imgData[idx + 1] + 0.114 * imgData[idx + 2]);
      } else if (d2 >= ringInnerR2 && d2 <= ringOuterR2) {
        const idx = (rowOff + px) * 4;
        ringLums.push(0.299 * imgData[idx] + 0.587 * imgData[idx + 1] + 0.114 * imgData[idx + 2]);
      }
    }
  }

  if (coreLums.length === 0) return 0;

  let localPaperLum = 245;
  if (ringLums.length > 4) {
    ringLums.sort((a, b) => a - b);
    localPaperLum = ringLums[Math.min(ringLums.length - 1, Math.floor(ringLums.length * 0.85))];
  }

  const effectivePaper = Math.max(85, localPaperLum);
  const darkCutoff = effectivePaper * 0.77;
  const boldStrokeCutoff = effectivePaper * 0.58;
  let darkCount = 0;
  let boldStrokeCount = 0;
  let dropSum = 0;

  for (let i = 0; i < coreLums.length; i++) {
    const lum = coreLums[i];
    if (lum < darkCutoff) darkCount++;
    if (lum < boldStrokeCutoff) boldStrokeCount++;
    dropSum += Math.max(0, (effectivePaper - lum) / effectivePaper);
  }

  const darkFrac = darkCount / coreLums.length;
  const boldFrac = boldStrokeCount / coreLums.length;
  const meanDrop = dropSum / coreLums.length;
  // Combines solid shading density + bold ink stroke boost (handles pen X/check marks cleanly)
  const fillScore = Math.min(
    1,
    0.48 * Math.min(1, meanDrop * 2.15) + 0.42 * darkFrac + 0.22 * Math.min(1, boldFrac * 2.4)
  );

  return Math.round(fillScore * 1000) / 1000;
}

/**
 * Generates an annotated visual verification image overlaying colored grading rings
 * onto the warped canonical sheet so teachers can inspect every bubble at a glance.
 */
export function renderAnnotatedOverlay(
  warpedCanvas: HTMLCanvasElement,
  geometry: UnifiedOmrGeometry,
  answersDetail: ScannedAnswerDetail[],
  options?: {
    choiceKeys?: string[];
    detectedIdBubbles?: Array<{ cx: number; cy: number; r: number }>;
    detectedSetBubble?: { cx: number; cy: number; r: number } | null;
    rowAlignments?: Map<number, RowAlignmentOffset>;
  }
): string {
  const maxWidth = 760;
  const scale = Math.min(1, maxWidth / warpedCanvas.width);
  const outCanvas = document.createElement('canvas');
  outCanvas.width = Math.round(warpedCanvas.width * scale);
  outCanvas.height = Math.round(warpedCanvas.height * scale);
  const ctx = outCanvas.getContext('2d');
  if (!ctx) return '';

  ctx.drawImage(warpedCanvas, 0, 0, outCanvas.width, outCanvas.height);
  ctx.save();
  ctx.scale(scale, scale);

  const choiceKeys = options?.choiceKeys || ['A', 'B', 'C', 'D', 'E'];

  // Highlight detected Student ID bubbles & exam set in cyan
  if (options?.detectedIdBubbles) {
    ctx.strokeStyle = '#06b6d4';
    ctx.lineWidth = 2.4;
    options.detectedIdBubbles.forEach((b) => {
      ctx.beginPath();
      ctx.arc(b.cx, b.cy, b.r + 2.5, 0, Math.PI * 2);
      ctx.stroke();
    });
  }

  if (options?.detectedSetBubble) {
    ctx.strokeStyle = '#0ea5e9';
    ctx.lineWidth = 2.4;
    ctx.beginPath();
    ctx.arc(options.detectedSetBubble.cx, options.detectedSetBubble.cy, options.detectedSetBubble.r + 2.5, 0, Math.PI * 2);
    ctx.stroke();
  }

  // Highlight answer choices per question (respecting local crumple micro-alignment offsets)
  const detailMap = new Map(answersDetail.map((d) => [d.questionNumber, d]));
  for (const row of geometry.answerRows) {
    const detail = detailMap.get(row.questionNumber);
    if (!detail) continue;
    const align = options?.rowAlignments?.get(row.questionNumber);
    const adx = align?.dx ?? 0;
    const ady = align?.dy ?? 0;

    const acceptedSet = new Set(
      detail.acceptedChoices && detail.acceptedChoices.length > 0
        ? detail.acceptedChoices
        : [detail.correctChoice]
    );

    if (detail.isBonus) {
      row.bubbles.forEach((b) => {
        const key = choiceKeys[b.choiceIndex];
        if (detail.detectedChoice === key) {
          ctx.strokeStyle = '#0ea5e9';
          ctx.lineWidth = 2.8;
          ctx.beginPath();
          ctx.arc(b.cx + adx, b.cy + ady, b.r + 3, 0, Math.PI * 2);
          ctx.stroke();
        }
      });
      continue;
    }

    for (const b of row.bubbles) {
      const key = choiceKeys[b.choiceIndex];
      const isDetected = detail.detectedChoice === key;
      const isAcceptedKey = acceptedSet.has(key);
      const bx = b.cx + adx;
      const by = b.cy + ady;

      if (isDetected && detail.isCorrect) {
        ctx.strokeStyle = '#10b981'; // Green ring: correct!
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.arc(bx, by, b.r + 3, 0, Math.PI * 2);
        ctx.stroke();
      } else if (isDetected && !detail.isCorrect) {
        ctx.strokeStyle = '#ef4444'; // Red ring: student wrong choice
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.arc(bx, by, b.r + 3, 0, Math.PI * 2);
        ctx.stroke();
      } else if (!detail.isCorrect && isAcceptedKey) {
        ctx.save();
        ctx.strokeStyle = detail.detectedChoice === 'MULTIPLE' || !detail.detectedChoice ? '#f59e0b' : '#10b981';
        ctx.lineWidth = 2.4;
        ctx.setLineDash([4, 3]);
        ctx.beginPath();
        ctx.arc(bx, by, b.r + 3, 0, Math.PI * 2);
        ctx.stroke();
        ctx.restore();
      }
    }
  }

  ctx.restore();
  return outCanvas.toDataURL('image/jpeg', 0.82);
}

/**
 * Generates an optionally perspective-skewed & unevenly lit canvas from an upright synthetic sheet
 * to verify homography warp, orientation lock, and adaptive local thresholding accuracy.
 */
export function distortCanvasPerspective(
  srcCanvas: HTMLCanvasElement,
  options?: {
    tiltDeg?: number;
    perspectiveSkew?: number;
    rotation?: 0 | 90 | 180 | 270;
    shadowGradient?: boolean;
    crumpleWave?: number; // px of 2D paper fold/wave displacement + crease shading
    occludeCorner?: 'tl' | 'tr' | 'br' | 'bl' | false; // simulate thumb/clip covering 1 corner
  }
): HTMLCanvasElement {
  const baseCanvas = document.createElement('canvas');
  const rot = options?.rotation ?? 0;
  if (rot === 90 || rot === 270) {
    baseCanvas.width = srcCanvas.height;
    baseCanvas.height = srcCanvas.width;
  } else {
    baseCanvas.width = srcCanvas.width;
    baseCanvas.height = srcCanvas.height;
  }

  const bCtx = baseCanvas.getContext('2d');
  if (!bCtx) return srcCanvas;
  bCtx.fillStyle = '#e2e8f0';
  bCtx.fillRect(0, 0, baseCanvas.width, baseCanvas.height);

  // Add subtle margin around sheet to emulate camera capture on a desk
  const pad = 120;
  const outW = baseCanvas.width + pad * 2;
  const outH = baseCanvas.height + pad * 2;
  const outCanvas = document.createElement('canvas');
  outCanvas.width = outW;
  outCanvas.height = outH;
  const oCtx = outCanvas.getContext('2d', { willReadFrequently: true });
  if (!oCtx) return srcCanvas;

  // Desk texture backdrop
  oCtx.fillStyle = '#cbd5e1';
  oCtx.fillRect(0, 0, outW, outH);

  // Rotate base first
  bCtx.save();
  bCtx.translate(baseCanvas.width / 2, baseCanvas.height / 2);
  bCtx.rotate((rot * Math.PI) / 180);
  bCtx.drawImage(srcCanvas, -srcCanvas.width / 2, -srcCanvas.height / 2);
  bCtx.restore();

  const bImg = bCtx.getImageData(0, 0, baseCanvas.width, baseCanvas.height).data;
  const bw = baseCanvas.width;
  const bh = baseCanvas.height;

  // Project 4 corners of baseCanvas with tilt + perspective pinch onto outCanvas
  const rad = ((options?.tiltDeg ?? 0) * Math.PI) / 180;
  const skew = options?.perspectiveSkew ?? 0; // 0..0.18 pinch on top edge
  const cx = outW / 2;
  const cy = outH / 2;
  const halfW = bw * 0.48;
  const halfH = bh * 0.48;

  const rawPts: OmrPoint[] = [
    { x: -halfW * (1 - skew), y: -halfH * (1 - skew * 0.4) },
    { x: halfW * (1 - skew), y: -halfH * (1 - skew * 0.4) },
    { x: halfW, y: halfH },
    { x: -halfW, y: halfH },
  ];

  const dstCorners: [OmrPoint, OmrPoint, OmrPoint, OmrPoint] = rawPts.map((p) => ({
    x: cx + p.x * Math.cos(rad) - p.y * Math.sin(rad),
    y: cy + p.x * Math.sin(rad) + p.y * Math.cos(rad),
  })) as [OmrPoint, OmrPoint, OmrPoint, OmrPoint];

  const srcCorners: [OmrPoint, OmrPoint, OmrPoint, OmrPoint] = [
    { x: 0, y: 0 },
    { x: bw, y: 0 },
    { x: bw, y: bh },
    { x: 0, y: bh },
  ];

  // Forward map = dstCorners -> srcCorners so every output pixel looks up source pixel
  const invH = computeHomography(dstCorners, srcCorners);
  if (!invH) return baseCanvas;

  const outImg = oCtx.getImageData(0, 0, outW, outH);
  const oData = outImg.data;
  const shadowEnabled = options?.shadowGradient !== false;
  const crumpleAmp = options?.crumpleWave ?? 0;

  for (let y = 0; y < outH; y++) {
    for (let x = 0; x < outW; x++) {
      const sp = applyHomography(invH, x, y);
      let sxFloat = sp.x;
      let syFloat = sp.y;

      // Apply realistic 2D paper crumple/fold wave inside sheet interior (tapered near 4 corners)
      let creaseShade = 1;
      if (crumpleAmp > 0 && sxFloat >= 0 && sxFloat < bw && syFloat >= 0 && syFloat < bh) {
        const nx = sxFloat / bw;
        const ny = syFloat / bh;
        const interiorMask = Math.sin(nx * Math.PI) * Math.sin(ny * Math.PI);
        const waveX = Math.sin(ny * Math.PI * 2.5 + nx * 1.4) * crumpleAmp * interiorMask;
        const waveY = Math.cos(nx * Math.PI * 2.0 + ny * 1.8) * (crumpleAmp * 0.8) * interiorMask;
        sxFloat += waveX;
        syFloat += waveY;
        // Simulate subtle light/dark crease ridges along fold waves
        creaseShade = 1 - 0.14 * Math.abs(Math.sin(ny * Math.PI * 3.0 + nx * 2.2)) * interiorMask;
      }

      const sx = Math.round(sxFloat);
      const sy = Math.round(syFloat);
      if (sx < 0 || sx >= bw || sy < 0 || sy >= bh) continue;

      const sIdx = (sy * bw + sx) * 4;
      const dIdx = (y * outW + x) * 4;
      const shade = (shadowEnabled ? 1 - ((x / outW) * 0.18 + (y / outH) * 0.14) : 1) * creaseShade;
      oData[dIdx] = Math.round(bImg[sIdx] * shade);
      oData[dIdx + 1] = Math.round(bImg[sIdx + 1] * shade);
      oData[dIdx + 2] = Math.round(bImg[sIdx + 2] * shade);
      oData[dIdx + 3] = 255;
    }
  }

  oCtx.putImageData(outImg, 0, 0);

  // Optionally simulate a thumb / paperclip occluding one corner fiducial
  if (options?.occludeCorner) {
    const cornerIdx =
      options.occludeCorner === 'tl' ? 0 : options.occludeCorner === 'tr' ? 1 : options.occludeCorner === 'br' ? 2 : 3;
    const cornerPt = dstCorners[cornerIdx];
    const inwardX = cornerPt.x + (cx - cornerPt.x) * 0.10;
    const inwardY = cornerPt.y + (cy - cornerPt.y) * 0.10;
    oCtx.save();
    oCtx.fillStyle = '#d6a98b';
    oCtx.beginPath();
    oCtx.ellipse(inwardX, inwardY, 56, 42, Math.atan2(cy - cornerPt.y, cx - cornerPt.x), 0, Math.PI * 2);
    oCtx.fill();
    oCtx.restore();
  }

  return outCanvas;
}
