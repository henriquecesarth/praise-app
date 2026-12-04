import React, { useState, useEffect, useRef } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { api, isMinistryAudioLoopbackApi } from './api';
import { bootstrapAuth } from './auth-bootstrap';
import { MINISTRY_AUDIO_LIBRARY_PATH, MINISTRY_AUDIO_LIBRARY_SECTION, MODULE_PATHS, parseAppRoute, pathForFolder, pathForSchedule, pathForSong, shouldBootstrapSession, type MainModuleType } from './routing';
import type { MinistryAudioRecord } from './audio/ministry-audio-contract';
import { Song, Artist, Folder, Classification, RepertoireCounts, SongFilters, Group, GroupRole, MinistrySubscriptionSummary } from './types';
import { SongCard } from './components/SongCard';
import './styles/repertoire.css';
import { FolderCard } from './components/FolderCard';
import { ArtistCard } from './components/ArtistCard';
import { FilterPopover } from './components/FilterPopover';
import { SongDetail, type ScheduleSequenceContext } from './components/SongDetail';
import { SongFormModal } from './components/SongFormModal';
import { FolderDetail } from './components/FolderDetail';
import { RoutedSmartChords } from './components/smart-chords/RoutedSmartChords';
import { preferenceWriter } from './utils/preferenceWriter';
import { JoinGroupModal } from './components/JoinGroupModal';
import { InviteCodeModal } from './components/InviteCodeModal';
import { CreateGroupModal } from './components/CreateGroupModal';
import { LoginPage } from './components/LoginPage';
import { DashboardView } from './components/DashboardView';
import { SchedulesView } from './components/SchedulesView';
import { ScheduleDetailView } from './components/ScheduleDetailView';
import { CreateScheduleModal, ScheduleItem } from './components/CreateScheduleModal';
import { MinistryView } from './components/MinistryView';
import { VocalExercisePlayer } from './components/VocalExercisePlayer';
import { RehearsalPackageLibraryView } from './components/RehearsalPackageLibraryView';
import { GlobalRehearsalAudioMiniPlayer } from './components/GlobalRehearsalAudioMiniPlayer';
import {
  getDefaultRehearsalPackageLibraryManager,
  invalidateActiveRehearsalLibrarySession,
} from './audio/rehearsal-package-library';
import {
  getDefaultGlobalRehearsalAudioSessionController,
  type LoadedRehearsalMediaIdentity,
} from './audio/song-version-audio-binding';
import { WhatsAppCallbackPage } from './components/WhatsAppCallbackPage';
import { PrivacyPolicyView } from './components/PrivacyPolicyView';
import { LicensesView } from './components/LicensesView';
import { AccountDeletionView } from './components/AccountDeletionView';
import { RestrictedBanner } from './components/RestrictedBanner';
import { BottomNav } from './components/BottomNav';
import { InstallPWAPrompt } from './components/InstallPWAPrompt';
import { Header } from './components/Header';
import { MobileAccountMenu } from './components/MobileAccountMenu';
import { ConfirmDialog } from './components/ui/ConfirmDialog';
import { useRepertoireDialog } from './components/useRepertoireDialog';
import { louvaioTheme } from './theme/louvaioTheme';
import { useThemePreference } from './theme/themePreference';
import { Search, SlidersHorizontal, Plus, CheckCircle, XCircle, Menu, Music, HardDrive, Edit3, KeyRound, UserPlus, LogOut, Building2, Home, Calendar as CalendarIcon, Sun, Moon } from 'lucide-react';

const MinistryAudioLibraryView = import.meta.env.VITE_MINISTRY_AUDIO_EMULATOR === '1' &&
  (import.meta.env.DEV || import.meta.env.MODE === 'test')
  ? React.lazy(() => import('./components/MinistryAudioLibraryView'))
  : null;
const SongMultitrack = import.meta.env.VITE_MINISTRY_AUDIO_EMULATOR === '1' &&
  (import.meta.env.DEV || import.meta.env.MODE === 'test')
  ? React.lazy(() => import('./components/SongMultitrack'))
  : null;

interface Toast {
  id: string;
  message: string;
  type: 'success' | 'error';
}

interface UserState {
  id: string;
  email: string;
  name: string;
  preferences?: {
    chordFontFamily?: string;
  };
}

