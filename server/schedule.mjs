import { day, fail } from './validation.mjs';
export const rooms = ['H', 'R', '2F'];
export const slots = (weekday) => weekday === 0 || weekday === 6 ? [660, 780, 900] : [1200, 1320];
const DAY_MS = 86_400_000;
const monday = Date.parse('1970-01-05T00:00:00Z');
export function planSchedule(templates, existing, from, until) {
  const first = Date.parse(day(from));
  const last = Date.parse(day(until));
  if (last < first || (last - first) / DAY_MS > 61) fail(400, '최대 62일씩 편성할 수 있습니다.');
  const entries = [];
  const conflicts = [];
  for (let time = first; time <= last; time += DAY_MS) {
    const date = new Date(time);
    const label = date.toISOString().slice(0,10);
    const weekday = date.getUTCDay();
    const daily=templates.filter(t=>t.weekday===weekday);
    if(weekday>=1&&weekday<=5&&new Set(daily.map(t=>t.channel)).size>3){
      conflicts.push({day:label,start:1200,reason:'평일 정기 합주는 하루에 최대 3팀까지 편성할 수 있습니다.'});
      continue;
    }
    for (const start of slots(weekday)) {
      const group = templates.filter(t => t.weekday === weekday && t.start === start)
        .sort((a,b) => a.priority-b.priority || a.channel-b.channel);
      if (!group.length) continue;
      if (group.length > 3) {
        conflicts.push({ day: label, start, reason: '한 시간대에 최대 3팀까지 편성할 수 있습니다.' });
        continue;
      }
      const twoRooms=group.length===2 || (weekday>=1 && weekday<=5 && new Set(daily.map(t=>t.channel)).size===2);
      const available = twoRooms?rooms.slice(0,2):rooms;
      const week = Math.floor((time - monday) / (7 * DAY_MS));
      const size = Math.max(group.length, 1);
      const rotate = ((week % size) + size) % size;
      const assignments = [];
      // Reserve every fixed room first, including teams later in the regular order.
      for (const [index, team] of group.entries()) {
        const preferred = group.length === 1 ? 'H' : rooms[(index + rotate) % size];
        assignments.push({ team, preferred });
      }
      const overlaps = (e) => e.day === label && e.start < start+120 && e.finish > start;
      const booked = [...existing, ...entries].filter(overlaps);
      const claimed = new Set(booked.map(e => e.room).filter(Boolean));
      for (const {team,preferred} of assignments.sort((a,b) => Number(Boolean(b.team.fixed_room))-Number(Boolean(a.team.fixed_room)))) {
        if (booked.some(e => e.channel === team.channel)) continue;
        const room = team.fixed_room
          ? (claimed.has(team.fixed_room) || !available.includes(team.fixed_room) ? null : team.fixed_room)
          : [preferred, ...available].find(r => !claimed.has(r));
        if (!room) {
          conflicts.push({day: label, start, team: team.title, reason: twoRooms && team.fixed_room==='2F' ? '두 팀 편성은 홀·룸을 사용합니다. 고정 합주실을 변경해 주세요.' : '합주실이 이미 사용 중입니다.'});
          continue;
        }
        claimed.add(room);
        entries.push({channel:team.channel, title:team.title, day:label, start, finish:start+120, room});
      }
    }
  }
  return { entries, conflicts };
}
