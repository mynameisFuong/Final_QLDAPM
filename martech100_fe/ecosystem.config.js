module.exports = {
  apps: [
    {
      name: "martech100-fe",
      cwd: __dirname,
      script: "node_modules/next/dist/bin/next",
      args: "start -p 3030",
      interpreter: "node",
      instances: 1,
      exec_mode: "fork",
      env: {
        NODE_ENV: "production",
        PORT: 3030,
      },
      max_memory_restart: "1GB",
      autorestart: true,
      watch: false,
      merge_logs: true,
      out_file: "logs/out.log",
      error_file: "logs/error.log",
      time: true,
    },
  ],
};
