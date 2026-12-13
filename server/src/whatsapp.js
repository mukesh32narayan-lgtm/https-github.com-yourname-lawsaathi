// WhatsApp Business Cloud API (Meta). Business-initiated messages must use approved templates.
import { waParam } from './util.js';

export const T = { digest: 'hearing_digest', order: 'order_update', missing: 'missing_update', client: 'client_update', login: 'login_code' };

export const live = env => env.WHATSAPP_DRY_RUN !== '1' && !!env.WHATSAPP_TOKEN && !!env.WHATSAPP_PHONE_NUMBER_ID;

export function templateBody(to, name, params, lang = 'en') {
  const components = [{ type: 'body', parameters: params.map(t => ({ type: 'text', text: waParam(t, 1000) })) }];
  // Authentication templates carry the code again in their copy-code button.
  if (name === T.login) components.push({ type: 'button', sub_type: 'url', index: '0', parameters: [{ type: 'text', text: params[0] }] });
  return { messaging_product: 'whatsapp', recipient_type: 'individual', to, type: 'template', template: { name, language: { code: lang }, components } };
}

// Sends (or, in dry-run, only records) one template message. Returns the outbox row.
export async function send(env, { userId = null, to, name, params }) {
  const at = new Date().toISOString();
  const logged = name === T.login ? ['******'] : params; // never store login codes
  const row = { user_id: userId, to_phone: to, template: name, params: JSON.stringify(logged), status: 'dry-run', wa_id: null, error: null, at };
  if (live(env)) {
    try {
      const r = await fetch(`https://graph.facebook.com/${env.WHATSAPP_API_VERSION || 'v24.0'}/${env.WHATSAPP_PHONE_NUMBER_ID}/messages`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${env.WHATSAPP_TOKEN}`, 'Content-Type': 'application/json' },
        body: JSON.stringify(templateBody(to, name, params, env.WHATSAPP_LANG || 'en'))
      });
      const j = await r.json().catch(() => ({}));
      if (r.ok && j.messages?.[0]?.id) { row.status = 'sent'; row.wa_id = j.messages[0].id; }
      else { row.status = 'failed'; row.error = String(j.error?.message || `HTTP ${r.status}`).slice(0, 300); }
    } catch (e) { row.status = 'failed'; row.error = String(e.message || e).slice(0, 300); }
  }
  await env.DB.prepare('INSERT INTO outbox(user_id,to_phone,template,params,status,wa_id,error,at) VALUES(?,?,?,?,?,?,?,?)')
    .bind(row.user_id, row.to_phone, row.template, row.params, row.status, row.wa_id, row.error, row.at).run();
  return row;
}

// Delivery receipts from the webhook: sent, delivered, read, failed.
export async function applyStatuses(env, payload) {
  const stmts = [];
  for (const e of payload?.entry || []) for (const ch of e.changes || []) for (const s of ch.value?.statuses || []) {
    if (!s.id || !s.status) continue;
    stmts.push(env.DB.prepare('UPDATE outbox SET status=?, error=COALESCE(?,error) WHERE wa_id=?')
      .bind(String(s.status), s.errors?.[0]?.title ? String(s.errors[0].title).slice(0, 300) : null, String(s.id)));
  }
  if (stmts.length) await env.DB.batch(stmts);
  return stmts.length;
}
