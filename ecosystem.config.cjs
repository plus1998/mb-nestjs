const { realpathSync } = require("node:fs");
const { join } = require("node:path");

// Resolve the version directory behind the current symlink so PM2 pins each process to one immutable release.
const releaseRoot = realpathSync(__dirname);

module.exports = {
  apps: [
    {
      name: "mb-admin",
      cwd: releaseRoot,
      script: join(releaseRoot, "apps/api/dist/main.js"),
      instances: "max",
      exec_mode: "cluster",
      env: {
        NODE_ENV: "production",
      },
      kill_timeout: 8000,
      listen_timeout: 10000,
      max_memory_restart: "512M",
      merge_logs: true,
      time: true,
    },
  ],
};
