import { z } from 'zod';
import { isCalendarDate } from '../../lib/local-date';

const date = z.string().refine(isCalendarDate, 'Data inválida (use AAAA-MM-DD).');

export const reportQuerySchema = z
  .object({ from: date, to: date })
  .refine((q) => q.from <= q.to, { message: 'A data inicial deve ser anterior à final.', path: ['from'] })
  .refine((q) => Date.parse(q.to) - Date.parse(q.from) <= 366 * 86_400_000, {
    message: 'O período máximo do relatório é de 12 meses.',
    path: ['to'],
  });
