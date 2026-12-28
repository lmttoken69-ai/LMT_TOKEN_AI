import express from 'express';
import crypto from 'crypto';
import midtransClient from 'midtrans-client';
import { pool } from '../db.js';
import { requireAuth } from './authAndKeys.js';

const router = express.Router();

const snap = new midtransClient.Snap({
  isProduction: process.env.MIDTRANS_IS_PRODUCTION === 'true',
  serverKey: process.env.MIDTRANS_SERVER_KEY,
  clientKey: process.env.MIDTRANS_CLIENT_KEY
});

router.post('/create', requireAuth, async (req, res) => {
  const { amount_idr, tokens_purchased } = req.body;
  if (!amount_idr || !tokens_purchased || Number(amount_idr) < 1000) {
    return res.status(400).json({ error: 'Nominal tidak valid' });
  }

  const orderId = `LMT-${req.user.id}-${Date.now()}`;
  const { rows: uRows } = await pool.query('SELECT name, email FROM users WHERE id = $1', [req.user.id]);
  const user = uRows[0];

  await pool.query(
    `INSERT INTO transactions (order_id, user_id, amount_idr, tokens_purchased, payment_method, status)
     VALUES ($1, $2, $3, $4, 'qris', 'pending')`,
    [orderId, req.user.id, amount_idr, tokens_purchased]
  );

  const transaction = await snap.createTransaction({
    transaction_details: { order_id: orderId, gross_amount: Number(amount_idr) },
    customer_details: { first_name: user.name, email: user.email },
    enabled_payments: ['qris', 'gopay', 'shopeepay', 'bca_va', 'bni_va']
  });

  res.json({ order_id: orderId, snap_token: transaction.token, redirect_url: transaction.redirect_url });
});

router.post('/webhook', async (req, res) => {
  const notif = req.body;
  const expectedSig = crypto
    .createHash('sha512')
    .update(`${notif.order_id}${notif.status_code}${notif.gross_amount}${process.env.MIDTRANS_SERVER_KEY}`)
    .digest('hex');

  if (expectedSig !== notif.signature_key) {
    return res.status(403).json({ error: 'Signature tidak valid' });
  }

  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const { rows } = await client.query(
      'SELECT * FROM transactions WHERE order_id = $1 FOR UPDATE',
      [notif.order_id]
    );
    const trx = rows[0];
    if (!trx) {
      await client.query('ROLLBACK');
      return res.status(404).json({ error: 'Transaksi tidak ditemukan' });
    }

    const isPaid = notif.transaction_status === 'settlement' ||
      (notif.transaction_status === 'capture' && notif.fraud_status === 'accept');

    if (isPaid && trx.status !== 'settlement') {
      await client.query(
        `UPDATE transactions SET status = 'settlement', payment_method = $1, midtrans_response = $2, updated_at = NOW()
         WHERE id = $3`,
        [notif.payment_type || 'qris', notif, trx.id]
      );
      await client.query(
        'UPDATE users SET token_balance = token_balance + $1 WHERE id = $2',
        [trx.tokens_purchased, trx.user_id]
      );
    } else if (['expire', 'cancel', 'deny'].includes(notif.transaction_status) && trx.status === 'pending') {
      await client.query(
        `UPDATE transactions SET status = $1, midtrans_response = $2, updated_at = NOW() WHERE id = $3`,
        [notif.transaction_status, notif, trx.id]
      );
    }

    await client.query('COMMIT');
    res.json({ ok: true });
  } catch {
    await client.query('ROLLBACK');
    res.status(500).json({ error: 'Gagal memproses webhook' });
  } finally {
    client.release();
  }
});

export default router;
