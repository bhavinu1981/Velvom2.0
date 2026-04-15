module.exports = { apps: [{
  name: 'groww-algo-trader',
  script: './server.js',
  instances: 1,
  autorestart: true,
  watch: false,
  max_memory_restart: '500M',
  restart_delay: 5000,
  min_uptime: 10000,
  max_restarts: 10,
  env: { NODE_ENV: 'production', PORT: 3000, HOST: '127.0.0.1' }
}] };
