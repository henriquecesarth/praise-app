import { z } from 'zod';
import { isCalendarDate } from '../../lib/local-date';
import { PREP_EVENT_TYPES } from './prep-events';

export const scheduleParticipantSchema = z
  .object({
    id: z.string().min(1, 'O ID do participante é obrigatório.'),
    name: z.string(),
    role: z.string(),
    confirmed: z.boolean().optional(),
    userId: z.string().optional(),
    user_id: z.string().optional(),
  })
  .passthrough();

export const scheduleParticipantsListSchema = z
  .array(scheduleParticipantSchema)
  .refine(
    (participants) => {
      const ids = participants.map((p) => p.id?.trim()).filter(Boolean);
      return new Set(ids).size === ids.length;
    },
    {
      message: 'Não é permitido adicionar o mesmo participante mais de uma vez na escala.',
    }
  );

export const createScheduleSchema = z.object({
  title: z.string().min(1, 'O título da escala é obrigatório.'),
  date: z.string(),
  time: z.string(),
  durationMinutes: z
    .number()
    .int('A duração deve ser um número inteiro de minutos.')
    .min(15, 'A duração mínima da escala é de 15 minutos.')
    .max(1440, 'A duração máxima da escala é de 1440 minutos (24 horas).')
    .optional()
    .default(120),
  notes: z.string().optional(),
  isVisible: z.boolean().default(true),
  colorPalette: z.string().optional(),
  clothingPieces: z.array(z.any()).optional(),
  requireConfirmation: z.boolean().optional(),
  participants: scheduleParticipantsListSchema.optional(),
  songs: z.array(z.any()).optional(),
  timeline: z.array(
    z.object({
      id: z.string(),
      title: z.string(),
      time: z.string().optional(),
      type: z.string(),
    })
  ).optional(),
});

// `.partial()` keeps `.default()`: an edit that omits these two must leave the stored value alone,
// or a private schedule would turn public.
export const updateScheduleSchema = createScheduleSchema.partial().extend({
  isVisible: z.boolean().optional(),
  durationMinutes: createScheduleSchema.shape.durationMinutes.unwrap(),
}).refine(
  (data) => {
    if (!data.participants) return true;
    const ids = data.participants.map((p) => p.id?.trim()).filter(Boolean);
    return new Set(ids).size === ids.length;
  },
  {
    message: 'Não é permitido adicionar o mesmo participante mais de uma vez na escala.',
    path: ['participants'],
  }
);

export const createScheduleCommentSchema = z.object({
  content: z.string().min(1, 'O comentário não pode ser vazio.').max(1000),
});

export const confirmPresenceSchema = z.object({
  confirmed: z.boolean(),
});

const eventDate = z.string().refine(isCalendarDate, 'Data inválida (use AAAA-MM-DD).');
const eventTime = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'Horário inválido (use HH:mm).');

export const prepEventsSchema = z.object({
  events: z
    .array(
      z.object({
        type: z.enum(PREP_EVENT_TYPES),
        date: eventDate,
        time: eventTime,
        location: z.string().max(200, 'O local deve ter no máximo 200 caracteres.').optional(),
      })
    )
    .max(PREP_EVENT_TYPES.length)
    .refine((events) => new Set(events.map((e) => e.type)).size === events.length, {
      message: 'Cada tipo de evento só pode aparecer uma vez na escala.',
    }),
});

/** `date` and `time` echo what the member saw, so an answer never lands on a rescheduled event. */
export const prepEventResponseSchema = z.object({
  confirmed: z.boolean(),
  date: eventDate,
  time: eventTime,
});

