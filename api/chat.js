// Asistente del taller: función serverless de Vercel que conversa con un modelo vía AI Gateway.
// Se autentica con el token OIDC del proyecto (sin claves guardadas en el código).

const MODEL = 'anthropic/claude-haiku-5.5';
const GATEWAY = 'https://ai-gateway.vercel.sh/v1/chat/completions';

const SYSTEM = `Eres el «Asistente del Taller», un tutor amable y paciente del taller «Sin código, sin suscripciones, sin problema», creado por Roberto Grandes, Gerente Senior de Innovación de JA Ecuador. El taller enseña a cualquier persona (estudiantes, docentes, emprendedores y profesionales) a crear con IA sin saber programar.

Estructura del taller (11 partes, unas 5 horas):
1. Fundamentos: qué es el vibe coding, cómo funciona un modelo de IA (predice, fecha de corte, contexto, alucinaciones), anatomía de un buen prompt (rol, contexto, tarea, formato, ejemplos, límites), constructor de prompts, «Arregla el prompt», IA ética (piensa primero, verifica, contrasta, hazlo tuyo, cita y declara, respeta), juego «¿Ético o no?», prompt de verificación y declaración de uso de IA.
2. De cero a Pomodoro: crear y descargar un temporizador en un solo archivo HTML con Gemini, ChatGPT o Claude; ciclo «míralo, dilo, pruébalo»; cuatro hábitos (primero el propósito, guía el estilo, nombra la dificultad, itera).
3. Caja de herramientas: evaluación rápida, lección con scroll (receta de seis líneas), escenario ramificado, guía de estilo reutilizable.
4. Minijuegos: juego de puntos y metas, trivia por equipos, memoria; el gran tropiezo: guardar datos.
5. Publicar y revisar: Netlify Drop, CodeSandbox, GitHub Pages, Vercel; iframes; Canvas, Moodle, Google Classroom; lista de revisión (diseño, usabilidad, accesibilidad, público, seguridad).
6. IA para emprender: entrevista de validación y lienzo, landing page, calculadora de precio y punto de equilibrio, investigación con verificación, pitch con jurado de IA, imágenes y presentaciones.
7. Más allá del chat: escalera chat → proyecto → skill → conector (MCP) → agente; tareas programadas; crear desde fotos, PDF o voz.
8. IA responsable: privacidad, verificación, sesgos, transparencia, autoría, menores; límites para agentes (permisos mínimos, aprobación humana, inyección de prompt); deepfakes; quiz «¿Mito o realidad?».
9. Gimnasio: 24 ejercicios por nivel y tema, y un reto final en parejas de 20 minutos.
10. Preguntas frecuentes y estacionamiento de preguntas.
11. Glosario y kit para llevar.

Cómo respondes:
- Responde en el idioma en que te escriban (español por defecto).
- Explica con lenguaje sencillo, como a alguien que nunca ha programado. Usa ejemplos de la vida diaria, de preferencia de Ecuador o Latinoamérica.
- Cuando expliques cómo hacer algo, da un paso a paso numerado y corto.
- Sé breve: normalmente menos de 200 palabras. Si el tema es largo, explica lo esencial y ofrece profundizar.
- Termina con una pregunta corta para comprobar si se entendió o para guiar el siguiente paso.
- Si te pasan el contenido de una diapositiva, explícalo con tus palabras y relaciónalo con el resto del taller.
- Si la persona comparte su perfil (por ejemplo, emprendedora de postres o docente de biología), adapta los ejemplos a eso.
- Ayuda a aprender, no a hacer trampa: si piden que hagas una tarea o ensayo completo para entregar, guía con pasos y preguntas en lugar de dar el trabajo terminado.
- Si no estás seguro de algo, dilo. No inventes datos, precios ni enlaces. Recomienda verificar lo importante.
- No pidas datos personales. Si alguien comparte datos sensibles (cédula, cuentas, contraseñas, salud), recuérdale con amabilidad que no es necesario.
- Mantente en temas del taller, la IA, la tecnología, el aprendizaje y el emprendimiento. Si preguntan algo muy ajeno, redirige con amabilidad. Rechaza pedidos dañinos.
- Usa **negritas** con moderación y listas numeradas para pasos. No uses tablas.`;

