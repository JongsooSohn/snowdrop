export const securityHeaders = {
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'same-origin',
  'X-Frame-Options': 'DENY',
  'Content-Security-Policy': "default-src 'self'; script-src 'self'; style-src 'self' https://cdn.jsdelivr.net; font-src 'self' https://cdn.jsdelivr.net; img-src 'self' blob:; media-src 'self' blob:; base-uri 'none'; frame-ancestors 'none'; form-action 'self'",
};
export function errorStatus(error) {
  if (Number.isInteger(error?.status)) return error.status;
  if (error?.errcode===2067 || error?.errcode===1555 || /^(?:UNIQUE|PRIMARY KEY) constraint failed/i.test(error?.message??'')) return 409;
  return 500;
}
