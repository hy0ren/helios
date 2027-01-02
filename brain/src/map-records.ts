import type { MapView } from './map.ts';
import type { MapFixes } from './map-fixes.ts';

type Link = {type:string;ref:string};
type Sources = {
  missions: {id:string;title:string;links:Link[]}[];
  decisions: {id:string;text:string;links:Link[];supersedes?:string}[];
  meetings: {id:string;title:string;event:string}[];
  events: object[];
};

// Owner-only projection. Keep System folders out of FTS and model retrieval.
// Resolve links against visible records, never by following a file on disk.
export function connectRecords(graph: MapView, sources: Sources, fixes?: MapFixes): MapView {
  const paths = new Map(graph.nodes.map((n,i)=>[n.path,i]));
  const refs = new Map<string,number>();
  const base = graph.nodes.length;
  graph.nodes.forEach((n,i)=>{ if(n.id) refs.set(n.kind+'/'+n.id,i); });
  for (const event of sources.events) {
    const {id,provenance} = event as {id?:string;provenance?:{ref?:string}};
    const i = paths.get(provenance?.ref ?? '');
    if (id && i !== undefined) { refs.set('event/'+id,i); graph.nodes[i].record = 'Event'; }
  }
  const put = (id:string, title:string, record:'Mission'|'Decision'|'Meeting') => {
    const path = 'System/'+record+'s/'+id+'.md';
    const n = graph.nodes.push({kind:'note',title,path,record})-1;
    paths.set(path,n);
    refs.set(record.toLowerCase()+'/'+id,n);
    return n;
  };
  const link = (i:number, j:number|undefined) => {
    if (j !== undefined && i !== j) graph.links.push([i,j,'linked']);
  };
  const resolve = (l:Link) => ['note','file'].includes(l.type) ? paths.get(l.ref) : refs.get(l.type+'/'+l.ref);
  for (const m of sources.missions) {
    const i = put(m.id,m.title,'Mission');
    for (const l of m.links) link(i,resolve(l));
  }
  for (const d of sources.decisions) put(d.id,d.text,'Decision');
  for (const d of sources.decisions) {
    const i = refs.get('decision/'+d.id)!;
    for (const l of d.links) link(i,resolve(l));
    if (d.supersedes) link(i,refs.get('decision/'+d.supersedes));
  }
  for (const m of sources.meetings) link(put(m.id,m.title,'Meeting'),refs.get('event/'+m.event));
  for (const [a,b] of fixes?.added ?? []) {
    const i = paths.get(a), j = paths.get(b);
    if (i !== undefined && j !== undefined && (i >= base || j >= base)) graph.links.push([i,j,'added']);
  }
  return graph;
}
