import React, { createContext, useContext, useState, useEffect, useMemo, useRef, ReactNode } from 'react';
import {
  ViewMode,
  ThemePreference,
  Note,
  Relic,
  Fragment,
  Project,
  ProjectSection,
  ProjectStatus,
  ProjectWritingMode,
  RelicType,
  FragmentType,
  ManualNoteType,
  NoteType,
  StreamFilter,
  DiscoverSourceItem,
  ConnectionAnalysis,
  DiscoverConnectionRecord,
  AiHealthStatus,
  AiRoutingConfig,
} from '../types';
import {
  computeProjectProgress,
  countProjectTotalWords,
  compileProjectMasterHtml,
  getSortedProjectSections,
} from '../lib/projectMaster';
import { INITIAL_NOTES, INITIAL_FRAGMENTS, INITIAL_RELICS, INITIAL_PROJECTS } from '../data/mockData';
import type { User } from '@supabase/supabase-js';
import {
  isSupabaseConfigured,
  getSupabaseSession,
  onSupabaseAuthStateChange,
  signInWithEmailPassword,
  signUpWithEmailPassword,
  signOutFromSupabase,
  updateSupabasePassword,
  fetchNotesFromSupabase,
  upsertNoteToSupabase,
  deleteNoteFromSupabase,
  fetchFragmentsFromSupabase,
  upsertFragmentToSupabase,
  deleteFragmentFromSupabase,
  fetchProjectsFromSupabase,
  upsertProjectToSupabase,
  deleteProjectFromSupabase,
  normalizeProjectStatus,
  subscribeToRealtimeChanges,
  searchNotesSemantic,
  searchFragmentsSemantic,
  fetchDiscoverConnectionsFromSupabase,
  upsertDiscoverConnectionToSupabase,
  restoreDismissedDiscoverConnectionsInSupabase,
  unlinkDiscoverConnectionInSupabase,
  fetchFragmentEmbeddingById,
  deleteDiscoverConnectionsForItem,
  deleteCopilotChatFromSupabase,
} from '../lib/supabase';
import { clearCopilotMessages } from '../lib/copilotStorage';
import {
  isCloudflareAiConfigured,
  embedAndSyncNote,
  embedAndSyncFragment,
  generateBgeM3Embedding,
  cleanTextForEmbedding,
} from '../lib/cloudflareEmbedding';
import {
  makePairKey,
  noteToDiscoverItem,
  fragmentToDiscoverItem,
  stripSynthesisSourcesFooter,
  fetchAiHealthStatus,
} from '../lib/discoverAi';
import {
  loadStoredAiRouting,
  saveStoredAiRouting,
  clearStoredAiRouting,
  hasStoredAiRouting,
  routingFromHealthStatus,
} from '../lib/aiRoutingStorage';
import {
  loadPendingSyncQueue,
  clearPendingSyncQueue,
  hasPendingSyncItems,
  enqueueUpsertNote,
  dequeueUpsertNote,
  enqueueDeleteNote,
  dequeueDeleteNote,
  enqueueUpsertFragment,
  dequeueUpsertFragment,
  enqueueDeleteFragment,
  dequeueDeleteFragment,
  enqueueUpsertConnection,
  dequeueUpsertConnection,
  enqueueDeleteConnection,
  dequeueDeleteConnection,
  enqueueUpsertProject,
  dequeueUpsertProject,
  enqueueDeleteProject,
  dequeueDeleteProject,
} from '../lib/offlineSyncQueue';
import { scrollToTop } from '../hooks/useScrollRestoration';

export type DiscoverTab = 'synthesis' | 'connections' | 'clusters';

export interface LibraryViewPrefs {
  search: string;
  selectedType: string;
  referenceScope: 'all' | 'books';
  selectedTag: string | null;
  viewLayout: 'grid' | 'list';
  sortBy: 'updated' | 'created' | 'alpha';
  showArchivedOnly: boolean;
  showFavoritesOnly: boolean;
}

export interface FragmentsViewPrefs {
  search: string;
  selectedType: string;
  showFavoritesOnly: boolean;
  sortBy: 'recent' | 'alpha';
  viewMode: 'grid' | 'list';
}

interface NoesisHistoryEntry {
  __noesis: true;
  idx: number;
  view: ViewMode;
  noteId: string;
  projectId: string | null;
  fragmentDrawerOpen: boolean;
  fragmentId: string | null;
  overlayId: string | null;
}

interface NoesisContextType {
  // Theme
  theme: ThemePreference;
  setTheme: (theme: ThemePreference) => void;

  // Navigation & PWA History
  activeView: ViewMode;
  setActiveView: (view: ViewMode) => void;
  selectTab: (tab: ViewMode) => void;
  activeStreamFilter: StreamFilter;
  setActiveStreamFilter: (filter: StreamFilter) => void;
  // Backward compatibility alias for stream filter
  activeNotebookId: string | null;
  setActiveNotebookId: (id: string | null) => void;

  activeNoteId: string;
  setActiveNoteId: (id: string) => void;
  navigateBack: () => void;
  backTargetLabel: string;
  openNoteFromFragment: (noteId: string) => void;
  exitDeletedNote: (noteId: string) => void;
  exitDeletedFragment: (fragmentId: string) => void;
  registerOverlay: (id: string, onClose: () => void) => void;
  unregisterOverlay: (id: string) => void;

  // Persistent View Tab & Filter Preferences
  discoverTab: DiscoverTab;
  setDiscoverTab: React.Dispatch<React.SetStateAction<DiscoverTab>>;
  libraryViewPrefs: LibraryViewPrefs;
  setLibraryViewPrefs: React.Dispatch<React.SetStateAction<LibraryViewPrefs>>;
  fragmentsViewPrefs: FragmentsViewPrefs;
  setFragmentsViewPrefs: React.Dispatch<React.SetStateAction<FragmentsViewPrefs>>;

  searchQuery: string;
  setSearchQuery: (query: string) => void;
  selectedTag: string | null;
  setSelectedTag: (tag: string | null) => void;
  isSidebarCollapsed: boolean;
  toggleSidebar: () => void;
  isMobileDrawerOpen: boolean;
  setIsMobileDrawerOpen: (open: boolean) => void;
  isQuickCaptureOpen: boolean;
  setIsQuickCaptureOpen: (open: boolean) => void;
  isQuickJumpOpen: boolean;
  openQuickJump: () => void;
  closeQuickJump: () => void;

  // Notes
  notes: Note[];
  activeNote: Note | undefined;
  createNote: (type?: ManualNoteType, options?: { openInEditor?: boolean; bookMeta?: Note['bookMeta'] }) => string;
  createNoteFromCopilot: (data: {
    title: string;
    content: string;
    tags?: string[];
    source?: string;
    sourceNoteId?: string;
    type?: ManualNoteType;
  }) => string;
  updateNote: (id: string, updates: Partial<Note>) => void;
  flushNoteSave: (id: string) => void;
  flushNoteOnExit: (id: string, triggerAutoEmbed?: boolean) => Promise<void>;
  deleteNote: (id: string) => void;
  discardNoteIfEmpty: (id: string) => boolean;
  toggleFavoriteNote: (id: string) => void;
  toggleArchiveNote: (id: string) => void;
  linkRelatedNote: (noteId: string, targetNoteId: string) => void;
  unlinkRelatedNote: (noteId: string, targetNoteId: string) => void;

  // Fragments (Micro-notes & Captures)
  fragments: Fragment[];
  relics: Fragment[]; // alias for backward-compatibility
  activeFragmentId: string | null;
  setActiveFragmentId: (id: string | null) => void;
  isFragmentDrawerOpen: boolean;
  openFragmentDrawer: (fragmentId?: string | null) => void;
  closeFragmentDrawer: () => void;
  createFragment: (data: { type: FragmentType; title: string; content: string; tags: string[]; source?: string }) => string;
  updateFragment: (id: string, updates: Partial<Fragment>) => void;
  flushFragmentSave: (id: string) => void;
  flushFragmentOnExit: (id: string, triggerAutoEmbed?: boolean) => Promise<void>;
  deleteFragment: (id: string) => void;
  toggleStarFragment: (id: string) => void;
  createRelic: (data: { type: RelicType; title: string; content: string; tags: string[]; source?: string }) => void;
  deleteRelic: (id: string) => void;
  toggleStarRelic: (id: string) => void;

  // Projects
  projects: Project[];
  activeProjectId: string | null;
  setActiveProjectId: (id: string | null) => void;
  openProject: (projectId: string) => void;
  closeProject: () => void;
  exitDeletedProject: (projectId: string) => void;
  projectsTableMissing: boolean;
  createProject: (params: {
    title: string;
    description?: string;
    mode?: ProjectWritingMode;
    status?: ProjectStatus;
    enableWordGoal?: boolean;
    targetWordCount?: number;
    deadline?: string;
    initialSections?: string[];
    initialMilestones?: string[];
    noteIds?: string[];
    fragmentIds?: string[];
  }) => string;
  updateProject: (id: string, updates: Partial<Project>) => void;
  deleteProject: (id: string) => void;
  flushProjectSave: (projectId: string) => void;
  addProjectSection: (projectId: string, title: string, initialContent?: string) => string;
  updateProjectSection: (
    projectId: string,
    sectionId: string,
    updates: Partial<Pick<ProjectSection, 'title' | 'content' | 'status' | 'order'>>
  ) => void;
  deleteProjectSection: (projectId: string, sectionId: string) => void;
  moveProjectSection: (projectId: string, sectionId: string, direction: 'up' | 'down') => void;
  toggleProjectSectionStatus: (projectId: string, sectionId: string) => void;
  convertMilestonesToSections: (projectId: string) => void;
  saveProjectMasterCopyToLibrary: (projectId: string) => string | null;
  toggleProjectMilestone: (projectId: string, milestoneId: string) => void;
  addProjectMilestone: (projectId: string, title: string) => void;
  updateProjectMilestone: (projectId: string, milestoneId: string, title: string) => void;
  deleteProjectMilestone: (projectId: string, milestoneId: string) => void;
  linkItemToProject: (projectId: string, kind: 'note' | 'fragment', itemId: string) => void;
  unlinkItemFromProject: (projectId: string, kind: 'note' | 'fragment', itemId: string) => void;

  // Auth & Security
  authUser: User | null;
  authLoading: boolean;
  offlineBypass: boolean;
  enterOfflineMode: () => void;
  exitOfflineMode: () => void;
  safetyModalAction: 'offline-logout' | 'wipe-local-exit' | 'reset-workspace' | null;
  closeSafetyModal: () => void;
  confirmSafetyAction: () => Promise<void>;
  requestSignOut: () => void;
  requestWipeLocalExit: () => void;
  requestResetWorkspace: () => void;
  signIn: (email: string, password: string) => Promise<{ ok: boolean; error?: string }>;
  signUp: (
    email: string,
    password: string
  ) => Promise<{ ok: boolean; needsConfirmation?: boolean; error?: string }>;
  signOut: () => Promise<void>;
  updatePassword: (newPassword: string) => Promise<{ ok: boolean; error?: string }>;

  // Supabase & Embedding Integration
  isSupabaseConnected: boolean;
  isCloudflareConnected: boolean;
  syncStatus: 'synced' | 'syncing' | 'offline' | 'error';
  autoSyncNotice: string | null;
  syncAllToSupabase: () => Promise<{
    success: boolean;
    notesCount: number;
    fragmentsCount: number;
    projectsCount?: number;
  }>;
  manualEmbedNote: (noteId: string) => Promise<boolean>;
  manualRemoveEmbedNote: (noteId: string) => Promise<boolean>;
  toggleExcludeNoteFromEmbed: (noteId: string) => Promise<void>;
  manualEmbedFragment: (fragmentId: string) => Promise<boolean>;
  manualRemoveEmbedFragment: (fragmentId: string) => Promise<boolean>;

  // AI Semantic Search & Multi-Provider Model Routing
  aiHealth: AiHealthStatus | null;
  aiHealthLoading: boolean;
  refreshAiHealth: () => Promise<void>;
  aiRouting: AiRoutingConfig;
  setAiRouting: (next: AiRoutingConfig) => void;
  resetAiRoutingToDefaults: () => void;
  isSemanticSearch: boolean;
  setIsSemanticSearch: (active: boolean) => void;
  semanticSensitivity: 'broad' | 'standard' | 'strict';
  setSemanticSensitivity: (sensitivity: 'broad' | 'standard' | 'strict') => void;
  semanticThreshold: number;
  performSemanticNoteSearch: (query: string) => Promise<{ id: string; similarity: number }[] | null>;
  performSemanticFragmentSearch: (
    query: string
  ) => Promise<{ id: string; similarity: number }[] | null>;
  performSemanticGlobalSearch: (
    query: string
  ) => Promise<{
    notes: { id: string; similarity: number }[];
    fragments: { id: string; similarity: number }[];
  } | null>;

  // Discover & Synthesis Foundation
  dismissedConnections: string[];
  approvedConnections: string[];
  connectionAnalyses: Record<string, ConnectionAnalysis>;
  dismissConnection: (itemA: DiscoverSourceItem, itemB: DiscoverSourceItem) => void;
  approveConnection: (itemA: DiscoverSourceItem, itemB: DiscoverSourceItem) => void;
  saveConnectionAnalysis: (
    itemA: DiscoverSourceItem,
    itemB: DiscoverSourceItem,
    analysis: ConnectionAnalysis
  ) => void;
  unlinkDiscoverConnection: (idA: string, idB: string) => void;
  promoteFragmentToNote: (
    fragmentId: string
  ) => Promise<{ ok: boolean; noteId?: string; error?: string }>;
  resetDismissedConnections: () => void;
  performUnifiedSemanticSearch: (query: string, customThreshold?: number) => Promise<DiscoverSourceItem[]>;
  synthesisTargetNoteId: string | null;
  startUpdateSynthesis: (noteId: string) => void;
  clearSynthesisTarget: () => void;
  pendingSynthesisSeed: { items: DiscoverSourceItem[]; topic?: string; nonce: number } | null;
  sendToDiscoverSynthesis: (items: DiscoverSourceItem[], topicHint?: string) => void;
  clearPendingSynthesisSeed: () => void;
  saveSynthesizedNote: (params: {
    title: string;
    htmlContent: string;
    tags: string[];
    sourceItems: DiscoverSourceItem[];
  }) => string;
  updateSynthesizedNote: (params: {
    targetNoteId: string;
    title: string;
    htmlContent: string;
    tags: string[];
    newSourceItems: DiscoverSourceItem[];
    allResolvedSourceItems: DiscoverSourceItem[];
  }) => boolean;
}

const NoesisContext = createContext<NoesisContextType | undefined>(undefined);

