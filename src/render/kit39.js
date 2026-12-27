// Original low-poly kit. Bind coordinates are metres in bodyG, neutral stance.
// Every strip runs through the joint. Vertices at bends share bone weights.
export function kit39(rig, team, trim) {
  const T = THREE, xyz = [], colors = [], joints = [], weights = [], indices = [];
  const skin = 0xf1ae80, shorts = 0x162540, white = 0xf6faff, edge = 0x31466c;
  const base = new T.Color(team);
  const dark = base.clone().multiplyScalar(.52);
  const light = base.clone().lerp(new T.Color(white),.13);
  const color = new T.Color();

  // y, lateral radius, depth, colour, first bone, second bone, second weight, z
  function surface(x, rows, n=12, panel) {
    let last;
    for (const [y,rx,rz,col,a,b=a,w=0,z=0] of rows) {
      const row = xyz.length/3;
      for (let i=0;i<n;i++) {
        const t = 2*Math.PI*i/n, u = Math.cos(t), v = Math.sin(t);
        xyz.push(x+rx*u,y,z+rz*v);
        color.set(panel?.(u,v,y,col) ?? col);
        colors.push(color.r,color.g,color.b);
        joints.push(a.index,b.index,0,0);
        weights.push(1-w,w,0,0);
        if (last!==undefined) {
          const j=(i+1)%n;
          indices.push(last+i,row+i,last+j, last+j,row+i,row+j);
        }
      }
      last=row;
    }
  }
  const {pelvis:p, waist:w, chest:c, collar:k, neck:h}=rig;
  // Shorts, elastic waistband, tapered shirt with contrasting piping.
  surface(0,[
    [-.105,.015,.018,shorts,p],[-.072,.152,.118,shorts,p],
    [.005,.187,.143,shorts,p],[.08,.167,.119,shorts,p,w,.25],
    [.086,.168,.119,edge,p,w,.25],[.10,.163,.114,edge,p,w,.3],
  ],16);
  surface(0,[
    [.066,.169,.122,dark,p,w,.16],[.084,.171,.124,dark,p,w,.25],
    [.087,.171,.124,team,p,w,.25],[.17,.153,.111,team,p,w,.8],
    [.26,.173,.119,team,w,c,.56,.006],[.33,.194,.132,team,w,c,.92,.012],
    [.391,.205,.133,team,c,k,.32,.012],[.395,.205,.133,trim,c,k,.34,.012],
    [.416,.207,.13,trim,c,k,.48,.011],[.42,.208,.129,team,c,k,.51,.01],
    [.465,.219,.113,team,c,k,.88],[.491,.207,.099,light,k],
    [.516,.158,.081,team,k],[.531,.095,.075,dark,k],
    [.535,.079,.069,trim,k],[.532,.055,.055,trim,k]
  ],20,(u,v,y,col)=> Math.abs(u)>.95 && y<.39 ? dark : col);
  surface(0,[
    [.495,.068,.063,skin,k],[.535,.068,.064,skin,k,h,.36],
    [.606,.06,.062,skin,h],[.652,.062,.063,skin,h]
  ]);
  for(const {side,scap,upper:a,fore:f,wrist:r,thigh:t,shin:s,ankle:b} of rig.sides) {
    // Rounded sleeve cap at the clavicle and a fitted cuff. Upper/forearm
    // and thigh/shin each share an unbroken band across their hinge.
    const x=.195*side;
    // A cap anchored to the scapula covers the arm pivot. The inner
    // edge follows the shirt, even when the humerus rotates overhead.
    const start=xyz.length/3;
    surface(x,[
      [.384,.025,.028,team,scap],[.405,.073,.064,team,scap],
      [.441,.105,.089,team,scap],[.478,.103,.091,team,scap],
      [.509,.087,.078,team,scap],[.531,.06,.051,team,scap],
      [.54,.018,.019,team,scap],[.541,0,0,team,scap]
    ],16);
    for(let j=start;j<xyz.length/3;j++){
      const inner=Math.max(0,(.195-side*xyz[j*3])/.105);
      xyz[j*3]-=side*(.015+.044*inner);
      joints[j*4+1]=k.index;
      weights[j*4+1]=.85*inner;
      weights[j*4]=1-weights[j*4+1];
    }
    surface(x,[
      [-.169,.039,.038,skin,r],[-.11,.037,.036,skin,f,r,.55],
      [-.105,.044,.043,trim,f,r,.44],[-.056,.046,.046,trim,f,r,.15],
      [-.053,.042,.042,skin,f,r,.15],[.041,.056,.054,skin,f],
      [.092,.056,.055,skin,f],[.127,.05,.05,skin,a,f,.8],
      [.145,.057,.056,skin,a,f,.5],[.164,.051,.049,skin,a,f,.18],
      [.213,.054,.053,skin,a],[.279,.064,.063,skin,a],
      [.31,.062,.065,skin,a],[.313,.076,.075,trim,a],
      [.329,.076,.076,trim,a],[.332,.077,.077,dark,a],
      [.341,.079,.078,team,a],[.406,.085,.082,team,a],
      [.45,.083,.082,team,a],[.483,.074,.072,team,a],
      [.515,.055,.054,team,a],[.536,.03,.031,team,a],[.54,0,0,team,a]
    ]);
    surface(side*.103,[
      [-.913,.045,.046,white,b],[-.863,.049,.05,white,s,b,.45],
      [-.799,.05,.053,white,s],[-.791,.052,.056,edge,s],
      [-.782,.052,.056,edge,s],[-.778,.052,.056,white,s],
      [-.743,.055,.059,white,s],[-.74,.051,.056,skin,s],
      [-.625,.069,.079,skin,s,s,0,-.012],[-.555,.067,.075,skin,s,s,0,-.009],
      [-.485,.059,.066,skin,t,s,.91],[-.44,.076,.081,skin,t,s,.5,.006],
      [-.404,.069,.073,skin,t,s,.15],[-.323,.081,.089,skin,t],
      [-.244,.093,.105,skin,t],[-.206,.096,.109,skin,t],
      [-.204,.105,.117,edge,t],[-.191,.106,.118,edge,t],
      [-.188,.106,.119,shorts,t],[-.095,.108,.128,shorts,t],
      [-.039,.111,.132,shorts,p,t,.86],[.019,.105,.129,shorts,p,t,.4],
      [.065,.072,.096,shorts,p,t,.19],[.067,0,0,shorts,p]
    ],12,(u,v,y,col)=>y>-.19 && u*side>.86 ? edge : col);
  }
  const g=new T.BufferGeometry();
  g.setAttribute("position",new T.Float32BufferAttribute(xyz,3));
  g.setAttribute("color",new T.Float32BufferAttribute(colors,3));
  g.setAttribute("skinIndex",new T.Uint16BufferAttribute(joints,4));
  g.setAttribute("skinWeight",new T.Float32BufferAttribute(weights,4));
  g.setIndex(indices);
  g.computeVertexNormals();
  const mesh=new T.SkinnedMesh(g,new T.MeshStandardMaterial({vertexColors:true,roughness:.8}));
  mesh.name="V39.Kit";
  mesh.frustumCulled=false;
  return mesh;
}
