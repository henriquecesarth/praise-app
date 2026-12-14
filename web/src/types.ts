export type MinistryRole = 'admin' | 'member';
export type GroupRole = MinistryRole;

export interface ReportRate {
  confirmed: number;
  declined: number;
  /** `total - confirmed - declined` is "sem resposta". */
  total: number;
}

export interface LeaderReport {
  from: string;
  to: string;
  truncated: boolean;
  totalSchedules: number;
  /** People with an account first, then people without one; each group by name. */
  confirmations: Array<
    { id: string; name: string; noAccount: boolean; roles: string[]; schedule: ReportRate } & Record<PrepEventType, ReportRate>
  >;
  participation: Array<{ name: string; total: number; roles: Array<{ name: string; count: number }> }>;
  roles: Array<{ role: string; people: Array<{ name: string; count: number }> }>;
  songs: Array<{ title: string; artist: string; count: number }>;
  artists: Array<{ name: string; count: number }>;
  classifications: Array<{ name: string; count: number }>;
}

/** `not_asked`: the schedule did not ask this person to confirm anything. */
export type ReportItemStatus = 'confirmed' | 'declined' | 'pending' | 'not_asked';

export interface PersonReport extends Record<PrepEventType | 'schedule', ReportRate> {
  from: string;
  to: string;
  truncated: boolean;
  person: { id: string; name: string; noAccount: boolean; roles: string[] };
  timesScheduled: number;
  /** Oldest first. */
  history: Array<{
    scheduleId: string;
    title: string;
    date: string;
    roles: string[];
    status: ReportItemStatus;
    events: Array<{ type: PrepEventType; date: string; status: ReportItemStatus }>;
  }>;
  songs: Array<{ title: string; artist: string; count: number }>;
}

export interface DevotionalInput {
  title: string;
  body: string;
  bibleRef: string;
  linkUrl: string;
  weekStart: string;
}

export interface Devotional extends DevotionalInput {
  id: string;
}

export type PrepEventType = 'rehearsal' | 'run_through' | 'alignment';

export interface PrepEvent {
  type: PrepEventType;
  date: string;
  time: string;
  location: string;
  responses: Record<string, { status: 'confirmed' | 'declined'; updated_at: string }>;
}

export interface Ministry {
  id: string;
  name: string;
  slug?: string;
  ownerUserId: string;
  subscriptionStatus: 'trialing' | 'active' | 'past_due' | 'canceled';
  role: MinistryRole;
  /** Platform decision, reflected from the API; absent means not enabled. */
  audioLibraryEnabled?: boolean;
  createdAt: string;
  updatedAt: string;
}

export type Group = Ministry;

export interface MinistryMember {
  id: string;
  ministryId: string;
  userId: string;
  role: MinistryRole;
  joinedAt: string;
}

export type GroupMember = MinistryMember;

export interface MinistryInvite {
  id: string;
  ministryId: string;
  code: string;
  createdBy: string;
  maxUses?: number;
  usesCount: number;
  expiresAt?: string;
  createdAt: string;
}

export type GroupInvite = MinistryInvite;

export interface Announcement {
  id: string;
  ministryId: string;
  title: string;
  content: string;
  author: string;
  important: boolean;
  createdBy: string;
  createdAt: string;
  updatedAt: string;
}

