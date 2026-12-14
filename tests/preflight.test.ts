import assert from 'node:assert/strict';
import {
	redirectUriIssues,
	consentRequestIssues,
	groupFromScope
} from '../src/lib/server/providers/google/preflight.ts';

const errs = (u: string) =>
	redirectUriIssues(u)
		.filter((i) => i.level === 'error')
		.map((i) => i.message);
const warns = (u: string) => redirectUriIssues(u).filter((i) => i.level === 'warn');
let n = 0;
const t = (name: string, fn: () => void) => {
	fn();
	n++;
	console.log('ok -', name);
};

t('localhost over http is fine (all loopback forms)', () => {
	for (const u of [
		'http://localhost:5173/auth/google/callback',
		'http://127.0.0.1:5173/cb',
		'http://[::1]:5173/cb',
		'http://app.localhost:5173/cb'
	])
		assert.deepEqual(redirectUriIssues(u), [], u);
});
t('https on a public domain is fine', () =>
	assert.deepEqual(redirectUriIssues('https://chirp.example.com/auth/google/callback'), [])
);
t('http on a real host is an error (the LAN/ngrok-over-http case)', () =>
	assert.equal(errs('http://workshop.example.com/cb').length, 1)
);
t('raw non-loopback IP is an error, http or https', () => {
	assert.ok(errs('https://192.168.1.20:5173/cb').some((m) => m.includes('raw IP')));
	assert.ok(errs('http://192.168.1.20:5173/cb').length >= 2); // scheme + ip
});
t('private TLDs warn', () => {
	assert.equal(warns('https://mac.local/cb').length, 1);
	assert.equal(warns('https://intranet/cb').length, 1);
	assert.equal(warns('https://chirp.example.com/cb').length, 0);
});
t('userinfo, fragment, wildcard, traversal, googleusercontent', () => {
	assert.ok(errs('https://u:p@chirp.example.com/cb').length);
	assert.ok(errs('https://chirp.example.com/cb#x').length);
	assert.ok(errs('https://*.example.com/cb').length);
	assert.ok(errs('https://chirp.example.com/a/../cb').some((m) => m.includes('traversal')));
	assert.ok(errs('https://chirp.example.com/a/%2e%2e/cb').some((m) => m.includes('traversal')));
	assert.deepEqual(errs('https://chirp.example.com/a..b/cb'), []);
	assert.ok(errs('https://x.googleusercontent.com/cb').length);
});
t('garbage in', () => assert.equal(errs('localhost:5173/cb').length, 1));

const url = (q: Record<string, string>) => {
	const u = new URL('https://accounts.google.com/o/oauth2/v2/auth');
	for (const [k, v] of Object.entries(q)) u.searchParams.set(k, v);
	return u;
};
const S = (g: string) => `https://www.googleapis.com/auth/dataportability.${g}`;
const ok = { redirect_uri: 'http://localhost:5173/auth/google/callback' };
t('clean request', () =>
	assert.deepEqual(
		consentRequestIssues(
			url({ ...ok, scope: S('myactivity.youtube'), include_granted_scopes: 'false' })
		),
		[]
	)
);
t('mixed scopes', () =>
	assert.ok(
		consentRequestIssues(
			url({
				...ok,
				scope: `${S('myactivity.youtube')} https://www.googleapis.com/auth/userinfo.email`
			})
		).some((i) => i.message.includes('cannot be mixed'))
	)
);
t('include_granted_scopes=true', () =>
	assert.ok(
		consentRequestIssues(
			url({ ...ok, scope: S('chrome.history'), include_granted_scopes: 'true' })
		).some((i) => i.message.includes('never allowed'))
	)
);
t('no scopes', () => assert.ok(consentRequestIssues(url({ ...ok })).length));
t('absurdly long request', () => {
	const scope = Array.from({ length: 60 }, (_, i) =>
		S(`group.number_${i}_with_a_rather_long_name`)
	).join(' ');
	assert.ok(
		consentRequestIssues(url({ ...ok, scope })).some((i) => i.message.includes('characters long'))
	);
});
t('groupFromScope', () => {
	assert.equal(groupFromScope(S('youtube.posts')), 'youtube.posts');
	assert.equal(groupFromScope('openid'), undefined);
});
console.log(`\n${n} tests passed`);