export const NoesisProvider: React.FC<{ children: ReactNode }> = ({ children }) => {
  // Theme state
  const [theme, setThemeState] = useState<ThemePreference>(() => {
    const saved = localStorage.getItem('noesis_theme');
    return (saved as ThemePreference) || 'light';
  });

  useEffect(() => {
    localStorage.setItem('noesis_theme', theme);
    const root = document.documentElement;
    const mediaQuery = window.matchMedia('(prefers-color-scheme: dark)');

    const applyTheme = () => {
      const isDark =
        theme === 'dark' ||
        (theme === 'system' && mediaQuery.matches);

      if (isDark) {
        root.classList.add('dark');
      } else {
        root.classList.remove('dark');
      }

      // Dynamic browser & mobile status bar color (#FAF7F2 for light, #151413 for dark)
      const themeColor = isDark ? '#151413' : '#FAF7F2';
      const metaThemeElements = document.querySelectorAll('meta[name="theme-color"]');
      metaThemeElements.forEach((el) => {
        el.setAttribute('content', themeColor);
      });
      if (metaThemeElements.length === 0) {
        const meta = document.createElement('meta');
        meta.name = 'theme-color';
        meta.content = themeColor;
        document.head.appendChild(meta);
      }
    };

    applyTheme();

    if (theme === 'system') {
      mediaQuery.addEventListener('change', applyTheme);
      return () => mediaQuery.removeEventListener('change', applyTheme);
    }
  }, [theme]);

  const setTheme = (newTheme: ThemePreference) => {
    setThemeState(newTheme);
  };

  // Views & Filter state
  const [activeView, setActiveViewState] = useState<ViewMode>('library');
  const [activeStreamFilter, setActiveStreamFilter] = useState<StreamFilter>('all');
  const [activeNoteId, setActiveNoteIdState] = useState<string>('');
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [selectedTag, setSelectedTag] = useState<string | null>(null);
  const [isSidebarCollapsed, setIsSidebarCollapsed] = useState<boolean>(false);
  const [isMobileDrawerOpen, setIsMobileDrawerOpen] = useState<boolean>(false);
  const [isQuickCaptureOpen, setIsQuickCaptureOpen] = useState<boolean>(false);
  const [isQuickJumpOpen, setIsQuickJumpOpen] = useState<boolean>(false);
  const openQuickJump = () => {
    setIsMobileDrawerOpen(false);
    setIsQuickJumpOpen(true);
  };
  const closeQuickJump = () => setIsQuickJumpOpen(false);
  const [activeFragmentId, setActiveFragmentId] = useState<string | null>(null);
  const [isFragmentDrawerOpen, setIsFragmentDrawerOpen] = useState<boolean>(false);
  const [synthesisTargetNoteId, setSynthesisTargetNoteId] = useState<string | null>(null);
  const [activeProjectId, setActiveProjectIdState] = useState<string | null>(null);

  // Persistent Tab & Filter Preferences (kept across navigation & Back)
  const [discoverTab, setDiscoverTab] = useState<DiscoverTab>('synthesis');
  const [libraryViewPrefs, setLibraryViewPrefs] = useState<LibraryViewPrefs>({
    search: '',
    selectedType: 'all',
    referenceScope: 'all',
    selectedTag: null,
    viewLayout: 'grid',
    sortBy: 'updated',
    showArchivedOnly: false,
    showFavoritesOnly: false,
  });
  const [fragmentsViewPrefs, setFragmentsViewPrefs] = useState<FragmentsViewPrefs>({
    search: '',
    selectedType: 'all',
    showFavoritesOnly: false,
    sortBy: 'recent',
    viewMode: 'grid',
  });

  // =========================================================================
  // CENTRALIZED PWA NAVIGATION HISTORY & LIFO OVERLAY CONTROLLER
  // =========================================================================
  const TOP_LEVEL_VIEWS = useMemo(
    () => new Set<ViewMode>(['fragments', 'capture', 'discover', 'projects']),
    []
  );

  const initialHistoryEntry: NoesisHistoryEntry = {
    __noesis: true,
    idx: 0,
    view: 'library',
    noteId: '',
    projectId: null,
    fragmentDrawerOpen: false,
    fragmentId: null,
    overlayId: null,
  };

  const historyStackRef = useRef<NoesisHistoryEntry[]>([initialHistoryEntry]);
  const historyCursorRef = useRef<number>(0);
  const overlaysRef = useRef<Map<string, () => void>>(new Map());
  const closingOverlayIdsRef = useRef<Set<string>>(new Set());
  const closingMicrotaskScheduledRef = useRef<boolean>(false);
  const expectedPopIdxRef = useRef<number | null>(null);
  const pendingNavAfterGoRef = useRef<(() => void) | null>(null);

  const activeViewRef = useRef<ViewMode>('library');
  const activeNoteIdRef = useRef<string>('');
  const activeProjectIdRef = useRef<string | null>(null);
  const flushProjectSaveRef = useRef<(projectId: string) => void>(() => {});
  const isFragmentDrawerOpenRef = useRef<boolean>(false);
  const activeFragmentIdRef = useRef<string | null>(null);
  const lastLibraryNoteIdRef = useRef<string | null>(null);
  const lastFragmentIdRef = useRef<string | null>(null);
  const [backTargetLabel, setBackTargetLabel] = useState<string>('Library');

  const computeBackTargetLabel = (stack: NoesisHistoryEntry[], currentIdx: number): string => {
    for (let i = currentIdx - 1; i >= 0; i--) {
      const entry = stack[i];
      if (!entry || entry.overlayId) continue;
      if (entry.fragmentDrawerOpen) return 'Fragment';
      switch (entry.view) {
        case 'library':
          return 'Library';
        case 'fragments':
        case 'capture':
          return 'Fragments';
        case 'discover':
          return 'Discover';
        case 'projects':
          return entry.projectId ? 'Project' : 'Projects';
        case 'settings':
          return 'Settings';
        case 'editor':
          return 'Back';
        default:
          return 'Library';
      }
    }
    return 'Library';
  };

  const applyEntryToReactState = (entry: NoesisHistoryEntry) => {
    activeViewRef.current = entry.view;
    setActiveViewState(entry.view);
    activeNoteIdRef.current = entry.noteId;
    setActiveNoteIdState(entry.noteId);
    activeProjectIdRef.current = entry.projectId ?? null;
    setActiveProjectIdState(entry.projectId ?? null);
    isFragmentDrawerOpenRef.current = entry.fragmentDrawerOpen;
    setIsFragmentDrawerOpen(entry.fragmentDrawerOpen);
    activeFragmentIdRef.current = entry.fragmentId;
    setActiveFragmentId(entry.fragmentId);
    setIsQuickCaptureOpen(entry.fragmentDrawerOpen);
    setBackTargetLabel(computeBackTargetLabel(historyStackRef.current, entry.idx));
  };

  const dismissTopOverlaysSync = (): number => {
    let poppedOverlays = 0;
    let scan = historyCursorRef.current;
    while (scan > 0) {
      const entry = historyStackRef.current[scan];
      if (!entry?.overlayId) break;
      const oid = entry.overlayId;
      overlaysRef.current.delete(oid);
      closingOverlayIdsRef.current.delete(oid);
      poppedOverlays += 1;
      scan -= 1;
    }
    return poppedOverlays;
  };

  const flushClosingOverlays = () => {
    closingMicrotaskScheduledRef.current = false;
    if (closingOverlayIdsRef.current.size === 0) return;

    let targetCursor = historyCursorRef.current;
    let popCount = 0;
    while (targetCursor > 0) {
      const top = historyStackRef.current[targetCursor];
      if (top?.overlayId && closingOverlayIdsRef.current.has(top.overlayId)) {
        closingOverlayIdsRef.current.delete(top.overlayId);
        popCount += 1;
        targetCursor -= 1;
      } else {
        break;
      }
    }
    closingOverlayIdsRef.current.clear();

    if (popCount > 0) {
      historyCursorRef.current = targetCursor;
      historyStackRef.current = historyStackRef.current.slice(0, targetCursor + 1);
      setBackTargetLabel(computeBackTargetLabel(historyStackRef.current, targetCursor));
      window.history.go(-popCount);
    }
  };

  const registerOverlay = (id: string, onClose: () => void) => {
    overlaysRef.current.set(id, onClose);
    closingOverlayIdsRef.current.delete(id);

    const cur = historyStackRef.current[historyCursorRef.current] || initialHistoryEntry;
    const nextIdx = historyCursorRef.current + 1;
    const nextEntry: NoesisHistoryEntry = {
      __noesis: true,
      idx: nextIdx,
      view: cur.view,
      noteId: cur.noteId,
      projectId: cur.projectId ?? null,
      fragmentDrawerOpen: cur.fragmentDrawerOpen,
      fragmentId: cur.fragmentId,
      overlayId: id,
    };
    historyStackRef.current = [...historyStackRef.current.slice(0, nextIdx), nextEntry];
    historyCursorRef.current = nextIdx;
    window.history.pushState(nextEntry, '');
  };

  const unregisterOverlay = (id: string) => {
    if (!overlaysRef.current.has(id)) {
      return;
    }
    overlaysRef.current.delete(id);
    closingOverlayIdsRef.current.add(id);
    if (!closingMicrotaskScheduledRef.current) {
      closingMicrotaskScheduledRef.current = true;
      queueMicrotask(flushClosingOverlays);
    }
  };

  const resetNavigationToHome = () => {
    overlaysRef.current.forEach((closeFn) => closeFn());
    overlaysRef.current.clear();
    closingOverlayIdsRef.current.clear();
    pendingNavAfterGoRef.current = null;
    expectedPopIdxRef.current = null;

    const delta = historyCursorRef.current;
    historyStackRef.current = [initialHistoryEntry];
    historyCursorRef.current = 0;
    applyEntryToReactState(initialHistoryEntry);

    if (delta > 0) {
      window.history.go(-delta);
    } else {
      window.history.replaceState(initialHistoryEntry, '');
    }
  };

  const startUpdateSynthesis = (noteId: string) => {
    setSynthesisTargetNoteId(noteId);
    setDiscoverTab('synthesis');
    setActiveView('discover');
  };

  const clearSynthesisTarget = () => {
    setSynthesisTargetNoteId(null);
  };

  // Backward compatibility alias for activeNotebookId
  const activeNotebookId = activeStreamFilter === 'all' ? null : activeStreamFilter;
  const setActiveNotebookId = (id: string | null) => {
    if (id === 'favorites') setActiveStreamFilter('favorites');
    else if (id === 'archived') setActiveStreamFilter('archived');
    else setActiveStreamFilter('all');
  };

  // Entities state with localStorage caching (Offline-First)
  const [notes, setNotes] = useState<Note[]>(() => {
    const saved = localStorage.getItem('noesis_notes');
    if (saved) {
      try {
        const parsed = JSON.parse(saved);
        return Array.isArray(parsed)
          ? parsed.filter((n: any) => {
              const hasTitle = Boolean(n.title && n.title.trim().length > 0);
              const plainContent = (n.content || '').replace(/<[^>]*>/g, '').replace(/&nbsp;/g, ' ').trim();
              return hasTitle || plainContent.length > 0;
            }).map((n: any) => ({
              ...n,
              type: n.type || 'thought',
              relatedNoteIds: Array.isArray(n.relatedNoteIds) ? n.relatedNoteIds : [],
            }))
          : [];
      } catch {
        return [];
      }
    }
    return INITIAL_NOTES;
  });

  const [fragments, setFragments] = useState<Fragment[]>(() => {
    const saved = localStorage.getItem('noesis_fragments') || localStorage.getItem('noesis_relics');
    if (saved) {
      try {
        const parsed = JSON.parse(saved);
        return Array.isArray(parsed) ? parsed : [];
      } catch {
        return [];
      }
    }
    return INITIAL_FRAGMENTS;
  });

  const [projects, setProjects] = useState<Project[]>(() => {
    const saved = localStorage.getItem('noesis_projects');
    if (saved) {
      try {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed)) {
          return parsed.map((p: any) => {
            const sections: ProjectSection[] = Array.isArray(p.sections)
              ? p.sections.map((s: any, idx: number) => ({
                  id: String(s?.id || `sec-${idx}`),
                  title: String(s?.title || `Bagian ${idx + 1}`),
                  content: String(s?.content || ''),
                  status: s?.status === 'done' ? 'done' : 'draft',
                  order: typeof s?.order === 'number' ? s.order : idx,
                  updatedAt: String(s?.updatedAt || p.updatedAt || p.createdAt || new Date().toISOString()),
                }))
              : [];
            const milestones = Array.isArray(p.milestones) ? p.milestones : [];
            return {
              ...p,
              mode: p.mode === 'single' ? 'single' : 'structured',
              status: normalizeProjectStatus(p.status),
              enableWordGoal: Boolean(p.enableWordGoal),
              targetWordCount: Number(p.targetWordCount) || 0,
              currentWordCount:
                sections.length > 0
                  ? countProjectTotalWords({ ...p, sections } as Project)
                  : Number(p.currentWordCount) || 0,
              noteIds: Array.isArray(p.noteIds) ? p.noteIds : [],
              fragmentIds: Array.isArray(p.fragmentIds) ? p.fragmentIds : [],
              sections,
              milestones,
              progress:
                sections.length > 0 || milestones.length > 0
                  ? computeProjectProgress(sections, milestones)
                  : Number(p.progress) || 0,
              updatedAt: p.updatedAt || p.createdAt || new Date().toISOString(),
            };
          });
        }
        return INITIAL_PROJECTS;
      } catch {
        return INITIAL_PROJECTS;
      }
    }
    return INITIAL_PROJECTS;
  });

  const [projectsTableMissing, setProjectsTableMissing] = useState<boolean>(false);
  const [pendingSynthesisSeed, setPendingSynthesisSeed] = useState<{
    items: DiscoverSourceItem[];
    topic?: string;
    nonce: number;
  } | null>(null);

  // Auth & Sync statuses
  const [authUser, setAuthUser] = useState<User | null>(null);
  const [authLoading, setAuthLoading] = useState<boolean>(() => isSupabaseConfigured());
  const [offlineBypass, setOfflineBypass] = useState<boolean>(() => {
    return localStorage.getItem('noesis_offline_bypass') === 'true';
  });
  const [safetyModalAction, setSafetyModalAction] = useState<
    'offline-logout' | 'wipe-local-exit' | 'reset-workspace' | null
  >(null);

  const [isSupabaseConnected, setIsSupabaseConnected] = useState<boolean>(isSupabaseConfigured());
  const [isCloudflareConnected, setIsCloudflareConnected] = useState<boolean>(isCloudflareAiConfigured());
  const [syncStatus, setSyncStatus] = useState<'synced' | 'syncing' | 'offline' | 'error'>('synced');
  const [autoSyncNotice, setAutoSyncNotice] = useState<string | null>(null);

  // Debounce refs for saving notes/fragments/projects and exit-only auto-embedding
  const embedTimersRef = useRef<{ [noteId: string]: ReturnType<typeof setTimeout> }>({});
  const fragEmbedTimersRef = useRef<{ [fragmentId: string]: ReturnType<typeof setTimeout> }>({});
  const projectSaveTimersRef = useRef<{ [projectId: string]: ReturnType<typeof setTimeout> }>({});
  const dirtyEmbedNoteIdsRef = useRef<Set<string>>(new Set());
  const inFlightOrSavedVersionRef = useRef<Record<string, string>>({});
  const dirtyEmbedFragmentIdsRef = useRef<Set<string>>(new Set());
  const inFlightOrSavedFragVersionRef = useRef<Record<string, string>>({});

  // Latest-state refs for safe async sync & logout cleanup
  const authUserRef = useRef<User | null>(authUser);
  authUserRef.current = authUser;
  const notesRef = useRef<Note[]>(notes);
  notesRef.current = notes;
  const fragmentsRef = useRef<Fragment[]>(fragments);
  fragmentsRef.current = fragments;
  const projectsRef = useRef<Project[]>(projects);
  projectsRef.current = projects;
  const isReconcilingRef = useRef<boolean>(false);
  const rerunReconcileRef = useRef<boolean>(false);

  const canRemoteSync = () => isSupabaseConfigured() && Boolean(authUserRef.current);

  const isBrowserOnline = () =>
    typeof navigator === 'undefined' ? true : navigator.onLine;

  const syncNoteWithFallback = async (note: Note): Promise<boolean> => {
    if (!canRemoteSync() || !isBrowserOnline()) return false;
    if (note.excludeFromEmbed) {
      return await upsertNoteToSupabase({ ...note, embeddedAt: undefined }, null);
    }
    const embeddedOk = await embedAndSyncNote(note);
    if (embeddedOk) return true;
    return await upsertNoteToSupabase(note);
  };

  const syncFragmentWithFallback = async (frag: Fragment): Promise<boolean> => {
    if (!canRemoteSync() || !isBrowserOnline()) return false;
    if (frag.embeddedAt) {
      const embeddedOk = await embedAndSyncFragment(frag);
      if (embeddedOk) return true;
    }
    return await upsertFragmentToSupabase(frag);
  };

  const performFastNoteSave = async (
    noteId: string,
    expectedUid?: string
  ): Promise<boolean> => {
    const uid = expectedUid || authUserRef.current?.id;
    if (!canRemoteSync() || !uid || authUserRef.current?.id !== uid) return false;

    const latestNote = notesRef.current.find((n) => n.id === noteId);
    if (!latestNote) return false;

    if (inFlightOrSavedVersionRef.current[noteId] === latestNote.updatedAt) {
      return true;
    }

    if (!isBrowserOnline()) {
      setSyncStatus('offline');
      return false;
    }

    const saveUpdatedAt = latestNote.updatedAt;
    inFlightOrSavedVersionRef.current[noteId] = saveUpdatedAt;

    const ok = await upsertNoteToSupabase(latestNote);
    if (ok) {
      if (authUserRef.current?.id === uid) {
        dequeueUpsertNote(uid, noteId, saveUpdatedAt);
      }
      return true;
    } else {
      if (inFlightOrSavedVersionRef.current[noteId] === saveUpdatedAt) {
        delete inFlightOrSavedVersionRef.current[noteId];
      }
      return false;
    }
  };

  const flushNoteSave = (noteId: string) => {
    if (!noteId) return;
    if (embedTimersRef.current[noteId]) {
      clearTimeout(embedTimersRef.current[noteId]);
      delete embedTimersRef.current[noteId];
    }
    const uid = authUserRef.current?.id;
    if (!canRemoteSync() || !uid) return;
    if (!isBrowserOnline()) {
      setSyncStatus('offline');
      return;
    }
    void performFastNoteSave(noteId, uid);
  };

  const flushNoteOnExit = async (noteId: string, triggerAutoEmbed = true) => {
    if (!noteId) return;

    if (embedTimersRef.current[noteId]) {
      clearTimeout(embedTimersRef.current[noteId]);
      delete embedTimersRef.current[noteId];
    }

    const latestNote = notesRef.current.find((n) => n.id === noteId);
    if (!latestNote) {
      dirtyEmbedNoteIdsRef.current.delete(noteId);
      return;
    }

    const uid = authUserRef.current?.id;
    if (!canRemoteSync() || !uid) return;
    if (!isBrowserOnline()) {
      setSyncStatus('offline');
      return;
    }

    const shouldAutoEmbed =
      !latestNote.excludeFromEmbed &&
      triggerAutoEmbed &&
      dirtyEmbedNoteIdsRef.current.has(noteId);
    if (shouldAutoEmbed || latestNote.excludeFromEmbed) {
      dirtyEmbedNoteIdsRef.current.delete(noteId);
    }

    await performFastNoteSave(noteId, uid);

    if (shouldAutoEmbed) {
      const snapshotForEmbed = notesRef.current.find((n) => n.id === noteId);
      if (!snapshotForEmbed) return;

      const snapshotUpdatedAt = snapshotForEmbed.updatedAt;
      const ok = await embedAndSyncNote(snapshotForEmbed);
      if (ok) {
        const currentAfter = notesRef.current.find((n) => n.id === noteId);
        if (currentAfter && currentAfter.updatedAt === snapshotUpdatedAt) {
          const embeddedAt = new Date().toISOString();
          const withEmbed: Note = { ...currentAfter, embeddedAt };
          notesRef.current = notesRef.current.map((n) =>
            n.id === noteId ? withEmbed : n
          );
          setNotes((prev) =>
            prev.map((n) => (n.id === noteId ? { ...n, embeddedAt } : n))
          );
          if (authUserRef.current?.id === uid) {
            dequeueUpsertNote(uid, noteId, snapshotUpdatedAt);
          }
        } else if (currentAfter) {
          // Note was edited again while embedding was in-flight; keep newer text on server & re-dirty
          dirtyEmbedNoteIdsRef.current.add(noteId);
          delete inFlightOrSavedVersionRef.current[noteId];
          void performFastNoteSave(noteId, uid);
        }
      } else {
        dirtyEmbedNoteIdsRef.current.add(noteId);
      }
    }
  };

  const mergeServerNotesWithLocalProtection = (
    serverNotes: Note[],
    pendingQueue: ReturnType<typeof loadPendingSyncQueue>
  ): Note[] => {
    const localMap = new Map(notesRef.current.map((n) => [n.id, n]));
    const serverIds = new Set(serverNotes.map((n) => n.id));
    const merged: Note[] = [];

    for (const serverNote of serverNotes) {
      const localNote = localMap.get(serverNote.id);
      if (!localNote) {
        merged.push(serverNote);
        continue;
      }

      const serverMs = Date.parse(serverNote.updatedAt || '') || 0;
      const localMs = Date.parse(localNote.updatedAt || '') || 0;
      const hasPendingTimer = Boolean(embedTimersRef.current[localNote.id]);
      const hasQueuedEdit = Boolean(pendingQueue.upsertNotes[localNote.id]);
      const isCurrentlyOpen =
        activeViewRef.current === 'editor' && activeNoteIdRef.current === localNote.id;

      if (
        hasPendingTimer ||
        hasQueuedEdit ||
        localMs > serverMs ||
        (isCurrentlyOpen && localMs >= serverMs)
      ) {
        merged.push(localNote);
      } else {
        merged.push(serverNote);
      }
    }

    for (const localNote of notesRef.current) {
      if (serverIds.has(localNote.id)) continue;
      if (pendingQueue.deleteNoteIds.includes(localNote.id)) continue;

      const isNewQueued = Boolean(pendingQueue.upsertNotes[localNote.id]?.isNew);
      const hasPendingTimer = Boolean(embedTimersRef.current[localNote.id]);
      const isCurrentlyOpen =
        activeViewRef.current === 'editor' && activeNoteIdRef.current === localNote.id;

      if (isNewQueued || hasPendingTimer || isCurrentlyOpen) {
        merged.push(localNote);
      }
    }

    merged.sort(
      (a, b) =>
        (Date.parse(b.updatedAt || b.createdAt || '') || 0) -
        (Date.parse(a.updatedAt || a.createdAt || '') || 0)
    );
    return merged;
  };

  const performFastFragmentSave = async (
    fragmentId: string,
    expectedUid?: string
  ): Promise<boolean> => {
    const uid = expectedUid || authUserRef.current?.id;
    if (!canRemoteSync() || !uid || authUserRef.current?.id !== uid) return false;

    const latestFrag = fragmentsRef.current.find((f) => f.id === fragmentId);
    if (!latestFrag) return false;

    const versionKey = latestFrag.updatedAt || latestFrag.date;
    if (inFlightOrSavedFragVersionRef.current[fragmentId] === versionKey) {
      return true;
    }

    if (!isBrowserOnline()) {
      setSyncStatus('offline');
      return false;
    }

    inFlightOrSavedFragVersionRef.current[fragmentId] = versionKey;

    const ok = await upsertFragmentToSupabase(latestFrag);
    if (ok) {
      if (authUserRef.current?.id === uid) {
        dequeueUpsertFragment(uid, fragmentId, versionKey);
      }
      return true;
    } else {
      if (inFlightOrSavedFragVersionRef.current[fragmentId] === versionKey) {
        delete inFlightOrSavedFragVersionRef.current[fragmentId];
      }
      return false;
    }
  };

  const flushFragmentSave = (fragmentId: string) => {
    if (!fragmentId) return;
    if (fragEmbedTimersRef.current[fragmentId]) {
      clearTimeout(fragEmbedTimersRef.current[fragmentId]);
      delete fragEmbedTimersRef.current[fragmentId];
    }
    const uid = authUserRef.current?.id;
    if (!canRemoteSync() || !uid) return;
    if (!isBrowserOnline()) {
      setSyncStatus('offline');
      return;
    }
    void performFastFragmentSave(fragmentId, uid);
  };

  const flushFragmentOnExit = async (fragmentId: string, triggerAutoEmbed = true) => {
    if (!fragmentId) return;

    if (fragEmbedTimersRef.current[fragmentId]) {
      clearTimeout(fragEmbedTimersRef.current[fragmentId]);
      delete fragEmbedTimersRef.current[fragmentId];
    }

    const latestFrag = fragmentsRef.current.find((f) => f.id === fragmentId);
    if (!latestFrag) {
      dirtyEmbedFragmentIdsRef.current.delete(fragmentId);
      return;
    }

    const uid = authUserRef.current?.id;
    if (!canRemoteSync() || !uid) return;
    if (!isBrowserOnline()) {
      setSyncStatus('offline');
      return;
    }

    // Fragments only auto re-embed on exit if user previously opted this fragment into embedding
    const shouldAutoEmbed =
      triggerAutoEmbed &&
      Boolean(latestFrag.embeddedAt) &&
      dirtyEmbedFragmentIdsRef.current.has(fragmentId);
    if (shouldAutoEmbed) {
      dirtyEmbedFragmentIdsRef.current.delete(fragmentId);
    }

    await performFastFragmentSave(fragmentId, uid);

    if (shouldAutoEmbed) {
      const snapshotForEmbed = fragmentsRef.current.find((f) => f.id === fragmentId);
      if (!snapshotForEmbed) return;

      const snapshotVersion = snapshotForEmbed.updatedAt || snapshotForEmbed.date;
      const ok = await embedAndSyncFragment(snapshotForEmbed);
      if (ok) {
        const currentAfter = fragmentsRef.current.find((f) => f.id === fragmentId);
        const currentAfterVersion = currentAfter?.updatedAt || currentAfter?.date;
        if (currentAfter && currentAfterVersion === snapshotVersion) {
          const embeddedAt = new Date().toISOString();
          const withEmbed: Fragment = { ...currentAfter, embeddedAt };
          fragmentsRef.current = fragmentsRef.current.map((f) =>
            f.id === fragmentId ? withEmbed : f
          );
          setFragments((prev) =>
            prev.map((f) => (f.id === fragmentId ? { ...f, embeddedAt } : f))
          );
          if (authUserRef.current?.id === uid) {
            dequeueUpsertFragment(uid, fragmentId, snapshotVersion);
          }
        } else if (currentAfter) {
          dirtyEmbedFragmentIdsRef.current.add(fragmentId);
          delete inFlightOrSavedFragVersionRef.current[fragmentId];
          void performFastFragmentSave(fragmentId, uid);
        }
      } else {
        dirtyEmbedFragmentIdsRef.current.add(fragmentId);
      }
    }
  };

  const mergeServerFragmentsWithLocalProtection = (
    serverFragments: Fragment[],
    pendingQueue: ReturnType<typeof loadPendingSyncQueue>
  ): Fragment[] => {
    const localMap = new Map(fragmentsRef.current.map((f) => [f.id, f]));
    const serverIds = new Set(serverFragments.map((f) => f.id));
    const merged: Fragment[] = [];

    for (const serverFrag of serverFragments) {
      const localFrag = localMap.get(serverFrag.id);
      if (!localFrag) {
        merged.push(serverFrag);
        continue;
      }

      const serverMs = Date.parse(serverFrag.updatedAt || '') || 0;
      const localMs = Date.parse(localFrag.updatedAt || '') || 0;
      const hasPendingTimer = Boolean(fragEmbedTimersRef.current[localFrag.id]);
      const hasQueuedEdit = Boolean(pendingQueue.upsertFragments[localFrag.id]);
      const isCurrentlyOpen =
        isFragmentDrawerOpenRef.current && activeFragmentIdRef.current === localFrag.id;

      if (
        hasPendingTimer ||
        hasQueuedEdit ||
        localMs > serverMs ||
        (isCurrentlyOpen && localMs >= serverMs)
      ) {
        merged.push(localFrag);
      } else {
        merged.push(serverFrag);
      }
    }

    for (const localFrag of fragmentsRef.current) {
      if (serverIds.has(localFrag.id)) continue;
      if (pendingQueue.deleteFragmentIds.includes(localFrag.id)) continue;

      const isNewQueued = Boolean(pendingQueue.upsertFragments[localFrag.id]?.isNew);
      const hasPendingTimer = Boolean(fragEmbedTimersRef.current[localFrag.id]);
      const isCurrentlyOpen =
        isFragmentDrawerOpenRef.current && activeFragmentIdRef.current === localFrag.id;

      if (isNewQueued || hasPendingTimer || isCurrentlyOpen) {
        merged.push(localFrag);
      }
    }

    return merged;
  };

  const markOfflineDirtyIfLoggedOut = () => {
    if (!authUserRef.current) {
      localStorage.setItem('noesis_offline_dirty', 'true');
    }
  };

  const enterOfflineMode = () => {
    setOfflineBypass(true);
    localStorage.setItem('noesis_offline_bypass', 'true');
  };

  const exitOfflineMode = () => {
    setOfflineBypass(false);
    localStorage.removeItem('noesis_offline_bypass');
    setIsMobileDrawerOpen(false);
  };

  const clearLocalContentOnly = () => {
    Object.values(embedTimersRef.current).forEach((t) => clearTimeout(t));
    embedTimersRef.current = {};
    Object.values(fragEmbedTimersRef.current).forEach((t) => clearTimeout(t));
    fragEmbedTimersRef.current = {};
    Object.values(projectSaveTimersRef.current).forEach((t) => clearTimeout(t));
    projectSaveTimersRef.current = {};
    dirtyEmbedNoteIdsRef.current.clear();
    inFlightOrSavedVersionRef.current = {};
    dirtyEmbedFragmentIdsRef.current.clear();
    inFlightOrSavedFragVersionRef.current = {};

    const contentKeys = [
      'noesis_notes',
      'noesis_fragments',
      'noesis_relics',
      'noesis_projects',
      'noesis_dismissed_connections',
      'noesis_approved_connections',
      'noesis_discover_analyses',
      'noesis_discover_cluster_summaries',
      'noesis_offline_dirty',
    ];
    contentKeys.forEach((k) => localStorage.removeItem(k));
    clearPendingSyncQueue();

    notesRef.current = [];
    fragmentsRef.current = [];
    projectsRef.current = [];
    setNotes([]);
    setFragments([]);
    setProjects([]);
    activeProjectIdRef.current = null;
    setActiveProjectIdState(null);
    setApprovedConnections([]);
    setDismissedConnections([]);
    setConnectionAnalyses({});
    setSearchQuery('');
    setSelectedTag(null);
    setDiscoverTab('synthesis');
    setLibraryViewPrefs({
      search: '',
      selectedType: 'all',
      referenceScope: 'all',
      selectedTag: null,
      viewLayout: 'grid',
      sortBy: 'updated',
      showArchivedOnly: false,
      showFavoritesOnly: false,
    });
    setFragmentsViewPrefs({
      search: '',
      selectedType: 'all',
      showFavoritesOnly: false,
      sortBy: 'recent',
      viewMode: 'grid',
    });
    resetNavigationToHome();
  };

  const clearLocalWorkspaceData = (wipeAuthTokens = false) => {
    clearLocalContentOnly();

    const metaAndLegacyKeys = [
      'noesis_auth_uid',
      'noesis_offline_bypass',
      'noesis_supabase_url',
      'noesis_supabase_anon_key',
      'noesis_cf_account_id',
      'noesis_cf_api_token',
    ];
    metaAndLegacyKeys.forEach((k) => localStorage.removeItem(k));
    clearStoredAiRouting();
    setAiRoutingState(routingFromHealthStatus(aiHealthRef.current));

    if (wipeAuthTokens) {
      try {
        for (let i = localStorage.length - 1; i >= 0; i--) {
          const key = localStorage.key(i);
          if (key && key.startsWith('sb-') && key.endsWith('-auth-token')) {
            localStorage.removeItem(key);
          }
        }
        sessionStorage.clear();
      } catch {
        // Ignore storage access errors
      }
    }
  };

  const signIn = async (
    email: string,
    password: string
  ): Promise<{ ok: boolean; error?: string }> => {
    const res = await signInWithEmailPassword(email, password);
    if (res.error) {
      return { ok: false, error: res.error };
    }
    setAuthUser(res.user);
    setOfflineBypass(false);
    localStorage.removeItem('noesis_offline_bypass');
    return { ok: true };
  };

  const signUp = async (
    email: string,
    password: string
  ): Promise<{ ok: boolean; needsConfirmation?: boolean; error?: string }> => {
    const res = await signUpWithEmailPassword(email, password);
    if (res.error) {
      return { ok: false, error: res.error };
    }
    if (res.session && res.user) {
      setAuthUser(res.user);
      setOfflineBypass(false);
      localStorage.removeItem('noesis_offline_bypass');
    }
    return { ok: true, needsConfirmation: res.needsEmailConfirmation };
  };

  const signOut = async () => {
    await signOutFromSupabase();
    clearLocalWorkspaceData(true);
    setAuthUser(null);
    setOfflineBypass(false);
    setAutoSyncNotice(null);
    setIsMobileDrawerOpen(false);
  };

  const requestSignOut = () => {
    if (!authUserRef.current) {
      exitOfflineMode();
      return;
    }
    const isOnline = typeof navigator === 'undefined' ? true : navigator.onLine;
    if (!isOnline) {
      setSafetyModalAction('offline-logout');
      return;
    }
    void signOut();
  };

  const requestWipeLocalExit = () => {
    setSafetyModalAction('wipe-local-exit');
  };

  const requestResetWorkspace = () => {
    setSafetyModalAction('reset-workspace');
  };

  const closeSafetyModal = () => {
    setSafetyModalAction(null);
  };

  const confirmSafetyAction = async () => {
    const action = safetyModalAction;
    setSafetyModalAction(null);
    if (action === 'offline-logout') {
      await signOut();
    } else if (action === 'wipe-local-exit') {
      clearLocalWorkspaceData(true);
      setAuthUser(null);
      setOfflineBypass(false);
      setAutoSyncNotice(null);
      setIsMobileDrawerOpen(false);
    } else if (action === 'reset-workspace') {
      clearLocalContentOnly();
    }
  };

  const updatePassword = async (
    newPassword: string
  ): Promise<{ ok: boolean; error?: string }> => {
    const res = await updateSupabasePassword(newPassword);
    if (res.error) {
      return { ok: false, error: res.error };
    }
    return { ok: true };
  };

  // Sync entities to localStorage on state changes (keep storage clean when logged out & empty)
  useEffect(() => {
    if (!authUser && !offlineBypass && notes.length === 0) {
      localStorage.removeItem('noesis_notes');
    } else {
      localStorage.setItem('noesis_notes', JSON.stringify(notes));
    }
  }, [notes, authUser, offlineBypass]);

  useEffect(() => {
    if (!authUser && !offlineBypass && fragments.length === 0) {
      localStorage.removeItem('noesis_fragments');
      localStorage.removeItem('noesis_relics');
    } else {
      localStorage.setItem('noesis_fragments', JSON.stringify(fragments));
      localStorage.setItem('noesis_relics', JSON.stringify(fragments));
    }
  }, [fragments, authUser, offlineBypass]);

  useEffect(() => {
    if (!authUser && !offlineBypass && projects.length === 0) {
      localStorage.removeItem('noesis_projects');
    } else {
      localStorage.setItem('noesis_projects', JSON.stringify(projects));
    }
  }, [projects, authUser, offlineBypass]);

  // Listen to Supabase Auth Session changes
  useEffect(() => {
    if (!isSupabaseConfigured()) {
      setAuthUser(null);
      setAuthLoading(false);
      setIsSupabaseConnected(false);
      return;
    }

    let isMounted = true;
    setAuthLoading(true);
    setIsSupabaseConnected(true);

    getSupabaseSession().then((session) => {
      if (!isMounted) return;
      setAuthUser(session?.user ?? null);
      setAuthLoading(false);
    });

    const unsubscribeAuth = onSupabaseAuthStateChange((_event, session) => {
      if (!isMounted) return;
      setAuthUser(session?.user ?? null);
      setAuthLoading(false);
    });

    return () => {
      isMounted = false;
      unsubscribeAuth();
    };
  }, []);

  // Initial Supabase Sync, Logged-In Offline Outbox Reconciliation & Realtime Listeners
  useEffect(() => {
    if (!isSupabaseConfigured() || !authUser?.id) return;

    const uid = authUser.id;
    let isMounted = true;
    const savedUid = localStorage.getItem('noesis_auth_uid');
    const isDifferentUser = savedUid !== null && savedUid !== uid;
    const hasOfflineDirtyFlag = localStorage.getItem('noesis_offline_dirty') === 'true';

    // Snapshot any unauthenticated offline drafts before potential state transitions
    const offlineNotesSnapshot = notesRef.current;
    const offlineFragmentsSnapshot = fragmentsRef.current;
    const offlineProjectsSnapshot = projectsRef.current;
    const offlineApprovedSnapshot = approvedRef.current;
    const offlineDismissedSnapshot = dismissedRef.current;
    const offlineAnalysesSnapshot = analysesRef.current;

    const hasOfflineDrafts =
      (hasOfflineDirtyFlag || !savedUid) &&
      (offlineNotesSnapshot.length > 0 ||
        offlineFragmentsSnapshot.length > 0 ||
        offlineProjectsSnapshot.length > 0 ||
        offlineApprovedSnapshot.length > 0 ||
        offlineDismissedSnapshot.length > 0 ||
        Object.keys(offlineAnalysesSnapshot).length > 0);

    if (isDifferentUser && !hasOfflineDirtyFlag) {
      clearLocalWorkspaceData();
    }
    localStorage.setItem('noesis_auth_uid', uid);

    const applyDbDiscoverConnections = (
      dbConns: DiscoverConnectionRecord[],
      onlyIfNonEmpty = false
    ) => {
      if (onlyIfNonEmpty && dbConns.length === 0) return;

      const dbApproved = dbConns.filter((c) => c.status === 'approved').map((c) => c.pairKey);
      const dbDismissed = dbConns.filter((c) => c.status === 'dismissed').map((c) => c.pairKey);
      setApprovedConnections(dbApproved);
      setDismissedConnections(dbDismissed);

      const dbAnalyses: Record<string, ConnectionAnalysis> = {};
      for (const row of dbConns) {
        if (row.analysis) {
          dbAnalyses[row.pairKey] = row.analysis;
        }
      }
      if (Object.keys(dbAnalyses).length > 0) {
        setConnectionAnalyses((prev) => ({ ...prev, ...dbAnalyses }));
      }
    };

    const pushUnauthenticatedDraftsIfAny = async () => {
      if (!hasOfflineDrafts) return;
      setSyncStatus('syncing');
      let pushedNotes = 0;
      let pushedFragments = 0;

      for (const note of offlineNotesSnapshot) {
        const synced = note.excludeFromEmbed
          ? await upsertNoteToSupabase({ ...note, embeddedAt: undefined }, null)
          : isCloudflareAiConfigured()
          ? (await embedAndSyncNote(note)) || (await upsertNoteToSupabase(note))
          : await upsertNoteToSupabase(note);
        if (synced) pushedNotes++;
      }

      for (const frag of offlineFragmentsSnapshot) {
        const synced =
          frag.embeddedAt && isCloudflareAiConfigured()
            ? (await embedAndSyncFragment(frag)) || (await upsertFragmentToSupabase(frag))
            : await upsertFragmentToSupabase(frag);
        if (synced) pushedFragments++;
      }

      // Push offline Discover connections & AI analyses
      const itemMap = new Map<string, DiscoverSourceItem>();
      offlineNotesSnapshot.forEach((n) => itemMap.set(n.id, noteToDiscoverItem(n)));
      offlineFragmentsSnapshot.forEach((f) => itemMap.set(f.id, fragmentToDiscoverItem(f)));

      const allPairKeys = new Set<string>([
        ...offlineApprovedSnapshot,
        ...offlineDismissedSnapshot,
        ...Object.keys(offlineAnalysesSnapshot),
      ]);

      for (const pairKey of allPairKeys) {
        const [idA, idB] = pairKey.split('::');
        const itemA = itemMap.get(idA);
        const itemB = itemMap.get(idB);
        if (!itemA || !itemB) continue;
        const first = itemA.id < itemB.id ? itemA : itemB;
        const second = itemA.id < itemB.id ? itemB : itemA;
        const status = offlineApprovedSnapshot.includes(pairKey)
          ? 'approved'
          : offlineDismissedSnapshot.includes(pairKey)
          ? 'dismissed'
          : 'pending';

        await upsertDiscoverConnectionToSupabase({
          pairKey,
          itemAId: first.id,
          itemAKind: first.kind,
          itemBId: second.id,
          itemBKind: second.kind,
          status,
          analysis: offlineAnalysesSnapshot[pairKey],
          updatedAt: new Date().toISOString(),
        });
      }

      for (const proj of offlineProjectsSnapshot) {
        const res = await upsertProjectToSupabase(proj);
        if (res.tableMissing && isMounted) {
          setProjectsTableMissing(true);
          break;
        }
      }

      localStorage.removeItem('noesis_offline_dirty');
      if (isMounted && (pushedNotes > 0 || pushedFragments > 0)) {
        setAutoSyncNotice(
          `Data offline otomatis tersinkronisasi (${pushedNotes} catatan, ${pushedFragments} fragments).`
        );
        setTimeout(() => {
          setAutoSyncNotice(null);
        }, 4500);
      }
    };

    // Strict Choice A Reconciliation: Flush pending outbox queue against Supabase truth, then pull final truth
    const flushPendingOutbox = async (): Promise<number> => {
      const queue = loadPendingSyncQueue(uid);
      if (!hasPendingSyncItems(queue)) return 0;

      // 1. Fetch current server truth first for strict server/timestamp conflict checks
      const [serverNotes, serverFragments, serverConns] = await Promise.all([
        fetchNotesFromSupabase(),
        fetchFragmentsFromSupabase(),
        fetchDiscoverConnectionsFromSupabase(),
      ]);

      if (serverNotes === null || serverFragments === null || serverConns === null) {
        // Still offline or unreachable -> leave queue untouched
        throw new Error('Supabase unreachable during queue reconciliation');
      }

      const serverNotesMap = new Map(serverNotes.map((n) => [n.id, n]));
      const serverFragsMap = new Map(serverFragments.map((f) => [f.id, f]));
      const serverConnsMap = new Map(serverConns.map((c) => [c.pairKey, c]));

      const localNotesMap = new Map(notesRef.current.map((n) => [n.id, n]));
      const localFragsMap = new Map(fragmentsRef.current.map((f) => [f.id, f]));

      let syncedCount = 0;

      // 2. Process queued Deletes first
      for (const noteId of [...queue.deleteNoteIds]) {
        const ok = await deleteNoteFromSupabase(noteId);
        if (ok) {
          dequeueDeleteNote(uid, noteId);
          serverNotesMap.delete(noteId);
          syncedCount++;
        }
      }

      for (const fragId of [...queue.deleteFragmentIds]) {
        const ok = await deleteFragmentFromSupabase(fragId);
        if (ok) {
          dequeueDeleteFragment(uid, fragId);
          serverFragsMap.delete(fragId);
          syncedCount++;
        }
      }

      for (const pairKey of [...queue.deleteConnectionPairKeys]) {
        const ok = await unlinkDiscoverConnectionInSupabase(pairKey);
        if (ok) {
          dequeueDeleteConnection(uid, pairKey);
          syncedCount++;
        }
      }

      // 3. Process queued Note Upserts (Choice A: Supabase Mutlak / Server-Wins)
      for (const [noteId, entry] of Object.entries(queue.upsertNotes)) {
        const localNote = localNotesMap.get(noteId);
        if (!localNote) {
          dequeueUpsertNote(uid, noteId);
          continue;
        }

        const serverNote = serverNotesMap.get(noteId);
        if (!serverNote && !entry.isNew) {
          // Deleted on another device while offline -> Supabase Mutlak wins (no zombie resurrection)
          dequeueUpsertNote(uid, noteId, entry.updatedAt);
          continue;
        }

        if (serverNote) {
          const serverMs = Date.parse(serverNote.updatedAt || '') || 0;
          const localMs = Date.parse(localNote.updatedAt || entry.updatedAt || '') || 0;
          if (serverMs > localMs) {
            // Another device saved a newer revision -> Supabase Mutlak wins
            dequeueUpsertNote(uid, noteId, entry.updatedAt);
            continue;
          }
        }

        const ok = await syncNoteWithFallback(localNote);
        if (ok) {
          dequeueUpsertNote(uid, noteId, localNote.updatedAt);
          serverNotesMap.set(localNote.id, localNote);
          syncedCount++;
        }
      }

      // 4. Process queued Fragment Upserts (Choice A: Respect server deletions)
      for (const [fragId, entry] of Object.entries(queue.upsertFragments)) {
        const localFrag = localFragsMap.get(fragId);
        if (!localFrag) {
          dequeueUpsertFragment(uid, fragId);
          continue;
        }

        const serverFrag = serverFragsMap.get(fragId);
        if (!serverFrag && !entry.isNew) {
          // Deleted on another device while offline -> Supabase Mutlak wins
          dequeueUpsertFragment(uid, fragId, entry.updatedAt);
          continue;
        }

        const ok = await syncFragmentWithFallback(localFrag);
        if (ok) {
          dequeueUpsertFragment(uid, fragId, localFrag.updatedAt || entry.updatedAt);
          serverFragsMap.set(localFrag.id, localFrag);
          syncedCount++;
        }
      }

      // 5. Process queued Discover Connections
      const combinedItemMap = new Map<string, DiscoverSourceItem>();
      serverNotesMap.forEach((n) => combinedItemMap.set(n.id, noteToDiscoverItem(n)));
      serverFragsMap.forEach((f) => combinedItemMap.set(f.id, fragmentToDiscoverItem(f)));

      for (const [pairKey, entry] of Object.entries(queue.upsertConnections)) {
        const serverConn = serverConnsMap.get(pairKey);
        if (serverConn) {
          const serverMs = Date.parse(serverConn.updatedAt || '') || 0;
          const localMs = Date.parse(entry.updatedAt || '') || 0;
          if (serverMs > localMs) {
            dequeueUpsertConnection(uid, pairKey, entry.updatedAt);
            continue;
          }
        }

        const [idA, idB] = pairKey.split('::');
        const itemA = combinedItemMap.get(idA);
        const itemB = combinedItemMap.get(idB);
        if (!itemA || !itemB) {
          dequeueUpsertConnection(uid, pairKey, entry.updatedAt);
          continue;
        }

        const first = itemA.id < itemB.id ? itemA : itemB;
        const second = itemA.id < itemB.id ? itemB : itemA;
        const status = approvedRef.current.includes(pairKey)
          ? 'approved'
          : dismissedRef.current.includes(pairKey)
          ? 'dismissed'
          : 'pending';

        const ok = await upsertDiscoverConnectionToSupabase({
          pairKey,
          itemAId: first.id,
          itemAKind: first.kind,
          itemBId: second.id,
          itemBKind: second.kind,
          status,
          analysis: analysesRef.current[pairKey],
          updatedAt: entry.updatedAt || new Date().toISOString(),
        });
        if (ok) {
          dequeueUpsertConnection(uid, pairKey, entry.updatedAt);
          syncedCount++;
        }
      }

      // 6. Process queued Project Deletes & Upserts (if projects table exists)
      const projQueueEmpty =
        Object.keys(queue.upsertProjects).length === 0 && queue.deleteProjectIds.length === 0;
      if (!projQueueEmpty) {
        const projFetch = await fetchProjectsFromSupabase();
        if (projFetch.tableMissing) {
          if (isMounted) setProjectsTableMissing(true);
        } else if (projFetch.projects !== null) {
          if (isMounted) setProjectsTableMissing(false);
          const serverProjectsMap = new Map(projFetch.projects.map((p) => [p.id, p]));
          const localProjectsMap = new Map(projectsRef.current.map((p) => [p.id, p]));

          for (const projectId of [...queue.deleteProjectIds]) {
            const ok = await deleteProjectFromSupabase(projectId);
            if (ok) {
              dequeueDeleteProject(uid, projectId);
              serverProjectsMap.delete(projectId);
              syncedCount++;
            }
          }

          for (const [projectId, entry] of Object.entries(queue.upsertProjects)) {
            const localProj = localProjectsMap.get(projectId);
            if (!localProj) {
              dequeueUpsertProject(uid, projectId);
              continue;
            }
            const serverProj = serverProjectsMap.get(projectId);
            if (!serverProj && !entry.isNew) {
              dequeueUpsertProject(uid, projectId, entry.updatedAt);
              continue;
            }
            if (serverProj) {
              const serverMs = Date.parse(serverProj.updatedAt || '') || 0;
              const localMs = Date.parse(localProj.updatedAt || entry.updatedAt || '') || 0;
              if (serverMs > localMs) {
                dequeueUpsertProject(uid, projectId, entry.updatedAt);
                continue;
              }
            }
            const res = await upsertProjectToSupabase(localProj);
            if (res.ok) {
              dequeueUpsertProject(uid, projectId, localProj.updatedAt);
              syncedCount++;
            }
          }
        }
      }

      return syncedCount;
    };

    const mergeServerProjectsWithLocalProtection = (
      serverProjects: Project[],
      pendingQueue: ReturnType<typeof loadPendingSyncQueue>
    ): Project[] => {
      const localMap = new Map(projectsRef.current.map((p) => [p.id, p]));
      const merged: Project[] = [];
      const seenIds = new Set<string>();

      for (const serverProj of serverProjects) {
        if (pendingQueue.deleteProjectIds.includes(serverProj.id)) continue;
        seenIds.add(serverProj.id);

        const localProj = localMap.get(serverProj.id);
        const queuedUpsert = pendingQueue.upsertProjects[serverProj.id];
        const hasPendingTimer = Boolean(projectSaveTimersRef.current[serverProj.id]);
        const isCurrentlyOpen =
          activeViewRef.current === 'projects' && activeProjectIdRef.current === serverProj.id;
        if (localProj && (queuedUpsert || hasPendingTimer || isCurrentlyOpen)) {
          const serverMs = Date.parse(serverProj.updatedAt || '') || 0;
          const localMs = Date.parse(localProj.updatedAt || '') || 0;
          merged.push(
            hasPendingTimer || localMs > serverMs || (isCurrentlyOpen && localMs >= serverMs)
              ? localProj
              : serverProj
          );
        } else {
          merged.push(serverProj);
        }
      }

      for (const localProj of projectsRef.current) {
        if (seenIds.has(localProj.id)) continue;
        if (pendingQueue.deleteProjectIds.includes(localProj.id)) continue;
        const isNewQueued = Boolean(pendingQueue.upsertProjects[localProj.id]?.isNew);
        const hasPendingTimer = Boolean(projectSaveTimersRef.current[localProj.id]);
        const isCurrentlyOpen =
          activeViewRef.current === 'projects' && activeProjectIdRef.current === localProj.id;
        if (isNewQueued || hasPendingTimer || isCurrentlyOpen) {
          merged.push(localProj);
        }
      }

      merged.sort(
        (a, b) =>
          (Date.parse(b.updatedAt || b.createdAt || '') || 0) -
          (Date.parse(a.updatedAt || a.createdAt || '') || 0)
      );
      return merged;
    };

    const reconcileWithSupabase = async (
      reason: 'init' | 'reconnect' | 'realtime' = 'init'
    ) => {
      if (!isMounted) return;
      if (!isBrowserOnline()) {
        setSyncStatus('offline');
        return;
      }
      if (isReconcilingRef.current) {
        rerunReconcileRef.current = true;
        return;
      }

      isReconcilingRef.current = true;
      setSyncStatus('syncing');

      try {
        if (reason === 'init') {
          await pushUnauthenticatedDraftsIfAny();
        }

        const syncedQueuedCount = await flushPendingOutbox();

        // Always pull fresh Supabase truth after flushing (Supabase Mutlak)
        const [dbNotes, dbFragments, dbDiscoverConns, dbProjectsRes] = await Promise.all([
          fetchNotesFromSupabase(),
          fetchFragmentsFromSupabase(),
          fetchDiscoverConnectionsFromSupabase(),
          fetchProjectsFromSupabase(),
        ]);

        const remainingQueue = loadPendingSyncQueue(uid);

        if (dbNotes !== null && isMounted) {
          const merged = mergeServerNotesWithLocalProtection(dbNotes, remainingQueue);
          notesRef.current = merged;
          setNotes(merged);
          if (merged.length > 0) {
            setActiveNoteIdState((prevId) => {
              const resolved = prevId || merged[0].id;
              activeNoteIdRef.current = resolved;
              return resolved;
            });
          }
        }

        if (dbFragments !== null && isMounted) {
          const mergedFrags = mergeServerFragmentsWithLocalProtection(
            dbFragments,
            remainingQueue
          );
          fragmentsRef.current = mergedFrags;
          setFragments(mergedFrags);
        }

        if (
          dbDiscoverConns !== null &&
          Object.keys(remainingQueue.upsertConnections).length === 0 &&
          remainingQueue.deleteConnectionPairKeys.length === 0 &&
          isMounted
        ) {
          applyDbDiscoverConnections(
            dbDiscoverConns,
            reason === 'init' && !hasOfflineDrafts && !isDifferentUser && savedUid === uid
          );
        }

        if (dbProjectsRes.tableMissing && isMounted) {
          setProjectsTableMissing(true);
        } else if (dbProjectsRes.projects !== null && isMounted) {
          setProjectsTableMissing(false);
          const mergedProjects = mergeServerProjectsWithLocalProtection(
            dbProjectsRes.projects,
            remainingQueue
          );
          projectsRef.current = mergedProjects;
          setProjects(mergedProjects);
        }

        if (syncedQueuedCount > 0 && reason === 'reconnect' && isMounted) {
          setAutoSyncNotice(
            `Perubahan offline (${syncedQueuedCount} item) otomatis tersinkron ke Supabase.`
          );
          setTimeout(() => {
            setAutoSyncNotice(null);
          }, 4000);
        }

        setSyncStatus(hasPendingSyncItems(remainingQueue) ? 'offline' : 'synced');
        setIsSupabaseConnected(true);
      } catch (err) {
        console.warn('Supabase reconciliation failed, keeping offline cache & queue:', err);
        if (isMounted) setSyncStatus('offline');
      } finally {
        isReconcilingRef.current = false;
        if (rerunReconcileRef.current && isMounted) {
          rerunReconcileRef.current = false;
          void reconcileWithSupabase('reconnect');
        }
      }
    };

    void reconcileWithSupabase('init');

    const handleOnline = () => {
      void reconcileWithSupabase('reconnect');
    };
    const handleOffline = () => {
      if (isMounted) setSyncStatus('offline');
    };
    const handleVisibilityChange = () => {
      if (document.visibilityState === 'hidden') {
        if (activeViewRef.current === 'editor' && activeNoteIdRef.current) {
          const activeId = activeNoteIdRef.current;
          const target = notesRef.current.find((n) => n.id === activeId);
          if (target && !isNoteEffectivelyEmpty(target)) {
            void flushNoteOnExit(activeId, true);
          }
        }
        if (isFragmentDrawerOpenRef.current && activeFragmentIdRef.current) {
          void flushFragmentOnExit(activeFragmentIdRef.current, true);
        }
        if (activeViewRef.current === 'projects' && activeProjectIdRef.current) {
          flushProjectSave(activeProjectIdRef.current);
        }
        return;
      }
      if (document.visibilityState === 'visible' && isBrowserOnline()) {
        const q = loadPendingSyncQueue(uid);
        if (hasPendingSyncItems(q)) {
          void reconcileWithSupabase('reconnect');
        }
      }
    };

    const handlePageHide = () => {
      if (activeViewRef.current === 'editor' && activeNoteIdRef.current) {
        const activeId = activeNoteIdRef.current;
        const target = notesRef.current.find((n) => n.id === activeId);
        if (target && !isNoteEffectivelyEmpty(target)) {
          void flushNoteOnExit(activeId, true);
        }
      }
      if (isFragmentDrawerOpenRef.current && activeFragmentIdRef.current) {
        void flushFragmentOnExit(activeFragmentIdRef.current, true);
      }
      if (activeViewRef.current === 'projects' && activeProjectIdRef.current) {
        flushProjectSave(activeProjectIdRef.current);
      }
    };

    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
    window.addEventListener('pagehide', handlePageHide);
    document.addEventListener('visibilitychange', handleVisibilityChange);

    // Subscribe to realtime changes (if queue has pending items, reconcile queue first!)
    const unsubscribe = subscribeToRealtimeChanges(
      async () => {
        const q = loadPendingSyncQueue(uid);
        if (hasPendingSyncItems(q)) {
          await reconcileWithSupabase('realtime');
          return;
        }
        const latestNotes = await fetchNotesFromSupabase();
        if (latestNotes !== null && isMounted) {
          const latestQueue = loadPendingSyncQueue(uid);
          const merged = mergeServerNotesWithLocalProtection(latestNotes, latestQueue);
          notesRef.current = merged;
          setNotes(merged);
        }
      },
      async () => {
        const q = loadPendingSyncQueue(uid);
        if (hasPendingSyncItems(q)) {
          await reconcileWithSupabase('realtime');
          return;
        }
        const latestFragments = await fetchFragmentsFromSupabase();
        if (latestFragments !== null && isMounted) {
          const latestQueue = loadPendingSyncQueue(uid);
          const mergedFrags = mergeServerFragmentsWithLocalProtection(
            latestFragments,
            latestQueue
          );
          fragmentsRef.current = mergedFrags;
          setFragments(mergedFrags);
        }
      },
      async () => {
        const q = loadPendingSyncQueue(uid);
        if (hasPendingSyncItems(q)) {
          await reconcileWithSupabase('realtime');
          return;
        }
        const latestConns = await fetchDiscoverConnectionsFromSupabase();
        if (latestConns !== null && isMounted) {
          applyDbDiscoverConnections(latestConns, false);
        }
      },
      async () => {
        const q = loadPendingSyncQueue(uid);
        if (hasPendingSyncItems(q)) {
          await reconcileWithSupabase('realtime');
          return;
        }
        const projRes = await fetchProjectsFromSupabase();
        if (projRes.projects !== null && isMounted) {
          setProjectsTableMissing(false);
          const latestQueue = loadPendingSyncQueue(uid);
          const mergedProjs = mergeServerProjectsWithLocalProtection(
            projRes.projects,
            latestQueue
          );
          projectsRef.current = mergedProjs;
          setProjects(mergedProjs);
        }
      }
    );

    return () => {
      isMounted = false;
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
      window.removeEventListener('pagehide', handlePageHide);
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      unsubscribe();
    };
  }, [authUser?.id]);

  const activeNote = useMemo(() => {
    return notes.find((n) => n.id === activeNoteId) || notes[0];
  }, [notes, activeNoteId]);

  // Handlers
  const toggleSidebar = () => setIsSidebarCollapsed((prev) => !prev);

  const createNote = (
    type?: ManualNoteType,
    options?: { openInEditor?: boolean; bookMeta?: Note['bookMeta'] }
  ): string => {
    const now = new Date().toISOString();
    const newNote: Note = {
      id: `note-${Date.now()}`,
      title: '',
      content: '<p></p>',
      excerpt: '',
      type: type || 'thought',
      tags: [],
      ...(options?.bookMeta ? { bookMeta: options.bookMeta } : {}),
      favorite: false,
      archived: false,
      relatedNoteIds: [],
      createdAt: now,
      updatedAt: now,
    };

    setNotes((prev) => [newNote, ...prev]);
    notesRef.current = [newNote, ...notesRef.current];
    if (options?.openInEditor !== false) {
      activeNoteIdRef.current = newNote.id;
      setActiveNoteIdState(newNote.id);
      setActiveView('editor', newNote.id);
    }

    if (canRemoteSync() && authUserRef.current) {
      const uid = authUserRef.current.id;
      enqueueUpsertNote(uid, newNote.id, now, true);
      if (isBrowserOnline()) {
        upsertNoteToSupabase(newNote)
          .then((ok) => {
            if (ok && authUserRef.current?.id === uid) {
              dequeueUpsertNote(uid, newNote.id, now);
            }
          })
          .catch(console.warn);
      } else {
        setSyncStatus('offline');
      }
    } else {
      markOfflineDirtyIfLoggedOut();
    }

    return newNote.id;
  };

  const createNoteFromCopilot = (data: {
    title: string;
    content: string;
    tags?: string[];
    source?: string;
    sourceNoteId?: string;
    type?: ManualNoteType;
  }): string => {
    const now = new Date().toISOString();
    const newId = `note-${Date.now()}`;
    const cleanHtml = data.content || '<p></p>';
    const excerpt = cleanTextForEmbedding(cleanHtml).slice(0, 180);
    const hasSourceNote = Boolean(
      data.sourceNoteId && notesRef.current.some((n) => n.id === data.sourceNoteId)
    );

    const newNote: Note = {
      id: newId,
      title: data.title.trim() || 'Catatan dari Ask Noesis',
      content: cleanHtml,
      excerpt,
      type: data.type || 'thought',
      tags: Array.from(new Set(['ask-noesis', ...(data.tags || [])])),
      source: data.source,
      favorite: false,
      archived: false,
      relatedNoteIds: hasSourceNote && data.sourceNoteId ? [data.sourceNoteId] : [],
      createdAt: now,
      updatedAt: now,
    };

    const sourceMatch = hasSourceNote
      ? notesRef.current.find(
          (n) => n.id === data.sourceNoteId && !n.relatedNoteIds.includes(newId)
        )
      : undefined;

    const linkedSourceNote: Note | null = sourceMatch
      ? {
          ...sourceMatch,
          relatedNoteIds: [...sourceMatch.relatedNoteIds, newId],
          updatedAt: now,
        }
      : null;

    const nextNotes = [
      newNote,
      ...notesRef.current.map((n) =>
        linkedSourceNote && n.id === linkedSourceNote.id ? linkedSourceNote : n
      ),
    ];

    notesRef.current = nextNotes;
    setNotes(nextNotes);
    dirtyEmbedNoteIdsRef.current.add(newId);

    if (canRemoteSync() && authUserRef.current) {
      const uid = authUserRef.current.id;
      enqueueUpsertNote(uid, newId, now, true);
      if (linkedSourceNote) {
        enqueueUpsertNote(uid, linkedSourceNote.id, now, false);
      }
      if (isBrowserOnline()) {
        upsertNoteToSupabase(newNote)
          .then((ok) => {
            if (ok && authUserRef.current?.id === uid) {
              dequeueUpsertNote(uid, newId, now);
            }
          })
          .catch(console.warn);
        if (linkedSourceNote) {
          const toSync = linkedSourceNote;
          upsertNoteToSupabase(toSync)
            .then((ok) => {
              if (ok && authUserRef.current?.id === uid) {
                dequeueUpsertNote(uid, toSync.id, now);
              }
            })
            .catch(console.warn);
        }
      } else {
        setSyncStatus('offline');
      }
    } else {
      markOfflineDirtyIfLoggedOut();
    }

    return newId;
  };

  const updateNote = (id: string, updates: Partial<Note>) => {
    const current = notesRef.current.find((n) => n.id === id);
    if (!current) return;

    const updatedAt = new Date().toISOString();
    const updatedObj: Note = { ...current, ...updates, updatedAt };

    // Synchronously update notesRef so immediate flushes / exit handlers always see the latest text
    notesRef.current = notesRef.current.map((n) => (n.id === id ? updatedObj : n));
    setNotes((prev) =>
      prev.map((n) => (n.id === id ? { ...n, ...updates, updatedAt } : n))
    );

    const isContentEdit =
      'title' in updates ||
      'content' in updates ||
      'tags' in updates ||
      'source' in updates ||
      'bookMeta' in updates ||
      'type' in updates;
    if (isContentEdit) {
      if (updatedObj.excludeFromEmbed) {
        dirtyEmbedNoteIdsRef.current.delete(id);
      } else {
        dirtyEmbedNoteIdsRef.current.add(id);
      }
    }

    if (canRemoteSync() && authUserRef.current) {
      const uid = authUserRef.current.id;
      enqueueUpsertNote(uid, id, updatedAt, false);

      if (embedTimersRef.current[id]) {
        clearTimeout(embedTimersRef.current[id]);
      }

      if (!isBrowserOnline()) {
        setSyncStatus('offline');
        return;
      }

      // Fast text-only save with a calm 4s debounce; AI auto-embedding runs on note exit
      embedTimersRef.current[id] = setTimeout(() => {
        delete embedTimersRef.current[id];
        void performFastNoteSave(id, uid);
      }, 4000);
    } else {
      markOfflineDirtyIfLoggedOut();
    }
  };

  const linkRelatedNote = (noteId: string, targetNoteId: string) => {
    if (noteId === targetNoteId) return;
    markOfflineDirtyIfLoggedOut();
    const now = new Date().toISOString();
    const uid = authUserRef.current?.id;

    setNotes((prev) =>
      prev.map((n) => {
        if (n.id === noteId && !n.relatedNoteIds.includes(targetNoteId)) {
          const updated = { ...n, relatedNoteIds: [...n.relatedNoteIds, targetNoteId], updatedAt: now };
          if (canRemoteSync() && uid) {
            enqueueUpsertNote(uid, updated.id, now, false);
            if (isBrowserOnline()) {
              upsertNoteToSupabase(updated)
                .then((ok) => {
                  if (ok && authUserRef.current?.id === uid) {
                    dequeueUpsertNote(uid, updated.id, now);
                  }
                })
                .catch(console.warn);
            }
          }
          return updated;
        }
        if (n.id === targetNoteId && !n.relatedNoteIds.includes(noteId)) {
          const updated = { ...n, relatedNoteIds: [...n.relatedNoteIds, noteId], updatedAt: now };
          if (canRemoteSync() && uid) {
            enqueueUpsertNote(uid, updated.id, now, false);
            if (isBrowserOnline()) {
              upsertNoteToSupabase(updated)
                .then((ok) => {
                  if (ok && authUserRef.current?.id === uid) {
                    dequeueUpsertNote(uid, updated.id, now);
                  }
                })
                .catch(console.warn);
            }
          }
          return updated;
        }
        return n;
      })
    );
  };

  const unlinkRelatedNote = (noteId: string, targetNoteId: string) => {
    markOfflineDirtyIfLoggedOut();
    const now = new Date().toISOString();
    const uid = authUserRef.current?.id;

    setNotes((prev) =>
      prev.map((n) => {
        if (n.id === noteId) {
          const updated = {
            ...n,
            relatedNoteIds: n.relatedNoteIds.filter((id) => id !== targetNoteId),
            updatedAt: now,
          };
          if (canRemoteSync() && uid) {
            enqueueUpsertNote(uid, updated.id, now, false);
            if (isBrowserOnline()) {
              upsertNoteToSupabase(updated)
                .then((ok) => {
                  if (ok && authUserRef.current?.id === uid) {
                    dequeueUpsertNote(uid, updated.id, now);
                  }
                })
                .catch(console.warn);
            }
          }
          return updated;
        }
        if (n.id === targetNoteId) {
          const updated = {
            ...n,
            relatedNoteIds: n.relatedNoteIds.filter((id) => id !== noteId),
            updatedAt: now,
          };
          if (canRemoteSync() && uid) {
            enqueueUpsertNote(uid, updated.id, now, false);
            if (isBrowserOnline()) {
              upsertNoteToSupabase(updated)
                .then((ok) => {
                  if (ok && authUserRef.current?.id === uid) {
                    dequeueUpsertNote(uid, updated.id, now);
                  }
                })
                .catch(console.warn);
            }
          }
          return updated;
        }
        return n;
      })
    );
  };

  const isNoteEffectivelyEmpty = (note: Note): boolean => {
    const hasTitle = Boolean(note.title && note.title.trim().length > 0);
    const hasBookInfo = Boolean(
      note.bookMeta?.bookTitle?.trim() ||
        note.bookMeta?.author?.trim() ||
        note.bookMeta?.coverUrl?.trim()
    );
    const plainText = (note.content || '').replace(/<[^>]*>/g, '').replace(/&nbsp;/g, ' ').trim();
    return !hasTitle && !hasBookInfo && plainText.length === 0;
  };

  const discardNoteIfEmpty = (id: string): boolean => {
    const target = notesRef.current.find((n) => n.id === id);
    if (!target) return false;
    if (isNoteEffectivelyEmpty(target)) {
      if (embedTimersRef.current[id]) {
        clearTimeout(embedTimersRef.current[id]);
        delete embedTimersRef.current[id];
      }
      dirtyEmbedNoteIdsRef.current.delete(id);
      delete inFlightOrSavedVersionRef.current[id];
      const remaining = notesRef.current.filter((n) => n.id !== id);
      notesRef.current = remaining;
      setNotes(remaining);
      if (activeNoteIdRef.current === id) {
        const nextId = remaining.length > 0 ? remaining[0].id : '';
        activeNoteIdRef.current = nextId;
        setActiveNoteIdState(nextId);
      }

      if (canRemoteSync() && authUserRef.current) {
        const uid = authUserRef.current.id;
        enqueueDeleteNote(uid, id);
        if (isBrowserOnline()) {
          deleteNoteFromSupabase(id)
            .then((ok) => {
              if (ok && authUserRef.current?.id === uid) {
                dequeueDeleteNote(uid, id);
              }
            })
            .catch(console.warn);
        }
      }
      return true;
    }
    return false;
  };

  const deleteNote = (id: string) => {
    if (embedTimersRef.current[id]) {
      clearTimeout(embedTimersRef.current[id]);
      delete embedTimersRef.current[id];
    }
    dirtyEmbedNoteIdsRef.current.delete(id);
    delete inFlightOrSavedVersionRef.current[id];
    const remaining = notesRef.current.filter((n) => n.id !== id);
    notesRef.current = remaining;
    setNotes(remaining);
    if (activeNoteIdRef.current === id) {
      const nextId = remaining.length > 0 ? remaining[0].id : '';
      activeNoteIdRef.current = nextId;
      setActiveNoteIdState(nextId);
    }

    clearCopilotMessages(`note:${id}`);

    if (canRemoteSync() && authUserRef.current) {
      const uid = authUserRef.current.id;
      enqueueDeleteNote(uid, id);
      if (isBrowserOnline()) {
        deleteCopilotChatFromSupabase(`note:${id}`).catch(console.warn);
        deleteNoteFromSupabase(id)
          .then((ok) => {
            if (ok && authUserRef.current?.id === uid) {
              dequeueDeleteNote(uid, id);
            }
          })
          .catch(console.warn);
      } else {
        setSyncStatus('offline');
      }
    }
  };

  const toggleFavoriteNote = (id: string) => {
    markOfflineDirtyIfLoggedOut();
    const now = new Date().toISOString();
    const uid = authUserRef.current?.id;
    setNotes((prev) =>
      prev.map((n) => {
        if (n.id === id) {
          const updated = { ...n, favorite: !n.favorite, updatedAt: now };
          if (canRemoteSync() && uid) {
            enqueueUpsertNote(uid, id, now, false);
            if (isBrowserOnline()) {
              upsertNoteToSupabase(updated)
                .then((ok) => {
                  if (ok && authUserRef.current?.id === uid) {
                    dequeueUpsertNote(uid, id, now);
                  }
                })
                .catch(console.warn);
            } else {
              setSyncStatus('offline');
            }
          }
          return updated;
        }
        return n;
      })
    );
  };

  const toggleArchiveNote = (id: string) => {
    markOfflineDirtyIfLoggedOut();
    const now = new Date().toISOString();
    const uid = authUserRef.current?.id;
    setNotes((prev) =>
      prev.map((n) => {
        if (n.id === id) {
          const updated = { ...n, archived: !n.archived, updatedAt: now };
          if (canRemoteSync() && uid) {
            enqueueUpsertNote(uid, id, now, false);
            if (isBrowserOnline()) {
              upsertNoteToSupabase(updated)
                .then((ok) => {
                  if (ok && authUserRef.current?.id === uid) {
                    dequeueUpsertNote(uid, id, now);
                  }
                })
                .catch(console.warn);
            } else {
              setSyncStatus('offline');
            }
          }
          return updated;
        }
        return n;
      })
    );
  };

  // =========================================================================
  // NAVIGATION METHODS (Synced with window.history & popstate)
  // =========================================================================
  const setActiveView = (view: ViewMode, overrideNoteId?: string) => {
    setIsMobileDrawerOpen(false);
    const poppedOverlays = dismissTopOverlaysSync();
    const baseCursor = Math.max(0, historyCursorRef.current - poppedOverlays);
    const baseEntry = historyStackRef.current[baseCursor] || initialHistoryEntry;
    const prevNoteId = activeNoteIdRef.current;
    const targetNoteId = overrideNoteId ?? prevNoteId;

    // Discard empty note if leaving editor or switching notes; otherwise flush text + trigger auto-embed
    let discardedCurrentEditorNote = false;
    if (
      activeViewRef.current === 'editor' &&
      prevNoteId &&
      (view !== 'editor' || prevNoteId !== targetNoteId)
    ) {
      discardedCurrentEditorNote = discardNoteIfEmpty(prevNoteId);
      if (!discardedCurrentEditorNote) {
        void flushNoteOnExit(prevNoteId, true);
      }
    }

    // Flush open fragment drawer edits & re-embed when navigating away to another view
    if (isFragmentDrawerOpenRef.current && activeFragmentIdRef.current) {
      void flushFragmentOnExit(activeFragmentIdRef.current, true);
    }

    // Flush active project workspace save when navigating away to another view
    if (activeProjectIdRef.current) {
      flushProjectSaveRef.current(activeProjectIdRef.current);
    }

    // 1. Navigating to Library (root hub) -> Always rewind cleanly to root (depth 0)
    if (view === 'library') {
      lastLibraryNoteIdRef.current = null;
      const totalPops = historyCursorRef.current;
      historyStackRef.current = [initialHistoryEntry];
      historyCursorRef.current = 0;
      applyEntryToReactState(initialHistoryEntry);
      if (totalPops > 0) {
        window.history.go(-totalPops);
      } else {
        window.history.replaceState(initialHistoryEntry, '');
      }
      return;
    }

    if (view === 'editor') {
      lastLibraryNoteIdRef.current = targetNoteId || null;
    }

    // 2. Top-Level Hub-and-Spoke Views (live at depth 1 above Library)
    if (TOP_LEVEL_VIEWS.has(view)) {
      const targetEntry: NoesisHistoryEntry = {
        __noesis: true,
        idx: 1,
        view,
        noteId: '',
        projectId: null,
        fragmentDrawerOpen: false,
        fragmentId: null,
        overlayId: null,
      };

      const curCursor = historyCursorRef.current;
      if (curCursor === 0) {
        historyStackRef.current = [historyStackRef.current[0] || initialHistoryEntry, targetEntry];
        historyCursorRef.current = 1;
        applyEntryToReactState(targetEntry);
        window.history.pushState(targetEntry, '');
      } else if (curCursor === 1) {
        if (
          baseEntry.view === view &&
          !baseEntry.fragmentDrawerOpen &&
          poppedOverlays === 0
        ) {
          return;
        }
        historyStackRef.current = [historyStackRef.current[0] || initialHistoryEntry, targetEntry];
        historyCursorRef.current = 1;
        applyEntryToReactState(targetEntry);
        window.history.replaceState(targetEntry, '');
      } else {
        const delta = curCursor - 1;
        historyStackRef.current = [historyStackRef.current[0] || initialHistoryEntry, targetEntry];
        historyCursorRef.current = 1;
        expectedPopIdxRef.current = 1;
        pendingNavAfterGoRef.current = () => {
          window.history.replaceState(targetEntry, '');
        };
        applyEntryToReactState(targetEntry);
        window.history.go(-delta);
      }
      return;
    }

    // 3. Sub-pages ('editor', 'settings')
    const resolvedNoteId = view === 'editor' ? targetNoteId : '';
    if (
      poppedOverlays === 0 &&
      baseEntry.view === view &&
      baseEntry.noteId === resolvedNoteId &&
      !baseEntry.fragmentDrawerOpen
    ) {
      return;
    }

    let replaceSteps = poppedOverlays;
    if (discardedCurrentEditorNote && baseEntry.view === 'editor' && baseCursor > 0) {
      replaceSteps += 1;
    }

    const targetIdx = Math.max(1, historyCursorRef.current - replaceSteps + 1);
    const nextEntry: NoesisHistoryEntry = {
      __noesis: true,
      idx: targetIdx,
      view,
      noteId: resolvedNoteId,
      projectId: null,
      fragmentDrawerOpen: false,
      fragmentId: null,
      overlayId: null,
    };

    if (replaceSteps === 0) {
      historyStackRef.current = [...historyStackRef.current.slice(0, targetIdx), nextEntry];
      historyCursorRef.current = targetIdx;
      applyEntryToReactState(nextEntry);
      window.history.pushState(nextEntry, '');
    } else if (replaceSteps === 1) {
      historyStackRef.current = [...historyStackRef.current.slice(0, targetIdx), nextEntry];
      historyCursorRef.current = targetIdx;
      applyEntryToReactState(nextEntry);
      window.history.replaceState(nextEntry, '');
    } else {
      const delta = replaceSteps - 1;
      historyStackRef.current = [...historyStackRef.current.slice(0, targetIdx), nextEntry];
      historyCursorRef.current = targetIdx;
      expectedPopIdxRef.current = targetIdx;
      pendingNavAfterGoRef.current = () => {
        window.history.replaceState(nextEntry, '');
      };
      applyEntryToReactState(nextEntry);
      window.history.go(-delta);
    }
  };

  const setActiveNoteId = (id: string) => {
    const prevId = activeNoteIdRef.current;
    activeNoteIdRef.current = id;
    setActiveNoteIdState(id);

    if (activeViewRef.current === 'editor' && id && id !== prevId) {
      setActiveView('editor', id);
    }
  };

  const openNoteFromFragment = (noteId: string) => {
    activeNoteIdRef.current = noteId;
    setActiveNoteIdState(noteId);
    setActiveView('editor', noteId);
  };

  const openFragmentDrawer = (fragmentId?: string | null) => {
    setIsMobileDrawerOpen(false);
    const nextFragId = fragmentId ?? null;
    if (
      isFragmentDrawerOpenRef.current &&
      activeFragmentIdRef.current &&
      activeFragmentIdRef.current !== nextFragId
    ) {
      void flushFragmentOnExit(activeFragmentIdRef.current, true);
    }
    lastFragmentIdRef.current = nextFragId;
    const poppedOverlays = dismissTopOverlaysSync();
    const baseCursor = Math.max(0, historyCursorRef.current - poppedOverlays);
    const baseEntry = historyStackRef.current[baseCursor] || initialHistoryEntry;

    if (
      poppedOverlays === 0 &&
      baseEntry.fragmentDrawerOpen &&
      baseEntry.fragmentId === nextFragId
    ) {
      return;
    }

    const targetIdx = Math.max(1, historyCursorRef.current - poppedOverlays + 1);
    const nextEntry: NoesisHistoryEntry = {
      __noesis: true,
      idx: targetIdx,
      view: baseEntry.view,
      noteId: baseEntry.noteId,
      projectId: baseEntry.projectId ?? null,
      fragmentDrawerOpen: true,
      fragmentId: nextFragId,
      overlayId: null,
    };

    if (poppedOverlays === 0) {
      historyStackRef.current = [...historyStackRef.current.slice(0, targetIdx), nextEntry];
      historyCursorRef.current = targetIdx;
      applyEntryToReactState(nextEntry);
      window.history.pushState(nextEntry, '');
    } else if (poppedOverlays === 1) {
      historyStackRef.current = [...historyStackRef.current.slice(0, targetIdx), nextEntry];
      historyCursorRef.current = targetIdx;
      applyEntryToReactState(nextEntry);
      window.history.replaceState(nextEntry, '');
    } else {
      const delta = poppedOverlays - 1;
      historyStackRef.current = [...historyStackRef.current.slice(0, targetIdx), nextEntry];
      historyCursorRef.current = targetIdx;
      expectedPopIdxRef.current = targetIdx;
      pendingNavAfterGoRef.current = () => {
        window.history.replaceState(nextEntry, '');
      };
      applyEntryToReactState(nextEntry);
      window.history.go(-delta);
    }
  };

  const closeFragmentDrawer = () => {
    const prevOpenFragId = activeFragmentIdRef.current;
    if (isFragmentDrawerOpenRef.current && prevOpenFragId) {
      void flushFragmentOnExit(prevOpenFragId, true);
    }
    lastFragmentIdRef.current = null;
    const poppedOverlays = dismissTopOverlaysSync();
    let targetCursor = Math.max(0, historyCursorRef.current - poppedOverlays);

    while (targetCursor > 0 && historyStackRef.current[targetCursor]?.fragmentDrawerOpen) {
      targetCursor -= 1;
    }

    const totalPops = historyCursorRef.current - targetCursor;
    if (totalPops > 0) {
      const targetEntry = historyStackRef.current[targetCursor] || initialHistoryEntry;
      historyStackRef.current = historyStackRef.current.slice(0, targetCursor + 1);
      historyCursorRef.current = targetCursor;
      applyEntryToReactState(targetEntry);
      window.history.go(-totalPops);
    } else {
      isFragmentDrawerOpenRef.current = false;
      activeFragmentIdRef.current = null;
      setIsFragmentDrawerOpen(false);
      setActiveFragmentId(null);
      setIsQuickCaptureOpen(false);
    }
  };

  const openProject = (projectId: string) => {
    setIsMobileDrawerOpen(false);
    if (activeProjectIdRef.current && activeProjectIdRef.current !== projectId) {
      flushProjectSaveRef.current(activeProjectIdRef.current);
    }
    const poppedOverlays = dismissTopOverlaysSync();
    const baseCursor = Math.max(0, historyCursorRef.current - poppedOverlays);
    const baseEntry = historyStackRef.current[baseCursor] || initialHistoryEntry;

    if (
      poppedOverlays === 0 &&
      baseEntry.view === 'projects' &&
      baseEntry.projectId === projectId
    ) {
      return;
    }

    const targetIdx = Math.max(1, historyCursorRef.current - poppedOverlays + 1);
    const nextEntry: NoesisHistoryEntry = {
      __noesis: true,
      idx: targetIdx,
      view: 'projects',
      noteId: '',
      projectId,
      fragmentDrawerOpen: false,
      fragmentId: null,
      overlayId: null,
    };

    if (poppedOverlays === 0) {
      historyStackRef.current = [...historyStackRef.current.slice(0, targetIdx), nextEntry];
      historyCursorRef.current = targetIdx;
      applyEntryToReactState(nextEntry);
      window.history.pushState(nextEntry, '');
    } else if (poppedOverlays === 1) {
      historyStackRef.current = [...historyStackRef.current.slice(0, targetIdx), nextEntry];
      historyCursorRef.current = targetIdx;
      applyEntryToReactState(nextEntry);
      window.history.replaceState(nextEntry, '');
    } else {
      const delta = poppedOverlays - 1;
      historyStackRef.current = [...historyStackRef.current.slice(0, targetIdx), nextEntry];
      historyCursorRef.current = targetIdx;
      expectedPopIdxRef.current = targetIdx;
      pendingNavAfterGoRef.current = () => {
        window.history.replaceState(nextEntry, '');
      };
      applyEntryToReactState(nextEntry);
      window.history.go(-delta);
    }
  };

  const closeProject = () => {
    if (activeProjectIdRef.current) {
      flushProjectSaveRef.current(activeProjectIdRef.current);
    }
    const poppedOverlays = dismissTopOverlaysSync();
    let targetCursor = Math.max(0, historyCursorRef.current - poppedOverlays);

    while (targetCursor > 0 && historyStackRef.current[targetCursor]?.projectId) {
      targetCursor -= 1;
    }

    const totalPops = historyCursorRef.current - targetCursor;
    if (totalPops > 0) {
      const targetEntry = historyStackRef.current[targetCursor] || initialHistoryEntry;
      historyStackRef.current = historyStackRef.current.slice(0, targetCursor + 1);
      historyCursorRef.current = targetCursor;
      applyEntryToReactState(targetEntry);
      window.history.go(-totalPops);
    } else {
      activeProjectIdRef.current = null;
      setActiveProjectIdState(null);
      setActiveView('projects');
    }
  };

  const setActiveProjectId = (id: string | null) => {
    if (id) {
      openProject(id);
    } else {
      closeProject();
    }
  };

  const exitDeletedProject = (deletedProjectId: string) => {
    dismissTopOverlaysSync();
    let targetCursor = historyCursorRef.current;
    while (
      targetCursor > 0 &&
      (historyStackRef.current[targetCursor]?.overlayId !== null ||
        historyStackRef.current[targetCursor]?.projectId === deletedProjectId)
    ) {
      targetCursor -= 1;
    }

    const delta = historyCursorRef.current - targetCursor;
    const targetEntry = historyStackRef.current[targetCursor] || initialHistoryEntry;
    historyStackRef.current = historyStackRef.current.slice(0, targetCursor + 1);
    historyCursorRef.current = targetCursor;
    applyEntryToReactState(targetEntry);

    if (delta > 0) {
      window.history.go(-delta);
    } else {
      setActiveView('projects');
    }
  };

  const navigateBack = () => {
    lastLibraryNoteIdRef.current = null;
    if (historyCursorRef.current > 0) {
      window.history.back();
      return;
    }
    if (activeProjectIdRef.current) {
      closeProject();
      return;
    }
    if (activeViewRef.current === 'editor' && activeNoteIdRef.current) {
      setActiveView('library');
    } else if (activeViewRef.current !== 'library') {
      setActiveView('library');
    }
  };

  const selectTab = (targetTab: ViewMode) => {
    setIsMobileDrawerOpen(false);

    // 1. LIBRARY TAB
    if (targetTab === 'library') {
      // If currently inside an open note in Editor -> POP TO ROOT (return to main library list)
      if (activeViewRef.current === 'editor') {
        lastLibraryNoteIdRef.current = null;
        setActiveView('library');
        return;
      }

      // If already at main library list -> SCROLL TO TOP
      if (activeViewRef.current === 'library') {
        scrollToTop('library');
        return;
      }

      // Coming from another tab (e.g. Fragments, Discover, Projects)
      // Check if we remembered an open note in Library
      const rememberedNoteId = lastLibraryNoteIdRef.current;
      if (rememberedNoteId && notesRef.current.some((n) => n.id === rememberedNoteId && !n.archived)) {
        setActiveView('editor', rememberedNoteId);
      } else {
        setActiveView('library');
      }
      return;
    }

    // 2. FRAGMENTS TAB
    if (targetTab === 'fragments' || targetTab === 'capture') {
      // If currently viewing a fragment in Drawer -> POP TO ROOT (close drawer)
      if (isFragmentDrawerOpenRef.current) {
        closeFragmentDrawer();
        lastFragmentIdRef.current = null;
        return;
      }

      // If already on fragments list -> SCROLL TO TOP
      if (activeViewRef.current === 'fragments' || activeViewRef.current === 'capture') {
        scrollToTop('fragments');
        return;
      }

      // Coming from another tab: check if a fragment was open
      const rememberedFragId = lastFragmentIdRef.current;
      if (rememberedFragId && fragmentsRef.current.some((f) => f.id === rememberedFragId)) {
        setActiveView('fragments');
        openFragmentDrawer(rememberedFragId);
      } else {
        setActiveView('fragments');
      }
      return;
    }

    // 3. DISCOVER TAB
    if (targetTab === 'discover') {
      if (activeViewRef.current === 'discover') {
        scrollToTop(`discover:${discoverTab}`);
        return;
      }
      setActiveView('discover');
      return;
    }

    // 5. PROJECTS TAB
    if (targetTab === 'projects') {
      if (activeViewRef.current === 'projects') {
        if (activeProjectIdRef.current) {
          closeProject();
          return;
        }
        scrollToTop('projects');
        return;
      }
      setActiveView('projects');
      return;
    }

    // 6. SETTINGS TAB
    if (targetTab === 'settings') {
      if (activeViewRef.current === 'settings') {
        scrollToTop('settings');
        return;
      }
      setActiveView('settings');
      return;
    }

    setActiveView(targetTab);
  };

  const exitDeletedNote = (deletedNoteId: string) => {
    if (lastLibraryNoteIdRef.current === deletedNoteId) {
      lastLibraryNoteIdRef.current = null;
    }
    dismissTopOverlaysSync();
    let targetCursor = historyCursorRef.current;
    while (
      targetCursor > 0 &&
      (historyStackRef.current[targetCursor]?.overlayId !== null ||
        (historyStackRef.current[targetCursor]?.view === 'editor' &&
          historyStackRef.current[targetCursor]?.noteId === deletedNoteId))
    ) {
      targetCursor -= 1;
    }

    const delta = historyCursorRef.current - targetCursor;
    const targetEntry = historyStackRef.current[targetCursor] || initialHistoryEntry;
    historyStackRef.current = historyStackRef.current.slice(0, targetCursor + 1);
    historyCursorRef.current = targetCursor;
    applyEntryToReactState(targetEntry);

    if (delta > 0) {
      window.history.go(-delta);
    } else {
      setActiveView('library');
    }
  };

  const exitDeletedFragment = (deletedFragmentId: string) => {
    if (lastFragmentIdRef.current === deletedFragmentId) {
      lastFragmentIdRef.current = null;
    }
    dismissTopOverlaysSync();
    let targetCursor = historyCursorRef.current;
    while (
      targetCursor > 0 &&
      (historyStackRef.current[targetCursor]?.overlayId !== null ||
        (historyStackRef.current[targetCursor]?.fragmentDrawerOpen &&
          historyStackRef.current[targetCursor]?.fragmentId === deletedFragmentId))
    ) {
      targetCursor -= 1;
    }

    const delta = historyCursorRef.current - targetCursor;
    const targetEntry = historyStackRef.current[targetCursor] || initialHistoryEntry;
    historyStackRef.current = historyStackRef.current.slice(0, targetCursor + 1);
    historyCursorRef.current = targetCursor;
    applyEntryToReactState(targetEntry);

    if (delta > 0) {
      window.history.go(-delta);
    }
  };

  // Initialize root history entry and handle OS/Browser Back (`popstate`)
  useEffect(() => {
    window.history.replaceState(initialHistoryEntry, '');

    const handlePopState = (event: PopStateEvent) => {
      const incoming = event.state as NoesisHistoryEntry | null;

      if (pendingNavAfterGoRef.current && incoming?.idx === expectedPopIdxRef.current) {
        const fn = pendingNavAfterGoRef.current;
        pendingNavAfterGoRef.current = null;
        expectedPopIdxRef.current = null;
        fn();
        return;
      }

      if (!incoming || !incoming.__noesis) {
        overlaysRef.current.forEach((closeFn) => closeFn());
        overlaysRef.current.clear();
        closingOverlayIdsRef.current.clear();
        historyStackRef.current = [initialHistoryEntry];
        historyCursorRef.current = 0;
        applyEntryToReactState(initialHistoryEntry);
        window.history.replaceState(initialHistoryEntry, '');
        return;
      }

      const prevCursor = historyCursorRef.current;
      const prevEntry = historyStackRef.current[prevCursor];
      const nextIdx = incoming.idx;

      // Already synced synchronously by programmatic navigation / overlay close
      if (nextIdx === prevCursor) {
        return;
      }

      if (nextIdx < prevCursor) {
        for (let i = prevCursor; i > nextIdx; i--) {
          const popped = historyStackRef.current[i];
          if (popped?.overlayId) {
            const closeFn = overlaysRef.current.get(popped.overlayId);
            overlaysRef.current.delete(popped.overlayId);
            closingOverlayIdsRef.current.delete(popped.overlayId);
            closeFn?.();
          }
        }

        if (
          prevEntry?.view === 'editor' &&
          prevEntry.noteId &&
          (incoming.view !== 'editor' || incoming.noteId !== prevEntry.noteId)
        ) {
          lastLibraryNoteIdRef.current = null;
          const wasDiscarded = discardNoteIfEmpty(prevEntry.noteId);
          if (!wasDiscarded) {
            void flushNoteOnExit(prevEntry.noteId, true);
          }
        }
        if (
          prevEntry?.projectId &&
          (!incoming.projectId || incoming.projectId !== prevEntry.projectId)
        ) {
          flushProjectSaveRef.current(prevEntry.projectId);
        }
        if (
          prevEntry?.fragmentDrawerOpen &&
          prevEntry.fragmentId &&
          (!incoming.fragmentDrawerOpen || incoming.fragmentId !== prevEntry.fragmentId)
        ) {
          void flushFragmentOnExit(prevEntry.fragmentId, true);
        }
        if (prevEntry?.fragmentDrawerOpen && !incoming.fragmentDrawerOpen) {
          lastFragmentIdRef.current = null;
        }
      }

      // Guard against landing on a deleted Note or deleted Fragment (e.g. browser Forward)
      let resolvedEntry = incoming;
      if (resolvedEntry.overlayId && nextIdx > prevCursor) {
        resolvedEntry = { ...resolvedEntry, overlayId: null };
        window.history.replaceState(resolvedEntry, '');
      }

      if (
        resolvedEntry.view === 'editor' &&
        resolvedEntry.noteId &&
        !notesRef.current.some((n) => n.id === resolvedEntry.noteId)
      ) {
        if (nextIdx > 0) {
          window.history.back();
          return;
        }
        resolvedEntry = initialHistoryEntry;
        window.history.replaceState(resolvedEntry, '');
      }

      if (
        resolvedEntry.view === 'projects' &&
        resolvedEntry.projectId &&
        !projectsRef.current.some((p) => p.id === resolvedEntry.projectId)
      ) {
        if (nextIdx > 0) {
          window.history.back();
          return;
        }
        resolvedEntry = {
          ...resolvedEntry,
          projectId: null,
        };
        window.history.replaceState(resolvedEntry, '');
      }

      if (
        resolvedEntry.fragmentDrawerOpen &&
        resolvedEntry.fragmentId &&
        !fragmentsRef.current.some((f) => f.id === resolvedEntry.fragmentId)
      ) {
        resolvedEntry = {
          ...resolvedEntry,
          fragmentDrawerOpen: false,
          fragmentId: null,
        };
        window.history.replaceState(resolvedEntry, '');
      }

      historyStackRef.current = [
        ...historyStackRef.current.slice(0, nextIdx),
        resolvedEntry,
      ];
      historyCursorRef.current = nextIdx;
      applyEntryToReactState(resolvedEntry);
    };

    window.addEventListener('popstate', handlePopState);
    return () => window.removeEventListener('popstate', handlePopState);
  }, []);

  const formatDateDDMMYYYY = (d: Date = new Date()) => {
    const day = String(d.getDate()).padStart(2, '0');
    const month = String(d.getMonth() + 1).padStart(2, '0');
    const year = d.getFullYear();
    return `${day}/${month}/${year}`;
  };

  const createFragment = (data: { type: FragmentType; title: string; content: string; tags: string[]; source?: string }): string => {
    const id = `fragment-${Date.now()}`;
    const now = new Date().toISOString();
    const newFragment: Fragment = {
      id,
      type: data.type,
      title: data.title || 'Untitled Fragment',
      content: data.content,
      tags: data.tags,
      source: data.source,
      date: formatDateDDMMYYYY(),
      updatedAt: now,
      starred: false,
    };
    const nextFragments = [newFragment, ...fragmentsRef.current];
    fragmentsRef.current = nextFragments;
    setFragments(nextFragments);

    if (canRemoteSync() && authUserRef.current) {
      const uid = authUserRef.current.id;
      enqueueUpsertFragment(uid, id, now, true);
      if (isBrowserOnline()) {
        upsertFragmentToSupabase(newFragment)
          .then((ok) => {
            if (ok && authUserRef.current?.id === uid) {
              dequeueUpsertFragment(uid, id, now);
            }
          })
          .catch(console.warn);
      } else {
        setSyncStatus('offline');
      }
    } else {
      markOfflineDirtyIfLoggedOut();
    }

    return id;
  };

  const updateFragment = (id: string, updates: Partial<Fragment>) => {
    const current = fragmentsRef.current.find((f) => f.id === id);
    if (!current) return;

    const updatedAt = new Date().toISOString();
    const updatedFragObj: Fragment = { ...current, ...updates, updatedAt };

    // Synchronously update fragmentsRef so immediate flushes / exit handlers always see latest text
    fragmentsRef.current = fragmentsRef.current.map((f) =>
      f.id === id ? updatedFragObj : f
    );
    setFragments((prev) =>
      prev.map((f) => (f.id === id ? { ...f, ...updates, updatedAt } : f))
    );

    const isContentEdit =
      'title' in updates ||
      'content' in updates ||
      'tags' in updates ||
      'source' in updates ||
      'type' in updates;
    if (isContentEdit && current.embeddedAt) {
      dirtyEmbedFragmentIdsRef.current.add(id);
    }

    if (canRemoteSync() && authUserRef.current) {
      const uid = authUserRef.current.id;
      enqueueUpsertFragment(uid, id, updatedAt, false);

      if (fragEmbedTimersRef.current[id]) {
        clearTimeout(fragEmbedTimersRef.current[id]);
      }

      if (!isBrowserOnline()) {
        setSyncStatus('offline');
        return;
      }

      // Fast text-only save with a calm 4s debounce; auto re-embed (if opted-in) runs on drawer exit
      fragEmbedTimersRef.current[id] = setTimeout(() => {
        delete fragEmbedTimersRef.current[id];
        void performFastFragmentSave(id, uid);
      }, 4000);
    } else {
      markOfflineDirtyIfLoggedOut();
    }
  };

  const deleteFragment = (id: string) => {
    if (fragEmbedTimersRef.current[id]) {
      clearTimeout(fragEmbedTimersRef.current[id]);
      delete fragEmbedTimersRef.current[id];
    }
    dirtyEmbedFragmentIdsRef.current.delete(id);
    delete inFlightOrSavedFragVersionRef.current[id];
    const nextFragments = fragmentsRef.current.filter((f) => f.id !== id);
    fragmentsRef.current = nextFragments;
    setFragments(nextFragments);
    if (activeFragmentIdRef.current === id) {
      exitDeletedFragment(id);
    }
    if (canRemoteSync() && authUserRef.current) {
      const uid = authUserRef.current.id;
      enqueueDeleteFragment(uid, id);
      if (isBrowserOnline()) {
        deleteFragmentFromSupabase(id)
          .then((ok) => {
            if (ok && authUserRef.current?.id === uid) {
              dequeueDeleteFragment(uid, id);
            }
          })
          .catch(console.warn);
      } else {
        setSyncStatus('offline');
      }
    }
  };

  const toggleStarFragment = (id: string) => {
    markOfflineDirtyIfLoggedOut();
    const current = fragmentsRef.current.find((f) => f.id === id);
    if (!current) return;
    const now = new Date().toISOString();
    const updated: Fragment = { ...current, starred: !current.starred, updatedAt: now };
    fragmentsRef.current = fragmentsRef.current.map((f) => (f.id === id ? updated : f));
    setFragments((prev) =>
      prev.map((f) => (f.id === id ? { ...f, starred: updated.starred, updatedAt: now } : f))
    );
    const uid = authUserRef.current?.id;
    if (canRemoteSync() && uid) {
      enqueueUpsertFragment(uid, id, now, false);
      if (isBrowserOnline()) {
        upsertFragmentToSupabase(updated)
          .then((ok) => {
            if (ok && authUserRef.current?.id === uid) {
              dequeueUpsertFragment(uid, id, now);
            }
          })
          .catch(console.warn);
      } else {
        setSyncStatus('offline');
      }
    }
  };

  const createRelic = (data: { type: RelicType; title: string; content: string; tags: string[]; source?: string }) => {
    createFragment(data);
  };

  const deleteRelic = (id: string) => {
    deleteFragment(id);
  };

  const toggleStarRelic = (id: string) => {
    toggleStarFragment(id);
  };

  const syncProjectRemote = (project: Project, isNew = false) => {
    if (projectSaveTimersRef.current[project.id]) {
      clearTimeout(projectSaveTimersRef.current[project.id]);
      delete projectSaveTimersRef.current[project.id];
    }
    const uid = authUserRef.current?.id;
    if (canRemoteSync() && uid) {
      enqueueUpsertProject(uid, project.id, project.updatedAt, isNew);
      if (isBrowserOnline()) {
        upsertProjectToSupabase(project)
          .then((res) => {
            if (res.tableMissing) {
              setProjectsTableMissing(true);
              return;
            }
            if (res.ok) {
              setProjectsTableMissing(false);
              if (authUserRef.current?.id === uid) {
                dequeueUpsertProject(uid, project.id, project.updatedAt);
              }
            }
          })
          .catch(console.warn);
      } else {
        setSyncStatus('offline');
      }
    } else {
      markOfflineDirtyIfLoggedOut();
    }
  };

  const flushProjectSave = (projectId: string) => {
    if (!projectId) return;
    if (projectSaveTimersRef.current[projectId]) {
      clearTimeout(projectSaveTimersRef.current[projectId]);
      delete projectSaveTimersRef.current[projectId];
    }
    const latest = projectsRef.current.find((p) => p.id === projectId);
    if (!latest) return;
    const uid = authUserRef.current?.id;
    if (!canRemoteSync() || !uid) return;
    if (!isBrowserOnline()) {
      setSyncStatus('offline');
      return;
    }
    upsertProjectToSupabase(latest)
      .then((res) => {
        if (res.tableMissing) {
          setProjectsTableMissing(true);
          return;
        }
        if (res.ok) {
          setProjectsTableMissing(false);
          if (authUserRef.current?.id === uid) {
            dequeueUpsertProject(uid, latest.id, latest.updatedAt);
          }
        }
      })
      .catch(console.warn);
  };
  flushProjectSaveRef.current = flushProjectSave;

  const scheduleProjectSave = (project: Project) => {
    const uid = authUserRef.current?.id;
    if (canRemoteSync() && uid) {
      enqueueUpsertProject(uid, project.id, project.updatedAt, false);
      if (projectSaveTimersRef.current[project.id]) {
        clearTimeout(projectSaveTimersRef.current[project.id]);
      }
      if (!isBrowserOnline()) {
        setSyncStatus('offline');
        return;
      }
      projectSaveTimersRef.current[project.id] = setTimeout(() => {
        delete projectSaveTimersRef.current[project.id];
        flushProjectSave(project.id);
      }, 1500);
    } else {
      markOfflineDirtyIfLoggedOut();
    }
  };

  const createProject = ({
    title,
    description = '',
    mode = 'structured',
    status = 'active',
    enableWordGoal = false,
    targetWordCount = 0,
    deadline,
    initialSections = [],
    initialMilestones = [],
    noteIds = [],
    fragmentIds = [],
  }: {
    title: string;
    description?: string;
    mode?: ProjectWritingMode;
    status?: ProjectStatus;
    enableWordGoal?: boolean;
    targetWordCount?: number;
    deadline?: string;
    initialSections?: string[];
    initialMilestones?: string[];
    noteIds?: string[];
    fragmentIds?: string[];
  }): string => {
    const now = new Date().toISOString();
    const ts = Date.now();
    const newId = `proj-${ts}`;
    const normalizedMode: ProjectWritingMode = mode === 'single' ? 'single' : 'structured';

    const cleanSectionTitles = initialSections.map((s) => s.trim()).filter(Boolean);
    const cleanMilestoneTitles = initialMilestones.map((m) => m.trim()).filter(Boolean);

    let sections: ProjectSection[] = cleanSectionTitles.map((sTitle, idx) => ({
      id: `sec-${ts}-${idx}`,
      title: sTitle,
      content: '<p></p>',
      status: 'draft',
      order: idx,
      updatedAt: now,
    }));

    if (normalizedMode === 'single' && sections.length === 0) {
      sections = [
        {
          id: `sec-${ts}-0`,
          title: title.trim() || 'Tulisan Utama',
          content: '<p></p>',
          status: 'draft',
          order: 0,
          updatedAt: now,
        },
      ];
    }

    const milestones = cleanMilestoneTitles.map((mTitle, idx) => ({
      id: `ms-${ts}-${idx}`,
      title: mTitle,
      completed: false,
    }));

    const newProject: Project = {
      id: newId,
      title: title.trim() || 'Project Baru',
      description: description.trim(),
      mode: normalizedMode,
      status: normalizeProjectStatus(status),
      progress: 0,
      enableWordGoal: Boolean(enableWordGoal),
      targetWordCount: enableWordGoal ? Math.max(0, Number(targetWordCount) || 0) : 0,
      currentWordCount: 0,
      deadline: deadline?.trim() || undefined,
      noteIds: Array.from(new Set(noteIds)),
      fragmentIds: Array.from(new Set(fragmentIds)),
      sections,
      milestones,
      createdAt: now,
      updatedAt: now,
    };

    const next = [newProject, ...projectsRef.current];
    projectsRef.current = next;
    setProjects(next);
    syncProjectRemote(newProject, true);
    return newId;
  };

  const updateProject = (id: string, updates: Partial<Project>) => {
    const now = new Date().toISOString();
    let updatedTarget: Project | null = null;
    const next = projectsRef.current.map((p) => {
      if (p.id !== id) return p;
      const nextMode: ProjectWritingMode =
        updates.mode !== undefined
          ? updates.mode === 'single'
            ? 'single'
            : 'structured'
          : p.mode === 'single'
          ? 'single'
          : 'structured';
      let mergedSections = updates.sections ?? p.sections ?? [];
      if (nextMode === 'single' && mergedSections.length === 0) {
        mergedSections = [
          {
            id: `sec-${Date.now()}-0`,
            title: (updates.title ?? p.title).trim() || 'Tulisan Utama',
            content: '<p></p>',
            status: 'draft',
            order: 0,
            updatedAt: now,
          },
        ];
      }
      const mergedMilestones = updates.milestones ?? p.milestones ?? [];
      const computedProgress =
        updates.progress !== undefined
          ? updates.progress
          : updates.sections !== undefined || updates.milestones !== undefined
          ? computeProjectProgress(mergedSections, mergedMilestones)
          : p.progress;
      const computedWords =
        updates.sections !== undefined
          ? countProjectTotalWords({ ...p, sections: mergedSections })
          : updates.currentWordCount ?? p.currentWordCount;
      updatedTarget = {
        ...p,
        ...updates,
        mode: nextMode,
        status: normalizeProjectStatus(updates.status ?? p.status),
        sections: mergedSections,
        milestones: mergedMilestones,
        progress: computedProgress,
        currentWordCount: computedWords,
        updatedAt: now,
      };
      return updatedTarget;
    });
    if (!updatedTarget) return;
    projectsRef.current = next;
    setProjects(next);
    syncProjectRemote(updatedTarget, false);
  };

  const deleteProject = (id: string) => {
    if (projectSaveTimersRef.current[id]) {
      clearTimeout(projectSaveTimersRef.current[id]);
      delete projectSaveTimersRef.current[id];
    }
    const next = projectsRef.current.filter((p) => p.id !== id);
    projectsRef.current = next;
    setProjects(next);
    exitDeletedProject(id);
    const uid = authUserRef.current?.id;
    if (canRemoteSync() && uid) {
      enqueueDeleteProject(uid, id);
      if (isBrowserOnline()) {
        deleteProjectFromSupabase(id)
          .then((ok) => {
            if (ok && authUserRef.current?.id === uid) {
              dequeueDeleteProject(uid, id);
            }
          })
          .catch(console.warn);
      } else {
        setSyncStatus('offline');
      }
    } else {
      markOfflineDirtyIfLoggedOut();
    }
  };

  const addProjectSection = (
    projectId: string,
    title: string,
    initialContent = '<p></p>'
  ): string => {
    const target = projectsRef.current.find((p) => p.id === projectId);
    if (!target) return '';
    const sorted = getSortedProjectSections(target);
    const now = new Date().toISOString();
    const newSecId = `sec-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    const newSection: ProjectSection = {
      id: newSecId,
      title: title.trim() || `Bagian ${sorted.length + 1}`,
      content: initialContent.trim() ? initialContent : '<p></p>',
      status: 'draft',
      order: sorted.length,
      updatedAt: now,
    };
    const nextSections = [...sorted, newSection].map((s, idx) => ({ ...s, order: idx }));
    updateProject(projectId, { sections: nextSections });
    return newSecId;
  };

  const updateProjectSection = (
    projectId: string,
    sectionId: string,
    updates: Partial<Pick<ProjectSection, 'title' | 'content' | 'status' | 'order'>>
  ) => {
    const target = projectsRef.current.find((p) => p.id === projectId);
    if (!target) return;
    const now = new Date().toISOString();
    const nextSections = (target.sections || []).map((sec) =>
      sec.id === sectionId
        ? {
            ...sec,
            ...updates,
            updatedAt: now,
          }
        : sec
    );
    const nextProgress = computeProjectProgress(nextSections, target.milestones);
    const nextWords = countProjectTotalWords({ ...target, sections: nextSections });
    const updatedProject: Project = {
      ...target,
      sections: nextSections,
      progress: nextProgress,
      currentWordCount: nextWords,
      updatedAt: now,
    };

    projectsRef.current = projectsRef.current.map((p) =>
      p.id === projectId ? updatedProject : p
    );
    setProjects(projectsRef.current);
    scheduleProjectSave(updatedProject);
  };

  const deleteProjectSection = (projectId: string, sectionId: string) => {
    const target = projectsRef.current.find((p) => p.id === projectId);
    if (!target) return;
    const nextSections = getSortedProjectSections(target)
      .filter((sec) => sec.id !== sectionId)
      .map((sec, idx) => ({ ...sec, order: idx }));
    updateProject(projectId, { sections: nextSections });
  };

  const moveProjectSection = (
    projectId: string,
    sectionId: string,
    direction: 'up' | 'down'
  ) => {
    const target = projectsRef.current.find((p) => p.id === projectId);
    if (!target) return;
    const sorted = getSortedProjectSections(target);
    const idx = sorted.findIndex((s) => s.id === sectionId);
    if (idx === -1) return;
    const swapIdx = direction === 'up' ? idx - 1 : idx + 1;
    if (swapIdx < 0 || swapIdx >= sorted.length) return;
    const reordered = [...sorted];
    const [moved] = reordered.splice(idx, 1);
    reordered.splice(swapIdx, 0, moved);
    const now = new Date().toISOString();
    const normalized = reordered.map((s, orderIdx) => ({
      ...s,
      order: orderIdx,
      updatedAt: s.id === sectionId ? now : s.updatedAt,
    }));
    updateProject(projectId, { sections: normalized });
  };

  const toggleProjectSectionStatus = (projectId: string, sectionId: string) => {
    const target = projectsRef.current.find((p) => p.id === projectId);
    if (!target) return;
    const now = new Date().toISOString();
    const nextSections: ProjectSection[] = (target.sections || []).map((sec) =>
      sec.id === sectionId
        ? {
            ...sec,
            status: sec.status === 'done' ? 'draft' : 'done',
            updatedAt: now,
          }
        : sec
    );
    updateProject(projectId, { sections: nextSections });
  };

  const convertMilestonesToSections = (projectId: string) => {
    const target = projectsRef.current.find((p) => p.id === projectId);
    if (!target || target.milestones.length === 0) return;
    const now = new Date().toISOString();
    const existing = getSortedProjectSections(target);
    const converted: ProjectSection[] = target.milestones.map((m, idx) => ({
      id: `sec-${Date.now()}-${idx}-${Math.random().toString(36).slice(2, 5)}`,
      title: m.title,
      content: '<p></p>',
      status: m.completed ? 'done' : 'draft',
      order: existing.length + idx,
      updatedAt: now,
    }));
    updateProject(projectId, {
      sections: [...existing, ...converted],
    });
  };

  const saveProjectMasterCopyToLibrary = (projectId: string): string | null => {
    const target = projectsRef.current.find((p) => p.id === projectId);
    if (!target) return null;
    flushProjectSave(projectId);

    const compiledHtml = compileProjectMasterHtml(target);
    const plainText = cleanTextForEmbedding(compiledHtml);
    const now = new Date().toISOString();
    const newId = `note-${Date.now()}`;
    const note: Note = {
      id: newId,
      title: target.title || 'Salinan Project',
      content: compiledHtml || '<p></p>',
      excerpt:
        plainText.slice(0, 180) ||
        (target.mode === 'single'
          ? 'Salinan tulisan dari Project'
          : 'Salinan Master Utuh dari Project'),
      type: 'thought',
      tags: ['project-master'],
      source: `Project: ${target.title}`,
      favorite: false,
      archived: false,
      relatedNoteIds: Array.from(new Set(target.noteIds || [])),
      createdAt: now,
      updatedAt: now,
    };

    const nextNotes = [note, ...notesRef.current];
    notesRef.current = nextNotes;
    setNotes(nextNotes);

    const uid = authUserRef.current?.id;
    if (canRemoteSync() && uid) {
      enqueueUpsertNote(uid, note.id, now, true);
      if (isBrowserOnline()) {
        syncNoteWithFallback(note)
          .then((ok) => {
            if (ok && authUserRef.current?.id === uid) {
              dequeueUpsertNote(uid, note.id, now);
            }
          })
          .catch(console.warn);
      } else {
        setSyncStatus('offline');
      }
    } else {
      markOfflineDirtyIfLoggedOut();
    }

    return newId;
  };

  const toggleProjectMilestone = (projectId: string, milestoneId: string) => {
    const target = projectsRef.current.find((p) => p.id === projectId);
    if (!target) return;
    const updatedMilestones = target.milestones.map((m) =>
      m.id === milestoneId ? { ...m, completed: !m.completed } : m
    );
    updateProject(projectId, {
      milestones: updatedMilestones,
      progress: computeProjectProgress(target.sections, updatedMilestones),
    });
  };

  const addProjectMilestone = (projectId: string, title: string) => {
    const trimmed = title.trim();
    if (!trimmed) return;
    const target = projectsRef.current.find((p) => p.id === projectId);
    if (!target) return;
    const updatedMilestones = [
      ...target.milestones,
      { id: `ms-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`, title: trimmed, completed: false },
    ];
    updateProject(projectId, {
      milestones: updatedMilestones,
      progress: computeProjectProgress(target.sections, updatedMilestones),
    });
  };

  const updateProjectMilestone = (projectId: string, milestoneId: string, title: string) => {
    const trimmed = title.trim();
    if (!trimmed) return;
    const target = projectsRef.current.find((p) => p.id === projectId);
    if (!target) return;
    const updatedMilestones = target.milestones.map((m) =>
      m.id === milestoneId ? { ...m, title: trimmed } : m
    );
    updateProject(projectId, { milestones: updatedMilestones });
  };

  const deleteProjectMilestone = (projectId: string, milestoneId: string) => {
    const target = projectsRef.current.find((p) => p.id === projectId);
    if (!target) return;
    const updatedMilestones = target.milestones.filter((m) => m.id !== milestoneId);
    updateProject(projectId, {
      milestones: updatedMilestones,
      progress: computeProjectProgress(target.sections, updatedMilestones),
    });
  };

  const linkItemToProject = (projectId: string, kind: 'note' | 'fragment', itemId: string) => {
    const target = projectsRef.current.find((p) => p.id === projectId);
    if (!target) return;
    if (kind === 'note') {
      if (target.noteIds.includes(itemId)) return;
      updateProject(projectId, { noteIds: [...target.noteIds, itemId] });
    } else {
      if ((target.fragmentIds || []).includes(itemId)) return;
      updateProject(projectId, { fragmentIds: [...(target.fragmentIds || []), itemId] });
    }
  };

  const unlinkItemFromProject = (projectId: string, kind: 'note' | 'fragment', itemId: string) => {
    const target = projectsRef.current.find((p) => p.id === projectId);
    if (!target) return;
    if (kind === 'note') {
      updateProject(projectId, { noteIds: target.noteIds.filter((id) => id !== itemId) });
    } else {
      updateProject(projectId, {
        fragmentIds: (target.fragmentIds || []).filter((id) => id !== itemId),
      });
    }
  };

  const sendToDiscoverSynthesis = (items: DiscoverSourceItem[], topicHint?: string) => {
    setPendingSynthesisSeed({
      items,
      topic: topicHint,
      nonce: Date.now(),
    });
    setDiscoverTab('synthesis');
    setActiveView('discover');
  };

  const clearPendingSynthesisSeed = () => {
    setPendingSynthesisSeed(null);
  };

  // Push all existing local notes, fragments & projects to Supabase
  const syncAllToSupabase = async () => {
    if (!isSupabaseConfigured()) {
      return { success: false, notesCount: 0, fragmentsCount: 0, projectsCount: 0 };
    }
    setSyncStatus('syncing');
    let notesCount = 0;
    let fragmentsCount = 0;
    let projectsCount = 0;

    for (const note of notes) {
      const ok = note.excludeFromEmbed
        ? await upsertNoteToSupabase({ ...note, embeddedAt: undefined }, null)
        : await embedAndSyncNote(note);
      if (ok) notesCount++;
    }

    for (const frag of fragments) {
      // Keep raw fragments un-embedded unless already embedded; never wipe existing vectors
      const ok = frag.embeddedAt
        ? await embedAndSyncFragment(frag)
        : await upsertFragmentToSupabase(frag);
      if (ok) fragmentsCount++;
    }

    for (const proj of projectsRef.current) {
      const res = await upsertProjectToSupabase(proj);
      if (res.tableMissing) {
        setProjectsTableMissing(true);
        break;
      }
      if (res.ok) {
        setProjectsTableMissing(false);
        projectsCount++;
      }
    }

    setSyncStatus('synced');
    return { success: true, notesCount, fragmentsCount, projectsCount };
  };

  // Manual embed single note
  const manualEmbedNote = async (noteId: string): Promise<boolean> => {
    if (embedTimersRef.current[noteId]) {
      clearTimeout(embedTimersRef.current[noteId]);
      delete embedTimersRef.current[noteId];
    }
    const target = notesRef.current.find((n) => n.id === noteId);
    if (!target || target.excludeFromEmbed) return false;
    dirtyEmbedNoteIdsRef.current.delete(noteId);
    const snapshotUpdatedAt = target.updatedAt;
    const ok = await embedAndSyncNote(target);
    if (ok) {
      const nowIso = new Date().toISOString();
      const currentAfter = notesRef.current.find((n) => n.id === noteId);
      if (currentAfter && currentAfter.updatedAt === snapshotUpdatedAt) {
        notesRef.current = notesRef.current.map((n) =>
          n.id === noteId ? { ...n, embeddedAt: nowIso } : n
        );
        setNotes((prev) =>
          prev.map((n) => (n.id === noteId ? { ...n, embeddedAt: nowIso } : n))
        );
      }
      if (authUserRef.current) {
        dequeueUpsertNote(authUserRef.current.id, noteId, snapshotUpdatedAt);
      }
    }
    return ok;
  };

  // Manual remove embed for note
  const manualRemoveEmbedNote = async (noteId: string): Promise<boolean> => {
    if (embedTimersRef.current[noteId]) {
      clearTimeout(embedTimersRef.current[noteId]);
      delete embedTimersRef.current[noteId];
    }
    dirtyEmbedNoteIdsRef.current.delete(noteId);
    const target = notesRef.current.find((n) => n.id === noteId);
    if (!target) return false;
    if (isSupabaseConfigured()) {
      const ok = await upsertNoteToSupabase({ ...target, embeddedAt: undefined }, null);
      if (ok) {
        notesRef.current = notesRef.current.map((n) =>
          n.id === noteId ? { ...n, embeddedAt: undefined } : n
        );
        setNotes((prev) =>
          prev.map((n) => (n.id === noteId ? { ...n, embeddedAt: undefined } : n))
        );
      }
      return ok;
    }
    return true;
  };

  // Toggle permanent auto-embed & Discover exclusion on a Note
  const toggleExcludeNoteFromEmbed = async (noteId: string): Promise<void> => {
    if (embedTimersRef.current[noteId]) {
      clearTimeout(embedTimersRef.current[noteId]);
      delete embedTimersRef.current[noteId];
    }
    const target = notesRef.current.find((n) => n.id === noteId);
    if (!target) return;

    const nextExcluded = !Boolean(target.excludeFromEmbed);
    const updatedAt = new Date().toISOString();
    const updatedNote: Note = {
      ...target,
      excludeFromEmbed: nextExcluded,
      embeddedAt: nextExcluded ? undefined : target.embeddedAt,
      updatedAt,
    };

    if (nextExcluded) {
      dirtyEmbedNoteIdsRef.current.delete(noteId);
    } else {
      dirtyEmbedNoteIdsRef.current.add(noteId);
    }

    notesRef.current = notesRef.current.map((n) => (n.id === noteId ? updatedNote : n));
    setNotes((prev) => prev.map((n) => (n.id === noteId ? updatedNote : n)));

    const uid = authUserRef.current?.id;
    if (canRemoteSync() && uid) {
      enqueueUpsertNote(uid, noteId, updatedAt, false);
      if (isBrowserOnline()) {
        const ok = await upsertNoteToSupabase(updatedNote, nextExcluded ? null : undefined);
        if (ok && authUserRef.current?.id === uid) {
          dequeueUpsertNote(uid, noteId, updatedAt);
        }
      } else {
        setSyncStatus('offline');
      }
    } else {
      markOfflineDirtyIfLoggedOut();
    }
  };

  // Manual embed single fragment
  const manualEmbedFragment = async (fragmentId: string): Promise<boolean> => {
    if (fragEmbedTimersRef.current[fragmentId]) {
      clearTimeout(fragEmbedTimersRef.current[fragmentId]);
      delete fragEmbedTimersRef.current[fragmentId];
    }
    const target = fragmentsRef.current.find((f) => f.id === fragmentId);
    if (!target) return false;
    dirtyEmbedFragmentIdsRef.current.delete(fragmentId);
    const snapshotVersion = target.updatedAt || target.date;
    const ok = await embedAndSyncFragment(target);
    if (ok) {
      const nowIso = new Date().toISOString();
      const currentAfter = fragmentsRef.current.find((f) => f.id === fragmentId);
      const currentAfterVersion = currentAfter?.updatedAt || currentAfter?.date;
      if (currentAfter && currentAfterVersion === snapshotVersion) {
        fragmentsRef.current = fragmentsRef.current.map((f) =>
          f.id === fragmentId ? { ...f, embeddedAt: nowIso } : f
        );
        setFragments((prev) =>
          prev.map((f) => (f.id === fragmentId ? { ...f, embeddedAt: nowIso } : f))
        );
      }
      if (authUserRef.current) {
        dequeueUpsertFragment(authUserRef.current.id, fragmentId, snapshotVersion);
      }
    }
    return ok;
  };

  // Manual remove embed for fragment
  const manualRemoveEmbedFragment = async (fragmentId: string): Promise<boolean> => {
    if (fragEmbedTimersRef.current[fragmentId]) {
      clearTimeout(fragEmbedTimersRef.current[fragmentId]);
      delete fragEmbedTimersRef.current[fragmentId];
    }
    dirtyEmbedFragmentIdsRef.current.delete(fragmentId);
    const target = fragmentsRef.current.find((f) => f.id === fragmentId);
    if (!target) return false;
    if (isSupabaseConfigured()) {
      const ok = await upsertFragmentToSupabase({ ...target, embeddedAt: undefined }, null);
      if (ok) {
        fragmentsRef.current = fragmentsRef.current.map((f) =>
          f.id === fragmentId ? { ...f, embeddedAt: undefined } : f
        );
        setFragments((prev) =>
          prev.map((f) => (f.id === fragmentId ? { ...f, embeddedAt: undefined } : f))
        );
      }
      return ok;
    }
    return true;
  };

  // Multi-Provider AI Health & Model Routing State
  const [aiHealth, setAiHealth] = useState<AiHealthStatus | null>(null);
  const aiHealthRef = useRef<AiHealthStatus | null>(null);
  const [aiHealthLoading, setAiHealthLoading] = useState<boolean>(false);
  const [aiRouting, setAiRoutingState] = useState<AiRoutingConfig>(() => loadStoredAiRouting());

  const refreshAiHealth = async () => {
    setAiHealthLoading(true);
    try {
      const status = await fetchAiHealthStatus();
      aiHealthRef.current = status;
      setAiHealth(status);
      if (!hasStoredAiRouting()) {
        setAiRoutingState(routingFromHealthStatus(status));
      }
    } catch {
      // Keep previous health snapshot gracefully if offline
    } finally {
      setAiHealthLoading(false);
    }
  };

  useEffect(() => {
    void refreshAiHealth();
  }, []);

  const setAiRouting = (next: AiRoutingConfig) => {
    const saved = saveStoredAiRouting(next);
    setAiRoutingState(saved);
  };

  const resetAiRoutingToDefaults = () => {
    clearStoredAiRouting();
    setAiRoutingState(routingFromHealthStatus(aiHealthRef.current));
  };

  // AI Semantic Search State & Controls
  const [isSemanticSearch, setIsSemanticSearchState] = useState<boolean>(() => {
    return localStorage.getItem('noesis_semantic_search_default') === 'true';
  });

  const [semanticSensitivity, setSemanticSensitivityState] = useState<'broad' | 'standard' | 'strict'>(() => {
    return (localStorage.getItem('noesis_semantic_sensitivity') as any) || 'standard';
  });

  const setIsSemanticSearch = (active: boolean) => {
    setIsSemanticSearchState(active);
    localStorage.setItem('noesis_semantic_search_default', String(active));
  };

  const setSemanticSensitivity = (sensitivity: 'broad' | 'standard' | 'strict') => {
    setSemanticSensitivityState(sensitivity);
    localStorage.setItem('noesis_semantic_sensitivity', sensitivity);
  };

  const semanticThreshold = useMemo(() => {
    switch (semanticSensitivity) {
      case 'broad':
        return 0.35;
      case 'strict':
        return 0.60;
      case 'standard':
      default:
        return 0.45;
    }
  }, [semanticSensitivity]);

  const performSemanticNoteSearch = async (
    query: string
  ): Promise<{ id: string; similarity: number }[] | null> => {
    if (!query.trim() || !isSupabaseConfigured()) return null;
    try {
      const vector = await generateBgeM3Embedding(query);
      if (!vector) return null;
      const results = await searchNotesSemantic(vector, semanticThreshold, 20);
      if (!results) return null;
      return results.map((r) => ({ id: r.item.id, similarity: r.similarity }));
    } catch (err) {
      console.warn('performSemanticNoteSearch error:', err);
      return null;
    }
  };

  const performSemanticFragmentSearch = async (
    query: string
  ): Promise<{ id: string; similarity: number }[] | null> => {
    if (!query.trim() || !isSupabaseConfigured()) return null;
    try {
      const vector = await generateBgeM3Embedding(query);
      if (!vector) return null;
      const results = await searchFragmentsSemantic(vector, semanticThreshold, 25);
      if (!results) return null;
      return results.map((r) => ({ id: r.item.id, similarity: r.similarity }));
    } catch (err) {
      console.warn('performSemanticFragmentSearch error:', err);
      return null;
    }
  };

  const performSemanticGlobalSearch = async (
    query: string
  ): Promise<{
    notes: { id: string; similarity: number }[];
    fragments: { id: string; similarity: number }[];
  } | null> => {
    if (!query.trim() || !isSupabaseConfigured()) return null;
    try {
      const vector = await generateBgeM3Embedding(query);
      if (!vector) return null;
      const [noteResults, fragmentResults] = await Promise.all([
        searchNotesSemantic(vector, semanticThreshold, 15),
        searchFragmentsSemantic(vector, semanticThreshold, 15),
      ]);
      return {
        notes: (noteResults || []).map((r) => ({ id: r.item.id, similarity: r.similarity })),
        fragments: (fragmentResults || []).map((r) => ({ id: r.item.id, similarity: r.similarity })),
      };
    } catch (err) {
      console.warn('performSemanticGlobalSearch error:', err);
      return null;
    }
  };

  // Discover & Synthesis Foundation State (Offline-first + Supabase Sync)
  const [dismissedConnections, setDismissedConnections] = useState<string[]>(() => {
    try {
      const saved = localStorage.getItem('noesis_dismissed_connections');
      return saved ? JSON.parse(saved) : [];
    } catch {
      return [];
    }
  });

  const [approvedConnections, setApprovedConnections] = useState<string[]>(() => {
    try {
      const saved = localStorage.getItem('noesis_approved_connections');
      return saved ? JSON.parse(saved) : [];
    } catch {
      return [];
    }
  });

  const [connectionAnalyses, setConnectionAnalyses] = useState<
    Record<string, ConnectionAnalysis>
  >(() => {
    try {
      const saved = localStorage.getItem('noesis_discover_analyses');
      return saved ? JSON.parse(saved) : {};
    } catch {
      return {};
    }
  });

  const approvedRef = useRef<string[]>(approvedConnections);
  approvedRef.current = approvedConnections;
  const dismissedRef = useRef<string[]>(dismissedConnections);
  dismissedRef.current = dismissedConnections;
  const analysesRef = useRef<Record<string, ConnectionAnalysis>>(connectionAnalyses);
  analysesRef.current = connectionAnalyses;

  useEffect(() => {
    if (!authUser && !offlineBypass && dismissedConnections.length === 0) {
      localStorage.removeItem('noesis_dismissed_connections');
    } else {
      localStorage.setItem('noesis_dismissed_connections', JSON.stringify(dismissedConnections));
    }
  }, [dismissedConnections, authUser, offlineBypass]);

  useEffect(() => {
    if (!authUser && !offlineBypass && approvedConnections.length === 0) {
      localStorage.removeItem('noesis_approved_connections');
    } else {
      localStorage.setItem('noesis_approved_connections', JSON.stringify(approvedConnections));
    }
  }, [approvedConnections, authUser, offlineBypass]);

  useEffect(() => {
    if (!authUser && !offlineBypass && Object.keys(connectionAnalyses).length === 0) {
      localStorage.removeItem('noesis_discover_analyses');
    } else {
      localStorage.setItem('noesis_discover_analyses', JSON.stringify(connectionAnalyses));
    }
  }, [connectionAnalyses, authUser, offlineBypass]);

  const buildCanonicalPair = (itemA: DiscoverSourceItem, itemB: DiscoverSourceItem) => {
    const first = itemA.id < itemB.id ? itemA : itemB;
    const second = itemA.id < itemB.id ? itemB : itemA;
    return {
      pairKey: makePairKey(itemA.id, itemB.id),
      first,
      second,
    };
  };

  const dismissConnection = (itemA: DiscoverSourceItem, itemB: DiscoverSourceItem) => {
    const { pairKey, first, second } = buildCanonicalPair(itemA, itemB);
    const now = new Date().toISOString();
    setDismissedConnections((prev) => (prev.includes(pairKey) ? prev : [...prev, pairKey]));
    setApprovedConnections((prev) => prev.filter((k) => k !== pairKey));

    if (canRemoteSync() && authUserRef.current) {
      const uid = authUserRef.current.id;
      enqueueUpsertConnection(uid, pairKey, now);
      if (isBrowserOnline()) {
        upsertDiscoverConnectionToSupabase({
          pairKey,
          itemAId: first.id,
          itemAKind: first.kind,
          itemBId: second.id,
          itemBKind: second.kind,
          status: 'dismissed',
          analysis: connectionAnalyses[pairKey],
          updatedAt: now,
        })
          .then((ok) => {
            if (ok && authUserRef.current?.id === uid) {
              dequeueUpsertConnection(uid, pairKey, now);
            }
          })
          .catch(console.warn);
      }
    } else {
      markOfflineDirtyIfLoggedOut();
    }
  };

  const resetDismissedConnections = () => {
    setDismissedConnections([]);
    if (canRemoteSync()) {
      restoreDismissedDiscoverConnectionsInSupabase().catch(console.warn);
    }
  };

  const approveConnection = (itemA: DiscoverSourceItem, itemB: DiscoverSourceItem) => {
    const { pairKey, first, second } = buildCanonicalPair(itemA, itemB);
    const now = new Date().toISOString();
    setApprovedConnections((prev) => (prev.includes(pairKey) ? prev : [...prev, pairKey]));
    setDismissedConnections((prev) => prev.filter((k) => k !== pairKey));

    if (itemA.kind === 'note' && itemB.kind === 'note') {
      linkRelatedNote(itemA.id, itemB.id);
    }

    if (canRemoteSync() && authUserRef.current) {
      const uid = authUserRef.current.id;
      enqueueUpsertConnection(uid, pairKey, now);
      if (isBrowserOnline()) {
        upsertDiscoverConnectionToSupabase({
          pairKey,
          itemAId: first.id,
          itemAKind: first.kind,
          itemBId: second.id,
          itemBKind: second.kind,
          status: 'approved',
          analysis: connectionAnalyses[pairKey],
          updatedAt: now,
        })
          .then((ok) => {
            if (ok && authUserRef.current?.id === uid) {
              dequeueUpsertConnection(uid, pairKey, now);
            }
          })
          .catch(console.warn);
      }
    } else {
      markOfflineDirtyIfLoggedOut();
    }
  };

  const saveConnectionAnalysis = (
    itemA: DiscoverSourceItem,
    itemB: DiscoverSourceItem,
    analysis: ConnectionAnalysis
  ) => {
    const { pairKey, first, second } = buildCanonicalPair(itemA, itemB);
    const now = new Date().toISOString();
    setConnectionAnalyses((prev) => ({
      ...prev,
      [pairKey]: analysis,
    }));

    if (canRemoteSync() && authUserRef.current) {
      const uid = authUserRef.current.id;
      enqueueUpsertConnection(uid, pairKey, now);
      if (isBrowserOnline()) {
        const currentStatus = approvedConnections.includes(pairKey)
          ? 'approved'
          : dismissedConnections.includes(pairKey)
          ? 'dismissed'
          : 'pending';

        upsertDiscoverConnectionToSupabase({
          pairKey,
          itemAId: first.id,
          itemAKind: first.kind,
          itemBId: second.id,
          itemBKind: second.kind,
          status: currentStatus,
          analysis,
          updatedAt: now,
        })
          .then((ok) => {
            if (ok && authUserRef.current?.id === uid) {
              dequeueUpsertConnection(uid, pairKey, now);
            }
          })
          .catch(console.warn);
      }
    } else {
      markOfflineDirtyIfLoggedOut();
    }
  };

  const unlinkDiscoverConnection = (idA: string, idB: string) => {
    const pairKey = makePairKey(idA, idB);
    setApprovedConnections((prev) => prev.filter((k) => k !== pairKey));
    if (canRemoteSync() && authUserRef.current) {
      const uid = authUserRef.current.id;
      enqueueDeleteConnection(uid, pairKey);
      if (isBrowserOnline()) {
        unlinkDiscoverConnectionInSupabase(pairKey)
          .then((ok) => {
            if (ok && authUserRef.current?.id === uid) {
              dequeueDeleteConnection(uid, pairKey);
            }
          })
          .catch(console.warn);
      }
    } else {
      markOfflineDirtyIfLoggedOut();
    }
  };

  const promoteFragmentToNote = async (
    fragmentId: string
  ): Promise<{ ok: boolean; noteId?: string; error?: string }> => {
    const frag = fragmentsRef.current.find((f) => f.id === fragmentId);
    if (!frag) {
      return { ok: false, error: 'Fragment tidak ditemukan.' };
    }

    if (canRemoteSync() && !isBrowserOnline()) {
      return {
        ok: false,
        error:
          'Koneksi internet terputus. Naikkan pangkat Fragment ke Note saat online agar salinan, relasi, dan embedding di Supabase tetap aman.',
      };
    }

    const pairMatchesFragment = (pairKey: string) => {
      const parts = pairKey.split('::');
      return parts.length === 2 && (parts[0] === frag.id || parts[1] === frag.id);
    };

    // 1. Collect all approved relations (Notes -> relatedNoteIds, Fragments -> discover_connections)
    const connectedIds = new Set<string>();
    for (const pairKey of approvedConnections) {
      const parts = pairKey.split('::');
      if (parts.length !== 2) continue;
      if (parts[0] === frag.id) connectedIds.add(parts[1]);
      else if (parts[1] === frag.id) connectedIds.add(parts[0]);
    }

    const connectedNotes = notes.filter((n) => !n.archived && connectedIds.has(n.id));
    const connectedNoteIds = connectedNotes.map((n) => n.id);
    const connectedFragments = fragments.filter(
      (f) => f.id !== frag.id && connectedIds.has(f.id)
    );

    // 2. Convert plain text Fragment content into clean Tiptap HTML paragraphs
    const escapeHtml = (str: string) =>
      str
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;');

    const paragraphs = (frag.content || '')
      .split(/\n{2,}/)
      .map((p) => p.trim())
      .filter(Boolean)
      .map((p) => `<p>${escapeHtml(p).replace(/\n/g, '<br>')}</p>`)
      .join('');

    const htmlContent = paragraphs || '<p></p>';
    const plainText = cleanTextForEmbedding(htmlContent);
    const newId = `note-${Date.now()}`;
    const now = new Date().toISOString();

    let copiedEmbedding: number[] | undefined;
    let resolvedEmbeddedAt: string | undefined;

    // 3. Commit-First in Supabase (if authenticated & configured) before touching local state or deleting old Fragment
    if (canRemoteSync()) {
      if (frag.embeddedAt) {
        const embedRes = await fetchFragmentEmbeddingById(frag.id);
        if (!embedRes.ok) {
          return {
            ok: false,
            error:
              'Gagal mengambil vector embedding dari Supabase. Fragment asli tetap aman dan tidak dihapus.',
          };
        }
        if (embedRes.embedding) {
          copiedEmbedding = embedRes.embedding;
          resolvedEmbeddedAt = embedRes.embeddedAt || frag.embeddedAt || now;
        }
      }
    }

    const newNote: Note = {
      id: newId,
      title: frag.title || 'Untitled Note',
      content: htmlContent,
      excerpt: plainText.slice(0, 180),
      type: frag.type || 'thought',
      tags: frag.tags && frag.tags.length > 0 ? [...frag.tags] : [],
      source: frag.source || undefined,
      favorite: Boolean(frag.starred),
      archived: false,
      relatedNoteIds: connectedNoteIds,
      createdAt: now,
      updatedAt: now,
      embeddedAt: resolvedEmbeddedAt,
    };

    const migratedFragmentConnections: {
      linkedFrag: Fragment;
      newPairKey: string;
      analysis?: ConnectionAnalysis;
    }[] = connectedFragments.map((linkedFrag) => {
      const oldPairKey = makePairKey(frag.id, linkedFrag.id);
      const newPairKey = makePairKey(newNote.id, linkedFrag.id);
      return {
        linkedFrag,
        newPairKey,
        analysis: connectionAnalyses[oldPairKey],
      };
    });

    if (canRemoteSync()) {
      // Cancel any pending auto-embed timer on the fragment so it won't race
      if (fragEmbedTimersRef.current[frag.id]) {
        clearTimeout(fragEmbedTimersRef.current[frag.id]);
        delete fragEmbedTimersRef.current[frag.id];
      }

      // Step 3a: Insert new Note (with copied embedding vector if present)
      const noteInserted = await upsertNoteToSupabase(newNote, copiedEmbedding);
      if (!noteInserted) {
        return {
          ok: false,
          error:
            'Gagal menyalin data Note ke Supabase. Fragment asli tetap aman dan tidak dihapus.',
        };
      }

      // Step 3b: Link relatedNoteIds bidirectionally on connected Notes in Supabase
      for (const linkedNote of connectedNotes) {
        if (!linkedNote.relatedNoteIds.includes(newNote.id)) {
          const updatedLinkedNote: Note = {
            ...linkedNote,
            relatedNoteIds: [...linkedNote.relatedNoteIds, newNote.id],
            updatedAt: now,
          };
          const linkedOk = await upsertNoteToSupabase(updatedLinkedNote);
          if (!linkedOk) {
            return {
              ok: false,
              error:
                'Note baru berhasil dibuat, namun gagal menyalin relasi Note terkait di Supabase. Fragment lama dipertahankan agar aman.',
            };
          }
        }
      }

      // Step 3c: Migrate connected Fragment links in discover_connections to new Note ID
      const newNoteItem = noteToDiscoverItem(newNote);
      for (const { linkedFrag, newPairKey, analysis } of migratedFragmentConnections) {
        const fragItem = fragmentToDiscoverItem(linkedFrag);
        const first = newNoteItem.id < fragItem.id ? newNoteItem : fragItem;
        const second = newNoteItem.id < fragItem.id ? fragItem : newNoteItem;

        const connOk = await upsertDiscoverConnectionToSupabase({
          pairKey: newPairKey,
          itemAId: first.id,
          itemAKind: first.kind,
          itemBId: second.id,
          itemBKind: second.kind,
          status: 'approved',
          analysis,
          updatedAt: now,
        });

        if (!connOk) {
          return {
            ok: false,
            error:
              'Note baru berhasil dibuat, namun gagal memindahkan koneksi Fragment di Supabase. Fragment lama dipertahankan agar aman.',
          };
        }
      }

      // Step 3d: Delete-Last — only now remove old discover_connections rows and old Fragment row
      await deleteDiscoverConnectionsForItem(frag.id);
      const fragDeleted = await deleteFragmentFromSupabase(frag.id);
      if (!fragDeleted) {
        return {
          ok: false,
          error:
            'Note & seluruh relasi berhasil disalin ke Library, namun gagal menghapus Fragment lama dari Supabase.',
        };
      }
    } else {
      markOfflineDirtyIfLoggedOut();
    }

    // 4. All remote steps succeeded (or running offline): update React state atomically
    setNotes((prev) => {
      const updatedExisting = prev.map((n) => {
        if (connectedNoteIds.includes(n.id) && !n.relatedNoteIds.includes(newId)) {
          return { ...n, relatedNoteIds: [...n.relatedNoteIds, newId], updatedAt: now };
        }
        return n;
      });
      return [newNote, ...updatedExisting];
    });

    setApprovedConnections((prev) => {
      const cleaned = prev.filter((k) => !pairMatchesFragment(k));
      const added = migratedFragmentConnections.map((m) => m.newPairKey);
      return Array.from(new Set([...cleaned, ...added]));
    });

    setDismissedConnections((prev) => prev.filter((k) => !pairMatchesFragment(k)));

    setConnectionAnalyses((prev) => {
      const next: Record<string, ConnectionAnalysis> = {};
      for (const [k, v] of Object.entries(prev)) {
        if (!pairMatchesFragment(k)) {
          next[k] = v;
        }
      }
      for (const { newPairKey, analysis } of migratedFragmentConnections) {
        if (analysis) {
          next[newPairKey] = analysis;
        }
      }
      return next;
    });

    const nextFragments = fragmentsRef.current.filter((f) => f.id !== frag.id);
    fragmentsRef.current = nextFragments;
    setFragments(nextFragments);
    notesRef.current = [newNote, ...notesRef.current];

    // Replace FragmentDrawer (and any confirmation overlay) in history with the promoted Note Editor
    dismissTopOverlaysSync();
    let baseCursor = historyCursorRef.current;
    while (baseCursor > 0 && historyStackRef.current[baseCursor]?.fragmentDrawerOpen) {
      baseCursor -= 1;
    }
    const targetIdx = baseCursor + 1;
    const promotedEntry: NoesisHistoryEntry = {
      __noesis: true,
      idx: targetIdx,
      view: 'editor',
      noteId: newId,
      projectId: null,
      fragmentDrawerOpen: false,
      fragmentId: null,
      overlayId: null,
    };

    const delta = historyCursorRef.current - targetIdx;
    historyStackRef.current = [...historyStackRef.current.slice(0, targetIdx), promotedEntry];
    historyCursorRef.current = targetIdx;
    applyEntryToReactState(promotedEntry);

    if (delta > 0) {
      expectedPopIdxRef.current = targetIdx;
      pendingNavAfterGoRef.current = () => {
        window.history.replaceState(promotedEntry, '');
      };
      window.history.go(-delta);
    } else if (delta === 0) {
      window.history.replaceState(promotedEntry, '');
    } else {
      window.history.pushState(promotedEntry, '');
    }

    return { ok: true, noteId: newId };
  };

  const performUnifiedSemanticSearch = async (
    query: string,
    customThreshold?: number
  ): Promise<DiscoverSourceItem[]> => {
    const trimmed = query.trim();
    if (!trimmed) return [];

    const threshold = customThreshold ?? Math.min(semanticThreshold, 0.38);

    // Try vector semantic search across both Notes & Fragments if Supabase is connected
    if (isSupabaseConfigured()) {
      try {
        const vector = await generateBgeM3Embedding(trimmed);
        if (vector) {
          const [noteResults, fragmentResults] = await Promise.all([
            searchNotesSemantic(vector, threshold, 15),
            searchFragmentsSemantic(vector, threshold, 15),
          ]);

          const merged: DiscoverSourceItem[] = [];
          const activeNoteIds = new Set(
            notes.filter((n) => !n.archived && !n.excludeFromEmbed).map((n) => n.id)
          );

          if (noteResults) {
            for (const r of noteResults) {
              if (activeNoteIds.has(r.item.id) || notes.length === 0) {
                merged.push(noteToDiscoverItem(r.item, r.similarity));
              }
            }
          }

          if (fragmentResults) {
            for (const r of fragmentResults) {
              merged.push(fragmentToDiscoverItem(r.item, r.similarity));
            }
          }

          if (merged.length > 0) {
            merged.sort((a, b) => (b.similarity || 0) - (a.similarity || 0));
            return merged;
          }
        }
      } catch (err) {
        console.warn('performUnifiedSemanticSearch vector fallback:', err);
      }
    }

    // Local keyword/tag fallback (for offline or unembedded notes/fragments)
    const terms = trimmed.toLowerCase().split(/\s+/).filter((t) => t.length >= 2);
    const localItems: DiscoverSourceItem[] = [
      ...notes.filter((n) => !n.archived && !n.excludeFromEmbed).map((n) => noteToDiscoverItem(n)),
      ...fragments.map((f) => fragmentToDiscoverItem(f)),
    ];

    const scored = localItems
      .map((item) => {
        const haystack = `${item.title} ${cleanTextForEmbedding(item.content)} ${(item.tags || []).join(' ')}`.toLowerCase();
        let hits = 0;
        for (const term of terms) {
          if (haystack.includes(term)) hits++;
        }
        const score = terms.length > 0 ? hits / terms.length : 0;
        return { ...item, similarity: score };
      })
      .filter((item) => (item.similarity || 0) > 0)
      .sort((a, b) => (b.similarity || 0) - (a.similarity || 0));

    return scored.slice(0, 20);
  };

  const saveSynthesizedNote = ({
    title,
    htmlContent,
    tags,
    sourceItems,
  }: {
    title: string;
    htmlContent: string;
    tags: string[];
    sourceItems: DiscoverSourceItem[];
  }): string => {
    const newId = `note-${Date.now()}`;
    const noteIds = Array.from(
      new Set(sourceItems.filter((item) => item.kind === 'note').map((item) => item.id))
    );
    const fragmentItems = sourceItems.filter((item) => item.kind === 'fragment');

    const cleanedBodyHtml = stripSynthesisSourcesFooter(htmlContent) || htmlContent;
    const sourceListHtml = sourceItems
      .map(
        (item) =>
          `<li>[${item.kind === 'fragment' ? 'Fragment' : 'Catatan'}] ${item.title || 'Tanpa Judul'}</li>`
      )
      .join('');

    const finalHtml = `${cleanedBodyHtml}<hr><p><strong>Sumber Pengetahuan (${sourceItems.length}):</strong></p><ul>${sourceListHtml}</ul>`;
    const plainText = cleanTextForEmbedding(finalHtml);
    const excerpt = plainText.slice(0, 180);
    const now = new Date().toISOString();

    const cleanTags = Array.from(
      new Set(['synthesis', ...tags.map((t) => t.trim().toLowerCase().replace(/^#/, '')).filter(Boolean)])
    );

    const sourceLabel = `Disintesis dari ${noteIds.length} catatan${fragmentItems.length > 0 ? ` & ${fragmentItems.length} fragments` : ''}`;

    const newNote: Note = {
      id: newId,
      title: title.trim() || 'Dokumen Sintesis',
      content: finalHtml,
      excerpt,
      type: 'synthesis',
      tags: cleanTags,
      source: sourceLabel,
      favorite: false,
      archived: false,
      relatedNoteIds: noteIds,
      createdAt: now,
      updatedAt: now,
    };

    // Save synthesized document to Library & link bidirectionally without modifying source contents
    const uid = authUserRef.current?.id;
    setNotes((prev) => {
      const updatedExisting = prev.map((n) => {
        if (noteIds.includes(n.id) && !n.relatedNoteIds.includes(newId)) {
          const linked = { ...n, relatedNoteIds: [...n.relatedNoteIds, newId], updatedAt: now };
          if (canRemoteSync() && uid) {
            enqueueUpsertNote(uid, linked.id, now, false);
            if (isBrowserOnline()) {
              upsertNoteToSupabase(linked)
                .then((ok) => {
                  if (ok && authUserRef.current?.id === uid) {
                    dequeueUpsertNote(uid, linked.id, now);
                  }
                })
                .catch(console.warn);
            }
          }
          return linked;
        }
        return n;
      });
      return [newNote, ...updatedExisting];
    });

    // Record fragment provenance in approvedConnections / discover_connections
    if (fragmentItems.length > 0) {
      const newNoteItem = noteToDiscoverItem(newNote);
      const addedPairKeys: string[] = [];
      for (const fragItem of fragmentItems) {
        const { pairKey, first, second } = buildCanonicalPair(newNoteItem, fragItem);
        addedPairKeys.push(pairKey);
        if (canRemoteSync() && uid) {
          enqueueUpsertConnection(uid, pairKey, now);
          if (isBrowserOnline()) {
            upsertDiscoverConnectionToSupabase({
              pairKey,
              itemAId: first.id,
              itemAKind: first.kind,
              itemBId: second.id,
              itemBKind: second.kind,
              status: 'approved',
              analysis: connectionAnalyses[pairKey],
              updatedAt: now,
            })
              .then((ok) => {
                if (ok && authUserRef.current?.id === uid) {
                  dequeueUpsertConnection(uid, pairKey, now);
                }
              })
              .catch(console.warn);
          }
        }
      }
      if (addedPairKeys.length > 0) {
        setApprovedConnections((prev) => Array.from(new Set([...prev, ...addedPairKeys])));
      }
    }

    if (canRemoteSync() && uid) {
      enqueueUpsertNote(uid, newNote.id, now, true);
      if (isBrowserOnline()) {
        syncNoteWithFallback(newNote)
          .then((ok) => {
            if (ok && authUserRef.current?.id === uid) {
              dequeueUpsertNote(uid, newNote.id, now);
            }
          })
          .catch(console.warn);
      } else {
        setSyncStatus('offline');
      }
    } else {
      markOfflineDirtyIfLoggedOut();
    }

    return newId;
  };

  const updateSynthesizedNote = ({
    targetNoteId,
    title,
    htmlContent,
    tags,
    newSourceItems,
    allResolvedSourceItems,
  }: {
    targetNoteId: string;
    title: string;
    htmlContent: string;
    tags: string[];
    newSourceItems: DiscoverSourceItem[];
    allResolvedSourceItems: DiscoverSourceItem[];
  }): boolean => {
    const existingTarget = notes.find((n) => n.id === targetNoteId);
    if (!existingTarget) return false;

    // Deduplicate all sources (existing + new)
    const uniqueSourcesMap = new Map<string, DiscoverSourceItem>();
    for (const item of allResolvedSourceItems) {
      if (item.id !== targetNoteId && !uniqueSourcesMap.has(item.id)) {
        uniqueSourcesMap.set(item.id, item);
      }
    }
    for (const item of newSourceItems) {
      if (item.id !== targetNoteId && !uniqueSourcesMap.has(item.id)) {
        uniqueSourcesMap.set(item.id, item);
      }
    }
    const mergedSources = Array.from(uniqueSourcesMap.values());

    const mergedNoteIds = Array.from(
      new Set([
        ...(existingTarget.relatedNoteIds || []),
        ...mergedSources.filter((item) => item.kind === 'note').map((item) => item.id),
      ])
    ).filter((id) => id !== targetNoteId);

    const newNoteIdsToLink = Array.from(
      new Set(newSourceItems.filter((item) => item.kind === 'note').map((item) => item.id))
    ).filter((id) => id !== targetNoteId);

    const newFragmentItems = newSourceItems.filter((item) => item.kind === 'fragment');
    const totalFragmentCount = mergedSources.filter((item) => item.kind === 'fragment').length;

    const cleanedBodyHtml = stripSynthesisSourcesFooter(htmlContent) || htmlContent;
    const sourceListHtml = mergedSources
      .map(
        (item) =>
          `<li>[${item.kind === 'fragment' ? 'Fragment' : 'Catatan'}] ${item.title || 'Tanpa Judul'}</li>`
      )
      .join('');

    const finalHtml =
      mergedSources.length > 0
        ? `${cleanedBodyHtml}<hr><p><strong>Sumber Pengetahuan (${mergedSources.length}):</strong></p><ul>${sourceListHtml}</ul>`
        : cleanedBodyHtml;

    const plainText = cleanTextForEmbedding(finalHtml);
    const excerpt = plainText.slice(0, 180);
    const now = new Date().toISOString();

    const cleanTags = Array.from(
      new Set([
        'synthesis',
        ...tags.map((t) => t.trim().toLowerCase().replace(/^#/, '')).filter(Boolean),
      ])
    );

    const sourceLabel = `Disintesis dari ${mergedNoteIds.length} catatan${
      totalFragmentCount > 0 ? ` & ${totalFragmentCount} fragments` : ''
    }`;

    const updatedSynthNote: Note = {
      ...existingTarget,
      title: title.trim() || existingTarget.title || 'Dokumen Sintesis',
      content: finalHtml,
      excerpt,
      type: 'synthesis',
      tags: cleanTags,
      source: sourceLabel,
      relatedNoteIds: mergedNoteIds,
      updatedAt: now,
    };

    const uid = authUserRef.current?.id;
    setNotes((prev) =>
      prev.map((n) => {
        if (n.id === targetNoteId) {
          return updatedSynthNote;
        }
        if (newNoteIdsToLink.includes(n.id) && !n.relatedNoteIds.includes(targetNoteId)) {
          const linked: Note = {
            ...n,
            relatedNoteIds: [...n.relatedNoteIds, targetNoteId],
            updatedAt: now,
          };
          if (canRemoteSync() && uid) {
            enqueueUpsertNote(uid, linked.id, now, false);
            if (isBrowserOnline()) {
              upsertNoteToSupabase(linked)
                .then((ok) => {
                  if (ok && authUserRef.current?.id === uid) {
                    dequeueUpsertNote(uid, linked.id, now);
                  }
                })
                .catch(console.warn);
            }
          }
          return linked;
        }
        return n;
      })
    );

    // Record newly added fragment links in approvedConnections / discover_connections
    if (newFragmentItems.length > 0) {
      const synthItem = noteToDiscoverItem(updatedSynthNote);
      const addedPairKeys: string[] = [];
      for (const fragItem of newFragmentItems) {
        const { pairKey, first, second } = buildCanonicalPair(synthItem, fragItem);
        addedPairKeys.push(pairKey);
        if (canRemoteSync() && uid) {
          enqueueUpsertConnection(uid, pairKey, now);
          if (isBrowserOnline()) {
            upsertDiscoverConnectionToSupabase({
              pairKey,
              itemAId: first.id,
              itemAKind: first.kind,
              itemBId: second.id,
              itemBKind: second.kind,
              status: 'approved',
              analysis: connectionAnalyses[pairKey],
              updatedAt: now,
            })
              .then((ok) => {
                if (ok && authUserRef.current?.id === uid) {
                  dequeueUpsertConnection(uid, pairKey, now);
                }
              })
              .catch(console.warn);
          }
        }
      }
      if (addedPairKeys.length > 0) {
        setApprovedConnections((prev) => Array.from(new Set([...prev, ...addedPairKeys])));
      }
    }

    if (canRemoteSync() && uid) {
      enqueueUpsertNote(uid, updatedSynthNote.id, now, false);
      if (isBrowserOnline()) {
        syncNoteWithFallback(updatedSynthNote)
          .then((ok) => {
            if (ok && authUserRef.current?.id === uid) {
              dequeueUpsertNote(uid, updatedSynthNote.id, now);
            }
          })
          .catch(console.warn);
      } else {
        setSyncStatus('offline');
      }
    } else {
      markOfflineDirtyIfLoggedOut();
    }

    return true;
  };

  return (
    <NoesisContext.Provider
      value={{
        theme,
        setTheme,
        activeView,
        setActiveView,
        selectTab,
        activeStreamFilter,
        setActiveStreamFilter,
        activeNotebookId,
        setActiveNotebookId,
        activeNoteId,
        setActiveNoteId,
        navigateBack,
        backTargetLabel,
        openNoteFromFragment,
        exitDeletedNote,
        exitDeletedFragment,
        registerOverlay,
        unregisterOverlay,
        discoverTab,
        setDiscoverTab,
        libraryViewPrefs,
        setLibraryViewPrefs,
        fragmentsViewPrefs,
        setFragmentsViewPrefs,
        searchQuery,
        setSearchQuery,
        selectedTag,
        setSelectedTag,
        isSidebarCollapsed,
        toggleSidebar,
        isMobileDrawerOpen,
        setIsMobileDrawerOpen,
        isQuickCaptureOpen,
        setIsQuickCaptureOpen,
        isQuickJumpOpen,
        openQuickJump,
        closeQuickJump,
        activeFragmentId,
        setActiveFragmentId,
        isFragmentDrawerOpen,
        openFragmentDrawer,
        closeFragmentDrawer,
        notes,
        activeNote,
        createNote,
        createNoteFromCopilot,
        updateNote,
        flushNoteSave,
        flushNoteOnExit,
        deleteNote,
        discardNoteIfEmpty,
        toggleFavoriteNote,
        toggleArchiveNote,
        linkRelatedNote,
        unlinkRelatedNote,
        fragments,
        relics: fragments,
        createFragment,
        updateFragment,
        flushFragmentSave,
        flushFragmentOnExit,
        deleteFragment,
        toggleStarFragment,
        createRelic,
        deleteRelic,
        toggleStarRelic,
        projects,
        activeProjectId,
        setActiveProjectId,
        openProject,
        closeProject,
        exitDeletedProject,
        projectsTableMissing,
        createProject,
        updateProject,
        deleteProject,
        flushProjectSave,
        addProjectSection,
        updateProjectSection,
        deleteProjectSection,
        moveProjectSection,
        toggleProjectSectionStatus,
        convertMilestonesToSections,
        saveProjectMasterCopyToLibrary,
        toggleProjectMilestone,
        addProjectMilestone,
        updateProjectMilestone,
        deleteProjectMilestone,
        linkItemToProject,
        unlinkItemFromProject,
        authUser,
        authLoading,
        offlineBypass,
        enterOfflineMode,
        exitOfflineMode,
        safetyModalAction,
        closeSafetyModal,
        confirmSafetyAction,
        requestSignOut,
        requestWipeLocalExit,
        requestResetWorkspace,
        signIn,
        signUp,
        signOut,
        updatePassword,
        isSupabaseConnected,
        isCloudflareConnected,
        syncStatus,
        autoSyncNotice,
        syncAllToSupabase,
        manualEmbedNote,
        manualRemoveEmbedNote,
        toggleExcludeNoteFromEmbed,
        manualEmbedFragment,
        manualRemoveEmbedFragment,
        aiHealth,
        aiHealthLoading,
        refreshAiHealth,
        aiRouting,
        setAiRouting,
        resetAiRoutingToDefaults,
        isSemanticSearch,
        setIsSemanticSearch,
        semanticSensitivity,
        setSemanticSensitivity,
        semanticThreshold,
        performSemanticNoteSearch,
        performSemanticFragmentSearch,
        performSemanticGlobalSearch,
        dismissedConnections,
        approvedConnections,
        connectionAnalyses,
        dismissConnection,
        approveConnection,
        saveConnectionAnalysis,
        unlinkDiscoverConnection,
        promoteFragmentToNote,
        resetDismissedConnections,
        performUnifiedSemanticSearch,
        synthesisTargetNoteId,
        startUpdateSynthesis,
        clearSynthesisTarget,
        pendingSynthesisSeed,
        sendToDiscoverSynthesis,
        clearPendingSynthesisSeed,
        saveSynthesizedNote,
        updateSynthesizedNote,
      }}
    >
      {children}
    </NoesisContext.Provider>
  );
};

export const useNoesis = () => {
  const context = useContext(NoesisContext);
  if (!context) {
    throw new Error('useNoesis must be used within a NoesisProvider');
  }
  return context;
};
