import React, { useState, useRef, useEffect, useMemo } from 'react';
import { X, ListOrdered, Plus, Users, Eye, EyeOff, CheckSquare, ArrowLeft, Check, LayoutTemplate, Trash2, ChevronRight, Layers, Music, Clock, AlertTriangle, GripVertical } from 'lucide-react';
import { Song, ParticipantConflictResult, PrepEvent } from '../types';
import { api } from '../api';
import { FloatingInput } from './ui/FloatingInput';
import { FloatingTextarea } from './ui/FloatingTextarea';
import { useRepertoireDialog } from './useRepertoireDialog';
import { Avatar } from '../profile/Avatar';
import { todayInFortaleza } from '../utils/today';

export interface ClothingPiece {
  id: string;
  name: string;
  description: string;
  colors: string[];
}

export interface ScheduleItem {
  id: string;
  title: string;
  date: string;
  time: string;
  durationMinutes?: number;
  notes?: string;
  isVisible: boolean;
  colorPalette: string;
  clothingPieces: ClothingPiece[];
  requireConfirmation: boolean;
  participants: Array<{ id: string; name: string; role: string; confirmed?: boolean }>;
  prepEvents?: PrepEvent[];
  songs: Song[];
  timeline: Array<{ id: string; title: string; time?: string; type: string }>;
}

interface ScheduleTemplateItem {
  id: string;
  type: 'song' | 'event';
  title: string;
  description?: string;
  durationSeconds?: number;
  icon?: string;
  order: number;
}

interface ScheduleTemplate {
  id: string;
  name: string;
  items: ScheduleTemplateItem[];
}

interface CreateScheduleModalProps {
  groupId?: string;
  allSongs: Song[];
  currentUserId?: string;
  currentUserName?: string;
  initialSchedule?: Partial<ScheduleItem>;
  onClose: () => void;
  onSave: (schedule: Partial<ScheduleItem>) => void;
}

const EASY_COLORS = [
  { name: 'Preto', hex: '#000000' },
  { name: 'Branco', hex: '#FFFFFF' },
  { name: 'Off-White', hex: '#F8FAFC' },
  { name: 'Cinza Chumbo', hex: '#334155' },
  { name: 'Azul Marinho', hex: '#1E3A8A' },
  { name: 'Bege / Nude', hex: '#FDE68A' },
  { name: 'Marrom', hex: '#78350F' },
  { name: 'Terracota', hex: '#C2410C' },
  { name: 'Verde Oliva', hex: '#3F6212' },
  { name: 'Vinho', hex: '#831843' },
  { name: 'Dourado', hex: '#D97706' },
  { name: 'Rosa Seco', hex: '#BE185D' },
];

function formatTemplateDuration(seconds?: number): string {
  if (!seconds) return '';
  const h = Math.floor(seconds / 3600);
  const m = Math.floor((seconds % 3600) / 60);
  const s = seconds % 60;
  const parts: string[] = [];
  if (h > 0) parts.push(`${h}h`);
  if (m > 0) parts.push(`${m}min`);
  if (s > 0) parts.push(`${s}s`);
  return parts.join(' ');
}

