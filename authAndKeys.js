import express from 'express';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import crypto from 'crypto';
import { pool } from '../db.js';
import { hashApiKey } from '../crypto.js';

const router = express.Router();

export function requireAuth(req, res, next) {
  const auth = req.headers.authorization || '';
  const token = auth.startsWith('Bearer ') ? auth.slice(7) : null;
  if (!token) return res.status(401).json({ error: 'Token tidak ditemukan' });

  try {
    req.user = jwt.verify(token, process.env.JWT_SECRET);
    next();
  } catch {
    res.status(401).json({ error: 'Token tidak valid' });
  }
}

router.post('/auth/register', async (req, res) => {
  const { name, email, password } = req.body;
  if (!name || !email || !password) {
    return res.status(400).json({ error: 'Nama, email, dan password wajib diisi' });
  }
  const hash = await bcrypt.hash(password, 10);
  try {
    const { rows } = await pool.query(
      `INSERT INTO users (name, email, password_hash)
       VALUES ($1, $2, $3) RETURNING id, name, email, role, token_balance`,
      [name, email, hash]
    );
    res.status(201).json({ user: rows[0] });
  } catch {
    res.status(400).json({ error: 'Email sudah terdaftar' });
  }
});

router.post('/auth/login', async (req, res) => {
  const { email, password } = req.body;
  const { rows } = await pool.query('SELECT * FROM users WHERE email = $1', [email]);
  const user = rows[0];
  if (!user || !(await bcrypt.compare(password, user.password_hash))) {
    return res.status(401).json({ error: 'Email atau password salah' });
  }
  const token = jwt.sign({ id: user.id, role: user.role }, process.env.JWT_SECRET, { expiresIn: '7d' });
  res.json({
    token,
    user: { id: user.id, name: user.name, email: user.email, role: user.role, token_balance: user.token_balance }
  });
});

router.post('/keys', requireAuth, async (req, res) => {
  const { key_name = 'Default Key' } = req.body;
  const rawKey = `sk-lmt-${crypto.randomBytes(24).toString('hex')}`;
  const keyHash = hashApiKey(rawKey);
  const prefix = `${rawKey.slice(0, 12)}...`;

  const { rows } = await pool.query(
    `INSERT INTO api_keys (user_id, key_name, api_key_hash, key_prefix)
     VALUES ($1, $2, $3, $4) RETURNING id, key_name, key_prefix, status, created_at`,
    [req.user.id, key_name, keyHash, prefix]
  );
  res.status(201).json({ api_key: rawKey, meta: rows[0] });
});

export default router;
