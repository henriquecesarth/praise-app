import { z } from 'zod';
import { isCalendarDate } from '../../lib/local-date';

const devotionalFields = {
  title: z.string().trim().min(1, 'O título é obrigatório.').max(120),
  body: z.string().trim().min(1, 'O texto do estudo é obrigatório.').max(10000),
  bible_ref: z.string().trim().max(80).optional(),
  link_url: z
    .union([z.literal(''), z.string().trim().url('Link inválido.').max(500).regex(/^https?:\/\//i, 'Use um link http ou https.')])
    .optional(),
  /** Any day of the week; stored as that week's Monday. */
  week_start: z.string().refine(isCalendarDate, 'Data inválida (use AAAA-MM-DD).').optional(),
};

export const createDevotionalSchema = z.object(devotionalFields);
export const updateDevotionalSchema = z.object(devotionalFields).partial();

export const listDevotionalsQuerySchema = z.object({
  limit: z.coerce.number().int().min(1).max(20).default(10),
  cursor: z.string().min(1).max(128).optional(),
});

export type DevotionalInput = z.infer<typeof createDevotionalSchema>;
