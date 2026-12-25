const fs = require('fs');
const path = require('path');

// Push notifications need google-services.json for com.gharkapaisa.partner from the Firebase console.
// Put the file in this folder to turn them on; without it the app builds and runs without push.
module.exports = ({ config }) => {
  if (!fs.existsSync(path.join(__dirname, 'google-services.json'))) return config;
  return {
    ...config,
    plugins: ['@react-native-firebase/app', '@react-native-firebase/messaging', ...config.plugins],
    android: { ...config.android, googleServicesFile: './google-services.json' },
  };
};