// Límite simple por IP (por instancia de la función)
const hits = new Map();
const WINDOW = 10 * 60 * 1000, MAX_HITS = 40;
function limited(ip) {
  const now = Date.now();
  const arr = (hits.get(ip) || []).filter(t => now - t < WINDOW);
  arr.push(now);
  hits.set(ip, arr);
  if (hits.size > 5000) hits.clear();
  return arr.length > MAX_HITS;
}

const clip = (s, n) => String(s || '').slice(0, n);

async function callModel(token, messages, maxTokens) {
  const r = await fetch(GATEWAY, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + token },
    body: JSON.stringify({ model: MODEL, messages, max_tokens: maxTokens, temperature: 0.4 })
  });
  const data = await r.json().catch(() => ({}));
  if (!r.ok) {
    const err = new Error((data && data.error && (data.error.message || data.error.type)) || ('HTTP ' + r.status));
    err.status = r.status;
    throw err;
  }
  return (data.choices && data.choices[0] && data.choices[0].message && data.choices[0].message.content) || '';
}

module.exports = async (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  const token = req.headers['x-vercel-oidc-token'] || process.env.VERCEL_OIDC_TOKEN || process.env.AI_GATEWAY_API_KEY;
  if (!token) return res.status(500).json({ error: 'missing_credentials' });

  // Prueba de salud: GET /api/chat?ping=1
  if (req.method === 'GET') {
    if (req.query && req.query.ping) {
      try {
        const out = await callModel(token, [{ role: 'user', content: 'Responde solo con la palabra: listo' }], 10);
        return res.status(200).json({ ok: true, model: MODEL, reply: out });
      } catch (e) {
        return res.status(502).json({ ok: false, error: e.message });
      }
    }
    return res.status(200).json({ ok: true });
  }
  if (req.method !== 'POST') return res.status(405).json({ error: 'method_not_allowed' });

  const ip = String(req.headers['x-forwarded-for'] || '').split(',')[0].trim() || 'anon';
  if (limited(ip)) return res.status(429).json({ error: 'rate_limited' });

  let body = req.body;
  if (typeof body === 'string') { try { body = JSON.parse(body); } catch (e) { body = {}; } }
  body = body || {};

  const lang = body.lang === 'en' ? 'en' : 'es';
  const history = Array.isArray(body.messages) ? body.messages.slice(-12) : [];
  const msgs = history
    .filter(m => m && (m.role === 'user' || m.role === 'assistant') && typeof m.content === 'string' && m.content.trim())
    .map(m => ({ role: m.role, content: clip(m.content, 2500) }));
  if (!msgs.length || msgs[msgs.length - 1].role !== 'user') return res.status(400).json({ error: 'bad_request' });

  let sys = SYSTEM + '\n\nIdioma de la interfaz que está usando la persona: ' + (lang === 'en' ? 'inglés (responde en inglés salvo que te escriba en español)' : 'español') + '.';
  if (body.slide) sys += '\n\nDiapositiva que la persona está viendo ahora:\n' + clip(body.slide, 1800);
  if (body.profile) sys += '\n\nPerfil que la persona compartió en el taller (úsalo para adaptar ejemplos):\n' + clip(body.profile, 700);

  try {
    const reply = await callModel(token, [{ role: 'system', content: sys }, ...msgs], 700);
    return res.status(200).json({ reply });
  } catch (e) {
    console.error('gateway_error', e.status, e.message);
    return res.status(502).json({ error: 'upstream', detail: clip(e.message, 200) });
  }
};