export interface MemberUnavailability {
  id: string;
  ministryId: string;
  memberId: string;
  startDate: string;
  endDate: string;
  startTime: string | null;
  endTime: string | null;
  allDay: boolean;
  startsAt: string;
  endsAt: string;
  reason: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface CreateUnavailabilityPayload {
  startDate: string;
  endDate: string;
  startTime?: string | null;
  endTime?: string | null;
  allDay: boolean;
  reason?: string | null;
}

export interface UpdateUnavailabilityPayload {
  startDate?: string;
  endDate?: string;
  startTime?: string | null;
  endTime?: string | null;
  allDay?: boolean;
  reason?: string | null;
}

export interface UnavailabilitiesResponse {
  data: MemberUnavailability[];
  nextCursor: string | null;
}

export interface CheckAvailabilityConflictsPayload {
  date: string;
  time: string;
  durationMinutes?: number;
  participantIds: string[];
}

export interface ParticipantConflictDetail {
  id: string;
  startsAt: string;
  endsAt: string;
  allDay: boolean;
}

export interface ParticipantConflictResult {
  participantId: string;
  memberId: string | null;
  hasConflict: boolean;
  unavailabilities: ParticipantConflictDetail[];
}

export interface ScheduleCivilWindow {
  startsAt: string;
  endsAt: string;
  durationMinutes: number;
  durationSource: 'explicit' | 'legacy_fallback';
}

export interface ScheduleConflictCheckResponse {
  scheduleWindow: ScheduleCivilWindow;
  conflicts: ParticipantConflictResult[];
  unresolvedParticipantIds: string[];
}

export interface ConsolidatedAvailabilityItem {
  id: string;
  ministryId: string;
  memberId: string;
  memberName: string;
  startDate: string;
  endDate: string;
  startTime: string | null;
  endTime: string | null;
  allDay: boolean;
  startsAt: string;
  endsAt: string;
}

export interface ConsolidatedAvailabilityResponse {
  window: {
    from: string;
    to: string;
  };
  data: ConsolidatedAvailabilityItem[];
  nextCursor: string | null;
}


export interface SongLink {
  id?: string;
  label: string; // Ex: 'Letra', 'Cifra', 'Áudio', 'Vídeo' ou rótulo customizado
  url: string;
  isCustom?: boolean;
}

// Local adapter provenance: object spreads preserve it; JSON never sends it to the API.
export const LOCAL_SONG_VERSION_PROVENANCE = Symbol('localSongVersionProvenance');

export interface SongVersion {
  [LOCAL_SONG_VERSION_PROVENANCE]?: 'legacy' | 'missing';
  id: string;
  name: string; // Padrão da primeira versão: "Original"
  classificationIds: string[]; // Classificações da versão
  notes?: string; // Observações específicas desta versão
  key: string; // Tom (ex: "G", "C#m")
  bpm?: string | number; // BPM (ex: 120)
  duration?: string; // Duração formatada em HH:MM:SS
  links: SongLink[]; // 4 links padrão + links customizados
}

export interface Song {
  id: string;
  ministryId?: string;
  userId?: string;
  title: string;
  artist: string; // Texto livre (sem dropdown/sem vínculo com entidade Artista)
  notes?: string; // Observações gerais da música
  versions: SongVersion[]; // Lista de versões (mínimo 1)
  createdAt?: string;
  updatedAt?: string;

