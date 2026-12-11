import { sql } from '#lib/server/db.js';

interface Row {
	id: string;
	access_type: string;
	groups_json: string;
	created_at: number;
	expires_at: number;
	revoked_at: number | null;
}

/** "Connected apps": the user-facing side of consent management on the platform. */
export function listMockGrants() {
	return sql.all<Row>('SELECT * FROM mock_grants ORDER BY created_at DESC LIMIT 20').map((r) => ({
		id: r.id,
		accessType: r.access_type,
		groups: JSON.parse(r.groups_json) as string[],
		createdAt: r.created_at,
		expiresAt: r.expires_at,
		revokedAt: r.revoked_at
	}));
}

/** User revokes from the platform side, like myaccount.google.com/connections. */
export function revokeMockGrant(id: string) {
	sql.run(
		'UPDATE mock_grants SET revoked_at = ? WHERE id = ? AND revoked_at IS NULL',
		Date.now(),
		id
	);
	sql.run('DELETE FROM mock_tokens WHERE grant_id = ?', id);
}
