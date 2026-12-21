const fs = require('fs');
const path = require('path');
const { execSync } = require('child_process');

console.log('1) Building Evolve JS & CSS...');
execSync('npm run evolve', { stdio: 'inherit' });
const lessCmd = process.platform === 'win32' ? 'npm run evolve-less-win' : 'npm run evolve-less';
execSync(lessCmd, { stdio: 'inherit' });

const wwwDir = path.join(__dirname, 'www');
console.log('2) Preparing www/ bundle...');
fs.rmSync(wwwDir, { recursive: true, force: true });
fs.mkdirSync(wwwDir, { recursive: true });

function copyRecursive(src, dest){
    if (!fs.existsSync(src)) return;
    const stat = fs.statSync(src);
    if (stat.isDirectory()){
        fs.mkdirSync(dest, { recursive: true });
        for (const entry of fs.readdirSync(src)){
            copyRecursive(path.join(src, entry), path.join(dest, entry));
        }
    } else {
        fs.copyFileSync(src, dest);
    }
}

const rootFiles = ['index.html', 'evolved.ico', 'evolved-light.ico', 'LICENSE'];
for (const f of rootFiles){
    if (fs.existsSync(path.join(__dirname, f))){
        fs.copyFileSync(path.join(__dirname, f), path.join(wwwDir, f));
    }
}

const dirs = ['evolve', 'lib', 'font', 'strings'];
for (const d of dirs){
    copyRecursive(path.join(__dirname, d), path.join(wwwDir, d));
}

// Remove python helper scripts inside www/strings
for (const f of fs.readdirSync(path.join(wwwDir, 'strings'))){
    if (f.endsWith('.py') || f.endsWith('.md')){
        fs.rmSync(path.join(wwwDir, 'strings', f), { force: true });
    }
}

console.log('Done! www/ ready for Capacitor.');
