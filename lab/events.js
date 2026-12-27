// Diagnostics only. Event extraction never feeds the planner.
export function bears(f,i){
  return f.pair[1].feet[i].on && f.load.normal*(i?1-f.load.share:f.load.share)>=.2;
}
export function reversal(frames){
  const start=frames.findIndex((f,i)=>{
    if(!i)return false;
    const v=frames[i-1].vx;
    return Math.abs(v)>1 && (v>0?f.keys.includes("a"):f.keys.includes("d"));
  });
  if(start<0)return null;
  const dir=Math.sign(frames[start-1].vx);
  const outside=dir>0?0:1;
  const index=(min,fn)=>min<0?-1:frames.findIndex((f,i)=>i>=min && fn(f,i));
  const zero=index(start,f=>f.vx*dir<=0);
  const brace=index(start,f=>bears(f,outside));
  const push=index(zero,(f,i)=>bears(f,outside) && (f.vx-frames[i-1].vx)*dir<-.1);
  const swap=index(zero,f=>bears(f,1-outside) && (outside?f.load.share>.5:f.load.share<.5));
  return {start,zero,brace,push,swap};
}
