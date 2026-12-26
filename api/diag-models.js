// Diagnostic TEMPORAIRE : liste des modèles Groq (à supprimer après usage)
const { applySecurityHeaders, sendJson } = require('./_admin.js');
module.exports = async function handler(req, res) {
  applySecurityHeaders(res);
  const key = process.env.GROQ_API_KEY;
  if (!key) return sendJson(res, 503, { ok: false });
  const r = await fetch('https://api.groq.com/openai/v1/models', { headers: { Authorization: 'Bearer ' + key } });
  const d = await r.json();
  const ids = (d.data || []).map(m => m.id).sort();
  return sendJson(res, 200, { status: r.status, models: ids });
};
