import express from 'express';
import { pool } from '../db.js';
import { hashApiKey, decryptText } from '../crypto.js';

const router = express.Router();

router.post('/v1/chat/completions', async (req, res) => {
  const auth = req.headers.authorization || '';
  const rawKey = auth.startsWith('Bearer ') ? auth.slice(7) : null;
  if (!rawKey) return res.status(401).json({ error: 'API Key wajib disertakan' });

  const keyHash = hashApiKey(rawKey);
  const { rows: kRows } = await pool.query(
    `SELECT ak.id AS api_key_id, ak.user_id, u.token_balance,
            m.id AS model_id, m.model_code, m.price_per_1k_input, m.price_per_1k_output,
            p.base_url, p.api_key_encrypted
     FROM api_keys ak
     JOIN users u ON u.id = ak.user_id
     JOIN ai_models m ON m.model_code = $2 AND m.is_active = TRUE
     JOIN ai_providers p ON p.id = m.provider_id AND p.is_active = TRUE
     WHERE ak.api_key_hash = $1 AND ak.status = 'active' AND u.is_active = TRUE`,
    [keyHash, req.body.model]
  );

  const ctx = kRows[0];
  if (!ctx) return res.status(401).json({ error: 'API Key atau model tidak valid' });
  if (ctx.token_balance <= 0) return res.status(402).json({ error: 'Saldo token habis' });

  const providerKey = decryptText(ctx.api_key_encrypted);
  const upstreamRes = await fetch(`${ctx.base_url.replace(/\/$/, '')}/chat/completions`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${providerKey}`
    },
    body: JSON.stringify(req.body)
  });

  const data = await upstreamRes.json();
  if (!upstreamRes.ok) return res.status(upstreamRes.status).json(data);

  const inTok = data.usage?.prompt_tokens ?? 0;
  const outTok = data.usage?.completion_tokens ?? 0;
  const totalCost = Math.max(
    1,
    Math.ceil((inTok / 1000) * Number(ctx.price_per_1k_input) + (outTok / 1000) * Number(ctx.price_per_1k_output))
  );

  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const upd = await client.query(
      `UPDATE users SET token_balance = token_balance - $1
       WHERE id = $2 AND token_balance >= $1 RETURNING token_balance`,
      [totalCost, ctx.user_id]
    );
    if (upd.rowCount === 0) {
      await client.query('ROLLBACK');
      return res.status(402).json({ error: 'Saldo token tidak mencukupi' });
    }
    await client.query(
      `INSERT INTO usage_logs (user_id, api_key_id, model_id, input_tokens, output_tokens, total_cost_tokens, status_code)
       VALUES ($1, $2, $3, $4, $5, $6, $7)`,
      [ctx.user_id, ctx.api_key_id, ctx.model_id, inTok, outTok, totalCost, upstreamRes.status]
    );
    await client.query('UPDATE api_keys SET last_used_at = NOW() WHERE id = $1', [ctx.api_key_id]);
    await client.query('COMMIT');
  } catch {
    await client.query('ROLLBACK');
    return res.status(500).json({ error: 'Gagal mencatat penggunaan token' });
  } finally {
    client.release();
  }

  res.json(data);
});

export default router;
