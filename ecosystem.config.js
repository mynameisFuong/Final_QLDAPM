module.exports = {
  apps: [
    {
      name: 'martech100',
      script: 'server.js',
      cwd: __dirname,
      // Single instance: hosts Zalo Personal socket sessions, cron jobs,
      // bulk worker, and Next.js in one process.
      instances: 1,
      exec_mode: 'fork',
      autorestart: true,
      watch: false,
      node_args: '--max-old-space-size=2048',
      max_memory_restart: '2560M',
      kill_timeout: 15000,
      env: {
        NODE_ENV: 'production',
        PORT: Number(process.env.PORT) || 3030,
      },
      merge_logs: true,
      out_file: 'logs/out.log',
      error_file: 'logs/error.log',
      time: true,
    },
  ],
};
