module.exports = {
  apps: [
    {
      name: "mb-admin",
      cwd: "./apps/api",
      script: "dist/main.js",
      instances: "max",
      exec_mode: "cluster",
      env: {
        NODE_ENV: "production",
      },
      kill_timeout: 8000,
      max_memory_restart: "512M",
    },
  ],
};
