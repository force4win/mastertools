import { Router } from 'express';
import { z } from 'zod';
import { getDb } from '../db.js';
import { requireAuth } from '../middleware/requireAuth.js';

const router = Router();

/** Claves permitidas (espejo de localStorage `pt_*`). */
export const ALLOWED_KEYS = new Set([
  'pt_theme',
  'pt_tool_themes',
  'pt_last_active',
  'pt_notes_content',
  'pt_counter_val',
  'pt_todos',
  'pt_tasks',
  'pt_tasks_stats',
  'pt_fuel_logs',
  'pt_expenses',
  'pt_expense_sources',
  'pt_expense_cierre',
  'pt_shopping_data',
  'pt_milestones',
  'pt_guided_notes',
  'pt_tracker_sites',
  'pt_ritmo_history',
  'pt_ritmo_date',
  'pt_rutina_data',
  'pt_rutina_chart_pref',
  'pt_rutina_theme_pref',
  'pt_guia_favs',
  'pt_timer_sequences'
]);

const MAX_VALUE_BYTES = 1_000_000;

const keySchema = z.string().refine((k) => ALLOWED_KEYS.has(k), {
  message: 'Clave no permitida'
});

/** El valor se almacena como string (semántica localStorage). */
const putValueSchema = z.object({
  value: z.union([z.string(), z.number(), z.boolean(), z.null(), z.array(z.any()), z.record(z.string(), z.any())])
});

const bulkSchema = z.record(z.string(), z.union([
  z.string(), z.number(), z.boolean(), z.null(), z.array(z.any()), z.record(z.string(), z.any())
]));

router.use(requireAuth);

/** Normaliza a string de almacenamiento (fidelidad localStorage). */
function toStorage(value) {
  if (value === null || value === undefined) return '';
  return typeof value === 'string' ? value : JSON.stringify(value);
}

router.get('/', (req, res) => {
  const rows = getDb().prepare('SELECT key, value, updated_at FROM user_data WHERE user_id = ?').all(req.user.id);
  const data = {};
  for (const row of rows) {
    data[row.key] = row.value;
  }
  res.json({ data });
});

router.get('/:key', (req, res) => {
  const parsedKey = keySchema.safeParse(req.params.key);
  if (!parsedKey.success) {
    return res.status(400).json({ error: 'Clave no permitida' });
  }

  const row = getDb().prepare('SELECT key, value, updated_at FROM user_data WHERE user_id = ? AND key = ?')
    .get(req.user.id, parsedKey.data);

  if (!row) {
    return res.status(404).json({ error: 'No encontrado' });
  }

  res.json({
    key: row.key,
    value: row.value,
    updatedAt: row.updated_at
  });
});

router.put('/:key', (req, res) => {
  const parsedKey = keySchema.safeParse(req.params.key);
  if (!parsedKey.success) {
    return res.status(400).json({ error: 'Clave no permitida' });
  }

  const parsedBody = putValueSchema.safeParse(req.body);
  if (!parsedBody.success) {
    return res.status(400).json({ error: 'Cuerpo inválido: se espera { value }' });
  }

  const key = parsedKey.data;
  const value = toStorage(parsedBody.data.value);

  if (Buffer.byteLength(value, 'utf8') > MAX_VALUE_BYTES) {
    return res.status(413).json({ error: 'Valor demasiado grande' });
  }

  getDb().prepare(`
    INSERT INTO user_data (user_id, key, value, updated_at)
    VALUES (?, ?, ?, datetime('now'))
    ON CONFLICT(user_id, key) DO UPDATE SET
      value = excluded.value,
      updated_at = datetime('now')
  `).run(req.user.id, key, value);

  res.json({ ok: true, key });
});

router.put('/', (req, res) => {
  const parsedBody = bulkSchema.safeParse(req.body);
  if (!parsedBody.success) {
    return res.status(400).json({ error: 'Cuerpo inválido: se espera un objeto clave→valor' });
  }

  const entries = Object.entries(parsedBody.data);
  const accepted = [];
  const rejected = [];

  const upsert = getDb().prepare(`
    INSERT INTO user_data (user_id, key, value, updated_at)
    VALUES (?, ?, ?, datetime('now'))
    ON CONFLICT(user_id, key) DO UPDATE SET
      value = excluded.value,
      updated_at = datetime('now')
  `);

  const tx = getDb().transaction(() => {
    for (const [key, value] of entries) {
      if (!ALLOWED_KEYS.has(key)) {
        rejected.push(key);
        continue;
      }
      const storage = toStorage(value);
      if (Buffer.byteLength(storage, 'utf8') > MAX_VALUE_BYTES) {
        rejected.push(key);
        continue;
      }
      upsert.run(req.user.id, key, storage);
      accepted.push(key);
    }
  });

  tx();

  res.json({ ok: true, accepted, rejected });
});

router.delete('/:key', (req, res) => {
  const parsedKey = keySchema.safeParse(req.params.key);
  if (!parsedKey.success) {
    return res.status(400).json({ error: 'Clave no permitida' });
  }

  const info = getDb().prepare('DELETE FROM user_data WHERE user_id = ? AND key = ?')
    .run(req.user.id, parsedKey.data);

  res.json({ ok: true, deleted: info.changes > 0 });
});

export default router;
