const fs = require('node:fs');
const path = require('node:path');

const ROOT = __dirname;
const PUBLIC_DIR = path.join(ROOT, 'public');
const FILES = ['index.html', 'login.html', 'styles.css', 'app.js', 'login.js', 'favicon.svg'];

fs.mkdirSync(PUBLIC_DIR, { recursive: true });

for (const file of FILES) {
  fs.copyFileSync(path.join(ROOT, file), path.join(PUBLIC_DIR, file));
}

fs.writeFileSync(
  path.join(PUBLIC_DIR, '_redirects'),
  [
    '/dashboard          /index.html  200!',
    '/dashboard/         /index.html  200!',
    '/petak-lahan        /index.html  200!',
    '/cuaca              /index.html  200!',
    '/jadwal-siram       /index.html  200!',
    '/kontrol-penyiraman /index.html  200!',
    '/laporan            /index.html  200!',
    '/pengaturan-alat    /index.html  200!',
    '/bantuan            /index.html  200!',
    '/admin              /index.html  200!',
    '/login              /login.html  200!',
    '/login/             /login.html  200!',
    '/                   /login.html  200!',
    '',
  ].join('\n'),
  'utf8'
);
console.log('Static publish directory ready:', PUBLIC_DIR);
