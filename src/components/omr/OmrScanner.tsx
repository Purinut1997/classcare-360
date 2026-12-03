import { canAutoSaveOmrResult, computeEffectiveExamScore, getExamReadiness, getRawExamScoreFromResult } from '../../lib/examReadiness';
import { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  AlertCircle,
  AlertTriangle,
  Camera,
  Check,
  CheckCircle2,
  ChevronDown,
  Cloud,
  Compass,
  Eye,
  FileCheck,
  FileText,
  FileUp,
  Flashlight,
  FolderArchive,
  Gift,
  Image as ImageIcon,
  Maximize2,
  Megaphone,
  Minimize2,
  Plus,
  QrCode,
  RefreshCw,
  RotateCw,
  Search,
  Send,
  Sliders,
  Sparkles,
  Upload,
  UserCheck,
  Users,
  VideoOff,
  Volume2,
  VolumeX,
  Wand2,
  X,
  Zap,
} from 'lucide-react';
import type { AppSessionContext } from '../../types/core';
import type {
  AnswerSheetConfig,
  ExamBankTemplate,
  ExamScoreBand,
  OmrRecordingMode,
  OmrScanOrientation,
  OmrStudentMode,
  ScannedAnswerDetail,
  ScannedExamResult,
} from '../../types/omr';
import {
  analyzeAnswerSheetImage,
  CHOICE_KEYS_ABCD,
  generateSyntheticFilledSheet,
  getChoiceLabel,
  gradeSingleQuestion,
  omrAudio,
  resolveEffectiveAnswerKeys,
} from '../../lib/omrEngine';
import { detectFiducialCorners, type QuadDetectionResult } from '../../lib/omrVision';
import { getEffectiveAiConfig } from '../../lib/aiSettings';
import { callGeminiVisionApi } from '../../lib/geminiClient';
import { safeParseJson } from '../../lib/aiVisionService';

interface StudentRosterItem {
  id: string;
  student_code: string;
  first_name: string;
  last_name: string;
  nickname?: string | null;
}

interface ClassroomItem {
  id: string;
  name: string;
  grade_level?: string;
}

export interface OmrAssessmentOption {
  id: string;
  title: string;
  subject_name: string;
  max_score: number;
  category?: string;
}

interface OmrScannerProps {
  config: AnswerSheetConfig;
  session?: AppSessionContext | null;
  classrooms?: ClassroomItem[];
  activeClassroomId?: string | null;
  onSelectClassroom?: (classroomId: string) => void;
  studentsInActiveRoom?: StudentRosterItem[];
  allWorkspaceStudents?: Array<StudentRosterItem & { classroom_id?: string | null }>;
  onCommitScoreEntry?: (studentId: string, score: number, assessmentId?: string) => Promise<boolean | void> | void;
  onEditConfig?: () => void;
  workspaceName?: string;
  savedTemplates?: ExamBankTemplate[];
  onSelectExamTemplate?: (template: ExamBankTemplate) => void;
  isCloudSynced?: boolean;
  isSyncingCloud?: boolean;
  onRefreshCloud?: () => Promise<void> | void;
  onOpenMobileHandoffQr?: () => void;
  sessionResults?: ScannedExamResult[];
  onResultsChange?: React.Dispatch<React.SetStateAction<ScannedExamResult[]>>;
  assessments?: OmrAssessmentOption[];
  selectedAssessmentId?: string | null;
  onSelectAssessment?: (assessmentId: string | null) => void;
  onCreateAssessment?: (params: {
    title: string;
    subjectName: string;
    maxScore: number;
    category?: ExamScoreBand;
  }) => Promise<string | null>;
  onBatchSyncToGradebook?: () => Promise<void>;
  isBatchSyncing?: boolean;
  settingsRequest?: number;
  embeddedInUnifiedShell?: boolean;
}