export const CreateScheduleModal: React.FC<CreateScheduleModalProps> = ({
  groupId,
  allSongs,
  currentUserId,
  currentUserName,
  initialSchedule,
  onClose,
  onSave,
}) => {
  // Main form tabs: 'detalhes' | 'participantes' | 'musicas' | 'roteiro'
  const [activeTab, setActiveTab] = useState<'detalhes' | 'participantes' | 'musicas' | 'roteiro'>('detalhes');

  // Sub-pages inside form
  const [showColorPalettePage, setShowColorPalettePage] = useState(false);
  const [showMemberSelectPage, setShowMemberSelectPage] = useState(false);
  const [memberTab, setMemberTab] = useState<'todos' | 'selecionados'>('todos');
  const [showSongSelectPage, setShowSongSelectPage] = useState(false);
  const [showTemplateModal, setShowTemplateModal] = useState(false);

  // Template apply mode: when a template is selected, confirm how to apply it
  const [pendingTemplate, setPendingTemplate] = useState<ScheduleTemplate | null>(null);

  // Real schedule templates from backend
  const [scheduleTemplates, setScheduleTemplates] = useState<ScheduleTemplate[]>([]);
  const [loadingTemplates, setLoadingTemplates] = useState(false);

  // Group members from database
  const [groupMembers, setGroupMembers] = useState<Array<{ id: string; name: string; role: string }>>([]);
  const [loadingMembers, setLoadingMembers] = useState(false);
  // E-mail (sent only to leaders) and photo, by the participant id. Kept apart from the
  // participants, which are saved with the schedule.
  const [memberContacts, setMemberContacts] = useState<Map<string, { memberId: string; email?: string; avatarVersion?: string }>>(new Map());

  // Ministry teams from database
  interface MinistryTeamRef {
    id: string;
    name: string;
    description?: string | null;
    memberIds: string[];
  }
  const [ministryTeams, setMinistryTeams] = useState<MinistryTeamRef[]>([]);
  const [loadingTeams, setLoadingTeams] = useState(false);
  const [showTeamSelectModal, setShowTeamSelectModal] = useState(false);

  // Dress code color palette states
  const [clothingPieces, setClothingPieces] = useState<ClothingPiece[]>(
    initialSchedule?.clothingPieces || []
  );
  const [activePieceIdForColor, setActivePieceIdForColor] = useState<string | null>(null);
  const [colorMode, setColorMode] = useState<'facil' | 'avancado'>('facil');
  const [selectedColorHex, setSelectedColorHex] = useState('#000000');

  // Form Fields State
  const [title, setTitle] = useState(initialSchedule?.title || 'Culto de Domingo');
  const [date, setDate] = useState(initialSchedule?.date || todayInFortaleza());
  const [time, setTime] = useState(initialSchedule?.time || '19:00');
  const [durationMinutes, setDurationMinutes] = useState<number>(
    initialSchedule?.durationMinutes || 120
  );
  const [isCustomDuration, setIsCustomDuration] = useState<boolean>(
    Boolean(
      initialSchedule?.durationMinutes &&
      ![60, 90, 120, 150, 180].includes(initialSchedule.durationMinutes)
    )
  );
  const [notes, setNotes] = useState(initialSchedule?.notes || '');
  const [isVisible, setIsVisible] = useState(initialSchedule?.isVisible !== undefined ? initialSchedule.isVisible : true);
  const [requireConfirmation, setRequireConfirmation] = useState(
    initialSchedule?.requireConfirmation !== undefined ? initialSchedule.requireConfirmation : true
  );

  // Availability Conflicts State
  const [conflictLoading, setConflictLoading] = useState(false);
  const [conflictError, setConflictError] = useState<string | null>(null);
  const [conflictsMap, setConflictsMap] = useState<Map<string, ParticipantConflictResult>>(new Map());
  const conflictGenRef = useRef(0);

  // Lists - Inicialização limpa conforme solicitado
  const [selectedParticipants, setSelectedParticipants] = useState<Array<{ id: string; name: string; role: string }>>(
    initialSchedule?.participants || []
  );
  const [selectedSongs, setSelectedSongs] = useState<Song[]>(initialSchedule?.songs || []);
  const [timelineItems, setTimelineItems] = useState<Array<{ id: string; title: string; time?: string; type: string }>>(
    initialSchedule?.timeline || []
  );

  // Ids of members with an account who are not admins: a private schedule is hidden from them.
  const [nonAdminIds, setNonAdminIds] = useState<Set<string>>(new Set());

  // Drag-and-drop state
  const [dragSongIndex, setDragSongIndex] = useState<number | null>(null);
  const [dragTimelineIndex, setDragTimelineIndex] = useState<number | null>(null);

  const activeGroupIdRef = useRef<string>(groupId || '');
  activeGroupIdRef.current = groupId || '';
  const membersReqRef = useRef<number>(0);
  const templatesReqRef = useRef<number>(0);
  const teamsReqRef = useRef<number>(0);
  const modalRef = useRef<HTMLDivElement>(null);
  const midModalRef = useRef<HTMLDivElement>(null);
  const topModalRef = useRef<HTMLDivElement>(null);

  const hasMidSubModal = Boolean(
    showTeamSelectModal ||
    showMemberSelectPage ||
    showSongSelectPage ||
    (showTemplateModal && !pendingTemplate)
  );
  const hasTopSubModal = Boolean(pendingTemplate || activePieceIdForColor);
  useRepertoireDialog(modalRef, true);
  useRepertoireDialog(midModalRef, hasMidSubModal);
  useRepertoireDialog(topModalRef, hasTopSubModal);

  React.useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      event.preventDefault();
      if (pendingTemplate) {
        setPendingTemplate(null);
      } else if (activePieceIdForColor) {
        setActivePieceIdForColor(null);
      } else if (showTemplateModal) {
        setShowTemplateModal(false);
      } else if (showTeamSelectModal) {
        setShowTeamSelectModal(false);
      } else if (showMemberSelectPage) {
        setShowMemberSelectPage(false);
      } else if (showSongSelectPage) {
        setShowSongSelectPage(false);
      } else if (showColorPalettePage) {
        setShowColorPalettePage(false);
      } else {
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [
    pendingTemplate,
    activePieceIdForColor,
    showTemplateModal,
    showTeamSelectModal,
    showMemberSelectPage,
    showSongSelectPage,
    showColorPalettePage,
    onClose,
  ]);

  // Carregar membros reais do grupo e selecionar APENAS o criador da escala
  React.useEffect(() => {
    setGroupMembers([]);
    setMemberContacts(new Map());
    setNonAdminIds(new Set());
    if (!groupId) {
      setLoadingMembers(false);
      return;
    }
    let active = true;
    const requestedGroupId = groupId;
    const reqId = ++membersReqRef.current;
    setLoadingMembers(true);
    Promise.all([api.getGroupMembers(requestedGroupId), api.getRoles(requestedGroupId)])
      .then(([members, roles]) => {
        if (!active || membersReqRef.current !== reqId || activeGroupIdRef.current !== requestedGroupId) return;
        const rolesMap = new Map<string, { id: string; name: string; icon: string }>();
        (roles || []).forEach((r: any) => rolesMap.set(r.id, r));

        const mappedWithRawUser = (members || []).map((m: any) => {
          const assignedIds: string[] = m.roleIds || m.role_ids || [];
          const memberRoles = assignedIds
            .map((rId) => rolesMap.get(rId))
            .filter(Boolean);

          const roleDisplay = memberRoles.length > 0
            ? memberRoles.map((r) => `${r?.icon || ''} ${r?.name}`.trim()).join(' • ')
            : 'Integrante do Louvor';

          const explicitUserId: string | null = m.userId || m.user_id || null;
          const uId = explicitUserId || m.id;
          return {
            explicitUserId,
            participant: {
              id: uId,
              userId: uId,
              memberId: m.id,
              name: m.name,
              role: roleDisplay,
            },
          };
        });

        const mapped = mappedWithRawUser.map((entry) => entry.participant);
        setGroupMembers(mapped);
        setNonAdminIds(new Set((members || []).flatMap((m: any) =>
          m.role === 'admin' || m.isManual ? [] : [m.id, m.userId || m.user_id].filter(Boolean))));
        setMemberContacts(new Map((members || []).flatMap((m: any) => {
          const contact = { memberId: m.id, email: m.email || undefined, avatarVersion: m.avatarVersion };
          return [m.id, m.userId || m.user_id].filter(Boolean).map((key) => [key, contact] as const);
        })));

        if (!initialSchedule && selectedParticipants.length === 0 && mapped.length > 0) {
          const normalizedCurrentName = currentUserName?.toLowerCase().trim();
          const creatorById = currentUserId
            ? mapped.find((m) => m.userId === currentUserId || m.id === currentUserId)
            : undefined;
          const creatorByName =
            !creatorById && normalizedCurrentName
              ? mappedWithRawUser.find(
                  ({ explicitUserId, participant }) =>
                    (!explicitUserId || !currentUserId || explicitUserId === currentUserId) &&
                    Boolean(participant.name) &&
                    participant.name.toLowerCase().trim() === normalizedCurrentName
                )?.participant
              : undefined;
          const creator = creatorById || creatorByName;

          if (creator) {
            setSelectedParticipants([creator]);
          }
        } else if (mapped.length > 0) {
          // Update selected participants display role to match mapped functions
          setSelectedParticipants((prev) =>
            prev.map((p) => {
              const found = mapped.find((m) => m.id === p.id);
              if (found) {
                return { ...p, role: found.role };
              }
              return p;
            })
          );
        }
      })
      .catch((err) => {
        if (active && membersReqRef.current === reqId && activeGroupIdRef.current === requestedGroupId) {
          console.warn('Erro ao carregar membros do grupo:', err);
        }
      })
      .finally(() => {
        if (active && membersReqRef.current === reqId && activeGroupIdRef.current === requestedGroupId) {
          setLoadingMembers(false);
        }
      });
    return () => {
      active = false;
      membersReqRef.current += 1;
    };
  }, [groupId]);

  // Debounced Availability Conflict Check (300ms) with Generation Token Race Safety
  useEffect(() => {
    if (!groupId || selectedParticipants.length === 0 || !date || !time) {
      conflictGenRef.current += 1;
      setConflictsMap(new Map());
      setConflictLoading(false);
      setConflictError(null);
      return;
    }

    const requestedGroupId = groupId;
    const currentGen = ++conflictGenRef.current;
    setConflictLoading(true);
    setConflictError(null);

    const timer = setTimeout(() => {
      const participantIds = Array.from(
        new Set(selectedParticipants.map((p) => p.id).filter(Boolean))
      ).slice(0, 50);

      api.checkAvailabilityConflicts(requestedGroupId, {
        date,
        time,
        durationMinutes: durationMinutes || 120,
        participantIds,
      })
        .then((res) => {
          if (conflictGenRef.current === currentGen && activeGroupIdRef.current === requestedGroupId) {
            const map = new Map<string, ParticipantConflictResult>();
            (res.conflicts || []).forEach((c) => {
              if (c.participantId) map.set(c.participantId, c);
              if (c.memberId) map.set(c.memberId, c);
            });
            setConflictsMap(map);
            setConflictLoading(false);
            setConflictError(null);
          }
        })
        .catch(() => {
          if (conflictGenRef.current === currentGen && activeGroupIdRef.current === requestedGroupId) {
            setConflictLoading(false);
            setConflictError('Não foi possível verificar a disponibilidade dos integrantes.');
          }
        });
    }, 300);

    return () => {
      clearTimeout(timer);
      conflictGenRef.current += 1;
    };
  }, [groupId, date, time, durationMinutes, selectedParticipants]);

  // Reset modal state if ministry changes
  useEffect(() => {
    setShowColorPalettePage(false);
    setShowMemberSelectPage(false);
    setShowSongSelectPage(false);
    setShowTemplateModal(false);
    setShowTeamSelectModal(false);
    setConflictsMap(new Map());
    setConflictError(null);
  }, [groupId]);

  const conflictsCount = useMemo(() => {
    let count = 0;
    for (const p of selectedParticipants) {
      if (conflictsMap.get(p.id)?.hasConflict) {
        count++;
      }
    }
    return count;
  }, [selectedParticipants, conflictsMap]);

  // Carregar modelos de roteiro do backend
  React.useEffect(() => {
    setScheduleTemplates([]);
    if (!groupId || typeof api.getScheduleTemplates !== 'function') {
      setLoadingTemplates(false);
      return;
    }
    let active = true;
    const requestedGroupId = groupId;
    const reqId = ++templatesReqRef.current;
    setLoadingTemplates(true);
    api.getScheduleTemplates(requestedGroupId)
      .then((templates) => {
        if (!active || templatesReqRef.current !== reqId || activeGroupIdRef.current !== requestedGroupId) return;
        // Map backend response to frontend ScheduleTemplate type
        const mapped: ScheduleTemplate[] = (templates || []).map((t: any) => ({
          id: t.id,
          name: t.name,
          items: ((t.items || []) as any[]).map((it: any, idx: number) => ({
            id: it.id || `item_${idx}`,
            type: it.type || 'event',
            title: it.title,
            description: it.description,
            durationSeconds: it.durationSeconds,
            icon: it.icon,
            order: it.order ?? idx,
          })).sort((a: any, b: any) => a.order - b.order),
        }));
        setScheduleTemplates(mapped);
      })
      .catch((err) => {
        if (active && templatesReqRef.current === reqId && activeGroupIdRef.current === requestedGroupId) {
          console.warn('Erro ao carregar modelos de roteiro:', err);
        }
      })
      .finally(() => {
        if (active && templatesReqRef.current === reqId && activeGroupIdRef.current === requestedGroupId) {
          setLoadingTemplates(false);
        }
      });
    return () => {
      active = false;
      templatesReqRef.current += 1;
    };
  }, [groupId]);

  // Carregar equipes do ministério
  React.useEffect(() => {
    setMinistryTeams([]);
    if (!groupId || typeof api.getTeams !== 'function') {
      setLoadingTeams(false);
      return;
    }
    let active = true;
    const requestedGroupId = groupId;
    const reqId = ++teamsReqRef.current;
    setLoadingTeams(true);
    api.getTeams(requestedGroupId)
      .then((teams: any[]) => {
        if (!active || teamsReqRef.current !== reqId || activeGroupIdRef.current !== requestedGroupId) return;
        setMinistryTeams(
          (teams || []).map((t: any) => ({
            id: t.id,
            name: t.name,
            description: t.description || null,
            memberIds: t.member_ids || t.memberIds || [],
          }))
        );
      })
      .catch((err) => {
        if (active && teamsReqRef.current === reqId && activeGroupIdRef.current === requestedGroupId) {
          console.warn('Erro ao carregar equipes:', err);
        }
      })
      .finally(() => {
        if (active && teamsReqRef.current === reqId && activeGroupIdRef.current === requestedGroupId) {
          setLoadingTeams(false);
        }
      });
    return () => {
      active = false;
      teamsReqRef.current += 1;
    };
  }, [groupId]);

  /**
   * Imports all members of a team into selectedParticipants (deduplication by id/memberId).
   */
  const handleImportTeam = (team: { id: string; name: string; memberIds: string[] }) => {
    const teamParticipants = team.memberIds
      .map((memberId) =>
        groupMembers.find(
          (m) =>
            m.id === memberId ||
            (m as any).userId === memberId ||
            (m as any).memberId === memberId
        )
      )
      .filter((m): m is typeof groupMembers[0] => !!m);

    setSelectedParticipants((prev) => {
      const existing = new Set(
        prev.flatMap((p) => [p.id, (p as any).userId, (p as any).memberId].filter(Boolean))
      );
      const toAdd = teamParticipants.filter(
        (m) => !existing.has(m.id) && !existing.has((m as any).memberId) && !existing.has((m as any).userId)
      );
      return [...prev, ...toAdd];
    });
    setShowTeamSelectModal(false);
  };

  // Vestimentas Piece Card Handlers
  const handleAddPieceCard = () => {
    const newPiece: ClothingPiece = {
      id: Date.now().toString(),
      name: 'Nova Peça de Roupa',
      description: '',
      colors: ['#000000'],
    };
    setClothingPieces([...clothingPieces, newPiece]);
  };

  const handleDeletePieceCard = (id: string) => {
    setClothingPieces(clothingPieces.filter((p) => p.id !== id));
  };

  const handleUpdatePieceField = (id: string, field: 'name' | 'description', value: string) => {
    setClothingPieces(
      clothingPieces.map((piece) => (piece.id === id ? { ...piece, [field]: value } : piece))
    );
  };

  const handleRemoveColorFromPiece = (pieceId: string, colorHex: string) => {
    setClothingPieces(
      clothingPieces.map((piece) => {
        if (piece.id === pieceId) {
          return { ...piece, colors: piece.colors.filter((c) => c !== colorHex) };
        }
        return piece;
      })
    );
  };

  const handleConfirmAddColor = () => {
    if (!activePieceIdForColor) return;
    setClothingPieces(
      clothingPieces.map((piece) => {
        if (piece.id === activePieceIdForColor) {
          if (!piece.colors.includes(selectedColorHex)) {
            return { ...piece, colors: [...piece.colors, selectedColorHex] };
          }
        }
        return piece;
      })
    );
    setActivePieceIdForColor(null);
  };

  // Form helpers
  const handleToggleMember = (member: { id: string; name: string; role: string }) => {
    if (selectedParticipants.some((p) => p.id === member.id)) {
      setSelectedParticipants(selectedParticipants.filter((p) => p.id !== member.id));
    } else {
      setSelectedParticipants([...selectedParticipants, member]);
    }
  };

  /**
   * Re-synchronizes timeline items of type 'Música' with the current selectedSongs list.
   * The Nth song slot in the roteiro gets the Nth selected song's title (or "Música N" as fallback).
   */
  const syncTimelineSongSlots = (
    currentTimeline: Array<{ id: string; title: string; time?: string; type: string }>,
    currentSongs: Song[]
  ): Array<{ id: string; title: string; time?: string; type: string }> => {
    let songSlotIndex = 0;
    return currentTimeline.map((item) => {
      if (item.type === 'Música') {
        const realSong = currentSongs[songSlotIndex];
        songSlotIndex++;
        return {
          ...item,
          title: realSong ? realSong.title : `Música ${songSlotIndex}`,
        };
      }
      return item;
    });
  };

  // Auto-sync roteiro song slots whenever selectedSongs changes:
  // 1. Update titles of existing 'Música' slots with real song names or generic fallback.
  // 2. If selectedSongs has more songs than available slots, append new slots at the end.
  React.useEffect(() => {
    setTimelineItems((prev) => {
      const musicSlotCount = prev.filter((it) => it.type === 'Música').length;
      const songCount = selectedSongs.length;

      // First, sync names on existing slots
      let updated = prev;
      if (musicSlotCount > 0) {
        updated = syncTimelineSongSlots(prev, selectedSongs);
      }

      // Then, if more songs than slots, append the missing ones
      if (songCount > musicSlotCount) {
        const newSlots = selectedSongs.slice(musicSlotCount).map((song, i) => ({
          id: `song_slot_${Date.now()}_${i}`,
          title: song.title,
          time: '',
          type: 'Música' as const,
        }));
        updated = [...updated, ...newSlots];
      }

      return updated;
    });
  }, [selectedSongs]);

  // ── Drag handlers: Songs ──
  const handleSongDragStart = (index: number) => setDragSongIndex(index);
  const handleSongDragOver = (e: React.DragEvent, index: number) => {
    e.preventDefault();
    if (dragSongIndex === null || dragSongIndex === index) return;
    const reordered = [...selectedSongs];
    const [moved] = reordered.splice(dragSongIndex, 1);
    reordered.splice(index, 0, moved);
    setDragSongIndex(index);
    setSelectedSongs(reordered);
  };
  const handleSongDragEnd = () => setDragSongIndex(null);

  // ── Drag handlers: Timeline ──
  const handleTimelineDragStart = (index: number) => setDragTimelineIndex(index);
  const handleTimelineDragOver = (e: React.DragEvent, index: number) => {
    e.preventDefault();
    if (dragTimelineIndex === null || dragTimelineIndex === index) return;
    const reordered = [...timelineItems];
    const [moved] = reordered.splice(dragTimelineIndex, 1);
    reordered.splice(index, 0, moved);
    setDragTimelineIndex(index);
    setTimelineItems(reordered);
  };
  const handleTimelineDragEnd = () => setDragTimelineIndex(null);

  const handleToggleSong = (song: Song) => {
    if (selectedSongs.some((s) => s.id === song.id)) {
      setSelectedSongs(selectedSongs.filter((s) => s.id !== song.id));
    } else {
      const singleVersion =
        !song.versionId && Array.isArray(song.versions) && song.versions.length === 1
          ? song.versions[0]
          : null;
      const normalizedSong: Song = singleVersion
        ? {
            ...song,
            versionId: singleVersion.id,
            versionName: singleVersion.name,
            originalKey: singleVersion.key || song.originalKey,
          }
        : song;
      setSelectedSongs([...selectedSongs, normalizedSong]);
    }
  };

  const handleChangeSongVersion = (songId: string, versionId: string) => {
    setSelectedSongs((prev) =>
      prev.map((s) => {
        if (s.id !== songId) return s;
        if (!versionId) {
          return { ...s, versionId: undefined, versionName: undefined };
        }
        const catalogSong = allSongs.find((c) => c.id === songId);
        const versions = s.versions?.length ? s.versions : catalogSong?.versions || [];
        const matched = versions.find((v) => v.id === versionId);
        if (!matched) return s;
        return {
          ...s,
          versionId: matched.id,
          versionName: matched.name,
          originalKey: matched.key || s.originalKey,
        };
      })
    );
  };

  const handleAddTimelineItem = () => {
    const newItem = {
      id: Date.now().toString(),
      title: 'Novo Momento do Culto',
      time: '10 min',
      type: 'Louvor',
    };
    setTimelineItems([...timelineItems, newItem]);
  };

  /**
   * Converts a real ScheduleTemplate's items into timeline items.
   * Song slots get filled with real songs from selectedSongs in order;
   * surplus song slots become generic "Música X" placeholders.
   * Event items become timeline events with type from icon or 'Evento'.
   */
  const convertTemplateToTimeline = (
    template: ScheduleTemplate
  ): Array<{ id: string; title: string; time?: string; type: string }> => {
    const songs = [...selectedSongs];
    let songSlotIndex = 0;

    return template.items.map((item) => {
      if (item.type === 'song') {
        const realSong = songs[songSlotIndex];
        songSlotIndex++;
        return {
          id: `tl_${Date.now()}_${Math.random().toString(36).substr(2, 4)}`,
          title: realSong ? realSong.title : item.title,
          time: '',
          type: realSong ? 'Música' : 'Música',
        };
      } else {
        // event
        return {
          id: `tl_${Date.now()}_${Math.random().toString(36).substr(2, 4)}`,
          title: item.title,
          time: formatTemplateDuration(item.durationSeconds),
          type: item.icon || 'Evento',
        };
      }
    });
  };

  const handleApplyTemplate = (template: ScheduleTemplate, mode: 'replace' | 'append') => {
    const newItems = convertTemplateToTimeline(template);
    if (mode === 'replace') {
      setTimelineItems(newItems);
    } else {
      setTimelineItems((prev) => [...prev, ...newItems]);
    }
    setPendingTemplate(null);
    setShowTemplateModal(false);
  };

  const handleSaveSchedule = (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    const finalTitle = title.trim() || 'Culto de Louvor';
    const resolvedDuration = Math.max(15, Math.min(1440, durationMinutes || 120));

    onSave({
      id: initialSchedule?.id || Date.now().toString(),
      title: finalTitle,
      date,
      time,
      durationMinutes: resolvedDuration,
      notes,
      isVisible,
      colorPalette: clothingPieces.length > 0 ? clothingPieces[0].colors[0] || 'var(--primary-brand)' : 'var(--primary-brand)',
      clothingPieces,
      requireConfirmation,
      participants: selectedParticipants,
      songs: selectedSongs,
      timeline: timelineItems,
    });
  };

  const hiddenFromCount = selectedParticipants.filter((p) => nonAdminIds.has(p.id)).length;

  return (
    <div className="modal-overlay" onClick={onClose}>
      <div
        ref={modalRef}
        className="schedule-modal-container"
        role="dialog"
        aria-modal="true"
        aria-label={initialSchedule?.id ? 'Editar escala' : 'Nova escala'}
        onClick={(e) => e.stopPropagation()}
      >
        {/* Sub-page 1: Vestimentas / Paleta de Cores Page */}
        {showColorPalettePage ? (
          <div className="schedule-subpage">
            <div className="schedule-subpage-header" style={{ justifyContent: 'space-between' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
                <button className="btn btn-secondary icon-btn-text" style={{ minHeight: '44px', minWidth: '44px', display: 'inline-flex', alignItems: 'center', justifyContent: 'center' }} onClick={() => setShowColorPalettePage(false)}>
                  <ArrowLeft size={18} /> Voltar
                </button>
                <div>
                  <h2 className="schedule-subpage-title">Vestimentas</h2>
                  <span className="schedule-subpage-desc">Defina a paleta de cores por peça de roupa para a equipe.</span>
                </div>
              </div>

              <button className="btn btn-primary" onClick={handleAddPieceCard} style={{ minHeight: '44px', padding: '8px 14px', display: 'inline-flex', alignItems: 'center', gap: '6px' }}>
                <Plus size={16} /> Adicionar
              </button>
            </div>

            {/* Clothing Piece Cards List */}
            <div className="clothing-pieces-list">
              {clothingPieces.map((piece) => (
                <div key={piece.id} className="clothing-piece-card">
                  <div className="clothing-piece-header">
                    <input
                      type="text"
                      className="clothing-piece-name-input"
                      value={piece.name}
                      onChange={(e) => handleUpdatePieceField(piece.id, 'name', e.target.value)}
                      placeholder="Ex: Parte de Cima (Camisa / Blusa)..."
                    />
                    <button
                      type="button"
                      className="action-icon-btn danger"
                      title="Excluir Card"
                      style={{ width: '44px', height: '44px', display: 'inline-flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}
                      onClick={() => handleDeletePieceCard(piece.id)}
                    >
                      <Trash2 size={16} />
                    </button>
                  </div>

                  <div className="form-group" style={{ marginBottom: '12px' }}>
                    <label>Descrição</label>
                    <input
                      type="text"
                      className="input-field"
                      placeholder="Ex: Usar tons terrosos, neutros ou preto social..."
                      value={piece.description}
                      onChange={(e) => handleUpdatePieceField(piece.id, 'description', e.target.value)}
                    />
                  </div>

                  {/* Colors Row */}
                  <div className="clothing-colors-section">
                    <label style={{ fontSize: '0.75rem', fontWeight: 600, color: 'var(--text-secondary)' }}>Cores Selecionadas:</label>
                    <div className="clothing-colors-row">
                      {piece.colors.map((colorHex) => (
                        <button
                          type="button"
                          key={colorHex}
                          className="color-swatch-chip"
                          style={{ backgroundColor: colorHex, borderColor: colorHex === '#FFFFFF' ? '#CBD5E1' : colorHex, minWidth: '44px', minHeight: '44px' }}
                          title={`Remover ${colorHex}`}
                          aria-label={`Remover cor ${colorHex}`}
                          onClick={() => handleRemoveColorFromPiece(piece.id, colorHex)}
                        >
                          <span aria-hidden="true" className="color-swatch-remove">✕</span>
                        </button>
                      ))}

                      <button
                        type="button"
                        className="btn-add-color"
                        style={{ minHeight: '44px', minWidth: '44px', padding: '8px 14px' }}
                        onClick={() => {
                          setActivePieceIdForColor(piece.id);
                          setSelectedColorHex(piece.colors[0] || '#000000');
                        }}
                      >
                        <Plus size={14} /> Adicionar cor
                      </button>
                    </div>
                  </div>
                </div>
              ))}
            </div>

            <div className="schedule-subpage-footer">
              <button
                type="button"
                className="btn btn-primary"
                style={{ width: '100%', minHeight: '44px', padding: '12px' }}
                onClick={() => setShowColorPalettePage(false)}
              >
                Salvar Paleta
              </button>
            </div>
          </div>
        ) : (
          <>
            {/* Unified Sticky Top Chrome (Header + Segmented Tabs) */}
            <div className="schedule-modal-top-chrome">
              <div className="schedule-modal-header">
                <button
                  type="button"
                  className="action-icon-btn"
                  onClick={onClose}
                  title="Cancelar / Fechar"
                  aria-label="Fechar formulário de escala"
                  style={{ width: '44px', height: '44px', display: 'flex', alignItems: 'center', justifyContent: 'center' }}
                >
                  <X size={20} />
                </button>

                <div className="schedule-modal-title">
                  {initialSchedule?.id ? 'Editar Escala' : 'Nova Escala de Louvor'}
                </div>

                <div className="schedule-modal-header-spacer" aria-hidden="true" />
              </div>

              {/* Centralized Main 4 Tabs */}
              <div className="schedule-tabs-wrapper schedule-modal-tabs-wrapper">
                <div className="schedule-tabs" role="tablist" aria-label="Etapas da escala">
                <button
                  type="button"
                  role="tab"
                  aria-selected={activeTab === 'detalhes'}
                  aria-controls="schedule-panel-detalhes"
                  className={`schedule-tab-btn ${activeTab === 'detalhes' ? 'active' : ''}`}
                  onClick={() => setActiveTab('detalhes')}
                >
                  Detalhes
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={activeTab === 'participantes'}
                  aria-controls="schedule-panel-participantes"
                  className={`schedule-tab-btn ${activeTab === 'participantes' ? 'active' : ''}`}
                  onClick={() => setActiveTab('participantes')}
                >
                  Participantes ({selectedParticipants.length})
                  {conflictsCount > 0 && (
                    <span
                      data-testid="tab-conflict-badge"
                      style={{
                        display: 'inline-flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        backgroundColor: 'var(--status-danger-text)',
                        color: 'var(--text-on-accent)',
                        borderRadius: 'var(--shape-control)',
                        padding: '1px 6px',
                        fontSize: '0.7rem',
                        fontWeight: 700,
                        marginLeft: '6px',
                      }}
                      title={`${conflictsCount} participante(s) com indisponibilidade registrada`}
                    >
                      {conflictsCount}
                    </span>
                  )}
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={activeTab === 'musicas'}
                  aria-controls="schedule-panel-musicas"
                  className={`schedule-tab-btn ${activeTab === 'musicas' ? 'active' : ''}`}
                  onClick={() => setActiveTab('musicas')}
                >
                  Músicas ({selectedSongs.length})
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={activeTab === 'roteiro'}
                  aria-controls="schedule-panel-roteiro"
                  className={`schedule-tab-btn ${activeTab === 'roteiro' ? 'active' : ''}`}
                  onClick={() => setActiveTab('roteiro')}
                >
                  Roteiro
                </button>
              </div>
              </div>
            </div>

            <form onSubmit={handleSaveSchedule} className="schedule-form-content">
              {/* TAB 1: DETALHES */}
              {activeTab === 'detalhes' && (
                <div id="schedule-panel-detalhes" role="tabpanel" className="schedule-tab-pane" style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
                  <FloatingInput
                    label="Título da Escala / Culto *"
                    value={title}
                    onChange={(e) => setTitle(e.target.value)}
                    required
                  />

                  <div className="schedule-date-time-grid">
                    <FloatingInput
                      label="Data *"
                      type="date"
                      value={date}
                      onChange={(e) => setDate(e.target.value)}
                      required
                    />
                    <FloatingInput
                      label="Horário *"
                      type="time"
                      value={time}
                      onChange={(e) => setTime(e.target.value)}
                      required
                    />
                  </div>

                  {/* Duração Estimada da Escala */}
                  <div className="form-group" style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                    <label style={{ fontSize: '0.8125rem', fontWeight: 600, color: 'var(--text-secondary)', display: 'flex', alignItems: 'center', gap: '6px' }}>
                      <Clock size={16} /> Duração Estimada da Escala
                    </label>
                    <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px', alignItems: 'center' }}>
                      {[
                        { label: '1h', minutes: 60 },
                        { label: '1h30', minutes: 90 },
                        { label: '2h', minutes: 120 },
                        { label: '2h30', minutes: 150 },
                        { label: '3h', minutes: 180 },
                      ].map((preset) => (
                        <button
                          key={preset.minutes}
                          type="button"
                          className={`btn ${durationMinutes === preset.minutes && !isCustomDuration ? 'btn-primary' : 'btn-secondary'}`}
                          style={{ minHeight: '44px', minWidth: '54px', padding: '8px 12px', fontSize: '0.875rem' }}
                          onClick={() => {
                            setDurationMinutes(preset.minutes);
                            setIsCustomDuration(false);
                          }}
                        >
                          {preset.label}
                        </button>
                      ))}
                      <button
                        type="button"
                        className={`btn ${isCustomDuration ? 'btn-primary' : 'btn-secondary'}`}
                        style={{ minHeight: '44px', padding: '8px 12px', fontSize: '0.875rem' }}
                        onClick={() => setIsCustomDuration(true)}
                      >
                        Personalizado
                      </button>
                      {isCustomDuration && (
                        <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                          <input
                            type="number"
                            min={15}
                            max={1440}
                            step={5}
                            value={durationMinutes === 0 ? '' : durationMinutes}
                            onChange={(e) => {
                              const raw = e.target.value;
                              if (raw === '') {
                                setDurationMinutes(0);
                                return;
                              }
                              const val = parseInt(raw, 10);
                              if (!isNaN(val)) {
                                setDurationMinutes(val);
                              }
                            }}
                            onBlur={() => {
                              setDurationMinutes((prev) => Math.max(15, Math.min(1440, prev || 120)));
                            }}
                            className="input-field"
                            style={{ width: '90px', minHeight: '44px', textAlign: 'center' }}
                            aria-label="Duração em minutos"
                          />
                          <span style={{ fontSize: '0.8125rem', color: 'var(--text-secondary)' }}>min (15 a 1440)</span>
                        </div>
                      )}
                    </div>
                  </div>

                  <FloatingTextarea
                    label="Observações / Orientações para a Equipe"
                    value={notes}
                    onChange={(e) => setNotes(e.target.value)}
                  />

                  {/* Actions Grid inside Detalhes */}
                  <div className="schedule-detalhes-actions-grid">
                    {/* Paleta de Cores Button */}
                    <button
                      type="button"
                      className="schedule-action-card"
                      onClick={() => setShowColorPalettePage(true)}
                    >
                      <div className="schedule-action-card-left">
                        <div className="color-palette-dot" style={{ backgroundColor: clothingPieces[0]?.colors[0] || 'var(--primary-brand)' }} />
                        <div>
                          <div className="schedule-action-card-title">Paleta de Cores & Vestimentas</div>
                          <div className="schedule-action-card-sub">{clothingPieces.length} peça(s) configurada(s)</div>
                        </div>
                      </div>
                      <ChevronRight size={18} className="schedule-action-card-arrow" />
                    </button>

                    {/* Ir para Roteiro Button */}
                    <button
                      type="button"
                      className="schedule-action-card"
                      onClick={() => setActiveTab('roteiro')}
                    >
                      <div className="schedule-action-card-left">
                        <div className="dashboard-card-icon cyan" style={{ width: '32px', height: '32px' }}>
                          <ListOrdered size={16} />
                        </div>
                        <div>
                          <div className="schedule-action-card-title">Roteiro do Culto</div>
                          <div className="schedule-action-card-sub">{timelineItems.length} momento(s)</div>
                        </div>
                      </div>
                      <ChevronRight size={18} className="schedule-action-card-arrow" />
                    </button>
                  </div>

                  {/* Toggles Alinhados */}
                  <div
                    style={{
                      display: 'flex',
                      flexDirection: 'column',
                      marginTop: '16px',
                      padding: '16px',
                      backgroundColor: 'var(--surface-variant)',
                      border: '1px solid var(--border-color)',
                      borderRadius: 'var(--shape-list)',
                      gap: '12px',
                    }}
                  >
                    {/* Toggle 1: Visibilidade */}
                    <button
                      type="button"
                      aria-pressed={isVisible}
                      onClick={() => setIsVisible(!isVisible)}
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        gap: '12px',
                        cursor: 'pointer',
                        padding: '4px 0',
                        userSelect: 'none',
                        width: '100%',
                        border: 'none',
                        background: 'transparent',
                        color: 'inherit',
                        textAlign: 'left',
                      }}
                    >
                      <div style={{ display: 'flex', alignItems: 'center', gap: '12px', flex: 1, minWidth: 0 }}>
                        <div
                          style={{
                            width: '36px',
                            height: '36px',
                            borderRadius: 'var(--shape-control)',
                            backgroundColor: 'var(--status-info-bg)',
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'center',
                            flexShrink: 0,
                            color: 'var(--primary-light)',
                          }}
                        >
                          {isVisible ? <Eye size={18} /> : <EyeOff size={18} />}
                        </div>
                        <div style={{ flex: 1, minWidth: 0 }}>
                          <div style={{ fontWeight: 600, fontSize: '0.9rem', color: 'var(--text-primary)' }}>
                            Visibilidade da Escala
                          </div>
                          <div style={{ fontSize: '0.78rem', color: 'var(--text-secondary)', marginTop: '2px' }}>
                            {isVisible ? 'Visível para todos os membros do ministério' : 'Privado (apenas para admins)'}
                          </div>
                        </div>
                      </div>

                      {/* Switch */}
                      <div
                        style={{
                          width: '46px',
                          height: '26px',
                          borderRadius: '13px',
                          backgroundColor: isVisible ? 'var(--primary-color)' : 'var(--border-color)',
                          padding: '3px',
                          transition: 'background-color 0.2s ease',
                          display: 'flex',
                          alignItems: 'center',
                          flexShrink: 0,
                        }}
                      >
                        <div
                          style={{
                            width: '20px',
                            height: '20px',
                            borderRadius: '50%',
                            backgroundColor: isVisible ? 'var(--text-on-accent)' : '#FFFFFF',
                            transform: isVisible ? 'translateX(20px)' : 'translateX(0)',
                            transition: 'transform 0.2s ease',
                            boxShadow: 'var(--shadow-elevated)',
                          }}
                        />
                      </div>
                    </button>

                    <div style={{ height: '1px', backgroundColor: 'var(--divider-color)' }} />

                    {/* Toggle 2: Solicitar confirmação */}
                    <button
                      type="button"
                      aria-pressed={requireConfirmation}
                      onClick={() => setRequireConfirmation(!requireConfirmation)}
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        gap: '12px',
                        cursor: 'pointer',
                        padding: '4px 0',
                        userSelect: 'none',
                        width: '100%',
                        border: 'none',
                        background: 'transparent',
                        color: 'inherit',
                        textAlign: 'left',
                      }}
                    >
                      <div style={{ display: 'flex', alignItems: 'center', gap: '12px', flex: 1, minWidth: 0 }}>
                        <div
                          style={{
                            width: '36px',
                            height: '36px',
                            borderRadius: 'var(--shape-control)',
                            backgroundColor: 'var(--status-info-bg)',
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'center',
                            flexShrink: 0,
                            color: 'var(--primary-light)',
                          }}
                        >
                          <CheckSquare size={18} />
                        </div>
                        <div style={{ flex: 1, minWidth: 0 }}>
                          <div style={{ fontWeight: 600, fontSize: '0.9rem', color: 'var(--text-primary)' }}>
                            Solicitar confirmação dos participantes
                          </div>
                          <div style={{ fontSize: '0.78rem', color: 'var(--text-secondary)', marginTop: '2px' }}>
                            Envia notificação solicitando aceite da presença dos voluntários
                          </div>
                        </div>
                      </div>

                      {/* Switch */}
                      <div
                        style={{
                          width: '46px',
                          height: '26px',
                          borderRadius: '13px',
                          backgroundColor: requireConfirmation ? 'var(--primary-color)' : 'var(--border-color)',
                          padding: '3px',
                          transition: 'background-color 0.2s ease',
                          display: 'flex',
                          alignItems: 'center',
                          flexShrink: 0,
                        }}
                      >
                        <div
                          style={{
                            width: '20px',
                            height: '20px',
                            borderRadius: '50%',
                            backgroundColor: requireConfirmation ? 'var(--text-on-accent)' : '#FFFFFF',
                            transform: requireConfirmation ? 'translateX(20px)' : 'translateX(0)',
                            transition: 'transform 0.2s ease',
                            boxShadow: 'var(--shadow-elevated)',
                          }}
                        />
                      </div>
                    </button>
                  </div>
                </div>
              )}

              {/* TAB 2: PARTICIPANTES */}
              {activeTab === 'participantes' && (
                <div id="schedule-panel-participantes" role="tabpanel" className="schedule-tab-pane">
                  <div className="schedule-subactions-row">
                    <button
                      type="button"
                      className="btn btn-primary"
                      style={{ minHeight: '44px', display: 'inline-flex', alignItems: 'center', gap: '6px' }}
                      onClick={() => setShowMemberSelectPage(true)}
                    >
                      <Plus size={16} /> Adicionar
                    </button>
                    <button
                      type="button"
                      className="btn btn-secondary"
                      style={{ minHeight: '44px', display: 'inline-flex', alignItems: 'center', gap: '6px' }}
                      onClick={() => setShowTeamSelectModal(true)}
                    >
                      <Users size={16} /> Equipes
                    </button>
                  </div>

                  {/* Availability Conflict Banners */}
                  {conflictLoading && (
                    <div
                      data-testid="conflict-loading-indicator"
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        gap: '8px',
                        padding: '8px 12px',
                        borderRadius: 'var(--shape-control)',
                        backgroundColor: 'var(--surface-variant)',
                        fontSize: '0.8125rem',
                        color: 'var(--text-secondary)',
                        margin: '10px 0',
                      }}
                    >
                      <Clock size={14} className="animate-spin" /> Verificando disponibilidade dos integrantes...
                    </div>
                  )}

                  {conflictError && (
                    <div
                      data-testid="conflict-error-banner"
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        gap: '8px',
                        padding: '10px 14px',
                        borderRadius: 'var(--shape-control)',
                        backgroundColor: 'var(--status-warning-bg)',
                        color: 'var(--warning-color)',
                        fontSize: '0.8125rem',
                        margin: '10px 0',
                        border: '1px solid var(--status-warning-border)',
                      }}
                    >
                      <AlertTriangle size={16} style={{ flexShrink: 0 }} />
                      <span>{conflictError} O salvamento da escala continua disponível normalmente.</span>
                    </div>
                  )}

                  {!conflictError && conflictsCount > 0 && (
                    <div
                      data-testid="conflict-warning-banner"
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        gap: '10px',
                        padding: '10px 14px',
                        borderRadius: 'var(--shape-control)',
                        backgroundColor: 'var(--status-danger-bg)',
                        color: 'var(--status-danger-text)',
                        fontSize: '0.8125rem',
                        margin: '10px 0',
                        border: '1px solid var(--status-danger-border)',
                      }}
                    >
                      <AlertTriangle size={16} style={{ flexShrink: 0 }} />
                      <span>
                        <strong>Aviso de Disponibilidade:</strong> {conflictsCount} integrante(s) possui(em) indisponibilidade declarada para o horário desta escala. Esta indicação é apenas um alerta e não impede o salvamento.
                      </span>
                    </div>
                  )}

                  {selectedParticipants.length > 0 ? (
                    <div className="schedule-items-list">
                      {selectedParticipants.map((member) => {
                        const conflict = conflictsMap.get(member.id);
                        const hasConflict = Boolean(conflict?.hasConflict);
                        return (
                          <div key={member.id} className="schedule-member-item">
                            <Avatar name={member.name} memberId={memberContacts.get(member.id)?.memberId} version={memberContacts.get(member.id)?.avatarVersion} className="dashboard-item-avatar" />
                            <div className="dashboard-item-info">
                              <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                                <span className="dashboard-item-title">{member.name}</span>
                                {hasConflict && (
                                  <span
                                    data-testid={`conflict-badge-${member.id}`}
                                    style={{
                                      display: 'inline-flex',
                                      alignItems: 'center',
                                      gap: '4px',
                                      padding: '2px 8px',
                                      borderRadius: 'var(--shape-control)',
                                      fontSize: '0.75rem',
                                      fontWeight: 600,
                                      backgroundColor: 'var(--status-danger-bg)',
                                      color: 'var(--status-danger-text)',
                                      border: '1px solid var(--status-danger-border)',
                                    }}
                                    title="Integrante possui indisponibilidade registrada para este horário"
                                  >
                                    <AlertTriangle size={12} />
                                    Indisponível
                                  </span>
                                )}
                              </div>
                              {memberContacts.get(member.id)?.email && <div className="person-email">{memberContacts.get(member.id)!.email}</div>}
                              <div className="dashboard-item-desc">{member.role}</div>
                            </div>
                            <button
                              type="button"
                              className="action-icon-btn danger"
                              aria-label={`Remover participante ${member.name}`}
                              style={{ width: '44px', height: '44px', display: 'inline-flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}
                              onClick={() => setSelectedParticipants(selectedParticipants.filter((p) => p.id !== member.id))}
                            >
                              <Trash2 size={16} />
                            </button>
                          </div>
                        );
                      })}
                    </div>
                  ) : (
                    <div className="empty-state">
                      <div className="empty-icon">👥</div>
                      <div className="empty-title">Nenhum integrante adicionado</div>
                      <div className="empty-desc">Clique no botão "+ Adicionar" para escalar os membros do ministério.</div>
                    </div>
                  )}
                </div>
              )}

              {/* TAB 3: MÚSICAS */}
              {activeTab === 'musicas' && (
                <div id="schedule-panel-musicas" role="tabpanel" className="schedule-tab-pane">
                  <div className="schedule-subactions-row">
                    <button
                      type="button"
                      className="btn btn-primary"
                      style={{ minHeight: '44px', display: 'inline-flex', alignItems: 'center', gap: '6px' }}
                      onClick={() => setShowSongSelectPage(true)}
                    >
                      <Plus size={16} /> Adicionar Música
                    </button>
                  </div>

                  {selectedSongs.length > 0 ? (
                    <div className="schedule-items-list">
                      {selectedSongs.map((song, index) => {
                        const catalogSong = allSongs.find((c) => c.id === song.id);
                        const availableVersions =
                          (song.versions && song.versions.length > 0
                            ? song.versions
                            : catalogSong?.versions) || [];
                        return (
                        <div
                          key={song.id}
                          className={`schedule-song-item draggable-row ${dragSongIndex === index ? 'dragging' : ''}`}
                          draggable
                          onDragStart={() => handleSongDragStart(index)}
                          onDragOver={(e) => handleSongDragOver(e, index)}
                          onDragEnd={handleSongDragEnd}
                        >
                          <div className="drag-grip" title="Arraste para reordenar" style={{ width: '44px', height: '44px', minWidth: '44px', minHeight: '44px', display: 'flex', alignItems: 'center', justifyContent: 'center', cursor: 'grab', touchAction: 'none', flexShrink: 0 }}>
                            <GripVertical size={16} />
                          </div>
                          <div className="schedule-song-index">{index + 1}</div>
                          <div className="dashboard-item-info">
                            <div className="dashboard-item-title">
                              {song.title}
                              {song.versionName && (
                                <span className="schedule-song-version-badge">
                                  {song.versionName}
                                </span>
                              )}
                            </div>
                            <div className="dashboard-item-desc">
                              {song.artistName || 'Artista Não Informado'} • Tom: {song.originalKey || 'N/I'}
                            </div>
                            {availableVersions.length > 1 && (
                              <div className="schedule-song-version-row">
                                <select
                                  className="schedule-song-version-select"
                                  aria-label={`Versão de ${song.title}`}
                                  value={song.versionId || ''}
                                  onChange={(e) => handleChangeSongVersion(song.id, e.target.value)}
                                >
                                  <option value="">Versão padrão do repertório</option>
                                  {availableVersions.map((ver) => (
                                    <option key={ver.id} value={ver.id}>
                                      Versão: {ver.name}{ver.key ? ` (${ver.key})` : ''}
                                    </option>
                                  ))}
                                </select>
                              </div>
                            )}
                          </div>
                          <button
                            type="button"
                            className="action-icon-btn danger"
                            aria-label={`Remover música ${song.title}`}
                            style={{ width: '44px', height: '44px', display: 'inline-flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}
                            onClick={() => setSelectedSongs(selectedSongs.filter((s) => s.id !== song.id))}
                          >
                            <Trash2 size={16} />
                          </button>
                        </div>
                        );
                      })}
                    </div>
                  ) : (
                    <div className="empty-state">
                      <div className="empty-icon">🎵</div>
                      <div className="empty-title">Nenhuma música escalada</div>
                      <div className="empty-desc">Selecione músicas do repertório do ministério para este culto.</div>
                    </div>
                  )}
                </div>
              )}

              {/* TAB 4: ROTEIRO */}
              {activeTab === 'roteiro' && (
                <div id="schedule-panel-roteiro" role="tabpanel" className="schedule-tab-pane">
                  <div className="schedule-subactions-row">
                    <button
                      type="button"
                      className="btn btn-primary"
                      style={{ minHeight: '44px', display: 'inline-flex', alignItems: 'center', gap: '6px' }}
                      onClick={handleAddTimelineItem}
                    >
                      <Plus size={16} /> Evento
                    </button>
                    <button
                      type="button"
                      className="btn btn-secondary"
                      style={{ minHeight: '44px', display: 'inline-flex', alignItems: 'center', gap: '6px' }}
                      onClick={() => setShowTemplateModal(true)}
                    >
                      <LayoutTemplate size={16} /> Modelos
                    </button>
                  </div>

                  <div className="schedule-items-list">
                    {timelineItems.map((item, idx) => (
                      <div
                        key={item.id}
                        className={`schedule-timeline-item draggable-row ${dragTimelineIndex === idx ? 'dragging' : ''}`}
                        draggable
                        onDragStart={() => handleTimelineDragStart(idx)}
                        onDragOver={(e) => handleTimelineDragOver(e, idx)}
                        onDragEnd={handleTimelineDragEnd}
                      >
                        <div className="drag-grip" title="Arraste para reordenar" style={{ width: '44px', height: '44px', minWidth: '44px', minHeight: '44px', display: 'flex', alignItems: 'center', justifyContent: 'center', cursor: 'grab', touchAction: 'none', flexShrink: 0 }}>
                          <GripVertical size={16} />
                        </div>
                        <div className="schedule-timeline-dot" />
                        <div className="dashboard-item-info">
                          <input
                            type="text"
                            className="schedule-timeline-input"
                            value={item.title}
                            onChange={(e) => {
                              const updated = [...timelineItems];
                              updated[idx].title = e.target.value;
                              setTimelineItems(updated);
                            }}
                          />
                          <div className="schedule-timeline-meta">
                            <span>Tipo: {item.type}</span>
                            {item.time && <span>• Duração: {item.time}</span>}
                          </div>
                        </div>
                        <button
                          type="button"
                          className="action-icon-btn danger"
                          aria-label={`Remover evento ${item.title || idx + 1}`}
                          style={{ width: '44px', height: '44px', display: 'inline-flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}
                          onClick={() => setTimelineItems(timelineItems.filter((t) => t.id !== item.id))}
                        >
                          <Trash2 size={16} />
                        </button>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </form>

            {/* Modal Footer Actions */}
            {!isVisible && hiddenFromCount > 0 && (
              <p role="status" className="schedule-private-warning">
                {hiddenFromCount === 1
                  ? 'Escala privada: 1 participante não é administrador e não verá esta escala nem poderá confirmar presença.'
                  : `Escala privada: ${hiddenFromCount} participantes não são administradores e não verão esta escala nem poderão confirmar presença.`}
              </p>
            )}

            <div className="schedule-modal-footer">
              <button type="button" className="btn btn-secondary" style={{ minHeight: '44px' }} onClick={onClose}>
                Cancelar
              </button>
              <button type="button" className="btn btn-primary" style={{ minHeight: '44px' }} onClick={() => handleSaveSchedule()}>
                Salvar Escala
              </button>
            </div>
          </>
        )}

        {/* Modal: Adicionar Cor (Fácil vs Avançado) */}
        {activePieceIdForColor && (
          <div className="modal-overlay" style={{ zIndex: 1200 }}>
            <div ref={topModalRef} className="modal-content schedule-submodal-content" role="dialog" aria-modal="true" aria-label="Adicionar cor" style={{ maxWidth: '440px', maxHeight: '85vh', display: 'flex', flexDirection: 'column', overflowY: 'auto' }}>
              <div className="modal-header">
                <div className="modal-title">Adicionar Cor</div>
            <button aria-label="Fechar seleção de cores" className="action-icon-btn" style={{ width: '44px', height: '44px', display: 'flex', alignItems: 'center', justifyContent: 'center' }} onClick={() => setActivePieceIdForColor(null)}>
                  <X size={18} />
                </button>
              </div>

              {/* Mode Tabs (Fácil / Avançado) */}
              <div className="schedule-tabs-wrapper" style={{ margin: '12px 0' }}>
                <div className="schedule-tabs">
                  <button
                    className={`schedule-tab-btn ${colorMode === 'facil' ? 'active' : ''}`}
                    onClick={() => setColorMode('facil')}
                  >
                    Fácil
                  </button>
                  <button
                    className={`schedule-tab-btn ${colorMode === 'avancado' ? 'active' : ''}`}
                    onClick={() => setColorMode('avancado')}
                  >
                    Avançado
                  </button>
                </div>
              </div>

              {colorMode === 'facil' ? (
                <div className="easy-colors-grid">
                  {EASY_COLORS.map((c) => {
                    const isSelected = selectedColorHex.toLowerCase() === c.hex.toLowerCase();
                    return (
                      <div
                        key={c.hex}
                        className={`easy-color-chip ${isSelected ? 'selected' : ''}`}
                        onClick={() => setSelectedColorHex(c.hex)}
                      >
                        <div
                          className="easy-color-circle"
                          style={{ backgroundColor: c.hex, border: c.hex === '#FFFFFF' ? '1px solid #CBD5E1' : 'none' }}
                        />
                        <span className="easy-color-name">{c.name}</span>
                      </div>
                    );
                  })}
                </div>
              ) : (
                <div className="advanced-color-picker">
                  <label className="form-label">Selecione uma cor customizada:</label>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '16px', margin: '12px 0' }}>
                    <input
                      type="color"
                      className="color-picker-input"
                      value={selectedColorHex}
                      onChange={(e) => setSelectedColorHex(e.target.value)}
                    />
                    <input
                      type="text"
                      className="input-field"
                      style={{ width: '120px', textTransform: 'uppercase', fontWeight: 700 }}
                      value={selectedColorHex}
                      onChange={(e) => setSelectedColorHex(e.target.value)}
                    />
                  </div>
                </div>
              )}

              {/* Preview & Select Button */}
              <div className="color-select-preview">
                <div className="color-preview-swatch" style={{ backgroundColor: selectedColorHex }} />
                <span>Cor Selecionada: <strong>{selectedColorHex.toUpperCase()}</strong></span>
              </div>

              <div className="form-actions" style={{ marginTop: '16px' }}>
                <button type="button" className="btn btn-secondary" style={{ minHeight: '44px' }} onClick={() => setActivePieceIdForColor(null)}>
                  Cancelar
                </button>
                <button type="button" className="btn btn-primary" style={{ minHeight: '44px' }} onClick={handleConfirmAddColor}>
                  Selecionar
                </button>
              </div>
            </div>
          </div>
        )}

        {/* Member Selector Modal Overlay */}
        {showMemberSelectPage && (
          <div className="modal-overlay" style={{ zIndex: 1100 }}>
            <div ref={midModalRef} className="modal-content schedule-submodal-content" role="dialog" aria-modal="true" aria-label="Selecionar membros" style={{ maxWidth: '480px' }}>
              <div className="modal-header">
                <div className="modal-title">Selecionar Membros</div>
            <button aria-label="Fechar seleção de participantes" className="action-icon-btn" style={{ width: '44px', height: '44px', display: 'flex', alignItems: 'center', justifyContent: 'center' }} onClick={() => setShowMemberSelectPage(false)}>
                  <X size={18} />
                </button>
              </div>

              <div className="schedule-tabs-wrapper" style={{ margin: '12px 0' }}>
                <div className="schedule-tabs">
                  <button
                    className={`schedule-tab-btn ${memberTab === 'todos' ? 'active' : ''}`}
                    onClick={() => setMemberTab('todos')}
                  >
                    Todos ({groupMembers.length})
                  </button>
                  <button
                    className={`schedule-tab-btn ${memberTab === 'selecionados' ? 'active' : ''}`}
                    onClick={() => setMemberTab('selecionados')}
                  >
                    Selecionados ({selectedParticipants.length})
                  </button>
                </div>
              </div>

              {loadingMembers ? (
                <div className="empty-state" style={{ padding: '20px' }}>
                  <p className="empty-desc">Carregando membros do grupo...</p>
                </div>
              ) : (
                <div className="schedule-items-list" style={{ maxHeight: '320px', overflowY: 'auto' }}>
                  {(memberTab === 'todos' ? groupMembers : selectedParticipants).map((member) => {
                    const isSelected = selectedParticipants.some((p) => p.id === member.id);
                    const conflict = conflictsMap.get(member.id);
                    const hasConflict = Boolean(conflict?.hasConflict);
                    return (
                      <div
                        key={member.id}
                        className={`schedule-member-select-item ${isSelected ? 'selected' : ''}`}
                        onClick={() => handleToggleMember(member)}
                      >
                        <Avatar name={member.name} memberId={memberContacts.get(member.id)?.memberId} version={memberContacts.get(member.id)?.avatarVersion} className="dashboard-item-avatar" />
                        <div className="dashboard-item-info">
                          <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                            <span className="dashboard-item-title">{member.name}</span>
                            {hasConflict && (
                              <span
                                data-testid={`select-conflict-badge-${member.id}`}
                                style={{
                                  display: 'inline-flex',
                                  alignItems: 'center',
                                  gap: '4px',
                                  padding: '2px 8px',
                                  borderRadius: 'var(--shape-control)',
                                  fontSize: '0.75rem',
                                  fontWeight: 600,
                                  backgroundColor: 'var(--status-danger-bg)',
                                  color: 'var(--status-danger-text)',
                                  border: '1px solid var(--status-danger-border)',
                                }}
                                title="Integrante possui indisponibilidade registrada para este horário"
                              >
                                <AlertTriangle size={12} />
                                Indisponível
                              </span>
                            )}
                          </div>
                          {memberContacts.get(member.id)?.email && <div className="person-email">{memberContacts.get(member.id)!.email}</div>}
                          <div className="dashboard-item-desc">{member.role}</div>
                        </div>
                        <div className={`checkbox-circle ${isSelected ? 'checked' : ''}`}>
                          {isSelected && <Check size={14} />}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}

              <div className="form-actions" style={{ marginTop: '16px' }}>
                <button type="button" className="btn btn-primary" style={{ minHeight: '44px', width: '100%', justifyContent: 'center' }} onClick={() => setShowMemberSelectPage(false)}>
                  Concluir Seleção
                </button>
              </div>
            </div>
          </div>
        )}

        {/* Song Selector Modal Overlay */}
        {showSongSelectPage && (
          <div className="modal-overlay" style={{ zIndex: 1100 }}>
            <div ref={midModalRef} className="modal-content schedule-submodal-content" role="dialog" aria-modal="true" aria-label="Selecionar músicas do repertório" style={{ maxWidth: '520px' }}>
              <div className="modal-header">
                <div className="modal-title">Selecionar Músicas do Repertório</div>
            <button aria-label="Fechar seleção de músicas" className="action-icon-btn" style={{ width: '44px', height: '44px', display: 'flex', alignItems: 'center', justifyContent: 'center' }} onClick={() => setShowSongSelectPage(false)}>
                  <X size={18} />
                </button>
              </div>

              <div className="schedule-items-list" style={{ maxHeight: '360px', overflowY: 'auto', margin: '16px 0' }}>
                {allSongs.map((song) => {
                  const isSelected = selectedSongs.some((s) => s.id === song.id);
                  return (
                    <div
                      key={song.id}
                      className={`schedule-member-select-item ${isSelected ? 'selected' : ''}`}
                      onClick={() => handleToggleSong(song)}
                    >
                      <div className="dashboard-item-info">
                        <div className="dashboard-item-title">{song.title}</div>
                        <div className="dashboard-item-desc">{song.artistName || 'Sem Artista'}</div>
                      </div>
                      <div className={`checkbox-circle ${isSelected ? 'checked' : ''}`}>
                        {isSelected && <Check size={14} />}
                      </div>
                    </div>
                  );
                })}
              </div>

              <div className="form-actions">
                <button type="button" className="btn btn-primary" style={{ minHeight: '44px', width: '100%', justifyContent: 'center' }} onClick={() => setShowSongSelectPage(false)}>
                  Concluir ({selectedSongs.length} selecionadas)
                </button>
              </div>
            </div>
          </div>
        )}

        {/* Template Selector Modal Overlay */}
        {showTemplateModal && !pendingTemplate && (
          <div className="modal-overlay" style={{ zIndex: 1100 }} onClick={() => setShowTemplateModal(false)}>
            <div ref={midModalRef} className="modal-content schedule-submodal-content" role="dialog" aria-modal="true" aria-label="Modelos de roteiro" style={{ maxWidth: '500px' }} onClick={(e) => e.stopPropagation()}>
              <div className="modal-header">
                <div className="modal-title" style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                  <Layers size={18} />
                  Modelos de Roteiro
                </div>
            <button aria-label="Fechar modelos de roteiro" className="action-icon-btn" style={{ width: '44px', height: '44px', display: 'flex', alignItems: 'center', justifyContent: 'center' }} onClick={() => setShowTemplateModal(false)}>
                  <X size={18} />
                </button>
              </div>

              {loadingTemplates ? (
                <div style={{ display: 'flex', flexDirection: 'column', gap: '10px', margin: '16px 0' }}>
                  {[1, 2, 3].map((i) => (
                    <div key={i} className="shimmer" style={{ height: '68px', borderRadius: 'var(--shape-control)' }} />
                  ))}
                </div>
              ) : scheduleTemplates.length === 0 ? (
                <div className="empty-state" style={{ minHeight: '180px', margin: '16px 0' }}>
                  <div className="empty-icon">📜</div>
                  <div className="empty-title">Nenhum modelo cadastrado</div>
                  <div className="empty-desc">
                    Crie modelos de roteiro na página do Ministério para reutilizá-los nas escalas.
                  </div>
                </div>
              ) : (
                <>
                  <p style={{ fontSize: '0.82rem', color: 'var(--text-secondary)', margin: '8px 0 14px' }}>
                    Selecione um modelo para preencher o roteiro desta escala.
                    {selectedSongs.length > 0 && (
                      <span style={{ color: 'var(--primary-light)', fontWeight: 600 }}> As {selectedSongs.length} músicas selecionadas serão posicionadas automaticamente nos slots de música do modelo.</span>
                    )}
                  </p>

                  <div className="schedule-items-list" style={{ margin: '0 0 16px', maxHeight: '360px', overflowY: 'auto' }}>
                    {scheduleTemplates.map((tmpl) => {
                      const songsCount = tmpl.items.filter((it) => it.type === 'song').length;
                      const eventsCount = tmpl.items.filter((it) => it.type === 'event').length;
                      return (
                        <div
                          key={tmpl.id}
                          className="template-selector-card"
                          onClick={() => setPendingTemplate(tmpl)}
                        >
                          <div className="template-selector-icon">
                            <Layers size={20} />
                          </div>
                          <div className="dashboard-item-info">
                            <div className="dashboard-item-title">{tmpl.name}</div>
                            <div className="dashboard-item-desc" style={{ display: 'flex', gap: '10px', alignItems: 'center', flexWrap: 'wrap' }}>
                              {songsCount > 0 && (
                                <span style={{ display: 'flex', alignItems: 'center', gap: '3px' }}>
                                  <Music size={11} /> {songsCount} música{songsCount !== 1 ? 's' : ''}
                                </span>
                              )}
                              {eventsCount > 0 && (
                                <span style={{ display: 'flex', alignItems: 'center', gap: '3px' }}>
                                  📅 {eventsCount} evento{eventsCount !== 1 ? 's' : ''}
                                </span>
                              )}
                              <span>• {tmpl.items.length} itens no total</span>
                            </div>
                          </div>
                          <ChevronRight size={16} style={{ color: 'var(--text-tertiary)', flexShrink: 0 }} />
                        </div>
                      );
                    })}
                  </div>
                </>
              )}
            </div>
          </div>
        )}

        {/* Apply Template Confirmation Modal */}
        {pendingTemplate && (
          <div className="modal-overlay" style={{ zIndex: 1200 }} onClick={() => setPendingTemplate(null)}>
            <div ref={topModalRef} className="modal-content schedule-submodal-content" role="dialog" aria-modal="true" aria-label={`Aplicar modelo ${pendingTemplate.name}`} style={{ maxWidth: '420px' }} onClick={(e) => e.stopPropagation()}>
              <div className="modal-header">
                <div className="modal-title">
                  <Layers size={18} />
                  Aplicar "{pendingTemplate.name}"
                </div>
            <button aria-label="Cancelar aplicação do modelo" className="action-icon-btn" style={{ width: '44px', height: '44px', display: 'flex', alignItems: 'center', justifyContent: 'center' }} onClick={() => setPendingTemplate(null)}>
                  <X size={18} />
                </button>
              </div>

              {/* Preview of what will be imported */}
              <div style={{ margin: '12px 0' }}>
                <p style={{ fontSize: '0.82rem', color: 'var(--text-secondary)', marginBottom: '12px', lineHeight: 1.6 }}>
                  Como deseja aplicar este modelo ao roteiro atual?
                </p>

                {/* Preview list */}
                <div style={{ background: 'var(--surface-elevated)', borderRadius: 'var(--shape-control)', padding: '12px', maxHeight: '200px', overflowY: 'auto', marginBottom: '16px' }}>
                  <p style={{ fontSize: '0.73rem', fontWeight: 700, textTransform: 'uppercase', color: 'var(--text-tertiary)', marginBottom: '8px' }}>Prévia do roteiro</p>
                  {(() => {
                    let songIdx = 0;
                    return pendingTemplate.items.map((item, idx) => {
                      let displayTitle = item.title;
                      if (item.type === 'song') {
                        const realSong = selectedSongs[songIdx];
                        displayTitle = realSong ? realSong.title : item.title;
                        songIdx++;
                      }
                      return (
                        <div key={idx} style={{ display: 'flex', alignItems: 'center', gap: '8px', padding: '5px 0', borderBottom: idx < pendingTemplate.items.length - 1 ? '1px solid var(--border-color)' : 'none' }}>
                          <span style={{ fontSize: '1rem' }}>{item.type === 'song' ? '🎵' : (item.icon || '📅')}</span>
                          <span style={{ fontSize: '0.83rem', color: 'var(--text-primary)' }}>{displayTitle}</span>
                          {item.durationSeconds ? (
                            <span style={{ fontSize: '0.72rem', color: 'var(--text-tertiary)', marginLeft: 'auto', display: 'flex', alignItems: 'center', gap: '3px' }}>
                              <Clock size={10} />{formatTemplateDuration(item.durationSeconds)}
                            </span>
                          ) : null}
                        </div>
                      );
                    });
                  })()}
                </div>

                {timelineItems.length > 0 && (
                  <div style={{ display: 'flex', alignItems: 'flex-start', gap: '8px', background: 'var(--status-warning-bg)', borderRadius: 'var(--shape-control)', padding: '10px', border: '1px solid var(--status-warning-border)' }}>
                    <AlertTriangle size={15} style={{ color: 'var(--status-warning-text)', flexShrink: 0, marginTop: '1px' }} />
                    <p style={{ fontSize: '0.8rem', color: 'var(--text-secondary)', margin: 0 }}>
                      O roteiro atual tem <strong style={{ color: 'var(--text-primary)' }}>{timelineItems.length} itens</strong>. Escolha abaixo o que fazer.
                    </p>
                  </div>
                )}
              </div>

              <div className="form-actions" style={{ flexDirection: 'column', gap: '8px' }}>
                {timelineItems.length > 0 && (
                  <button
                    className="btn btn-secondary"
                    style={{ width: '100%', minHeight: '44px', justifyContent: 'center' }}
                    onClick={() => handleApplyTemplate(pendingTemplate, 'append')}
                  >
                    Adicionar ao final do roteiro atual
                  </button>
                )}
                <button
                  className="btn btn-primary"
                  style={{ width: '100%', minHeight: '44px', justifyContent: 'center' }}
                  onClick={() => handleApplyTemplate(pendingTemplate, 'replace')}
                >
                  {timelineItems.length > 0 ? 'Substituir roteiro atual' : 'Aplicar modelo'}
                </button>
              </div>
            </div>
          </div>
        )}

        {/* Team Selector Modal */}
        {showTeamSelectModal && (
          <div className="modal-overlay" style={{ zIndex: 1100 }} onClick={() => setShowTeamSelectModal(false)}>
            <div ref={midModalRef} className="modal-content schedule-submodal-content" role="dialog" aria-modal="true" aria-label="Importar equipe" style={{ maxWidth: '460px' }} onClick={(e) => e.stopPropagation()}>
              <div className="modal-header">
                <div className="modal-title" style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                  <Users size={18} />
                  Importar Equipe
                </div>
            <button aria-label="Fechar seleção de equipe" className="action-icon-btn" style={{ width: '44px', height: '44px', display: 'flex', alignItems: 'center', justifyContent: 'center' }} onClick={() => setShowTeamSelectModal(false)}>
                  <X size={18} />
                </button>
              </div>

              <p style={{ fontSize: '0.82rem', color: 'var(--text-secondary)', margin: '8px 0 14px', lineHeight: 1.6 }}>
                Selecione uma equipe para adicionar todos os seus integrantes como participantes da escala.
                Membros já adicionados não serão duplicados.
              </p>

              {loadingTeams || loadingMembers ? (
                <div style={{ display: 'flex', flexDirection: 'column', gap: '10px', margin: '8px 0 16px' }}>
                  {[1, 2, 3].map((i) => (
                    <div key={i} className="shimmer" style={{ height: '64px', borderRadius: 'var(--shape-control)' }} />
                  ))}
                </div>
              ) : ministryTeams.length === 0 ? (
                <div className="empty-state" style={{ minHeight: '160px', margin: '8px 0 16px' }}>
                  <div className="empty-icon">👥</div>
                  <div className="empty-title">Nenhuma equipe cadastrada</div>
                  <div className="empty-desc">
                    Crie equipes na página do Ministério para importá-las nas escalas.
                  </div>
                </div>
              ) : (
                <div className="schedule-items-list" style={{ margin: '8px 0 16px', maxHeight: '360px', overflowY: 'auto' }}>
                  {ministryTeams.map((team) => {
                    const membersInTeam = team.memberIds
                      .map((mid) =>
                        groupMembers.find(
                          (m) =>
                            m.id === mid ||
                            (m as any).userId === mid ||
                            (m as any).memberId === mid
                        )
                      )
                      .filter(Boolean);
                    const alreadyAdded = membersInTeam.filter((m) =>
                      m &&
                      selectedParticipants.some(
                        (p) =>
                          p.id === m.id ||
                          p.id === (m as any).memberId ||
                          (p as any).userId === m.id ||
                          ((p as any).memberId && (p as any).memberId === (m as any).memberId)
                      )
                    ).length;
                    const newCount = membersInTeam.length - alreadyAdded;

                    return (
                      <div
                        key={team.id}
                        className="template-selector-card"
                        onClick={() => handleImportTeam(team)}
                      >
                        <div className="template-selector-icon">
                          <Users size={20} />
                        </div>
                        <div className="dashboard-item-info">
                          <div className="dashboard-item-title">{team.name}</div>
                          <div className="dashboard-item-desc" style={{ display: 'flex', gap: '10px', flexWrap: 'wrap', alignItems: 'center' }}>
                            <span>{membersInTeam.length} integrante{membersInTeam.length !== 1 ? 's' : ''}</span>
                            {alreadyAdded > 0 && (
                              <span style={{ color: 'var(--text-tertiary)' }}>
                                • {alreadyAdded} já escalado{alreadyAdded !== 1 ? 's' : ''}
                              </span>
                            )}
                            {newCount > 0 && (
                              <span style={{ color: 'var(--primary-light)', fontWeight: 600 }}>
                                + {newCount} novo{newCount !== 1 ? 's' : ''}
                              </span>
                            )}
                          </div>
                          {team.description && (
                            <div style={{ fontSize: '0.75rem', color: 'var(--text-tertiary)', marginTop: '2px' }}>
                              {team.description}
                            </div>
                          )}
                        </div>
                        <ChevronRight size={16} style={{ color: 'var(--text-tertiary)', flexShrink: 0 }} />
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
