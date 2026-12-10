export function deploymentSettings(env = process.env) {
  const railway = Boolean(env.RAILWAY_ENVIRONMENT_ID || env.RAILWAY_PUBLIC_DOMAIN);
  const configured = env.PUBLIC_ORIGIN || (env.RAILWAY_PUBLIC_DOMAIN ? `https://${env.RAILWAY_PUBLIC_DOMAIN}` : '');
  let publicOrigin = '';
  if (configured) {
    const url = new URL(configured);
    if (!['https:','http:'].includes(url.protocol) || url.username || url.password || url.pathname !== '/' || url.search || url.hash) {
      throw new Error('PUBLIC_ORIGIN must contain only the website origin, for example https://your-app.up.railway.app');
    }
    publicOrigin = url.origin;
  }
  return { railway, publicOrigin, host: env.HOST || (railway ? '0.0.0.0' : '127.0.0.1') };
}
