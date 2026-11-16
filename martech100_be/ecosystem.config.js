module.exports = {
  apps: [
    {
      name: 'martech100-be',
      script: 'dist/main.js',
      cwd: __dirname,
      // Single instance: the app runs a nightly cron job (Facebook token
      // refresh) — running >1 instance would duplicate that job.
      instances: 1,
      exec_mode: 'fork',
      autorestart: true,
      watch: false,
      max_memory_restart: '2GB',
      env: {
        NODE_ENV: 'production',
      },
      time: true,
    },
  ],
};
