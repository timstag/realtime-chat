import autocannon from 'autocannon';

const url = process.env.URL || 'http://localhost:3000/health';
autocannon({
  url,
  connections: 100,
  duration: 10
}, (err, res) => {
  if (err) throw err;
  console.log('HTTP p95 latency(ms):', res.latency.p95);
});