export default function App() {
  const location = useLocation();
  const navigate = useNavigate();
  const routeState = parseAppRoute(location.pathname, location.search);
  const mainModule = routeState.module;
  const ministryAudioEnabled = MinistryAudioLibraryView !== null && isMinistryAudioLoopbackApi();
  const ministryAudioRoute = mainModule === 'ministry' && routeState.ministrySection === MINISTRY_AUDIO_LIBRARY_SECTION;
  const routeRedirect = ministryAudioRoute && !ministryAudioEnabled ? MODULE_PATHS.ministry : routeState.redirectTo;

  // Set when the library is opened from a song's "Ensaiar com multitrack"; it travels with the history entry.
  const audioFromSong = (location.state as { audioFromSong?: { ministryId: string; recording: MinistryAudioRecord } } | null)?.audioFromSong;
  const rehearsalManager = React.useMemo(() => getDefaultRehearsalPackageLibraryManager(), []);
  const rehearsalSession = React.useMemo(() => getDefaultGlobalRehearsalAudioSessionController(), []);

  useEffect(() => {
    return rehearsalSession.attachToLibraryManager(rehearsalManager);
  }, [rehearsalManager, rehearsalSession]);

  // Theme state (dark vs light)
  const { darkMode, toggleDarkMode } = useThemePreference();

  useEffect(() => {
    if (darkMode) {
      document.documentElement.classList.add('dark');
    } else {
      document.documentElement.classList.remove('dark');
    }
    const themeColor = document.querySelector<HTMLMetaElement>('#praise-theme-color');
    if (themeColor) themeColor.content = darkMode ? '#121C17' : '#F5EFE6';
  }, [darkMode]);

  // User Auth State
  const [currentUser, setCurrentUser] = useState<UserState | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [showLoginForDeletion, setShowLoginForDeletion] = useState(false);

  // Synchronize authoritative user font preference across App, SmartChordsWorkspace, and SongDetail
  useEffect(() => {
    const handleFontChange = (e: any) => {
      const newFont = e?.detail?.font;
      const eventUserId = e?.detail?.userId;
      if (newFont) {
        setCurrentUser((prev) => {
          if (!prev) return prev;
          if (eventUserId && prev.id !== eventUserId) return prev;
          if (prev.preferences?.chordFontFamily === newFont) return prev;
          return {
            ...prev,
            preferences: {
              ...prev.preferences,
              chordFontFamily: newFont,
            },
          };
        });
      }
    };
    window.addEventListener('louvaio_chord_font_changed', handleFontChange);
    return () => {
      window.removeEventListener('louvaio_chord_font_changed', handleFontChange);
    };
  }, []);

  // Groups & Role States
  const [groups, setGroups] = useState<Group[]>([]);
  const [activeGroup, setActiveGroup] = useState<Group | null>(null);
  const [subscriptionSummary, setSubscriptionSummary] = useState<MinistrySubscriptionSummary | null>(null);
  const [showJoinModal, setShowJoinModal] = useState(false);
  const [showInviteModal, setShowInviteModal] = useState(false);
  const [showCreateGroupModal, setShowCreateGroupModal] = useState(false);

  // Navigation & Detail States
  const [schedules, setSchedules] = useState<ScheduleItem[]>([]);
  const [loadingSchedules, setLoadingSchedules] = useState(true);
  const [selectedSchedule, setSelectedSchedule] = useState<ScheduleItem | null>(null);
  const [scheduleToEdit, setScheduleToEdit] = useState<ScheduleItem | null>(null);
  const [showCreateScheduleModal, setShowCreateScheduleModal] = useState(false);
  const [activeTab, setActiveTab] = useState<'songs' | 'folders' | 'artists'>('songs');
  const [sidebarOpen, setSidebarOpen] = useState(true);
  const [selectedSong, setSelectedSong] = useState<Song | null>(null);
  const [selectedFolder, setSelectedFolder] = useState<Folder | null>(null);

  // Data States
  const [counts, setCounts] = useState<RepertoireCounts>({ songs: 0, folders: 0, artists: 0 });
  const [songs, setSongs] = useState<Song[]>([]);
  const [songsError, setSongsError] = useState<string | null>(null);
  const [folders, setFolders] = useState<Folder[]>([]);
  const [artists, setArtists] = useState<Artist[]>([]);
  const [classifications, setClassifications] = useState<Classification[]>([]);

  // Search & Filter States
  const [search, setSearch] = useState('');
  const [filters, setFilters] = useState<SongFilters>({ originalKey: null, hasYoutube: null });
  const [showFilters, setShowFilters] = useState(false);
  const filterBtnRef = useRef<HTMLButtonElement>(null);

  // Modals & Action States
  const [showSongModal, setShowSongModal] = useState(false);
  const [songToEdit, setSongToEdit] = useState<Song | null>(null);

  const [showFolderModal, setShowFolderModal] = useState(false);
  const [folderToEdit, setFolderToEdit] = useState<Folder | null>(null);
  const [folderName, setFolderName] = useState('');
  const [folderDesc, setFolderDesc] = useState('');

  const [showArtistModal, setShowArtistModal] = useState(false);
  const [artistName, setArtistName] = useState('');
  const [isTeamModalOpen, setIsTeamModalOpen] = useState(false);
  const [selectedSmartChordId, setSelectedSmartChordId] = useState<string | null>(null);
  const [pendingConfirm, setPendingConfirm] = useState<{
    title: string;
    message: string;
    confirmLabel?: string;
    onConfirm: () => Promise<void> | void;
  } | null>(null);
  const [confirmBusy, setConfirmBusy] = useState(false);

  const folderModalRef = useRef<HTMLDivElement>(null);
  const artistModalRef = useRef<HTMLDivElement>(null);
  useRepertoireDialog(folderModalRef, showFolderModal, () => setShowFolderModal(false));
  useRepertoireDialog(artistModalRef, showArtistModal, () => setShowArtistModal(false));

  // Loading & Feedback
  const [loadingSongs, setLoadingSongs] = useState(true);
  const [loadingFolders, setLoadingFolders] = useState(true);
  const [loadingArtists, setLoadingArtists] = useState(true);
  const [toasts, setToasts] = useState<Toast[]>([]);
  const [detailLoading, setDetailLoading] = useState(false);
  const [detailError, setDetailError] = useState<string | null>(null);
  const [detailRetryNonce, setDetailRetryNonce] = useState(0);

  const activeGroupIdRef = useRef<string>('');
  const authGenerationRef = useRef<number>(0);
  const groupsRequestRef = useRef<number>(0);
  const songRequestRef = useRef<number>(0);
  const schedulesRequestRef = useRef<number>(0);
  const foldersRequestRef = useRef<number>(0);
  const artistsRequestRef = useRef<number>(0);
  const subscriptionRequestRef = useRef<number>(0);
  const isLocalOnlyRouteRef = useRef<boolean>(false);
  isLocalOnlyRouteRef.current = Boolean(routeState.isRehearsalPackages || routeState.module === 'vocal');
  const searchTimeoutRef = useRef<number | null>(null);
  const fetchedScheduleContextRef = useRef<string | null>(null);

  useEffect(() => {
    rehearsalSession.syncSessionContext({
      userId: currentUser?.id ?? null,
      ministryId: activeGroup?.id ?? null,
    });
  }, [rehearsalSession, currentUser?.id, activeGroup?.id]);

  const clearDetailSelection = () => {
    setSelectedSong(null);
    setSelectedFolder(null);
    setSelectedSchedule(null);
    setDetailError(null);
  };

  const setMainModule = (module: MainModuleType) => {
    clearDetailSelection();
    if (module !== 'cifrador') {
      setSelectedSmartChordId(null);
    }
    navigate(MODULE_PATHS[module]);
  };

  // Redirecionar rotas legadas do módulo independente de Liturgias para Escalas
  useEffect(() => {
    if (routeRedirect && location.pathname !== routeRedirect) {
      navigate(routeRedirect, { replace: true });
    }
  }, [location.pathname, navigate, routeRedirect]);

  // Check initial user authentication session
  useEffect(() => {
    if (!shouldBootstrapSession(authReady)) return;
    let active = true;
    void checkCurrentUser(() => active);
    return () => { active = false; };
  }, [mainModule, authReady]);

  // Reload data when activeGroup changes (must run before module/tab loaders so refs & flags reset first)
  useEffect(() => {
    activeGroupIdRef.current = activeGroup ? activeGroup.id : '';
    ++songRequestRef.current;
    ++schedulesRequestRef.current;
    ++foldersRequestRef.current;
    ++artistsRequestRef.current;
    ++subscriptionRequestRef.current;
    setSelectedSmartChordId(null);
    setShowSongModal(false);
    setSongToEdit(null);
    setShowCreateScheduleModal(false);
    setScheduleToEdit(null);
    setShowFolderModal(false);
    setFolderToEdit(null);
    setShowArtistModal(false);
    setIsTeamModalOpen(false);
    if (searchTimeoutRef.current) {
      window.clearTimeout(searchTimeoutRef.current);
      searchTimeoutRef.current = null;
    }
    setSongsError(null);
    setClassifications([]);
    setSubscriptionSummary(null);
    setSongs([]);
    setFolders([]);
    setArtists([]);
    setSchedules([]);
    setCounts({ songs: 0, folders: 0, artists: 0 });
    setLoadingSongs(false);
    setLoadingFolders(false);
    setLoadingArtists(false);
    setLoadingSchedules(false);
    setFilters((prev) => (prev.classificationId ? { ...prev, classificationId: null } : prev));
    if (activeGroup) {
      loadSubscription(activeGroup.id);
    }
  }, [activeGroup]);

  // Carregar dados específicos de módulo/aba sob demanda ao navegar
  useEffect(() => {
    if (!activeGroup || routeState.isRehearsalPackages) return;
    if (mainModule === 'dashboard' || mainModule === 'schedules') {
      loadSchedules();
    } else if (mainModule === 'repertoire') {
      if (activeTab === 'songs') loadSongs();
      else if (activeTab === 'folders') loadFolders();
      else if (activeTab === 'artists') loadArtists();
    }
  }, [mainModule, activeTab, activeGroup, routeState.isRehearsalPackages]);

  // Carregar escalas quando deep link de música traz ?fromSchedule=... e a escala ainda não está em memória
  useEffect(() => {
    if (!activeGroup || !routeState.fromScheduleId) {
      fetchedScheduleContextRef.current = null;
      return;
    }
    if (schedules.some((s) => s.id === routeState.fromScheduleId)) return;
    const key = `${activeGroup.id}::${routeState.fromScheduleId}`;
    if (loadingSchedules || fetchedScheduleContextRef.current === key) return;
    if (typeof navigator !== 'undefined' && navigator.onLine === false) return;
    fetchedScheduleContextRef.current = key;
    void loadSchedules();
  }, [activeGroup, routeState.fromScheduleId, schedules, loadingSchedules]);

  const loadSubscription = async (minId: string) => {
    const reqId = ++subscriptionRequestRef.current;
    try {
      const summary = await api.getMinistrySubscription(minId);
      if (activeGroupIdRef.current !== minId || subscriptionRequestRef.current !== reqId) return;
      setSubscriptionSummary(summary);

      const isSuspended = summary.subscription.accessMode === 'suspended' || summary.subscription.administrativelySuspended;
      if (!isSuspended) {
        if (!isLocalOnlyRouteRef.current) {
          loadCounts(minId);
          loadClassifications(minId);
        }
      } else {
        ++songRequestRef.current;
        ++schedulesRequestRef.current;
        ++foldersRequestRef.current;
        ++artistsRequestRef.current;
        setSongsError(null);
        setClassifications([]);
        setSongs([]);
        setFolders([]);
        setArtists([]);
        setSchedules([]);
        setLoadingSongs(false);
        setLoadingFolders(false);
        setLoadingArtists(false);
        setLoadingSchedules(false);
      }
    } catch (err) {
      console.warn('Erro ao consultar assinatura do ministério:', err);
      if (activeGroupIdRef.current !== minId || subscriptionRequestRef.current !== reqId) return;
      if (!isLocalOnlyRouteRef.current) {
        loadCounts(minId);
        loadClassifications(minId);
      }
    }
  };

  const loadSchedules = async () => {
    if (!activeGroup) return;
    const requestedGroupId = activeGroup.id;
    const reqId = ++schedulesRequestRef.current;
    setLoadingSchedules(true);
    try {
      const list = await api.getSchedules(requestedGroupId);
      if (activeGroupIdRef.current !== requestedGroupId || schedulesRequestRef.current !== reqId) return;
      setSchedules(list);
    } catch (err) {
      if (activeGroupIdRef.current !== requestedGroupId || schedulesRequestRef.current !== reqId) return;
      console.warn('Erro ao carregar escalas:', err);
    } finally {
      if (activeGroupIdRef.current === requestedGroupId && schedulesRequestRef.current === reqId) {
        setLoadingSchedules(false);
      }
    }
  };

  // Reload songs when search or filters change
  useEffect(() => {
    if (!activeGroup || mainModule !== 'repertoire' || activeTab !== 'songs') return;

    if (searchTimeoutRef.current) {
      window.clearTimeout(searchTimeoutRef.current);
    }

    setLoadingSongs(true);
    ++songRequestRef.current;
    searchTimeoutRef.current = window.setTimeout(() => {
      loadSongs();
    }, 300);

    return () => {
      if (searchTimeoutRef.current) window.clearTimeout(searchTimeoutRef.current);
    };
  }, [search, filters]);

  const clearClientSession = () => {
    invalidateActiveRehearsalLibrarySession();
    rehearsalSession.stop();
    rehearsalSession.syncSessionContext({ userId: null, ministryId: null });
    ++authGenerationRef.current;
    ++groupsRequestRef.current;
    ++songRequestRef.current;
    ++schedulesRequestRef.current;
    ++foldersRequestRef.current;
    ++artistsRequestRef.current;
    ++subscriptionRequestRef.current;
    activeGroupIdRef.current = '';
    if (searchTimeoutRef.current) {
      window.clearTimeout(searchTimeoutRef.current);
      searchTimeoutRef.current = null;
    }
    localStorage.removeItem('praise_auth_token');
    localStorage.removeItem('louvaio_last_auth_user_id');
    localStorage.removeItem('louvaio_smart_chord_font_family');
    preferenceWriter.reset();
    setCurrentUser(null);
    setActiveGroup(null);
    setGroups([]);
    setSubscriptionSummary(null);
    setSongs([]);
    setFolders([]);
    setArtists([]);
    setSchedules([]);
    setClassifications([]);
    setSongsError(null);
    setSearch('');
    setFilters({ originalKey: null, hasYoutube: null, classificationId: null });
    setCounts({ songs: 0, folders: 0, artists: 0 });
    setLoadingSongs(false);
    setLoadingFolders(false);
    setLoadingArtists(false);
    setLoadingSchedules(false);
    setShowCreateScheduleModal(false);
    setScheduleToEdit(null);
    setShowSongModal(false);
    setSongToEdit(null);
    setShowFolderModal(false);
    setFolderToEdit(null);
    setFolderName('');
    setFolderDesc('');
    setShowArtistModal(false);
    setArtistName('');
    setIsTeamModalOpen(false);
    setShowJoinModal(false);
    setShowInviteModal(false);
    setShowCreateGroupModal(false);
    setSelectedSmartChordId(null);
    clearDetailSelection();
  };

  const checkCurrentUser = async (isActive: () => boolean = () => true) => {
    const authGen = ++authGenerationRef.current;
    const token = localStorage.getItem('praise_auth_token');
    const result = await bootstrapAuth(token, api);
    if (!isActive() || authGenerationRef.current !== authGen) return;

    if (!result.tokenValid) {
      if (token) localStorage.removeItem('praise_auth_token');
      localStorage.removeItem('louvaio_last_auth_user_id');
      localStorage.removeItem('louvaio_smart_chord_font_family');
      preferenceWriter.reset();
      setCurrentUser(null);
      setGroups([]);
      setActiveGroup(null);
      setSubscriptionSummary(null);
    } else {
      setCurrentUser(result.user);
      if (result.user?.id) {
        localStorage.setItem('louvaio_last_auth_user_id', result.user.id);
        const font = result.user.preferences?.chordFontFamily || 'monospace';
        localStorage.setItem(`louvaio_chord_font_user_${result.user.id}`, font);
        localStorage.setItem('louvaio_smart_chord_font_family', font);
        preferenceWriter.setSession(result.user.id, font);
      }
      setGroups(result.groups);
      setActiveGroup(result.groups[0] || null);
    }
    setAuthReady(true);
  };

  const allowContextChange = () => window.dispatchEvent(new Event('smart-chord-context-change', { cancelable: true }));

  const handleLogout = () => {
    if (!allowContextChange()) return;
    clearClientSession();
    navigate('/');
    showToast('Você saiu da sua conta.');
  };

  useEffect(() => {
    const onSessionExpired = () => {
      const hadSession =
        Boolean(localStorage.getItem('praise_auth_token')) ||
        Boolean(currentUserRef.current);
      if (!hadSession) return;
      clearClientSession();
      setAuthReady(true);
      navigate('/');
      showToast('Sua sessão expirou. Faça login novamente.', 'error');
    };

    window.addEventListener('louvaio:session-expired', onSessionExpired);
    return () => {
      window.removeEventListener('louvaio:session-expired', onSessionExpired);
    };
  }, []);

  const currentUserRef = useRef(currentUser);
  currentUserRef.current = currentUser;

  const loadUserGroups = async () => {
    const reqGen = ++groupsRequestRef.current;
    const authGen = authGenerationRef.current;
    try {
      const userGroups = await api.getMyGroups();
      if (groupsRequestRef.current !== reqGen || authGenerationRef.current !== authGen) {
        return;
      }
      setGroups(userGroups);

      if (userGroups.length > 0) {
        setActiveGroup(userGroups[0]);
      } else {
        setActiveGroup(null);
      }
    } catch (err: any) {
      if (groupsRequestRef.current !== reqGen || authGenerationRef.current !== authGen) {
        return;
      }
      console.error('Erro ao carregar grupos do usuário:', err);
      setActiveGroup(null);
    }
  };

  const showToast = (message: string, type: 'success' | 'error' = 'success') => {
    setToasts((prev) => {
      if (prev.some((t) => t.message === message)) return prev;
      const id = Date.now().toString() + Math.random().toString(36).substring(2, 6);
      setTimeout(() => {
        setToasts((current) => current.filter((t) => t.id !== id));
      }, 4000);
      return [...prev, { id, message, type }];
    });
  };

  const groupId = activeGroup ? activeGroup.id : '';
  activeGroupIdRef.current = groupId;
  const userRole: GroupRole = activeGroup?.role || 'member';

  const loadCounts = async (requestedGroupId: string = groupId) => {
    if (!requestedGroupId) return;
    try {
      const data = await api.getCounts(requestedGroupId);
      if (activeGroupIdRef.current !== requestedGroupId) return;
      setCounts(data);
    } catch (err: any) {
      console.error(err);
    }
  };

  const loadClassifications = async (requestedGroupId: string = groupId) => {
    if (!requestedGroupId) return;
    try {
      const data = await api.getClassifications(requestedGroupId);
      if (activeGroupIdRef.current !== requestedGroupId) return;
      setClassifications(data);
    } catch (err: any) {
      console.error(err);
    }
  };

  const loadSongs = async () => {
    if (!groupId) {
      setSongs([]);
      setLoadingSongs(false);
      return;
    }
    const requestedGroupId = groupId;
    const requestId = ++songRequestRef.current;
    setLoadingSongs(true);
    setSongsError(null);
    try {
      const result = await api.getSongs(requestedGroupId, {
        search,
        originalKey: filters.originalKey || undefined,
        hasYoutube: filters.hasYoutube || undefined,
        classificationId: filters.classificationId || undefined,
      });
      if (activeGroupIdRef.current !== requestedGroupId || songRequestRef.current !== requestId) return;
      setSongs(result.songs);
      setCounts((prev) => ({ ...prev, songs: result.totalCount }));
    } catch (err: any) {
      if (activeGroupIdRef.current !== requestedGroupId || songRequestRef.current !== requestId) return;
      setSongsError(err.message || 'Erro ao carregar músicas.');
    } finally {
      if (activeGroupIdRef.current === requestedGroupId && songRequestRef.current === requestId) {
        setLoadingSongs(false);
      }
    }
  };

  const loadFolders = async () => {
    if (!groupId) {
      setFolders([]);
      setLoadingFolders(false);
      return;
    }
    const requestedGroupId = groupId;
    const reqId = ++foldersRequestRef.current;
    setLoadingFolders(true);
    try {
      const data = await api.getFolders(requestedGroupId);
      if (activeGroupIdRef.current !== requestedGroupId || foldersRequestRef.current !== reqId) return;
      setFolders(data);
      setCounts((prev) => ({ ...prev, folders: data.length }));
    } catch (err: any) {
      if (activeGroupIdRef.current !== requestedGroupId || foldersRequestRef.current !== reqId) return;
      showToast(err.message || 'Erro ao carregar pastas.', 'error');
    } finally {
      if (activeGroupIdRef.current === requestedGroupId && foldersRequestRef.current === reqId) {
        setLoadingFolders(false);
      }
    }
  };

  const loadArtists = async () => {
    if (!groupId) {
      setArtists([]);
      setLoadingArtists(false);
      return;
    }
    const requestedGroupId = groupId;
    const reqId = ++artistsRequestRef.current;
    setLoadingArtists(true);
    try {
      const data = await api.getArtists(requestedGroupId);
      if (activeGroupIdRef.current !== requestedGroupId || artistsRequestRef.current !== reqId) return;
      setArtists(data);
      setCounts((prev) => ({ ...prev, artists: data.length }));
    } catch (err: any) {
      if (activeGroupIdRef.current !== requestedGroupId || artistsRequestRef.current !== reqId) return;
      showToast(err.message || 'Erro ao carregar artistas.', 'error');
    } finally {
      if (activeGroupIdRef.current === requestedGroupId && artistsRequestRef.current === reqId) {
        setLoadingArtists(false);
      }
    }
  };

  const handleSaveSong = async (songData: Partial<Song>) => {
    if (!groupId) return;
    const requestedGroupId = groupId;
    try {
      if (songToEdit) {
        const updated = await api.updateSong(songToEdit.id, songData, groupId);
        if (activeGroupIdRef.current !== requestedGroupId) return;
        showToast('Música atualizada com sucesso!');
        if (selectedSong && selectedSong.id === songToEdit.id) {
          setSelectedSong(updated);
        }
      } else {
        await api.createSong(songData, groupId);
        if (activeGroupIdRef.current !== requestedGroupId) return;
        showToast('Música criada com sucesso!');
      }
      setShowSongModal(false);
      setSongToEdit(null);
      loadSongs();
      loadCounts();
    } catch (err: any) {
      throw err;
    }
  };

  const handleDeleteSong = (songId: string) => {
    if (!groupId) return;
    setPendingConfirm({
      title: 'Excluir música',
      message: 'Tem certeza que deseja excluir esta música?',
      confirmLabel: 'Excluir',
      onConfirm: async () => {
        try {
          await api.deleteSong(songId, groupId);
          showToast('Música excluída com sucesso.');
          setSelectedSong(null);
          navigate('/repertorio');
          loadSongs();
          loadCounts();
        } catch (err: any) {
          showToast(err.message || 'Erro ao excluir música.', 'error');
        }
      },
    });
  };

  const handleCreateFolder = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!groupId || !folderName.trim()) return;

    try {
      if (folderToEdit) {
        await api.updateFolder(folderToEdit.id, { name: folderName, description: folderDesc }, groupId);
        showToast('Pasta atualizada com sucesso.');
      } else {
        await api.createFolder(folderName, folderDesc, groupId);
        showToast('Pasta criada com sucesso.');
      }
      setShowFolderModal(false);
      setFolderToEdit(null);
      setFolderName('');
      setFolderDesc('');
      loadFolders();
      loadCounts();
    } catch (err: any) {
      showToast(err.message || 'Erro ao salvar pasta.', 'error');
    }
  };

  const handleOpenEditFolder = (folder: Folder) => {
    setFolderToEdit(folder);
    setFolderName(folder.name);
    setFolderDesc(folder.description || '');
    setShowFolderModal(true);
  };

  const handleDeleteFolder = (folderId: string, e: React.MouseEvent) => {
    e.stopPropagation();
    if (!groupId) return;
    setPendingConfirm({
      title: 'Excluir pasta',
      message: 'Tem certeza que deseja excluir esta pasta?',
      confirmLabel: 'Excluir',
      onConfirm: async () => {
        try {
          await api.deleteFolder(folderId, groupId);
          showToast('Pasta excluída com sucesso.');
          if (selectedFolder && selectedFolder.id === folderId) {
            setSelectedFolder(null);
            navigate('/repertorio');
          }
          loadFolders();
          loadCounts();
        } catch (err: any) {
          showToast(err.message || 'Erro ao excluir pasta.', 'error');
        }
      },
    });
  };

  const handleAddSongToFolder = async (songId: string) => {
    if (!groupId || !selectedFolder) return;
    try {
      await api.addSongToFolder(selectedFolder.id, songId, groupId);
      showToast('Música adicionada à pasta.');
      const updatedFolder = await api.getFolderById(selectedFolder.id, groupId);
      setSelectedFolder(updatedFolder);
      loadFolders();
    } catch (err: any) {
      showToast(err.message || 'Erro ao adicionar música à pasta.', 'error');
    }
  };

  const handleRemoveSongFromFolder = async (songId: string) => {
    if (!groupId || !selectedFolder) return;
    try {
      await api.removeSongFromFolder(selectedFolder.id, songId, groupId);
      showToast('Música removida da pasta.');
      const updatedFolder = await api.getFolderById(selectedFolder.id, groupId);
      setSelectedFolder(updatedFolder);
      loadFolders();
    } catch (err: any) {
      showToast(err.message || 'Erro ao remover música da pasta.', 'error');
    }
  };

  const handleCreateArtist = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!groupId || !artistName.trim()) return;

    try {
      await api.createArtist(artistName, groupId);
      showToast('Artista criado com sucesso.');
      setShowArtistModal(false);
      setArtistName('');
      loadArtists();
      loadCounts();
    } catch (err: any) {
      showToast(err.message || 'Erro ao criar artista.', 'error');
    }
  };

  const handleDeleteArtist = (artistId: string) => {
    if (!groupId) return;
    setPendingConfirm({
      title: 'Excluir artista',
      message: 'Tem certeza que deseja excluir este artista?',
      confirmLabel: 'Excluir',
      onConfirm: async () => {
        try {
          await api.deleteArtist(artistId, groupId);
          showToast('Artista excluído com sucesso.');
          loadArtists();
          loadCounts();
        } catch (err: any) {
          showToast(err.message || 'Erro ao excluir artista.', 'error');
        }
      },
    });
  };

  const handleSelectFolder = async (folder: Folder) => {
    if (!groupId) return;
    setSelectedFolder(folder);
    navigate(pathForFolder(folder.id));
  };

  const groupedArtists = () => {
    const grouped: { [key: string]: Artist[] } = {};
    artists.forEach((artist) => {
      const letter = artist.name ? artist.name.charAt(0).toUpperCase() : '#';
      if (!grouped[letter]) grouped[letter] = [];
      grouped[letter].push(artist);
    });

    Object.keys(grouped).forEach((key) => {
      grouped[key].sort((a, b) => a.name.localeCompare(b.name));
    });

    return grouped;
  };

  const handleFABClick = () => {
    if (userRole !== 'admin') return;
    if (activeTab === 'songs') {
      setSongToEdit(null);
      setShowSongModal(true);
    } else if (activeTab === 'folders') {
      setFolderToEdit(null);
      setFolderName('');
      setFolderDesc('');
      setShowFolderModal(true);
    } else if (activeTab === 'artists') {
      setArtistName('');
      setShowArtistModal(true);
    }
  };

  const handleBackToMain = () => {
    clearDetailSelection();
    navigate(MODULE_PATHS[mainModule]);
    loadSongs();
    loadFolders();
  };

  const handleBackFromSong = () => {
    const returnScheduleId = routeState.fromScheduleId;
    clearDetailSelection();
    if (returnScheduleId) {
      navigate(pathForSchedule(returnScheduleId));
      return;
    }
    navigate(MODULE_PATHS[mainModule]);
    loadSongs();
    loadFolders();
  };

  const handleSelectSong = async (
    song: Song,
    context?: { versionId?: string; scheduleId?: string; fromScheduleId?: string; slotIndex?: number }
  ) => {
    if (!groupId || !song.id) return;
    const isSameSongRoute = routeState.songId === song.id && selectedSong?.id === song.id;
    if (!isSameSongRoute) {
      setDetailLoading(true);
      setDetailError(null);
      setSelectedSong(song);
    }
    navigate(
      pathForSong(song.id, {
        versionId: context?.versionId || song.versionId,
        fromScheduleId: context?.fromScheduleId || context?.scheduleId,
        slotIndex: context?.slotIndex,
      })
    );
  };

  const handleOpenLoadedRehearsalSong = (media: LoadedRehearsalMediaIdentity) => {
    if (!groupId || media.ministryId !== groupId) return;
    const isSameSongRoute = routeState.songId === media.songId && selectedSong?.id === media.songId;
    if (!isSameSongRoute) {
      setDetailLoading(true);
      setDetailError(null);
    }
    navigate(
      pathForSong(media.songId, {
        versionId: media.canonicalVersionId,
      })
    );
  };

  useEffect(() => {
    if (!groupId || !routeState.songId) {
      if (!routeState.songId) setSelectedSong(null);
      return;
    }

    let cancelled = false;
    setDetailLoading(true);
    setDetailError(null);
    api.getSongById(routeState.songId, groupId)
      .then((song) => {
        if (!cancelled && activeGroupIdRef.current === groupId) setSelectedSong(song);
      })
      .catch((err: Error) => {
        if (!cancelled && activeGroupIdRef.current === groupId) {
          setSelectedSong(null);
          setDetailError(err.message || 'Música não encontrada.');
        }
      })
      .finally(() => {
        if (!cancelled && activeGroupIdRef.current === groupId) setDetailLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [detailRetryNonce, groupId, routeState.songId]);

  useEffect(() => {
    if (!groupId || !routeState.folderId) {
      if (!routeState.folderId) setSelectedFolder(null);
      return;
    }

    let cancelled = false;
    setDetailLoading(true);
    setDetailError(null);
    api.getFolderById(routeState.folderId, groupId)
      .then((folder) => {
        if (!cancelled && activeGroupIdRef.current === groupId) setSelectedFolder(folder);
      })
      .catch((err: Error) => {
        if (!cancelled && activeGroupIdRef.current === groupId) {
          setSelectedFolder(null);
          setDetailError(err.message || 'Pasta não encontrada.');
        }
      })
      .finally(() => {
        if (!cancelled && activeGroupIdRef.current === groupId) setDetailLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [detailRetryNonce, groupId, routeState.folderId]);

  useEffect(() => {
    if (!routeState.scheduleId) {
      setSelectedSchedule(null);
      return;
    }
    if (loadingSchedules) {
      setDetailLoading(true);
      return;
    }
    const schedule = schedules.find((item) => item.id === routeState.scheduleId);
    if (schedule) {
      setSelectedSchedule(schedule);
      setDetailError(null);
      setDetailLoading(false);
    } else if (!loadingSchedules && groupId) {
      setSelectedSchedule(null);
      setDetailError('Escala não encontrada neste ministério.');
      setDetailLoading(false);
    }
  }, [groupId, loadingSchedules, routeState.scheduleId, schedules]);

  const scheduleSequence = React.useMemo<ScheduleSequenceContext | undefined>(() => {
    if (!routeState.fromScheduleId || !selectedSong) return undefined;
    const sourceSchedule = schedules.find((item) => item.id === routeState.fromScheduleId);
    if (!sourceSchedule || !Array.isArray(sourceSchedule.songs) || sourceSchedule.songs.length === 0) {
      return undefined;
    }

    const mapped = sourceSchedule.songs.map((item, idx) => {
      const resolvedVersionId = item.versionId || (item as any).version_id || undefined;
      const resolvedVersionName = item.versionName || (item as any).version_name || undefined;
      return {
        slotIndex: idx,
        songId: item.id,
        title: item.title,
        versionId: resolvedVersionId,
        versionName: resolvedVersionName,
        rawSong: item,
      };
    });

    let currentIndex = -1;
    if (
      routeState.scheduleSlot !== undefined &&
      routeState.scheduleSlot >= 0 &&
      routeState.scheduleSlot < mapped.length &&
      mapped[routeState.scheduleSlot].songId === selectedSong.id
    ) {
      currentIndex = routeState.scheduleSlot;
    } else if (routeState.songVersionId) {
      currentIndex = mapped.findIndex(
        (item) => item.songId === selectedSong.id && item.versionId === routeState.songVersionId
      );
    }
    if (currentIndex < 0) {
      currentIndex = mapped.findIndex((item) => item.songId === selectedSong.id);
    }
    if (currentIndex < 0) return undefined;

    return {
      scheduleId: sourceSchedule.id,
      scheduleTitle: sourceSchedule.title,
      currentIndex,
      items: mapped.map(({ rawSong: _raw, ...rest }) => rest),
      onSelectSlot: (targetSlotIndex: number) => {
        const target = mapped[targetSlotIndex];
        if (!target) return;
        void handleSelectSong(target.rawSong, {
          versionId: target.versionId,
          fromScheduleId: sourceSchedule.id,
          slotIndex: targetSlotIndex,
        });
      },
    };
  }, [routeState.fromScheduleId, routeState.scheduleSlot, routeState.songVersionId, schedules, selectedSong]);

  const activeFilterCount = Number(Boolean(filters.originalKey)) + Number(Boolean(filters.hasYoutube)) + Number(Boolean(filters.classificationId));
  const hasActiveFilters = activeFilterCount > 0;

  const toastContainer = toasts.length > 0 ? (
    <div className="toast-container" role="status" aria-live="polite">
      {toasts.map((toast) => (
        <div key={toast.id} className={`toast ${toast.type}`}>
          {toast.type === 'success' ? <CheckCircle size={18} /> : <XCircle size={18} />}
          <span>{toast.message}</span>
        </div>
      ))}
    </div>
  ) : null;

  if (routeState.isPrivacy) {
    return (
      <>
        <PrivacyPolicyView
          onNavigateHome={() => navigate('/')}
          onNavigateDeletion={() => navigate('/exclusao-conta')}
        />
        {toastContainer}
      </>
    );
  }

  if (routeState.isLicenses) {
    return (
      <>
        <LicensesView onNavigateHome={() => navigate('/')} />
        {toastContainer}
      </>
    );
  }

  if (!authReady) {
    return (
      <div className="auth-loading-screen" role="status" aria-live="polite">
        <div className="shimmer auth-loading-mark" />
        <span>Verificando sua sessão…</span>
      </div>
    );
  }

  if (routeState.isWhatsAppCallback) {
    return (
      <>
        <WhatsAppCallbackPage
          ministryId={activeGroup?.id}
          onNavigateBack={() => navigate('/ministerio/whatsapp')}
        />
        {toastContainer}
      </>
    );
  }

  if (routeState.isAccountDeletion) {
    if (!currentUser && showLoginForDeletion) {
      return (
        <>
          <LoginPage
            onLoginSuccess={(user) => {
              ++authGenerationRef.current;
              setCurrentUser(user);
              setShowLoginForDeletion(false);
              loadUserGroups();
              showToast(`Bem-vindo, ${user.name}!`);
            }}
          />
          {toastContainer}
        </>
      );
    }
    return (
      <>
        <AccountDeletionView
          currentUser={currentUser}
          onRequireLogin={() => setShowLoginForDeletion(true)}
          onAccountDeleted={handleLogout}
          onNavigateHome={() => navigate('/')}
        />
        {toastContainer}
      </>
    );
  }

  if (!currentUser) {
    return (
      <>
        <LoginPage
          onLoginSuccess={(user) => {
            ++authGenerationRef.current;
            setCurrentUser(user);
            loadUserGroups();
            showToast(`Bem-vindo, ${user.name}!`);
          }}
        />
        {toastContainer}
      </>
    );
  }

  // Preserve offline exercises within a session already validated by the API.
  if (routeState.module === 'vocal') {
    return (
      <>
        <GlobalRehearsalAudioMiniPlayer
          sessionController={rehearsalSession}
          onOpenLoadedSong={handleOpenLoadedRehearsalSong}
        />
        <VocalExercisePlayer />
        {toastContainer}
      </>
    );
  }

  if (routeState.isRehearsalPackages) {
    return (
      <>
        <GlobalRehearsalAudioMiniPlayer
          sessionController={rehearsalSession}
          onOpenLoadedSong={handleOpenLoadedRehearsalSong}
        />
        <RehearsalPackageLibraryView
          currentUser={currentUser}
          onNavigateBack={() => navigate('/')}
          manager={rehearsalManager}
          showToast={showToast}
        />
        {toastContainer}
      </>
    );
  }

  return (
    <div className="app-shell" style={{ display: 'flex', minHeight: '100vh', backgroundColor: 'var(--bg-color)' }}>
      {/* Sidebar */}
      <aside
        className="no-print"
        style={{
          width: sidebarOpen ? '260px' : '72px',
          backgroundColor: 'var(--surface-sidebar)',
          color: 'var(--surface-sidebar-text)',
          borderRight: '1px solid var(--border-color)',
          padding: '20px 12px',
          display: 'flex',
          flexDirection: 'column',
          gap: '20px',
          transition: 'width 0.2s cubic-bezier(0.16, 1, 0.3, 1)',
          zIndex: 10,
        }}
      >
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: sidebarOpen ? 'space-between' : 'center',
            padding: sidebarOpen ? '0 4px' : '0',
            width: '100%',
            minHeight: '44px',
          }}
        >
          {sidebarOpen ? (
            <div className="brand-title" style={{ fontSize: '1.2rem', display: 'flex', alignItems: 'center' }}>
              <img
                src={louvaioTheme.assets.logoInverse}
                alt="LouvAIO"
                style={{ height: '30px', width: 'auto', objectFit: 'contain' }}
              />
            </div>
          ) : (
            <img
              src={louvaioTheme.assets.logoCompact}
              alt="LouvAIO"
              style={{ height: '26px', width: 'auto', objectFit: 'contain' }}
            />
          )}
          <button
            className="action-icon-btn"
            onClick={() => setSidebarOpen(!sidebarOpen)}
            title={sidebarOpen ? 'Recolher Menu' : 'Expandir Menu'}
            aria-label={sidebarOpen ? 'Recolher menu lateral' : 'Expandir menu lateral'}
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              width: '44px',
              height: '44px',
              margin: sidebarOpen ? 0 : '0 auto',
              color: 'var(--surface-sidebar-text)',
            }}
          >
            <Menu size={20} />
          </button>
        </div>

        {/* User Account Widget */}
        {sidebarOpen && currentUser && (
          <div className="sidebar-user-widget">
            <div className="sidebar-user-header">
              <div className="sidebar-user-avatar">
                {currentUser.name.charAt(0).toUpperCase()}
              </div>
              <div className="sidebar-user-info">
                <div className="sidebar-user-name">{currentUser.name}</div>
                <div className="sidebar-user-email">{currentUser.email}</div>
              </div>
            </div>
            <button onClick={handleLogout} className="sidebar-logout-btn">
              <LogOut size={14} />
              Sair da Conta
            </button>
            <a
              href="/licencas"
              onClick={(event) => {
                // Modified clicks keep opening a new tab or window.
                if (event.ctrlKey || event.metaKey || event.shiftKey) return;
                event.preventDefault();
                navigate('/licencas');
              }}
              style={{ display: 'inline-flex', alignItems: 'center', minHeight: '44px', fontSize: '0.75rem', color: 'var(--text-secondary)', textDecoration: 'underline' }}
            >
              Licenças de terceiros
            </a>
          </div>
        )}

        {/* Group Selection Card */}
        {sidebarOpen && activeGroup && (
          <div className="sidebar-group-card">
            <div className="sidebar-group-header">
              <span className="sidebar-group-label">Ministério</span>
              <span className={`sidebar-role-badge ${userRole === 'admin' ? 'admin' : 'member'}`}>
                {userRole.toUpperCase()}
              </span>
            </div>
            <select
              value={activeGroup.id}
              onChange={(e) => {
                const selected = groups.find((g) => g.id === e.target.value);
                if (selected && allowContextChange()) setActiveGroup(selected);
              }}
              className="sidebar-group-select"
            >
              {groups.map((g) => (
                <option key={g.id} value={g.id}>
                  {g.name}
                </option>
              ))}
            </select>
          </div>
        )}

        {/* Group Action Buttons */}
        {sidebarOpen && (
          <div className="sidebar-actions-group">
            <button
              onClick={() => setShowCreateGroupModal(true)}
              className="sidebar-action-btn primary"
            >
              <Plus size={14} />
              <span>Criar Ministério</span>
            </button>
            <button
              onClick={() => setShowJoinModal(true)}
              className="sidebar-action-btn secondary"
            >
              <KeyRound size={14} />
              <span>Entrar com Código</span>
            </button>
            {activeGroup && userRole === 'admin' && (
              <button
                onClick={() => setShowInviteModal(true)}
                className="sidebar-action-btn secondary"
              >
                <UserPlus size={14} />
                <span>Gerar Convite</span>
              </button>
            )}
          </div>
        )}

        <nav style={{ display: 'flex', flexDirection: 'column', gap: '6px', flex: 1 }}>
          <button
            onClick={() => {
              setMainModule('dashboard');
            }}
            title={sidebarOpen ? undefined : 'Início'}
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: sidebarOpen ? 'flex-start' : 'center',
              gap: '12px',
              padding: sidebarOpen ? '10px 14px' : '10px 0',
              borderRadius: '8px',
              border: 'none',
              backgroundColor: mainModule === 'dashboard' ? 'var(--primary-color)' : 'transparent',
              color: mainModule === 'dashboard' ? 'var(--text-on-accent)' : 'var(--surface-sidebar-text)',
              cursor: 'pointer',
              fontWeight: 600,
              textAlign: 'left',
              transition: 'all var(--transition-fast)',
            }}
          >
            <Home size={20} />
            {sidebarOpen && <span>Início</span>}
          </button>

          <button
            onClick={() => {
              setMainModule('repertoire');
              setActiveTab('songs');
            }}
            title={sidebarOpen ? undefined : 'Repertório'}
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: sidebarOpen ? 'flex-start' : 'center',
              gap: '12px',
              padding: sidebarOpen ? '10px 14px' : '10px 0',
              borderRadius: '8px',
              border: 'none',
              backgroundColor: mainModule === 'repertoire' ? 'var(--primary-color)' : 'transparent',
              color: mainModule === 'repertoire' ? 'var(--text-on-accent)' : 'var(--surface-sidebar-text)',
              cursor: 'pointer',
              fontWeight: 600,
              textAlign: 'left',
              transition: 'all var(--transition-fast)',
            }}
          >
            <Music size={20} />
            {sidebarOpen && <span>Repertório</span>}
          </button>

          <button
            onClick={() => {
              setMainModule('cifrador');
            }}
            title={sidebarOpen ? undefined : 'Cifras Inteligentes'}
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: sidebarOpen ? 'flex-start' : 'center',
              gap: '12px',
              padding: sidebarOpen ? '10px 14px' : '10px 0',
              borderRadius: '8px',
              border: 'none',
              backgroundColor: mainModule === 'cifrador' ? 'var(--primary-color)' : 'transparent',
              color: mainModule === 'cifrador' ? 'var(--text-on-accent)' : 'var(--surface-sidebar-text)',
              cursor: 'pointer',
              fontWeight: 600,
              textAlign: 'left',
              transition: 'all var(--transition-fast)',
            }}
          >
            <Edit3 size={20} />
            {sidebarOpen && <span>Cifras Inteligentes</span>}
          </button>

          <button
            onClick={() => {
              setMainModule('schedules');
            }}
            title={sidebarOpen ? undefined : 'Escalas'}
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: sidebarOpen ? 'flex-start' : 'center',
              gap: '12px',
              padding: sidebarOpen ? '10px 14px' : '10px 0',
              borderRadius: '8px',
              border: 'none',
              backgroundColor: mainModule === 'schedules' ? 'var(--primary-color)' : 'transparent',
              color: mainModule === 'schedules' ? 'var(--text-on-accent)' : 'var(--surface-sidebar-text)',
              cursor: 'pointer',
              fontWeight: 600,
              textAlign: 'left',
              transition: 'all var(--transition-fast)',
            }}
          >
            <CalendarIcon size={20} />
            {sidebarOpen && <span>Escalas</span>}
          </button>

          <button
            onClick={() => setMainModule('vocal')}
            title={sidebarOpen ? undefined : 'Exercícios vocais'}
            aria-current={mainModule === 'vocal' ? 'page' : undefined}
            style={{
              display: 'flex', alignItems: 'center', justifyContent: sidebarOpen ? 'flex-start' : 'center',
              gap: '12px', padding: sidebarOpen ? '10px 14px' : '10px 0', borderRadius: '8px', border: 'none',
              backgroundColor: mainModule === 'vocal' ? 'var(--primary-color)' : 'transparent',
              color: mainModule === 'vocal' ? 'var(--text-on-accent)' : 'var(--surface-sidebar-text)', cursor: 'pointer', fontWeight: 600, textAlign: 'left',
            }}
          >
            <Music size={20} />
            {sidebarOpen && <span>Exercícios vocais</span>}
          </button>

          <button
            type="button"
            data-testid="sidebar-rehearsal-packages-btn"
            onClick={() => navigate('/pacotes-ensaio')}
            title={sidebarOpen ? undefined : 'Pacotes de ensaio locais'}
            aria-current={routeState.isRehearsalPackages ? 'page' : undefined}
            style={{
              display: 'flex', alignItems: 'center', justifyContent: sidebarOpen ? 'flex-start' : 'center',
              gap: '12px', padding: sidebarOpen ? '10px 14px' : '10px 0', borderRadius: '8px', border: 'none',
              minHeight: '44px',
              backgroundColor: routeState.isRehearsalPackages ? 'var(--primary-color)' : 'transparent',
              color: routeState.isRehearsalPackages ? 'var(--text-on-accent)' : 'var(--surface-sidebar-text)', cursor: 'pointer', fontWeight: 600, textAlign: 'left',
            }}
          >
            <HardDrive size={20} />
            {sidebarOpen && <span>Pacotes de ensaio</span>}
          </button>

          <button
            onClick={() => {
              setMainModule('ministry');
            }}
            title={sidebarOpen ? undefined : 'Ministério'}
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: sidebarOpen ? 'flex-start' : 'center',
              gap: '12px',
              padding: sidebarOpen ? '10px 14px' : '10px 0',
              borderRadius: '8px',
              border: 'none',
              backgroundColor: mainModule === 'ministry' ? 'var(--primary-color)' : 'transparent',
              color: mainModule === 'ministry' ? 'var(--text-on-accent)' : 'var(--surface-sidebar-text)',
              cursor: 'pointer',
              fontWeight: 600,
              textAlign: 'left',
              transition: 'all var(--transition-fast)',
            }}
          >
            <Building2 size={20} />
            {sidebarOpen && <span>Ministério</span>}
          </button>
        </nav>
      </aside>

      {/* Main Container Layout */}
      <div className="app-main-column" style={{ flex: 1, display: 'flex', flexDirection: 'column', minWidth: 0 }}>
        {/* Module Header Bar */}
        {!selectedSong && !selectedFolder && !selectedSchedule && !showCreateScheduleModal && !showCreateGroupModal && !showInviteModal && !showJoinModal && !isTeamModalOpen && !showSongModal && (
          <Header
            title={
              mainModule === 'dashboard' ? 'Painel Inicial' :
                mainModule === 'repertoire' ? 'Repertório do Louvor' :
                  mainModule === 'cifrador' ? 'Estúdio de Cifras Inteligentes' :
                    mainModule === 'schedules' ? 'Escalas do Louvor' : 'Ministério'
            }
            subtitle={activeGroup ? activeGroup.name : 'Nenhum ministério selecionado'}
            rightActions={
              <>
                <button
                  className="action-icon-btn"
                  onClick={toggleDarkMode}
                  title={darkMode ? 'Alternar para Modo Claro' : 'Alternar para Modo Escuro'}
                  aria-label={darkMode ? 'Alternar para modo claro' : 'Alternar para modo escuro'}
                >
                  {darkMode ? <Sun size={18} aria-hidden="true" /> : <Moon size={18} aria-hidden="true" />}
                </button>
                <MobileAccountMenu
                  user={currentUser}
                  groups={groups}
                  activeGroup={activeGroup}
                  userRole={userRole}
                  onSelectGroup={(group) => {
                    if (!allowContextChange()) return;
                    clearDetailSelection();
                    setActiveGroup(group);
                    if (!ministryAudioRoute) navigate(MODULE_PATHS[mainModule]);
                  }}
                  onCreateGroup={() => setShowCreateGroupModal(true)}
                  onJoinGroup={() => setShowJoinModal(true)}
                  onGenerateInvite={() => setShowInviteModal(true)}
                  onLogout={handleLogout}
                  onShowLicenses={() => navigate('/licencas')}
                />
              </>
            }
          />
        )}

        {/* Global Rehearsal Mini-Player (persists across modules while session context matches) */}
        <GlobalRehearsalAudioMiniPlayer
          sessionController={rehearsalSession}
          onOpenLoadedSong={handleOpenLoadedRehearsalSong}
        />

        {/* View contents wrapper */}
        <div className="app-container" style={{ flex: 1, maxWidth: 'none', margin: 0 }}>
          {detailLoading && (routeState.songId || routeState.folderId || routeState.scheduleId) && (
            <div className="detail-state-overlay" role="status" aria-live="polite">
              <div className="shimmer detail-loading-line" />
              <span>Carregando detalhes…</span>
            </div>
          )}

          {detailError && (routeState.songId || routeState.folderId || routeState.scheduleId) && (
            <div className="detail-state-overlay" role="alert">
              <div className="empty-title">Não foi possível abrir este item</div>
              <div className="empty-desc">{detailError}</div>
              <div className="detail-state-actions">
                <button
                  type="button"
                  className="btn btn-primary"
                  onClick={() => {
                    setDetailError(null);
                    setDetailRetryNonce((value) => value + 1);
                    if (routeState.scheduleId) loadSchedules();
                  }}
                >
                  Tentar novamente
                </button>
                <button type="button" className="btn btn-secondary" onClick={handleBackToMain}>
                  Voltar
                </button>
              </div>
            </div>
          )}

          {selectedSong && !detailLoading && !detailError && (
            <SongDetail
              song={selectedSong}
              ministryId={activeGroup?.id || selectedSong.ministryId || groupId}
              userRole={userRole}
              currentUserId={currentUser?.id}
              chordFontFamily={currentUser?.preferences?.chordFontFamily}
              classifications={classifications}
              initialVersionId={routeState.songVersionId}
              backLabel={routeState.fromScheduleId ? 'Voltar para Escala' : 'Repertório'}
              onBack={handleBackFromSong}
              onEdit={userRole === 'admin' ? () => {
                setSongToEdit(selectedSong);
                setShowSongModal(true);
              } : undefined}
              onDelete={userRole === 'admin' ? () => handleDeleteSong(selectedSong.id) : undefined}
              onOpenSmartChord={(chordId) => {
                setSelectedSmartChordId(chordId);
                setMainModule('cifrador');
              }}
              scheduleSequence={scheduleSequence}
              rehearsalManager={rehearsalManager}
              rehearsalSession={rehearsalSession}
              songReadVerified={true}
              onNavigateToRehearsalPackages={() => navigate('/pacotes-ensaio')}
              renderMultitrack={ministryAudioEnabled && SongMultitrack && activeGroup && currentUser
                && (!selectedSong.ministryId || selectedSong.ministryId === activeGroup.id)
                ? (version, multipleVersions) => (
                  <React.Suspense fallback={null}>
                    <SongMultitrack
                      key={JSON.stringify([authGenerationRef.current, currentUser.id, activeGroup.id, userRole, selectedSong.id])}
                      ministryId={activeGroup.id}
                      userId={currentUser.id}
                      isAdmin={userRole === 'admin'}
                      song={{ id: selectedSong.id, title: selectedSong.title, artist: selectedSong.artist || '' }}
                      version={{ id: version.id, name: version.name }}
                      multipleVersions={multipleVersions}
                      onOpen={(recording) => {
                        // The song's history entry keeps the version on screen, so going back returns to it.
                        navigate(pathForSong(selectedSong.id, {
                          versionId: version.id || undefined,
                          fromScheduleId: routeState.fromScheduleId,
                          slotIndex: routeState.scheduleSlot,
                        }), { replace: true });
                        clearDetailSelection();
                        navigate(MINISTRY_AUDIO_LIBRARY_PATH, { state: { audioFromSong: { ministryId: activeGroup.id, recording } } });
                      }}
                    />
                  </React.Suspense>
                )
                : undefined}
            />
          )}

          {selectedFolder && (
            <FolderDetail
              folder={selectedFolder}
              allSongs={songs}
              onBack={handleBackToMain}
              onEdit={userRole === 'admin' ? () => handleOpenEditFolder(selectedFolder) : undefined}
              onAddSong={userRole === 'admin' ? handleAddSongToFolder : undefined}
              onRemoveSong={userRole === 'admin' ? handleRemoveSongFromFolder : undefined}
              onSongSelect={handleSelectSong}
            />
          )}

          {!selectedSong && !selectedFolder && !activeGroup && (
            <div className="empty-state" style={{ minHeight: '240px', display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', textAlign: 'center', padding: '28px 20px' }}>
              <div style={{ fontSize: '3.5rem', marginBottom: '16px' }}>👥</div>
              <h2 style={{ fontSize: '1.5rem', fontWeight: 700, marginBottom: '8px', color: 'var(--text-primary)' }}>Nenhum Ministério Selecionado</h2>
              <p style={{ color: 'var(--text-secondary)', maxWidth: '480px', marginBottom: '24px', lineHeight: 1.5 }}>
                Você ainda não faz parte de nenhum ministério cadastrado. Crie o seu ministério como líder ou digite um código de convite (ex: PR-8X2K) para ingressar.
              </p>
              <div style={{ display: 'flex', gap: '12px', flexWrap: 'wrap', justifyContent: 'center' }}>
                <button className="btn btn-primary" onClick={() => setShowCreateGroupModal(true)} style={{ padding: '12px 24px' }}>
                  <Building2 size={18} /> Criar Meu Ministério
                </button>
                <button className="btn btn-secondary" onClick={() => setShowJoinModal(true)} style={{ padding: '12px 24px' }}>
                  <KeyRound size={18} /> Entrar com Código de Convite
                </button>
              </div>
            </div>
          )}

          {!selectedSong && !selectedFolder && activeGroup && (
            <main style={{ position: 'relative' }}>
              <RestrictedBanner
                summary={subscriptionSummary}
                onNavigateToPlans={() => {
                  clearDetailSelection();
                  navigate('/ministerio/plano');
                }}
              />
              {mainModule === 'dashboard' && (
                <DashboardView
                  currentUser={currentUser}
                  groups={groups}
                  activeGroup={activeGroup}
                  schedules={schedules}
                  userRole={userRole}
                  onSelectGroup={(g) => { if (allowContextChange()) setActiveGroup(g); }}
                  onCreateGroup={() => setShowCreateGroupModal(true)}
                  onJoinGroup={() => setShowJoinModal(true)}
                  onNavigateToRepertoire={() => {
                    setMainModule('repertoire');
                    setActiveTab('songs');
                  }}
                  onNavigateToSchedules={() => {
                    setSelectedSchedule(null);
                    setMainModule('schedules');
                  }}
                  onNavigateToVocal={() => setMainModule('vocal')}
                  onSelectSchedule={(schedule) => {
                    setSelectedSchedule(schedule);
                    navigate(pathForSchedule(schedule.id));
                  }}
                />
              )}
              {mainModule === 'repertoire' && (
                <div className="repertoire-subnav-bar">
                  <div className="repertoire-heading"><h1>Repertório</h1><span>{activeGroup?.name}</span></div>
                  <nav className="tab-bar">
                    <button
                      className={`tab-btn ${activeTab === 'songs' ? 'active' : ''}`}
                      onClick={() => setActiveTab('songs')}
                    >
                      Músicas <span className="badge-count">{counts.songs}</span>
                    </button>
                    <button
                      className={`tab-btn ${activeTab === 'folders' ? 'active' : ''}`}
                      onClick={() => setActiveTab('folders')}
                    >
                      Pastas <span className="badge-count">{counts.folders}</span>
                    </button>
                    <button
                      className={`tab-btn ${activeTab === 'artists' ? 'active' : ''}`}
                      onClick={() => setActiveTab('artists')}
                    >
                      Artistas <span className="badge-count">{counts.artists}</span>
                    </button>
                  </nav>
                </div>
              )}
              {mainModule === 'repertoire' && activeTab === 'songs' && (
                <>
                  <div className="search-filter-row">
                    <div className="search-wrapper">
                      <Search size={18} className="search-icon" />
                      <input
                        type="text"
                        aria-label="Buscar músicas"
                        placeholder="Buscar músicas..."
                        className="search-input"
                        value={search}
                        onChange={(e) => setSearch(e.target.value)}
                      />
                      {search && (
                        <button type="button" aria-label="Limpar busca" className="clear-search-btn" onClick={() => setSearch('')}>
                          ✕
                        </button>
                      )}
                    </div>
                    <div style={{ position: 'relative' }}>
                      <button
                        ref={filterBtnRef}
                        className={`icon-btn ${hasActiveFilters ? 'active' : ''}`}
                        onClick={() => setShowFilters(!showFilters)}
                        title="Filtros"
                        aria-label="Abrir filtros do repertório"
                      >
                        <SlidersHorizontal size={20} />
                        {hasActiveFilters && <span className="repertoire-filter-count">{activeFilterCount}</span>}
                      </button>
                      {showFilters && (
                        <FilterPopover
                          filters={filters}
                          onApply={(newFilters) => setFilters(prev => ({ ...prev, ...newFilters }))}
                          onClose={() => setShowFilters(false)}
                        />
                      )}
                    </div>
                  </div>

                  <div className="repertoire-filter-chips" aria-label="Filtros ativos">
                    {filters.originalKey && <button type="button" aria-pressed="true" onClick={() => setFilters(prev => ({ ...prev, originalKey: null }))}>Tom: {filters.originalKey} ×</button>}
                    {filters.hasYoutube && <button type="button" aria-pressed="true" onClick={() => setFilters(prev => ({ ...prev, hasYoutube: null }))}>Com YouTube ×</button>}
                    {classifications.map(item => <button type="button" key={item.id} aria-pressed={filters.classificationId === item.id} onClick={() => setFilters(prev => ({ ...prev, classificationId: prev.classificationId === item.id ? null : item.id }))}>{item.name}</button>)}
                  </div>
                  {loadingSongs ? (
                    <div className="songs-list">
                      <div className="shimmer song-card-shimmer" />
                      <div className="shimmer song-card-shimmer" />
                      <div className="shimmer song-card-shimmer" />
                    </div>
                  ) : songsError ? (
                    <div className="empty-state" role="alert"><p>{songsError}</p><button className="btn btn-secondary" onClick={() => loadSongs()}>Tentar novamente</button></div>
                  ) : songs.length > 0 ? (
                    <div className="songs-list">
                      {songs.map((song) => (
                        <SongCard key={song.id} song={song} classifications={classifications} onTap={() => handleSelectSong(song)} />
                      ))}
                    </div>
                  ) : (
                    <div className="empty-state">
                      <div className="empty-icon">🎵</div>
                      <div className="empty-title">Nenhuma música encontrada</div>
                      <div className="empty-desc">
                        {search || hasActiveFilters
                          ? 'Tente alterar os termos da busca ou remover os filtros aplicados.'
                          : 'Adicione músicas ao repertório do seu grupo.'}
                      </div>
                    </div>
                  )}

                  {userRole === 'admin' && (
                    <button className="extended-fab" onClick={handleFABClick}>
                      <Plus size={20} />
                      Nova Música
                    </button>
                  )}
                </>
              )}

              {mainModule === 'repertoire' && activeTab === 'folders' && (
                <>
                  {loadingFolders ? (
                    <div className="folders-grid">
                      <div className="shimmer folder-card-shimmer" />
                      <div className="shimmer folder-card-shimmer" />
                    </div>
                  ) : folders.length > 0 ? (
                    <div className="folders-grid">
                      {folders.map((folder) => (
                        <FolderCard
                          key={folder.id}
                          folder={folder}
                          onTap={() => handleSelectFolder(folder)}
                          onEdit={userRole === 'admin' ? (e) => {
                            e.stopPropagation();
                            handleOpenEditFolder(folder);
                          } : undefined}
                          onDelete={userRole === 'admin' ? (e) => handleDeleteFolder(folder.id, e) : undefined}
                        />
                      ))}
                    </div>
                  ) : (
                    <div className="empty-state">
                      <div className="empty-icon">📁</div>
                      <div className="empty-title">Nenhuma pasta cadastrada</div>
                      <div className="empty-desc">Crie pastas para organizar os momentos do culto.</div>
                    </div>
                  )}

                  {userRole === 'admin' && (
                    <button className="extended-fab" onClick={handleFABClick}>
                      <Plus size={20} />
                      Nova Pasta
                    </button>
                  )}
                </>
              )}

              {mainModule === 'repertoire' && activeTab === 'artists' && (
                <>
                  {loadingArtists ? (
                    <div className="artists-list">
                      <div className="shimmer song-card-shimmer" />
                    </div>
                  ) : Object.keys(groupedArtists()).length > 0 ? (
                    <div className="artists-list">
                      {Object.entries(groupedArtists()).map(([letter, groupArtists]) => (
                        <div key={letter}>
                          <div className="artist-group-header">{letter}</div>
                          <div className="artist-group-items">
                            {groupArtists.map((artist) => (
                              <ArtistCard
                                key={artist.id}
                                artist={artist}
                                onDelete={userRole === 'admin' ? () => handleDeleteArtist(artist.id) : undefined}
                              />
                            ))}
                          </div>
                        </div>
                      ))}
                    </div>
                  ) : (
                    <div className="empty-state">
                      <div className="empty-icon">🎤</div>
                      <div className="empty-title">Nenhum artista cadastrado</div>
                      <div className="empty-desc">Cadastre cantores ou ministérios de referência.</div>
                    </div>
                  )}

                  {userRole === 'admin' && (
                    <button className="extended-fab" onClick={handleFABClick}>
                      <Plus size={20} />
                      Novo Artista
                    </button>
                  )}
                </>
              )}

              {mainModule === 'cifrador' && (
                <RoutedSmartChords
                  currentUserId={currentUser?.id}
                  userRole={userRole}
                  ministryId={groupId}
                  initialChordId={selectedSmartChordId || undefined}
                  onInitialChordConsumed={() => setSelectedSmartChordId(null)}
                  chordFontFamily={currentUser?.preferences?.chordFontFamily}
                  onFontPreferenceChange={(font) => {
                    setCurrentUser((prev) => {
                      if (!prev) return prev;
                      if (prev.preferences?.chordFontFamily === font) return prev;
                      return {
                        ...prev,
                        preferences: {
                          ...prev.preferences,
                          chordFontFamily: font,
                        },
                      };
                    });
                  }}
                />
              )}

              {ministryAudioRoute && ministryAudioEnabled && MinistryAudioLibraryView && (
                <React.Suspense fallback={<p role="status">Carregando biblioteca…</p>}>
                  <MinistryAudioLibraryView
                    key={JSON.stringify([authGenerationRef.current, currentUser.id, activeGroup.id, userRole])}
                    ministryId={activeGroup.id}
                    ministryName={activeGroup.name}
                    userId={currentUser.id}
                    isAdmin={userRole === 'admin'}
                    openRecording={audioFromSong?.ministryId === activeGroup.id ? audioFromSong.recording : undefined}
                    backLabel={audioFromSong?.ministryId === activeGroup.id ? 'Voltar à música' : undefined}
                    onBack={() => { if (audioFromSong?.ministryId === activeGroup.id) navigate(-1); else navigate(MODULE_PATHS.ministry); }}
                  />
                </React.Suspense>
              )}

              {mainModule === 'ministry' && activeGroup && currentUser && (!ministryAudioRoute || !ministryAudioEnabled) && (
                <MinistryView
                  activeMinistry={activeGroup}
                  userRole={userRole}
                  currentUserId={currentUser.id}
                  onMinistryUpdated={(updated) => {
                    setGroups((prev) => prev.map((g) => (g.id === updated.id ? { ...g, ...updated } : g)));
                    setActiveGroup((prev) => (prev?.id === updated.id ? { ...prev, ...updated } : prev));
                    showToast(`Ministério "${updated.name}" atualizado!`);
                  }}
                  onMinistryLeft={() => {
                    loadUserGroups();
                    setMainModule('dashboard');
                  }}
                  onMinistryDeleted={() => {
                    loadUserGroups();
                    setMainModule('dashboard');
                  }}
                  onGenerateInvite={() => setShowInviteModal(true)}
                  showToast={showToast}
                  onTeamModalStateChange={setIsTeamModalOpen}
                  section={routeState.ministrySection}
                  onNavigateSection={(section) => navigate(section ? `/ministerio/${section}` : '/ministerio')}
                  onNavigateToVocal={() => setMainModule('vocal')}
                  onNavigateToMinistryAudio={ministryAudioEnabled ? () => navigate(MINISTRY_AUDIO_LIBRARY_PATH) : undefined}
                />
              )}

              {mainModule === 'schedules' && (
                selectedSchedule ? (
                  <ScheduleDetailView
                    schedule={selectedSchedule}
                    groupId={activeGroup?.id}
                    userRole={userRole}
                    currentUserId={currentUser?.id}
                    currentUserName={currentUser?.name}
                    onBack={() => {
                      setSelectedSchedule(null);
                      navigate('/escalas');
                    }}
                    onSelectSong={(song, ctx) =>
                      handleSelectSong(song, {
                        versionId: ctx?.versionId,
                        fromScheduleId: ctx?.scheduleId || selectedSchedule.id,
                        slotIndex: ctx?.slotIndex,
                      })
                    }
                    onEdit={userRole === 'admin' ? () => {
                      setScheduleToEdit(selectedSchedule);
                      setShowCreateScheduleModal(true);
                    } : undefined}
                    onDelete={userRole === 'admin' ? () => {
                      if (!activeGroup || !selectedSchedule) return;
                      const targetSchedule = selectedSchedule;
                      const targetGroupId = activeGroup.id;
                      setPendingConfirm({
                        title: 'Excluir escala',
                        message: `Tem certeza que deseja excluir a escala "${targetSchedule.title}"? Esta ação não poderá ser desfeita.`,
                        confirmLabel: 'Excluir',
                        onConfirm: async () => {
                          try {
                            await api.deleteSchedule(targetSchedule.id, targetGroupId);
                            showToast('Escala excluída com sucesso.');
                            setSelectedSchedule(null);
                            navigate('/escalas');
                            setSchedules((prev) => prev.filter((s) => s.id !== targetSchedule.id));
                          } catch (err: any) {
                            showToast(err.message || 'Erro ao excluir escala.', 'error');
                          }
                        },
                      });
                    } : undefined}
                    onUpdateSchedule={(updatedSchedule) => {
                      setSelectedSchedule(updatedSchedule);
                      setSchedules((prev) => prev.map((s) => (s.id === updatedSchedule.id ? updatedSchedule : s)));
                      showToast('Sua resposta de presença foi salva com sucesso!');
                    }}
                  />
                ) : (
                  <SchedulesView
                    groupId={groupId}
                    userRole={userRole}
                    allSongs={songs}
                    schedules={schedules}
                    onCreateSchedule={() => {
                      setScheduleToEdit(null);
                      setShowCreateScheduleModal(true);
                    }}
                    onSelectSchedule={(schedule) => {
                      setSelectedSchedule(schedule);
                      navigate(pathForSchedule(schedule.id));
                    }}
                  />
                )
              )}
            </main>
          )}
        </div>
      </div>

      {/* Modais Globais */}
      {showSongModal && (
        <SongFormModal
          song={songToEdit}
          artists={artists}
          classifications={classifications}
          onSave={handleSaveSong}
          onClose={() => setShowSongModal(false)}
        />
      )}

      {showFolderModal && (
        <div className="modal-overlay" onClick={() => setShowFolderModal(false)}>
          <div
            ref={folderModalRef}
            className="modal-content"
            role="dialog"
            aria-modal="true"
            aria-labelledby="app-folder-modal-title"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="modal-header">
              <div id="app-folder-modal-title" className="modal-title">
                {folderToEdit ? 'Editar Pasta' : 'Nova Pasta'}
              </div>
              <button type="button" aria-label="Fechar formulário de pasta" className="action-icon-btn" onClick={() => setShowFolderModal(false)}>
                ✕
              </button>
            </div>
            <form onSubmit={handleCreateFolder} className="login-form">
              <div className="form-group">
                <label>Nome da Pasta</label>
                <input
                  type="text"
                  value={folderName}
                  onChange={(e) => setFolderName(e.target.value)}
                  placeholder="Ex: Culto de Domingo, Ceia, Jovens..."
                  className="input-field"
                  required
                />
              </div>
              <div className="form-group">
                <label>Descrição (Opcional)</label>
                <textarea
                  value={folderDesc}
                  onChange={(e) => setFolderDesc(e.target.value)}
                  placeholder="Descreva o propósito ou momento desta pasta..."
                  className="textarea-field"
                />
              </div>
              <div className="form-actions">
                <button type="button" className="btn btn-secondary" onClick={() => setShowFolderModal(false)}>
                  Cancelar
                </button>
                <button type="submit" className="btn btn-primary">
                  {folderToEdit ? 'Salvar Alterações' : 'Criar Pasta'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {showArtistModal && (
        <div className="modal-overlay" onClick={() => setShowArtistModal(false)}>
          <div
            ref={artistModalRef}
            className="modal-content"
            role="dialog"
            aria-modal="true"
            aria-labelledby="app-artist-modal-title"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="modal-header">
              <div id="app-artist-modal-title" className="modal-title">Novo Artista</div>
              <button type="button" aria-label="Fechar formulário de artista" className="action-icon-btn" onClick={() => setShowArtistModal(false)}>
                ✕
              </button>
            </div>
            <form onSubmit={handleCreateArtist} className="login-form">
              <div className="form-group">
                <label>Nome do Artista ou Banda</label>
                <input
                  type="text"
                  value={artistName}
                  onChange={(e) => setArtistName(e.target.value)}
                  placeholder="Ex: Fernandinho, Gabriela Rocha, Hillsong..."
                  className="input-field"
                  required
                  autoFocus
                />
              </div>
              <div className="form-actions">
                <button type="button" className="btn btn-secondary" onClick={() => setShowArtistModal(false)}>
                  Cancelar
                </button>
                <button type="submit" className="btn btn-primary">
                  Criar Artista
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      <JoinGroupModal
        isOpen={showJoinModal}
        onClose={() => setShowJoinModal(false)}
        onSuccess={(newGroup) => {
          loadUserGroups();
          setActiveGroup(newGroup);
          showToast(`Você entrou no ministério "${newGroup.name}"!`);
        }}
      />

      {activeGroup && (
        <InviteCodeModal
          isOpen={showInviteModal}
          groupId={activeGroup.id}
          groupName={activeGroup.name}
          onClose={() => setShowInviteModal(false)}
        />
      )}

      {showCreateGroupModal && (
        <CreateGroupModal
          onClose={() => setShowCreateGroupModal(false)}
          onSuccess={(newGroup) => {
            setGroups((prev) => [...prev, newGroup]);
            setActiveGroup(newGroup);
            showToast(`Ministério "${newGroup.name}" criado com sucesso!`);
          }}
        />
      )}

      {showCreateScheduleModal && activeGroup && (
        <CreateScheduleModal
          key={activeGroup.id}
          groupId={activeGroup.id}
          allSongs={songs}
          currentUserId={currentUser?.id}
          currentUserName={currentUser?.name}
          initialSchedule={scheduleToEdit || undefined}
          onClose={() => {
            setShowCreateScheduleModal(false);
            setScheduleToEdit(null);
          }}
          onSave={async (newScheduleData) => {
            try {
              if (scheduleToEdit?.id) {
                const updated = await api.updateSchedule(activeGroup.id, scheduleToEdit.id, newScheduleData);
                setSchedules((prev) => prev.map((s) => (s.id === updated.id ? updated : s)));
                if (selectedSchedule?.id === updated.id) {
                  setSelectedSchedule(updated);
                }
                showToast(`Escala "${updated.title}" atualizada no banco de dados!`);
              } else {
                const created = await api.createSchedule(activeGroup.id, newScheduleData);
                setSchedules((prev) => [created, ...prev]);
                showToast(`Escala "${created.title}" salva no banco de dados!`);
              }
              setShowCreateScheduleModal(false);
              setScheduleToEdit(null);
            } catch (err: any) {
              showToast(err.message || 'Erro ao salvar escala no banco de dados.', 'error');
            }
          }}
        />
      )}

      <ConfirmDialog
        isOpen={Boolean(pendingConfirm)}
        title={pendingConfirm?.title || ''}
        message={pendingConfirm?.message || ''}
        confirmLabel={pendingConfirm?.confirmLabel || 'Excluir'}
        tone="danger"
        busy={confirmBusy}
        onConfirm={async () => {
          if (!pendingConfirm || confirmBusy) return;
          setConfirmBusy(true);
          try {
            await pendingConfirm.onConfirm();
          } finally {
            setConfirmBusy(false);
            setPendingConfirm(null);
          }
        }}
        onCancel={() => {
          if (!confirmBusy) setPendingConfirm(null);
        }}
      />

      {/* Toast Notifications container */}
      {toastContainer}

      {/* Bottom Navigation para Dispositivos Móveis (< 768px) */}
      {currentUser && !showCreateScheduleModal && !showCreateGroupModal && !showInviteModal && !showJoinModal && !selectedSchedule && !selectedSong && !selectedFolder && !isTeamModalOpen && !showSongModal && (
        <BottomNav
          currentModule={mainModule}
          onSelectModule={(module) => {
            setMainModule(module);
          }}
          upcomingSchedulesCount={schedules.filter((s) => {
            try {
              const [y, m, d] = s.date.split('-').map(Number);
              const dt = new Date(y, m - 1, d);
              dt.setHours(23, 59, 59);
              return dt >= new Date();
            } catch {
              return false;
            }
          }).length}
        />
      )}

      {/* Prompt de Instalação PWA */}
      <InstallPWAPrompt />
    </div>
  );
}
