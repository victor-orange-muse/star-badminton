// Clip layout: body translation, signed size, shadow offset and pelvis origin,
// followed by joint rotations in parent order. Geometry is never a keyframe.
export function savePose39(models) {
  const size=models.reduce((n,m)=>n+10+4*m.rig.mesh.skeleton.bones.length,0);
  const values=new Float32Array(size);
  let k=0;
  for(const m of models) {
    m.bodyG.position.toArray(values,k);
    m.bodyG.scale.toArray(values,k+3);
    values[k+6]=m.blob.position.x;
    m.rig.pelvis.node.position.toArray(values,k+7);
    k+=10;
    for(const bone of m.rig.mesh.skeleton.bones) {
      bone.quaternion.toArray(values,k);
      k+=4;
    }
  }
  return values;
}

// The copy owns its bones. Build a body-space FK cache once, before seeking.
export function replayRig39(m,map) {
  const copy=n=>map.get(n);
  const rig=m.rig;
  const bones=copy(rig.mesh).skeleton.bones;
  const slots=new Map();
  const links=bones.map(node=>{
    const link={node,parent:slots.get(node.parent),p:new THREE.Vector3(),q:new THREE.Quaternion()};
    slots.set(node,link);
    return link;
  });
  const attachments=[];
  function follow(node,bone,y=0,z=0) {
    attachments.push({node:copy(node),link:links[bone.index],offset:new THREE.Vector3(0,y,z)});
  }
  follow(m.racket,rig.grip);
  follow(m.head,rig.head);
  m.limbs.forEach((l,i)=>{
    const {palm,ankle}=rig.sides[i];
    follow(l.hand,palm);
    follow(l.shoe,ankle,-.019,.044);
    follow(l.sole,ankle,-.06,.045);
    follow(l.panel,ankle,-.031,.018);
  });
  let shown;
  return {
    links,attachments,body:copy(m.bodyG),shadow:copy(m.blob),
    show(active) {
      if(shown===active) return;
      shown=active;
      for(const node of rig.old) copy(node).visible=!active;
      copy(rig.mesh).visible=active;
      for(const [node,old,next] of rig.shapes) copy(node).scale.copy(active ? next : old);
    }
  };
}

export function seekPose39(rigs,a,b,u,tmp) {
  let k=0;
  for(const r of rigs) {
    r.body.position.fromArray(a,k).lerp(tmp.fromArray(b,k),u);
    r.body.scale.fromArray(u<.5 ? a : b,k+3);
    r.shadow.position.x=a[k+6]+(b[k+6]-a[k+6])*u;
    r.links[0].node.position.fromArray(a,k+7).lerp(tmp.fromArray(b,k+7),u);
    k+=10;
    for(const {node,parent,p,q} of r.links) {
      node.quaternion.fromArray(a,k).slerp(q.fromArray(b,k),u).normalize();
      k+=4;
      p.copy(node.position);
      q.copy(node.quaternion);
      if(parent) {
        p.applyQuaternion(parent.q).add(parent.p);
        q.premultiply(parent.q);
      }
    }
    for (const {node,link,offset} of r.attachments) {
      node.quaternion.copy(link.q);
      node.position.copy(offset).applyQuaternion(link.q).add(link.p);
    }
  }
}
