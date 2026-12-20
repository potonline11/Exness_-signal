export default function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store, max-age=0');

  if (req.method !== 'GET' && req.method !== 'HEAD') {
    return res.status(405).json({ success: false, error: 'Method not allowed' });
  }

  if (req.method === 'HEAD') {
    return res.status(200).end();
  }

  return res.status(200).json({
    status: 'online',
    strategy: 'ME GOLD 99.99% Macro Trend Scanner (4H & 1D) + Bitkub LUNA 4H',
    instrument: 'XAUUSD * USD/THB * 0.4901 -> Thai Gold 99.99% (THB)',
    targets: 'ME GOLD TP1 +10% / TP2 +20% | LUNA 4H TP +25% (No Stop Loss)',
    notifications: 'Telegram Only',
    time: new Date().toISOString()
  });
}
