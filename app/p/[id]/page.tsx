import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { currentUser } from '@/lib/auth';
import { all } from '@/lib/db';
import { getPost, isMembersOnly } from '@/lib/queries';
import { timeAgo } from '@/lib/format';
import { Notice, PostCard, ReportButton } from '@/components/ui';
import { ShareBar } from '@/components/share';
import { createReply, deletePost, deleteReply, editPost } from '@/app/actions';

type Props = { params: Promise<{ id: string }>; searchParams: Promise<Record<string, string | string[] | undefined>> };

export async function generateMetadata({ params }: { params: Promise<{ id: string }> }): Promise<Metadata> {
  const { id } = await params;
  const post = await getPost(id, null);
  if (!post) return {};
  const first = post.body.split('\n')[0].trim();
  const title = first.length > 70 ? `${first.slice(0, 69)}…` : first;
  const description = `${post.kind === 'idea' ? 'An idea' : 'A post'} by @${post.handle} on Corner Table — ${post.body.replace(/\s+/g, ' ').slice(0, 140)}`;
  return {
    title: `${title} · Corner Table`,
    description,
    alternates: { canonical: `/p/${id}` },
    openGraph: { title, description, url: `/p/${id}`, siteName: 'Corner Table', type: 'article' },
    twitter: { card: 'summary_large_image', title, description },
  };
}

export default async function PostPage({ params, searchParams }: Props) {
  const { id } = await params;
  const sp = await searchParams;
  const me = await currentUser();
  const post = await getPost(id, me);
  if (!post) {
    if (!me && await isMembersOnly(id)) {
      return (
        <div className="card" style={{ textAlign: 'center', padding: 28 }}>
          <h1 style={{ fontSize: 20 }}>🔒 This post is for members</h1>
          <p className="muted">The author shared it with signed-in members only. Pull up a chair to read it.</p>
          <Link className="btn" href={`/login?next=${encodeURIComponent(`/p/${id}`)}`}>Sign in to read</Link>
        </div>
      );
    }
    notFound();
  }
  const back = `/p/${id}`;
  const replies = await all<{ id: string; author_id: string; body: string; created_at: string; handle: string }>(
    `SELECT r.id, r.author_id, r.body, r.created_at, u.handle FROM replies r JOIN users u ON u.id = r.author_id
     WHERE r.post_id = ? AND r.visibility = 'public' ORDER BY r.created_at`,
    id,
  );
  const mine = me?.id === post.author_id;
  const editing = mine && sp.edit === '1';

  const base = process.env.APP_URL || '';
  // Structured data so search engines understand this is a discussion with replies.
  const ld = {
    '@context': 'https://schema.org',
    '@type': 'DiscussionForumPosting',
    headline: post.body.split('\n')[0].trim().slice(0, 110),
    text: post.body.slice(0, 5000),
    url: `${base}/p/${post.id}`,
    datePublished: post.created_at,
    dateModified: post.updated_at,
    author: { '@type': 'Person', name: post.handle, url: `${base}/u/${post.handle}` },
    interactionStatistic: [
      { '@type': 'InteractionCounter', interactionType: 'https://schema.org/CommentAction', userInteractionCount: post.reply_count },
      { '@type': 'InteractionCounter', interactionType: 'https://schema.org/LikeAction', userInteractionCount: post.cheer_count + post.interest_count },
    ],
    comment: replies.slice(0, 20).map((r) => ({
      '@type': 'Comment',
      text: r.body.slice(0, 2000),
      datePublished: r.created_at,
      author: { '@type': 'Person', name: r.handle, url: `${base}/u/${r.handle}` },
    })),
  };

  return (
    <>
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(ld).replace(/</g, '\\u003c') }} />
      <Notice sp={sp} />
      <PostCard post={post} me={me} back={back} full />
      <ShareBar url={`${base}/p/${post.id}`} text={post.body.split('\n')[0].trim().slice(0, 100)} />

      <div className="row small" style={{ gap: 16 }}>
        {mine && (
          <details id="edit" className="edit-box" open={editing}>
            <summary>✏️ Edit post</summary>
            <form action={editPost}>
              <input type="hidden" name="post_id" value={post.id} />
              <label htmlFor="edit-body">Text (the first line is the title)</label>
              <textarea id="edit-body" name="body" required defaultValue={post.body} autoFocus={editing} />
              <input type="url" name="link_url" defaultValue={post.link_url ?? ''} placeholder="https:// link (optional)" aria-label="Link" style={{ marginTop: 6 }} />
              {post.project_id ? (
                <input type="hidden" name="audience" value="public" />
              ) : (
                <>
                  <label htmlFor="edit-audience">Who can see this</label>
                  <select id="edit-audience" name="audience" defaultValue={post.audience}>
                    <option value="public">🌐 Everyone (also search engines)</option>
                    <option value="members">🔒 Members only (signed-in people)</option>
                  </select>
                </>
              )}
              <div className="row" style={{ marginTop: 8 }}>
                <button type="submit">Save changes</button>
                <Link href={`/p/${post.id}`} className="btn ghost">Cancel</Link>
              </div>
            </form>
          </details>
        )}
        {mine && !post.started_project_id && (
          <form action={deletePost}>
            <input type="hidden" name="post_id" value={post.id} />
            <button className="plain" type="submit">Delete</button>
          </form>
        )}
        {me && !mine && <ReportButton type="post" id={post.id} back={back} />}
      </div>

      <div className="section-title">Replies</div>
      {replies.length === 0 && <p className="muted small">No replies yet.</p>}
      {replies.map((r) => (
        <div className="reply" key={r.id}>
          <div className="meta">
            <Link className="who" href={`/u/${r.handle}`}>@{r.handle}</Link>
            <span>·</span>
            <span title={new Date(r.created_at).toUTCString()}>{timeAgo(r.created_at)}</span>
          </div>
          <div className="body">{r.body}</div>
          <div className="row small" style={{ gap: 14 }}>
            {me?.id === r.author_id && (
              <form action={deleteReply}>
                <input type="hidden" name="reply_id" value={r.id} />
                <button className="plain" type="submit">Delete</button>
              </form>
            )}
            {me && me.id !== r.author_id && <ReportButton type="reply" id={r.id} back={back} />}
          </div>
        </div>
      ))}

      {me ? (
        <form action={createReply} className="composer">
          <input type="hidden" name="post_id" value={post.id} />
          <label htmlFor="reply-body">Reply</label>
          <textarea id="reply-body" name="body" required placeholder="Add to the conversation" />
          <div className="row"><button type="submit">Reply</button></div>
        </form>
      ) : (
        <p className="small"><Link href={`/login?next=${encodeURIComponent(back)}`}>Sign in to reply</Link></p>
      )}
    </>
  );
}
