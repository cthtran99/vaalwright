import {it,expect} from 'vitest';
import {readFileSync,readdirSync} from 'node:fs';
it('ships anonymous test data without recorded trade IDs, account fields or live build links',()=>{
 const folder='specs/crafting/fixtures';
 for(const file of readdirSync(folder).filter(n=>n.endsWith('.json'))){
  const text=readFileSync(folder+'/'+file,'utf8');expect(text,file).not.toMatch(/\b[0-9a-f]{64}\b/);expect(text,file).not.toMatch(/https?:[^\s"]*\/trade(?:2)?\//);
  function check(value:unknown){if(Array.isArray(value))value.forEach(check);else if(value&&typeof value==='object')for(const [key,entry] of Object.entries(value)){expect(['account','accountName','seller','sellerName','characterName','playerName','poesessid','accessToken','refreshToken']).not.toContain(key);check(entry);}}
  check(JSON.parse(text));
 }
 const build=JSON.parse(readFileSync(folder+'/mobalytics-eviscerate.json','utf8'));expect(build.author).toBe('Fixture author');expect(build.url).toBe('https://mobalytics.gg/poe-2/builds/example-build');
});
