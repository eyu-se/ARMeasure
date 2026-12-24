const path = require('node:path');
const { getDefaultConfig } = require('expo/metro-config');

const config = getDefaultConfig(__dirname);
// The measuring maths, drawings and sync rules live next to this folder and have no dependencies.
config.watchFolders = [path.join(__dirname, '../shared')];
module.exports = config;
