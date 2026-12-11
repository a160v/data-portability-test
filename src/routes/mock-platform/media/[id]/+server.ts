import { error } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { getPosts, postImageSvg } from '#lib/server/mock-platform/content.js';

/** A user's picture on Chirp (generated, so the repo needs no binary assets). */
export const GET: RequestHandler = ({ params }) => {
	const post = getPosts().find((p) => p.id === Number(params.id));
	if (!post?.scene) error(404, 'No such picture');
	return new Response(postImageSvg(post), {
		headers: { 'content-type': 'image/svg+xml', 'cache-control': 'public, max-age=3600' }
	});
};
