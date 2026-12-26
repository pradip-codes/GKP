// Used by the AWS launch template (new servers) and by .github/scripts/deploy-backend.sh.
// Keep the name: PM2 uses it to restart the running app instead of starting a second copy.
module.exports = {
  apps: [{
    name: 'gharkapaisa-backend',
    script: 'src/server.js',
    cwd: __dirname,
    exec_mode: 'fork',
    instances: 1,
    kill_timeout: 11000, // the server gives itself 10 seconds to finish open requests
    env: { NODE_ENV: 'production' },
    env_production: { NODE_ENV: 'production' }
  }]
};
