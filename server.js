import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import dotenv from 'dotenv';
import authAndKeys from './routes/authAndKeys.js';
import payments from './routes/payments.js';
import gateway from './routes/gateway.js';

dotenv.config();
const app = express();

app.use(helmet());
app.use(cors());
app.use(express.json());

app.get('/health', (_req, res) => {
  res.json({ status: 'ok', service: 'LMT_TOKEN_AI Backend' });
});

app.use('/api', authAndKeys);
app.use('/api/payments', payments);
app.use('/', gateway);

const port = process.env.PORT || 4000;
app.listen(port, () => {
  console.log(`LMT_TOKEN_AI backend jalan di port ${port}`);
});
