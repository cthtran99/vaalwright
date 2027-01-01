import {describe,it,expect} from 'vitest';
import {readFileSync} from 'node:fs';
import {mobalyticsUrl,normalizeMobalyticsState,stateFromMobalyticsHtml,safeMobaIcon} from '../../../shared/mobalytics';
import {mapBuildEquipment,prepareBuildProfile} from '../../src/web/crafting/build-import';
import type {MobaEquipment} from '../../../shared/mobalytics';
import type {ClassData} from '../../src/web/crafting/model';
const source='https://mobalytics.gg/poe-2/builds/example-build?ws-ngf5-widget=activeVariantId%2C1';
function state(){
 const common={name:'Jade Amulet',slug:'jade-amulet',itemClassSlug:'amulet',isUnique:false,iconURL:'https://cdn.mobalytics.gg/assets/jade.webp',explicitDescriptions:[{description:'+20 to maximum Life',mustHave:true},{description:'+5 to Intelligence'}],prefixes:[{slug:'IncreasedLife2'}],suffixes:[{slug:'Intelligence1'}]};
 const variants=[
  {id:'1',equipment:{amulet:{commonItem:common},mainHand:{set1:{commonItem:{...common,name:'Sword one'}},set2:{commonItem:{...common,name:'Sword two'}}}},passiveTree:{jewels:[{jewelSlug:'ruby',iconURL:common.iconURL,prefixSlugs:['JewelMeleeDamage'],suffixSlugs:[]}]}},
  {id:'9',equipment:{helmet:{commonItem:{...common,name:'Blood Price',isUnique:true}}}}
 ];
 const doc={id:'public-build',author:{name:'Author'},data:{name:'Eviscerate',previewVariantId:'9',buildVariants:{values:variants}},content:[{__typename:'NgfDocumentCmWidgetContentVariantsV1',id:'widget',data:{childrenVariants:[{id:'1',title:'Act 2'},{id:'9',title:'High investment'}]}}]};
 return{accountStore:{token:'never copy this'},poe2State:{apollo:{graphqlV2:{queries:[{queryKey:['ngf-ug-featured-document-page'],state:{data:[{game:{documents:{userGeneratedDocumentBySlug:{data:doc}}}},null]}}]}}}};
}
const data=(name:string)=>JSON.parse(readFileSync('public/crafting/'+name+'.json','utf8')) as ClassData;
const item=():MobaEquipment=>normalizeMobalyticsState(state(),source).variants[0].equipment[0];
describe('Mobalytics-only import',()=>{
 it('honors the linked variant and keeps weapons and jewels without account state',()=>{
  const build=normalizeMobalyticsState(state(),source);expect(build.selectedVariantId).toBe('1');expect(build.variants.map(v=>v.name)).toEqual(['Act 2','High investment']);expect(build.variants[0].equipment.map(i=>i.slot)).toEqual(['amulet','mainHand.set1','mainHand.set2','jewel.1']);expect(build.variants[0].equipment[0].affixes.map(a=>a.slug)).toEqual(['IncreasedLife2','Intelligence1']);expect(JSON.stringify(build)).not.toContain('never copy this');
 });
 it('accepts public Mobalytics build links and rejects other sites, games, credentials and ports',()=>{
  expect(mobalyticsUrl(source).hostname).toBe('mobalytics.gg');
  for(const bad of ['http://mobalytics.gg/poe-2/builds/a','https://mobalytics.gg.evil.test/poe-2/builds/a','https://mobalytics.gg@evil.test/poe-2/builds/a','https://user:pass@mobalytics.gg/poe-2/builds/a','https://mobalytics.gg:444/poe-2/builds/a','https://mobalytics.gg/poe/builds/a','https://mobalytics.gg/api/foo','https://craftofexile.com/poe-2/builds/a'])expect(()=>mobalyticsUrl(bad)).toThrow();
  expect(safeMobaIcon('https://evil.test/icon.png')).toBeUndefined();expect(safeMobaIcon('javascript:alert(1)')).toBeUndefined();
 });
 it('parses only JSON and reports absent or changed public equipment data',()=>{
  const html='<script>window.__PRELOADED_STATE__='+JSON.stringify(state())+';</script>';expect(normalizeMobalyticsState(stateFromMobalyticsHtml(html),source).variants).toHaveLength(2);
  expect(()=>stateFromMobalyticsHtml('<h1>Forbidden</h1>')).toThrow();expect(()=>stateFromMobalyticsHtml('<script>window.__PRELOADED_STATE__={};throw new Error("execute");</script>')).toThrow();expect(()=>normalizeMobalyticsState({},source)).toThrow();
 });
 it('maps real Act 2 affixes into targets using modifier IDs and verifies numerical rolls',()=>{
  const mapped=mapBuildEquipment(item(),data('amulets'));expect(mapped.status).toBe('ready');expect(mapped.targets).toHaveLength(2);expect(mapped.baseName).toBe('Jade Amulet');expect(mapped.itemLevel).toBeGreaterThan(1);expect(mapped.guide.join(' ')).toContain('inferred lower bound');
  const impossible=item();impossible.descriptions[0].text='+9999 to maximum Life';expect(mapBuildEquipment(impossible,data('amulets')).status).toBe('review');
 });
 it('resolves multiple independent text-only modifiers without mixing up their numeric ranges',()=>{
  const belt:MobaEquipment={...item(),name:'Rawhide Belt',slug:'rawhide-belt',itemClass:'belt',descriptions:[{text:'+11% to Fire Resistance',required:true},{text:'5% increased Flask Life Recovery rate',required:false}],affixes:[{slug:'FireResist2',kind:'suffix',required:true},{slug:'BeltFlaskLifeRecoveryRate1',kind:'prefix',required:false}]};
  const mapped=mapBuildEquipment(belt,data('belts'));expect(mapped.status).toBe('ready');expect(mapped.targets).toHaveLength(2);
 });
 it('matches Mobalytics attack-damage wording and verifies a tier numerically when its ID sequence has gaps',()=>{
  const ring:MobaEquipment={...item(),name:'Ruby Ring',slug:'ruby-ring',itemClass:'ring',descriptions:[{text:'Adds 4 to 7 Physical Damage',required:true}],affixes:[{slug:'AddedPhysicalDamage2',kind:'prefix',required:true}]};
  const mapped=mapBuildEquipment(ring,data('rings'));expect(mapped.status).toBe('ready');expect(mapped.targets[0].tier).toBe(6);expect(mapped.mappingNotes?.join(' ')).toContain('Conservative tier target');
 });
 it('maps fixed-tier jewel modifier families without inventing missing numerical rolls',()=>{
  const jewel:MobaEquipment={...item(),name:'ruby',slug:'ruby',itemClass:'jewel',descriptions:[],affixes:[{slug:'JewelMeleeDamage',kind:'prefix',required:false},{slug:'JewelAreaofEffect',kind:'prefix',required:false},{slug:'JewelRageonHit',kind:'suffix',required:false},{slug:'JewelStunThreshold',kind:'suffix',required:false}]};
  const mapped=mapBuildEquipment(jewel,data('jewels'));expect(mapped.status).toBe('ready');expect(mapped.targets).toHaveLength(4);expect(mapped.targets.every(t=>t.tier===1)).toBe(true);
 });
 it('handles the real sword aliases and separate modifier tiers for aggregate physical damage',()=>{
  const sword:MobaEquipment={...item(),name:'Greatsword',slug:'greatsword',itemClass:'two-hand-sword',descriptions:[{text:'210% increased Physical Damage',required:true},{text:'+124 to Accuracy Rating',required:false},{text:'Adds 16 to 28 Physical Damage',required:false}],affixes:[{slug:'LocalIncreasedPhysicalDamagePercent7',kind:'prefix',required:true},{slug:'LocalIncreasedPhysicalDamagePercentAndAccuracyRating6',kind:'prefix',required:false},{slug:'LocalAddedPhysicalDamage7',kind:'prefix',required:false}]};
  const mapped=mapBuildEquipment(sword,data('two-hand-swords'));expect(mapped.status).toBe('ready');expect(mapped.targets.find(t=>t.mod==='prefix-adds-to-physical-damage')?.tier).toBe(4);expect(mapped.mappingNotes?.join(' ')).toContain('Conservative tier target');
  sword.descriptions.pop();sword.affixes.pop();const aggregate=mapBuildEquipment(sword,data('two-hand-swords'));expect(aggregate.status).toBe('ready');expect(aggregate.targets).toHaveLength(2);
 });
 it('marks uniques and unsupported classes with acquisition guidance instead of a fabricated rare craft',()=>{
  const unique={...item(),unique:true,name:'Blood Price'};expect(mapBuildEquipment(unique,undefined).status).toBe('unique');expect(mapBuildEquipment(unique,undefined).guide[0]).toContain('Buy');
  expect(mapBuildEquipment({...item(),itemClass:'lifeflask',name:'Giant Life Flask'},undefined).status).toBe('unsupported');
 });
 it('preserves unknown affixes for review and never treats an incomplete subset as a complete target',()=>{
  const unknown=item();unknown.descriptions.push({text:'Trigger an unmodeled effect',required:true});unknown.affixes.push({slug:'NewUnmodeledEffect9',kind:'suffix',required:true});const mapped=mapBuildEquipment(unknown,data('amulets'));expect(mapped.status).toBe('review');expect(mapped.unmatched.join(' ')).toContain('unmodeled');expect(mapped.targets).toHaveLength(2);
 });
 it('creates a profile, per-variant folders and target-only craft bookmarks',async()=>{
  const build=normalizeMobalyticsState(state(),source),prepared=await prepareBuildProfile(build,[data('amulets')],null);
  expect(prepared.profile.variants).toHaveLength(2);expect(prepared.folders).toHaveLength(3);expect(prepared.crafts[0].snapshot.imported).toBeNull();expect(prepared.crafts[0].snapshot.market).toBeUndefined();expect(prepared.crafts[0].snapshot.source?.levelInferred).toBe(true);expect(prepared.profile.build.selectedVariantId).toBe('1');expect(prepared.profile.variants[0].equipment[0].craftId).toBe(prepared.crafts[0].id);
 });
});
