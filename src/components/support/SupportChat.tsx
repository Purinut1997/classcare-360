import {
  type FormEvent,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import {
  Award,
  BarChart3,
  Bot,
  CalendarDays,
  Check,
  ChevronDown,
  ClipboardList,
  Copy,
  Crown,
  ExternalLink,
  FileText,
  History,
  Key,
  LifeBuoy,
  Lightbulb,
  Lock,
  Maximize2,
  MessageCircle,
  Minimize2,
  Palette,
  Plus,
  RefreshCw,
  School,
  Send,
  Settings,
  ShieldCheck,
  Sliders,
  Sparkles,
  Trash2,
  User,
  UserRoundCheck,
  X,
  Zap,
} from "lucide-react";
import { useNavigate } from "react-router-dom";
import {
  CuteCareyAvatar,
  MASCOT_OPTIONS,
  type MascotAvatarType,
} from "./CuteCareyAvatar";

import { supabase, isSupabaseReady } from "../../lib/supabaseClient";
import type { AppSessionContext } from "../../types/core";
import {
  ALL_PROMPT_CATEGORIES,
  getContextPrompts,
} from "../../lib/aiPrompts";
import {
  AVAILABLE_GEMINI_MODELS,
  MANUAL_GEMINI_MODELS,
  callGeminiApi,
  getSmartFallbackResponse,
  parseAssistantResponse,
  sanitizeAssistantText,
  testGeminiApiKey,
  type AssistantAction,
  type ChatMessage,
  type GeminiModelId,
} from "../../lib/geminiClient";
import { roleLabels } from "../../lib/roles";
import { formatThaiDate, getBangkokDate } from "../../lib/date";
import {
  isActionAllowedByScope,
  resolveAiAssistantScope,
  type AiAssistantScope,
} from "../../lib/aiAssistantScope";
import { buildTargetedQueryContext } from "../../lib/aiDataQueryEngine";
import {
  deletePersonalAiConfig,
  deleteWorkspaceAiConfig,
  getEffectiveAiConfig,
  isUserVip,
  savePersonalAiConfig,
  saveWorkspaceAiConfig,
  type EffectiveAiConfig,
} from "../../lib/aiSettings";
import { usePlanAccessPolicies } from "../../lib/planAccessPolicy";
import {
  fetchLiveSchoolContextBundle,
  invalidateSchoolContextCache,
  type LiveSchoolContextBundle,
} from "../../lib/schoolContextService";
import { getThaiPublicHolidays, resolveCalendarYear } from "../../lib/thaiHolidays";

type AiChatThread = {
  id: string;
  title: string;
  updatedAt: string;
  messages: ChatMessage[];
};

const MAX_SAVED_AI_THREADS = 8;

function getAiThreadsStorageKey(session: AppSessionContext): string {
  return `classcare_ai_threads_v2:${session.workspace?.id || "global"}:${session.profile.id}`;
}

function createWelcomeMessage(
  activeLabel: string,
  politeEnding: "female" | "male" | "neutral",
  scope: AiAssistantScope,
): ChatMessage {
  const suffix = politeEnding === "male" ? " ครับ" : politeEnding === "female" ? " ค่ะ" : "";
  return {
    id: `welcome-${Date.now()}`,
    role: "assistant",
    content: `สวัสดี${suffix} ยินดีต้อนรับสู่ผู้ช่วยอัจฉริยะ ClassCare AI (${scope.personaTitle})\n\nขณะนี้ท่านกำลังใช้งานหน้า "${activeLabel}" สามารถเลือกคำสั่งลัดด้านล่าง หรือสอบถามสรุปงานวันนี้ ข้อมูลรายบุคคล ผลสอบออนไลน์ ใบลาเรียน และการร่างข้อความภายในขอบเขตสิทธิ์ของบัญชีนี้ได้ทันที${suffix}`,
    timestamp: new Date().toLocaleTimeString("th-TH", {
      hour: "2-digit",
      minute: "2-digit",
    }),
  };
}

function loadAiThreads(
  storageKey: string,
  fallbackWelcome: ChatMessage,
): AiChatThread[] {
  try {
    const raw = window.localStorage.getItem(storageKey);
    if (raw) {
      const parsed = JSON.parse(raw) as AiChatThread[];
      if (Array.isArray(parsed) && parsed.length > 0) {
        return parsed.slice(0, MAX_SAVED_AI_THREADS);
      }
    }
  } catch {
    // Ignore storage errors
  }
  return [
    {
      id: `thread-${Date.now()}`,
      title: "บทสนทนาใหม่",
      updatedAt: new Date().toISOString(),
      messages: [fallbackWelcome],
    },
  ];
}

type Ticket = {
  id: string;
  ticket_code: string;
  subject: string;
  status: string;
  priority: string;
  last_message_at: string;
  requester_last_read_at: string | null;
};

type Message = {
  id: string;
  body: string;
  sender_role: string;
  created_at: string;
};

const statusLabel: Record<string, string> = {
  open: "รับเรื่องแล้ว",
  in_progress: "กำลังดูแล",
  waiting_user: "รอข้อมูลจากคุณ",
  resolved: "แก้ไขแล้ว",
  closed: "ปิดเรื่อง",
};

const categories = [
  ["other", "ใช้งานทั่วไป"],
  ["account", "บัญชี/สิทธิ์"],
  ["data", "ข้อมูล"],
  ["attendance", "เช็กชื่อ"],
  ["reports", "รายงาน"],
  ["billing", "แพ็กเกจ"],
  ["feature", "เสนอฟีเจอร์"],
  ["security", "ความปลอดภัย"],
] as const;

export function SupportChat({
  activeLabel,
  activeView,
  session,
}: {
  activeLabel: string;
  activeView: string;
  session: AppSessionContext;
}) {
  const navigate = useNavigate();
  usePlanAccessPolicies();
  const isVip = isUserVip(session);
  const assistantScope = useMemo(() => resolveAiAssistantScope(session), [session]);
  const threadsStorageKey = useMemo(() => getAiThreadsStorageKey(session), [session]);

  // Widget Open State
  const [open, setOpen] = useState(false);
  const [isExpanded, setIsExpanded] = useState(false);
  const [isHistoryOpen, setIsHistoryOpen] = useState(false);
  // Main Tab: 'ai' (ถามน้องแคร์) | 'ticket' (แจ้งปัญหาถึงผู้ดูแล)
  const [activeTab, setActiveTab] = useState<"ai" | "ticket">("ai");

  // -------------------------------------------------------------
  // AI Chat Assistant State
  // -------------------------------------------------------------
  const [aiConfig, setAiConfig] = useState<EffectiveAiConfig | null>(null);
  const [politeEnding, setPoliteEnding] = useState<"female" | "male" | "neutral">(() => {
    try {
      const saved = window.localStorage.getItem("classcare_ai_polite_ending") as "female" | "male" | "neutral";
      if (saved && ["female", "male", "neutral"].includes(saved)) {
        return saved;
      }
    } catch {
      // Ignore storage errors
    }
    return "female";
  });
  const [aiThreads, setAiThreads] = useState<AiChatThread[]>(() => {
    const welcome = createWelcomeMessage(activeLabel, "female", resolveAiAssistantScope(session));
    return loadAiThreads(getAiThreadsStorageKey(session), welcome);
  });
  const [activeThreadId, setActiveThreadId] = useState<string>(() => aiThreads[0]?.id || "");
  const [aiMessages, setAiMessages] = useState<ChatMessage[]>(() => aiThreads[0]?.messages || []);
  const [executedActionKeys, setExecutedActionKeys] = useState<Record<string, boolean>>({});
  const [retryPromptByMsgId, setRetryPromptByMsgId] = useState<Record<string, string>>({});
  const [contextRefreshedNotice, setContextRefreshedNotice] = useState(false);
  const [aiInput, setAiInput] = useState("");
  const [isAiLoading, setIsAiLoading] = useState(false);
  const [loadingPhaseText, setLoadingPhaseText] = useState("กำลังเตรียมข้อมูลตามสิทธิ์...");
  const [streamingText, setStreamingText] = useState<string | null>(null);
  const [isSettingsOpen, setIsSettingsOpen] = useState(false);
  const [isPromptLibraryOpen, setIsPromptLibraryOpen] = useState(false);
  const [copiedIndex, setCopiedIndex] = useState<number | null>(null);

  // Settings Modal form state
  const [customKeyInput, setCustomKeyInput] = useState("");
  const [selectedModel, setSelectedModel] =
    useState<GeminiModelId>("auto");
  const [keyScope, setKeyScope] = useState<"workspace" | "personal">(
    "workspace"
  );
  const [testResult, setTestResult] = useState<{
    success: boolean;
    message: string;
  } | null>(null);
  const [isTesting, setIsTesting] = useState(false);

  // Quick Switcher dropdown state & manual fallback toggle
  const [isModelSelectorOpen, setIsModelSelectorOpen] = useState(false);
  const [allowFallback, setAllowFallback] = useState<boolean>(() => {
    return window.localStorage.getItem("classcare_ai_allow_fallback") !== "false";
  });

  // Mascot Avatar state (saved in localStorage)
  const [mascotType, setMascotType] = useState<MascotAvatarType>(() => {
    try {
      const saved = window.localStorage.getItem("classcare_ai_mascot_avatar") as MascotAvatarType;
      if (saved && ["bear", "cat", "bunny", "girl", "shiba"].includes(saved)) {
        return saved;
      }
    } catch {
      // Ignore storage errors
    }
    return "bear";
  });

  const handleSelectMascot = (type: MascotAvatarType) => {
    setMascotType(type);
    try {
      window.localStorage.setItem("classcare_ai_mascot_avatar", type);
    } catch {
      // Ignore storage errors
    }
  };

  const currentMascot = useMemo(
    () => MASCOT_OPTIONS.find((m) => m.id === mascotType) || MASCOT_OPTIONS[0],
    [mascotType]
  );

  const handleSelectPoliteEnding = (ending: "female" | "male" | "neutral") => {
    setPoliteEnding(ending);
    try {
      window.localStorage.setItem("classcare_ai_polite_ending", ending);
    } catch {
      // Ignore storage errors
    }
  };

  // Reload isolated threads cleanly when switching user or workspace
  useEffect(() => {
    const loaded = loadAiThreads(
      threadsStorageKey,
      createWelcomeMessage(activeLabel, politeEnding, assistantScope),
    );
    setAiThreads(loaded);
    setActiveThreadId(loaded[0].id);
    setAiMessages(loaded[0].messages);
    setExecutedActionKeys({});
  }, [threadsStorageKey]); // eslint-disable-line react-hooks/exhaustive-deps

  const messagesEndRef = useRef<HTMLDivElement>(null);

  // Listen for external trigger events (e.g. from Center button in MobileNav)
  useEffect(() => {
    const handleToggle = () => setOpen((prev) => !prev);
    const handleOpen = () => setOpen(true);
    const handleClose = () => setOpen(false);

    window.addEventListener("classcare:toggle-ai-chat", handleToggle);
    window.addEventListener("classcare:open-ai-chat", handleOpen);
    window.addEventListener("classcare:close-ai-chat", handleClose);

    return () => {
      window.removeEventListener("classcare:toggle-ai-chat", handleToggle);
      window.removeEventListener("classcare:open-ai-chat", handleOpen);
      window.removeEventListener("classcare:close-ai-chat", handleClose);
    };
  }, []);

  useEffect(() => {
    window.dispatchEvent(
      new CustomEvent("classcare:ai-chat-state-changed", {
        detail: { isOpen: open },
      })
    );
  }, [open]);

  // Context-aware + role-scoped prompt chips
  const dynamicChips = useMemo(
    () => getContextPrompts(activeView, session.profile.role),
    [activeView, session.profile.role]
  );

  const visiblePromptCategories = useMemo(() => {
    if (assistantScope.isPortalUser) {
      return ALL_PROMPT_CATEGORIES.filter((c) => c.id === "troubleshooting");
    }
    if (assistantScope.role === "viewer") {
      return ALL_PROMPT_CATEGORIES.map((cat) =>
        cat.id === "live_work_summary"
          ? { ...cat, prompts: cat.prompts.filter((p) => p.id !== "lw-1") }
          : cat,
      );
    }
    return ALL_PROMPT_CATEGORIES;
  }, [assistantScope]);

  // Load AI configuration
  const loadAiConfig = useCallback(async () => {
    const config = await getEffectiveAiConfig(session);
    setAiConfig(config);
    setSelectedModel(config.model);

    if (!config.isVip) {
      setCustomKeyInput("");
      return;
    }

    const pKey = session?.profile?.id
      ? localStorage.getItem(`classcare_personal_ai_key_${session.profile.id}`) || ""
      : "";
    const wKey = session?.workspace?.id
      ? localStorage.getItem(`classcare_workspace_ai_key_${session.workspace.id}`) || ""
      : "";

    if (config.source === "personal") {
      setKeyScope("personal");
      setCustomKeyInput(pKey || config.apiKey || "");
    } else {
      setKeyScope("workspace");
      setCustomKeyInput(wKey || config.apiKey || "");
    }
  }, [session]);

  const handleSelectScope = (scope: "workspace" | "personal") => {
    setKeyScope(scope);
    if (scope === "workspace") {
      const wKey = session?.workspace?.id
        ? localStorage.getItem(`classcare_workspace_ai_key_${session.workspace.id}`) || ""
        : "";
      setCustomKeyInput(wKey);
    } else {
      const pKey = session?.profile?.id
        ? localStorage.getItem(`classcare_personal_ai_key_${session.profile.id}`) || ""
        : "";
      setCustomKeyInput(pKey);
    }
    setTestResult(null);
  };

  useEffect(() => {
    window.localStorage.setItem("classcare_ai_allow_fallback", allowFallback ? "true" : "false");
  }, [allowFallback]);

  const handleQuickSwitchModel = async (newModel: GeminiModelId) => {
    setSelectedModel(newModel);
    setIsModelSelectorOpen(false);
    if (aiConfig?.apiKey) {
      if (keyScope === "workspace") {
        await saveWorkspaceAiConfig(session, aiConfig.apiKey, newModel);
      } else {
        await savePersonalAiConfig(session, aiConfig.apiKey, newModel);
      }
      await loadAiConfig();
    }
  };

  useEffect(() => {
    void loadAiConfig();
  }, [loadAiConfig]);

  // Pre-warm 10-dimension context bundle immediately when opening AI chat so sending is instantaneous
  useEffect(() => {
    if (!open || activeTab !== "ai" || !isVip || !aiConfig?.apiKey) return;
    void fetchLiveSchoolContextBundle(session, activeView);
  }, [open, activeTab, isVip, aiConfig?.apiKey, session, activeView]);

  // Persist messages per active user/workspace thread
  useEffect(() => {
    if (aiMessages.length === 0) return;
    setAiThreads((prev) => {
      const firstUser = aiMessages.find((m) => m.role === "user");
      const derivedTitle = firstUser
        ? `${firstUser.content.slice(0, 36)}${firstUser.content.length > 36 ? "..." : ""}`
        : "บทสนทนาใหม่";
      const existingIdx = prev.findIndex((t) => t.id === activeThreadId);
      const updatedThread: AiChatThread = {
        id: activeThreadId || `thread-${Date.now()}`,
        title: derivedTitle,
        updatedAt: new Date().toISOString(),
        messages: aiMessages.slice(-40),
      };
      const next =
        existingIdx >= 0
          ? [updatedThread, ...prev.filter((_, i) => i !== existingIdx)]
          : [updatedThread, ...prev];
      const trimmed = next.slice(0, MAX_SAVED_AI_THREADS);
      try {
        window.localStorage.setItem(threadsStorageKey, JSON.stringify(trimmed));
      } catch {
        // Ignore storage errors
      }
      return trimmed;
    });
  }, [aiMessages, activeThreadId, threadsStorageKey]);

  // Handle manual reset / start new chat thread
  const handleResetChat = useCallback(() => {
    const freshWelcome = createWelcomeMessage(activeLabel, politeEnding, assistantScope);
    const newId = `thread-${Date.now()}`;
    setActiveThreadId(newId);
    setAiMessages([freshWelcome]);
    setExecutedActionKeys({});
    setIsHistoryOpen(false);
    setAiInput("");
    setIsAiLoading(false);
  }, [activeLabel, politeEnding, assistantScope]);

  const handleSelectThread = useCallback((thread: AiChatThread) => {
    setActiveThreadId(thread.id);
    setAiMessages(thread.messages);
    setIsHistoryOpen(false);
  }, []);

  const handleDeleteThread = useCallback(
    (threadId: string) => {
      setAiThreads((prev) => {
        const remaining = prev.filter((t) => t.id !== threadId);
        if (remaining.length === 0) {
          const fresh = createWelcomeMessage(activeLabel, politeEnding, assistantScope);
          const nextId = `thread-${Date.now()}`;
          const fallbackList: AiChatThread[] = [
            { id: nextId, title: "บทสนทนาใหม่", updatedAt: new Date().toISOString(), messages: [fresh] },
          ];
          setActiveThreadId(nextId);
          setAiMessages([fresh]);
          try {
            window.localStorage.setItem(threadsStorageKey, JSON.stringify(fallbackList));
          } catch {
            // Ignore storage errors
          }
          return fallbackList;
        }
        if (threadId === activeThreadId) {
          setActiveThreadId(remaining[0].id);
          setAiMessages(remaining[0].messages);
        }
        try {
          window.localStorage.setItem(threadsStorageKey, JSON.stringify(remaining));
        } catch {
          // Ignore storage errors
        }
        return remaining;
      });
    },
    [activeLabel, activeThreadId, assistantScope, politeEnding, threadsStorageKey],
  );

  const handleRefreshContext = useCallback(() => {
    invalidateSchoolContextCache(session.workspace?.id);
    setContextRefreshedNotice(true);
    window.setTimeout(() => setContextRefreshedNotice(false), 2500);
  }, [session.workspace?.id]);

  // Auto scroll to bottom
  useEffect(() => {
    if (activeTab === "ai") {
      messagesEndRef.current?.scrollIntoView({ behavior: "smooth" });
    }
  }, [aiMessages, activeTab, isAiLoading]);

  // -------------------------------------------------------------
  // Support Tickets State (Preserved 100%)
  // -------------------------------------------------------------
  const [mode, setMode] = useState<"list" | "new" | "thread">("list");
  const [tickets, setTickets] = useState<Ticket[]>([]);
  const [messages, setMessages] = useState<Message[]>([]);
  const [selected, setSelected] = useState<Ticket | null>(null);
  const [subject, setSubject] = useState("");
  const [body, setBody] = useState("");
  const [category, setCategory] = useState("other");
  const [priority] = useState("normal");
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const unreadCount = useMemo(
    () =>
      tickets.filter(
        (ticket) =>
          ticket.requester_last_read_at &&
          new Date(ticket.last_message_at) >
            new Date(ticket.requester_last_read_at)
      ).length,
    [tickets]
  );

  useEffect(() => {
    window.dispatchEvent(
      new CustomEvent("classcare:ai-unread-changed", {
        detail: { unreadCount },
      })
    );
  }, [unreadCount]);

  const loadTickets = useCallback(async () => {
    if (!supabase) return;
    const { data } = await supabase
      .from("support_tickets")
      .select(
        "id,ticket_code,subject,status,priority,last_message_at,requester_last_read_at"
      )
      .order("last_message_at", { ascending: false })
      .limit(20);
    if (data) setTickets(data as Ticket[]);
  }, []);

  useEffect(() => {
    void loadTickets();
  }, [loadTickets]);

  useEffect(() => {
    if (!open) return;
    void loadTickets();
    const interval = window.setInterval(() => {
      if (!document.hidden) void loadTickets();
    }, 45_000);
    return () => window.clearInterval(interval);
  }, [loadTickets, open]);

  async function openThread(ticket: Ticket) {
    setSelected(ticket);
    setMode("thread");
    setNotice(null);
    if (!supabase) return;
    const { data, error } = await supabase
      .from("support_messages")
      .select("id,body,sender_role,created_at")
      .eq("ticket_id", ticket.id)
      .order("created_at");
    if (error) setNotice("ยังเปิดบทสนทนาไม่ได้ กรุณาลองอีกครั้ง");
    else {
      setMessages((data || []) as Message[]);
      await supabase.from("support_tickets").update({
        requester_last_read_at: new Date().toISOString(),
      }).eq("id", ticket.id);
      void loadTickets();
    }
  }

  async function handleCreateTicket(event: FormEvent) {
    event.preventDefault();
    if (!subject.trim() || !body.trim() || !supabase) return;
    setBusy(true);
    setNotice(null);
    const { data: ticket, error } = await supabase
      .from("support_tickets")
      .insert({
        workspace_id: session.workspace?.id,
        subject: subject.trim(),
        category,
        priority,
        context_data: { activeView, activeLabel },
      })
      .select("id,ticket_code,subject,status,priority,last_message_at,requester_last_read_at")
      .single();

    if (error || !ticket) {
      setNotice(error?.message || "ไม่สามารถเปิดเรื่องได้");
      setBusy(false);
      return;
    }

    await supabase.from("support_messages").insert({
      ticket_id: ticket.id,
      body: body.trim(),
    });

    setSubject("");
    setBody("");
    await loadTickets();
    await openThread(ticket as Ticket);
    setBusy(false);
  }

  async function handleSendMessage(event: FormEvent) {
    event.preventDefault();
    if (!selected || !body.trim() || !supabase) return;
    setBusy(true);
    const { error } = await supabase.from("support_messages").insert({
      ticket_id: selected.id,
      body: body.trim(),
    });
    if (error) setNotice("ส่งข้อความไม่สำเร็จ");
    else {
      setBody("");
      await openThread(selected);
    }
    setBusy(false);
  }

  // -------------------------------------------------------------
  // AI Interaction Handler
  // -------------------------------------------------------------
  const handleSendAiMessage = async (promptToSend?: string) => {
    const text = (promptToSend || aiInput).trim();
    if (!text || isAiLoading) return;

    const userMsg: ChatMessage = {
      id: `user-${Date.now()}`,
      role: "user",
      content: text,
      timestamp: new Date().toLocaleTimeString("th-TH", {
        hour: "2-digit",
        minute: "2-digit",
      }),
    };

    setAiMessages((prev) => [...prev, userMsg]);
    setAiInput("");
    setStreamingText(null);
    setLoadingPhaseText("กำลังเตรียมข้อมูลตามสิทธิ์...");
    setIsAiLoading(true);

    let activeBundle: LiveSchoolContextBundle | null = null;
    try {
      const activeKey = aiConfig?.apiKey;
      const model = selectedModel || aiConfig?.model || "auto";

      let rawResponse: string;
      let consultedSources: string[] | undefined;

      if (isVip && activeKey && activeKey.length > 10) {
        // Fetch 10-dimension permission-scoped bundle (pre-warmed from cache when chat opened)
        activeBundle = await fetchLiveSchoolContextBundle(session, activeView);
        const recentConversationText = aiMessages
          .filter((m) => !m.id.startsWith("welcome-"))
          .slice(-4)
          .map((m) => m.content)
          .join("\n");

        const targeted = await buildTargetedQueryContext({
          prompt: text,
          session,
          scope: assistantScope,
          authorizedStudents: activeBundle.authorizedStudents,
          authorizedClassrooms: activeBundle.authorizedClassrooms,
          recentConversationText,
          topAtRiskStudents: activeBundle.topAtRiskStudents,
        });

        setLoadingPhaseText("กำลังวิเคราะห์คำตอบ...");
        // Use live Gemini API with real database ground truth & streaming when supported
        rawResponse = await callGeminiApi(
          activeKey,
          model,
          [...aiMessages, userMsg],
          {
            workspaceId: session.workspace?.id,
            activeView,
            classroomName: session.workspace?.classroomName,
            academicYear: session.workspace?.academicYear,
            liveSchoolContext: activeBundle.context,
            targetedQueryContext: targeted.extraContext,
            scopeDirective: assistantScope.systemScopeDirective,
            allowFallback,
            politeEnding,
            onToken: (accumulated) => {
              setStreamingText(sanitizeAssistantText(accumulated));
            },
          }
        );
        consultedSources =
          targeted.consultedSources.length > 0
            ? targeted.consultedSources
            : activeBundle.activeSummaryBadges.slice(0, 4);
      } else {
        // Use smart fallback engine (role & scope aware, formal tone)
        const fallback = getSmartFallbackResponse(text, activeLabel, politeEnding, {
          classroomName: session.workspace?.classroomName,
          role: session.profile.role,
          schoolName: session.workspace?.schoolName || session.workspace?.name,
        });
        const allowedFallbackActions = fallback.actions.filter((act) =>
          isActionAllowedByScope(act.type, assistantScope),
        );
        const assistantMsg: ChatMessage = {
          id: `asst-${Date.now()}`,
          role: "assistant",
          content: fallback.cleanText,
          timestamp: new Date().toLocaleTimeString("th-TH", {
            hour: "2-digit",
            minute: "2-digit",
          }),
          actions: allowedFallbackActions,
        };
        setAiMessages((prev) => [...prev, assistantMsg]);
        setIsAiLoading(false);
        return;
      }

      // Parse Gemini response for actions (enforcing role permission filter)
      const parsed = parseAssistantResponse(rawResponse, assistantScope);
      const assistantMsg: ChatMessage = {
        id: `asst-${Date.now()}`,
        role: "assistant",
        content: parsed.cleanText,
        timestamp: new Date().toLocaleTimeString("th-TH", {
          hour: "2-digit",
          minute: "2-digit",
        }),
        actions: parsed.actions,
        sources: consultedSources,
      };

      setAiMessages((prev) => [...prev, assistantMsg]);
    } catch (err: unknown) {
      const errDetail = err instanceof Error ? err.message : "เชื่อมต่อ AI ไม่สำเร็จ";
      const errMsgId = `asst-err-${Date.now()}`;
      setRetryPromptByMsgId((prev) => ({ ...prev, [errMsgId]: text }));

      // Build smart local data digest instead of a generic clueless greeting when live bundle is available
      if (activeBundle && !assistantScope.isPortalUser) {
        const digestParts: string[] = [
          `สรุปด่วนจากฐานข้อมูลสด (การเชื่อมต่อ Gemini ขัดข้องชั่วคราว: ${errDetail})`,
        ];
        if (activeBundle.quickLocalDigest.topRiskLines.length > 0) {
          digestParts.push(
            `กลุ่มนักเรียนที่น่าเป็นห่วงที่สุด:\n${activeBundle.quickLocalDigest.topRiskLines
              .slice(0, 5)
              .map((line) => `• ${line}`)
              .join("\n")}`,
          );
        }
        digestParts.push(`เวลาเรียนวันนี้:\n• ${activeBundle.quickLocalDigest.todayAttendanceLine}`);
        if (activeBundle.quickLocalDigest.workQueueLines.length > 0) {
          digestParts.push(
            `งานค้างวันนี้:\n${activeBundle.quickLocalDigest.workQueueLines
              .slice(0, 5)
              .map((line) => `• ${line}`)
              .join("\n")}`,
          );
        }
        setAiMessages((prev) => [
          ...prev,
          {
            id: errMsgId,
            role: "assistant",
            content: digestParts.join("\n\n"),
            timestamp: new Date().toLocaleTimeString("th-TH", {
              hour: "2-digit",
              minute: "2-digit",
            }),
            sources: ["ฐานข้อมูลสด (โหมดสำรอง)"],
          },
        ]);
      } else {
        setAiMessages((prev) => [
          ...prev,
          {
            id: errMsgId,
            role: "assistant",
            content: `ขออภัย ไม่สามารถเชื่อมต่อบริการ AI ได้ในขณะนี้ (${errDetail})\n\nกรุณากดปุ่ม "ลองถาม AI อีกครั้ง" ด้านล่าง หรือตรวจสอบการตั้งค่า API Key / โควตาโมเดล`,
            timestamp: new Date().toLocaleTimeString("th-TH", {
              hour: "2-digit",
              minute: "2-digit",
            }),
          },
        ]);
      }
    } finally {
      setStreamingText(null);
      setIsAiLoading(false);
    }
  };

  const appendSystemAssistantBubble = useCallback(
    (content: string, actions?: AssistantAction[]) => {
      setAiMessages((prev) => [
        ...prev,
        {
          id: `asst-act-${Date.now()}`,
          role: "assistant",
          content,
          timestamp: new Date().toLocaleTimeString("th-TH", {
            hour: "2-digit",
            minute: "2-digit",
          }),
          actions,
        },
      ]);
    },
    [],
  );

  // Direct Calendar Event Saver for AI Assistant (permission-gated)
  const handleSaveCalendarEvent = async (payloadStr: string, actionKey: string) => {
    if (!assistantScope.canWriteCalendar) {
      appendSystemAssistantBubble("บัญชีของคุณไม่มีสิทธิ์แก้ไขปฏิทินโรงเรียน");
      return;
    }
    try {
      const { date, type, title } = JSON.parse(payloadStr);
      if (!date || !title) return;

      const workspaceId = session.workspace?.id;
      const isHoliday = type === "holiday";
      let success = false;

      if (isSupabaseReady && supabase && workspaceId) {
        try {
          const { error } = await supabase.from("school_calendar_days").insert({
            workspace_id: workspaceId,
            calendar_date: date,
            day_type: type,
            title: title,
            affects_attendance: !isHoliday,
            affects_reports: true,
            created_by: session.profile.id,
            metadata: { attendancePolicy: isHoliday ? "skip" : "normal" },
          });
          if (!error) success = true;
        } catch {
          // Fallback handled below
        }
      }

      // Local storage backup for immediate rendering
      const storageKey = `classcare:data-safety:${workspaceId || session.profile.id}`;
      const state = JSON.parse(window.localStorage.getItem(storageKey) || "{}");
      const existingRules = state.calendarRules || [];
      state.calendarRules = [
        ...existingRules,
        {
          id: `ai-cal-${Date.now()}`,
          date,
          title,
          type,
          attendancePolicy: isHoliday ? "skip" : "normal",
          source: success ? "supabase" : "local",
        },
      ];
      window.localStorage.setItem(storageKey, JSON.stringify(state));

      window.dispatchEvent(new CustomEvent("classcare-calendar-updated"));
      invalidateSchoolContextCache(workspaceId);
      setExecutedActionKeys((prev) => ({ ...prev, [actionKey]: true }));

      const suffix = politeEnding === "male" ? "ครับ" : politeEnding === "female" ? "ค่ะ" : "";
      const typeThai = type === "holiday" ? "วันหยุด" : type === "exam" ? "วันสอบ" : "วันกิจกรรม";
      appendSystemAssistantBubble(
        `บันทึก${typeThai}เรียบร้อยแล้ว${suffix ? ` ${suffix}` : ""}\n\n• รายการ: ${title}\n• วันที่: ${formatThaiDate(date)}\n• นโยบายเวลาเรียน: ${isHoliday ? "ไม่นับเป็นวันเรียน (ข้ามการเช็กชื่ออัตโนมัติ)" : "เช็กชื่อตามปกติ"}`,
        [{ type: "navigate", target: "/app/dashboard?view=school-calendar", label: "ไปที่หน้าปฏิทินโรงเรียน" }],
      );
    } catch (e: unknown) {
      const msg = e instanceof Error ? e.message : String(e);
      appendSystemAssistantBubble(`ไม่สามารถบันทึกปฏิทินได้: ${msg}`);
    }
  };

  // Batch Calendar Holidays Saver (permission-gated)
  const handleSaveBatchCalendarEvents = async (payloadStr: string, actionKey: string) => {
    if (!assistantScope.canWriteCalendar) {
      appendSystemAssistantBubble("บัญชีของคุณไม่มีสิทธิ์แก้ไขปฏิทินโรงเรียน");
      return;
    }
    try {
      const parsed = payloadStr ? JSON.parse(payloadStr) : {};
      const targetYear = resolveCalendarYear(parsed.year || session.workspace?.academicYear || "2569");
      const holidays = getThaiPublicHolidays(targetYear);
      if (!holidays || holidays.length === 0) return;

      const workspaceId = session.workspace?.id;
      let insertedCount = 0;

      if (isSupabaseReady && supabase && workspaceId) {
        try {
          const { data: existing } = await supabase
            .from("school_calendar_days")
            .select("calendar_date, title")
            .eq("workspace_id", workspaceId);

          const existingSet = new Set(
            ((existing || []) as Array<{ calendar_date: string; title: string }>).map(
              (e) => `${e.calendar_date}|${e.title}`,
            ),
          );
          const newRows = holidays
            .filter((h) => !existingSet.has(`${h.date}|${h.title}`))
            .map((h) => ({
              workspace_id: workspaceId,
              calendar_date: h.date,
              day_type: h.type,
              title: h.title,
              affects_attendance: false,
              affects_reports: true,
              created_by: session.profile.id,
              metadata: { attendancePolicy: h.attendancePolicy },
            }));

          if (newRows.length > 0) {
            const { error } = await supabase.from("school_calendar_days").insert(newRows);
            if (!error) insertedCount = newRows.length;
          }
        } catch (dbErr) {
          console.warn("Supabase batch holiday insert fallback:", dbErr);
        }
      }

      const storageKey = `classcare:data-safety:${workspaceId || session.profile.id}`;
      const state = JSON.parse(window.localStorage.getItem(storageKey) || "{}");
      const existingRules = (state.calendarRules || []) as Array<{ date: string; title: string }>;
      const localSet = new Set(existingRules.map((r) => `${r.date}|${r.title}`));

      const additionalLocal = holidays
        .filter((h) => !localSet.has(`${h.date}|${h.title}`))
        .map((h, i) => ({
          id: `ai-cal-batch-${Date.now()}-${i}`,
          date: h.date,
          title: h.title,
          type: h.type,
          attendancePolicy: h.attendancePolicy,
          source: insertedCount > 0 ? "supabase" : "local",
        }));

      state.calendarRules = [...existingRules, ...additionalLocal];
      window.localStorage.setItem(storageKey, JSON.stringify(state));

      window.dispatchEvent(new CustomEvent("classcare-calendar-updated"));
      invalidateSchoolContextCache(workspaceId);
      setExecutedActionKeys((prev) => ({ ...prev, [actionKey]: true }));

      const thaiYear = targetYear + 543;
      const suffix = politeEnding === "male" ? "ครับ" : politeEnding === "female" ? "ค่ะ" : "";
      appendSystemAssistantBubble(
        `บันทึกวันหยุดราชการไทยประจำปี ${thaiYear} ครบทั้งปีเรียบร้อยแล้ว${suffix ? ` ${suffix}` : ""}\n\n• จำนวนวันหยุด: ${holidays.length} วัน\n• นโยบายเวลาเรียน: ตั้งค่าเป็นไม่นับเป็นวันเรียนอัตโนมัติเพื่อไม่กระทบสถิติ 80%`,
        [{ type: "navigate", target: "/app/dashboard?view=school-calendar", label: "เปิดดูปฏิทินโรงเรียน" }],
      );
    } catch (e: unknown) {
      const msg = e instanceof Error ? e.message : String(e);
      appendSystemAssistantBubble(`ไม่สามารถบันทึกวันหยุดทั้งปีได้: ${msg}`);
    }
  };

  // Human-in-the-Loop Daily Brief Saver (permission-gated & never overwrites approved brief)
  const handleSaveDailyBrief = async (payloadStr: string, actionKey: string) => {
    if (!assistantScope.canWriteDailyBrief) {
      appendSystemAssistantBubble("บัญชีของคุณไม่มีสิทธิ์บันทึกรายงานสรุปประจำวัน");
      return;
    }
    const workspaceId = session.workspace?.id;
    if (!isSupabaseReady || !supabase || !workspaceId) {
      appendSystemAssistantBubble("ยังไม่สามารถเชื่อมต่อฐานข้อมูลเพื่อบันทึกสรุปประจำวันได้");
      return;
    }
    try {
      const parsed = JSON.parse(payloadStr) as {
        report_type?: string;
        title?: string;
        summary?: string;
        highlights?: string;
        follow_ups?: string;
        tomorrow_plan?: string;
      };
      const briefDate = getBangkokDate();
      const reportType = parsed.report_type || "daily";
      const title = (parsed.title || "สรุปการดำเนินงานประจำวัน").trim();

      const { data: existing } = await supabase
        .from("daily_school_briefs")
        .select("id, status")
        .eq("workspace_id", workspaceId)
        .is("classroom_id", null)
        .eq("brief_date", briefDate)
        .eq("report_type", reportType)
        .maybeSingle();

      if (existing && (existing.status === "approved" || existing.status === "shared")) {
        appendSystemAssistantBubble(
          `สรุปประจำวันที่ ${formatThaiDate(briefDate)} อยู่ในสถานะอนุมัติ/แชร์แล้ว ระบบจึงไม่เขียนทับอัตโนมัติ สามารถเปิดดูหรือแก้ไขเพิ่มเติมได้ที่หน้าสรุปประจำวัน`,
          [{ type: "navigate", target: "/app/dashboard?view=daily-brief", label: "เปิดหน้าสรุปประจำวัน" }],
        );
        return;
      }

      if (existing?.id) {
        const { error } = await supabase
          .from("daily_school_briefs")
          .update({
            title,
            summary: parsed.summary || "",
            highlights: parsed.highlights || "",
            follow_ups: parsed.follow_ups || "",
            tomorrow_plan: parsed.tomorrow_plan || "",
            updated_by: session.profile.id,
          })
          .eq("id", existing.id)
          .eq("workspace_id", workspaceId);
        if (error) throw error;
      } else {
        const { error } = await supabase.from("daily_school_briefs").insert({
          workspace_id: workspaceId,
          classroom_id: null,
          brief_date: briefDate,
          report_type: reportType,
          title,
          summary: parsed.summary || "",
          highlights: parsed.highlights || "",
          follow_ups: parsed.follow_ups || "",
          tomorrow_plan: parsed.tomorrow_plan || "",
          status: "draft",
          created_by: session.profile.id,
          updated_by: session.profile.id,
        });
        if (error) throw error;
      }

      invalidateSchoolContextCache(workspaceId);
      setExecutedActionKeys((prev) => ({ ...prev, [actionKey]: true }));
      appendSystemAssistantBubble(
        `บันทึกร่างสรุปประจำวัน (${briefDate}) เรียบร้อยแล้ว สามารถเข้าไปตรวจสอบ แนบภาพ หรือกดส่งตรวจได้ที่หน้าสรุปประจำวัน`,
        [{ type: "navigate", target: "/app/dashboard?view=daily-brief", label: "เปิดดูสรุปประจำวัน" }],
      );
    } catch (e: unknown) {
      const msg = e instanceof Error ? e.message : String(e);
      appendSystemAssistantBubble(`ไม่สามารถบันทึกสรุปประจำวันได้: ${msg}`);
    }
  };

  // Human-in-the-Loop Behavior Record Saver (permission & student-scope verified)
  const handleSaveBehaviorRecord = async (payloadStr: string, actionKey: string) => {
    if (!assistantScope.canWriteBehavior) {
      appendSystemAssistantBubble("บัญชีของคุณไม่มีสิทธิ์บันทึกพฤติกรรมนักเรียน");
      return;
    }
    const workspaceId = session.workspace?.id;
    if (!isSupabaseReady || !supabase || !workspaceId) {
      appendSystemAssistantBubble("ยังไม่สามารถเชื่อมต่อฐานข้อมูลเพื่อบันทึกพฤติกรรมได้");
      return;
    }
    try {
      const parsed = JSON.parse(payloadStr) as {
        student_id?: string;
        student_name?: string;
        tone?: string;
        category?: string;
        description?: string;
        points?: number;
        follow_up_status?: string;
      };
      const bundle = await fetchLiveSchoolContextBundle(session, activeView);
      const rawId = (parsed.student_id || "").trim();
      const rawName = (parsed.student_name || "").trim().toLowerCase();

      const targetStudent =
        bundle.authorizedStudents.find((s) => s.id === rawId) ||
        bundle.authorizedStudents.find(
          (s) => `${s.first_name} ${s.last_name}`.trim().toLowerCase() === rawName,
        );

      if (!targetStudent) {
        appendSystemAssistantBubble(
          "ไม่พบรายชื่อนักเรียนที่ตรงกันในห้องเรียนที่คุณรับผิดชอบ จึงไม่สามารถบันทึกพฤติกรรมได้ กรุณาดำเนินการที่หน้าพฤติกรรมโดยตรง",
          [{ type: "navigate", target: "/app/dashboard?view=behavior", label: "เปิดหน้าพฤติกรรม" }],
        );
        return;
      }

      const { error } = await supabase.from("behavior_records").insert({
        workspace_id: workspaceId,
        student_id: targetStudent.id,
        tone: parsed.tone || "positive",
        category: parsed.category || "บันทึกพฤติกรรม",
        description: parsed.description || "-",
        points: Number.isFinite(Number(parsed.points)) ? Math.round(Number(parsed.points)) : 0,
        follow_up_status: parsed.follow_up_status || "none",
        behavior_date: getBangkokDate(),
        recorded_by: session.profile.id,
        metadata: { source: "ai_assistant" },
      });
      if (error) throw error;

      invalidateSchoolContextCache(workspaceId);
      setExecutedActionKeys((prev) => ({ ...prev, [actionKey]: true }));
      appendSystemAssistantBubble(
        `บันทึกพฤติกรรมของ ${targetStudent.first_name} ${targetStudent.last_name} (${targetStudent.classroom_name}) เรียบร้อยแล้ว`,
        [{ type: "navigate", target: "/app/dashboard?view=behavior", label: "เปิดหน้าพฤติกรรม" }],
      );
    } catch (e: unknown) {
      const msg = e instanceof Error ? e.message : String(e);
      appendSystemAssistantBubble(`ไม่สามารถบันทึกพฤติกรรมได้: ${msg}`);
    }
  };

  // Action Click Handler
  const handleActionClick = (action: AssistantAction, actionKey: string) => {
    if (!isActionAllowedByScope(action.type, assistantScope)) {
      appendSystemAssistantBubble("คำสั่งนี้อยู่นอกขอบเขตสิทธิ์การใช้งานของบัญชีปัจจุบัน");
      return;
    }
    if (action.type === "navigate" && action.target) {
      setOpen(false);
      navigate(action.target);
    } else if (action.type === "copy" && action.payload) {
      navigator.clipboard.writeText(action.payload);
      setCopiedIndex(9999);
      setTimeout(() => setCopiedIndex(null), 2500);
    } else if (action.type === "handover") {
      setActiveTab("ticket");
      setMode("new");
      setSubject(action.target || "ขอความช่วยเหลือจากแอดมิน");
      setBody(action.payload || "");
    } else if (action.type === "calendar" && action.payload) {
      void handleSaveCalendarEvent(action.payload, actionKey);
    } else if (action.type === "calendar_batch" && action.payload) {
      void handleSaveBatchCalendarEvents(action.payload, actionKey);
    } else if (action.type === "daily_brief" && action.payload) {
      void handleSaveDailyBrief(action.payload, actionKey);
    } else if (action.type === "behavior_log" && action.payload) {
      void handleSaveBehaviorRecord(action.payload, actionKey);
    }
  };

  // Test API Key
  const handleTestKey = async () => {
    if (!isVip) {
      setTestResult({ success: false, message: "สิทธิ์การเชื่อมต่อ Google Gemini AI สงวนไว้สำหรับสมาชิกแพ็กเกจ VIP เท่านั้น" });
      return;
    }
    if (!customKeyInput.trim()) {
      setTestResult({ success: false, message: "กรุณาระบุ API Key ก่อนทดสอบ" });
      return;
    }
    setIsTesting(true);
    setTestResult(null);
    const res = await testGeminiApiKey(customKeyInput.trim(), selectedModel);
    setTestResult(res);
    if (res.autoSwitchedModel) {
      setSelectedModel(res.autoSwitchedModel);
    }
    setIsTesting(false);
  };

  // Save API Key Configuration
  const handleSaveConfig = async () => {
    if (!isVip) {
      setIsSettingsOpen(false);
      setTestResult(null);
      return;
    }
    try {
      if (keyScope === "workspace") {
        await saveWorkspaceAiConfig(session, customKeyInput, selectedModel);
      } else {
        await savePersonalAiConfig(session, customKeyInput, selectedModel);
      }
      await loadAiConfig();
      setIsSettingsOpen(false);
      setTestResult(null);
    } catch (err) {
      setTestResult({
        success: false,
        message: err instanceof Error ? err.message : "บันทึกการตั้งค่าไม่สำเร็จ",
      });
    }
  };

  // Delete API Key Configuration
  const handleDeleteKey = async () => {
    if (!session) return;
    const scopeName = keyScope === "workspace" ? "Key โรงเรียน" : "Key ส่วนตัว";
    if (!window.confirm(`คุณแน่ใจหรือไม่ว่าต้องการลบ ${scopeName} ออกจากระบบ? (ระบบจะเปลี่ยนกลับไปใช้โหมดมาตรฐาน)`)) {
      return;
    }
    if (keyScope === "workspace") {
      await deleteWorkspaceAiConfig(session);
    } else {
      await deletePersonalAiConfig(session);
    }
    setCustomKeyInput("");
    setTestResult(null);
    await loadAiConfig();
  };

  return (
    <div className="support-widget no-print print:hidden fixed bottom-[calc(5.2rem+env(safe-area-inset-bottom))] inset-x-3 mx-auto z-[70] flex flex-col items-center pointer-events-none lg:pointer-events-auto lg:inset-x-auto lg:right-6 lg:bottom-6 lg:mx-0 lg:items-end">
      {open ? (
        <section
          aria-label="ผู้ช่วยอัจฉริยะ ClassCare AI และติดต่อผู้ดูแลระบบ"
          className={`relative mb-3 flex flex-col overflow-hidden rounded-[26px] border border-[#2F7D5B]/35 bg-[#142720] text-slate-100 shadow-2xl shadow-slate-950/50 transition-all backdrop-blur-xl pointer-events-auto ${
            isExpanded
              ? "h-[min(780px,86dvh)] w-[min(640px,calc(100vw-1.5rem))]"
              : "h-[min(700px,82dvh)] w-[min(430px,calc(100vw-1.5rem))]"
          }`}
        >
          {/* Header */}
          <header className="relative overflow-hidden border-b border-white/10 bg-gradient-to-br from-[#142720] via-[#1C342B] to-[#0f172a] px-4 py-3.5 sm:px-5">
            <div className="absolute inset-0 bg-[radial-gradient(circle_at_90%_0%,rgba(47,125,91,0.35),transparent_55%)]" />
            <div className="relative flex items-center justify-between gap-3">
              <div className="flex items-center gap-2.5 min-w-0">
                <span className="relative grid h-10 w-10 shrink-0 place-items-center rounded-2xl bg-white/10 p-0.5 shadow-sm ring-1 ring-white/20">
                  <CuteCareyAvatar type={mascotType} size={34} />
                  <span className="absolute -bottom-0.5 -right-0.5 h-2.5 w-2.5 rounded-full border-2 border-[#142720] bg-emerald-400" />
                </span>
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <p className="text-[10px] font-black uppercase tracking-[0.14em] text-emerald-300">
                      ClassCare AI
                    </p>
                    {aiConfig?.apiKey ? (
                      <div className="relative">
                        <button
                          type="button"
                          onClick={() => setIsModelSelectorOpen(!isModelSelectorOpen)}
                          title="คลิกเพื่อสลับโมเดล AI ทันใจ"
                          className="inline-flex items-center gap-1 rounded-full bg-emerald-500/20 px-2 py-0.5 text-[9px] font-bold text-emerald-300 ring-1 ring-emerald-500/30 hover:bg-emerald-500/30 hover:text-white transition cursor-pointer"
                        >
                          <span className="h-1.5 w-1.5 rounded-full bg-emerald-400 animate-pulse" />
                          <span>
                            {selectedModel === 'auto'
                              ? 'Auto'
                              : selectedModel === 'gemini-3.6-flash'
                              ? '3.6 Flash'
                              : selectedModel === 'gemini-3.5-flash'
                              ? '3.5 Flash'
                              : selectedModel === 'gemini-2.5-flash-lite'
                              ? '2.5 Lite'
                              : selectedModel === 'gemini-2.0-flash'
                              ? '2.0 Flash'
                              : selectedModel === 'gemini-2.5-pro'
                              ? '2.5 Pro'
                              : '2.5 Flash'}
                          </span>
                          <ChevronDown size={10} className="text-emerald-400 ml-0.5" />
                        </button>

                        {/* Quick Switch Dropdown */}
                        {isModelSelectorOpen && (
                          <div className="absolute left-0 top-full mt-1.5 w-52 rounded-2xl border border-slate-700 bg-slate-900/95 p-1.5 text-xs shadow-2xl backdrop-blur-md z-50 animate-in fade-in zoom-in-95">
                            <div className="px-2.5 py-1 text-[10px] font-bold uppercase tracking-wider text-slate-400 border-b border-slate-800 flex items-center justify-between">
                              <span>สลับโมเดล AI</span>
                              <span className="text-[9px] text-cyan-400 font-normal">คลิกเลือกทันที</span>
                            </div>
                            <div className="py-1 space-y-1">
                              {AVAILABLE_GEMINI_MODELS.map((m) => (
                                <button
                                  key={m.id}
                                  type="button"
                                  onClick={() => handleQuickSwitchModel(m.id)}
                                  className={`w-full flex items-center justify-between rounded-xl px-2.5 py-1.5 text-left text-xs transition ${
                                    selectedModel === m.id
                                      ? "bg-cyan-500/20 text-cyan-300 font-bold border border-cyan-500/30"
                                      : "text-slate-300 hover:bg-white/10 hover:text-white"
                                  }`}
                                >
                                  <div className="truncate min-w-0 pr-2">
                                    <div className="font-bold flex items-center gap-1 truncate text-[11px]">
                                      <span>{m.name.replace(/ \(.*\)/, '')}</span>
                                      {m.id === 'auto' && (
                                        <span className="text-[8px] text-amber-300 bg-amber-400/20 px-1 py-0.2 rounded font-black">
                                          Auto
                                        </span>
                                      )}
                                    </div>
                                    <div className="text-[9px] text-slate-400 truncate">{m.quota || m.tag}</div>
                                  </div>
                                  {selectedModel === m.id && (
                                    <Check size={13} className="text-cyan-400 shrink-0" />
                                  )}
                                </button>
                              ))}
                            </div>
                          </div>
                        )}
                      </div>
                    ) : (
                      <span className="inline-flex items-center rounded-full bg-white/10 px-2 py-0.5 text-[9px] font-bold text-emerald-100 ring-1 ring-white/15">
                        โหมดแนะนำ
                      </span>
                    )}
                    <span className="inline-flex items-center rounded-full bg-black/25 px-2 py-0.5 text-[9px] font-semibold text-slate-300">
                      {roleLabels[session.profile.role]}
                    </span>
                  </div>
                  <h2 className="mt-0.5 truncate text-sm font-bold text-white">
                    ผู้ช่วยบริหารจัดการห้องเรียน
                  </h2>
                </div>
              </div>

              {/* Action buttons (History / Expand / Reset / Settings / Close) */}
              <div className="flex items-center gap-1">
                {activeTab === "ai" && (
                  <>
                    <button
                      type="button"
                      title="ประวัติบทสนทนา"
                      onClick={() => setIsHistoryOpen((prev) => !prev)}
                      className={`hidden sm:grid h-8 w-8 place-items-center rounded-lg border border-white/10 transition ${
                        isHistoryOpen
                          ? "bg-[#2F7D5B] text-white"
                          : "text-slate-300 hover:bg-white/10 hover:text-white"
                      }`}
                    >
                      <History size={14} />
                    </button>
                    <button
                      type="button"
                      title={isExpanded ? "ย่อหน้าต่าง" : "ขยายหน้าต่างอ่านสรุป"}
                      onClick={() => setIsExpanded((prev) => !prev)}
                      className="hidden sm:grid h-8 w-8 place-items-center rounded-lg border border-white/10 text-slate-300 hover:bg-white/10 hover:text-white transition"
                    >
                      {isExpanded ? <Minimize2 size={14} /> : <Maximize2 size={14} />}
                    </button>
                    <button
                      type="button"
                      title="เริ่มบทสนทนาใหม่ (รีเซ็ตแชท)"
                      onClick={handleResetChat}
                      className="grid h-8 w-8 place-items-center rounded-lg border border-white/10 text-slate-300 hover:bg-white/10 hover:text-cyan-300 transition"
                    >
                      <RefreshCw size={14} />
                    </button>
                  </>
                )}
                <button
                  type="button"
                  title="ตั้งค่า Gemini API Key"
                  onClick={() => setIsSettingsOpen(true)}
                  className="grid h-10 w-10 place-items-center rounded-xl border border-white/10 text-slate-300 hover:bg-white/10 hover:text-white transition"
                >
                  <Settings size={16} />
                </button>
                <button
                  type="button"
                  aria-label="ปิดหน้าต่าง"
                  className="grid h-10 w-10 place-items-center rounded-xl border border-white/10 text-slate-300 hover:bg-white/10 hover:text-white transition"
                  onClick={() => setOpen(false)}
                >
                  <X size={18} />
                </button>
              </div>
            </div>

            {/* Navigation Tabs */}
            <div className="relative mt-3 grid grid-cols-2 gap-1 rounded-xl bg-black/25 p-1 text-xs font-bold border border-white/10">
              <button
                type="button"
                onClick={() => setActiveTab("ai")}
                className={`flex items-center justify-center gap-1.5 rounded-lg py-1.5 transition-all ${
                  activeTab === "ai"
                    ? "bg-[#2F7D5B] text-white shadow-xs font-black"
                    : "text-slate-300 hover:text-white"
                }`}
              >
                <Sparkles size={13} />
                <span>ผู้ช่วย AI</span>
              </button>

              <button
                type="button"
                onClick={() => setActiveTab("ticket")}
                className={`flex items-center justify-center gap-1.5 rounded-lg py-1.5 transition-all relative ${
                  activeTab === "ticket"
                    ? "bg-[#2F7D5B] text-white shadow-xs font-black"
                    : "text-slate-300 hover:text-white"
                }`}
              >
                <LifeBuoy size={13} />
                <span>ติดต่อผู้ดูแลระบบ</span>
                {unreadCount > 0 && (
                  <span className="ml-1 rounded-full bg-rose-500 px-1.5 py-0.2 text-[9px] text-white">
                    {unreadCount}
                  </span>
                )}
              </button>
            </div>
          </header>

          {/* Body */}
          <div className="min-h-0 flex-1 overflow-y-auto bg-[#F8FAFC] text-slate-900 flex flex-col">
            {activeTab === "ai" ? (
              /* TAB 1: AI CHAT ASSISTANT */
              <div className="flex flex-col flex-1 min-h-0 relative">
                {/* Role Scope & Fresh Data Bar */}
                <div className="flex items-center justify-between gap-2 border-b border-slate-200/80 bg-white px-3.5 py-2 text-[11px]">
                  <div className="flex min-w-0 items-center gap-1.5 text-slate-600">
                    <ShieldCheck size={13} className="shrink-0 text-[#2F7D5B]" />
                    <span className="truncate font-bold text-[#1C342B]">
                      {assistantScope.personaTitle}
                    </span>
                  </div>
                  <div className="flex shrink-0 items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => setIsHistoryOpen((v) => !v)}
                      className="sm:hidden inline-flex items-center gap-1 rounded-full border border-slate-200 bg-slate-50 px-2 py-0.5 text-[10px] font-bold text-slate-700"
                    >
                      <History size={10} />
                      <span>ประวัติ ({aiThreads.length})</span>
                    </button>
                    <button
                      type="button"
                      onClick={handleRefreshContext}
                      className="inline-flex items-center gap-1 rounded-full border border-[#DCE3D7] bg-[#F6F8F5] px-2.5 py-0.5 text-[10px] font-bold text-[#1C342B] hover:bg-[#E9F0EA] transition"
                    >
                      <RefreshCw size={10} />
                      <span>{contextRefreshedNotice ? "อัปเดตแล้ว ✓" : "รีเฟรชข้อมูล"}</span>
                    </button>
                  </div>
                </div>

                {/* Thread History Switcher Drawer */}
                {isHistoryOpen && (
                  <div className="border-b border-slate-200 bg-slate-50/95 p-3 space-y-2 max-h-56 overflow-y-auto">
                    <div className="flex items-center justify-between">
                      <span className="text-[11px] font-black text-slate-700">
                        ประวัติการสนทนา ({aiThreads.length})
                      </span>
                      <button
                        type="button"
                        onClick={handleResetChat}
                        className="inline-flex items-center gap-1 rounded-full bg-[#1C342B] px-2.5 py-0.5 text-[10px] font-bold text-white hover:bg-[#2F7D5B]"
                      >
                        <Plus size={10} />
                        <span>หัวข้อใหม่</span>
                      </button>
                    </div>
                    <div className="space-y-1">
                      {aiThreads.map((th) => (
                        <div
                          key={th.id}
                          className={`flex items-center justify-between gap-2 rounded-xl border px-2.5 py-1.5 text-xs ${
                            th.id === activeThreadId
                              ? "border-[#2F7D5B] bg-[#E9F0EA] text-[#1C342B] font-bold"
                              : "border-slate-200 bg-white text-slate-700"
                          }`}
                        >
                          <button
                            type="button"
                            onClick={() => handleSelectThread(th)}
                            className="min-w-0 flex-1 truncate text-left"
                          >
                            {th.title}
                          </button>
                          <button
                            type="button"
                            aria-label="ลบบทสนทนา"
                            onClick={() => handleDeleteThread(th.id)}
                            className="shrink-0 rounded p-1 text-slate-400 hover:bg-rose-50 hover:text-rose-600"
                          >
                            <Trash2 size={12} />
                          </button>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {/* Chat Message Stream */}
                <div className="flex-1 overflow-y-auto p-4 space-y-3.5">
                  {aiMessages.map((msg, idx) => {
                    const cleanContent = sanitizeAssistantText(msg.content);
                    const paragraphs = cleanContent.split(/\n{2,}/).filter(Boolean);
                    return (
                    <div
                      key={msg.id}
                      className={`flex flex-col ${
                        msg.role === "user" ? "items-end" : "items-start"
                      }`}
                    >
                      <div className={`flex items-end gap-2 max-w-[92%] ${msg.role === "user" ? "justify-end ml-auto" : "justify-start mr-auto"}`}>
                        {msg.role === "assistant" && (
                          <div className="shrink-0 mb-1 select-none">
                            <CuteCareyAvatar type={mascotType} size={26} />
                          </div>
                        )}
                        <div
                          className={`rounded-2xl px-4 py-3 text-[13px] leading-[1.65] shadow-2xs ${
                            msg.role === "user"
                              ? "bg-[#1C342B] text-white rounded-br-sm font-medium"
                              : "bg-white text-slate-800 border border-slate-200/90 rounded-bl-sm"
                          }`}
                        >
                        {/* Clean Structured Formal Typography (Zero raw * or markdown) */}
                        <div className="space-y-2">
                          {paragraphs.map((block, bIdx) => {
                            const lines = block.split("\n").filter((l) => l.trim().length > 0);
                            return (
                              <div key={bIdx} className="space-y-1">
                                {lines.map((line, lIdx) => {
                                  const trimmed = line.trim();
                                  const isBullet = trimmed.startsWith("• ");
                                  const isNumbered = /^\d+\.\s+/.test(trimmed);
                                  if (isBullet) {
                                    return (
                                      <p key={lIdx} className="flex items-start gap-2 pl-0.5">
                                        <span className="mt-2 h-1.5 w-1.5 shrink-0 rounded-full bg-[#2F7D5B]" />
                                        <span className="flex-1">{trimmed.slice(2)}</span>
                                      </p>
                                    );
                                  }
                                  if (isNumbered) {
                                    const match = trimmed.match(/^(\d+\.)\s+(.*)$/);
                                    return (
                                      <p key={lIdx} className="flex items-start gap-1.5">
                                        <span className="shrink-0 font-bold text-[#1C342B]">{match?.[1]}</span>
                                        <span className="flex-1">{match?.[2]}</span>
                                      </p>
                                    );
                                  }
                                  const isSectionHeading =
                                    msg.role === "assistant" &&
                                    bIdx === 0 &&
                                    lIdx === 0 &&
                                    lines.length === 1 &&
                                    paragraphs.length > 1 &&
                                    trimmed.length <= 75;
                                  return (
                                    <p
                                      key={lIdx}
                                      className={isSectionHeading ? "font-bold text-slate-950" : undefined}
                                    >
                                      {trimmed}
                                    </p>
                                  );
                                })}
                              </div>
                            );
                          })}
                        </div>

                        {/* Interactive Action Buttons + Inline Copy */}
                        {msg.role === "assistant" && (
                          <div className="mt-2.5 pt-2 border-t border-slate-100 space-y-2">
                            {msg.sources && msg.sources.length > 0 && (
                              <div className="flex flex-wrap items-center gap-1">
                                <span className="text-[10px] font-bold text-slate-400">แหล่งข้อมูล:</span>
                                {msg.sources.map((src, sIdx) => (
                                  <span
                                    key={sIdx}
                                    className="rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-semibold text-slate-600"
                                  >
                                    {src}
                                  </span>
                                ))}
                              </div>
                            )}
                            <div className="flex flex-wrap items-center gap-1.5">
                              {msg.actions?.map((act, actIdx) => {
                                const actionKey = `${msg.id}:${actIdx}`;
                                const isDone = Boolean(executedActionKeys[actionKey]);
                                return (
                                  <button
                                    key={actIdx}
                                    type="button"
                                    disabled={isDone}
                                    onClick={() => handleActionClick(act, actionKey)}
                                    className={`inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1 text-xs font-bold transition-all shadow-2xs disabled:opacity-60 ${
                                      isDone
                                        ? "bg-emerald-100 text-emerald-800 border border-emerald-200"
                                        : act.type === "calendar_batch"
                                        ? "bg-gradient-to-r from-[#1C342B] to-[#2F7D5B] text-white hover:brightness-110 px-3 py-1.5"
                                        : act.type === "daily_brief"
                                        ? "bg-indigo-50 text-indigo-800 hover:bg-indigo-100 border border-indigo-200"
                                        : act.type === "behavior_log"
                                        ? "bg-teal-50 text-teal-800 hover:bg-teal-100 border border-teal-200"
                                        : act.type === "calendar"
                                        ? "bg-rose-50 text-rose-700 hover:bg-rose-100 border border-rose-200"
                                        : act.type === "navigate"
                                        ? "bg-[#E9F0EA] text-[#1C342B] hover:bg-[#DCE3D7] border border-[#DCE3D7]"
                                        : act.type === "copy"
                                        ? "bg-emerald-50 text-emerald-800 hover:bg-emerald-100 border border-emerald-200"
                                        : "bg-amber-50 text-amber-800 hover:bg-amber-100 border border-amber-200"
                                    }`}
                                  >
                                    {isDone ? (
                                      <Check size={12} />
                                    ) : (
                                      <>
                                        {act.type === "calendar_batch" && <Sparkles size={12} />}
                                        {act.type === "daily_brief" && <FileText size={12} />}
                                        {act.type === "behavior_log" && <ClipboardList size={12} />}
                                        {act.type === "calendar" && <CalendarDays size={12} />}
                                        {act.type === "navigate" && <ExternalLink size={12} />}
                                        {act.type === "copy" && <Copy size={12} />}
                                        {act.type === "handover" && <LifeBuoy size={12} />}
                                      </>
                                    )}
                                    <span>{isDone ? `${act.label} ✓` : act.label}</span>
                                  </button>
                                );
                              })}
                              {retryPromptByMsgId[msg.id] && (
                                <button
                                  type="button"
                                  disabled={isAiLoading}
                                  onClick={() => void handleSendAiMessage(retryPromptByMsgId[msg.id])}
                                  className="inline-flex items-center gap-1 rounded-lg border border-amber-200 bg-amber-50 px-2.5 py-1 text-xs font-bold text-amber-800 hover:bg-amber-100 disabled:opacity-50"
                                >
                                  <RefreshCw size={12} />
                                  <span>ลองถาม AI อีกครั้ง</span>
                                </button>
                              )}
                              {!msg.actions?.some((a) => a.type === "copy") && idx > 0 && (
                                <button
                                  type="button"
                                  onClick={() => {
                                    navigator.clipboard.writeText(cleanContent);
                                    setCopiedIndex(idx);
                                    setTimeout(() => setCopiedIndex(null), 2000);
                                  }}
                                  className="ml-auto inline-flex items-center gap-1 rounded-lg px-2 py-1 text-[11px] font-bold text-slate-400 hover:bg-slate-100 hover:text-slate-700 transition"
                                >
                                  {copiedIndex === idx ? <Check size={12} className="text-emerald-600" /> : <Copy size={12} />}
                                  <span>{copiedIndex === idx ? "คัดลอกแล้ว" : "คัดลอก"}</span>
                                </button>
                              )}
                            </div>
                          </div>
                        )}
                      </div>
                    </div>
                    <span className="mt-1 px-1 text-[10px] text-slate-400 font-mono">
                      {msg.timestamp}
                    </span>
                  </div>
                    );
                  })}

                  {/* Progressive Streaming Bubble or Step-Aware Loading Indicator */}
                  {isAiLoading && streamingText ? (
                    <div className="flex items-end gap-2 max-w-[92%] justify-start mr-auto">
                      <div className="shrink-0 mb-1 select-none">
                        <CuteCareyAvatar type={mascotType} size={26} />
                      </div>
                      <div className="rounded-2xl rounded-bl-sm border border-slate-200/90 bg-white px-4 py-3 text-[13px] leading-[1.65] text-slate-800 shadow-2xs whitespace-pre-line">
                        {streamingText}
                        <span className="ml-1 inline-block h-3 w-1.5 animate-pulse rounded-xs bg-[#2F7D5B] align-middle" />
                      </div>
                    </div>
                  ) : isAiLoading ? (
                    <div className="flex items-center gap-2 text-xs text-slate-600 bg-white border border-slate-200 px-3.5 py-2 rounded-2xl w-fit shadow-2xs">
                      <RefreshCw size={13} className="animate-spin text-[#2F7D5B]" />
                      <span>{loadingPhaseText}</span>
                    </div>
                  ) : null}

                  {copiedIndex === 9999 && (
                    <div className="text-center text-xs font-bold text-emerald-700 bg-emerald-50 border border-emerald-200 py-1.5 rounded-xl">
                      ✓ คัดลอกข้อความเรียบร้อยแล้ว
                    </div>
                  )}

                  <div ref={messagesEndRef} />
                </div>

                {/* Dynamic Context Prompt Chips */}
                <div className="border-t border-slate-200/80 bg-white p-2.5">
                  <div className="flex items-center justify-between mb-1.5 px-1">
                    <span className="text-[11px] font-bold text-slate-500 flex items-center gap-1">
                      <Sparkles size={11} className="text-[#2F7D5B]" />
                      คำสั่งลัดแนะนำ:
                    </span>
                    <button
                      type="button"
                      onClick={() => setIsPromptLibraryOpen(true)}
                      className="text-[10px] font-bold text-[#2F7D5B] hover:text-[#1C342B]"
                    >
                      ดูคำสั่งทั้งหมด →
                    </button>
                  </div>

                  {/* Horizontal Scrollable Chips */}
                  <div className="flex items-center gap-1.5 overflow-x-auto pb-1 no-scrollbar">
                    {dynamicChips.map((chip) => (
                      <button
                        key={chip.id}
                        type="button"
                        onClick={() => handleSendAiMessage(chip.prompt)}
                        className="shrink-0 rounded-full border border-slate-200 bg-slate-50 hover:bg-[#E9F0EA] hover:border-[#2F7D5B]/40 hover:text-[#1C342B] px-3 py-1 text-xs font-semibold text-slate-700 transition-all active:scale-95"
                      >
                        {chip.label}
                      </button>
                    ))}
                  </div>

                  {/* Prompt Input Form */}
                  <form
                    onSubmit={(e) => {
                      e.preventDefault();
                      handleSendAiMessage();
                    }}
                    className="mt-2 flex items-center gap-1.5"
                  >
                    <input
                      type="text"
                      placeholder="พิมพ์คำถาม หรือคำสั่ง เช่น ร่างข้อความแจ้งผู้ปกครอง, สรุปข้อมูลห้องเรียน..."
                      value={aiInput}
                      onChange={(e) => setAiInput(e.target.value)}
                      disabled={isAiLoading}
                      className="min-h-11 flex-1 rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-base sm:text-sm text-slate-800 placeholder-slate-400 focus:border-[#2F7D5B] focus:outline-none shadow-2xs"
                    />
                    <button
                      type="submit"
                      aria-label="ส่งข้อความ"
                      disabled={isAiLoading || !aiInput.trim()}
                      className="grid h-11 w-11 shrink-0 place-items-center rounded-xl bg-[#1C342B] text-white shadow-xs hover:bg-[#2F7D5B] disabled:opacity-40 transition"
                    >
                      <Send size={15} />
                    </button>
                  </form>
                </div>
              </div>
            ) : (
              /* TAB 2: SUPPORT TICKETS (PRESERVED 100%) */
              <div className="p-4 flex-1">
                {notice ? (
                  <p className="mb-3 rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs font-bold text-amber-800">
                    {notice}
                  </p>
                ) : null}

                {mode === "list" ? (
                  <>
                    <button
                      className="flex w-full items-center gap-3 rounded-2xl bg-gradient-to-r from-cyan-500 to-sky-600 p-4 text-left text-white shadow-lg shadow-cyan-900/15"
                      onClick={() => setMode("new")}
                    >
                      <span className="grid h-10 w-10 place-items-center rounded-xl bg-white/20">
                        <Plus />
                      </span>
                      <span>
                        <strong className="block text-sm">
                          แจ้งปัญหาจากหน้านี้
                        </strong>
                        <small className="text-cyan-50">
                          แนบหน้า “{activeLabel}” ให้อัตโนมัติ
                        </small>
                      </span>
                    </button>

                    <div className="mt-4">
                      <p className="text-xs font-black uppercase text-slate-500 mb-2">
                        เรื่องของฉัน
                      </p>
                      {tickets.length === 0 ? (
                        <div className="rounded-2xl border-2 border-dashed border-slate-200 p-8 text-center text-xs font-bold text-slate-400">
                          ยังไม่มีเรื่องที่แจ้ง
                        </div>
                      ) : (
                        <div className="space-y-2">
                          {tickets.map((t) => (
                            <button
                              key={t.id}
                              onClick={() => openThread(t)}
                              className="w-full rounded-xl border border-slate-200 bg-white p-3 text-left shadow-xs hover:border-cyan-400 transition"
                            >
                              <div className="flex items-center justify-between">
                                <span className="text-xs font-bold text-cyan-700">
                                  {t.ticket_code}
                                </span>
                                <span className="text-[10px] rounded bg-slate-100 px-1.5 py-0.5 text-slate-600 font-bold">
                                  {statusLabel[t.status] || t.status}
                                </span>
                              </div>
                              <p className="mt-1 text-sm font-bold text-slate-800 truncate">
                                {t.subject}
                              </p>
                            </button>
                          ))}
                        </div>
                      )}
                    </div>
                  </>
                ) : mode === "new" ? (
                  <form onSubmit={handleCreateTicket} className="space-y-3">
                    <div>
                      <label className="block text-xs font-black text-slate-600 mb-1">
                        หัวข้อเรื่อง
                      </label>
                      <input
                        type="text"
                        required
                        value={subject}
                        onChange={(e) => setSubject(e.target.value)}
                        placeholder="สรุปปัญหาพอสังเขป..."
                        className="w-full rounded-xl border border-slate-300 p-2.5 text-xs text-slate-800 focus:outline-none focus:border-cyan-500"
                      />
                    </div>

                    <div>
                      <label className="block text-xs font-black text-slate-600 mb-1">
                        หมวดหมู่
                      </label>
                      <select
                        value={category}
                        onChange={(e) => setCategory(e.target.value)}
                        className="w-full rounded-xl border border-slate-300 p-2.5 text-xs text-slate-800 focus:outline-none"
                      >
                        {categories.map(([val, lbl]) => (
                          <option key={val} value={val}>
                            {lbl}
                          </option>
                        ))}
                      </select>
                    </div>

                    <div>
                      <label className="block text-xs font-black text-slate-600 mb-1">
                        รายละเอียด
                      </label>
                      <textarea
                        required
                        rows={4}
                        value={body}
                        onChange={(e) => setBody(e.target.value)}
                        placeholder="อธิบายสิ่งที่เกิดขึ้น หรือสิ่งที่ต้องการให้ช่วยเหลือ..."
                        className="w-full rounded-xl border border-slate-300 p-2.5 text-xs text-slate-800 focus:outline-none focus:border-cyan-500"
                      />
                    </div>

                    <div className="flex gap-2 pt-2">
                      <button
                        type="button"
                        onClick={() => setMode("list")}
                        className="flex-1 rounded-xl border border-slate-300 py-2.5 text-xs font-bold text-slate-600"
                      >
                        ยกเลิก
                      </button>
                      <button
                        type="submit"
                        disabled={busy}
                        className="flex-1 rounded-xl bg-cyan-600 py-2.5 text-xs font-bold text-white shadow-sm"
                      >
                        {busy ? "กำลังส่ง..." : "เปิดเรื่อง"}
                      </button>
                    </div>
                  </form>
                ) : (
                  /* Thread Mode */
                  <div className="flex flex-col h-full space-y-3">
                    <div className="flex items-center justify-between border-b pb-2">
                      <span className="text-xs font-bold text-slate-600">
                        {selected?.subject}
                      </span>
                      <button
                        type="button"
                        onClick={() => setMode("list")}
                        className="text-xs font-bold text-cyan-600"
                      >
                        กลับรายการ
                      </button>
                    </div>

                    <div className="flex-1 overflow-y-auto space-y-2">
                      {messages.map((m) => (
                        <div
                          key={m.id}
                          className={`rounded-xl p-3 text-xs ${
                            m.sender_role === "support"
                              ? "bg-cyan-50 text-cyan-900 ml-4"
                              : "bg-slate-100 text-slate-800 mr-4"
                          }`}
                        >
                          <p>{m.body}</p>
                        </div>
                      ))}
                    </div>

                    <form onSubmit={handleSendMessage} className="flex gap-1.5 pt-2">
                      <input
                        type="text"
                        value={body}
                        onChange={(e) => setBody(e.target.value)}
                        placeholder="พิมพ์ข้อความตอบกลับ..."
                        className="flex-1 rounded-xl border border-slate-300 px-3 py-2 text-xs"
                      />
                      <button
                        type="submit"
                        disabled={busy || !body.trim()}
                        className="rounded-xl bg-cyan-600 px-3 py-2 text-white"
                      >
                        <Send size={15} />
                      </button>
                    </form>
                  </div>
                )}
              </div>
            )}
          </div>

          {/* Modal: Gemini API Key & Model Configuration */}
          {isSettingsOpen && (
            <div className="absolute inset-0 z-30 flex flex-col bg-slate-50 text-slate-900 rounded-[28px] overflow-hidden">
              {/* Modal Header */}
              <div className="flex items-center justify-between px-5 py-4 border-b border-slate-200 bg-white shadow-xs">
                <div className="flex items-center gap-2.5">
                  <span className="grid h-8 w-8 place-items-center rounded-xl bg-amber-100 text-amber-700 shadow-2xs">
                    <Key size={17} />
                  </span>
                  <div>
                    <h3 className="text-sm font-black text-slate-900">
                      {isVip ? "ตั้งค่า Google Gemini AI" : "ตั้งค่าผู้ช่วย AI น้องแคร์"}
                    </h3>
                    <p className="text-[10px] text-slate-500 font-medium">
                      {isVip ? "ปรับแต่งคีย์และโมเดลตามต้องการ" : "ปรับตัวละครและคำลงท้าย · โหมด Free"}
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setIsSettingsOpen(false)}
                  className="rounded-xl p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700 transition"
                >
                  <X size={18} />
                </button>
              </div>

              <div className="flex-1 overflow-y-auto p-5 space-y-4 text-xs">
                {/* VIP Indicator */}
                {isVip ? (
                  <div className="rounded-xl border border-amber-200/80 bg-amber-50/90 p-3 text-amber-900 shadow-2xs">
                    <span className="font-black flex items-center gap-1.5 text-amber-800">
                      <Crown size={14} className="text-amber-600" />
                      <span>สิทธิ์การใช้งานระดับ VIP:</span>
                    </span>
                    <p className="mt-1 text-[11px] text-amber-700/90 leading-relaxed">
                      สามารถใส่ Google Gemini API Key เพื่อปลดล็อกการแชทวิเคราะห์ข้อมูลและการตอบคำถามอิสระ
                    </p>
                  </div>
                ) : (
                  <div className="rounded-xl border border-amber-200 bg-amber-50/90 p-3.5 text-amber-900 shadow-2xs">
                    <div className="flex items-start gap-2.5">
                      <Lock size={15} className="mt-0.5 shrink-0 text-amber-600" />
                      <div className="min-w-0 flex-1">
                        <p className="font-black text-amber-900">
                          การเชื่อมต่อ Google Gemini API Key เป็นสิทธิ์เฉพาะแพ็กเกจ VIP
                        </p>
                        <p className="mt-1 text-[11px] leading-relaxed text-amber-800/90">
                          บัญชี Free ยังคงปรับหน้าตามาสคอต คำลงท้าย และถามวิธีใช้งานระบบจากน้องแคร์ได้ตามปกติ หากต้องการปลดล็อก AI วิเคราะห์ข้อมูลเชิงลึก กรุณาอัปเกรดเป็น VIP
                        </p>
                        <button
                          type="button"
                          onClick={() => {
                            setIsSettingsOpen(false);
                            setOpen(false);
                            navigate("/app/package");
                          }}
                          className="mt-2.5 inline-flex items-center gap-1.5 rounded-xl bg-gradient-to-r from-amber-600 to-indigo-600 px-3.5 py-1.5 text-[11px] font-black text-white shadow-xs hover:from-amber-500 hover:to-indigo-500"
                        >
                          <Sparkles size={12} />
                          ดูรายละเอียดแพ็กเกจ VIP
                        </button>
                      </div>
                    </div>
                  </div>
                )}

                {/* Cute Mascot Selection */}
                <div className="rounded-2xl border border-[#DCE3D7] bg-gradient-to-b from-[#FAFBF8] via-white to-[#E9F0EA]/40 p-3.5 shadow-2xs space-y-2.5">
                  <div className="flex items-center justify-between">
                    <label className="font-black text-xs text-slate-800 flex items-center gap-1.5">
                      <Palette size={14} className="text-[#2F7D5B]" />
                      <span>เลือกตัวละครน้องแคร์ (มาสคอตผู้ช่วย):</span>
                    </label>
                    <span className="inline-flex items-center gap-1.5 text-[10px] font-bold text-[#1C342B] bg-[#E9F0EA] px-2 py-0.5 rounded-full border border-[#DCE3D7]">
                      <CuteCareyAvatar type={mascotType} size={15} />
                      <span>{currentMascot.name}</span>
                    </span>
                  </div>
                  <p className="text-[11px] text-slate-500 leading-snug">
                    คลิกเปลี่ยนหน้าตาของน้องแคร์ได้ตามใจชอบ พร้อมแสดงผลทันทีทั้งปุ่มลอยและในแชทค่ะ
                  </p>
                  <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 pt-0.5">
                    {MASCOT_OPTIONS.map((m) => (
                      <button
                        key={m.id}
                        type="button"
                        onClick={() => handleSelectMascot(m.id)}
                        className={`flex items-center gap-2 rounded-xl border p-2 text-left transition-all ${
                          mascotType === m.id
                            ? "border-[#2F7D5B] bg-[#E9F0EA] text-[#1C342B] shadow-xs ring-2 ring-[#2F7D5B]/30 font-bold"
                            : "border-slate-200 bg-white text-slate-700 hover:bg-slate-50 hover:border-slate-300"
                        }`}
                      >
                        <CuteCareyAvatar type={m.id} size={32} />
                        <div className="min-w-0 flex-1">
                          <div className="text-xs truncate">
                            {m.name}
                          </div>
                          <div className="text-[9px] text-slate-400 truncate">
                            {m.description.split(" ")[0]}
                          </div>
                        </div>
                      </button>
                    ))}
                  </div>
                </div>

                {/* Polite Ending & Teacher Tone Setting */}
                <div className="rounded-2xl border border-[#DCE3D7] bg-gradient-to-b from-[#FAFBF8] via-white to-[#F6F7F3] p-3.5 shadow-2xs space-y-2.5">
                  <div className="flex items-center justify-between">
                    <label className="font-black text-xs text-slate-800 flex items-center gap-1.5">
                      <MessageCircle size={14} className="text-[#2F7D5B]" />
                      <span>คำลงท้ายสำหรับคุณครู (ร่างข้อความ/แชท):</span>
                    </label>
                    <span className="inline-flex items-center gap-1 text-[10px] font-bold text-[#1C342B] bg-[#E9F0EA] px-2 py-0.5 rounded-full border border-[#DCE3D7]">
                      {politeEnding === 'male' ? 'ครับ / นะครับ' : politeEnding === 'female' ? 'ค่ะ / นะคะ' : 'สุภาพเป็นกลาง'}
                    </span>
                  </div>
                  <p className="text-[11px] text-slate-500 leading-snug">
                    กำหนดให้ AI ใช้คำลงท้ายที่ตรงกับคุณครู เมื่อช่วยร่างข้อความส่งผู้ปกครอง สมุดพก และตอบคำถาม
                  </p>
                  <div className="grid grid-cols-3 gap-2 pt-0.5">
                    <button
                      type="button"
                      onClick={() => handleSelectPoliteEnding('female')}
                      className={`flex flex-col items-center justify-center gap-1 rounded-xl border p-2.5 text-center transition-all cursor-pointer ${
                        politeEnding === 'female'
                          ? 'border-rose-400 bg-rose-50/90 text-rose-950 shadow-xs ring-2 ring-rose-300 font-bold'
                          : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
                      }`}
                    >
                      <UserRoundCheck size={20} className={politeEnding === 'female' ? 'text-rose-600' : 'text-slate-400'} />
                      <span className="text-xs font-bold">ครูผู้หญิง</span>
                      <span className="text-[9px] text-rose-600 bg-rose-100/80 px-1.5 py-0.2 rounded-full font-bold">ค่ะ / นะคะ</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => handleSelectPoliteEnding('male')}
                      className={`flex flex-col items-center justify-center gap-1 rounded-xl border p-2.5 text-center transition-all cursor-pointer ${
                        politeEnding === 'male'
                          ? 'border-[#2F7D5B] bg-[#E9F0EA] text-[#1C342B] shadow-xs ring-2 ring-[#2F7D5B]/30 font-bold'
                          : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
                      }`}
                    >
                      <User size={20} className={politeEnding === 'male' ? 'text-[#2F7D5B]' : 'text-slate-400'} />
                      <span className="text-xs font-bold">ครูผู้ชาย</span>
                      <span className="text-[9px] text-[#2F7D5B] bg-[#E9F0EA] px-1.5 py-0.2 rounded-full font-bold">ครับ / นะครับ</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => handleSelectPoliteEnding('neutral')}
                      className={`flex flex-col items-center justify-center gap-1 rounded-xl border p-2.5 text-center transition-all cursor-pointer ${
                        politeEnding === 'neutral'
                          ? 'border-sky-500 bg-sky-50/90 text-sky-950 shadow-xs ring-2 ring-sky-300 font-bold'
                          : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
                      }`}
                    >
                      <Award size={20} className={politeEnding === 'neutral' ? 'text-sky-600' : 'text-slate-400'} />
                      <span className="text-xs font-bold">ทางการ / กลาง</span>
                      <span className="text-[9px] text-slate-500 bg-slate-100 px-1.5 py-0.2 rounded-full font-bold">ตามบริบท</span>
                    </button>
                  </div>
                </div>

                {isVip ? (
                  <>
                {/* Scope Selection */}
                <div>
                  <label className="block font-bold text-slate-700 mb-1.5">
                    ขอบเขตการใช้ Key
                  </label>
                  <div className="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      onClick={() => handleSelectScope("workspace")}
                      className={`rounded-xl border p-2.5 text-left transition ${
                        keyScope === "workspace"
                          ? "border-[#2F7D5B] bg-[#E9F0EA] text-[#1C342B] font-bold shadow-2xs ring-1 ring-[#2F7D5B]"
                          : "border-slate-200 bg-white text-slate-600 hover:bg-slate-100/60"
                      }`}
                    >
                      <span className="flex items-center gap-1.5 text-xs font-bold text-slate-800">
                        <School size={13} className="text-[#2F7D5B]" />
                        <span>Key โรงเรียน</span>
                      </span>
                      <span className="text-[10px] text-slate-500 font-normal">
                        ครูทุกคนในโรงเรียนใช้ร่วมกัน
                      </span>
                    </button>

                    <button
                      type="button"
                      onClick={() => handleSelectScope("personal")}
                      className={`rounded-xl border p-2.5 text-left transition ${
                        keyScope === "personal"
                          ? "border-[#2F7D5B] bg-[#E9F0EA] text-[#1C342B] font-bold shadow-2xs ring-1 ring-[#2F7D5B]"
                          : "border-slate-200 bg-white text-slate-600 hover:bg-slate-100/60"
                      }`}
                    >
                      <span className="flex items-center gap-1.5 text-xs font-bold text-slate-800">
                        <User size={13} className="text-[#2F7D5B]" />
                        <span>Key ส่วนตัว</span>
                      </span>
                      <span className="text-[10px] text-slate-500 font-normal">
                        ใช้เฉพาะบัญชีของคุณคนเดียว
                      </span>
                    </button>
                  </div>
                </div>

                {/* API Key Input */}
                <div>
                  <div className="flex items-center justify-between mb-1.5">
                    <label className="flex items-center gap-1.5 font-bold text-slate-700">
                      {keyScope === "workspace" ? (
                        <>
                          <School size={13} className="text-[#2F7D5B]" />
                          <span>Google Gemini API Key ของโรงเรียน</span>
                        </>
                      ) : (
                        <>
                          <User size={13} className="text-[#2F7D5B]" />
                          <span>Google Gemini API Key ส่วนตัว</span>
                        </>
                      )}
                    </label>
                    <span className="text-[9px] font-bold text-indigo-600 bg-indigo-50 px-1.5 py-0.2 rounded border border-indigo-100">
                      {keyScope === "workspace" ? "บันทึกแยกใน Workspace" : "บันทึกแยกใน Profile"}
                    </span>
                  </div>
                  <input
                    type="password"
                    placeholder={
                      keyScope === "workspace"
                        ? "ใส่ API Key สำหรับแชร์ครูทั้งโรงเรียน (AIzaSy...)"
                        : "ใส่ API Key สำหรับใช้งานส่วนตัวคนเดียว (AIzaSy...)"
                    }
                    value={customKeyInput}
                    onChange={(e) => setCustomKeyInput(e.target.value)}
                    className="w-full rounded-xl border border-slate-300 bg-white p-2.5 text-xs text-slate-900 font-mono placeholder-slate-400 focus:border-indigo-500 focus:ring-1 focus:ring-indigo-500 focus:outline-none shadow-2xs"
                  />
                  <p className="mt-1 text-[10px] text-slate-500">
                    รับ API Key ฟรีได้จาก{" "}
                    <a
                      href="https://aistudio.google.com/app/apikey"
                      target="_blank"
                      rel="noreferrer"
                      className="text-indigo-600 hover:text-indigo-700 font-semibold underline"
                    >
                      Google AI Studio (คลิก)
                    </a>
                  </p>
                </div>

                {/* Model Selection (Auto vs Manual) */}
                <div>
                  <div className="flex items-center justify-between mb-1.5">
                    <label className="block font-bold text-slate-700">
                      โหมดการเลือกโมเดล AI
                    </label>
                    <span className="inline-flex items-center gap-1 text-[10px] font-bold text-[#2F7D5B]">
                      {selectedModel === 'auto' ? (
                        <>
                          <Sparkles size={11} />
                          <span>โหมดสลับอัตโนมัติ</span>
                        </>
                      ) : (
                        <>
                          <Sliders size={11} />
                          <span>โหมดเลือกเอง</span>
                        </>
                      )}
                    </span>
                  </div>

                  {/* Mode Tabs */}
                  <div className="grid grid-cols-2 gap-1.5 p-1 bg-slate-100 rounded-xl mb-3">
                    <button
                      type="button"
                      onClick={() => setSelectedModel('auto')}
                      className={`flex items-center justify-center gap-1.5 py-2 px-3 rounded-lg text-xs font-bold transition ${
                        selectedModel === 'auto'
                          ? 'bg-white text-[#1C342B] shadow-xs ring-1 ring-[#DCE3D7]'
                          : 'text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      <Sparkles size={13} className="text-[#2F7D5B]" />
                      <span>สลับอัตโนมัติ (Auto)</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        if (selectedModel === 'auto') {
                          setSelectedModel('gemini-3.5-flash');
                        }
                      }}
                      className={`flex items-center justify-center gap-1.5 py-2 px-3 rounded-lg text-xs font-bold transition ${
                        selectedModel !== 'auto'
                          ? 'bg-white text-[#1C342B] shadow-xs ring-1 ring-[#DCE3D7]'
                          : 'text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      <Sliders size={13} className="text-[#2F7D5B]" />
                      <span>เลือกโมเดลเอง (Manual)</span>
                    </button>
                  </div>

                  {/* Auto Mode UI */}
                  {selectedModel === 'auto' ? (
                    <div className="rounded-xl border border-[#DCE3D7] bg-[#E9F0EA]/70 p-3 text-[#1C342B] space-y-2.5">
                      <div className="flex items-center justify-between">
                        <span className="font-bold text-xs flex items-center gap-1.5 text-[#1C342B]">
                          <Bot size={14} className="text-[#2F7D5B]" />
                          <span>Auto Model Cascade (แนะนำสูงสุด)</span>
                        </span>
                        <span className="text-[9px] font-black text-[#2F7D5B] bg-white/90 px-2 py-0.5 rounded-full border border-[#DCE3D7]">
                          Zero Downtime
                        </span>
                      </div>
                      <p className="text-[11px] text-[#5A6F64] leading-relaxed">
                        ระบบจะเริ่มจากโมเดลที่ฉลาดที่สุด และสลับรุ่นสำรองให้อัตโนมัติทันทีเมื่อโควตาเต็ม ไม่สะดุด:
                      </p>
                      <div className="space-y-1.5 text-[11px] bg-white/80 rounded-xl p-2.5 border border-[#DCE3D7] shadow-2xs">
                        <div className="flex items-center justify-between font-bold text-slate-800">
                          <span className="flex items-center gap-1.5">
                            <Award size={12} className="text-[#D98B26]" />
                            <span>1. Gemini 2.5 Flash / 3.6 Flash</span>
                          </span>
                          <span className="text-[9px] text-[#1C342B] bg-[#E9F0EA] px-1.5 py-0.2 rounded font-bold">Google แนะนำล่าสุด</span>
                        </div>
                        <div className="text-[10px] text-slate-400 pl-5">↓ สลับอัตโนมัติเมื่อจำเป็น</div>
                        <div className="flex items-center justify-between font-bold text-slate-800">
                          <span className="flex items-center gap-1.5">
                            <Sparkles size={12} className="text-[#2F7D5B]" />
                            <span>2. Gemini 2.5 Flash Lite / 3.5 Flash</span>
                          </span>
                          <span className="text-[9px] text-amber-700 bg-amber-100/90 px-1.5 py-0.2 rounded font-bold">เร็ว ละเอียด</span>
                        </div>
                        <div className="text-[10px] text-slate-400 pl-5">↓ สลับสำรอง</div>
                        <div className="flex items-center justify-between font-bold text-slate-800">
                          <span className="flex items-center gap-1.5">
                            <Zap size={12} className="text-[#2D72A3]" />
                            <span>3. Gemini 2.0 Flash / 2.5 Pro</span>
                          </span>
                          <span className="text-[9px] text-emerald-700 bg-emerald-100/90 px-1.5 py-0.2 rounded font-bold">สำรองสากล ไม่สะดุด</span>
                        </div>
                      </div>
                    </div>
                  ) : (
                    /* Manual Selection UI */
                    <div className="space-y-2">
                      <p className="text-[11px] text-slate-600 mb-1">
                        คลิกเลือกรุ่นโมเดลที่ต้องการเจาะจงใช้งานด้วยตนเอง:
                      </p>
                      <div className="space-y-2">
                        {MANUAL_GEMINI_MODELS.map((m) => (
                          <label
                            key={m.id}
                            className={`flex items-start gap-2.5 rounded-xl border p-2.5 cursor-pointer transition ${
                              selectedModel === m.id
                                ? "border-[#2F7D5B] bg-[#E9F0EA]/70 text-[#1C342B] shadow-2xs ring-1 ring-[#2F7D5B]/40"
                                : "border-slate-200 bg-white text-slate-600 hover:bg-slate-50"
                            }`}
                          >
                            <input
                              type="radio"
                              name="ai_model"
                              checked={selectedModel === m.id}
                              onChange={() => setSelectedModel(m.id)}
                              className="mt-0.5 text-[#2F7D5B] focus:ring-[#2F7D5B]"
                            />
                            <div className="flex-1 min-w-0">
                              <div className="flex items-center justify-between">
                                <span className="font-bold text-xs text-slate-900">
                                  {m.name}
                                </span>
                                <span className="text-[9px] font-bold text-[#1C342B] bg-[#E9F0EA] px-1.5 py-0.2 rounded border border-[#DCE3D7]">
                                  {m.tag}
                                </span>
                              </div>
                              <p className="text-[10px] text-slate-500 mt-0.5 leading-snug">
                                {m.description}
                              </p>
                              <div className="mt-1.5 flex flex-wrap items-center gap-1.5 text-[10px] text-slate-600">
                                <span className="inline-flex items-center gap-1 bg-slate-100 border border-slate-200/80 px-1.5 py-0.2 rounded font-medium">
                                  <Zap size={10} className="text-[#D98B26]" />
                                  <span>{m.speed}</span>
                                </span>
                                <span className="inline-flex items-center gap-1 bg-[#E9F0EA]/70 text-[#1C342B] border border-[#DCE3D7] px-1.5 py-0.2 rounded font-bold">
                                  <BarChart3 size={10} className="text-[#2F7D5B]" />
                                  <span>{m.quota}</span>
                                </span>
                              </div>
                            </div>
                          </label>
                        ))}
                      </div>

                      {/* Fallback Toggle in Manual Mode */}
                      <label className="flex items-center gap-2 mt-2 p-2.5 rounded-xl bg-slate-50 border border-slate-200 cursor-pointer hover:bg-slate-100/70 transition">
                        <input
                          type="checkbox"
                          checked={allowFallback}
                          onChange={(e) => setAllowFallback(e.target.checked)}
                          className="rounded text-[#2F7D5B] focus:ring-[#2F7D5B]"
                        />
                        <span className="text-[11px] text-slate-700 font-medium leading-tight">
                          เปิดการสลับรุ่นสำรองอัตโนมัติหากโควตารุ่นนี้เต็ม (ป้องกันติด Error 429)
                        </span>
                      </label>
                    </div>
                  )}
                </div>

                {/* Test Result Message */}
                {testResult && (
                  <div
                    className={`rounded-xl p-3 text-xs font-bold ${
                      testResult.success
                        ? "bg-emerald-50 text-emerald-800 border border-emerald-200"
                        : "bg-rose-50 text-rose-800 border border-rose-200"
                    }`}
                  >
                    <div>{testResult.message}</div>
                    {!testResult.success && (testResult.message.includes('quota') || testResult.message.includes('Quota') || testResult.message.includes('429')) && (
                      <div className="mt-1.5 pt-1.5 border-t border-rose-200/80 text-[11px] font-normal text-rose-700 leading-relaxed flex items-start gap-1.5">
                        <Lightbulb size={13} className="shrink-0 mt-0.5 text-amber-600" />
                        <span>
                          <strong>คำแนะนำ:</strong> โควตารายวันของโมเดลนี้เต็มแล้ว (เช่น 20 ครั้ง/วัน) คุณครูสามารถเลือกโหมด <strong>Auto Model (สลับอัตโนมัติ)</strong> หรือเลือกโมเดลอื่นที่มีโควตาว่าง เช่น <strong>Gemini 2.5 Flash / Lite</strong> ได้ทันทีค่ะ
                        </span>
                      </div>
                    )}
                  </div>
                )}
                  </>
                ) : null}
              </div>

              {/* Settings Action Buttons Footer */}
              <div className="flex gap-2 p-4 border-t border-slate-200 bg-white shadow-xs">
                {isVip ? (
                  <>
                    {customKeyInput.trim() && (
                      <button
                        type="button"
                        onClick={handleDeleteKey}
                        title="ลบ Key นี้ออกจากระบบ"
                        className="rounded-xl border border-rose-200 bg-rose-50 px-3 py-2.5 text-xs font-bold text-rose-700 hover:bg-rose-100 hover:border-rose-300 transition shadow-2xs flex items-center gap-1 shrink-0"
                      >
                        <Trash2 size={14} />
                        <span>ลบ Key</span>
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={handleTestKey}
                      disabled={isTesting || !customKeyInput.trim()}
                      className="rounded-xl border border-slate-300 bg-white px-3.5 py-2.5 text-xs font-bold text-slate-700 hover:bg-slate-50 transition shadow-2xs"
                    >
                      {isTesting ? "กำลังตรวจ..." : "ทดสอบ"}
                    </button>
                    <button
                      type="button"
                      onClick={handleSaveConfig}
                      className="flex-1 rounded-xl bg-[#1C342B] hover:bg-[#2F7D5B] py-2.5 text-xs font-bold text-white shadow-sm transition"
                    >
                      บันทึกการตั้งค่า
                    </button>
                  </>
                ) : (
                  <button
                    type="button"
                    onClick={() => setIsSettingsOpen(false)}
                    className="flex-1 rounded-xl bg-[#1C342B] hover:bg-[#2F7D5B] py-2.5 text-xs font-bold text-white shadow-sm transition"
                  >
                    เสร็จสิ้น
                  </button>
                )}
              </div>
            </div>
          )}

          {/* Modal: Categorized Prompt Library */}
          {isPromptLibraryOpen && (
            <div className="absolute inset-0 z-30 flex flex-col bg-[#F6F7F3] text-[#1C342B] rounded-[28px] overflow-hidden">
              {/* Modal Header */}
              <div className="flex items-center justify-between px-5 py-4 border-b border-[#DCE3D7] bg-white shadow-xs">
                <div className="flex items-center gap-2.5">
                  <span className="grid h-8 w-8 place-items-center rounded-xl bg-amber-100 text-amber-700 shadow-2xs">
                    <Sparkles size={17} />
                  </span>
                  <div>
                    <h3 className="text-sm font-black text-[#1C342B]">คลังคำสั่งลัดสำเร็จรูป</h3>
                    <p className="text-[10px] text-[#5A6F64] font-medium">แตะคำสั่งที่ต้องการเพื่อให้ AI ช่วยร่างข้อความทันที</p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setIsPromptLibraryOpen(false)}
                  className="rounded-xl p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700 transition"
                >
                  <X size={18} />
                </button>
              </div>

              <div className="flex-1 overflow-y-auto p-5 space-y-4 text-xs">
                {visiblePromptCategories.map((cat) => (
                  <div key={cat.id} className="space-y-2">
                    <div className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-[#E9F0EA] border border-[#DCE3D7] text-[#1C342B] font-bold text-xs">
                      <span className="h-1.5 w-1.5 rounded-full bg-[#2F7D5B]" />
                      <span>{cat.name}</span>
                    </div>
                    <div className="space-y-1.5 pl-1">
                      {cat.prompts.map((p) => (
                        <button
                          key={p.id}
                          type="button"
                          onClick={() => {
                            setIsPromptLibraryOpen(false);
                            handleSendAiMessage(p.prompt);
                          }}
                          className="w-full text-left rounded-xl border border-[#DCE3D7] bg-white p-3 hover:border-[#2F7D5B] hover:bg-[#E9F0EA]/40 hover:shadow-xs transition group shadow-2xs"
                        >
                          <span className="font-bold block text-[#1C342B] text-xs sm:text-sm group-hover:text-[#2F7D5B] transition-colors">
                            {p.label}
                          </span>
                          <span className="text-[11px] text-[#5A6F64] line-clamp-1 mt-1 group-hover:text-slate-700">
                            {p.prompt}
                          </span>
                        </button>
                      ))}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </section>
      ) : null}

      {/* Floating Toggle Button with Glowing Cute Mascot (Tablet/Desktop uses floating launcher, mobile uses Center Dock Button) */}
      <button
        aria-expanded={open}
        aria-label="ผู้ช่วยครูอัจฉริยะและติดต่อผู้ดูแลระบบ"
        className="group relative ml-auto hidden md:grid h-15 w-15 place-items-center rounded-full border-2 border-white/70 bg-gradient-to-br from-[#8CC6A7] via-[#2F7D5B] to-[#1C342B] p-0.5 text-white shadow-xl shadow-[#1C342B]/30 transition-all duration-300 hover:-translate-y-1.5 hover:scale-105 hover:shadow-[#2F7D5B]/40 active:scale-95 cursor-pointer pointer-events-auto"
        onClick={() => setOpen((value) => !value)}
      >
        {/* Subtle hover aura ring */}
        <span className="absolute -inset-1 rounded-full bg-gradient-to-r from-[#8CC6A7] via-[#2F7D5B] to-[#D98B26] opacity-40 blur-xs group-hover:opacity-90 transition-opacity" />

        <div className="relative z-10 grid h-full w-full place-items-center rounded-full bg-gradient-to-br from-[#2F7D5B] via-[#256649] to-[#1C342B] shadow-inner overflow-hidden">
          {open ? (
            <X size={26} className="text-white drop-shadow" />
          ) : (
            <div className="relative grid place-items-center">
              <CuteCareyAvatar type={mascotType} size={38} className="drop-shadow-sm" />
              <Sparkles
                size={13}
                className="absolute -top-1 -right-1 text-[#F5B95D] drop-shadow transition-transform group-hover:scale-125"
              />
            </div>
          )}
        </div>

        {unreadCount ? (
          <span className="absolute -right-1 -top-1 z-20 grid h-6 min-w-6 place-items-center rounded-full border-2 border-white bg-rose-500 px-1 text-[10px] font-black text-white shadow">
            {unreadCount}
          </span>
        ) : null}

        {/* Illuminated AI Mini Badge */}
        <span className="absolute -bottom-1 z-20 rounded-full bg-[#1C342B] px-2 py-0.5 text-[9px] font-black uppercase tracking-wider text-[#BCE0CE] shadow-md border border-white/60">
          AI
        </span>

        {/* Floating Tooltip Bubble with Pointer Arrow (Only appears on hover, never blocks buttons) */}
        {!open && (
          <div className="pointer-events-none absolute right-full mr-3 hidden md:flex opacity-0 group-hover:opacity-100 items-center gap-2 rounded-2xl border border-[#DCE3D7] bg-white/95 px-3.5 py-2 text-xs font-black text-[#1C342B] shadow-2xl backdrop-blur-md whitespace-nowrap transition-all duration-200">
            <CuteCareyAvatar type={mascotType} size={20} />
            <span className="text-[#1C342B]">
              มีอะไรให้{currentMascot.name}ช่วยไหม{politeEnding === "male" ? "ครับ" : "คะ"}?
            </span>
            <span className="absolute -right-1.5 top-1/2 -translate-y-1/2 border-4 border-transparent border-l-white/95" />
          </div>
        )}
      </button>
    </div>
  );
}
