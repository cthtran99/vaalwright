import type {Candidate} from './model';
// Acquisition odds do not depend on armour quality, sockets, runes or displayed
// defences. Completion is recalculated for each candidate and display frames
// are rebound to that candidate. Catalyst quality remains part of the key.
export function sequenceGroup(candidate:Candidate){
 if(!candidate.state)return candidate.id;
 const {mods,rarity,armourQuality,augmentSockets,augments,defences,...metadata}=candidate.state;
 return JSON.stringify([candidate.itemLevel,metadata]);
}
