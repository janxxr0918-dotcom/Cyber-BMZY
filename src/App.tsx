import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { User } from 'firebase/auth';
import {
  PanelLeft,
  Download,
  FileDown,
  Maximize2,
  Minimize2,
  AlertCircle,
  CheckCircle2,
  Users,
  FolderOpen,
  Smartphone,
  Columns2,
  Code2,
  Eye,
} from 'lucide-react';
import {
  COMPILER_ENGINES,
  DEFAULT_COMPILER_CONFIG,
  compileLatex,
  type CompilerConfig,
  type LatexDiagnostic,
} from './utils/latexEngine';
import {
  LocalFolderError,
  buildProjectFileMap,
  connectNativeLocalFolder,
  createFileInNativeFolder,
  createSampleMultiFileWorkspace,
  disposeWorkspaceAssets,
  mountFilesFromFileList,
  refreshNativeLocalFolder,
  writeLocalFileToDisk,
  type LocalWorkspace,
} from './utils/localWorkspace';
import { LATEX_TEMPLATES, type LatexTemplate } from './data/templates';
import { DEFAULT_SKIN, getAccentPreset, type WorkspaceSkin } from './data/themes';
import {
  deleteCloudDocument,
  loadUserThemePrefs,
  registerWithEmail,
  resendVerificationEmail,
  resetPasswordWithEmail,
  saveCloudDocument,
  saveUserThemePrefs,
  signInWithEmail,
  signInWithGoogle,
  signOutUser,
  subscribeAuth,
  subscribeUserDocuments,
} from './services/firebase';
import {
  formatFirebaseAuthError,
  parseWorkspaceBackup,
  serializeWorkspaceBackup,
} from './utils/workspaceBackup';
import { useCollaboration } from './hooks/useCollaboration';
import { FluidBackdrop } from './components/FluidBackdrop';
import { Sidebar, type WorkspaceDoc } from './components/Sidebar';
import {
  LatexEditorPane,
  type CitationOption,
  type LatexEditorHandle,
  type WorkspaceImageAsset,
} from './components/LatexEditorPane';
import { PreviewPane, type PreviewPaneHandle } from './components/PreviewPane';
import { ErrorBoundary } from './components/ErrorBoundary';
import {
  OfflineIndicator,
  PWAInstallButton,
  PWAUpdateBanner,
} from './components/PWAInstallButton';
import { usePWAUpdate } from './hooks/usePWAUpdate';
import { DiagnosticsDrawer } from './components/DiagnosticsDrawer';
import { TemplateGalleryModal } from './components/TemplateGalleryModal';
import { ThemeStudioModal } from './components/ThemeStudioModal';
import { CollabModal } from './components/CollabModal';
import { CompilerSettingsModal } from './components/CompilerSettingsModal';
import { ReferenceManagerModal } from './components/ReferenceManagerModal';
import { MathQuickRefModal } from './components/MathQuickRefModal';
import { RemoteControlModal } from './components/RemoteControlModal';
import { MobileRemoteView } from './components/MobileRemoteView';
import { AuthModal } from './components/AuthModal';
import { useDesktopRemoteControl } from './hooks/useRemoteControl';
import {
  generatePairingCode,
  injectPackageIntoPreamble,
  sanitizePairingCode,
  type RemoteCommandPayload,
} from './utils/preambleManager';
import {
  extractReferencesFromLatexSource,
  injectBibliographyIntoLatex,
  parseBibtexToReferences,
  type CitationStyle,
  type ReferenceItem,
} from './utils/referenceEngine';
import type { VoiceWorkspaceAction } from './utils/speechLatexEngine';

const STORAGE_DOCS_KEY = 'luminatex_docs_v1';
const STORAGE_SKIN_KEY = 'luminatex_skin_v2';
const STORAGE_COMPILER_KEY = 'luminatex_compiler_v1';
const STORAGE_REFS_KEY = 'luminatex_refs_v1';
const STORAGE_CITE_STYLE_KEY = 'luminatex_cite_style_v1';

function createSeedDocuments(): WorkspaceDoc[] {
  const now = Date.now();
  return [
    {
      id: 'doc_ctex_demo',
      title: '基于自适应傅里叶神经算子的偏微分方程求解',
      content: LATEX_TEMPLATES[0].content,
      templateId: LATEX_TEMPLATES[0].id,
      updatedAtMs: now,
      syncedToCloud: false,
    },
    {
      id: 'doc_beamer_demo',
      title: '下一代沉浸式科研排版系统汇报',
      content: LATEX_TEMPLATES[3].content,
      templateId: LATEX_TEMPLATES[3].id,
      updatedAtMs: now - 3600_000,
      syncedToCloud: false,
    },
  ];
}

function loadInitialDocuments(): WorkspaceDoc[] {
  try {
    const raw = localStorage.getItem(STORAGE_DOCS_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed) && parsed.length > 0) {
        return parsed;
      }
    }
  } catch {
    // Fallback to deterministic seed
  }
  return createSeedDocuments();
}

function loadInitialSkin(): WorkspaceSkin {
  try {
    const raw = localStorage.getItem(STORAGE_SKIN_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      return {
        ...DEFAULT_SKIN,
        ...parsed,
        localWallpaperObjectUrl: undefined,
        localWallpaperIsVideo: false,
      };
    }
  } catch {
    // Fallback to default deep obsidian skin
  }
  return DEFAULT_SKIN;
}

function loadInitialCompilerConfig(): CompilerConfig {
  try {
    const raw = localStorage.getItem(STORAGE_COMPILER_KEY);
    if (raw) {
      return { ...DEFAULT_COMPILER_CONFIG, ...JSON.parse(raw) };
    }
  } catch {
    // Fallback to default compiler config
  }
  return DEFAULT_COMPILER_CONFIG;
}

function loadInitialReferences(): ReferenceItem[] {
  try {
    const raw = localStorage.getItem(STORAGE_REFS_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) return parsed;
    }
  } catch {
    // Ignore storage errors
  }
  return [];
}

function loadInitialCitationStyle(): CitationStyle {
  try {
    const raw = localStorage.getItem(STORAGE_CITE_STYLE_KEY);
    if (raw === 'ieee' || raw === 'gbt7714' || raw === 'acm' || raw === 'apa') {
      return raw;
    }
  } catch {
    // Ignore
  }
  return 'ieee';
}

const STORAGE_REMOTE_CODE_KEY = 'luminatex_remote_code_v1';

function loadOrCreatePairingCode(): string {
  try {
    const existing = sessionStorage.getItem(STORAGE_REMOTE_CODE_KEY);
    if (existing && /^[A-Z0-9]{4,12}$/.test(existing)) {
      return existing;
    }
    const fresh = generatePairingCode();
    sessionStorage.setItem(STORAGE_REMOTE_CODE_KEY, fresh);
    return fresh;
  } catch {
    return generatePairingCode();
  }
}

export default function App() {
  const remoteCodeParam = useMemo(() => {
    if (typeof window === 'undefined') return '';
    const raw = new URLSearchParams(window.location.search).get('remote');
    return raw ? sanitizePairingCode(raw) : '';
  }, []);

  if (remoteCodeParam.length >= 4) {
    return <MobileRemoteView initialCode={remoteCodeParam} />;
  }

  return <DesktopWorkspace />;
}

