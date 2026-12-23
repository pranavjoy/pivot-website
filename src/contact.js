/**
 * POST /api/contact — checks the form and emails it through Resend.
 * Replying to that email replies to the person who wrote in.
 */
export const TOPICS = {
  question: 'A question',
  show: 'A show idea',
  venue: 'Venue, partner or sponsor',
  other: 'Something else',
};

const json = (status, body) => new Response(JSON.stringify(body), {
  status,
  headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' },
});

const oneLine = v => String(v ?? '').replace(/[\r\n\t]+/g, ' ').trim();

export function readForm(data) {
  const f = {
    name: oneLine(data?.name),
    email: oneLine(data?.email),
    topic: Object.hasOwn(TOPICS, data?.topic) ? data.topic : 'other',
    message: String(data?.message ?? '').trim(),
  };
  const errors = {};
  if (!f.name || f.name.length > 100) errors.name = 'Add your name.';
  if (f.email.length > 200 || !/^[^\s@<>,;]+@[^\s@<>,;]+\.[^\s@<>,;]+$/.test(f.email)) errors.email = 'Add an email address we can reply to.';
  if (!f.message) errors.message = 'Write a message first.';
  else if (f.message.length > 5000) errors.message = 'Keep the message under 5,000 characters.';
  return { fields: f, errors: Object.keys(errors).length ? errors : null };
}

export async function handleContact({ request, env }) {
  const origin = request.headers.get('origin');
  if (origin && origin !== new URL(request.url).origin) return json(403, { error: 'wrong origin' });
  if (Number(request.headers.get('content-length')) > 40_000) return json(413, { error: 'too large' });

  let data;
  try { data = await request.json(); } catch { return json(400, { error: 'not json' }); }

  // Hidden field that only bots fill in. Answer as if it worked.
  if (data?.website) return json(200, { ok: true });

  const { fields, errors } = readForm(data);
  if (errors) return json(422, { errors });

  if (env.CONTACT_LIMIT) {
    const { success } = await env.CONTACT_LIMIT.limit({ key: request.headers.get('cf-connecting-ip') || 'unknown' });
    if (!success) return json(429, { error: 'too many messages' });
  }

  if (!env.RESEND_API_KEY) return json(503, { error: 'contact form is not configured: missing RESEND_API_KEY' });

  const res = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: { authorization: `Bearer ${env.RESEND_API_KEY}`, 'content-type': 'application/json' },
    body: JSON.stringify({
      from: env.CONTACT_FROM,
      to: [env.CONTACT_TO],
      reply_to: fields.email,
      subject: `${TOPICS[fields.topic]} from ${fields.name}`,
      text: `${fields.message}\n\n${fields.name}\n${fields.email}`,
    }),
  });
  if (!res.ok) {
    console.error('Resend answered', res.status, (await res.text()).slice(0, 300));
    return json(502, { error: 'could not send' });
  }
  return json(200, { ok: true });
}
