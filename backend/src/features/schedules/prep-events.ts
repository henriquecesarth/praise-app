export const PREP_EVENT_TYPES = ['rehearsal', 'run_through', 'alignment'] as const;
export type PrepEventType = (typeof PREP_EVENT_TYPES)[number];

export interface PrepEventResponse {
  status: 'confirmed' | 'declined';
  updated_at: string;
}

/** Embedded in the schedule document. One event per type, so the type is also its id. */
export interface PrepEventRecord {
  type: PrepEventType;
  date: string;
  time: string;
  location: string;
  updated_at: string;
  /** Keyed by participant id. A missing entry means "pending". */
  responses: Record<string, PrepEventResponse>;
}

export interface PrepEventInput {
  type: PrepEventType;
  date: string;
  time: string;
  location?: string;
}

/** Applies the admin's full list. A new date or time sends every answer back to pending. */
export function mergePrepEvents(
  existing: PrepEventRecord[],
  incoming: PrepEventInput[],
  now: string
): PrepEventRecord[] {
  return PREP_EVENT_TYPES.flatMap((type) => {
    const next = incoming.find((e) => e.type === type);
    if (!next) return [];
    const prev = existing.find((e) => e.type === type);
    const location = next.location?.trim() ?? '';
    const sameMoment = !!prev && prev.date === next.date && prev.time === next.time;
    const unchanged = sameMoment && prev!.location === location;
    return [
      {
        type,
        date: next.date,
        time: next.time,
        location,
        updated_at: unchanged ? prev!.updated_at : now,
        responses: sameMoment ? prev!.responses ?? {} : {},
      },
    ];
  });
}

/** Only people who are on the schedule and confirmed it keep their answers. */
export function pruneResponses(
  events: PrepEventRecord[],
  participants: Array<{ id: string; confirmed?: boolean }>
): PrepEventRecord[] {
  const allowed = new Set(participants.filter((p) => p.confirmed === true).map((p) => p.id));
  return events.map((event) => ({
    ...event,
    responses: Object.fromEntries(Object.entries(event.responses ?? {}).filter(([id]) => allowed.has(id))),
  }));
}