function DesktopWorkspace() {
  const [documents, setDocuments] = useState<WorkspaceDoc[]>(loadInitialDocuments);
  const [activeDocId, setActiveDocId] = useState<string>(() => loadInitialDocuments()[0].id);
  const [skin, setSkin] = useState<WorkspaceSkin>(loadInitialSkin);
  const [compilerConfig, setCompilerConfig] = useState<CompilerConfig>(loadInitialCompilerConfig);
  const [references, setReferences] = useState<ReferenceItem[]>(loadInitialReferences);
  const [citationStyle, setCitationStyle] = useState<CitationStyle>(loadInitialCitationStyle);

  // Local folder / multi-file workspace state + standalone uploaded images
  const [localWorkspace, setLocalWorkspace] = useState<LocalWorkspace | null>(null);
  const [activeLocalFilePath, setActiveLocalFilePath] = useState<string | null>(null);
  const [uploadedImages, setUploadedImages] = useState<WorkspaceImageAsset[]>([]);
  const uploadedImagesRef = useRef<WorkspaceImageAsset[]>([]);
  uploadedImagesRef.current = uploadedImages;

  useEffect(() => {
    return () => {
      for (const img of uploadedImagesRef.current) {
        URL.revokeObjectURL(img.objectUrl);
      }
    };
  }, []);

  // Manual compile snapshot (used when autoCompile === false)
  const [manualCompileRevision, setManualCompileRevision] = useState(0);
  const [compiledSnapshot, setCompiledSnapshot] = useState<{
    source: string;
    projectFiles?: ReturnType<typeof buildProjectFileMap>;
    mainFileName?: string;
    config: CompilerConfig;
  } | null>(null);

  // Workspace UI states
  const [sidebarOpen, setSidebarOpen] = useState(
    () => (typeof window !== 'undefined' ? window.innerWidth >= 1280 : true),
  );
  const [zenMode, setZenMode] = useState(false);
  const [workspaceView, setWorkspaceView] = useState<'split' | 'editor' | 'preview'>('split');
  const [previewZoom, setPreviewZoom] = useState(100);

  // Auto-collapse sidebar when viewport shrinks below 1280px so editor & preview keep ample width
  useEffect(() => {
    const handleResize = () => {
      if (window.innerWidth < 1280) {
        setSidebarOpen(false);
      }
    };
    window.addEventListener('resize', handleResize);
    return () => window.removeEventListener('resize', handleResize);
  }, []);
  const [scrollSyncEnabled, setScrollSyncEnabled] = useState(true);
  const [activeEditorLine, setActiveEditorLine] = useState(1);
  const [diagnosticsOpen, setDiagnosticsOpen] = useState(false);
  const [diagnosticsTab, setDiagnosticsTab] = useState<'diagnostics' | 'log'>('diagnostics');
  const [templatesOpen, setTemplatesOpen] = useState(false);
  const [referencesOpen, setReferencesOpen] = useState(false);
  const [mathQuickRefOpen, setMathQuickRefOpen] = useState(false);
  const [remoteModalOpen, setRemoteModalOpen] = useState(false);
  const [remotePairingCode, setRemotePairingCode] = useState<string>(loadOrCreatePairingCode);
  const [themeStudioOpen, setThemeStudioOpen] = useState(false);
  const [compilerModalOpen, setCompilerModalOpen] = useState(false);
  const [authModalOpen, setAuthModalOpen] = useState(false);
  const pwaUpdate = usePWAUpdate();
  const [collabOpen, setCollabOpen] = useState(false);
  const [toastMessage, setToastMessage] = useState<string | null>(null);

  // AI Syntax Check state
  const [aiDiagnostics, setAiDiagnostics] = useState<LatexDiagnostic[]>([]);
  const [aiSummary, setAiSummary] = useState<string | null>(null);
  const [aiLoading, setAiLoading] = useState(false);
  const [aiError, setAiError] = useState<string | null>(null);

  // Firebase Auth & Cloud Sync state
  const [user, setUser] = useState<User | null>(null);
  const [authLoading, setAuthLoading] = useState(true);
  const [cloudSyncStatus, setCloudSyncStatus] = useState<'local' | 'saving' | 'synced' | 'error'>('local');

  const editorRef = useRef<LatexEditorHandle | null>(null);
  const previewRef = useRef<PreviewPaneHandle | null>(null);
  const folderInputRef = useRef<HTMLInputElement | null>(null);
  const cloudSaveTimerRef = useRef<number | null>(null);
  const themeSaveTimerRef = useRef<number | null>(null);
  const knownCloudIdsRef = useRef<Set<string>>(new Set());
  const isRemoteCollabUpdateRef = useRef(false);

  const activeDoc = useMemo(
    () => documents.find((d) => d.id === activeDocId) ?? documents[0],
    [documents, activeDocId],
  );

  // Determine whether we are currently editing a file inside a mounted local folder
  const activeLocalFile = useMemo(() => {
    if (!localWorkspace || !activeLocalFilePath) return null;
    return localWorkspace.files.find((f) => f.path === activeLocalFilePath) ?? null;
  }, [localWorkspace, activeLocalFilePath]);

  const editorContent = activeLocalFile?.kind === 'text' ? (activeLocalFile.content ?? '') : (activeDoc?.content ?? '');

  const workspaceImages = useMemo<WorkspaceImageAsset[]>(() => {
    const list: WorkspaceImageAsset[] = [...uploadedImages];
    const seen = new Set(list.map((i) => i.path));
    if (localWorkspace) {
      for (const f of localWorkspace.files) {
        if (f.kind === 'image' && f.objectUrl && !seen.has(f.path)) {
          seen.add(f.path);
          list.push({ path: f.path, name: f.name, objectUrl: f.objectUrl });
        }
      }
    }
    return list;
  }, [localWorkspace, uploadedImages]);

  // Source & project file map passed into compiler (Overleaf behavior: compile from Main Document when in a multi-file project!)
  const liveCompileInputs = useMemo(() => {
    const baseFiles =
      localWorkspace && activeLocalFilePath
        ? buildProjectFileMap(localWorkspace.files)
        : undefined;

    let mergedProjectFiles = baseFiles;
    if (uploadedImages.length > 0) {
      mergedProjectFiles = { ...(baseFiles ?? {}) };
      for (const img of uploadedImages) {
        mergedProjectFiles[img.path] = {
          kind: 'image',
          objectUrl: img.objectUrl,
        };
      }
    }

    if (localWorkspace && activeLocalFilePath) {
      const mainEntry =
        localWorkspace.files.find((f) => f.path === localWorkspace.mainFilePath) ??
        localWorkspace.files.find((f) => f.kind === 'text');
      return {
        source: mainEntry?.content ?? '',
        projectFiles: mergedProjectFiles,
        mainFileName: mainEntry?.path ?? localWorkspace.mainFilePath,
      };
    }
    return {
      source: activeDoc?.content ?? '',
      projectFiles: mergedProjectFiles,
      mainFileName: `${activeDoc?.title || 'main'}.tex`,
    };
  }, [localWorkspace, activeLocalFilePath, activeDoc, uploadedImages]);

  const hasPendingEdits = useMemo(() => {
    if (compilerConfig.autoCompile || !compiledSnapshot) return false;
    return (
      compiledSnapshot.source !== liveCompileInputs.source ||
      compiledSnapshot.mainFileName !== liveCompileInputs.mainFileName ||
      JSON.stringify(compiledSnapshot.config) !== JSON.stringify(compilerConfig)
    );
  }, [compilerConfig, compiledSnapshot, liveCompileInputs]);

  // Compile either live (autoCompile) or from the manual snapshot
  const compiled = useMemo(() => {
    const target = !compilerConfig.autoCompile && compiledSnapshot ? compiledSnapshot : {
      ...liveCompileInputs,
      config: compilerConfig,
    };
    return compileLatex(target.source, {
      config: target.config,
      projectFiles: target.projectFiles,
      mainFileName: target.mainFileName,
    });
    // manualCompileRevision ensures clicking "重新编译" always refreshes timestamps/logs
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [compilerConfig, compiledSnapshot, liveCompileInputs, manualCompileRevision]);

  const handleRecompileNow = useCallback(() => {
    setCompiledSnapshot({
      source: liveCompileInputs.source,
      projectFiles: liveCompileInputs.projectFiles,
      mainFileName: liveCompileInputs.mainFileName,
      config: compilerConfig,
    });
    setManualCompileRevision((r) => r + 1);
  }, [liveCompileInputs, compilerConfig]);

  const showToast = useCallback((msg: string) => {
    setToastMessage(msg);
    window.setTimeout(() => {
      setToastMessage((prev) => (prev === msg ? null : prev));
    }, 3200);
  }, []);

  // Apply skin CSS variables & Tailwind dark mode class to documentElement
  useEffect(() => {
    const root = document.documentElement;
    const accent = getAccentPreset(skin.accent);
    if (skin.mode === 'dark') {
      root.classList.add('dark');
    } else {
      root.classList.remove('dark');
    }
    root.style.setProperty('--accent', accent.hex);
    root.style.setProperty('--accent-hover', accent.hexHover);
    root.style.setProperty('--accent-soft', skin.mode === 'dark' ? accent.softDark : accent.softLight);
    root.style.setProperty('--surface-alpha', String(skin.glassOpacity));
    root.style.setProperty('--surface-blur', `${skin.glassBlur}px`);

    try {
      const { localWallpaperObjectUrl: _a, localWallpaperIsVideo: _b, ...persistable } = skin;
      localStorage.setItem(STORAGE_SKIN_KEY, JSON.stringify(persistable));
    } catch {
      // Ignore storage quota errors
    }
  }, [skin]);

  // Persist compiler config & reference library
  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_COMPILER_KEY, JSON.stringify(compilerConfig));
    } catch {
      // Ignore storage errors
    }
  }, [compilerConfig]);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_REFS_KEY, JSON.stringify(references));
    } catch {
      // Ignore storage errors
    }
  }, [references]);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_CITE_STYLE_KEY, citationStyle);
    } catch {
      // Ignore storage errors
    }
  }, [citationStyle]);

  // Snapshot current state when switching autoCompile from true -> false
  const handleUpdateCompilerConfig = (patch: Partial<CompilerConfig>) => {
    setCompilerConfig((prev) => {
      const next = { ...prev, ...patch };
      if (prev.autoCompile && patch.autoCompile === false) {
        setCompiledSnapshot({
          source: liveCompileInputs.source,
          projectFiles: liveCompileInputs.projectFiles,
          mainFileName: liveCompileInputs.mainFileName,
          config: next,
        });
      } else if (patch.autoCompile === true) {
        setCompiledSnapshot(null);
      } else if (!next.autoCompile && (patch.engine || patch.compileMode || patch.texLiveVersion || patch.bibEngine)) {
        setCompiledSnapshot({
          source: liveCompileInputs.source,
          projectFiles: liveCompileInputs.projectFiles,
          mainFileName: liveCompileInputs.mainFileName,
          config: next,
        });
      }
      return next;
    });
  };

  // Persist local documents to localStorage
  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_DOCS_KEY, JSON.stringify(documents));
    } catch {
      // Ignore storage quota errors
    }
  }, [documents]);

  // Cleanup local folder object URLs on unmount
  useEffect(() => {
    return () => {
      disposeWorkspaceAssets(localWorkspace);
    };
  }, [localWorkspace]);

  // Subscribe to Firebase Auth state
  useEffect(() => {
    const unsub = subscribeAuth((u) => {
      setUser(u);
      setAuthLoading(false);
      if (!u) {
        setCloudSyncStatus('local');
        knownCloudIdsRef.current.clear();
      }
    });
    return unsub;
  }, []);

  // When authenticated, subscribe to Firestore documents & load saved theme prefs
  useEffect(() => {
    if (!user) return;
    setCloudSyncStatus('synced');

    loadUserThemePrefs(user.uid)
      .then((prefs) => {
        if (prefs) {
          setSkin((prev) => ({ ...prev, ...prefs }));
        }
      })
      .catch(() => {
        // Non-blocking theme pref read
      });

    const unsubDocs = subscribeUserDocuments(
      user.uid,
      (cloudDocs) => {
        knownCloudIdsRef.current = new Set(cloudDocs.map((d) => d.id));
        if (cloudDocs.length === 0) return;

        setDocuments((prev) => {
          const cloudMap = new Map(
            cloudDocs.map((cd) => [
              cd.id,
              {
                id: cd.id,
                title: cd.title,
                content: cd.content,
                templateId: cd.templateId,
                updatedAtMs: cd.updatedAtMs,
                syncedToCloud: true,
              } as WorkspaceDoc,
            ]),
          );
          const merged: WorkspaceDoc[] = [...cloudMap.values()];
          for (const localDoc of prev) {
            if (!cloudMap.has(localDoc.id)) {
              merged.push(localDoc);
            }
          }
          merged.sort((a, b) => b.updatedAtMs - a.updatedAtMs);
          return merged;
        });
      },
      () => {
        setCloudSyncStatus('error');
      },
    );

    return unsubDocs;
  }, [user]);

  // Debounced cloud sync save for active document
  const scheduleCloudSave = useCallback(
    (docToSave: WorkspaceDoc) => {
      if (!user || !user.emailVerified) return;
      if (cloudSaveTimerRef.current) window.clearTimeout(cloudSaveTimerRef.current);
      setCloudSyncStatus('saving');
      cloudSaveTimerRef.current = window.setTimeout(async () => {
        try {
          const isNew = !knownCloudIdsRef.current.has(docToSave.id);
          await saveCloudDocument({
            id: docToSave.id,
            title: docToSave.title,
            content: docToSave.content,
            templateId: docToSave.templateId,
            isNew,
          });
          knownCloudIdsRef.current.add(docToSave.id);
          setDocuments((prev) =>
            prev.map((d) => (d.id === docToSave.id ? { ...d, syncedToCloud: true } : d)),
          );
          setCloudSyncStatus('synced');
        } catch {
          setCloudSyncStatus('error');
        }
      }, 1500);
    },
    [user],
  );

  // Real-time WebSocket multi-device collaboration
  const handleRemoteSync = useCallback(
    (payload: { title: string; content: string }) => {
      isRemoteCollabUpdateRef.current = true;
      setDocuments((prev) =>
        prev.map((d) =>
          d.id === activeDocId
            ? { ...d, title: payload.title, content: payload.content, updatedAtMs: Date.now() }
            : d,
        ),
      );
      window.setTimeout(() => {
        isRemoteCollabUpdateRef.current = false;
      }, 50);
    },
    [activeDocId],
  );

  const collab = useCollaboration({
    userName: user?.displayName || '访客学者',
    onRemoteSync: handleRemoteSync,
  });

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const urlRoom = params.get('room');
    if (urlRoom && activeDoc) {
      collab.joinRoom(urlRoom, activeDoc.title, activeDoc.content);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const handleUpdateSkin = (patch: Partial<WorkspaceSkin>) => {
    setSkin((prev) => {
      const next = { ...prev, ...patch };
      if (user && user.emailVerified) {
        if (themeSaveTimerRef.current) window.clearTimeout(themeSaveTimerRef.current);
        themeSaveTimerRef.current = window.setTimeout(() => {
          saveUserThemePrefs(user.uid, next).catch(() => {});
        }, 1200);
      }
      return next;
    });
  };

  // Local folder handlers
  const handleConnectLocalFolder = async () => {
    try {
      const ws = await connectNativeLocalFolder();
      disposeWorkspaceAssets(localWorkspace);
      setLocalWorkspace(ws);
      setActiveLocalFilePath(ws.mainFilePath || ws.files.find((f) => f.kind === 'text')?.path || null);
      setAiDiagnostics([]);
      setAiSummary(null);
      showToast(`已直连本地目录「${ws.folderName}」（${ws.files.length} 个文件，支持直接读写保存）`);
    } catch (err: unknown) {
      if (err instanceof LocalFolderError) {
        if (err.code === 'cancelled') return;
        if (err.code === 'iframe-blocked' || err.code === 'unsupported') {
          showToast('已自动启用本地目录兼容挂载模式，请选择您的论文文件夹');
          folderInputRef.current?.click();
          return;
        }
        showToast(err.message);
      } else {
        folderInputRef.current?.click();
      }
    }
  };

  const handleFallbackFolderFiles = async (fileList: FileList) => {
    try {
      const ws = await mountFilesFromFileList(fileList);
      disposeWorkspaceAssets(localWorkspace);
      setLocalWorkspace(ws);
      setActiveLocalFilePath(ws.mainFilePath || ws.files.find((f) => f.kind === 'text')?.path || null);
      setAiDiagnostics([]);
      setAiSummary(null);
      showToast(`已挂载本地目录「${ws.folderName}」（${ws.files.length} 个文件）`);
    } catch {
      showToast('读取本地目录失败，请重试');
    }
  };

  const handleLoadSampleMultiFile = () => {
    const sample = createSampleMultiFileWorkspace();
    disposeWorkspaceAssets(localWorkspace);
    setLocalWorkspace(sample);
    setActiveLocalFilePath(sample.mainFilePath);
    setAiDiagnostics([]);
    setAiSummary(null);
    showToast('已载入多文件论文示例工程（支持 \\input 与 refs.bib）');
  };

  const handleSaveActiveLocalFile = async () => {
    if (!localWorkspace || !activeLocalFile || activeLocalFile.kind !== 'text') return;
    if (localWorkspace.accessMode === 'fs-access' && activeLocalFile.handle) {
      try {
        await writeLocalFileToDisk(activeLocalFile, activeLocalFile.content ?? '');
        setLocalWorkspace((prev) =>
          prev
            ? {
                ...prev,
                files: prev.files.map((f) =>
                  f.path === activeLocalFile.path ? { ...f, dirty: false, lastModified: Date.now() } : f,
                ),
              }
            : null,
        );
        showToast(`已直接写入本地硬盘：${activeLocalFile.path}`);
        return;
      } catch {
        showToast('写入本地文件失败，已改用下载保存');
      }
    }
    // Fallback download save for webkitdirectory / virtual workspaces
    const blob = new Blob([activeLocalFile.content ?? ''], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = activeLocalFile.name;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
    setLocalWorkspace((prev) =>
      prev
        ? {
            ...prev,
            files: prev.files.map((f) =>
              f.path === activeLocalFile.path ? { ...f, dirty: false } : f,
            ),
          }
        : null,
    );
    showToast(`已导出保存 ${activeLocalFile.name}`);
  };

  const handleCreateLocalFile = async (relPath: string) => {
    if (!localWorkspace) return;
    const exists = localWorkspace.files.some((f) => f.path === relPath);
    if (exists) {
      setActiveLocalFilePath(relPath);
      showToast(`文件 ${relPath} 已存在，已直接打开`);
      return;
    }
    const defaultContent = relPath.endsWith('.bib')
      ? `@article{key2026,\n  author = {Author Name},\n  title = {Article Title},\n  journal = {Journal Name},\n  year = {2026}\n}\n`
      : `% ${relPath}\n\\section{新章节}\n在此编写内容...\n`;

    try {
      if (localWorkspace.accessMode === 'fs-access' && localWorkspace.dirHandle) {
        const entry = await createFileInNativeFolder(localWorkspace.dirHandle, relPath, defaultContent);
        setLocalWorkspace((prev) =>
          prev ? { ...prev, files: [...prev.files, entry] } : null,
        );
        setActiveLocalFilePath(entry.path);
        showToast(`已在本地硬盘创建 ${entry.path}`);
      } else {
        const entry = {
          path: relPath,
          name: relPath.split('/').pop() || relPath,
          kind: 'text' as const,
          content: defaultContent,
          size: defaultContent.length,
          lastModified: Date.now(),
          dirty: true,
        };
        setLocalWorkspace((prev) =>
          prev ? { ...prev, files: [...prev.files, entry] } : null,
        );
        setActiveLocalFilePath(entry.path);
        showToast(`已在当前工程新建 ${entry.path}`);
      }
    } catch {
      showToast('创建本地文件失败，请检查权限');
    }
  };

  const handleRefreshLocalFolder = async () => {
    if (!localWorkspace || localWorkspace.accessMode !== 'fs-access') return;
    try {
      const refreshed = await refreshNativeLocalFolder(localWorkspace);
      setLocalWorkspace(refreshed);
      showToast(`已重新扫描「${refreshed.folderName}」（${refreshed.files.length} 个文件）`);
    } catch {
      showToast('刷新本地目录失败');
    }
  };

  const handleDisconnectLocalFolder = () => {
    disposeWorkspaceAssets(localWorkspace);
    setLocalWorkspace(null);
    setActiveLocalFilePath(null);
    showToast('已断开本地文件夹，返回云端/草稿文档');
  };

  const handleContentChange = (nextContent: string, cursorLine: number) => {
    if (localWorkspace && activeLocalFile && activeLocalFile.kind === 'text') {
      setLocalWorkspace((prev) =>
        prev
          ? {
              ...prev,
              files: prev.files.map((f) =>
                f.path === activeLocalFile.path
                  ? { ...f, content: nextContent, dirty: true, lastModified: Date.now() }
                  : f,
              ),
            }
          : null,
      );
      return;
    }

    const now = Date.now();
    let updatedDoc: WorkspaceDoc | null = null;
    setDocuments((prev) =>
      prev.map((d) => {
        if (d.id === activeDoc.id) {
          updatedDoc = { ...d, content: nextContent, updatedAtMs: now };
          return updatedDoc;
        }
        return d;
      }),
    );

    if (collab.status === 'connected' && !isRemoteCollabUpdateRef.current) {
      collab.broadcastEdit(activeDoc.title, nextContent, cursorLine);
    }

    if (updatedDoc) {
      scheduleCloudSave(updatedDoc);
    }
  };

  const handleTitleChange = (nextTitle: string) => {
    const now = Date.now();
    let updatedDoc: WorkspaceDoc | null = null;
    setDocuments((prev) =>
      prev.map((d) => {
        if (d.id === activeDoc.id) {
          updatedDoc = { ...d, title: nextTitle, updatedAtMs: now };
          return updatedDoc;
        }
        return d;
      }),
    );
    if (collab.status === 'connected' && !isRemoteCollabUpdateRef.current) {
      collab.broadcastEdit(nextTitle, activeDoc.content, 1);
    }
    if (updatedDoc) {
      scheduleCloudSave(updatedDoc);
    }
  };

  const handleCreateDoc = () => {
    setActiveLocalFilePath(null);
    const newId = `doc_${Date.now().toString(36)}`;
    const newDoc: WorkspaceDoc = {
      id: newId,
      title: `未命名论文 ${documents.length + 1}`,
      content: `\\documentclass[UTF8]{ctexart}\n\\usepackage{amsmath, amssymb}\n\n\\title{未命名论文}\n\\author{作者姓名}\n\\date{\\today}\n\n\\begin{document}\n\\maketitle\n\n\\section{引言}\n在此开始撰写您的内容，支持实时渲染行内公式 $e^{i\\pi} + 1 = 0$ 与独立公式：\n\\begin{equation}\n  \\int_{0}^{\\infty} e^{-x^2}\\,dx = \\frac{\\sqrt{\\pi}}{2}\n\\end{equation}\n\n\\end{document}`,
      templateId: 'ctex-journal',
      updatedAtMs: Date.now(),
      syncedToCloud: false,
    };
    setDocuments((prev) => [newDoc, ...prev]);
    setActiveDocId(newId);
    setAiDiagnostics([]);
    setAiSummary(null);
    scheduleCloudSave(newDoc);
    showToast('已创建新文档');
  };

  const handleDeleteDoc = async (id: string) => {
    if (documents.length <= 1) return;
    const remaining = documents.filter((d) => d.id !== id);
    setDocuments(remaining);
    if (activeDocId === id) {
      setActiveDocId(remaining[0].id);
    }
    if (user && knownCloudIdsRef.current.has(id)) {
      try {
        await deleteCloudDocument(id);
        knownCloudIdsRef.current.delete(id);
      } catch {
        showToast('云端删除失败，请稍后重试');
      }
    }
  };

  const handleCreateFromTemplate = (tpl: LatexTemplate) => {
    setActiveLocalFilePath(null);
    const newId = `doc_${Date.now().toString(36)}`;
    const newDoc: WorkspaceDoc = {
      id: newId,
      title: tpl.name,
      content: tpl.content,
      templateId: tpl.id,
      updatedAtMs: Date.now(),
      syncedToCloud: false,
    };
    setDocuments((prev) => [newDoc, ...prev]);
    setActiveDocId(newId);
    setAiDiagnostics([]);
    setAiSummary(null);
    scheduleCloudSave(newDoc);
    showToast(`已基于“${tpl.name}”创建文档`);
  };

  const handleApplyTemplateToCurrent = (tpl: LatexTemplate) => {
    setActiveLocalFilePath(null);
    const updated: WorkspaceDoc = {
      ...activeDoc,
      title: tpl.name,
      content: tpl.content,
      templateId: tpl.id,
      updatedAtMs: Date.now(),
    };
    setDocuments((prev) => prev.map((d) => (d.id === activeDoc.id ? updated : d)));
    setAiDiagnostics([]);
    setAiSummary(null);
    scheduleCloudSave(updated);
    showToast(`已切换为“${tpl.name}”模板`);
  };

  // AI Smart Syntax Check (Gemini API server-side)
  const handleRunAiCheck = async (mode: 'syntax' | 'polish') => {
    setDiagnosticsOpen(true);
    setDiagnosticsTab('diagnostics');
    setAiLoading(true);
    setAiError(null);
    try {
      const resp = await fetch('/api/latex/check', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ source: editorContent, mode }),
      });
      const data = await resp.json();
      if (!resp.ok) {
        setAiError(data?.error || 'AI 智能语法检查暂时不可用，请稍后重试。');
        return;
      }
      setAiSummary(data.summary || '已完成智能语法诊断。');
      const mapped: LatexDiagnostic[] = (Array.isArray(data.issues) ? data.issues : []).map(
        (item: Partial<LatexDiagnostic>, idx: number) => ({
          id: item.id || `ai-${Date.now()}-${idx}`,
          line: typeof item.line === 'number' ? item.line : 1,
          severity:
            item.severity === 'error' || item.severity === 'warning' ? item.severity : 'suggestion',
          category:
            item.category === 'syntax' || item.category === 'math' || item.category === 'cjk'
              ? item.category
              : 'style',
          title: item.title || '排版建议',
          explanation: item.explanation || '',
          originalSnippet: item.originalSnippet || '',
          suggestedFix: item.suggestedFix,
          source: 'ai',
        }),
      );
      setAiDiagnostics(mapped);
    } catch {
      setAiError('无法连接到智能诊断服务，请检查网络后重试。');
    } finally {
      setAiLoading(false);
    }
  };

  const handleApplyFix = (issue: LatexDiagnostic) => {
    if (!issue.originalSnippet || issue.suggestedFix === undefined) return;
    if (!editorContent.includes(issue.originalSnippet)) {
      showToast('原文片段已发生变化，未能自动替换。');
      return;
    }
    const nextContent = editorContent.replace(issue.originalSnippet, issue.suggestedFix);
    handleContentChange(nextContent, issue.line);
    setAiDiagnostics((prev) => prev.filter((item) => item.id !== issue.id));
    showToast(`已修复第 ${issue.line} 行问题`);
  };

  const handleApplyAllFixes = () => {
    const allFixable = [...compiled.diagnostics, ...aiDiagnostics].filter(
      (i) => i.originalSnippet && i.suggestedFix !== undefined,
    );
    let nextContent = editorContent;
    let applied = 0;
    for (const issue of allFixable) {
      if (issue.originalSnippet && nextContent.includes(issue.originalSnippet)) {
        nextContent = nextContent.replace(issue.originalSnippet, issue.suggestedFix ?? '');
        applied++;
      }
    }
    if (applied > 0) {
      handleContentChange(nextContent, 1);
      setAiDiagnostics((prev) => prev.filter((i) => !i.originalSnippet));
      showToast(`已一键修复 ${applied} 处语法问题`);
    }
  };

  // One-Click PDF Export via clean print pipeline + .tex download
  const handleExportPdf = () => {
    const previousTitle = document.title;
    document.title = activeLocalFile ? activeLocalFile.name : activeDoc.title || 'Cyver-BMZY-Document';
    window.print();
    window.setTimeout(() => {
      document.title = previousTitle;
    }, 300);
  };

  const handleDownloadTex = () => {
    const blob = new Blob([editorContent], { type: 'application/x-tex;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = activeLocalFile
      ? activeLocalFile.name
      : `${(activeDoc.title || 'document').replace(/[\\/:*?"<>|]/g, '_')}.tex`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
    showToast('已导出源码文件');
  };

  const handleGoogleSignIn = async () => {
    await signInWithGoogle();
    showToast('已登录 Google 账号，云端同步已开启');
  };

  const handleEmailSignIn = async (email: string, password: string) => {
    const signedInUser = await signInWithEmail(email, password);
    if (signedInUser.emailVerified) {
      showToast('已使用邮箱登录，云端同步已开启');
    } else {
      showToast('已登录邮箱账号；请点击验证邮件中的链接以激活云端同步');
    }
  };

  const handleEmailRegister = async (email: string, password: string, displayName: string) => {
    await registerWithEmail(email, password, displayName);
    showToast('账号注册成功！验证邮件已发送，验证后即可开启云同步');
  };

  const handlePasswordReset = async (email: string) => {
    await resetPasswordWithEmail(email);
  };

  const handleResendVerification = async () => {
    try {
      await resendVerificationEmail();
      showToast('验证邮件已重新发送，请查收邮箱');
    } catch (err) {
      showToast(formatFirebaseAuthError(err));
    }
  };

  const handleExportWorkspaceBackup = () => {
    const json = serializeWorkspaceBackup(
      documents.map((d) => ({
        id: d.id,
        title: d.title,
        content: d.content,
        templateId: d.templateId,
        updatedAtMs: d.updatedAtMs,
      })),
    );
    const blob = new Blob([json], { type: 'application/json;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    const datePart = new Date().toISOString().slice(0, 10);
    a.href = url;
    a.download = `Cyver-BMZY-Backup-${datePart}.json`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
    showToast(`已导出 ${documents.length} 篇文档的本地备份`);
  };

  const handleImportWorkspaceBackupFile = async (file: File) => {
    const text = await file.text();
    const imported = parseWorkspaceBackup(text);
    setDocuments((prev) => {
      const existingIds = new Set(prev.map((d) => d.id));
      const merged: WorkspaceDoc[] = [
        ...imported.map((item) => ({
          id: existingIds.has(item.id)
            ? `${item.id}_${Date.now().toString(36).slice(-4)}`
            : item.id,
          title: item.title,
          content: item.content,
          templateId: item.templateId,
          updatedAtMs: item.updatedAtMs,
          syncedToCloud: false,
        })),
        ...prev,
      ];
      setActiveLocalFilePath(null);
      setActiveDocId(merged[0].id);
      return merged;
    });
    showToast(`已导入 ${imported.length} 篇本地备份文档`);
  };

  const handleSignOut = async () => {
    await signOutUser();
    showToast('已切回本地免登录模式');
  };

  const totalErrorCount =
    compiled.diagnostics.filter((d) => d.severity === 'error' || d.severity === 'warning').length +
    aiDiagnostics.filter((d) => d.severity === 'error').length;

  const activeEngineMeta =
    COMPILER_ENGINES.find((e) => e.id === compilerConfig.engine) ?? COMPILER_ENGINES[0];

  const availableTexFiles = useMemo(
    () =>
      localWorkspace
        ? localWorkspace.files.filter((f) => f.path.toLowerCase().endsWith('.tex')).map((f) => f.path)
        : undefined,
    [localWorkspace],
  );

  // Build synchronized numbered citation options ([1], [2], ...) for the in-editor Citation Picker
  const citationOptions = useMemo<CitationOption[]>(() => {
    const merged: ReferenceItem[] = [];
    const seenKeys = new Set<string>();
    const addUnique = (items: ReferenceItem[]) => {
      for (const item of items) {
        if (seenKeys.has(item.key)) continue;
        seenKeys.add(item.key);
        merged.push(item);
      }
    };

    // 1. Honor exact order of \bibitem entries already written in current paper
    addUnique(extractReferencesFromLatexSource(liveCompileInputs.source));

    // 2. Include .bib files from connected local folder
    if (localWorkspace) {
      for (const f of localWorkspace.files) {
        if (f.path.toLowerCase().endsWith('.bib') && f.content) {
          addUnique(parseBibtexToReferences(f.content, f.path));
        }
      }
    }

    // 3. Include references extracted in Reference Manager
    addUnique(references);

    return merged.map((ref, idx) => ({
      num: idx + 1,
      key: ref.key,
      title: ref.title,
      authorLabel: ref.authors.slice(0, 2).join(', ') + (ref.authors.length > 2 ? ' et al.' : ''),
      year: ref.year,
    }));
  }, [liveCompileInputs.source, localWorkspace, references]);

  const handleExtractFromCurrentPaper = useCallback(() => {
    const extracted = extractReferencesFromLatexSource(liveCompileInputs.source);
    if (extracted.length === 0) return 0;
    setReferences((prev) => {
      const existingKeys = new Set(prev.map((r) => r.key));
      const next = [...prev];
      for (const item of extracted) {
        if (!existingKeys.has(item.key)) {
          existingKeys.add(item.key);
          next.push(item);
        }
      }
      return next;
    });
    showToast(`已从当前论文参考文献节提取 ${extracted.length} 篇文献`);
    return extracted.length;
  }, [liveCompileInputs.source, showToast]);

  const handleWriteBibliographyToPaper = useCallback(
    (refs: ReferenceItem[], style: CitationStyle) => {
      if (refs.length === 0) return;
      const { updatedSource, action } = injectBibliographyIntoLatex(editorContent, refs, style);
      handleContentChange(updatedSource, 1);
      const styleLabel = style === 'gbt7714' ? 'GB/T 7714' : style.toUpperCase();
      const actionMsg =
        action === 'replaced-thebibliography'
          ? '已更新论文参考文献节'
          : action === 'replaced-bib-cmd'
            ? '已编译并替换参考文献命令'
            : '已自动写入论文参考文献节';
      showToast(`${actionMsg}（${refs.length} 篇 · ${styleLabel} 格式）`);
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [editorContent, showToast],
  );

  const handleInsertMathMacro = useCallback(
    ({
      latex,
      requiredPackages,
      autoInjectPackages,
      label,
    }: {
      latex: string;
      requiredPackages: string[];
      autoInjectPackages: boolean;
      label: string;
    }) => {
      const result = editorRef.current?.insertMathMacro(
        latex,
        autoInjectPackages ? requiredPackages : [],
      );
      if (result) {
        if (result.injectedPackages.length > 0) {
          showToast(
            `已插入「${label}」，并自动在导言区补全 \\usepackage{${result.injectedPackages.join(', ')}}`,
          );
        } else {
          showToast(`已在第 ${result.line} 行插入「${label}」`);
        }
        window.setTimeout(() => {
          previewRef.current?.jumpToSourceLine(result.line);
        }, 80);
      }
    },
    [showToast],
  );

  const handleInjectPreamblePackage = useCallback(
    (pkgName: string, options?: string) => {
      const res = injectPackageIntoPreamble(editorContent, pkgName, options);
      if (res.injected) {
        handleContentChange(res.updatedSource, res.line);
        showToast(`已在导言区第 ${res.line} 行补全 \\usepackage{${pkgName}}`);
      } else {
        showToast(`导言区已加载 ${pkgName} 宏包`);
      }
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [editorContent, showToast],
  );

  const handleRegeneratePairingCode = useCallback(() => {
    const next = generatePairingCode();
    setRemotePairingCode(next);
    try {
      sessionStorage.setItem(STORAGE_REMOTE_CODE_KEY, next);
    } catch {
      // Ignore storage errors
    }
    showToast(`已生成新手机配对码：${next}`);
  }, [showToast]);

  // Execute incoming Phone-to-Desktop WebSocket commands
  const handleRemoteCommand = useCallback(
    (payload: RemoteCommandPayload, fromDeviceName: string) => {
      switch (payload.command) {
        case 'compile':
          handleRecompileNow();
          showToast(`📱 ${fromDeviceName} 触发重新编译 · 已保持当前观看位置`);
          break;
        case 'export_pdf':
          showToast(`📱 ${fromDeviceName} 触发一键导出 PDF`);
          handleExportPdf();
          break;
        case 'toggle_sync':
          setScrollSyncEnabled((prev) => {
            const next = !prev;
            showToast(`📱 ${fromDeviceName} ${next ? '已开启' : '已暂停'}双栏滚动同步`);
            return next;
          });
          break;
        case 'toggle_zen':
          setZenMode((prev) => {
            const next = !prev;
            showToast(`📱 ${fromDeviceName} ${next ? '开启' : '退出'}专注模式`);
            return next;
          });
          break;
        case 'set_paper':
          if (payload.paperStyle) {
            handleUpdateSkin({ paperStyle: payload.paperStyle });
            const toneName =
              payload.paperStyle === 'ivory'
                ? '宣纸'
                : payload.paperStyle === 'night'
                  ? '夜读'
                  : '素白';
            showToast(`📱 ${fromDeviceName} 切换纸张为「${toneName}」`);
          }
          break;
        case 'zoom':
          if (typeof payload.zoomDelta === 'number') {
            setPreviewZoom((z) => Math.max(70, Math.min(140, z + payload.zoomDelta!)));
          }
          break;
        case 'scroll_delta':
          if (typeof payload.scrollDelta === 'number') {
            previewRef.current?.scrollByDelta(payload.scrollDelta);
          }
          break;
        case 'jump_section':
          if (typeof payload.line === 'number') {
            editorRef.current?.jumpToLine(payload.line, { flash: true });
            previewRef.current?.jumpToSourceLine(payload.line);
            showToast(`📱 ${fromDeviceName} 跳转至第 ${payload.line} 行`);
          }
          break;
        case 'prev_section':
        case 'next_section': {
          const outline = compiled.outline;
          if (outline.length === 0) {
            showToast('当前文档暂无可切换的章节大纲');
            break;
          }
          let currentIdx = 0;
          for (let i = 0; i < outline.length; i++) {
            if (outline[i].line <= activeEditorLine) {
              currentIdx = i;
            }
          }
          const targetIdx =
            payload.command === 'next_section'
              ? Math.min(outline.length - 1, currentIdx + 1)
              : Math.max(0, currentIdx - 1);
          const target = outline[targetIdx];
          if (target) {
            setActiveEditorLine(target.line);
            editorRef.current?.jumpToLine(target.line, { flash: true });
            previewRef.current?.jumpToSourceLine(target.line);
            showToast(`📱 ${fromDeviceName} 切换至：${target.title}`);
          }
          break;
        }
        case 'insert_latex':
          if (payload.latex) {
            const res = editorRef.current?.insertMathMacro(
              payload.latex,
              payload.requiredPackages ?? [],
            );
            if (res) {
              const pkgHint =
                res.injectedPackages.length > 0
                  ? `（已自动补全 ${res.injectedPackages.join(', ')}）`
                  : '';
              showToast(`📱 ${fromDeviceName} 推送公式至第 ${res.line} 行${pkgHint}`);
              window.setTimeout(() => {
                previewRef.current?.jumpToSourceLine(res.line);
              }, 80);
            }
          }
          break;
        case 'insert_text':
          if (payload.text) {
            editorRef.current?.insertSnippet(payload.text, 0);
            showToast(`📱 ${fromDeviceName} 语音推送正文至光标处`);
          }
          break;
        case 'laser_ping':
          previewRef.current?.pulseLaserHighlight();
          editorRef.current?.jumpToLine(activeEditorLine, { flash: true });
          showToast(`📱 ${fromDeviceName} 发送激光聚焦提示`);
          break;
      }
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [activeEditorLine, compiled.outline, handleRecompileNow, showToast],
  );

  // Execute hands-free Voice Workspace Commands from Editor Voice Dock
  const handleVoiceWorkspaceAction = useCallback(
    (action: VoiceWorkspaceAction) => {
      switch (action.type) {
        case 'compile':
          handleRecompileNow();
          showToast('🎙️ 语音指令：已重新编译并保持当前观看位置');
          break;
        case 'export_pdf':
          showToast('🎙️ 语音指令：正在导出 PDF');
          handleExportPdf();
          break;
        case 'toggle_zen':
          setZenMode((prev) => {
            const next = !prev;
            showToast(`🎙️ 语音指令：已${next ? '开启' : '退出'}专注模式`);
            return next;
          });
          break;
        case 'toggle_sync':
          setScrollSyncEnabled((prev) => {
            const next = !prev;
            showToast(`🎙️ 语音指令：已${next ? '开启' : '暂停'}双栏滚动同步`);
            return next;
          });
          break;
        case 'next_section':
        case 'prev_section': {
          const outline = compiled.outline;
          if (outline.length === 0) {
            showToast('当前文档暂无可切换的章节大纲');
            break;
          }
          let currentIdx = 0;
          for (let i = 0; i < outline.length; i++) {
            if (outline[i].line <= activeEditorLine) currentIdx = i;
          }
          const targetIdx =
            action.type === 'next_section'
              ? Math.min(outline.length - 1, currentIdx + 1)
              : Math.max(0, currentIdx - 1);
          const target = outline[targetIdx];
          if (target) {
            setActiveEditorLine(target.line);
            editorRef.current?.jumpToLine(target.line, { flash: true });
            previewRef.current?.jumpToSourceLine(target.line);
            showToast(`🎙️ 语音指令：已跳转至「${target.title}」`);
          }
          break;
        }
        case 'zoom':
          setPreviewZoom((z) => {
            const next = Math.max(70, Math.min(140, z + action.delta));
            showToast(`🎙️ 语音指令：预览缩放 ${next}%`);
            return next;
          });
          break;
        case 'set_paper':
          handleUpdateSkin({ paperStyle: action.paperStyle });
          showToast(`🎙️ 语音指令：${action.label}`);
          break;
        case 'open_math_quickref':
          setMathQuickRefOpen(true);
          showToast('🎙️ 语音指令：已打开数学公式宏包速查');
          break;
        case 'run_ai_check':
          handleRunAiCheck('syntax');
          showToast('🎙️ 语音指令：正在运行 AI 语法纠错');
          break;
        case 'jump_line':
          setActiveEditorLine(action.line);
          editorRef.current?.jumpToLine(action.line, { flash: true });
          previewRef.current?.jumpToSourceLine(action.line);
          showToast(`🎙️ 语音指令：已跳转至第 ${action.line} 行`);
          break;
        case 'insert_citation': {
          const found = citationOptions[action.citationNum - 1];
          if (!found) {
            showToast(`未找到编号 [${action.citationNum}] 的参考文献（当前共 ${citationOptions.length} 篇）`);
            break;
          }
          editorRef.current?.insertMathMacro(`\\cite{${found.key}}`, []);
          showToast(`🎙️ 语音指令：已插入引用 [${found.num}] (${found.key})`);
          break;
        }
        case 'insert_section': {
          const cmd = action.level === 2 ? '\\subsection' : '\\section';
          editorRef.current?.insertSnippet(`\n${cmd}{${action.title}}\n`, 0);
          showToast(`🎙️ 语音指令：已新建${action.level === 2 ? '子' : ''}章节「${action.title}」`);
          break;
        }
        case 'insert_math': {
          const res = editorRef.current?.insertMathMacro(action.latex, action.requiredPackages);
          if (res) {
            showToast(`🎙️ 语音指令：已在第 ${res.line} 行插入公式`);
            window.setTimeout(() => {
              previewRef.current?.jumpToSourceLine(res.line);
            }, 80);
          }
          break;
        }
      }
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [activeEditorLine, citationOptions, compiled.outline, handleRecompileNow, showToast],
  );

  const remoteSnapshot = useMemo(
    () => ({
      docTitle: activeLocalFile ? activeLocalFile.path : activeDoc.title,
      outline: compiled.outline.map((item) => ({
        title: item.title,
        line: item.line,
        level: item.level,
        numberLabel: item.numberLabel,
      })),
      zoom: previewZoom,
      paperStyle: skin.paperStyle,
      scrollSyncEnabled,
      zenMode,
      activeLine: activeEditorLine,
    }),
    [
      activeDoc.title,
      activeEditorLine,
      activeLocalFile,
      compiled.outline,
      previewZoom,
      scrollSyncEnabled,
      skin.paperStyle,
      zenMode,
    ],
  );

  const remoteControl = useDesktopRemoteControl({
    code: remotePairingCode,
    snapshot: remoteSnapshot,
    onExecuteCommand: handleRemoteCommand,
  });

  return (
    <div className="relative h-screen w-screen flex flex-col overflow-hidden text-slate-900 dark:text-slate-100">
      <FluidBackdrop skin={skin} />

      {/* Top Navigation Bar — Clean 3-Zone Contract */}
      <header className="no-print h-13 sm:h-14 shrink-0 lumina-glass lumina-topbar border-b border-slate-200/75 dark:border-white/[0.08] px-3 sm:px-5 flex items-center justify-between gap-3 lg:gap-5">
        {/* Zone 1: Brand wordmark + Sidebar toggle + Active Doc / Local Folder breadcrumb */}
        <div className="flex items-center gap-2 shrink-0 min-w-0">
          {!zenMode && (
            <button
              type="button"
              onClick={() => setSidebarOpen((v) => !v)}
              aria-label={sidebarOpen ? '收起侧边栏' : '展开侧边栏'}
              className="hidden lg:inline-flex p-1.5 rounded-lg text-slate-600 dark:text-slate-300 hover:bg-slate-900/6 dark:hover:bg-white/[0.08] transition-colors cursor-pointer shrink-0"
            >
              <PanelLeft className="w-4 h-4" />
            </button>
          )}
          <div className="flex items-center gap-2 shrink-0">
            <img
              src="/pwa-192x192.png"
              alt="Cyver-BMZY"
              referrerPolicy="no-referrer"
              className="w-6 h-6 rounded-md shadow-xs shrink-0"
            />
            <span className="text-base font-bold tracking-tight text-slate-950 dark:text-white whitespace-nowrap shrink-0">
              Cyver-BMZY
            </span>
          </div>
          <span aria-hidden="true" className="hidden lg:inline text-slate-300 dark:text-white/20 shrink-0">
            /
          </span>
          {localWorkspace && activeLocalFile ? (
            <div className="hidden lg:flex items-center gap-1.5 text-xs text-slate-700 dark:text-slate-200 min-w-0">
              <FolderOpen className="w-3.5 h-3.5 text-[var(--accent)] shrink-0" />
              <span className="truncate font-mono max-w-[160px]">
                {localWorkspace.folderName}/{activeLocalFile.path}
              </span>
            </div>
          ) : (
            <input
              type="text"
              aria-label="当前文档标题"
              value={activeDoc.title}
              onChange={(e) => handleTitleChange(e.target.value)}
              maxLength={120}
              className="hidden lg:block w-32 xl:w-44 text-xs font-medium text-slate-700 dark:text-slate-200 bg-transparent border border-transparent hover:border-slate-300/70 dark:hover:border-white/15 focus:border-[var(--accent)] rounded-md px-2 py-1 focus:outline-none truncate"
            />
          )}
        </div>

        {/* Zone 2: Concise single-line workspace navigation links */}
        <nav aria-label="主工作区功能" className="flex-1 min-w-0 flex items-center justify-start lg:justify-center gap-3 lg:gap-4 xl:gap-5 text-xs sm:text-[13px] font-medium text-slate-600 dark:text-slate-300 overflow-x-auto">
          <button
            type="button"
            onClick={() => setTemplatesOpen(true)}
            className="hover:text-slate-950 dark:hover:text-white transition-colors whitespace-nowrap shrink-0 cursor-pointer py-1"
          >
            模板库
          </button>
          <button
            type="button"
            onClick={() => setReferencesOpen(true)}
            className="hover:text-slate-950 dark:hover:text-white transition-colors whitespace-nowrap shrink-0 cursor-pointer py-1"
          >
            参考文献{citationOptions.length > 0 ? ` (${citationOptions.length})` : ''}
          </button>
          <button
            type="button"
            onClick={() => setCompilerModalOpen(true)}
            className="hover:text-slate-950 dark:hover:text-white transition-colors whitespace-nowrap shrink-0 cursor-pointer py-1"
          >
            编译设置
          </button>
          <button
            type="button"
            onClick={() => setThemeStudioOpen(true)}
            className="hover:text-slate-950 dark:hover:text-white transition-colors whitespace-nowrap shrink-0 cursor-pointer py-1"
          >
            皮肤壁纸
          </button>
          <button
            type="button"
            onClick={() => {
              setDiagnosticsTab('diagnostics');
              setDiagnosticsOpen((v) => !v);
            }}
            className={`inline-flex items-center gap-1.5 hover:text-slate-950 dark:hover:text-white transition-colors whitespace-nowrap shrink-0 cursor-pointer py-1 ${
              diagnosticsOpen ? 'text-[var(--accent)] font-semibold' : ''
            }`}
          >
            {totalErrorCount > 0 ? (
              <AlertCircle className="w-3.5 h-3.5 text-amber-500 shrink-0" />
            ) : (
              <CheckCircle2 className="w-3.5 h-3.5 text-emerald-500 shrink-0" />
            )}
            <span>语法纠错{totalErrorCount > 0 ? ` (${totalErrorCount})` : ''}</span>
          </button>
          <button
            type="button"
            onClick={() => setCollabOpen(true)}
            className={`inline-flex items-center gap-1.5 hover:text-slate-950 dark:hover:text-white transition-colors whitespace-nowrap shrink-0 cursor-pointer py-1 ${
              collab.status === 'connected' ? 'text-[var(--accent)] font-semibold' : ''
            }`}
          >
            {collab.status === 'connected' && <Users className="w-3.5 h-3.5 shrink-0" />}
            <span>{collab.status === 'connected' ? `协同中 (${collab.peers.length})` : '多端协同'}</span>
          </button>
          <button
            type="button"
            data-testid="open-remote-control-btn"
            onClick={() => setRemoteModalOpen(true)}
            className={`inline-flex items-center gap-1.5 hover:text-slate-950 dark:hover:text-white transition-colors whitespace-nowrap shrink-0 cursor-pointer py-1 ${
              remoteControl.phones.length > 0 ? 'text-emerald-600 dark:text-emerald-400 font-semibold' : ''
            }`}
          >
            <Smartphone className="w-3.5 h-3.5 shrink-0" />
            <span>
              {remoteControl.phones.length > 0
                ? `已连手机 (${remoteControl.phones.length})`
                : '手机遥控'}
            </span>
          </button>
          <button
            type="button"
            onClick={() => setZenMode((v) => !v)}
            aria-label={zenMode ? '退出专注模式' : '开启专注模式'}
            className="hidden xl:inline-flex items-center gap-1 hover:text-slate-950 dark:hover:text-white transition-colors whitespace-nowrap shrink-0 cursor-pointer py-1"
          >
            {zenMode ? <Minimize2 className="w-3.5 h-3.5" /> : <Maximize2 className="w-3.5 h-3.5" />}
            <span>{zenMode ? '退出专注' : '专注'}</span>
          </button>
        </nav>

        {/* Zone 3: View Mode Switcher + quiet .tex download + Primary CTA (One-Click PDF Export) */}
        <div className="flex items-center gap-2 shrink-0">
          <div
            role="group"
            aria-label="工作区视图模式"
            className="hidden sm:flex items-center gap-0.5 p-0.5 rounded-lg bg-slate-200/70 dark:bg-white/[0.06] border border-slate-200/60 dark:border-white/[0.06]"
          >
            {(
              [
                { id: 'split', label: '分屏', Icon: Columns2 },
                { id: 'editor', label: '源码', Icon: Code2 },
                { id: 'preview', label: '预览', Icon: Eye },
              ] as const
            ).map(({ id, label, Icon }) => (
              <button
                key={id}
                type="button"
                data-testid={`view-mode-${id}`}
                aria-pressed={workspaceView === id}
                onClick={() => setWorkspaceView(id)}
                title={id === 'split' ? '双栏分屏视图' : id === 'editor' ? '仅源码编辑视图' : '仅实时预览视图'}
                className={`inline-flex items-center gap-1 px-2 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                  workspaceView === id
                    ? 'bg-white dark:bg-white/[0.14] text-slate-900 dark:text-white shadow-xs'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                }`}
              >
                <Icon className="w-3.5 h-3.5 shrink-0" />
                <span className="hidden md:inline">{label}</span>
              </button>
            ))}
          </div>
          <PWAInstallButton onToast={showToast} pwaUpdate={pwaUpdate} />
          <button
            type="button"
            onClick={handleDownloadTex}
            aria-label="下载 .tex 源码"
            title="下载当前源码文件"
            className="hidden sm:inline-flex p-2 rounded-lg text-slate-600 dark:text-slate-300 hover:bg-slate-900/6 dark:hover:bg-white/[0.08] transition-colors cursor-pointer"
          >
            <FileDown className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={handleExportPdf}
            className="inline-flex items-center gap-1.5 px-3.5 py-1.5 sm:px-4 sm:py-2 rounded-lg text-xs font-medium text-white shadow-xs transition-opacity hover:opacity-90 whitespace-nowrap shrink-0 cursor-pointer"
            style={{ backgroundColor: 'var(--accent)' }}
          >
            <Download className="w-3.5 h-3.5" />
            <span>导出 PDF</span>
          </button>
        </div>
      </header>

      {/* Compact View Switcher (visible below sm breakpoint; defaults to split so preview is always visible) */}
      <div className="no-print flex sm:hidden items-center justify-between px-3 py-1.5 lumina-glass border-b border-slate-200/70 dark:border-white/[0.08] shrink-0">
        <div className="grid grid-cols-3 gap-1 p-0.5 rounded-lg bg-slate-200/70 dark:bg-white/[0.06] w-full">
          <button
            type="button"
            data-testid="compact-view-split"
            aria-pressed={workspaceView === 'split'}
            onClick={() => setWorkspaceView('split')}
            className={`py-1 text-xs font-medium rounded-md transition-colors cursor-pointer ${
              workspaceView === 'split'
                ? 'bg-white dark:bg-white/[0.12] text-slate-900 dark:text-white shadow-xs'
                : 'text-slate-600 dark:text-slate-400'
            }`}
          >
            双栏分屏
          </button>
          <button
            type="button"
            data-testid="compact-view-editor"
            aria-pressed={workspaceView === 'editor'}
            onClick={() => setWorkspaceView('editor')}
            className={`py-1 text-xs font-medium rounded-md transition-colors cursor-pointer ${
              workspaceView === 'editor'
                ? 'bg-white dark:bg-white/[0.12] text-slate-900 dark:text-white shadow-xs'
                : 'text-slate-600 dark:text-slate-400'
            }`}
          >
            仅源码
          </button>
          <button
            type="button"
            data-testid="compact-view-preview"
            aria-pressed={workspaceView === 'preview'}
            onClick={() => setWorkspaceView('preview')}
            className={`py-1 text-xs font-medium rounded-md transition-colors cursor-pointer ${
              workspaceView === 'preview'
                ? 'bg-white dark:bg-white/[0.12] text-slate-900 dark:text-white shadow-xs'
                : 'text-slate-600 dark:text-slate-400'
            }`}
          >
            仅预览
          </button>
        </div>
      </div>

      {/* Main Split Workspace */}
      <main className="flex-1 flex min-h-0 overflow-hidden">
        {!zenMode && sidebarOpen && (
          <div className="hidden lg:flex h-full">
            <Sidebar
              documents={documents}
              activeDocId={activeDoc.id}
              onSelectDoc={(id) => {
                setActiveLocalFilePath(null);
                setActiveDocId(id);
                setAiDiagnostics([]);
                setAiSummary(null);
              }}
              onCreateDoc={handleCreateDoc}
              onDeleteDoc={handleDeleteDoc}
              localWorkspace={localWorkspace}
              activeLocalFilePath={activeLocalFilePath}
              onConnectLocalFolder={handleConnectLocalFolder}
              onFallbackFolderFiles={handleFallbackFolderFiles}
              onLoadSampleMultiFile={handleLoadSampleMultiFile}
              onSelectLocalFile={(path) => {
                const entry = localWorkspace?.files.find((f) => f.path === path);
                if (!entry) return;
                if (entry.kind === 'image') {
                  editorRef.current?.insertSnippet(
                    `\n\\begin{figure}\n  \\includegraphics[width=0.85\\textwidth]{${entry.path}}\n  \\caption{${entry.name}}\n\\end{figure}\n`,
                    0,
                  );
                  showToast(`已在光标处插入本地图片引用：${entry.path}`);
                  return;
                }
                setActiveLocalFilePath(path);
                setAiDiagnostics([]);
                setAiSummary(null);
              }}
              onSetMainLocalFile={(path) => {
                setLocalWorkspace((prev) => (prev ? { ...prev, mainFilePath: path } : null));
                showToast(`已将 ${path} 设为主编译入口`);
              }}
              onCreateLocalFile={handleCreateLocalFile}
              onSaveLocalFile={handleSaveActiveLocalFile}
              onRefreshLocalFolder={handleRefreshLocalFolder}
              onDisconnectLocalFolder={handleDisconnectLocalFolder}
              folderInputRef={folderInputRef}
              outline={compiled.outline}
              onJumpToLine={(line) => {
                editorRef.current?.jumpToLine(line, { flash: true });
                previewRef.current?.jumpToSourceLine(line);
              }}
              onInsertSymbol={(tex) => editorRef.current?.insertSnippet(tex, 0)}
              user={user}
              authLoading={authLoading}
              cloudSyncStatus={cloudSyncStatus}
              onSignIn={() => setAuthModalOpen(true)}
              onSignOut={handleSignOut}
              onResendVerification={handleResendVerification}
            />
          </div>
        )}

        <div className="flex-1 flex flex-col min-w-0 min-h-0">
          <div
            data-testid="workspace-split-grid"
            className={`flex-1 grid min-w-0 min-h-0 overflow-hidden ${
              workspaceView === 'split'
                ? 'grid-cols-1 grid-rows-2 min-[540px]:grid-cols-2 min-[540px]:grid-rows-1'
                : 'grid-cols-1 grid-rows-1'
            }`}
          >
            <div
              className={`min-w-0 min-h-0 h-full overflow-hidden ${
                workspaceView === 'preview'
                  ? 'hidden'
                  : workspaceView === 'split'
                    ? 'block border-b border-slate-200/75 dark:border-white/[0.08] min-[540px]:border-b-0'
                    : 'block'
              }`}
            >
              <ErrorBoundary fallbackTitle="源码编辑器渲染异常">
                <LatexEditorPane
                  ref={editorRef}
                  value={editorContent}
                  onChange={handleContentChange}
                  onCursorLineChange={(line) => {
                    setActiveEditorLine(line);
                    if (collab.status === 'connected' && !activeLocalFile) collab.broadcastCursor(line);
                  }}
                  onScrollLineChange={(line, totalLines) => {
                    if (scrollSyncEnabled) {
                      previewRef.current?.syncToSourceLine(line, totalLines);
                    }
                  }}
                  onSyncToPreview={(line) => {
                    if (workspaceView === 'editor') {
                      setWorkspaceView('split');
                      window.setTimeout(() => previewRef.current?.jumpToSourceLine(line), 60);
                    } else {
                      previewRef.current?.jumpToSourceLine(line);
                    }
                    showToast(`已将预览同步至第 ${line} 行对应区域`);
                  }}
                  onQuickSave={() => {
                    if (activeLocalFile) {
                      handleSaveActiveLocalFile();
                    } else {
                      scheduleCloudSave(activeDoc);
                      showToast(user ? '已触发云端同步保存' : '已自动保存到本地');
                    }
                  }}
                  onCompileNow={() => {
                    handleRecompileNow();
                    showToast(`已使用 ${activeEngineMeta.name} 重新编译 · 已保持当前观看位置`);
                  }}
                  activeFileLabel={activeLocalFile ? activeLocalFile.path : undefined}
                  engineLabel={`${activeEngineMeta.shortLabel} · TL${compilerConfig.texLiveVersion}`}
                  fontSize={skin.fontSize}
                  diagnostics={[...compiled.diagnostics, ...aiDiagnostics]}
                  citationOptions={citationOptions}
                  workspaceImages={workspaceImages}
                  onUploadImageAsset={(file) => {
                    if (file.size > 15 * 1024 * 1024) {
                      showToast('图片体积超出 15MB 上限，请压缩后再上传');
                      return null;
                    }
                    const safeName = file.name.replace(/[^a-zA-Z0-9._\u4e00-\u9fff-]/g, '_');
                    const path = `figures/${safeName}`;
                    const objectUrl = URL.createObjectURL(file);
                    const asset: WorkspaceImageAsset = { path, name: safeName, objectUrl };
                    setUploadedImages((prev) => {
                      const existing = prev.find((p) => p.path === path);
                      if (existing) URL.revokeObjectURL(existing.objectUrl);
                      return [...prev.filter((p) => p.path !== path), asset];
                    });
                    showToast(`已载入本地图片：${path}`);
                    return asset;
                  }}
                  onOpenReferenceManager={() => setReferencesOpen(true)}
                  onVoiceCommand={handleVoiceWorkspaceAction}
                  onToast={showToast}
                />
              </ErrorBoundary>
            </div>

            <div
              className={`min-w-0 min-h-0 h-full overflow-hidden ${
                workspaceView === 'editor' ? 'hidden' : 'block'
              }`}
            >
              <ErrorBoundary fallbackTitle="实时排版预览渲染异常">
                <PreviewPane
                  ref={previewRef}
                  docKey={activeLocalFile ? `local:${activeLocalFile.path}` : activeDoc.id}
                  sourceText={liveCompileInputs.source}
                  compileRevision={manualCompileRevision}
                  compiled={compiled}
                  compilerConfig={compilerConfig}
                  hasPendingEdits={hasPendingEdits}
                  scrollSyncEnabled={scrollSyncEnabled}
                  onToggleScrollSync={() => {
                    setScrollSyncEnabled((prev) => {
                      const next = !prev;
                      showToast(next ? '已开启双栏滚动与进度同步' : '已暂停双栏滚动同步');
                      return next;
                    });
                  }}
                  onPreviewScrollLine={(line) => {
                    if (scrollSyncEnabled) {
                      editorRef.current?.syncToSourceLine(line);
                    }
                  }}
                  onRecompileNow={() => {
                    handleRecompileNow();
                    showToast(`已完成 ${activeEngineMeta.name} 编译 (${compiled.compileDurationMs}ms) · 已保持当前观看位置`);
                  }}
                  onOpenMathQuickRef={() => setMathQuickRefOpen(true)}
                  onOpenCompilerSettings={() => setCompilerModalOpen(true)}
                  onOpenBuildLog={() => {
                    setDiagnosticsTab('log');
                    setDiagnosticsOpen(true);
                  }}
                  onSyncTexJump={(loc) => {
                    if (workspaceView === 'preview') {
                      setWorkspaceView('split');
                      window.setTimeout(() => {
                        editorRef.current?.jumpToLine(loc.line, {
                          colStart: loc.colStart,
                          colEnd: loc.colEnd,
                          flash: true,
                        });
                      }, 60);
                    } else {
                      editorRef.current?.jumpToLine(loc.line, {
                        colStart: loc.colStart,
                        colEnd: loc.colEnd,
                        flash: true,
                      });
                    }
                    showToast(`SyncTeX 已定位至源码第 ${loc.line} 行`);
                  }}
                  zoom={previewZoom}
                  onZoomChange={setPreviewZoom}
                  paperStyle={skin.paperStyle}
                  onPaperStyleChange={(paperStyle) => handleUpdateSkin({ paperStyle })}
                />
              </ErrorBoundary>
            </div>
          </div>

          <DiagnosticsDrawer
            open={diagnosticsOpen}
            activeTab={diagnosticsTab}
            onTabChange={setDiagnosticsTab}
            onClose={() => setDiagnosticsOpen(false)}
            localDiagnostics={compiled.diagnostics}
            aiDiagnostics={aiDiagnostics}
            compileLog={compiled.compileLog}
            resolvedFiles={compiled.resolvedFiles}
            aiSummary={aiSummary}
            aiLoading={aiLoading}
            aiError={aiError}
            onRunAiCheck={handleRunAiCheck}
            onJumpToLine={(line) => {
              editorRef.current?.jumpToLine(line, { flash: true });
              previewRef.current?.jumpToSourceLine(line);
            }}
            onApplyFix={handleApplyFix}
            onApplyAllFixes={handleApplyAllFixes}
          />
        </div>
      </main>

      {/* Modals */}
      <TemplateGalleryModal
        open={templatesOpen}
        onClose={() => setTemplatesOpen(false)}
        onCreateFromTemplate={handleCreateFromTemplate}
        onApplyToCurrent={handleApplyTemplateToCurrent}
      />

      <ReferenceManagerModal
        open={referencesOpen}
        onClose={() => setReferencesOpen(false)}
        references={references}
        onReferencesChange={setReferences}
        citationStyle={citationStyle}
        onCitationStyleChange={setCitationStyle}
        onExtractFromCurrentPaper={handleExtractFromCurrentPaper}
        onWriteBibliographyToPaper={handleWriteBibliographyToPaper}
        onInsertCitationKey={(key) => {
          editorRef.current?.insertSnippet(`\\cite{${key}}`, 0);
          showToast(`已在正文光标处插入 \\cite{${key}}`);
        }}
        onToast={showToast}
      />

      <CompilerSettingsModal
        open={compilerModalOpen}
        onClose={() => setCompilerModalOpen(false)}
        config={compilerConfig}
        onUpdateConfig={handleUpdateCompilerConfig}
        availableTexFiles={availableTexFiles}
        mainFilePath={localWorkspace?.mainFilePath}
        onMainFileChange={(path) => {
          setLocalWorkspace((prev) => (prev ? { ...prev, mainFilePath: path } : null));
          showToast(`主入口已切换为 ${path}`);
        }}
        onRecompileNow={handleRecompileNow}
      />

      <ThemeStudioModal
        open={themeStudioOpen}
        onClose={() => setThemeStudioOpen(false)}
        skin={skin}
        onUpdateSkin={handleUpdateSkin}
        onResetSkin={() => setSkin(DEFAULT_SKIN)}
      />

      <CollabModal
        open={collabOpen}
        onClose={() => setCollabOpen(false)}
        roomId={collab.roomId}
        status={collab.status}
        peers={collab.peers}
        clientId={collab.clientId}
        errorMessage={collab.errorMessage}
        onStartRoom={(code) => collab.joinRoom(code, activeDoc.title, activeDoc.content)}
        onLeaveRoom={() => {
          collab.leaveRoom();
          showToast('已断开协同房间');
        }}
      />

      <MathQuickRefModal
        open={mathQuickRefOpen}
        onClose={() => setMathQuickRefOpen(false)}
        sourceText={editorContent}
        onInsertMacro={handleInsertMathMacro}
        onInjectPackage={handleInjectPreamblePackage}
      />

      <RemoteControlModal
        open={remoteModalOpen}
        onClose={() => setRemoteModalOpen(false)}
        pairingCode={remotePairingCode}
        onRegenerateCode={handleRegeneratePairingCode}
        wsStatus={remoteControl.status}
        phones={remoteControl.phones}
        commandLogs={remoteControl.commandLogs}
      />

      <AuthModal
        open={authModalOpen}
        onClose={() => setAuthModalOpen(false)}
        onGoogleSignIn={handleGoogleSignIn}
        onEmailSignIn={handleEmailSignIn}
        onEmailRegister={handleEmailRegister}
        onPasswordReset={handlePasswordReset}
        onExportBackup={handleExportWorkspaceBackup}
        onImportBackupFile={handleImportWorkspaceBackupFile}
        documentCount={documents.length}
      />

      <OfflineIndicator />
      <PWAUpdateBanner pwaUpdate={pwaUpdate} />

      {/* Quiet Transient Feedback Toast */}
      {toastMessage && (
        <div
          role="status"
          aria-live="polite"
          className="no-print fixed bottom-5 right-5 z-50 max-w-md break-words leading-relaxed px-4 py-2.5 rounded-lg bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-950 text-xs font-medium shadow-xl border border-white/10 dark:border-slate-300"
        >
          {toastMessage}
        </div>
      )}
    </div>
  );
}
