import { pathToFileURL } from 'node:url';

export function checkReleaseBackend(value) {
  if (!value?.trim()) throw new Error('Set the GitHub Actions repository variable MAIN_VITE_BACKEND_URL before building installers.');
  let url;
  try { url = new URL(value.trim()); } catch { throw new Error('MAIN_VITE_BACKEND_URL must be a valid HTTPS origin.'); }
  if (url.protocol !== 'https:' || url.username || url.password || url.search || url.hash || url.pathname !== '/' ||
      ['localhost', '[::1]', '0.0.0.0'].includes(url.hostname) || /^127\./.test(url.hostname) || url.hostname.endsWith('.localhost')) {
    throw new Error('MAIN_VITE_BACKEND_URL must be a non-local HTTPS origin without credentials, a path, query, or fragment.');
  }
  return url.origin;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  checkReleaseBackend(process.env.MAIN_VITE_BACKEND_URL);
  console.log('Release backend configuration is valid.');
}
