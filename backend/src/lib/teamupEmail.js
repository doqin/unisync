import { env } from '../config/env.js';

const base = 'https://api.brevo.com/v3';

function compose({ post, request, actor }, address, config) {
  const applied = request.status === 'pending';
  const result = request.status === 'accepted' ? 'chấp nhận' : 'từ chối';
  const name = actor.full_name || 'Một sinh viên';
  const title = post.title.replace(/[\r\n]+/g, ' ');
  const url = new URL('/teamups/' + post.id, config.FRONTEND_URL);
  const text = applied
    ? name + ' vừa gửi yêu cầu tham gia đội của bạn.'
    : name + ' đã ' + result + ' yêu cầu tham gia của bạn.';
  return {
    sender: { name: 'UniSync', email: config.BREVO_SENDER_EMAIL },
    to: [{ email: address }],
    subject: '[UniSync] ' + (applied ? 'Yêu cầu mới' : 'Yêu cầu đã được ' + result) + ' – ' + title,
    textContent: [text, 'Bài tuyển “' + title + '”', 'Xem chi tiết tại ' + url.href].join('\n\n'),
  };
}

async function balance(config, http) {
  if (!config.BREVO_API_KEY || !config.BREVO_SENDER_EMAIL) return { failure: 'config' };
  try {
    const response = await http(base + '/account', {
      headers: { 'api-key': config.BREVO_API_KEY }, signal: AbortSignal.timeout(1000),
    });
    if (!response.ok) return { failure: 'account_' + response.status };
    const account = await response.json();
    const credits = account.plan?.find((p) => p.creditsType === 'sendLimit')?.credits;
    return Number.isInteger(credits) ? { credits } : { failure: 'balance' };
  } catch {
    return { failure: 'account_unavailable' };
  }
}

// Supabase Auth's getUserById has no AbortSignal option. Only race the lookup:
// a late resolution must never continue on to send an email.
async function recipientAddress(sb, id) {
  let timer;
  try {
    const lookup = Promise.resolve().then(() => sb.auth.admin.getUserById(id)).catch(() => null);
    const result = await Promise.race([
      lookup,
      new Promise((resolve) => { timer = setTimeout(resolve, 1000, null); }),
    ]);
    return result?.error ? null : result?.data?.user?.email;
  } finally {
    clearTimeout(timer);
  }
}

// Do not log Auth/Brevo response bodies. A timeout is ambiguous, never retry it automatically.
export async function notifyTeamup(sb, event, { config = env, http = fetch } = {}) {
  const { request, post } = event;
  if (!['pending', 'accepted', 'declined'].includes(request.status)) return;
  try {
    // Share four seconds across balance, reservation, Auth and delivery.
    // Leave a separate, short window to persist the receipt even after a timeout.
    const deadline = AbortSignal.timeout(4000);
    const { credits, failure } = await balance(config, http);
    const { data: reserved, error } = await sb.rpc('reserve_teamup_mail', {
      p_request: request.id, p_event: request.status, p_credits: credits ?? null, p_failure: failure ?? null,
    }).abortSignal(AbortSignal.timeout(1000));
    if (error) throw error;
    if (!reserved) return;

    let outcome = 'failed';
    let reason = 'recipient';
    try {
      const recipient = request.status === 'pending' ? post.author_id : request.user_id;
      const address = await recipientAddress(sb, recipient);
      if (!address) throw new Error('recipient');
      reason = 'config';
      const payload = compose(event, address, config);
      reason = 'deadline';
      deadline.throwIfAborted();
      outcome = 'unknown';
      reason = 'transport';
      const response = await http(base + '/smtp/email', {
        method: 'POST', signal: AbortSignal.any([deadline, AbortSignal.timeout(2000)]),
        headers: { 'api-key': config.BREVO_API_KEY, 'content-type': 'application/json' },
        body: JSON.stringify(payload),
      });
      outcome = response.ok ? 'submitted' : 'failed';
      reason = response.ok ? null : 'brevo_' + response.status;
    } catch {
      // Preserve the last stage for the receipt.
    }
    const { error: receiptError } = await sb.from('teamup_mail_log')
      .update({ outcome, reason }).eq('request_id', request.id).eq('event', request.status)
      .abortSignal(AbortSignal.timeout(750));
    if (receiptError) throw receiptError;
  } catch {
    console.warn('Không ghi được nhật ký email Team-up', request.id, request.status);
  }
}
