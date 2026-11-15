// Renders the SVG artwork in this folder to the PNGs @capacitor/assets expects,
// plus the 512px Play Store icon.
const sharp = require('sharp')
const path = require('path')
const at = (f) => path.join(__dirname, f)
const jobs = [
  ['logo.svg', 'icon-only.png', 1024],
  ['foreground.svg', 'icon-foreground.png', 1024],
  ['background.svg', 'icon-background.png', 1024],
  ['splash.svg', 'splash.png', 2732],
  ['splash.svg', 'splash-dark.png', 2732],
  ['logo.svg', 'play-store-icon-512.png', 512],
]
Promise.all(jobs.map(([src, out, size]) => sharp(at(src), { density: 300 }).resize(size, size).png().toFile(at(out)))).then(() => console.log('rendered'))
