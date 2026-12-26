/**
 * POST /api/contact and POST /api/apply — check the form and email it through
 * Resend. Replying to that email replies to the person who wrote in.
 */
import { passesTurnstile, readLimited, turnstileOn } from './security.js';

const MAX_BYTES = 40_000;

export const TOPICS = {
  question: 'A question',
  show: 'A show idea',
  venue: 'Venue, partner or sponsor',
  other: 'Something else',
};

export const SHOWS = { 'open-mic': 'Open Mic Night', sham: 'Improv SH+AM' };
export const EXPERIENCE = { first: 'This would be my first time', some: 'I’ve done it a few times', regular: 'I perform regularly' };

const json = (status, body) => new Response(JSON.stringify(body), {
  status,
  headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' },
});

const oneLine = v => String(v ?? '').replace(/[\r\n\t]+/g, ' ').trim();

const EMAIL = /^[^\s@<>,;]+@[^\s@<>,;]+\.[^\s@<>,;]+$/;

function readPerson(data) {
  const f = { name: oneLine(data?.name), email: oneLine(data?.email), message: String(data?.message ?? '').trim() };
  const errors = {};
  if (!f.name || f.name.length > 100) errors.name = 'Add your name.';
  if (f.email.length > 200 || !EMAIL.test(f.email)) errors.email = 'Add an email address we can reply to.';
  if (f.message.length > 5000) errors.message = 'Keep it under 5,000 characters.';
  return { f, errors };
}

export function readForm(data) {
  const { f, errors } = readPerson(data);
  if (!f.message) errors.message = 'Write a message first.';
  const topic = Object.hasOwn(TOPICS, data?.topic) ? data.topic : 'other';
  return { errors, from: f, subject: `${TOPICS[topic]} from ${f.name}`, text: `${f.message}\n\n${f.name}\n${f.email}` };
}

export function readApplication(data) {
  const { f, errors } = readPerson(data);
  const shows = Object.keys(SHOWS).filter(k => [data?.shows].flat().includes(k)).map(k => SHOWS[k]);
  if (!shows.length) errors.shows = 'Pick at least one show.';
  const act = oneLine(data?.act).slice(0, 200);
  const link = oneLine(data?.link).slice(0, 500);
  const experience = Object.hasOwn(EXPERIENCE, data?.experience) ? EXPERIENCE[data.experience] : '';
  if (!experience) errors.experience = 'Pick the one that fits best.';
  const text = [`Wants to play: ${shows.join(' and ')}`, `Name: ${f.name}`, act && `Act or team: ${act}`, `Email: ${f.email}`,
    `Experience: ${experience}`, link && `Link: ${link}`, f.message && `\n${f.message}`].filter(Boolean).join('\n');
  return { errors, from: f, subject: `${shows.join(' + ')} application from ${f.name}`, text };
}

/** The site key is public. The page loads Turnstile only when it gets one. */
export const handleFormConfig = ({ env }) => json(200, { turnstile: turnstileOn(env) ? env.TURNSTILE_SITE_KEY : null });

export const handleContact = ctx => handleForm(ctx, readForm);
export const handleApply = ctx => handleForm(ctx, readApplication);

async function handleForm({ request, env }, read) {
  // Browsers always send Origin on a POST, so a missing one isn't our page.
  if (request.headers.get('origin') !== new URL(request.url).origin) return json(403, { error: 'wrong origin' });
  if (!/^application\/json\b/i.test(request.headers.get('content-type') || '')) return json(415, { error: 'send json' });

  const ip = request.headers.get('cf-connecting-ip') || 'unknown';
  if (env.CONTACT_LIMIT) {
    const { success } = await env.CONTACT_LIMIT.limit({ key: ip });
    if (!success) return json(429, { error: 'too many messages' });
  }

  const body = await readLimited(request, MAX_BYTES);
  if (body === null) return json(413, { error: 'too large' });
  let data;
  try { data = JSON.parse(body); } catch { return json(400, { error: 'not json' }); }

  // Hidden field that only bots fill in. Answer as if it worked.
  if (data?.website) return json(200, { ok: true });

  const { errors, from, subject, text } = read(data);
  if (Object.keys(errors).length) return json(422, { errors });

  if (turnstileOn(env) && !await passesTurnstile(data.turnstile, env, ip)) return json(403, { error: 'check failed' });

  if (!env.RESEND_API_KEY) return json(503, { error: 'form email is not configured: missing RESEND_API_KEY' });

  const res = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: { authorization: `Bearer ${env.RESEND_API_KEY}`, 'content-type': 'application/json' },
    body: JSON.stringify({
      from: env.CONTACT_FROM,
      to: [env.CONTACT_TO],
      reply_to: from.email,
      subject,
      text,
    }),
  });
  if (!res.ok) {
    console.error('Resend answered', res.status, (await res.text()).slice(0, 300));
    return json(502, { error: 'could not send' });
  }
  return json(200, { ok: true });
}
