import {it,expect} from 'vitest';
import {makeQuery,type MappingFile} from '../../src/web/crafting/trade-search';
import type {ClassData} from '../../src/web/crafting/model';
const data:ClassData={class:'Test weapons',code:'Test',bases:[{name:'Test sword',variant:'all'}],pages:[],essences:[],mods:[{id:'speed',kind:'suffix',section:'normal',family:['speed'],lines:['#% increased Attack Speed'],tiers:{all:[{tier:1,name:'Test',ilvl:1,weight:1,weightSource:'poe2db',values:[[10,20]]}]}}]};
const namespaces=['explicit','fractured','crafted','desecrated'];
const mapping=():MappingFile=>({classes:{'Test weapons':{speed:{text:'#% increased Attack Speed (Local)',ids:['explicit.local-speed']}}},dynamic:{'#% increased attack speed':namespaces.flatMap(type=>[{id:type+'.local-speed',type},{id:type+'.global-speed',type}])}});
it('keeps every source of the required local affix without mixing in the distinct global stat',()=>{
 for(const source of [undefined,'fractured'] as const){
  const q=makeQuery(data,'all','Test sword',82,[{mod:'speed',tier:1}],mapping(),'finished','normal',source);
  expect(q.query.stats[0].filters.map(f=>f.id)).toEqual((source?[source]:namespaces).map(type=>type+'.local-speed'));
  expect(q.query.stats[0].filters.every(f=>f.value.min===10)).toBe(true);
 }
});
it('does not narrow an unannotated or stale class mapping',()=>{
 const m=mapping();delete m.classes['Test weapons'].speed.text;
 expect(makeQuery(data,'all','Test sword',82,[{mod:'speed',tier:1}],m,'finished').query.stats[0].filters).toHaveLength(8);
 m.classes['Test weapons'].speed.text='#% increased Attack Speed (Local)';m.classes['Test weapons'].speed.ids=['explicit.old-id'];
 expect(makeQuery(data,'all','Test sword',82,[{mod:'speed',tier:1}],m,'finished').query.stats[0].filters).toHaveLength(8);
});
it('resolves both lines of an unmapped hybrid from the same class without dropping either line or its bounds',()=>{
 const d:ClassData={...data,mods:[{...data.mods[0],id:'hybrid',lines:['+# to Armour','+# to Evasion Rating'],tiers:{all:[{...data.mods[0].tiers.all[0],values:[[70,80],[60,75]]}]}}]};
 const m:MappingFile={classes:{'Test weapons':{hybrid:{searchable:false},armour:{text:'# to Armour (Local)',ids:['explicit.armour']},evasion:{text:'# to Evasion Rating (Local)',ids:['explicit.evasion']}}},dynamic:{'# to armour':namespaces.flatMap(type=>[{id:type+'.armour',type},{id:type+'.global-armour',type}]),'# to evasion rating':namespaces.flatMap(type=>[{id:type+'.evasion',type},{id:type+'.global-evasion',type}])}};
 const q=makeQuery(d,'all','Test sword',82,[{mod:'hybrid',tier:1}],m,'finished');expect(q.query.stats).toHaveLength(2);
 expect(q.query.stats.map(g=>g.filters.map(f=>f.id))).toEqual(['armour','evasion'].map(id=>namespaces.map(type=>type+'.'+id)));
 expect(q.query.stats.map(g=>g.filters[0].value.min)).toEqual([70,60]);
});
