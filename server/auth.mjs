import { scrypt, randomBytes, createHash, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';
import { fail, text } from './validation.mjs';
const derive = promisify(scrypt);
const SESSION_TTL = 30 * 24 * 60 * 60;
const hashToken = (value) => createHash('sha256').update(value).digest('hex');
const tokenOf = (request) => /(?:^|; )snowdrop=([a-f0-9]{64})(?:;|$)/.exec(request.headers.cookie ?? '')?.[1];

export async function hashPassword(password) {
  if (typeof password !== 'string' || password.length < 10 || password.length > 128) {
    fail(400,'비밀번호는 10~128자로 입력해 주세요.');
  }
  const salt = randomBytes(16).toString('hex');
  return salt+':'+(await derive(password,salt,64)).toString('hex');
}
async function matches(value, signature = '00000000000000000000000000000000:'+ '00'.repeat(64)) {
  if (typeof value !== 'string' || value.length > 128) return false;
  const [salt,hex] = signature.split(':');
  return timingSafeEqual(await derive(value,salt,64),Buffer.from(hex,'hex'));
}
export function emailAddress(value) {
  const email = text(value,254).toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) fail(400,'이메일 주소를 확인해 주세요.');
  return email;
}
export async function authenticate(db,email,password) {
  const row = db.one('SELECT id,password FROM people WHERE email=?',emailAddress(email));
  if (!(await matches(password,row?.password)) || !row) fail(401,'이메일 또는 비밀번호를 확인해 주세요.');
  return row.id;
}
export function session(db,request) {
  const token = tokenOf(request);
  return token ? db.one(`SELECT p.id,p.name,p.role,p.status,p.settings,p.revision FROM sessions s
    JOIN people p ON p.id=s.person WHERE s.token_hash=? AND s.until>?`,hashToken(token),Date.now()) : undefined;
}
export function createSession(db, response, person, secure) {
  const token = randomBytes(32).toString('hex');
  db.run('DELETE FROM sessions WHERE until<=?',Date.now());
  db.run('INSERT INTO sessions VALUES(?,?,?)',hashToken(token),person,Date.now()+SESSION_TTL*1000);
  response.setHeader('Set-Cookie','snowdrop='+token+'; HttpOnly; SameSite=Lax; Path=/; Max-Age='+SESSION_TTL+(secure?'; Secure':''));
}
export function clearSession(db, request, response, secure) {
  const token = tokenOf(request);
  if(token) db.run('DELETE FROM sessions WHERE token_hash=?',hashToken(token));
  response.setHeader('Set-Cookie','snowdrop=; HttpOnly; SameSite=Lax; Path=/; Max-Age=0'+(secure?'; Secure':''));
}
