// The Cloudflare end of the score service. One Durable Object holds all the
// data. What the service does is in api.js and store.js.
import page from './admin.html';
import { handle, limiter } from './api.js';
import { Store } from './store.js';

export default {
  fetch(request, env) {
    const { pathname } = new URL(request.url);
    if (request.method === 'GET' && pathname === '/admin') return adminPage();
    if (request.method !== 'POST') return new Response('Not found', { status: 404 });
    return env.SCORES.get(env.SCORES.idFromName('all')).fetch(request);
  },
};

export class Scores {
  constructor({ storage }, env) {
    this.set = {
      store: new Store((query, ...values) => storage.sql.exec(query, ...values).toArray()),
      origins: env.ORIGINS.split(' '),
      password: env.ADMIN_KEY,
      allow: limiter(),
    };
  }

  fetch(request) {
    return handle(request, this.set);
  }
}

function adminPage() {
  const nonce = crypto.randomUUID();
  return new Response(page.replaceAll('NONCE', nonce), {
    headers: {
      'content-type': 'text/html; charset=utf-8',
      'content-security-policy': `default-src 'none'; script-src 'nonce-${nonce}'; style-src 'nonce-${nonce}'; connect-src 'self'; form-action 'none'; base-uri 'none'; frame-ancestors 'none'`,
      'cache-control': 'no-store',
      'referrer-policy': 'same-origin',
      'x-robots-tag': 'noindex',
    },
  });
}
