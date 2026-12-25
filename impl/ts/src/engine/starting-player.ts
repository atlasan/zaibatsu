import type {Rng} from "../domain/rng.ts";
import type {StartingRoll} from "../domain/types.ts";

/** The recorded starting-player roll (domain StartingRoll). Mirror: impl/go/internal/engine/starting_player.go. */
export type {StartingRoll};

/** Runs the starting-player roll for `players` seats with the seeded RNG. */
export function rollStartingPlayer(rng:Rng,players:number):StartingRoll {
  let contenders=Array.from({length:players},(_,seat)=>seat);
  const rounds:number[][]=[];
  for(;;){
    const round=new Array<number>(players).fill(0);
    let high=0;
    for(const seat of contenders){round[seat]=rng.intn(6)+1;high=Math.max(high,round[seat]!);}
    rounds.push(round);
    const next=contenders.filter(seat=>round[seat]===high);
    if(next.length===1)return {rounds,start:next[0]!};
    contenders=next;
  }
}

/** Rotates names so the starting seat comes first and play passes left, the order newGame expects. */
export function startingSeatOrder(names:string[],start:number):string[] {
  return [...names.slice(start),...names.slice(0,start)];
}
