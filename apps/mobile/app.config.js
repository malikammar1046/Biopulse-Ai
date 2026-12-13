/** Keep local HTTP development separate from production build configuration. */
module.exports = ({ config }) => {
  const production = process.env.APP_ENV === 'production' || process.env.EAS_BUILD_PROFILE === 'production';
  if (production) {
    for (const key of ['EXPO_PUBLIC_BACKEND_URL', 'EXPO_PUBLIC_SUPABASE_URL']) {
      const value = process.env[key];
      if (!value || !value.startsWith('https://')) throw new Error(`${key} must be an explicit HTTPS URL for production builds.`);
      const url = new URL(value);
      if (['localhost', '127.0.0.1', '10.0.2.2'].includes(url.hostname)) throw new Error(`${key} must not target a local development server.`);
    }
    if (!process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY) throw new Error('EXPO_PUBLIC_SUPABASE_ANON_KEY is required for production builds.');
  }
  return {
    ...config,
    android: { ...config.android, usesCleartextTraffic: !production },
    plugins: config.plugins.map(plugin => Array.isArray(plugin) && plugin[0] === 'expo-build-properties'
      ? [plugin[0], { ...plugin[1], android: { ...plugin[1].android, usesCleartextTraffic: !production } }]
      : plugin),
  };
};
