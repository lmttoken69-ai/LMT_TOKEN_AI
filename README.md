# LMT_TOKEN_AI Backend (Node.js + PostgreSQL + Midtrans QRIS)

## Cara Pakai dari Android (Tanpa Laptop)
1. Ekstrak file ZIP ini.
2. Buat repositori baru di **GitHub** (lewat Chrome HP), lalu upload semua file di dalam folder `lmt-token-ai-backend`.
3. Buat database **PostgreSQL** (misalnya di Neon, Supabase, atau Railway), lalu jalankan isi file `schema.sql` di SQL Editor.
4. Deploy repositori GitHub Anda ke hosting Node.js (misalnya Railway atau Render), lalu isi *Environment Variables* sesuai `.env.example`.
5. Setelah mendapat URL HTTPS backend (contoh: `https://lmt-api.up.railway.app`), masukkan ke **Notification URL** di Dashboard Midtrans:
   `https://URL-BACKEND-ANDA/api/payments/webhook`
