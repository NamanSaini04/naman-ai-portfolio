import assert from 'node:assert/strict';
import fs from 'node:fs';

const css=fs.readFileSync(new URL('../public/dashboards/assets/themes.css',import.meta.url),'utf8');
const app=fs.readFileSync(new URL('../public/dashboards/assets/dashboard.js',import.meta.url),'utf8');
const colours=block=>Object.fromEntries([...block.matchAll(/(--[a-z0-9-]+)\s*:\s*(#[0-9a-f]{6})/g)].map(match=>[match[1],match[2]]));
const base=colours(css.match(/:root\s*\{([^}]+)\}/s)[1]);
const pages=['postmortem','intrusion','fraud','sales','incidents','airline','soc','jobs'];
const luminance=hex=>{
  const channels=hex.slice(1).match(/../g).map(value=>parseInt(value,16)/255).map(c=>c<=0.04045?c/12.92:((c+0.055)/1.055)**2.4);
  return .2126*channels[0]+.7152*channels[1]+.0722*channels[2];
};
const contrast=(a,b)=>{const l=[luminance(a),luminance(b)].sort((x,y)=>y-x);return (l[0]+.05)/(l[1]+.05);};
const accents=new Set();
for(const page of pages){
  const block=css.match(new RegExp(`body\\[data-page="${page}"\\][^{]+\\{([^}]+)\\}`,'s'));
  assert.ok(block,`Missing theme: ${page}`);
  const theme={...base,...colours(block[1])};
  accents.add(theme['--accent']);
  const textPairs=[['--ink','--canvas'],['--muted','--canvas'],['--ink','--surface'],['--muted','--surface'],['--muted','--surface-alt'],['--accent','--surface'],['--accent','--canvas'],['--accent','--soft'],['--on-accent','--accent'],['--info-ink','--info-bg'],['--warning-ink','--warning-bg'],['--success-ink','--success-bg']];
  for(const [fg,bg] of textPairs){const ratio=contrast(theme[fg],theme[bg]);assert.ok(ratio>=4.5,`${page} ${fg} on ${bg}: ${ratio.toFixed(2)} (needs 4.5)`);}
  for(const key of ['--accent','--secondary','--chart-3']){const ratio=contrast(theme[key],theme['--surface']);assert.ok(ratio>=3,`${page} chart ${key}: ${ratio.toFixed(2)} (needs 3)`);}
  console.log(`${page}: text contrast ≥ ${Math.min(...textPairs.map(([a,b])=>contrast(theme[a],theme[b]))).toFixed(2)}:1; three distinct chart colours`);
  const html=fs.readFileSync(new URL(`../public/dashboards/${page}/index.html`,import.meta.url),'utf8');
  assert.ok(html.includes('assets/themes.css?'),`${page}: theme stylesheet not loaded`);
}
assert.equal(accents.size,8,'Each dashboard needs a distinct primary colour');
assert.ok(app.includes("['var(--chart-1)','var(--chart-2)','var(--chart-3)']"),'Line charts must use the theme palette');
assert.ok(app.includes('data-theme="${p.id}"'),'Collection cards must preview the corresponding theme');
console.log('Passed eight dashboard themes, text contrast, chart contrast and stylesheet coverage.');