export function OmrScanner({
  config,
  session,
  classrooms = [],
  activeClassroomId,
  onSelectClassroom,
  studentsInActiveRoom = [],
  allWorkspaceStudents = [],
  onCommitScoreEntry,
  onEditConfig,
  savedTemplates = [],
  onSelectExamTemplate,
  isCloudSynced = false,
  isSyncingCloud = false,
  onRefreshCloud,
  onOpenMobileHandoffQr,
  sessionResults: controlledResults,
  onResultsChange,
  assessments = [],
  selectedAssessmentId = null,
  onSelectAssessment,
  onCreateAssessment,
  onBatchSyncToGradebook,
  isBatchSyncing = false,
  settingsRequest = 0,
  embeddedInUnifiedShell = false,
}: OmrScannerProps) {
  const examReadiness = getExamReadiness(config);
  const settingsRef = useRef<HTMLDetailsElement | null>(null);
  useEffect(() => { if (settingsRequest && settingsRef.current) settingsRef.current.open = true; }, [settingsRequest]);
  // Mode States
  const [studentMode, setStudentMode] = useState<OmrStudentMode>('classroom');
  const [recordingMode, setRecordingMode] = useState<OmrRecordingMode>('verify_first');
  const [soundEnabled, setSoundEnabled] = useState(true);
  const [scoreDisplayMode, setScoreDisplayMode] = useState<'scaled' | 'raw'>('scaled');
  const isScaledExam = Boolean(config.scaledMaxScore && config.scaledMaxScore > 0);
  const showRawScore = isScaledExam && scoreDisplayMode === 'raw';

  // Exam Picker State (for mobile & cross-device quick switching)
  const [showExamPickerModal, setShowExamPickerModal] = useState(false);
  const [pickerSearch, setPickerSearch] = useState('');

  // Scanner UI States
  const [scanMethod, setScanMethod] = useState<'camera' | 'upload'>('camera');
  const [isCameraStarted, setIsCameraStarted] = useState(false); // User must explicitly click to turn on camera
  const [isCameraActive, setIsCameraActive] = useState(false);
  const [isCameraFullscreen, setIsCameraFullscreen] = useState(false);
  const [torchSupported, setTorchSupported] = useState(false);
  const [torchEnabled, setTorchEnabled] = useState(false);
  const [isProcessing, setIsProcessing] = useState(false);
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [facingMode, setFacingMode] = useState<'environment' | 'user'>('environment');
  const [scanOrientation, setScanOrientation] = useState<OmrScanOrientation>('auto');
  const [autoCaptureEnabled, setAutoCaptureEnabled] = useState(true);
  const [liveQuadDetected, setLiveQuadDetected] = useState(false);
  const [liveStableTicks, setLiveStableTicks] = useState(0);

  // Results & Review States (controlled when parent provides sessionResults/onResultsChange)
  const [internalResults, setInternalResults] = useState<ScannedExamResult[]>([]);
  const sessionResults = controlledResults ?? internalResults;
  const setSessionResults = onResultsChange ?? setInternalResults;

  const [activeReviewResult, setActiveReviewResult] = useState<ScannedExamResult | null>(null);
  const [allowMismatchOverride, setAllowMismatchOverride] = useState(false);
  const [activeDisplayHud, setActiveDisplayHud] = useState<ScannedExamResult | null>(null);
  const [selectedStudentForReview, setSelectedStudentForReview] = useState<string>('');
  const [instantSuccessBanner, setInstantSuccessBanner] = useState<string | null>(null);
  const [showMissingStudents, setShowMissingStudents] = useState(false);
  const [isZoomingOverlay, setIsZoomingOverlay] = useState(false);
  const [isAiFallbackRunning, setIsAiFallbackRunning] = useState(false);
  const [aiFallbackMessage, setAiFallbackMessage] = useState<string | null>(null);
  const [isCreatingAssessment, setIsCreatingAssessment] = useState(false);

  // Video & Canvas Refs
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const overlayCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const prevQuadCornersRef = useRef<QuadDetectionResult['corners']>(null);
  const stableCountRef = useRef(0);
  const lastAutoCaptureAtRef = useRef(0);
  const streamRef = useRef<MediaStream | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const autoScanTimerRef = useRef<number | null>(null);

  // 1. Initialize and Manage Camera Stream
  const startCamera = useCallback(async () => {
    setCameraError(null);
    try {
      if (streamRef.current) {
        streamRef.current.getTracks().forEach((track) => track.stop());
      }

      const stream = await navigator.mediaDevices.getUserMedia({
        video: {
          facingMode: { ideal: facingMode },
          width: { ideal: 1920 },
          height: { ideal: 1080 },
        },
        audio: false,
      });

      streamRef.current = stream;
      const videoTrack = stream.getVideoTracks()[0];
      const capabilities = videoTrack?.getCapabilities?.() as
        | (MediaTrackCapabilities & { torch?: boolean })
        | undefined;
      setTorchSupported(Boolean(capabilities?.torch));
      setTorchEnabled(false);

      if (videoRef.current) {
        videoRef.current.srcObject = stream;
        videoRef.current.play().catch(() => {});
      }
      setIsCameraActive(true);
    } catch (err) {
      console.warn('Camera access issue:', err);
      setCameraError('ไม่สามารถเข้าถึงกล้องได้ กรุณาอนุญาตการใช้กล้องในเบราว์เซอร์ หรือใช้วิธีอัปโหลดภาพแทน');
      setIsCameraActive(false);
    }
  }, [facingMode]);

  const stopCamera = useCallback(() => {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((track) => track.stop());
      streamRef.current = null;
    }
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
    setTorchSupported(false);
    setTorchEnabled(false);
    setIsCameraActive(false);
    if (autoScanTimerRef.current) {
      clearInterval(autoScanTimerRef.current);
      autoScanTimerRef.current = null;
    }
  }, []);

  const toggleCameraFacing = () => {
    setFacingMode((curr) => (curr === 'environment' ? 'user' : 'environment'));
  };

  const handleStartCamera = (preferFullscreen?: boolean) => {
    setIsCameraStarted(true);
    setIsCameraFullscreen(
      preferFullscreen ?? (typeof window !== 'undefined' && window.innerWidth < 1024),
    );
  };

  const handleStopCamera = useCallback(() => {
    setIsCameraFullscreen(false);
    setIsCameraStarted(false);
    stopCamera();
  }, [stopCamera]);

  const toggleTorch = async () => {
    const track = streamRef.current?.getVideoTracks()[0];
    if (!track) return;
    const next = !torchEnabled;
    try {
      await track.applyConstraints({
        advanced: [{ torch: next } as MediaTrackConstraintSet],
      });
      setTorchEnabled(next);
    } catch {
      setTorchSupported(false);
      setTorchEnabled(false);
    }
  };

  const cycleScanOrientation = () => {
    const order: OmrScanOrientation[] = ['auto', 0, 90, 180, 270];
    setScanOrientation((curr) => {
      const idx = order.indexOf(curr);
      return order[(idx + 1) % order.length];
    });
  };

  useEffect(() => {
    if (scanMethod === 'camera' && isCameraStarted) {
      startCamera();
    } else {
      stopCamera();
    }
    return () => {
      stopCamera();
    };
  }, [scanMethod, isCameraStarted, startCamera, stopCamera]);

  // Re-attach live MediaStream when <video> swaps between inline card and fullscreen portal
  useEffect(() => {
    if (!isCameraStarted || !isCameraActive) return;
    const video = videoRef.current;
    const stream = streamRef.current;
    if (video && stream && video.srcObject !== stream) {
      video.srcObject = stream;
      video.play().catch(() => {});
    }
  }, [isCameraFullscreen, isCameraActive, isCameraStarted]);

  // Body scroll lock & Escape handler while in fullscreen camera mode
  useEffect(() => {
    if (!isCameraFullscreen || !isCameraStarted) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';

    const onKeyDown = (event: KeyboardEvent) => {
      if (
        event.key === 'Escape' &&
        !activeReviewResult &&
        !activeDisplayHud &&
        !showExamPickerModal
      ) {
        setIsCameraFullscreen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);

    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [isCameraFullscreen, isCameraStarted, activeReviewResult, activeDisplayHud, showExamPickerModal]);

  const activeAssessmentId =
    selectedAssessmentId !== undefined ? selectedAssessmentId : config.assessmentId ?? null;
  const activeClassroomName =
    classrooms.find((c) => c.id === activeClassroomId)?.name ||
    config.roomName ||
    (config.isUniversalRoom ? 'รวมทุกห้อง' : 'ยังไม่ระบุห้อง');
  const activeUnit = (config.paperDetails?.unit || '').trim();
  const linkedAssessmentGlobal = assessments.find((a) => a.id === activeAssessmentId) || null;

  const upsertScanResult = useCallback(
    (incoming: ScannedExamResult) => {
      setSessionResults((prev) => {
        const filtered = prev.filter(
          (r) =>
            r.id !== incoming.id &&
            !(incoming.studentId && r.studentId === incoming.studentId && Boolean(r.isSimulation) === Boolean(incoming.isSimulation))
        );
        return [incoming, ...filtered];
      });
    },
    [setSessionResults]
  );

  // 2. Score Processing Logic
  const handleScanResultObtained = useCallback(
    async (result: ScannedExamResult) => {
      const hasDuplicate = Boolean(
        result.studentId &&
        sessionResults.some((r) => r.id !== result.id && !r.isSimulation && !result.isSimulation && r.studentId === result.studentId)
      );
      const flaggedDuplicateResult: ScannedExamResult =
        hasDuplicate && !result.flags.some((f) => f.includes('สแกนซ้ำ'))
          ? {
              ...result,
              flags: [
                ...result.flags,
                'พบการสแกนซ้ำของนักเรียนคนเดิม (เมื่อกดยืนยันจะอัปเดตแทนคะแนนเดิม)',
              ],
            }
          : result;

      if (recordingMode === 'display_only') {
        // Mode 3: Display score only, no DB save
        if (soundEnabled) omrAudio.playSuccess();
        setActiveDisplayHud(flaggedDuplicateResult);
        upsertScanResult(flaggedDuplicateResult);
        return;
      }

      if (
        recordingMode === 'instant_auto' &&
        canAutoSaveOmrResult(flaggedDuplicateResult, Boolean(activeAssessmentId), examReadiness.ready) &&
        flaggedDuplicateResult.studentId
      ) {
        // Mode 2: Instant Auto-Save (when confidence is high and no conflicting marks)
        if (soundEnabled) omrAudio.playSuccess();
        let didSaveToDb = false;
        if (onCommitScoreEntry) {
          const outcome = await onCommitScoreEntry(
            flaggedDuplicateResult.studentId,
            flaggedDuplicateResult.totalScore,
            activeAssessmentId || undefined
          );
          didSaveToDb = outcome !== false;
        }

        const savedItem: ScannedExamResult = {
          ...flaggedDuplicateResult,
          status: 'confirmed',
          isSavedToGradebook: didSaveToDb,
          savedAssessmentId: didSaveToDb ? activeAssessmentId : null,
        };

        setInstantSuccessBanner(
          didSaveToDb
            ? `บันทึกคะแนนลงสมุดคะแนนอัตโนมัติ: ${savedItem.studentName} ได้ ${savedItem.totalScore}/${savedItem.maxScore} คะแนน (${savedItem.percentage}%)`
            : `ตรวจสำเร็จ: ${savedItem.studentName} ได้ ${savedItem.totalScore}/${savedItem.maxScore} คะแนน (ยังไม่ได้ผูกช่องคะแนน ปพ.5)`
        );
        setTimeout(() => setInstantSuccessBanner(null), 3200);

        upsertScanResult(savedItem);
        return;
      }

      // Mode 1: Review & Verify first (Default & Recommended)
      if (soundEnabled) {
        if (flaggedDuplicateResult.flags.length > 0) omrAudio.playWarning();
        else omrAudio.playClick();
      }
      setAiFallbackMessage(null);
      setIsZoomingOverlay(false);
      setAllowMismatchOverride(false);
      setSelectedStudentForReview(flaggedDuplicateResult.studentId || '');
      setActiveReviewResult(flaggedDuplicateResult);
    },
    [recordingMode, soundEnabled, activeAssessmentId, onCommitScoreEntry, sessionResults, upsertScanResult, examReadiness.ready]
  );

  // Capture current camera frame and analyze
  const captureAndScanCurrentFrame = useCallback(async () => {
    if (!videoRef.current || isProcessing) return;
    setIsProcessing(true);

    try {
      const video = videoRef.current;
      const canvas = document.createElement('canvas');
      canvas.width = video.videoWidth || 1280;
      canvas.height = video.videoHeight || 720;
      const ctx = canvas.getContext('2d');
      if (!ctx) return;

      ctx.drawImage(video, 0, 0, canvas.width, canvas.height);

      const result = await analyzeAnswerSheetImage(canvas, config, {
        studentMode,
        recordingMode,
        targetStudentList: studentsInActiveRoom,
        orientation: scanOrientation,
        activeClassroomId,
        activeClassroomName,
        allClassrooms: classrooms,
        allWorkspaceStudents,
        savedTemplates,
      });

      await handleScanResultObtained(result);
    } catch (err) {
      console.error('Scan error:', err);
    } finally {
      setIsProcessing(false);
    }
  }, [
    isProcessing,
    config,
    studentMode,
    recordingMode,
    studentsInActiveRoom,
    scanOrientation,
    activeClassroomId,
    activeClassroomName,
    classrooms,
    allWorkspaceStudents,
    savedTemplates,
    handleScanResultObtained,
  ]);

  // Live 4-Corner Fiducial Overlay & Stability Auto-Capture Loop
  useEffect(() => {
    if (scanMethod !== 'camera' || !isCameraActive) {
      setLiveQuadDetected(false);
      setLiveStableTicks(0);
      stableCountRef.current = 0;
      prevQuadCornersRef.current = null;
      return;
    }

    const probeCanvas = document.createElement('canvas');
    const timer = window.setInterval(() => {
      const video = videoRef.current;
      const overlay = overlayCanvasRef.current;
      if (!video || !overlay || video.readyState < 2 || video.videoWidth === 0) return;

      const displayW = overlay.clientWidth || 640;
      const displayH = overlay.clientHeight || 480;
      if (overlay.width !== displayW || overlay.height !== displayH) {
        overlay.width = displayW;
        overlay.height = displayH;
      }

      const ctx = overlay.getContext('2d');
      if (!ctx) return;
      ctx.clearRect(0, 0, displayW, displayH);

      if (isProcessing || activeReviewResult || activeDisplayHud) return;

      const probeW = 480;
      const probeH = Math.max(240, Math.round((video.videoHeight / video.videoWidth) * probeW));
      probeCanvas.width = probeW;
      probeCanvas.height = probeH;
      const pCtx = probeCanvas.getContext('2d', { willReadFrequently: true });
      if (!pCtx) return;

      pCtx.drawImage(video, 0, 0, probeW, probeH);
      const quad = detectFiducialCorners(probeCanvas);

      if (quad.detected && quad.corners) {
        setLiveQuadDetected(true);
        // Project coordinates accurately under object-cover scaling
        const videoAspect = video.videoWidth / video.videoHeight;
        const displayAspect = displayW / displayH;
        let renderW: number;
        let renderH: number;
        let offsetX: number;
        let offsetY: number;
        if (videoAspect > displayAspect) {
          renderH = displayH;
          renderW = displayH * videoAspect;
          offsetX = (displayW - renderW) / 2;
          offsetY = 0;
        } else {
          renderW = displayW;
          renderH = displayW / videoAspect;
          offsetX = 0;
          offsetY = (displayH - renderH) / 2;
        }
        const mapped = quad.corners.map((pt) => ({
          x: (pt.x / probeW) * renderW + offsetX,
          y: (pt.y / probeH) * renderH + offsetY,
        }));

        ctx.save();
        ctx.strokeStyle = '#10b981';
        ctx.lineWidth = 3;
        ctx.fillStyle = 'rgba(16, 185, 129, 0.12)';
        ctx.beginPath();
        ctx.moveTo(mapped[0].x, mapped[0].y);
        ctx.lineTo(mapped[1].x, mapped[1].y);
        ctx.lineTo(mapped[2].x, mapped[2].y);
        ctx.lineTo(mapped[3].x, mapped[3].y);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();

        mapped.forEach((pt) => {
          ctx.fillStyle = '#34d399';
          ctx.beginPath();
          ctx.arc(pt.x, pt.y, 6, 0, Math.PI * 2);
          ctx.fill();
        });
        ctx.restore();

        const prev = prevQuadCornersRef.current;
        if (prev) {
          const avgShift =
            (Math.hypot(quad.corners[0].x - prev[0].x, quad.corners[0].y - prev[0].y) +
              Math.hypot(quad.corners[1].x - prev[1].x, quad.corners[1].y - prev[1].y) +
              Math.hypot(quad.corners[2].x - prev[2].x, quad.corners[2].y - prev[2].y) +
              Math.hypot(quad.corners[3].x - prev[3].x, quad.corners[3].y - prev[3].y)) /
            4;

          if (avgShift < 14) {
            stableCountRef.current += 1;
            setLiveStableTicks(stableCountRef.current);
            if (
              autoCaptureEnabled &&
              stableCountRef.current >= 3 &&
              Date.now() - lastAutoCaptureAtRef.current > 2800
            ) {
              stableCountRef.current = 0;
              setLiveStableTicks(0);
              lastAutoCaptureAtRef.current = Date.now();
              void captureAndScanCurrentFrame();
            }
          } else {
            stableCountRef.current = 0;
            setLiveStableTicks(0);
          }
        }
        prevQuadCornersRef.current = quad.corners;
      } else {
        setLiveQuadDetected(false);
        stableCountRef.current = 0;
        setLiveStableTicks(0);
        prevQuadCornersRef.current = null;
      }
    }, 240);

    return () => window.clearInterval(timer);
  }, [
    scanMethod,
    isCameraActive,
    isCameraFullscreen,
    isProcessing,
    activeReviewResult,
    activeDisplayHud,
    autoCaptureEnabled,
    captureAndScanCurrentFrame,
  ]);

  // 3. Upload File / Batch Images Processing
  const handleFileUpload = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const files = event.target.files;
    if (!files || files.length === 0) return;

    setIsProcessing(true);
    try {
      for (let i = 0; i < files.length; i++) {
        const file = files[i];
        const img = new Image();
        const objectUrl = URL.createObjectURL(file);

        await new Promise<void>((resolve, reject) => {
          img.onload = async () => {
            try {
              const res = await analyzeAnswerSheetImage(img, config, {
                studentMode,
                recordingMode,
                targetStudentList: studentsInActiveRoom,
                orientation: scanOrientation,
                activeClassroomId,
                activeClassroomName,
                allClassrooms: classrooms,
                allWorkspaceStudents,
                savedTemplates,
              });
              await handleScanResultObtained(res);
              URL.revokeObjectURL(objectUrl);
              resolve();
            } catch (e) {
              reject(e);
            }
          };
          img.onerror = () => {
            URL.revokeObjectURL(objectUrl);
            reject(new Error('Failed to load image'));
          };
          img.src = objectUrl;
        });
      }
    } catch (err) {
      console.error('Error processing uploaded images:', err);
    } finally {
      setIsProcessing(false);
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  // 4. Quick Simulation for Instant Testing (Supports 360° Rotation + Skew + Crumple + Occluded Corner)
  const handleSimulateTestSheet = async (
    forcedRotation?: 0 | 90 | 180 | 270,
    withSkewAndShadow = false,
    withCrumpleAndOccluded = false
  ) => {
    setIsProcessing(true);
    try {
      const scannedIds = new Set(sessionResults.filter((r) => !r.isSimulation).map((r) => r.studentId).filter(Boolean));
      const unscannedIdx = studentsInActiveRoom.findIndex((s) => !scannedIds.has(s.id));
      const pickedIdx =
        unscannedIdx >= 0
          ? unscannedIdx
          : Math.floor(Math.random() * Math.max(1, studentsInActiveRoom.length));
      const pickedStudent = studentsInActiveRoom[pickedIdx];
      const rollNum = pickedStudent ? pickedIdx + 1 : Math.floor(1 + Math.random() * 25);

      const rotationToApply =
        forcedRotation !== undefined
          ? forcedRotation
          : scanOrientation === 'auto'
            ? ([0, 90, 180, 270][Math.floor(Math.random() * 4)] as 0 | 90 | 180 | 270)
            : (scanOrientation as 0 | 90 | 180 | 270);

      const tiltDeg = withCrumpleAndOccluded
        ? 11
        : withSkewAndShadow
          ? Math.round((Math.random() * 32 - 16) * 10) / 10
          : 0;

      const simulatedCanvas = generateSyntheticFilledSheet(config, {
        rollNumber: rollNum,
        studentCode: pickedStudent?.student_code,
        studentId: pickedStudent?.id,
        studentName: pickedStudent
          ? `${pickedStudent.first_name} ${pickedStudent.last_name}`.trim()
          : undefined,
        accuracyRate: 0.85 + Math.random() * 0.12,
        rotation: rotationToApply,
        tiltDeg,
        perspectiveSkew: withCrumpleAndOccluded ? 0.14 : withSkewAndShadow ? 0.11 : 0,
        shadowGradient: withSkewAndShadow || withCrumpleAndOccluded,
        crumpleWave: withCrumpleAndOccluded ? 7 : 0,
        occludeCorner: withCrumpleAndOccluded ? 'br' : false,
      });

      const result = await analyzeAnswerSheetImage(simulatedCanvas, config, {
        studentMode,
        recordingMode,
        targetStudentList: studentsInActiveRoom,
        orientation: scanOrientation,
        activeClassroomId,
        activeClassroomName,
        allClassrooms: classrooms,
        allWorkspaceStudents,
        savedTemplates,
      });

      await handleScanResultObtained({ ...result, isSimulation: true, status: 'pending_review', flags: [...result.flags, 'ตัวอย่างทดสอบเท่านั้น จะไม่บันทึกลงสมุดคะแนน'] });
    } catch (err) {
      console.error('Simulation error:', err);
    } finally {
      setIsProcessing(false);
    }
  };

  // 5. Review & Confirm Submission
  const handleConfirmReview = async () => {
    if (!activeReviewResult) return;
    if (activeReviewResult.sheetIdentity?.hasIdentityMismatch && !allowMismatchOverride) {
      return;
    }

    const finalStudentId = selectedStudentForReview || activeReviewResult.studentId;
    let resolvedStudentName = activeReviewResult.studentName;
    if (selectedStudentForReview) {
      const matched = studentsInActiveRoom.find((s) => s.id === selectedStudentForReview);
      if (matched) {
        resolvedStudentName = `${matched.first_name} ${matched.last_name} (${matched.student_code})`;
      }
    }

    let didSaveToGradebook = false;
    if (finalStudentId && onCommitScoreEntry && !activeReviewResult.isSimulation) {
      const outcome = await onCommitScoreEntry(
        finalStudentId,
        activeReviewResult.totalScore,
        activeAssessmentId || undefined
      );
      didSaveToGradebook = outcome !== false;
    }

    const mismatchSet = new Set(activeReviewResult.sheetIdentity?.mismatchReasons || []);
    const updatedResult: ScannedExamResult = {
      ...activeReviewResult,
      studentId: finalStudentId,
      studentName: resolvedStudentName,
      status: 'confirmed',
      isSavedToGradebook: didSaveToGradebook,
      savedAssessmentId: didSaveToGradebook ? activeAssessmentId : null,
      sheetIdentity:
        activeReviewResult.sheetIdentity && allowMismatchOverride
          ? {
              ...activeReviewResult.sheetIdentity,
              hasIdentityMismatch: false,
              mismatchReasons: [],
            }
          : activeReviewResult.sheetIdentity,
      flags: activeReviewResult.flags.filter(
        (f) => !f.includes('สแกนซ้ำ') && !(allowMismatchOverride && mismatchSet.has(f)),
      ),
    };

    if (soundEnabled) omrAudio.playSuccess();

    upsertScanResult(updatedResult);
    setActiveReviewResult(null);
  };

  // Modify individual question in review drawer (click selected choice again to clear to blank)
  const handleOverrideChoiceInReview = (questionNum: number, choiceKey: string) => {
    if (!activeReviewResult) return;

    const currentDetected = activeReviewResult.detectedAnswers[questionNum];
    const nextChoice: string | null = currentDetected === choiceKey ? null : choiceKey;
    const effectiveKeys = resolveEffectiveAnswerKeys(
      config,
      activeReviewResult.detectedExamSet || config.examSet || '01'
    );

    const updatedDetails: ScannedAnswerDetail[] = activeReviewResult.answersDetail.map((item) => {
      if (item.questionNumber === questionNum) {
        return gradeSingleQuestion(
          questionNum,
          nextChoice,
          item.fillRatios,
          config,
          effectiveKeys,
          nextChoice ? 'ok' : 'blank'
        );
      }
      return item;
    });

    const rawEarned = updatedDetails.reduce((sum, d) => sum + d.scoreAwarded, 0);
    const rawMax = updatedDetails.reduce((sum, d) => sum + d.maxScore, 0);
    const effective = computeEffectiveExamScore(rawEarned, rawMax, config.scaledMaxScore);
    const newScore = effective.totalScore;
    const newMaxScore = effective.maxScore;
    const newCorrect = updatedDetails.filter((d) => d.isCorrect).length;
    const newBlank = updatedDetails.filter((d) => !d.isBonus && !d.detectedChoice).length;
    const newMultiple = updatedDetails.filter((d) => !d.isBonus && d.detectedChoice === 'MULTIPLE').length;
    const newPercent =
      newMaxScore > 0
        ? Math.round((newScore / newMaxScore) * 1000) / 10
        : 0;

    setActiveReviewResult({
      ...activeReviewResult,
      answersDetail: updatedDetails,
      totalScore: newScore,
      maxScore: newMaxScore,
      correctCount: newCorrect,
      incorrectCount: updatedDetails.length - newCorrect,
      blankCount: newBlank,
      multipleCount: newMultiple,
      percentage: newPercent,
      detectedAnswers: {
        ...activeReviewResult.detectedAnswers,
        [questionNum]: nextChoice,
      },
    });
  };

  // Gemini AI Vision Fallback for torn / faint / ambiguous sheets
  const handleRunAiVisionFallback = async () => {
    if (!activeReviewResult) return;
    const imageToInspect = activeReviewResult.annotatedOverlayUrl || activeReviewResult.previewImageUrl;
    if (!imageToInspect) {
      setAiFallbackMessage('ไม่พบรูปภาพกระดาษคำตอบสำหรับให้ AI ช่วยอ่านซ้ำ');
      return;
    }

    setIsAiFallbackRunning(true);
    setAiFallbackMessage(null);
    try {
      const aiCfg = await getEffectiveAiConfig(session);
      if (!aiCfg.isVip || !aiCfg.apiKey) {
        setAiFallbackMessage('ฟีเจอร์ AI Vision ต้องตั้งค่า Gemini API Key (VIP) ในตั้งค่าระบบก่อนใช้งาน');
        return;
      }

      const choiceKeys = CHOICE_KEYS_ABCD.slice(0, config.choicesCount).join(', ');
      const prompt = [
        `Inspect this OMR answer sheet image with ${config.totalQuestions} multiple-choice questions (${choiceKeys}).`,
        `Read every filled/shaded dark bubble for questions 1 to ${config.totalQuestions}.`,
        `Return ONLY valid JSON: { "rollNumber": number | null, "answers": { "1": "A" | "B" | ... | null } } using uppercase letters ${choiceKeys} or null if blank.`,
      ].join(' ');

      const raw = await callGeminiVisionApi({
        apiKey: aiCfg.apiKey,
        model: aiCfg.model,
        imageBase64: imageToInspect,
        prompt,
        responseJson: true,
        maxOutputTokens: 2048,
      });

      const parsed = safeParseJson<{
        rollNumber?: number | null;
        answers?: Record<string, string | null>;
      }>(raw, {});

      if (!parsed.answers || Object.keys(parsed.answers).length === 0) {
        setAiFallbackMessage('AI Vision ไม่พบคำตอบที่ชัดเจนเพิ่มเติม กรุณาตรวจสอบด้วยตนเอง');
        return;
      }

      const effectiveKeys = resolveEffectiveAnswerKeys(
        config,
        activeReviewResult.detectedExamSet || config.examSet || '01'
      );
      const validChoiceSet = new Set(CHOICE_KEYS_ABCD.slice(0, config.choicesCount));
      const updatedDetected = { ...activeReviewResult.detectedAnswers };
      const updatedDetails: ScannedAnswerDetail[] = activeReviewResult.answersDetail.map((item) => {
        const aiRaw = parsed.answers?.[String(item.questionNumber)];
        const normalized =
          typeof aiRaw === 'string' && validChoiceSet.has(aiRaw.toUpperCase())
            ? aiRaw.toUpperCase()
            : aiRaw === null
              ? null
              : item.detectedChoice;
        updatedDetected[item.questionNumber] = normalized;
        return gradeSingleQuestion(
          item.questionNumber,
          normalized,
          item.fillRatios,
          config,
          effectiveKeys,
          normalized ? 'ok' : 'blank'
        );
      });

      const rawEarned = updatedDetails.reduce((sum, d) => sum + d.scoreAwarded, 0);
      const rawMax = updatedDetails.reduce((sum, d) => sum + d.maxScore, 0);
      const effective = computeEffectiveExamScore(rawEarned, rawMax, config.scaledMaxScore);
      const newScore = effective.totalScore;
      const newMaxScore = effective.maxScore;
      const newCorrect = updatedDetails.filter((d) => d.isCorrect).length;
      const newBlank = updatedDetails.filter((d) => !d.isBonus && !d.detectedChoice).length;
      const newMultiple = updatedDetails.filter((d) => !d.isBonus && d.detectedChoice === 'MULTIPLE').length;
      const newPercent =
        newMaxScore > 0
          ? Math.round((newScore / newMaxScore) * 1000) / 10
          : 0;

      setActiveReviewResult({
        ...activeReviewResult,
        answersDetail: updatedDetails,
        detectedAnswers: updatedDetected,
        totalScore: newScore,
        maxScore: newMaxScore,
        correctCount: newCorrect,
        incorrectCount: updatedDetails.length - newCorrect,
        blankCount: newBlank,
        multipleCount: newMultiple,
        percentage: newPercent,
        usedAiFallback: true,
        flags: [
          ...activeReviewResult.flags.filter((f) => !f.startsWith('อ่านซ้ำด้วย Gemini AI')),
          'อ่านซ้ำด้วย Gemini AI Vision แล้ว',
        ],
      });
      setAiFallbackMessage('อัปเดตผลจากการอ่านซ้ำด้วย Gemini AI Vision เรียบร้อยแล้ว');
    } catch (err) {
      console.error('AI Vision fallback error:', err);
      setAiFallbackMessage('ไม่สามารถเรียก Gemini AI Vision ได้ชั่วคราว');
    } finally {
      setIsAiFallbackRunning(false);
    }
  };

  const choiceKeys = CHOICE_KEYS_ABCD.slice(0, config.choicesCount);

  return (
    <div className="omr-scanner-workspace space-y-4">
      {/* Instant Notification Banner */}
      {instantSuccessBanner && (
        <div className="flex items-center justify-between rounded-2xl bg-emerald-500 p-4 text-white shadow-lg animate-in fade-in slide-in-from-top duration-300">
          <div className="flex items-center gap-3">
            <CheckCircle2 size={24} className="text-white" />
            <span className="font-bold text-sm">{instantSuccessBanner}</span>
          </div>
          <button
            type="button"
            onClick={() => setInstantSuccessBanner(null)}
            className="rounded-lg bg-emerald-600/60 p-1 hover:bg-emerald-600"
          >
            <X size={16} />
          </button>
        </div>
      )}

      {/* Active Exam Header Bar: Shown only in standalone mode; unified shell already displays this cleanly */}
      {!embeddedInUnifiedShell && (
      <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-xs flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-slate-950 text-cyan-400 shadow-xs shrink-0 ring-1 ring-slate-800">
            <FileText size={20} />
          </div>
          <div>
            <div className="flex items-center gap-2 flex-wrap mb-0.5">
              <span className="text-[10px] font-black uppercase tracking-wider text-cyan-700 bg-cyan-50 border border-cyan-200 px-2 py-0.5 rounded-md">
                วิชา: {config.subjectName || 'ทั่วไป'}
              </span>
              <span className="text-[10px] font-black uppercase tracking-wider text-slate-800 bg-slate-100 border border-slate-200 px-2 py-0.5 rounded-md">
                ชุดที่ {config.examSet || '01'}
              </span>
              <span className="text-[10px] font-bold text-slate-500">
                {config.totalQuestions} ข้อ • รวม {config.totalScore} คะแนน
              </span>
              {isCloudSynced && (
                <span className="inline-flex items-center gap-1 text-[10px] font-black text-emerald-700 bg-emerald-50 border border-emerald-200 px-2 py-0.5 rounded-md" title="ข้อมูลชุดข้อสอบซิงค์กับระบบคลาวด์แล้ว ใช้งานได้ทั้งบนคอมและมือถือ">
                  <Cloud size={11} aria-hidden="true" />
                  <span>ซิงค์คลาวด์แล้ว</span>
                </span>
              )}
            </div>
            <h2 className="text-sm font-black text-slate-900 leading-tight">
              {config.title || 'กระดาษคำตอบมาตรฐาน'}
            </h2>
            <p className="text-[11px] font-medium text-slate-500">
              {examReadiness.ready ? 'เฉลยพร้อมตรวจ' : 'กรุณาตรวจเฉลยก่อนใช้งาน'} • {config.teacherName ? `ครูผู้ตรวจ: ${config.teacherName}` : ''}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {savedTemplates.length > 0 && onSelectExamTemplate && (
            <button
              type="button"
              onClick={() => setShowExamPickerModal(true)}
              className="inline-flex items-center gap-1.5 rounded-xl border border-[#DCE3D7] bg-[#E9F0EA] px-3.5 py-2 text-xs font-black text-[#1C342B] hover:bg-[#DCE3D7]/70 transition shadow-2xs active:scale-95"
              title="เลือกชุดข้อสอบอื่นที่บันทึกไว้จากคอมพิวเตอร์เพื่อนำมาตรวจบนมือถือ"
            >
              <FolderArchive size={14} className="text-[#2F7D5B]" />
              <span>สลับชุดข้อสอบ ({savedTemplates.length})</span>
            </button>
          )}

          {onRefreshCloud && (
            <button
              type="button"
              onClick={onRefreshCloud}
              disabled={isSyncingCloud}
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-bold text-slate-700 hover:bg-slate-50 transition shadow-2xs disabled:opacity-60"
              title="ดึงข้อมูลชุดข้อสอบและเฉลยล่าสุดจากคอมพิวเตอร์ผ่านระบบคลาวด์"
            >
              <RefreshCw size={13} className={`text-slate-500 ${isSyncingCloud ? 'animate-spin' : ''}`} />
              {isSyncingCloud ? 'กำลังซิงค์...' : 'ดึงจากคลาวด์'}
            </button>
          )}

          {onOpenMobileHandoffQr && (
            <button
              type="button"
              onClick={onOpenMobileHandoffQr}
              className="hidden sm:inline-flex items-center gap-1.5 rounded-xl border border-indigo-200 bg-indigo-50 px-3 py-2 text-xs font-black text-indigo-900 hover:bg-indigo-100 transition shadow-2xs active:scale-95"
              title="สร้าง QR Code เพื่อส่องด้วยกล้องมือถือแล้วเปิดหน้านี้บนมือถือได้ทันที"
            >
              <QrCode size={13} className="text-indigo-600" />
              ส่งต่อมือถือ
            </button>
          )}

          <button
            type="button"
            onClick={onEditConfig}
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2 text-xs font-bold text-slate-700 hover:bg-slate-100 hover:text-slate-950 transition"
          >
            <Sliders size={13} className="text-slate-500" />
            ปรับแต่ง/เฉลย
          </button>
        </div>
      </div>
      )}

      {/* Active Grading Target Strip */}
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-[#dce6dc] bg-[#f8fbf8] px-4 py-2.5 text-xs">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
          <span className="font-black text-[#1c573d]">กำลังตรวจและบันทึกคะแนนเข้า:</span>
          <span className="inline-flex items-center gap-1 rounded-full bg-white px-2.5 py-0.5 font-extrabold text-[#1f2924] ring-1 ring-[#dce3d7]">
            ห้อง {activeClassroomName}
          </span>
          <span className="font-bold text-[#3f4b44]">
            วิชา {config.subjectName || 'ยังไม่ระบุวิชา'}
          </span>
          <span className="text-[#8a978f]">·</span>
          <span className="font-bold text-[#1f2924]">
            {config.title || 'แบบทดสอบ'}
            {activeUnit ? ` (${activeUnit})` : ''} · ชุด {config.examSet || '01'} · {config.totalQuestions} ข้อ
          </span>
        </div>
        <div className="flex items-center gap-1.5 text-[11px] font-bold">
          <span className="text-[#5c6861]">ปลายทาง ปพ.5:</span>
          <span
            className={`rounded-full px-2.5 py-0.5 font-extrabold ${
              linkedAssessmentGlobal
                ? 'bg-[#eaf5ef] text-[#1c573d]'
                : 'bg-amber-50 text-amber-800 ring-1 ring-amber-200'
            }`}
          >
            {linkedAssessmentGlobal
              ? `${linkedAssessmentGlobal.title} (เต็ม ${linkedAssessmentGlobal.max_score})`
              : 'ยังไม่ผูกช่องคะแนน'}
          </span>
        </div>
      </div>

      {/* Gradebook Assessment Linking & Batch Sync Bar */}
      {recordingMode !== 'display_only' && (
        <details className="exam-gradebook-settings" open={!activeAssessmentId}>
          <summary><FileCheck size={16} /><span>{activeAssessmentId ? 'เชื่อมช่องคะแนนแล้ว' : 'เลือกช่องคะแนนเพื่อบันทึกผลตรวจ'}</span><ChevronDown size={16} /></summary>
        <div
          className={`rounded-2xl border p-4 shadow-xs flex flex-col lg:flex-row lg:items-center justify-between gap-3 ${
            activeAssessmentId
              ? 'border-emerald-200 bg-emerald-50/50'
              : 'border-amber-200 bg-amber-50/70'
          }`}
        >
          <div className="flex flex-wrap items-center gap-3">
            <div className="flex items-center gap-2">
              <span
                className={`flex h-8 w-8 items-center justify-center rounded-xl text-white shadow-2xs ${
                  activeAssessmentId ? 'bg-emerald-600' : 'bg-amber-500'
                }`}
              >
                <FileCheck size={16} />
              </span>
              <div>
                <div className="text-xs font-black text-slate-900">
                  เชื่อมสมุดคะแนน ปพ.5 (Scorebook Link)
                </div>
                <div className="text-[11px] font-medium text-slate-600">
                  {activeAssessmentId
                    ? 'บันทึกหลังยืนยันผล หรือเปิดโหมดอัตโนมัติในตั้งค่าการตรวจ'
                    : 'ยังไม่ได้ผูกช่องคะแนน • คะแนนจะเก็บไว้ในประวัติการสแกนก่อน จนกว่าจะเลือกหรือสร้างช่องคะแนน'}
                </div>
              </div>
            </div>

            {onSelectAssessment && (
              <select
                value={activeAssessmentId || ''}
                onChange={(e) => onSelectAssessment(e.target.value || null)}
                className="min-w-[220px] rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-bold text-slate-800 outline-none focus:border-emerald-500"
              >
                <option value="">-- ยังไม่ผูกช่องคะแนนในสมุดคะแนน --</option>
                {assessments.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.title} ({a.subject_name} • เต็ม {a.max_score})
                  </option>
                ))}
              </select>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            {onCreateAssessment && (
              <button
                type="button"
                disabled={isCreatingAssessment || !activeClassroomId}
                onClick={async () => {
                  setIsCreatingAssessment(true);
                  try {
                    await onCreateAssessment({
                      title: config.title || `สอบ OMR ${config.subjectName || ''}`.trim(),
                      subjectName: config.subjectName || 'วิชาทั่วไป',
                      maxScore: examReadiness.points > 0 ? examReadiness.points : config.totalScore || config.totalQuestions || 20,
                      category: config.scoreCategory,
                    });
                  } finally {
                    setIsCreatingAssessment(false);
                  }
                }}
                className="inline-flex items-center gap-1.5 rounded-xl border border-emerald-300 bg-white px-3 py-2 text-xs font-black text-emerald-800 hover:bg-emerald-100/60 transition shadow-2xs disabled:opacity-50"
              >
                <Plus size={13} />
                {isCreatingAssessment ? 'กำลังสร้าง...' : '+ สร้างช่องคะแนนใหม่จากข้อสอบนี้'}
              </button>
            )}

            {onBatchSyncToGradebook && sessionResults.some((r) => Boolean(r.studentId) && r.status === 'confirmed' && !r.isSimulation) && (
              <button
                type="button"
                disabled={isBatchSyncing || !activeAssessmentId}
                onClick={onBatchSyncToGradebook}
                className="inline-flex items-center gap-1.5 rounded-xl bg-slate-950 px-3.5 py-2 text-xs font-black text-white hover:bg-slate-800 transition shadow-xs disabled:opacity-45"
                title={
                  activeAssessmentId
                    ? 'ส่งคะแนนนักเรียนที่ตรวจแล้วทุกคนลงในสมุดคะแนนทันที'
                    : 'กรุณาเลือกหรือสร้างช่องคะแนนก่อนส่ง'
                }
              >
                <Send size={13} className="text-emerald-400" />
                {isBatchSyncing
                  ? 'กำลังส่งคะแนน...'
                  : `ส่งคะแนนทั้งหมดลงสมุดคะแนน (${sessionResults.filter((r) => Boolean(r.studentId) && r.status === 'confirmed' && !r.isSimulation).length} คน)`}
              </button>
            )}
          </div>
        </div>
        </details>
      )}

      {!examReadiness.ready && <div className="exam-inline-warning" role="status"><span>{examReadiness.issues.join(' · ')}</span><button type="button" onClick={onEditConfig}>ตรวจเฉลย</button></div>}

      {/* Control Console: 1. Student Mode & 2. Recording Mode */}
      <details ref={settingsRef} className="exam-scan-settings">
        <summary><Sliders size={16} /><span>ตั้งค่าการตรวจ</span><span className="exam-scan-settings-value">{studentMode === 'classroom' ? 'นักเรียนในชั้น' : 'บุคคลทั่วไป'} · {recordingMode === 'verify_first' ? 'ตรวจทานก่อนบันทึก' : recordingMode === 'instant_auto' ? 'บันทึกอัตโนมัติ' : 'แสดงผลเท่านั้น'}</span><ChevronDown size={16} /></summary>
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        {/* Student Mode Selector */}
        <div className="lg:col-span-5 rounded-2xl border border-slate-200 bg-white p-4 shadow-xs space-y-3">
          <div className="flex items-center justify-between">
            <span className="text-xs font-black uppercase tracking-wider text-slate-500 flex items-center gap-1.5">
              <Users size={14} className="text-cyan-600" />
              ผู้เข้าสอบ
            </span>
            <span className="text-[11px] font-bold text-slate-500">
              {studentMode === 'classroom' ? `${studentsInActiveRoom.length} คนในห้อง` : 'บุคคลทั่วไป'}
            </span>
          </div>

          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={() => setStudentMode('classroom')}
              className={`flex items-center gap-2 rounded-xl p-2.5 text-left transition ${
                studentMode === 'classroom'
                  ? 'border-2 border-cyan-600 bg-cyan-50/70 text-cyan-950 font-black shadow-2xs'
                  : 'border border-slate-200 bg-white text-slate-600 hover:bg-slate-50 font-bold'
              }`}
            >
              <UserCheck size={16} className={studentMode === 'classroom' ? 'text-cyan-600' : 'text-slate-400'} />
              <div className="text-xs">
                <div>นักเรียนในชั้น</div>
                <div className="text-[10px] text-slate-500 font-normal">จับคู่เลขที่/รหัสอัตโนมัติ</div>
              </div>
            </button>

            <button
              type="button"
              onClick={() => setStudentMode('anonymous')}
              className={`flex items-center gap-2 rounded-xl p-2.5 text-left transition ${
                studentMode === 'anonymous'
                  ? 'border-2 border-cyan-600 bg-cyan-50/70 text-cyan-950 font-black shadow-2xs'
                  : 'border border-slate-200 bg-white text-slate-600 hover:bg-slate-50 font-bold'
              }`}
            >
              <Users size={16} className={studentMode === 'anonymous' ? 'text-cyan-600' : 'text-slate-400'} />
              <div className="text-xs">
                <div>บุคคลทั่วไป / ไม่มีชื่อ</div>
                <div className="text-[10px] text-slate-500 font-normal">ตรวจนับคะแนนอิสระ</div>
              </div>
            </button>
          </div>

          {/* Classroom Dropdown when studentMode is 'classroom' (hidden when unified top bar already provides selector) */}
          {!embeddedInUnifiedShell && studentMode === 'classroom' && classrooms.length > 0 && (
            <div className="pt-1">
              <label className="block text-[11px] font-bold text-slate-600 mb-1">
                ห้องเรียนเป้าหมายที่ต้องการบันทึกคะแนน:
              </label>
              <select
                value={activeClassroomId || ''}
                onChange={(e) => onSelectClassroom && onSelectClassroom(e.target.value)}
                className="w-full rounded-xl border border-slate-200 bg-slate-50/80 px-3 py-1.5 text-xs font-bold text-slate-800 outline-none focus:border-cyan-500"
              >
                {classrooms.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name} {c.grade_level ? `(${c.grade_level})` : ''}
                  </option>
                ))}
              </select>
            </div>
          )}
        </div>

        {/* Score Recording Workflow Mode Selector */}
        <div className="lg:col-span-7 rounded-2xl border border-slate-200 bg-white p-4 shadow-xs space-y-3">
          <div className="flex items-center justify-between">
            <span className="text-xs font-black uppercase tracking-wider text-slate-500 flex items-center gap-1.5">
              <Sliders size={14} className="text-emerald-600" />
              การบันทึกคะแนน
            </span>
            <button
              type="button"
              onClick={() => setSoundEnabled(!soundEnabled)}
              className="flex items-center gap-1 text-[11px] font-bold text-slate-500 hover:text-slate-800"
              title="เปิด/ปิดเสียงตอบสนอง"
            >
              {soundEnabled ? (
                <>
                  <Volume2 size={13} className="text-emerald-600" />
                  <span>เสียงเปิด</span>
                </>
              ) : (
                <>
                  <VolumeX size={13} className="text-slate-400" />
                  <span>ปิดเสียง</span>
                </>
              )}
            </button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
            {[
              {
                mode: 'verify_first' as OmrRecordingMode,
                icon: FileCheck,
                label: 'ตรวจสอบก่อนบันทึก',
                sub: 'ตรวจเช็คจุดที่สงสัยก่อนคลิกบันทึก (แนะนำ)',
                badge: 'แนะนำ',
                color: 'border-emerald-600 bg-emerald-50/70 text-emerald-950',
              },
              {
                mode: 'instant_auto' as OmrRecordingMode,
                icon: Zap,
                label: 'บันทึกอัตโนมัติทันที',
                sub: 'สแกนรัวๆ บันทึกทันทีพร้อมเสียง Beep',
                badge: 'อัตโนมัติ',
                color: 'border-blue-600 bg-blue-50/70 text-blue-950',
              },
              {
                mode: 'display_only' as OmrRecordingMode,
                icon: Eye,
                label: 'แสดงผลเท่านั้น',
                sub: 'แสดง HUD คะแนน ไม่บันทึกลงระบบ',
                badge: 'ดูผลสด',
                color: 'border-amber-600 bg-amber-50/70 text-amber-950',
              },
            ].map((item) => {
              const isSelected = recordingMode === item.mode;
              const Icon = item.icon;
              return (
                <button
                  key={item.mode}
                  type="button"
                  onClick={() => setRecordingMode(item.mode)}
                  className={`flex flex-col text-left rounded-xl p-2.5 border transition ${
                    isSelected
                      ? `border-2 ${item.color} font-black shadow-2xs`
                      : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50 font-bold'
                  }`}
                >
                  <div className="flex items-center justify-between">
                    <Icon size={16} />
                    <span className="text-[9.5px] font-mono rounded px-1 py-0.2 bg-white/70 border border-slate-200">
                      {item.badge}
                    </span>
                  </div>
                  <span className="text-xs mt-1.5 font-bold">{item.label}</span>
                  <span className="text-[10px] text-slate-500 font-normal mt-0.5 line-clamp-2">
                    {item.sub}
                  </span>
                </button>
              );
            })}
          </div>
        </div>
      </div>

      </details>

      {/* Main Scanner Workspace */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Left Side: Live Camera View or Upload Area */}
        <div className="lg:col-span-7 space-y-4">
          <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-xs space-y-3">
            {/* View Switching Header */}
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-3">
              <div className="inline-flex items-center gap-1 rounded-full bg-[#f2f4ef] p-1">
                <button
                  type="button"
                  onClick={() => setScanMethod('camera')}
                  className={`inline-flex items-center gap-1.5 rounded-full px-3.5 py-1.5 text-xs font-extrabold transition ${
                    scanMethod === 'camera'
                      ? 'bg-[#2f7d5b] text-white shadow-2xs'
                      : 'text-[#5c6861] hover:text-[#1f2924]'
                  }`}
                >
                  <Camera size={14} />
                  กล้องโทรศัพท์ / Webcam
                </button>
                <button
                  type="button"
                  onClick={() => setScanMethod('upload')}
                  className={`inline-flex items-center gap-1.5 rounded-full px-3.5 py-1.5 text-xs font-extrabold transition ${
                    scanMethod === 'upload'
                      ? 'bg-[#2f7d5b] text-white shadow-2xs'
                      : 'text-[#5c6861] hover:text-[#1f2924]'
                  }`}
                >
                  <Upload size={14} />
                  อัปโหลดไฟล์ภาพ
                </button>
              </div>

              {/* Quick Actions */}
              <div className="flex flex-wrap items-center gap-2">
                <details className="relative">
                  <summary className="inline-flex cursor-pointer list-none items-center gap-1.5 rounded-full border border-[#f5dfc0] bg-[#fffaf0] px-3 py-1.5 text-xs font-bold text-[#946208] transition hover:bg-[#fff3d6]">
                    <Sparkles size={13} className="text-[#d98b26]" />
                    <span>ทดลองสแกนตัวอย่าง</span>
                    <ChevronDown size={12} />
                  </summary>
                  <div className="absolute right-0 top-[calc(100%+6px)] z-30 w-56 space-y-1 rounded-2xl border border-[#e5e8e1] bg-white p-1.5 shadow-lg">
                    <button
                      type="button"
                      onClick={() => handleSimulateTestSheet()}
                      disabled={isProcessing}
                      className="flex w-full items-center gap-2 rounded-xl px-3 py-2 text-left text-xs font-bold text-[#1f2924] hover:bg-[#fffaf0]"
                    >
                      <Sparkles size={13} className="text-[#d98b26]" />
                      <span>จำลองกระดาษมาตรฐาน 360°</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => handleSimulateTestSheet(undefined, true)}
                      disabled={isProcessing}
                      className="flex w-full items-center gap-2 rounded-xl px-3 py-2 text-left text-xs font-bold text-[#1f2924] hover:bg-[#f5f0ff]"
                    >
                      <Compass size={13} className="text-[#7c3aed]" />
                      <span>จำลองภาพเอียง / เงาบนโต๊ะ</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => handleSimulateTestSheet(0, true, true)}
                      disabled={isProcessing}
                      className="flex w-full items-center gap-2 rounded-xl px-3 py-2 text-left text-xs font-bold text-[#1f2924] hover:bg-[#eaf5ef]"
                    >
                      <Wand2 size={13} className="text-[#2f7d5b]" />
                      <span>จำลองกระดาษยับเป็นคลื่น + มุมบัง</span>
                    </button>
                  </div>
                </details>
                {onEditConfig && (
                  <button
                    type="button"
                    onClick={onEditConfig}
                    className="inline-flex items-center gap-1 rounded-full border border-[#dce3d7] bg-white px-3 py-1.5 text-xs font-bold text-[#4c5751] hover:bg-[#f4f6f1]"
                  >
                    <Sliders size={13} />
                    แก้ไขเฉลย
                  </button>
                )}
              </div>
            </div>

            {/* Omnidirectional Scan Orientation Bar */}
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-slate-50 border border-slate-200/80 px-3 py-2 text-xs">
              <div className="flex items-center gap-1.5 font-bold text-slate-700">
                <Compass size={14} className="text-emerald-600" />
                <span>มุมสแกนกล้อง (Omnidirectional 360°):</span>
              </div>
              <div className="inline-flex items-center gap-1 bg-white p-0.5 rounded-lg border border-slate-200 shadow-2xs">
                {[
                  { value: 'auto', label: 'อัตโนมัติ 360° (ทุกแนว)' },
                  { value: 0, label: '0° แนวตั้ง' },
                  { value: 90, label: '90° แนวนอน' },
                  { value: 180, label: '180° กลับหัว' },
                  { value: 270, label: '270° ตะแคงซ้าย' },
                ].map((opt) => (
                  <button
                    key={String(opt.value)}
                    type="button"
                    onClick={() => setScanOrientation(opt.value as OmrScanOrientation)}
                    className={`rounded-full px-2.5 py-1 text-[11px] font-bold transition ${
                      scanOrientation === opt.value
                        ? 'bg-[#2f7d5b] text-white shadow-2xs'
                        : 'text-[#5c6861] hover:text-[#1f2924] hover:bg-[#f2f4ef]'
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            </div>

            {/* Camera Viewfinder */}
            {scanMethod === 'camera' ? (
              isCameraStarted && isCameraFullscreen ? (
                <div className="flex aspect-[4/3] w-full flex-col items-center justify-center rounded-2xl border border-emerald-500/30 bg-slate-950 p-6 text-center text-white space-y-3">
                  <div className="flex h-14 w-14 items-center justify-center rounded-2xl bg-emerald-500/15 text-emerald-400">
                    <Camera size={28} />
                  </div>
                  <div>
                    <p className="text-sm font-black">กำลังเปิดกล้องสแกนแบบเต็มจอ</p>
                    <p className="mt-0.5 text-xs text-slate-400">
                      จัดกระดาษคำตอบในหน้าจอกล้องเพื่อตรวจคะแนนต่อเนื่อง
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
                    <button
                      type="button"
                      onClick={() => setIsCameraFullscreen(true)}
                      className="inline-flex items-center gap-1.5 rounded-full bg-emerald-500 px-4 py-2 text-xs font-black text-white hover:bg-emerald-400"
                    >
                      <Maximize2 size={14} />
                      กลับไปหน้าสแกนเต็มจอ
                    </button>
                    <button
                      type="button"
                      onClick={handleStopCamera}
                      className="inline-flex items-center gap-1.5 rounded-full border border-rose-500/40 bg-rose-950/60 px-4 py-2 text-xs font-bold text-rose-200 hover:bg-rose-900/70"
                    >
                      <VideoOff size={14} />
                      ปิดกล้อง
                    </button>
                  </div>
                </div>
              ) : (
              <div className="relative aspect-[4/3] w-full overflow-hidden rounded-2xl bg-gradient-to-b from-slate-900 to-slate-950 flex items-center justify-center border border-slate-800">
                {!isCameraStarted ? (
                  /* Privacy-first Standby Card before turning on Camera */
                  <div className="flex flex-col items-center justify-center text-center p-8 max-w-md space-y-4 animate-in fade-in zoom-in-95 duration-200">
                    <div className="relative">
                      <div className="flex h-20 w-20 items-center justify-center rounded-3xl bg-emerald-500/10 text-emerald-400 border border-emerald-500/20 shadow-inner">
                        <Camera size={36} />
                      </div>
                      <div className="absolute -bottom-1 -right-1 flex h-7 w-7 items-center justify-center rounded-full bg-slate-900 border-2 border-slate-950 text-amber-400">
                        <VideoOff size={14} />
                      </div>
                    </div>

                    <div className="space-y-1.5">
                      <h4 className="text-base font-black text-white">กล้องยังไม่ได้เปิดใช้งาน (Camera Standby)</h4>
                      <p className="text-xs text-slate-400 leading-relaxed font-normal">
                        เพื่อความเป็นส่วนตัวของคุณครู ระบบจะไม่เปิดกล้องอัตโนมัติ
                        กดเปิดกล้องแบบเต็มจอเพื่อเล็งกระดาษคำตอบได้สะดวก (สแกนได้ทุกแนว 0°, 90°, 180°, 270°)
                      </p>
                    </div>

                    <div className="flex flex-col sm:flex-row flex-wrap items-center justify-center gap-2 pt-2 w-full sm:w-auto">
                      <button
                        type="button"
                        onClick={() => handleStartCamera(true)}
                        className="w-full sm:w-auto inline-flex items-center justify-center gap-2 rounded-2xl bg-gradient-to-r from-emerald-500 to-teal-500 px-6 py-3 text-xs font-black text-white shadow-lg hover:from-emerald-400 hover:to-teal-400 active:scale-95 transition"
                      >
                        <Maximize2 size={15} />
                        เปิดกล้องสแกนเต็มจอ
                      </button>

                      <button
                        type="button"
                        onClick={() => handleStartCamera(false)}
                        className="hidden sm:inline-flex items-center justify-center gap-1.5 rounded-2xl border border-slate-700 bg-slate-900/90 px-4 py-3 text-xs font-bold text-slate-200 hover:bg-slate-800 transition"
                      >
                        <Camera size={14} />
                        เปิดกล้องในกรอบ
                      </button>

                      <button
                        type="button"
                        onClick={() => setScanMethod('upload')}
                        className="w-full sm:w-auto inline-flex items-center justify-center gap-1.5 rounded-2xl border border-slate-800 bg-slate-900/80 px-4 py-3 text-xs font-bold text-slate-300 hover:bg-slate-800 hover:text-white transition"
                      >
                        <Upload size={14} />
                        อัปโหลดภาพแทน
                      </button>
                    </div>
                  </div>
                ) : cameraError ? (
                  <div className="p-6 text-center text-rose-300 max-w-sm">
                    <AlertTriangle className="mx-auto mb-2 text-rose-400" size={36} />
                    <p className="text-xs font-bold">{cameraError}</p>
                    <div className="mt-3 flex items-center justify-center gap-2">
                      <button
                        type="button"
                        onClick={startCamera}
                        className="inline-flex items-center gap-1.5 rounded-xl bg-white px-3 py-1.5 text-xs font-black text-slate-900"
                      >
                        <RefreshCw size={13} />
                        ลองใหม่อีกครั้ง
                      </button>
                      <button
                        type="button"
                        onClick={handleStopCamera}
                        className="inline-flex items-center gap-1.5 rounded-xl bg-slate-800 px-3 py-1.5 text-xs font-black text-slate-300 hover:bg-slate-700"
                      >
                        ยกเลิก
                      </button>
                    </div>
                  </div>
                ) : (
                  <>
                    <video
                      ref={videoRef}
                      playsInline
                      muted
                      autoPlay
                      className="h-full w-full object-cover"
                    />
                    <canvas
                      ref={overlayCanvasRef}
                      className="pointer-events-none absolute inset-0 h-full w-full"
                    />

                    {/* Clean Inline Top Bar */}
                    <div className="absolute top-3 left-3 right-3 flex items-center justify-between gap-2 pointer-events-auto">
                      <div
                        className={`inline-flex items-center gap-1.5 rounded-full bg-slate-950/80 px-3 py-1 backdrop-blur-xs text-[10px] font-bold border ${
                          liveQuadDetected
                            ? 'text-emerald-400 border-emerald-500/40'
                            : 'text-amber-300 border-amber-400/30'
                        }`}
                      >
                        <span
                          className={`h-2 w-2 rounded-full ${
                            liveQuadDetected ? 'bg-emerald-400 animate-ping' : 'bg-amber-400 animate-pulse'
                          }`}
                        />
                        {liveQuadDetected
                          ? liveStableTicks >= 2 && autoCaptureEnabled
                            ? 'ล็อค 4 มุมนิ่งแล้ว กำลังสแกน...'
                            : 'จับ 4 มุมกระดาษได้แล้ว!'
                          : `กำลังหาเป้า 4 มุม • ${scanOrientation === 'auto' ? '360° ออโต้' : `${scanOrientation}°`}`}
                      </div>

                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => setIsCameraFullscreen(true)}
                          className="inline-flex items-center gap-1 rounded-full bg-slate-900/90 px-2.5 py-1 text-[11px] font-bold text-white backdrop-blur-xs hover:bg-slate-800 border border-white/20 transition"
                          title="ขยายกล้องเต็มจอ"
                        >
                          <Maximize2 size={12} />
                          เต็มจอ
                        </button>
                        <button
                          type="button"
                          onClick={handleStopCamera}
                          className="inline-flex items-center gap-1 rounded-full bg-slate-900/90 px-2.5 py-1 text-[11px] font-bold text-rose-300 backdrop-blur-xs hover:bg-rose-950 hover:text-rose-200 border border-rose-500/30 transition"
                          title="ปิดการใช้งานกล้อง"
                        >
                          <VideoOff size={12} />
                          ปิดกล้อง
                        </button>
                      </div>
                    </div>

                    {/* Clean Unobstructed Corner Brackets */}
                    <div className="pointer-events-none absolute inset-6 flex flex-col justify-between rounded-2xl border border-emerald-400/25">
                      <div className="flex justify-between p-2">
                        <div className="h-6 w-6 border-t-4 border-l-4 border-emerald-400" />
                        <div className="h-6 w-6 border-t-4 border-r-4 border-emerald-400" />
                      </div>
                      <div className="flex justify-between p-2">
                        <div className="h-6 w-6 border-b-4 border-l-4 border-emerald-400" />
                        <div className="h-6 w-6 border-b-4 border-r-4 border-emerald-400" />
                      </div>
                    </div>

                    {/* Inline Camera Control Bar */}
                    <div className="absolute bottom-3 left-3 right-3 flex items-center justify-between pointer-events-auto">
                      <button
                        type="button"
                        onClick={toggleCameraFacing}
                        className="flex h-9 w-9 items-center justify-center rounded-full bg-slate-900/80 text-white backdrop-blur-xs hover:bg-slate-900"
                        title="สลับกล้องหน้า/หลัง"
                      >
                        <RefreshCw size={15} />
                      </button>

                      <button
                        type="button"
                        onClick={captureAndScanCurrentFrame}
                        disabled={isProcessing}
                        className="inline-flex h-11 items-center gap-2 rounded-full bg-emerald-500 px-5 font-black text-xs text-white shadow-lg hover:bg-emerald-400 active:scale-95 transition disabled:opacity-60"
                      >
                        {isProcessing ? (
                          <>
                            <RefreshCw size={15} className="animate-spin" />
                            กำลังประมวลผล...
                          </>
                        ) : (
                          <>
                            <Camera size={17} />
                            ตรวจคะแนนแผ่นนี้
                          </>
                        )}
                      </button>

                      <button
                        type="button"
                        onClick={() => setAutoCaptureEnabled((v) => !v)}
                        className={`rounded-full px-3 py-1.5 text-[10px] font-black backdrop-blur-xs border transition ${
                          autoCaptureEnabled
                            ? 'bg-emerald-500/90 text-white border-emerald-300'
                            : 'bg-slate-900/80 text-slate-300 border-slate-600'
                        }`}
                      >
                        {autoCaptureEnabled ? 'ถ่ายอัตโนมัติ: เปิด' : 'ถ่ายอัตโนมัติ: ปิด'}
                      </button>
                    </div>
                  </>
                )}
              </div>
              )
            ) : (
              /* File Upload Zone */
              <div
                onClick={() => fileInputRef.current?.click()}
                className="flex aspect-[4/3] w-full cursor-pointer flex-col items-center justify-center rounded-2xl border-2 border-dashed border-slate-300 bg-slate-50 p-6 text-center hover:border-cyan-500 hover:bg-cyan-50/30 transition"
              >
                <input
                  ref={fileInputRef}
                  type="file"
                  accept="image/*"
                  multiple
                  onChange={handleFileUpload}
                  className="hidden"
                />
                <div className="flex h-14 w-14 items-center justify-center rounded-2xl bg-white shadow-2xs text-cyan-600 mb-3">
                  <FileUp size={28} />
                </div>
                <h4 className="text-sm font-black text-slate-900">
                  คลิกเพื่อเลือกไฟล์ หรือลากภาพกระดาษคำตอบมาวาง
                </h4>
                <p className="mt-1 text-xs text-slate-500 max-w-sm">
                  รองรับไฟล์ภาพ JPG, PNG, WEBP สามารถเลือกหลายรูปเพื่อตรวจพร้อมกันได้เป็นปึก
                </p>
                <button
                  type="button"
                  className="mt-4 inline-flex items-center gap-1.5 rounded-xl bg-slate-900 px-4 py-2 text-xs font-black text-white hover:bg-slate-800"
                >
                  <Upload size={14} />
                  เลือกรูปภาพจากเครื่อง
                </button>
              </div>
            )}
          </div>
        </div>

        {/* Right Side: Session Scanned History, Missing Tracker & Score Stats */}
        <div className="lg:col-span-5 space-y-4">
          <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-xs space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-3">
              <h3 className="text-sm font-black text-slate-900 flex items-center gap-2">
                <FileCheck size={16} className="text-cyan-600" />
                รายการที่ตรวจแล้ว ({sessionResults.length} แผ่น)
              </h3>

              <div className="flex items-center gap-2">
                {isScaledExam && (
                  <div className="inline-flex rounded-full border border-slate-200 bg-slate-100 p-0.5 text-[10px] font-black">
                    <button
                      type="button"
                      onClick={() => setScoreDisplayMode('scaled')}
                      className={`rounded-full px-2 py-0.5 transition ${
                        !showRawScore ? 'bg-slate-900 text-white shadow-2xs' : 'text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      ลดทอน
                    </button>
                    <button
                      type="button"
                      onClick={() => setScoreDisplayMode('raw')}
                      className={`rounded-full px-2 py-0.5 transition ${
                        showRawScore ? 'bg-cyan-700 text-white shadow-2xs' : 'text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      คะแนนดิบ
                    </button>
                  </div>
                )}

                {sessionResults.length > 0 && (
                  <button
                    type="button"
                    onClick={() => {
                      if (window.confirm(`ต้องการล้างรายการกระดาษที่สแกนแล้วทั้งหมด ${sessionResults.length} แผ่นใช่หรือไม่?`)) {
                        setSessionResults([]);
                      }
                    }}
                    className="text-[11px] font-bold text-slate-400 hover:text-rose-500"
                  >
                    ล้างรายการ
                  </button>
                )}
              </div>
            </div>

            {/* Missing Students Tracker */}
            {studentMode === 'classroom' && studentsInActiveRoom.length > 0 && (() => {
              const scannedIds = new Set(sessionResults.filter((r) => !r.isSimulation).map((r) => r.studentId).filter(Boolean));
              const missingStudents = studentsInActiveRoom
                .map((s, idx) => ({ ...s, roll: idx + 1 }))
                .filter((s) => !scannedIds.has(s.id));

              return (
                <div className="rounded-xl border border-slate-200 bg-slate-50/90 p-2.5">
                  <button
                    type="button"
                    onClick={() => setShowMissingStudents((v) => !v)}
                    className="flex w-full items-center justify-between text-left text-xs font-bold text-slate-700"
                  >
                    <span className="flex items-center gap-1.5">
                      <Users size={13} className={missingStudents.length === 0 ? 'text-emerald-600' : 'text-amber-600'} />
                      {missingStudents.length === 0
                        ? `ตรวจครบทั้งห้องแล้ว (${studentsInActiveRoom.length}/${studentsInActiveRoom.length} คน)`
                        : `ยังไม่ได้ตรวจอีก ${missingStudents.length} คน (ตรวจแล้ว ${studentsInActiveRoom.length - missingStudents.length}/${studentsInActiveRoom.length})`}
                    </span>
                    <ChevronDown
                      size={14}
                      className={`text-slate-400 transition-transform ${showMissingStudents ? 'rotate-180' : ''}`}
                    />
                  </button>

                  {showMissingStudents && missingStudents.length > 0 && (
                    <div className="mt-2 flex flex-wrap gap-1.5 border-t border-slate-200 pt-2 max-h-28 overflow-y-auto">
                      {missingStudents.map((ms) => (
                        <span
                          key={ms.id}
                          className="inline-flex items-center gap-1 rounded-lg border border-amber-200 bg-white px-2 py-0.5 text-[10px] font-bold text-amber-900"
                        >
                          <span className="font-mono text-amber-700">{ms.roll}.</span>
                          {ms.first_name} {ms.last_name}
                        </span>
                      ))}
                    </div>
                  )}
                </div>
              );
            })()}

            {sessionResults.length === 0 ? (
              <div className="py-12 text-center text-slate-400 space-y-2">
                <ImageIcon className="mx-auto text-slate-300" size={36} />
                <p className="text-xs font-bold">ยังไม่มีกระดาษคำตอบที่สแกน</p>
                <p className="text-[11px] text-slate-400">
                  กดถ่ายภาพจากกล้อง อัปโหลดไฟล์ หรือลองใช้เมนู "ทดลองสแกนตัวอย่าง" ด้านบนเพื่อดูผลการตรวจ
                </p>
              </div>
            ) : (
              <div className="space-y-2 max-h-[460px] overflow-y-auto pr-1">
                {sessionResults.map((item, idx) => (
                  <div
                    key={item.id}
                    className="flex items-center justify-between rounded-xl border border-slate-200 bg-slate-50/70 p-3 hover:bg-white hover:border-slate-300 transition"
                  >
                    <div className="space-y-1 min-w-0 pr-2">
                      <div className="flex items-center gap-1.5 flex-wrap">
                        <span className="font-mono text-[10px] font-bold text-slate-500">#{idx + 1}</span>
                        <span className="text-xs font-black text-slate-900 truncate">
                          {item.studentName}
                        </span>
                        {item.isSimulation ? (<span className="rounded bg-slate-100 px-1.5 py-0.5 text-[9px] font-semibold text-slate-600">ตัวอย่างทดสอบ</span>) : item.isSavedToGradebook ? (
                          <span
                            title={
                              item.savedAssessmentId
                                ? assessments.find((a) => a.id === item.savedAssessmentId)?.title
                                : undefined
                            }
                            className="rounded bg-emerald-100 px-1.5 py-0.5 text-[9px] font-black text-emerald-800"
                          >
                            ลง ปพ.5 แล้ว
                          </span>
                        ) : item.studentId && !item.sheetIdentity?.hasIdentityMismatch && recordingMode !== 'display_only' ? (
                          <span className="rounded bg-amber-100 px-1.5 py-0.5 text-[9px] font-black text-amber-800">
                            รอส่ง ปพ.5
                          </span>
                        ) : null}
                      </div>
                      <div className="flex flex-wrap items-center gap-1.5 text-[10px] text-slate-500">
                        <span>ถูก {item.correctCount}</span>
                        <span>•</span>
                        <span>ผิด {item.incorrectCount}</span>
                        <span>•</span>
                        <span className="font-mono font-bold text-emerald-600">{item.percentage}%</span>
                        {item.sheetIdentity?.classroomMismatch ? (
                          <span className="rounded bg-rose-100 px-1.5 py-0.2 text-[9px] font-black text-rose-800 border border-rose-300">
                            ผิดห้อง ({item.sheetIdentity.detectedStudentClassroomName || item.sheetIdentity.detectedClassroomName || 'ห้องอื่น'})
                          </span>
                        ) : (
                          <span className="rounded bg-emerald-50 px-1.5 py-0.2 text-[9px] font-bold text-emerald-800 border border-emerald-200">
                            ห้อง {item.sheetIdentity?.targetClassroomName || activeClassroomName}
                          </span>
                        )}
                        {(item.sheetIdentity?.examMismatch || item.sheetIdentity?.questionCountMismatch) ? (
                          <span className="rounded bg-rose-100 px-1.5 py-0.2 text-[9px] font-black text-rose-800 border border-rose-300">
                            ผิดชุดข้อสอบ!
                          </span>
                        ) : item.sheetIdentity?.targetUnit ? (
                          <span className="rounded bg-slate-100 px-1.5 py-0.2 text-[9px] font-bold text-slate-700 border border-slate-200">
                            {item.sheetIdentity.targetUnit}
                          </span>
                        ) : null}
                        {item.detectedExamSet && (
                          <span className="rounded bg-indigo-50 px-1.5 py-0.2 text-[9px] font-bold text-indigo-700 border border-indigo-200">
                            ชุด {item.detectedExamSet}
                          </span>
                        )}
                        {item.perspectiveCorrected && (
                          <span className="rounded bg-cyan-50 px-1.5 py-0.2 text-[9px] font-bold text-cyan-800 border border-cyan-200">
                            {item.recoveredFourthCorner ? 'กู้คืนมุมที่ 4 + แก้เอียง' : 'แก้เอียง 4 มุม'}
                          </span>
                        )}
                        {item.crumpleAlignedRows && item.crumpleAlignedRows > 0 ? (
                          <span className="rounded bg-emerald-50 px-1.5 py-0.2 text-[9px] font-bold text-emerald-800 border border-emerald-200">
                            ปรับแก้รอยยับ {item.crumpleAlignedRows} ข้อ
                          </span>
                        ) : null}
                        {item.detectedOrientation !== undefined && (
                          <span
                            className="inline-flex items-center gap-0.5 rounded bg-slate-200/80 px-1.5 py-0.2 text-[9px] font-bold text-slate-700 font-mono"
                            title={`สแกนมุม ${item.detectedOrientation}° และหมุนตรงอัตโนมัติ`}
                          >
                            <RotateCw size={9} aria-hidden="true" />
                            {item.detectedOrientation === 0 ? '0°' : `${item.detectedOrientation}°`}
                          </span>
                        )}
                      </div>
                    </div>

                    <div className="flex items-center gap-2 shrink-0">
                      {(() => {
                        const rawInfo = getRawExamScoreFromResult(item);
                        const primaryScore = showRawScore ? rawInfo.rawScore : item.totalScore;
                        const primaryMax = showRawScore ? rawInfo.rawMaxScore : item.maxScore;
                        return (
                          <div className="text-right">
                            <div>
                              <span className="text-base font-black text-slate-950 font-mono">
                                {primaryScore}
                              </span>
                              <span className="text-[10px] text-slate-500">/{primaryMax}</span>
                            </div>
                            {isScaledExam && (
                              <span className="block text-[9px] font-bold text-slate-500">
                                {showRawScore
                                  ? `ลดทอน ${item.totalScore}/${item.maxScore}`
                                  : `ดิบ ${rawInfo.rawScore}/${rawInfo.rawMaxScore}`}
                              </span>
                            )}
                          </div>
                        );
                      })()}

                      <button
                        type="button"
                        onClick={() => {
                          setAiFallbackMessage(null);
                          setIsZoomingOverlay(false);
                          setAllowMismatchOverride(false);
                          setSelectedStudentForReview(item.studentId || '');
                          setActiveReviewResult(item);
                        }}
                        className="rounded-lg border border-slate-200 bg-white p-1.5 text-slate-600 hover:bg-slate-100"
                        title="ดูภาพวงตรวจและรายละเอียดข้อสอบ"
                      >
                        <Eye size={13} />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Review & Verification Drawer Modal (Mode 1: ตรวจสอบก่อนบันทึก) */}
      {activeReviewResult && (
        <div className="fixed inset-0 z-[110] flex items-center justify-center bg-slate-950/60 backdrop-blur-xs p-4">
          <div className="flex max-h-[92vh] w-full max-w-2xl flex-col rounded-3xl bg-white shadow-2xl overflow-hidden animate-in fade-in zoom-in-95 duration-200">
            {/* Header */}
            <div className="flex items-center justify-between border-b border-slate-200 px-6 py-4 bg-slate-50">
              <div className="space-y-0.5">
                <div className="flex items-center gap-2">
                  <span className="rounded bg-cyan-100 px-2 py-0.5 text-[10px] font-black text-cyan-800">
                    OMR REVIEW
                  </span>
                  <h3 className="text-base font-black text-slate-900">
                    ตรวจสอบความถูกต้องของกระดาษคำตอบ
                  </h3>
                </div>
                <p className="text-xs text-slate-500">
                  ตรวจสอบคะแนนและตัวเลือก หากมีข้อที่ฝนไม่ชัดเจน สามารถคลิกแก้ไขได้ทันที
                </p>
              </div>

              <button
                type="button"
                onClick={() => setActiveReviewResult(null)}
                className="rounded-full p-2 text-slate-400 hover:bg-slate-200 hover:text-slate-700"
              >
                <X size={18} />
              </button>
            </div>

            {/* Body Content */}
            <div className="flex-1 overflow-y-auto p-6 space-y-4">
              {/* Mismatch Alert Card (cross-exam or cross-classroom guard) */}
              {activeReviewResult.sheetIdentity?.hasIdentityMismatch && (() => {
                const identity = activeReviewResult.sheetIdentity!;
                const matchedTpl =
                  identity.examMismatch && identity.detectedExamId
                    ? savedTemplates.find((t) => t.id === identity.detectedExamId)
                    : undefined;
                const switchRoomId =
                  identity.detectedStudentClassroomId || identity.detectedClassroomId || null;
                const matchedRoom =
                  identity.classroomMismatch && switchRoomId
                    ? classrooms.find((c) => c.id === switchRoomId)
                    : undefined;

                return (
                  <div className="rounded-2xl border-2 border-rose-300 bg-rose-50 p-4 space-y-3">
                    <div className="flex items-start gap-2.5">
                      <AlertTriangle size={18} className="mt-0.5 shrink-0 text-rose-600" aria-hidden="true" />
                      <div className="space-y-1">
                        <h4 className="text-xs font-black text-rose-900">
                          ตรวจพบกระดาษคำตอบไม่ตรงกับชุดข้อสอบหรือห้องที่เปิดตรวจ!
                        </h4>
                        <ul className="list-disc pl-4 space-y-0.5 text-[11px] font-bold text-rose-800">
                          {identity.mismatchReasons.map((reason, idx) => (
                            <li key={idx}>{reason}</li>
                          ))}
                        </ul>
                      </div>
                    </div>

                    {(matchedTpl && onSelectExamTemplate) || (matchedRoom && onSelectClassroom) ? (
                      <div className="flex flex-wrap items-center gap-2 pt-0.5">
                        {matchedTpl && onSelectExamTemplate ? (
                          <button
                            type="button"
                            onClick={() => {
                              onSelectExamTemplate(matchedTpl);
                              setActiveReviewResult(null);
                              setAllowMismatchOverride(false);
                            }}
                            className="inline-flex h-8 items-center gap-1.5 rounded-xl bg-rose-700 px-3 text-[11px] font-black text-white shadow-xs hover:bg-rose-800"
                          >
                            <span>สลับไปเปิดข้อสอบ: {matchedTpl.title}</span>
                          </button>
                        ) : null}
                        {matchedRoom && onSelectClassroom ? (
                          <button
                            type="button"
                            onClick={() => {
                              onSelectClassroom(matchedRoom.id);
                              setActiveReviewResult(null);
                              setAllowMismatchOverride(false);
                            }}
                            className="inline-flex h-8 items-center gap-1.5 rounded-xl border border-rose-300 bg-white px-3 text-[11px] font-black text-rose-800 hover:bg-rose-100"
                          >
                            <span>สลับไปห้อง {matchedRoom.name}</span>
                          </button>
                        ) : null}
                      </div>
                    ) : null}

                    <label className="flex cursor-pointer items-center gap-2 rounded-xl border border-rose-200 bg-white/80 px-3 py-2 text-[11px] font-bold text-rose-900">
                      <input
                        type="checkbox"
                        checked={allowMismatchOverride}
                        onChange={(e) => setAllowMismatchOverride(e.target.checked)}
                        className="h-3.5 w-3.5 rounded accent-rose-600"
                      />
                      <span>ฉันตรวจสอบแล้ว ยืนยันที่จะบันทึกกระดาษใบนี้เข้าห้อง/ข้อสอบปัจจุบัน</span>
                    </label>
                  </div>
                );
              })()}

              {/* 4-Part Context Summary Grid */}
              {(() => {
                const identity = activeReviewResult.sheetIdentity;
                const roomNameLabel = identity?.targetClassroomName || activeClassroomName;
                const unitLabel = identity?.targetUnit || activeUnit;
                const subjectLabel = identity?.targetSubjectName || config.subjectName || '-';
                const setLabel = activeReviewResult.detectedExamSet || config.examSet || '01';
                return (
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5 rounded-2xl border border-[#dce6dc] bg-[#f8fbf8] p-3 text-[11px]">
                    <div className="space-y-0.5">
                      <span className="text-[10px] font-bold text-[#66736b] block">ห้องเรียนปลายทาง</span>
                      <div className="flex flex-wrap items-center gap-1">
                        <span className="font-black text-[#1f2924]">{roomNameLabel}</span>
                        {identity?.classroomMismatch ? (
                          <span className="rounded bg-rose-100 px-1.5 py-0.5 text-[9px] font-black text-rose-800">
                            ไม่ตรงกับ QR
                          </span>
                        ) : identity?.sheetKind === 'universal_blank' ? (
                          <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[9px] font-bold text-slate-700">
                            กระดาษอเนกประสงค์
                          </span>
                        ) : identity?.qrDetected ? (
                          <span className="rounded bg-emerald-100 px-1.5 py-0.5 text-[9px] font-black text-emerald-800">
                            QR ยืนยันตรงห้อง
                          </span>
                        ) : null}
                      </div>
                    </div>
                    <div className="space-y-0.5">
                      <span className="text-[10px] font-bold text-[#66736b] block">วิชา &amp; หน่วย</span>
                      <span className="font-black text-[#1f2924] block truncate">
                        {subjectLabel}{unitLabel ? ` · ${unitLabel}` : ''}
                      </span>
                    </div>
                    <div className="space-y-0.5">
                      <span className="text-[10px] font-bold text-[#66736b] block">ข้อสอบ &amp; ชุด</span>
                      <span className="font-black text-[#1f2924] block truncate">
                        {config.title || '-'} · ชุด {setLabel} ({config.totalQuestions} ข้อ)
                      </span>
                    </div>
                    <div className="space-y-0.5">
                      <span className="text-[10px] font-bold text-[#66736b] block">ปลายทาง ปพ.5</span>
                      <span className={`font-black block truncate ${linkedAssessmentGlobal ? 'text-[#1c573d]' : 'text-amber-700'}`}>
                        {linkedAssessmentGlobal
                          ? `${linkedAssessmentGlobal.title} (เต็ม ${linkedAssessmentGlobal.max_score})`
                          : 'ยังไม่ผูกช่องคะแนน (เก็บในประวัติเท่านั้น)'}
                      </span>
                    </div>
                  </div>
                );
              })()}

              {/* Score & Student Match Banner */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 rounded-2xl bg-cyan-50/60 border border-cyan-100 p-4">
                <div>
                  <span className="text-[11px] font-bold text-cyan-800 block mb-1">
                    ผู้เข้าสอบ (Student Identification)
                  </span>
                  {studentMode === 'classroom' && studentsInActiveRoom.length > 0 ? (
                    <select
                      value={selectedStudentForReview}
                      onChange={(e) => setSelectedStudentForReview(e.target.value)}
                      className="w-full rounded-xl border border-cyan-200 bg-white px-3 py-1.5 text-xs font-black text-slate-800 outline-none"
                    >
                      <option value="">-- เลือกนักเรียนเพื่อจับคู่คะแนน --</option>
                      {studentsInActiveRoom.map((s, idx) => (
                        <option key={s.id} value={s.id}>
                          เลขที่ {idx + 1} : {s.first_name} {s.last_name} ({s.student_code})
                        </option>
                      ))}
                    </select>
                  ) : (
                    <div className="text-xs font-black text-slate-900">
                      {activeReviewResult.studentName}
                    </div>
                  )}
                  {activeReviewResult.studentRollNumber !== null && (
                    <span className="text-[10px] text-slate-500 mt-1 block">
                      ตรวจจับเลขที่จากกระดาษได้: เลขที่ {activeReviewResult.studentRollNumber}
                    </span>
                  )}
                  {activeReviewResult.detectedOrientation !== undefined && (
                    <span className="inline-flex items-center gap-1 text-[10px] text-emerald-700 font-bold mt-0.5">
                      <RotateCw size={11} aria-hidden="true" />
                      มุมสแกน: {activeReviewResult.detectedOrientation === 0 ? '0° (แนวตั้งปกติ)' : activeReviewResult.detectedOrientation === 90 ? '90° (แนวนอน)' : activeReviewResult.detectedOrientation === 180 ? '180° (กลับหัว)' : '270° (ตะแคงซ้าย)'} • หมุนตรงอัตโนมัติ
                    </span>
                  )}
                </div>

                <div className="flex items-center justify-between sm:justify-end gap-4 sm:border-l sm:border-cyan-200 sm:pl-4">
                  {(() => {
                    const rawInfo = getRawExamScoreFromResult(activeReviewResult);
                    const primaryScore = showRawScore ? rawInfo.rawScore : activeReviewResult.totalScore;
                    const primaryMax = showRawScore ? rawInfo.rawMaxScore : activeReviewResult.maxScore;
                    return (
                      <div className="text-right">
                        <div className="flex items-center justify-end gap-2 mb-0.5">
                          <span className="text-[10px] font-bold text-slate-500 uppercase">
                            {showRawScore ? 'คะแนนดิบ (ไม่ลดทอน)' : 'คะแนนรวม'}
                          </span>
                          {isScaledExam && (
                            <div className="inline-flex rounded-full border border-cyan-200 bg-white p-0.5 text-[10px] font-black">
                              <button
                                type="button"
                                onClick={() => setScoreDisplayMode('scaled')}
                                className={`rounded-full px-2 py-0.5 transition ${
                                  !showRawScore ? 'bg-slate-900 text-white' : 'text-slate-600 hover:text-slate-900'
                                }`}
                              >
                                ลดทอน
                              </button>
                              <button
                                type="button"
                                onClick={() => setScoreDisplayMode('raw')}
                                className={`rounded-full px-2 py-0.5 transition ${
                                  showRawScore ? 'bg-cyan-700 text-white' : 'text-slate-600 hover:text-slate-900'
                                }`}
                              >
                                คะแนนดิบ
                              </button>
                            </div>
                          )}
                        </div>
                        <div className="text-3xl font-black text-slate-950 font-mono">
                          {primaryScore}
                          <span className="text-sm font-bold text-slate-400">/{primaryMax}</span>
                        </div>
                        {isScaledExam && (
                          <span className="mt-0.5 block text-[10px] font-bold text-emerald-700">
                            {showRawScore
                              ? `คะแนนลดทอนที่จะบันทึก ปพ.5: ${activeReviewResult.totalScore}/${activeReviewResult.maxScore}`
                              : `คะแนนดิบ: ${rawInfo.rawScore}/${rawInfo.rawMaxScore} (ถูก ${activeReviewResult.correctCount}/${activeReviewResult.answersDetail.length} ข้อ)`}
                          </span>
                        )}
                      </div>
                    );
                  })()}
                  <div className="rounded-xl bg-[#2f7d5b] px-3 py-2 text-center text-white">
                    <span className="block text-lg font-black font-mono leading-none">
                      {activeReviewResult.percentage}%
                    </span>
                    <span className="text-[9px] font-bold text-emerald-100">ร้อยละคะแนน</span>
                  </div>
                </div>
              </div>

              {/* Header Action: AI Vision Fallback + Annotated Visual Overlay Sheet */}
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2 flex-wrap">
                  <button
                    type="button"
                    disabled={isAiFallbackRunning || !(activeReviewResult.annotatedOverlayUrl || activeReviewResult.previewImageUrl)}
                    onClick={handleRunAiVisionFallback}
                    className="inline-flex items-center gap-1.5 rounded-xl border border-violet-300 bg-violet-50 px-3 py-1.5 text-xs font-black text-violet-900 hover:bg-violet-100 transition disabled:opacity-50"
                    title="ใช้ AI Vision (Gemini) อ่านวงกลมซ้ำในกรณีที่กระดาษยับหรือหมึกจางมาก"
                  >
                    <Wand2 size={13} className={isAiFallbackRunning ? 'animate-spin' : ''} />
                    {isAiFallbackRunning ? 'AI กำลังอ่านกระดาษ...' : 'ให้ AI Vision (Gemini) อ่านช่วยตรวจซ้ำ'}
                  </button>

                  {activeReviewResult.detectedExamSet && (
                    <span className="rounded-lg bg-indigo-50 border border-indigo-200 px-2.5 py-1 text-[11px] font-black text-indigo-800">
                      ตรวจตามเฉลยชุด {activeReviewResult.detectedExamSet}
                    </span>
                  )}

                  {activeReviewResult.perspectiveCorrected && (
                    <span className="rounded-lg bg-emerald-50 border border-emerald-200 px-2.5 py-1 text-[11px] font-black text-emerald-800">
                      {activeReviewResult.recoveredFourthCorner
                        ? 'กู้คืนมุมที่ 4 อัตโนมัติ + ปรับแก้เอียงแล้ว'
                        : 'ปรับแก้ภาพเอียง 4 มุมแล้ว'}
                    </span>
                  )}

                  {activeReviewResult.crumpleAlignedRows && activeReviewResult.crumpleAlignedRows > 0 ? (
                    <span className="rounded-lg bg-sky-50 border border-sky-200 px-2.5 py-1 text-[11px] font-black text-sky-800">
                      ปรับแก้รอยยับ/คลื่นกระดาษ {activeReviewResult.crumpleAlignedRows} ข้อ
                    </span>
                  ) : null}
                </div>

                {(activeReviewResult.annotatedOverlayUrl || activeReviewResult.previewImageUrl) && (
                  <button
                    type="button"
                    onClick={() => setIsZoomingOverlay((z) => !z)}
                    className="inline-flex items-center gap-1 rounded-xl border border-slate-200 bg-slate-50 px-2.5 py-1 text-[11px] font-bold text-slate-700 hover:bg-slate-100"
                  >
                    <Maximize2 size={12} />
                    {isZoomingOverlay ? 'ย่อภาพใบตรวจ' : 'ดูภาพใบตรวจขนาดใหญ่'}
                  </button>
                )}
              </div>

              {aiFallbackMessage && (
                <div className="flex items-center gap-2 rounded-xl border border-violet-200 bg-violet-50/70 px-3 py-2 text-xs font-bold text-violet-900">
                  <AlertCircle size={14} className="text-violet-600 shrink-0" />
                  <span>{aiFallbackMessage}</span>
                </div>
              )}

              {(activeReviewResult.annotatedOverlayUrl || activeReviewResult.previewImageUrl) && (
                <div className="rounded-2xl border border-slate-200 bg-slate-100 p-2.5">
                  <div className="mb-1.5 flex items-center justify-between text-[10px] font-bold text-slate-600">
                    <span>ภาพกระดาษที่ปรับแนวตรง + วงสีตรวจคำตอบ (เขียว=ถูก, แดง=ผิด, ประ=เฉลย, ฟ้า=รหัส)</span>
                  </div>
                  <div className={`overflow-auto rounded-xl border border-slate-200 bg-white ${isZoomingOverlay ? 'max-h-[460px]' : 'max-h-[210px]'}`}>
                    <img
                      src={activeReviewResult.annotatedOverlayUrl || activeReviewResult.previewImageUrl}
                      alt="Annotated OMR Sheet Overlay"
                      onClick={() => setIsZoomingOverlay((z) => !z)}
                      className={`cursor-zoom-in mx-auto ${isZoomingOverlay ? 'w-full' : 'h-48 object-contain'}`}
                    />
                  </div>
                </div>
              )}

              {/* Flags & Warnings if any */}
              {activeReviewResult.flags.length > 0 && (
                <div className="rounded-xl border border-amber-200 bg-amber-50 p-3 space-y-1">
                  <div className="flex items-center gap-1.5 text-xs font-black text-amber-900">
                    <AlertTriangle size={14} className="text-amber-600" />
                    ข้อควรระวังจากการสแกน:
                  </div>
                  <ul className="text-[11px] text-amber-800 list-disc list-inside space-y-0.5">
                    {activeReviewResult.flags.map((flag, fIdx) => (
                      <li key={fIdx}>{flag}</li>
                    ))}
                  </ul>
                </div>
              )}

              {/* Interactive Answers Grid */}
              <div>
                <h4 className="text-xs font-black uppercase tracking-wider text-slate-500 mb-2">
                  รายละเอียดคำตอบแต่ละข้อ (คลิกวงกลมเพื่อแก้ไขหากระบบอ่านผิด)
                </h4>

                <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5 max-h-[300px] overflow-y-auto pr-1">
                  {activeReviewResult.answersDetail.map((ans) => {
                    const isCorrect = ans.isCorrect;
                    const isBonus = Boolean(ans.isBonus);
                    const isFlagged = ans.flag === 'faint' || ans.flag === 'multiple';
                    const acceptedChoices =
                      ans.acceptedChoices && ans.acceptedChoices.length > 0
                        ? ans.acceptedChoices
                        : [ans.correctChoice];

                    return (
                      <div
                        key={ans.questionNumber}
                        className={`flex items-center justify-between rounded-xl p-2 border transition ${
                          isBonus
                            ? 'border-sky-200 bg-sky-50/60'
                            : isCorrect
                              ? 'border-emerald-200 bg-emerald-50/40'
                              : isFlagged
                                ? 'border-amber-300 bg-amber-50/60'
                                : 'border-rose-200 bg-rose-50/40'
                        }`}
                      >
                        <div className="flex items-center gap-1.5">
                          <span className="font-mono text-xs font-black text-slate-800">
                            {ans.questionNumber}.
                          </span>
                          {isBonus ? (
                            <span className="inline-flex items-center gap-0.5 text-[10px] font-black text-sky-700">
                              <Gift size={10} /> ฟรี
                            </span>
                          ) : isCorrect ? (
                            <span className="text-[10px] font-bold text-emerald-700">✓ ถูก</span>
                          ) : (
                            <span className="text-[10px] font-bold text-rose-600">
                              เฉลย{' '}
                              {acceptedChoices
                                .map((ak) => {
                                  const aIdx = CHOICE_KEYS_ABCD.indexOf(ak);
                                  return aIdx >= 0 ? getChoiceLabel(aIdx, config.choiceLabelType) : ak;
                                })
                                .join('/')}
                            </span>
                          )}
                        </div>

                        {/* Choice bubbles */}
                        <div className="flex gap-1">
                          {choiceKeys.map((cKey, cIdx) => {
                            const isSelected = ans.detectedChoice === cKey;
                            const isKey = acceptedChoices.includes(cKey);
                            const label = getChoiceLabel(cIdx, config.choiceLabelType);

                            return (
                              <button
                                key={cKey}
                                type="button"
                                onClick={() => handleOverrideChoiceInReview(ans.questionNumber, cKey)}
                                className={`flex h-6 w-6 items-center justify-center rounded-full text-[10px] font-black transition ${
                                  isSelected
                                    ? isBonus
                                      ? 'bg-sky-600 text-white shadow-2xs'
                                      : isKey
                                        ? 'bg-emerald-600 text-white shadow-2xs'
                                        : 'bg-rose-500 text-white shadow-2xs'
                                    : isKey && !isBonus
                                      ? 'border-2 border-emerald-400 bg-emerald-50 text-emerald-800'
                                      : 'border border-slate-200 bg-white text-slate-600 hover:border-slate-400'
                                }`}
                              >
                                {label}
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            </div>

            {/* Footer Actions */}
            {(() => {
              const linkedAssessment = assessments.find((a) => a.id === activeAssessmentId);
              return (
                <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-200 px-6 py-4 bg-slate-50">
                  <button
                    type="button"
                    onClick={() => setActiveReviewResult(null)}
                    className="rounded-xl border border-slate-300 bg-white px-4 py-2 text-xs font-black text-slate-700 hover:bg-slate-100"
                  >
                    ยกเลิก
                  </button>

                  <div className="flex flex-wrap items-center gap-3">
                    {!activeReviewResult.isSimulation && (
                      <span
                        className={`inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1 text-[11px] font-bold ${
                          activeAssessmentId
                            ? 'bg-emerald-50 text-emerald-800 border border-emerald-200'
                            : 'bg-amber-50 text-amber-800 border border-amber-200'
                        }`}
                      >
                        {activeAssessmentId
                          ? linkedAssessment
                            ? `จะบันทึกเข้าช่อง "${linkedAssessment.title}" อัตโนมัติ`
                            : 'เชื่อมช่องคะแนน ปพ.5 แล้ว'
                          : 'ข้อสอบอิสระ (ยังไม่ผูกช่องคะแนน ปพ.5)'}
                      </span>
                    )}

                    <button
                      type="button"
                      onClick={handleConfirmReview}
                      disabled={
                        (!activeReviewResult.isSimulation && !examReadiness.ready) ||
                        (Boolean(activeReviewResult.sheetIdentity?.hasIdentityMismatch) && !allowMismatchOverride)
                      }
                      title={
                        activeReviewResult.sheetIdentity?.hasIdentityMismatch && !allowMismatchOverride
                          ? activeReviewResult.sheetIdentity.mismatchReasons.join(' · ')
                          : !examReadiness.ready
                            ? examReadiness.issues.join(' · ')
                            : undefined
                      }
                      className="inline-flex items-center gap-2 rounded-xl bg-slate-950 px-6 py-2.5 text-xs font-black text-white hover:bg-slate-800 shadow-sm disabled:opacity-45"
                    >
                      <Check size={14} />
                      {activeReviewResult.isSimulation
                        ? 'เก็บผลตัวอย่าง (ไม่ลงสมุดคะแนน)'
                        : activeAssessmentId
                          ? 'ยืนยัน & บันทึกคะแนนลงสมุดคะแนน'
                          : 'ยืนยันผลตรวจ (เก็บในรายการ)'}
                    </button>
                  </div>
                </div>
              );
            })()}
          </div>
        </div>
      )}

      {/* Mode 3 Display-Only HUD Modal (แสดงผลเท่านั้น ไม่บันทึก) */}
      {activeDisplayHud && (
        <div className="fixed inset-0 z-[110] flex items-center justify-center bg-slate-950/70 backdrop-blur-xs p-4">
          <div className="relative w-full max-w-md rounded-3xl bg-white p-8 text-center shadow-2xl animate-in zoom-in-95 duration-200">
            <div className="mx-auto flex h-16 w-16 items-center justify-center rounded-2xl bg-emerald-100 text-emerald-600 mb-4">
              <CheckCircle2 size={36} />
            </div>

            <div className="inline-flex items-center gap-1.5 rounded-full bg-slate-100 px-3 py-1 text-xs font-black text-slate-700 mb-2">
              <Megaphone size={13} aria-hidden="true" />
              <span>โหมดแจ้งคะแนน (ไม่บันทึกลงระบบ)</span>
            </div>

            <h3 className="text-xl font-black text-slate-950">{activeDisplayHud.studentName}</h3>
            <p className="text-xs text-slate-500 mt-0.5">
              วิชา {config.subjectName || '-'} ({config.totalQuestions} ข้อ)
            </p>

            {(() => {
              const rawInfo = getRawExamScoreFromResult(activeDisplayHud);
              const primaryScore = showRawScore ? rawInfo.rawScore : activeDisplayHud.totalScore;
              const primaryMax = showRawScore ? rawInfo.rawMaxScore : activeDisplayHud.maxScore;
              return (
                <div className="my-6 rounded-2xl bg-slate-50 border border-slate-200 p-5">
                  <div className="flex items-center justify-center gap-2 mb-1">
                    <span className="text-xs font-bold text-slate-500 uppercase">
                      {showRawScore ? 'คะแนนดิบที่ได้' : 'คะแนนที่ได้'}
                    </span>
                    {isScaledExam && (
                      <div className="inline-flex rounded-full border border-slate-200 bg-white p-0.5 text-[10px] font-black">
                        <button
                          type="button"
                          onClick={() => setScoreDisplayMode('scaled')}
                          className={`rounded-full px-2 py-0.5 transition ${
                            !showRawScore ? 'bg-slate-900 text-white' : 'text-slate-600'
                          }`}
                        >
                          ลดทอน
                        </button>
                        <button
                          type="button"
                          onClick={() => setScoreDisplayMode('raw')}
                          className={`rounded-full px-2 py-0.5 transition ${
                            showRawScore ? 'bg-cyan-700 text-white' : 'text-slate-600'
                          }`}
                        >
                          คะแนนดิบ
                        </button>
                      </div>
                    )}
                  </div>
                  <div className="mt-1 text-5xl font-black text-slate-900 font-mono tracking-tight">
                    {primaryScore}
                    <span className="text-xl font-bold text-slate-400">/{primaryMax}</span>
                  </div>
                  {isScaledExam && (
                    <div className="mt-1 text-xs font-bold text-slate-600">
                      {showRawScore
                        ? `คะแนนลดทอน: ${activeDisplayHud.totalScore}/${activeDisplayHud.maxScore}`
                        : `คะแนนดิบ: ${rawInfo.rawScore}/${rawInfo.rawMaxScore}`}
                    </div>
                  )}
                  <div className="mt-2 text-sm font-black text-emerald-600">
                    คิดเป็น {activeDisplayHud.percentage}% •{' '}
                    {activeDisplayHud.percentage >= 50 ? 'ผ่านเกณฑ์ยอดเยี่ยม' : 'ควรพัฒนาเพิ่มเติม'}
                  </div>
                </div>
              );
            })()}

            <div className="grid grid-cols-2 gap-3 text-xs">
              <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-2 text-emerald-900">
                <span className="font-bold">ตอบถูก:</span> {activeDisplayHud.correctCount} ข้อ
              </div>
              <div className="rounded-xl border border-rose-200 bg-rose-50 p-2 text-rose-900">
                <span className="font-bold">ตอบผิด:</span> {activeDisplayHud.incorrectCount} ข้อ
              </div>
            </div>

            <div className="mt-6">
              <button
                type="button"
                onClick={() => setActiveDisplayHud(null)}
                className="w-full rounded-xl bg-slate-950 py-3 text-xs font-black text-white hover:bg-slate-800 transition"
              >
                รับทราบ / ตรวจใบถัดไป
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Modal: Quick Exam Picker for Mobile & Cross-Device Grading */}
      {showExamPickerModal && (
        <div className="fixed inset-0 z-[110] flex items-center justify-center bg-slate-950/70 p-4 backdrop-blur-xs animate-in fade-in duration-200">
          <div className="flex max-h-[90vh] w-full max-w-xl flex-col rounded-3xl bg-white shadow-2xl overflow-hidden animate-in zoom-in-95 duration-200">
            {/* Header */}
            <div className="flex items-center justify-between border-b border-slate-100 bg-slate-50/80 px-6 py-4">
              <div className="flex items-center gap-3">
                <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-cyan-600 text-white shadow-2xs">
                  <FolderArchive size={20} />
                </div>
                <div>
                  <h3 className="text-base font-black text-slate-900">
                    เลือกชุดข้อสอบที่จะตรวจ
                  </h3>
                  <p className="text-xs font-medium text-slate-500">
                    ดึงจากคลังข้อสอบของโรงเรียน • เลือกปุ๊บ สแกนตรวจบนมือถือได้ทันที
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setShowExamPickerModal(false)}
                className="rounded-xl p-2 text-slate-400 hover:bg-slate-200/60 hover:text-slate-700 transition"
              >
                <X size={18} />
              </button>
            </div>

            {/* Search Bar */}
            <div className="border-b border-slate-100 bg-white px-6 py-3">
              <div className="relative">
                <Search size={15} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400" />
                <input
                  type="text"
                  value={pickerSearch}
                  onChange={(e) => setPickerSearch(e.target.value)}
                  placeholder="ค้นหาชื่อชุดข้อสอบ หรือชื่อวิชา..."
                  className="w-full rounded-xl border border-slate-200 bg-slate-50 pl-9 pr-4 py-2 text-xs font-bold text-slate-800 placeholder-slate-400 focus:border-cyan-500 focus:bg-white focus:outline-hidden"
                />
              </div>
            </div>

            {/* Exam List */}
            <div className="flex-1 overflow-y-auto p-6 space-y-2.5 max-h-[60vh]">
              {savedTemplates
                .filter((t) => {
                  if (!pickerSearch.trim()) return true;
                  const query = pickerSearch.toLowerCase();
                  return (
                    t.title.toLowerCase().includes(query) ||
                    t.subjectName.toLowerCase().includes(query)
                  );
                })
                .map((template) => {
                  const isCurrent =
                    template.title === config.title &&
                    template.totalQuestions === config.totalQuestions &&
                    template.subjectName === config.subjectName;

                  return (
                    <div
                      key={template.id}
                      onClick={() => {
                        if (onSelectExamTemplate) {
                          onSelectExamTemplate(template);
                        }
                        setShowExamPickerModal(false);
                      }}
                      className={`group flex items-center justify-between rounded-2xl border p-4 text-left transition cursor-pointer ${
                        isCurrent
                          ? 'border-cyan-500 bg-cyan-50/60 shadow-xs ring-2 ring-cyan-400/30'
                          : 'border-slate-200 bg-white hover:border-cyan-300 hover:bg-slate-50/80 hover:shadow-sm'
                      }`}
                    >
                      <div className="flex items-start gap-3">
                        <div
                          className={`mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-xl text-xs font-black shadow-2xs ${
                            isCurrent
                              ? 'bg-cyan-600 text-white'
                              : 'bg-slate-100 text-slate-700 group-hover:bg-cyan-100 group-hover:text-cyan-800'
                          }`}
                        >
                          {isCurrent ? <Check size={18} /> : <FileText size={16} />}
                        </div>

                        <div>
                          <div className="flex items-center gap-2 flex-wrap mb-1">
                            <span className="text-[10px] font-black uppercase text-cyan-800 bg-cyan-100/70 px-2 py-0.5 rounded-md">
                              {template.subjectName}
                            </span>
                            <span className="text-[10px] font-bold text-slate-600 bg-slate-100 px-2 py-0.5 rounded-md">
                              ชุด {template.examSet || '01'}
                            </span>
                            <span className="text-[10px] font-bold text-slate-500">
                              {template.totalQuestions} ข้อ • รวม {template.totalScore} คะแนน
                            </span>
                          </div>

                          <h4 className="text-sm font-black text-slate-900 group-hover:text-cyan-900">
                            {template.title}
                          </h4>

                          <p className="text-[11px] font-medium text-slate-500 mt-0.5">
                            {template.teacherName ? `ครูผู้สร้าง: ${template.teacherName}` : 'ครูประจำวิชา'} • บันทึกล่าสุด:{' '}
                            {new Date(template.savedAt).toLocaleDateString('th-TH', {
                              day: 'numeric',
                              month: 'short',
                              year: '2-digit',
                            })}
                          </p>
                        </div>
                      </div>

                      <div className="shrink-0 ml-3">
                        <span
                          className={`inline-flex items-center gap-1 rounded-xl px-3 py-1.5 text-xs font-black transition ${
                            isCurrent
                              ? 'bg-cyan-600 text-white shadow-2xs'
                              : 'bg-slate-100 text-slate-700 group-hover:bg-cyan-600 group-hover:text-white'
                          }`}
                        >
                          {isCurrent ? 'กำลังใช้งาน' : 'เลือกตรวจชุดนี้ ➔'}
                        </span>
                      </div>
                    </div>
                  );
                })}

              {savedTemplates.length === 0 && (
                <div className="py-12 text-center text-slate-400">
                  <FolderArchive size={36} className="mx-auto mb-2 text-slate-300" />
                  <p className="text-xs font-bold text-slate-600">ยังไม่มีชุดข้อสอบที่บันทึกไว้ในคลัง</p>
                  <p className="text-[11px] text-slate-400 mt-1">
                    ออกแบบและกด "บันทึกลงคลังข้อสอบ" บนเครื่องคอมพิวเตอร์ เพื่อให้ชุดข้อสอบมาปรากฏบนมือถือนี้
                  </p>
                </div>
              )}
            </div>

            {/* Footer with Cloud Refresh */}
            <div className="flex items-center justify-between border-t border-slate-100 bg-slate-50/80 px-6 py-3">
              <span className="inline-flex items-center gap-1.5 text-[11px] font-bold text-slate-500">
                <Cloud size={13} className="text-[#2F7D5B]" aria-hidden="true" />
                <span>ซิงค์ข้อมูลกับคลาวด์ ClassCare 360</span>
              </span>
              {onRefreshCloud && (
                <button
                  type="button"
                  onClick={onRefreshCloud}
                  disabled={isSyncingCloud}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs font-black text-slate-700 hover:bg-slate-100 transition shadow-2xs disabled:opacity-60"
                >
                  <RefreshCw size={12} className={isSyncingCloud ? 'animate-spin' : ''} />
                  {isSyncingCloud ? 'กำลังซิงค์...' : 'รีเฟรชดึงชุดข้อสอบใหม่'}
                </button>
              )}
            </div>
          </div>
        </div>
      )}
      {/* Fullscreen Native Camera Scanner Overlay (Portal above shell & mobile bottom nav) */}
      {typeof document !== 'undefined' &&
      scanMethod === 'camera' &&
      isCameraStarted &&
      isCameraFullscreen
        ? createPortal(
            <div className="fixed inset-0 z-[90] flex h-[100dvh] w-screen flex-col overflow-hidden bg-black text-white select-none">
              {/* Full-bleed Camera Layer */}
              <div className="absolute inset-0">
                {!cameraError ? (
                  <>
                    <video
                      ref={videoRef}
                      playsInline
                      muted
                      autoPlay
                      className="h-full w-full object-cover"
                    />
                    <canvas
                      ref={overlayCanvasRef}
                      className="pointer-events-none absolute inset-0 h-full w-full"
                    />
                  </>
                ) : null}
                <div
                  aria-hidden="true"
                  className="pointer-events-none absolute inset-x-0 top-0 h-32 bg-gradient-to-b from-black/75 via-black/30 to-transparent"
                />
                <div
                  aria-hidden="true"
                  className="pointer-events-none absolute inset-x-0 bottom-0 h-44 bg-gradient-to-t from-black/85 via-black/45 to-transparent"
                />
              </div>

              {/* Top Safe-Area Header */}
              <div
                className="relative z-10 flex items-center justify-between gap-2 px-4 pb-2"
                style={{ paddingTop: 'max(0.75rem, env(safe-area-inset-top))' }}
              >
                <div className="flex min-w-0 items-center gap-2.5">
                  <button
                    type="button"
                    onClick={handleStopCamera}
                    aria-label="ปิดกล้องและออกจากโหมดเต็มจอ"
                    className="grid h-10 w-10 shrink-0 place-items-center rounded-full bg-black/55 text-white backdrop-blur-xs ring-1 ring-white/20 hover:bg-black/75"
                  >
                    <X size={18} />
                  </button>
                  <div className="min-w-0">
                    <p className="truncate text-xs font-black text-white">
                      ห้อง {activeClassroomName} · {config.title || 'แบบทดสอบ'}
                    </p>
                    <p className="truncate text-[11px] font-semibold text-emerald-300">
                      ตรวจแล้ว {sessionResults.length}
                      {studentsInActiveRoom.length > 0 ? `/${studentsInActiveRoom.length}` : ''} แผ่น
                    </p>
                  </div>
                </div>

                <div className="flex shrink-0 items-center gap-1.5">
                  {torchSupported ? (
                    <button
                      type="button"
                      onClick={() => void toggleTorch()}
                      aria-label={torchEnabled ? 'ปิดไฟฉาย' : 'เปิดไฟฉาย'}
                      className={`grid h-10 w-10 place-items-center rounded-full backdrop-blur-xs ring-1 transition ${
                        torchEnabled
                          ? 'bg-amber-400 text-slate-950 ring-amber-200'
                          : 'bg-black/55 text-white ring-white/20 hover:bg-black/75'
                      }`}
                    >
                      <Flashlight size={17} />
                    </button>
                  ) : null}
                  <button
                    type="button"
                    onClick={() => setSoundEnabled((s) => !s)}
                    aria-label={soundEnabled ? 'ปิดเสียงเตือน' : 'เปิดเสียงเตือน'}
                    className="grid h-10 w-10 place-items-center rounded-full bg-black/55 text-white backdrop-blur-xs ring-1 ring-white/20 hover:bg-black/75"
                  >
                    {soundEnabled ? <Volume2 size={17} /> : <VolumeX size={17} />}
                  </button>
                  <button
                    type="button"
                    onClick={() => setIsCameraFullscreen(false)}
                    aria-label="ย่อกลับเข้ากรอบ"
                    title="ย่อกลับเข้ากรอบ"
                    className="grid h-10 w-10 place-items-center rounded-full bg-black/55 text-white backdrop-blur-xs ring-1 ring-white/20 hover:bg-black/75"
                  >
                    <Minimize2 size={17} />
                  </button>
                </div>
              </div>

              {/* Instant Auto-Save Feedback Toast inside Fullscreen */}
              {instantSuccessBanner ? (
                <div className="relative z-10 mx-4 mt-1 flex items-center justify-between gap-2 rounded-2xl bg-emerald-500/95 px-3.5 py-2.5 text-xs font-bold text-white shadow-lg backdrop-blur-xs">
                  <div className="flex items-center gap-2 min-w-0">
                    <CheckCircle2 size={16} className="shrink-0" />
                    <span className="truncate">{instantSuccessBanner}</span>
                  </div>
                  <button
                    type="button"
                    onClick={() => setInstantSuccessBanner(null)}
                    aria-label="ปิดการแจ้งเตือน"
                    className="rounded-lg p-0.5 hover:bg-emerald-600"
                  >
                    <X size={14} />
                  </button>
                </div>
              ) : null}

              {/* Center Unobstructed Aim Frame or Error Card */}
              {cameraError ? (
                <div className="relative z-10 flex flex-1 items-center justify-center px-6">
                  <div className="w-full max-w-sm rounded-3xl border border-rose-500/40 bg-slate-950/90 p-6 text-center text-rose-200 backdrop-blur-xs">
                    <AlertTriangle className="mx-auto mb-2 text-rose-400" size={36} />
                    <p className="text-xs font-bold">{cameraError}</p>
                    <div className="mt-4 flex items-center justify-center gap-2">
                      <button
                        type="button"
                        onClick={startCamera}
                        className="inline-flex items-center gap-1.5 rounded-full bg-white px-4 py-2 text-xs font-black text-slate-900"
                      >
                        <RefreshCw size={13} />
                        ลองใหม่อีกครั้ง
                      </button>
                      <button
                        type="button"
                        onClick={handleStopCamera}
                        className="inline-flex items-center gap-1.5 rounded-full bg-slate-800 px-4 py-2 text-xs font-bold text-slate-200"
                      >
                        ปิดกล้อง
                      </button>
                    </div>
                  </div>
                </div>
              ) : (
                <div className="pointer-events-none relative z-10 flex flex-1 flex-col items-center justify-center px-5 py-2">
                  <div
                    className={`inline-flex items-center gap-1.5 rounded-full bg-black/65 px-3.5 py-1 text-[11px] font-bold backdrop-blur-xs border ${
                      liveQuadDetected
                        ? 'border-emerald-400/60 text-emerald-300'
                        : 'border-amber-300/40 text-amber-200'
                    }`}
                  >
                    <span
                      className={`h-2 w-2 rounded-full ${
                        liveQuadDetected ? 'bg-emerald-400 animate-ping' : 'bg-amber-400 animate-pulse'
                      }`}
                    />
                    <span>
                      {liveQuadDetected
                        ? liveStableTicks >= 2 && autoCaptureEnabled
                          ? 'ล็อก 4 มุมนิ่งแล้ว กำลังสแกน...'
                          : 'จับ 4 มุมกระดาษได้แล้ว!'
                        : `กำลังหา 4 มุมกระดาษ · ${scanOrientation === 'auto' ? '360° ออโต้' : `${scanOrientation}°`}`}
                    </span>
                  </div>

                  {/* Clean Open Framing Guide */}
                  <div
                    className={`relative mt-2.5 flex w-full max-w-[460px] flex-1 max-h-[64dvh] flex-col justify-between rounded-3xl border transition-colors ${
                      liveQuadDetected ? 'border-emerald-400/75' : 'border-white/30'
                    }`}
                  >
                    <div className="flex justify-between p-2.5">
                      <div
                        className={`h-8 w-8 rounded-tl-xl border-t-4 border-l-4 ${
                          liveQuadDetected ? 'border-emerald-400' : 'border-white/85'
                        }`}
                      />
                      <div
                        className={`h-8 w-8 rounded-tr-xl border-t-4 border-r-4 ${
                          liveQuadDetected ? 'border-emerald-400' : 'border-white/85'
                        }`}
                      />
                    </div>
                    <div className="flex justify-between p-2.5">
                      <div
                        className={`h-8 w-8 rounded-bl-xl border-b-4 border-l-4 ${
                          liveQuadDetected ? 'border-emerald-400' : 'border-white/85'
                        }`}
                      />
                      <div
                        className={`h-8 w-8 rounded-br-xl border-b-4 border-r-4 ${
                          liveQuadDetected ? 'border-emerald-400' : 'border-white/85'
                        }`}
                      />
                    </div>
                  </div>
                </div>
              )}

              {/* Bottom Native Camera Dock */}
              <div
                className="relative z-10 px-4 pt-2 space-y-3"
                style={{ paddingBottom: 'max(1.25rem, env(safe-area-inset-bottom))' }}
              >
                {/* Row 1: Quick Chips */}
                <div className="flex flex-wrap items-center justify-center gap-2">
                  <button
                    type="button"
                    onClick={() => setAutoCaptureEnabled((v) => !v)}
                    className={`rounded-full border px-3 py-1 text-[11px] font-extrabold backdrop-blur-xs transition ${
                      autoCaptureEnabled
                        ? 'border-emerald-300 bg-emerald-500/90 text-white'
                        : 'border-white/25 bg-black/55 text-slate-200'
                    }`}
                  >
                    {autoCaptureEnabled ? 'ถ่ายอัตโนมัติ: เปิด' : 'ถ่ายอัตโนมัติ: ปิด'}
                  </button>
                  <button
                    type="button"
                    onClick={cycleScanOrientation}
                    className="inline-flex items-center gap-1 rounded-full border border-white/25 bg-black/55 px-3 py-1 text-[11px] font-bold text-white backdrop-blur-xs hover:bg-black/75"
                  >
                    <Compass size={12} className="text-emerald-300" />
                    <span>
                      มุม: {scanOrientation === 'auto' ? '360° ออโต้' : `${scanOrientation}°`}
                    </span>
                  </button>
                  <span className="rounded-full border border-white/20 bg-black/50 px-3 py-1 text-[11px] font-semibold text-slate-200 backdrop-blur-xs">
                    {recordingMode === 'verify_first'
                      ? 'ตรวจทานก่อน'
                      : recordingMode === 'instant_auto'
                        ? 'บันทึกอัตโนมัติ'
                        : 'ดูผลสด'}
                  </span>
                </div>

                {/* Row 2: 3-Column Shutter Bar */}
                <div className="mx-auto grid max-w-sm grid-cols-3 items-center justify-items-center">
                  <button
                    type="button"
                    onClick={toggleCameraFacing}
                    aria-label="สลับกล้องหน้า/หลัง"
                    className="grid h-12 w-12 place-items-center rounded-full bg-black/60 text-white backdrop-blur-xs ring-1 ring-white/25 active:scale-95"
                  >
                    <RefreshCw size={20} />
                  </button>

                  <button
                    type="button"
                    onClick={captureAndScanCurrentFrame}
                    disabled={isProcessing || Boolean(cameraError)}
                    aria-label="ตรวจคะแนนแผ่นนี้"
                    className="grid h-[72px] w-[72px] place-items-center rounded-full bg-white p-1.5 shadow-xl active:scale-95 transition disabled:opacity-50"
                  >
                    <span className="grid h-full w-full place-items-center rounded-full bg-emerald-500 text-white">
                      {isProcessing ? (
                        <RefreshCw size={26} className="animate-spin" />
                      ) : (
                        <Camera size={26} />
                      )}
                    </span>
                  </button>

                  <button
                    type="button"
                    onClick={handleStopCamera}
                    aria-label="ดูรายการที่ตรวจแล้ว"
                    className="inline-flex h-12 items-center gap-1.5 rounded-full bg-black/60 px-3.5 text-xs font-extrabold text-white backdrop-blur-xs ring-1 ring-white/25 active:scale-95"
                  >
                    <FileCheck size={16} className="text-emerald-300" />
                    <span className="font-mono">{sessionResults.length}</span>
                  </button>
                </div>
              </div>
            </div>,
            document.body,
          )
        : null}
    </div>
  );
}
