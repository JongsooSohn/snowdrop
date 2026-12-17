import {slots} from './schedule.mjs';
import {channelAccess,visiblePost} from './community.mjs';
import {integer,text,fail,httpsUrl,list} from './validation.mjs';

export function proposals(db,user,channel) {
  const {after_post}=channelAccess(db,user,channel);
  return db.all(`SELECT MAX(p.id) AS post,s.id AS song,s.title,s.artist FROM posts p
    JOIN feeds f ON f.id=p.feed JOIN song_posts sp ON sp.post=p.id JOIN songs s ON sp.song=s.id
    LEFT JOIN chat_posts ch ON ch.post=p.id
    WHERE f.channel=? AND p.id>? AND (ch.shared IS NULL OR ch.shared=1)
    GROUP BY s.id ORDER BY post DESC LIMIT 50`,channel,after_post);
}
export function proposalOptions(db,user,channel,ids) {
  const selected=list(ids,8,x=>integer(x));
  if(selected.length<2)fail(400,'후보곡을 2~8곡 선택해 주세요.');
  const available=proposals(db,user,channel);
  return selected.map(post=>{
    const song=available.find(item=>item.post===post);
    if(!song)fail(400,'이 채널의 최신 곡 제안만 선택해 주세요.');
    return song;
  });
}
export function practiceRoutes({get,post,id,db}){
  get('/channels'+id+'/practice','active',({args,user})=>{
    const channel=integer(args[0]);
    const {after_post}=channelAccess(db,user,channel);
    const rounds=db.all(`SELECT r.poll,r.proposals,r.chosen,t.event FROM rehearsal_polls r
      JOIN polls p ON p.id=r.poll JOIN poll_posts pp ON pp.poll=p.id
      LEFT JOIN rehearsal_tracks t ON t.poll=p.id WHERE p.channel=? AND pp.post>? ORDER BY p.id DESC LIMIT 40`,channel,after_post);
    return {candidates:proposals(db,user,channel), rounds:rounds.map(r=>({...r,proposals:JSON.parse(r.proposals)})),events:db.all(
      "SELECT id,day,start,room FROM events WHERE channel=? AND kind='rehearsal' AND datetime(day,'+'||finish||' minutes')>datetime('now','+9 hours') ORDER BY day,start LIMIT 50",channel)};
  });
  post('/polls'+id+'/confirm','active',({user,args,body:b})=>db.transaction(()=>{
    const poll=integer(args[0]);
    const p=db.one('SELECT p.channel,r.* FROM polls p JOIN rehearsal_polls r ON r.poll=p.id WHERE p.id=?',poll);
    if(!p)fail(404,'선곡 투표를 찾을 수 없습니다.');
    channelAccess(db,user,p.channel,true);
    if(p.chosen!=null)fail(400,'이미 확정된 투표입니다.');
    const choices=JSON.parse(p.proposals);
    const index=integer(b.choice,0,choices.length-1);
    const {song,post}=choices[index];
    visiblePost(db,user,post);
    const event=integer(b.event);
    if(!db.one("SELECT id FROM events WHERE id=? AND channel=? AND kind='rehearsal' AND datetime(day,'+'||finish||' minutes')>datetime('now','+9 hours')",event,p.channel))fail(400,'앞으로 예정된 같은 채널 합주를 선택해 주세요.');
    if(db.one('SELECT poll FROM rehearsal_tracks WHERE event=? AND song=?',event,song))fail(400,'이미 연습 목록에 추가된 곡입니다.');
    db.run('UPDATE rehearsal_polls SET chosen=?,decided_by=? WHERE poll=?',index,user.id,poll);
    db.run('INSERT INTO rehearsal_tracks(poll,event,song,music_key,bpm,notes,reference) VALUES(?,?,?,?,?,?,?)',
      poll,event,song,text(b.key??'',16,false),b.bpm?integer(b.bpm,20,400):null,text(b.notes??'',500,false),httpsUrl(b.url));
    db.run('UPDATE feeds SET revision=revision+1 WHERE channel=?',p.channel);
    return {event};
  }));
  get('/rehearsals'+id,'active',({user,args})=>{
    const e=db.one("SELECT e.*,c.name FROM events e JOIN channels c ON c.id=e.channel WHERE e.id=? AND e.kind='rehearsal'",integer(args[0]));
    if(!e)fail(404,'합주 일정을 찾을 수 없습니다.');
    const {after_post}=channelAccess(db,user,e.channel);
    const tracks=db.all(`SELECT t.*,s.title,s.artist,pp.post FROM rehearsal_tracks t JOIN songs s ON s.id=t.song
      JOIN poll_posts pp ON pp.poll=t.poll WHERE event=? AND pp.post>? ORDER BY t.poll`,e.id,after_post);
    return {...e,tracks};
  });
}

// Keep an append-only history. Only the difference from prior linked receipts is posted.
export function reconcileDues(db,person,month,total,actor,date,link) {
  const prior=db.one(`SELECT COUNT(*) AS n,COALESCE(SUM(l.amount),0) AS paid FROM dues_entries d
    JOIN ledger l ON l.id=d.entry WHERE d.person=? AND d.month=?`,person,month);
  if(!link&&!prior.n)return;
  const delta=total-prior.paid;
  if(!delta)return;
  const member=db.one('SELECT name FROM people WHERE id=?',person);
  const entry=db.run('INSERT INTO ledger(day,description,amount,actor) VALUES(?,?,?,?)',
    date,month+' 회비'+(prior.n?' 정정':'')+' · '+member.name,delta,actor);
  db.run('INSERT INTO dues_entries(person,month,entry) VALUES(?,?,?)',person,month,Number(entry.lastInsertRowid));
}

export function sharedPlayers(db,entry) {
  return db.all(`SELECT DISTINCT other.channel,c.name FROM memberships mine
    JOIN memberships other ON mine.person=other.person
    JOIN channels c ON c.id=other.channel AND c.kind='team'
    WHERE mine.channel=? AND other.channel<>?`,entry.channel,entry.channel);
}
export function playerConflict(group,entry,events) {
  const overlap=events.find(e=>e.day===entry.day && e.start<entry.finish && e.finish>entry.start &&
    group.some(team=>team.channel===e.channel));
  if(!overlap)return null;
  const alternative=slots(new Date(entry.day).getUTCDay()).find(start=>start!==entry.start&&!events.some(e=>
    e.day===entry.day&&e.start<start+120&&e.finish>start&&(e.channel===entry.channel||e.room===entry.room||group.some(t=>t.channel===e.channel))));
  return {day:entry.day,start:entry.start,team:entry.title,
    reason:group.find(team=>team.channel===overlap.channel).name+' 팀과 같은 회원이 있습니다. '+
      (alternative?'대안 · '+Math.floor(alternative/60)+'시 '+entry.room:'다른 시간을 선택해 주세요.')};
}
