// Horizontal convex hull of estimated shoe contact patches. A raised
// heel contributes only the forefoot. Not a force/pressure measurement.
const cross=(a,b,c)=>(b.x-a.x)*(c.z-a.z)-(b.z-a.z)*(c.x-a.x);
export function footprint(feet){
  const corners=[];
  for(const {on,pos,dir} of feet)if(on){
    const n=dir.clone().setY(0).normalize();
    const along=dir.y<-.24?[.082,.18]:dir.y>.12?[-.10,-.025]:[-.10,.18];
    for(const z of along)for(const w of [-.055,.055]){
      const v=pos.clone().setY(.012).addScaledVector(n,z);
      v.x+=w*n.z;v.z-=w*n.x;
      corners.push(v);
    }
  }
  corners.sort((a,b)=>a.x-b.x||a.z-b.z);
  function chain(points){
    const out=[];
    for(const v of points){
      while(out.length>1&&cross(out.at(-2),out.at(-1),v)<=0)out.pop();
      out.push(v);
    }
    out.pop();
    return out;
  }
  return chain(corners).concat(chain(corners.reverse()));
}
export function margin(hull,point){
  if(hull.length<3)return null;
  let value=Infinity;
  for(let i=0;i<hull.length;i++){
    const a=hull[i],b=hull[(i+1)%hull.length];
    value=Math.min(value,cross(a,b,point)/Math.hypot(b.x-a.x,b.z-a.z));
  }
  return value;
}
