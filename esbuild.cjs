const { build } = require('esbuild');

build({
  entryPoints: ['src/webview/main.js'],
  bundle: true,
  outfile: 'media/webview.js',
  platform: 'browser',
  minify: false,
  sourcemap: false,
}).catch(() => process.exit(1));
