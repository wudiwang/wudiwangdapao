import { listPrototypes } from './memory.js';

export default async function handler(req, res) {
  if (req.method !== 'GET') {
    res.status(405).json({ error: 'Method not allowed' });
    return;
  }
  const data = await listPrototypes();
  res.status(200).json(data);
}
