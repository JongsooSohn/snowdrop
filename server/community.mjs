import { fail } from './validation.mjs';
import { saveArchive } from './attachments.mjs';

export function channelAccess(db, user, channel, manage = false) {
  if (user.status !== 'active') fail(403, '활동 중인 회원만 이용할 수 있습니다.');
  const membership = db.one('SELECT role,after_post FROM memberships WHERE person=? AND channel=?',user.id,channel);
  if (!membership && user.role !== 'admin') fail(403, '이 채널에 접근할 수 없습니다.');
  if (manage && user.role !== 'admin' && membership?.role !== 'manager') fail(403, '채널 관리자 권한이 필요합니다.');
  return membership ?? {role:'manager',after_post:0};
}

export function addMember(db, person, channel, role = 'member') {
  const account = db.one('SELECT status FROM people WHERE id=?',person);
  const place = db.one('SELECT id FROM channels WHERE id=?',channel);
  if (!place || account?.status !== 'active') fail(409,'활동 중인 회원과 채널을 확인해 주세요.');
  const {count} = db.one('SELECT COALESCE(MAX(id),0) AS count FROM posts');
  db.run(`INSERT INTO memberships(person,channel,role,after_post) VALUES(?,?,?,?)
    ON CONFLICT(person,channel) DO UPDATE SET role=excluded.role`,person,channel,role,count);
  db.run('UPDATE people SET revision=revision+1 WHERE id=?',person);
}

const selectPosts = `
 SELECT p.id,p.body,p.pinned,p.created,u.name AS author,
   s.id AS song_id,s.title AS song_title,s.artist AS song_artist,s.url AS song_url
 FROM posts p JOIN people u ON u.id=p.author
 LEFT JOIN song_posts ps ON ps.post=p.id LEFT JOIN songs s ON s.id=ps.song
 WHERE p.feed=? AND p.id>? AND p.id<?`;
export function feedPage(db, feed, since, before, size, person, preview = false) {
  const rows = db.all(selectPosts+' ORDER BY p.id DESC LIMIT ?',feed,since,before,size+1);
  const next = rows.length > size ? rows[size-1].id : null;
  if (next) rows.pop();
  if (!rows.length) return {items:[],next:null};
  const identifiers = JSON.stringify(rows.map(row=>row.id));
  const grouped = (rows, key) => {
    const buckets=new Map();
    for(const {[key]:id,...row} of rows){
      const bucket=buckets.get(id)??[];
      bucket.push(row);
      buckets.set(id,bucket);
    }
    return buckets;
  };
  const latestOnly = preview ? 'AND r.id=(SELECT MAX(last.id) FROM replies last WHERE last.post=r.post)' : '';
  const replies=grouped(db.all(`SELECT r.post,r.id,r.body,r.created,u.name AS author FROM replies r
    JOIN people u ON u.id=r.author WHERE r.post IN (SELECT value FROM json_each(?)) ${latestOnly} ORDER BY r.id`,identifiers),'post');
  const totals=preview?new Map(db.all('SELECT post,COUNT(*) AS n FROM replies WHERE post IN (SELECT value FROM json_each(?)) GROUP BY post',identifiers).map(r=>[r.post,r.n])):null;
  const reactions=grouped(db.all(`SELECT post,kind,COUNT(*) AS count,MAX(person=?) AS mine FROM reactions
    WHERE post IN (SELECT value FROM json_each(?)) GROUP BY post,kind`,person,identifiers),'post');
  const media=grouped(db.all(`SELECT m.post,m.id,m.mime,m.name,m.digest,
      COALESCE((SELECT SUM(length(c.bytes)) FROM media_chunks c WHERE c.media=m.id),length(m.bytes)) AS length
    FROM media m WHERE m.post IN (SELECT value FROM json_each(?)) ORDER BY id`,identifiers),'post');
  const items=rows.map(p=>({...p,...(preview?{replyCount:totals.get(p.id)??0}:{}),replies:replies.get(p.id)??[],reactions:reactions.get(p.id)??[],media:media.get(p.id)??[]}));
  return {items,next};
}

export function freezeChannel(db, person, channel) {
  const membership = db.one('SELECT after_post FROM memberships WHERE person=? AND channel=?',person,channel);
  if (!membership) return;
  const {name} = db.one('SELECT name FROM channels WHERE id=?',channel);
  const feeds = db.all('SELECT id,name FROM feeds WHERE channel=? ORDER BY id',channel);
  for (const feed of feeds) {
    feed.items = [];
    let before = Number.MAX_SAFE_INTEGER;
    do {
      const page = feedPage(db,feed.id,membership.after_post,before,100,person);
      feed.items.push(...page.items);
      before = page.next;
    } while (before);
  }
  const archive = saveArchive(db,person,channel,name,feeds);
  for (const feed of feeds) {
    for (const post of feed.items) {
      for (const item of post.media) db.run('INSERT INTO archive_media(archive,media) VALUES(?,?)',archive,item.id);
    }
  }
  db.run('DELETE FROM memberships WHERE person=? AND channel=?',person,channel);
  db.run('UPDATE people SET revision=revision+1 WHERE id=?',person);
}

export function visiblePost(db,user,id) {
  const post = db.one('SELECT p.id,p.feed,f.channel FROM posts p JOIN feeds f ON f.id=p.feed WHERE p.id=?',id);
  if (!post) fail(404,'게시글을 찾을 수 없습니다.');
  const membership = channelAccess(db,user,post.channel);
  if (post.id <= membership.after_post) fail(404,'게시글을 찾을 수 없습니다.');
  return post;
}
