import {type GameState,type Block} from "../domain/types.ts";

export interface BonusPool {supply:number;reserve:number;free:number;invested:number;onBoard:number;}
/** All allocations are public; derive reserve to avoid a second mutable balance. */
export function bonusCounterPool(s:GameState):BonusPool|undefined {
 if(s.bonusCounterSupply===undefined)return;
 const supply=s.bonusCounterSupply,values=[supply,...s.players.map(p=>p.bonusCounters),...s.cybernet.pawns.flatMap(p=>(p.attachments??[]).map(a=>a.bonusPaid??0)),...s.cybernet.blocks.flatMap(b=>(b.attachments??[]).map(a=>a.bonusPaid??0)),...(s.controlCards??[]).map(c=>c.bonusPaid??0)];
 if(values.some(n=>!Number.isInteger(n)||n<0))throw new Error("invalid physical bonus-counter allocation");
 let onBoard=0;for(const icon of s.cybernet.bonusIcons) {if(icon.counterPlaced && icon.collectedBy || !icon.collectedBy && !icon.counterPlaced)throw new Error("a source bonus icon needs exactly one uncollected physical counter");if(icon.counterPlaced)onBoard++;}
 for(const block of s.cybernet.blocks)if(block.bonusCounter!==undefined){const c=block.bonusCounter;if(!c || typeof c!=="object" || Array.isArray(c) || c.collectedBy!==undefined && (typeof c.collectedBy!=="string" || c.collectedBy && !s.players.some(p=>p.id===c.collectedBy)))throw new Error("invalid physical block bonus-counter allocation");if(!c.collectedBy)onBoard++;}
 const free=s.players.reduce((n,p)=>n+p.bonusCounters,0),invested=values.slice(1+s.players.length).reduce((a,b)=>a+b,0),reserve=supply-free-invested-onBoard;
 if(reserve<0)throw new Error("physical bonus-counter allocations exceed the configured supply");
 return {supply,reserve,free,invested,onBoard};
}
/** How many of amount the reserve can supply: all of it for legacy unlimited states, or what the physical reserve
 * holds (ADR-0042). Counters are never created. Mirror: AvailableBonusCounters in bonus_pool.go. */
export function availableBonusCounters(s:GameState,amount:number):number {
 if(!Number.isInteger(amount)||amount<0)throw new Error("invalid bonus-counter award amount");if(!amount)return 0;
 const pool=bonusCounterPool(s);if(!pool && s.rulesVersion)throw new Error("source bonus awards require a configured physical supply");
 return pool?Math.min(amount,pool.reserve):amount;
}
/** Give a player up to amount counters from the reserve and return how many it gave; a short reserve gives what it
 * holds and an empty one gives nothing (ADR-0042). */
export function grantBonusCounters(s:GameState,playerId:string,amount:number):number {
 const player=s.players.find(p=>p.id===playerId);if(!player)throw new Error("unknown bonus-counter recipient");const given=availableBonusCounters(s,amount);player.bonusCounters+=given;return given;
}
export function validateGlobalBonusEffect(block:Block,strict=false):void {
 for(const trigger of ["inCybernet","underControl"] as const) {const e=block.effects?.[trigger];if(!e || typeof e==="string" || e.kind!=="gain-bonus-all-players")continue;if(trigger!=="inCybernet" || !Number.isInteger(e.amount) || e.amount!<1 || !!e.target || e.minimumControlledPawns!==undefined)throw new Error("unsupported all-player bonus award descriptor");}
}
