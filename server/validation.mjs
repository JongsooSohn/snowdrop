export class RequestError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}
export const fail = (status, message) => { throw new RequestError(status, message); };
export function text(value, length, required = true) {
  if (typeof value !== 'string' || value.trim().length > length || (required && !value.trim())) {
    fail(400, '입력 항목을 확인해 주세요.');
  }
  return value.trim();
}
export function integer(value, min = 1, max = Number.MAX_SAFE_INTEGER) {
  const number = typeof value === 'string' && /^-?\d+$/.test(value) ? Number(value) : value;
  if (!Number.isSafeInteger(number) || number < min || number > max) fail(400, '숫자 항목을 확인해 주세요.');
  return number;
}
export function choice(value, options) {
  if (!options.includes(value)) fail(400, '선택 항목을 확인해 주세요.');
  return value;
}
export function day(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d\d-\d\d$/.test(value)) fail(400, '날짜를 확인해 주세요.');
  const date = new Date(value + 'T00:00:00Z');
  if (!Number.isFinite(+date) || date.toISOString().slice(0, 10) !== value) fail(400, '날짜를 확인해 주세요.');
  return value;
}
export function list(value, max, transform) {
  if (!Array.isArray(value) || value.length > max) fail(400, '선택 항목을 확인해 주세요.');
  return [...new Set(value.map(transform))];
}
export function httpsUrl(value) {
  if (!value) return '';
  let url;
  try { url = new URL(text(value, 1000)); }
  catch { fail(400, '올바른 HTTPS 주소를 입력해 주세요.'); }
  if (url.protocol !== 'https:' || url.username || url.password) fail(400, '올바른 HTTPS 주소를 입력해 주세요.');
  return url.href;
}
