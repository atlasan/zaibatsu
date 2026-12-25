// Composes the content of an official match (ADR-0044). Accepted records take part as they are. A provisional block,
// pawn or action card that cites no printed asset is experimental pilot content and stays out of the match. A
// provisional record that cites a printed asset, or any provisional control card, threat or mission, is printed
// content that is not yet accepted, so the official mode refuses to start rather than drop it. The caller's data is
// not changed. Mirror: OfficialBundle in impl/go/internal/engine/official_bundle.go.
import type {GameData} from "../domain/types.ts";

const REFUSE="official mode requires non-provisional content; use an explicit experimental profile or source-review fixture";

export function officialBundle(gd:GameData):GameData {
  const pilot=(record:{provisional?:boolean;assetRefs?:string[]}):boolean=>{
    if(!record.provisional)return false;
    if(record.assetRefs?.length)throw new Error(REFUSE);
    return true;
  };
  const blocks=gd.blocks.filter(b=>!pilot(b)),pawns=gd.pawns.filter(p=>!pilot(p)),cards=gd.cards.filter(c=>!pilot(c));
  if([...gd.controlCards??[],...gd.threats??[],...gd.missions??[]].some(record=>record.provisional))throw new Error(REFUSE);
  return {...gd,blocks,pawns,cards};
}