  // Propriedades retrocompatíveis opcionais
  artistId?: string;
  artistName?: string;
  classificationId?: string;
  classificationName?: string;
  classificationColor?: string;
  originalKey?: string;
  bpm?: number;
  duration?: string;
  lyrics?: string;
  chordSheetUrl?: string;
  youtubeUrl?: string;
  audioUrl?: string;
  externalLinks?: Record<string, string>;
  versionId?: string;
  versionName?: string;
  smartChord?: {
    id: string;
    originalKey: string;
    content: string;
  };
}

export interface SmartChord {
  id: string;
  userId: string;
  title: string;
  artistId: string | null;
  artistName?: string | null;
  songId: string | null;
  originalKey: string;
  sourceUrl?: string | null;
  displayedKey?: string | null;
  capo?: number | null;
  content: string;
  createdAt: string;
  updatedAt: string;
  artist?: {
    id: string;
    name: string;
  } | null;
  song?: {
    id: string;
    title: string;
  } | null;
  repertoireLink?: SmartChordSongLink;
  versionId?: string | null;
}

export type SmartChordSongLinkStatus = 'active' | 'pending_classification';
export type SmartChordSongLinkPendingReason = 'legacy_ambiguous' | 'version_removed';

export interface SmartChordSongLink {
  id: string;
  userId: string;
  smartChordId: string;
  ministryId: string;
  songId: string;
  versionId: string | null;
  linkStatus: SmartChordSongLinkStatus;
  pendingReason: SmartChordSongLinkPendingReason | null;
  createdAt: string;
  updatedAt: string;
}

export interface SmartChordSongVersionSummary {
  id: string;
  name: string;
  key?: string | null;
}

export interface SmartChordSongSummary {
  id: string;
  ministryId: string;
  title: string;
  artistId?: string | null;
  artistName?: string | null;
  originalKey?: string | null;
  versions?: SmartChordSongVersionSummary[];
}

export interface SmartChordRepertoireLink {
  link: SmartChordSongLink | null;
  song: SmartChordSongSummary | null;
  pendingLink?: SmartChordSongLink | null;
  requiresVersionSelection?: boolean;
}

export interface ImportWarning {
  code: string;
  message: string;
  line?: number;
}

export interface SmartChordImportDraft {
  title: string;
  artistName: string | null;
  originalKey: string | null;
  content: string;
  warnings: ImportWarning[];
  sourceType: 'pdf' | 'text' | 'url' | 'image';
  requiresManualPaste?: boolean;
  sourceUrl?: string;
  displayedKey?: string | null;
  capo?: number | null;
  originalText?: string;
}

export interface Artist {
  id: string;
  ministryId: string;
  name: string;
  createdAt: string;
  updatedAt: string;
}

export interface Classification {
  id: string;
  ministryId: string;
  name: string;
  description?: string;
  color?: string;
  createdAt: string;
  updatedAt: string;
}

export interface Folder {
  id: string;
  ministryId: string;
  name: string;
  description?: string;
  songCount: number;
  songs: Song[];
  createdAt: string;
  updatedAt: string;
}

export interface RepertoireCounts {
  songs: number;
  folders: number;
  artists: number;
}

export interface SongFilters {
  originalKey?: string | null;
  hasYoutube?: boolean | null;
  classificationId?: string | null;
}

// ─── Planos, Quotas, Entitlements e Assinaturas ───────────────────────────

export type PlanId = 'free' | 'lite' | 'lite_plus' | 'essential' | 'pro' | 'premium';

export type QuotaLimit = number | 'unlimited';

export type BillingStatus = 'active' | 'trialing' | 'past_due' | 'canceled';

export type AccessMode = 'normal' | 'grace' | 'restricted_over_limit' | 'suspended';

export type BillingInterval = 'monthly' | 'annual';

export interface PlanDefinition {
  id: PlanId;
  name: string;
  baseMembers: QuotaLimit;
  baseSongs: QuotaLimit;
  allowMemberAddons: boolean;
  maxMemberAddonBlocks: number;
  monthlyPriceCents: number;
  annualPriceCents: number;
  addonBlockMonthlyPriceCents: number;
  addonBlockAnnualPriceCents: number;
}

export interface PlansResponse {
  plans: PlanDefinition[];
  addonBlockSize: number;
  defaultGracePeriodDays: number;
}

export interface QuotaSummary {
  members: QuotaLimit;
  songs: QuotaLimit;
}

export interface UsageSummary {
  membersCount: number;
  songsCount: number;
}

export interface OverLimitDetails {
  membersOver: boolean;
  songsOver: boolean;
}

export type SubscriptionMode = 'free' | 'paid' | 'complimentary';

export interface MinistrySubscriptionRecord {
  planId: PlanId;
  memberAddonBlocks: number;
  billingStatus: BillingStatus;
  billingInterval?: BillingInterval;
  subscriptionMode?: SubscriptionMode;
  grantedBy?: string | null;
  grantedAt?: string | null;
  grantReason?: string | null;
  expiresAt?: string | null;
  administrativelySuspended: boolean;
  suspendedAt: string | null;
  suspensionReason: string | null;
  accessMode: AccessMode;
  gracePeriodExpiresAt: string | null;
  currentPeriodStart: string;
  currentPeriodEnd: string | null;
  cancelAtPeriodEnd: boolean;
  activeCancellationTransitionId?: string | null;
}

export type CustomerFacingTransitionKind =
  | 'initial_purchase'
  | 'plan_upgrade'
  | 'plan_downgrade'
  | 'interval_change'
  | 'addon_increase'
  | 'addon_decrease'
  | 'cancel_to_free'
  | 'mixed_change';

export type CustomerFacingTransitionStatus =
  | 'awaiting_payment'
  | 'processing'
  | 'scheduled'
  | 'attention_required';

export interface CustomerFacingTransitionContractSnapshot {
  planId: PlanId;
  interval: BillingInterval;
  addonBlocks: number;
}

export type CustomerFacingEarlyActivationStatus =
  | 'available'
  | 'payment_pending'
  | 'activated'
  | 'expired'
  | 'not_applicable';

export interface CustomerFacingEarlyActivationDto {
  eligible: boolean;
  status: CustomerFacingEarlyActivationStatus;
  checkoutUrl?: string | null;
}

export interface CustomerFacingPendingTransitionDto {
  transitionId: string;
  kind: CustomerFacingTransitionKind;
  status: CustomerFacingTransitionStatus;
  requestedAt: string;
  effectiveAt: string | null;
  source: CustomerFacingTransitionContractSnapshot;
  target: CustomerFacingTransitionContractSnapshot;
  earlyActivation?: CustomerFacingEarlyActivationDto;
}

export type CustomerPaymentHealthState = 'current' | 'past_due';

export interface CustomerPaymentStatusDto {
  state: CustomerPaymentHealthState;
  graceEndsAt: string | null;
  canRecoverPayment?: boolean;
  recoveryInvoiceUrl?: string | null;
}

export type CustomerGraceReason = 'payment_failure' | 'usage_over_limit' | 'none';

export interface MinistrySubscriptionSummary {
  plan: PlanDefinition;
  subscription: MinistrySubscriptionRecord;
  quotas: QuotaSummary;
  usage: UsageSummary;
  isOverLimit: boolean;
  overLimitDetails: OverLimitDetails;
  graceDaysRemaining: number | null;
  pendingTransition?: CustomerFacingPendingTransitionDto | null;
  paymentStatus?: CustomerPaymentStatusDto;
  graceReason?: CustomerGraceReason;
}


export interface CheckoutPreviewResult {
  planId: PlanId;
  planName: string;
  interval: BillingInterval;
  addonBlocks: number;
  effectiveMembersQuota: QuotaLimit;
  effectiveSongsQuota: QuotaLimit;
  basePriceCents: number;
  addonsPriceCents: number;
  totalPriceCents: number;
  fullMonthlyEquivalentCents: number;
  annualSavingsCents: number;
  currency: 'BRL';
  currentPlanId: PlanId;
  isDowngrade: boolean;
  downgradeImpact?: {
    isOverLimit: boolean;
    membersOver: boolean;
    songsOver: boolean;
    gracePeriodDays: number;
  };
}

export interface CheckoutCreationResult {
  checkoutUrl: string;
  checkoutId: string;
  expiresAt: string | null;
  totalPriceCents: number;
  currency: 'BRL';
}

export interface BillingTransactionRecord {
  id: string;
  ministry_id: string;
  provider: string;
  provider_payment_id: string;
  provider_subscription_id?: string | null;
  amount_cents: number;
  currency: 'BRL';
  status: 'pending' | 'paid' | 'overdue' | 'refunded' | 'canceled' | 'failed';
  due_date: string;
  paid_at: string | null;
  paid_billing_date?: string | null;
  payment_method?: string | null;
  invoice_url?: string | null;
  created_at: string;
  updated_at: string;
}

export * from './whatsapp.types';

// ─── Account Deletion Types (Google Play Compliance PC1/PC2) ───────────────────

export type AccountDeletionBlockerCode =
  | 'MINISTRY_OWNER'
  | 'ORGANIZATION_OWNER'
  | 'SOLE_MINISTRY_ADMIN'
  | 'BILLING_CONTACT_REPLACEMENT_REQUIRED'
  | 'BILLING_CONTACT_UNKNOWN';

export interface AccountDeletionBlocker {
  code: AccountDeletionBlockerCode;
  message: string;
  details?: {
    ministryId?: string;
    ministryName?: string;
    organizationId?: string;
    organizationName?: string;
    [key: string]: any;
  };
}

export type AccountDeletionJobStatus =
  | 'requested'
  | 'preflight_blocked'
  | 'cleanup_in_progress'
  | 'auth_delete_pending'
  | 'completed'
  | 'attention_required';

export interface AccountDeletionJobRecord {
  id: string;
  user_id: string;
  user_email: string | null;
  status: AccountDeletionJobStatus;
  blockers?: AccountDeletionBlocker[] | null;
  step_progress?: string;
  error_details?: string | null;
  requested_at: string;
  started_at?: string | null;
  completed_at?: string | null;
  updated_at: string;
}

export interface AccountDeletionPreflightResponse {
  deletionAllowed: boolean;
  blockers: AccountDeletionBlocker[];
  activeJob?: {
    id: string;
    status: AccountDeletionJobStatus;
    step_progress?: string;
    requested_at: string;
  } | null;
}

export interface AccountDeletionResult {
  success: boolean;
  message: string;
  job: AccountDeletionJobRecord;
}

export interface UserPreferences {
  chordFontFamily?: string;
  chordLineSpacingPx?: number;
  vocalMinMidi?: number;
  vocalMaxMidi?: number;
}

export interface AuthenticatedUser {
  id: string;
  email: string;
  name: string;
  /** Present while the person has a profile photo. */
  avatarVersion?: string;
  preferences?: UserPreferences;
}

