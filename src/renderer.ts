import {updateJumpPose,jumpVisualScale,type JumpPoseState} from './jump-pose';
import * as THREE from 'three';
import { ROCKET_SPLASH_RADIUS, postureScale, validWeapon, SNOWBALLS, NAME_HEIGHT, Simulation, MAX_CRYSTALS, rayObstacle, isArtificial, groundShelterSites, upperShelterSites, TIER_HEIGHTS, LIGHTHOUSE, type Actor, type Shot } from './simulation';
import { solidSurface, snowmanGeometry, shelterWallGeometry, shelterRoofGeometry, glacierCliffs, snowGround, arenaArt, facilitySigns, roofDetails, snowmanAccessories, snowmanGun, buildingDetails, fortressArt } from './scenery-geometry';

type Point = { x: number; y: number; z: number };
type Tracer = { shot:Shot; age:number; duration:number; length:number; flash:Point };

/** Small seamless, mipmapped color maps; generated once, no asset requests,
 * extra geometry, shadow passes or postprocessing. */
function surfaceTexture(kind:'snow'|'ice'|'ground'|'industrial'):THREE.DataTexture{
  const n=256,data=new Uint8Array(n*n*4);
  let seed=kind==='ice'?0x5a211:0x321f7;
  const random=()=>{seed=(Math.imul(seed,1664525)+1013904223)>>>0;return seed/4294967296;};
  for(let y=0;y<n;y++)for(let x=0;x<n;x++){
    const u=x/n*Math.PI*2,v=y/n*Math.PI*2,noise=random()-.5;
    const drift=Math.sin(u*3+Math.sin(v*2)*1.8)*.5+Math.sin(v*5+Math.cos(u*2))*.5;
    const strata=Math.sin(v*3+Math.sin(u*2)*1.3+Math.sin(u*5+v)*.4);
    const veins=Math.pow(Math.max(0,Math.sin(u*3+v*2+Math.sin(v*3+u)*1.4)),20);
    const hairline=Math.pow(Math.max(0,Math.cos(u*7-v*3+Math.sin(v*5)*.65)),28);
    const ice=kind==='ice',metal=kind==='industrial';
    const rib=Math.pow(Math.max(0,Math.cos(u*12)),18);
    const seam=Math.pow(Math.max(0,Math.cos(v*2)),35);
    const value=ice?225+drift*14+strata*10+noise*4-veins*26-hairline*8:metal?239+rib*3-seam*9+drift*3+noise*3:kind==='ground'?244+drift*4+noise*3:246+drift*4+noise*4;
    const i=(y*n+x)*4;
    data[i]=Math.max(0,Math.min(255,value-(ice?8:2)));
    data[i+1]=Math.max(0,Math.min(255,value+(ice?2:0)));
    data[i+2]=Math.max(0,Math.min(255,value+(ice?10:3)));
    data[i+3]=255;
  }
  const texture=new THREE.DataTexture(data,n,n,THREE.RGBAFormat);
  texture.colorSpace=THREE.SRGBColorSpace;texture.wrapS=texture.wrapT=THREE.RepeatWrapping;
  texture.generateMipmaps=true;texture.minFilter=THREE.LinearMipmapLinearFilter;texture.magFilter=THREE.LinearFilter;
  if(kind==='ground')texture.repeat.set(60,60);
  texture.needsUpdate=true;return texture;
}

/** Lightweight, entirely procedural presentation. The simulation owns all gameplay. */
export class GameRenderer {
  readonly canvas: HTMLCanvasElement;
  private readonly renderer: THREE.WebGLRenderer;
  private readonly scene = new THREE.Scene();
  private readonly camera = new THREE.PerspectiveCamera(66, 1, 0.08, 300);
  private readonly actors = new Map<number, THREE.Group>();
  private readonly jumpPoses=new Map<number,JumpPoseState>();
  private readonly scenery = new THREE.Group();
  private readonly crystalGeometry = new THREE.OctahedronGeometry(0.42, 0);
  private readonly crystalMaterial = new THREE.MeshLambertMaterial({ color: 0x20aaff, emissive: 0x1477c0, emissiveIntensity: 0.65, flatShading: true });
  private readonly crystalBatch: THREE.InstancedMesh;
  private readonly actorBatches = new Map<THREE.BufferGeometry,Map<THREE.Material,THREE.InstancedMesh>>();
  private readonly instancePose = new THREE.Object3D();
  private readonly viewFrustum = new THREE.Frustum();
  private readonly viewMatrix = new THREE.Matrix4();
  private readonly actorBounds = new THREE.Sphere(new THREE.Vector3(), 3.2);
  private readonly zone: THREE.Mesh;
  private viewportWidth=1;
  private viewportHeight=1;
  private readonly boundary: THREE.Mesh;
  private readonly boundaryWall: THREE.Mesh;
  private readonly zoneMaterial: THREE.ShaderMaterial;
  private readonly tracers: Tracer[] = [];
  private readonly streaks = new THREE.InstancedMesh(new THREE.CylinderGeometry(1,1,1,5),new THREE.MeshBasicMaterial({color:0xffffff}),64);
  private readonly glow = new THREE.InstancedMesh(new THREE.CylinderGeometry(1,1,1,5),new THREE.MeshBasicMaterial({color:0xffffff,transparent:true,opacity:.28,depthWrite:false,blending:THREE.AdditiveBlending}),64);
  private readonly bursts = new THREE.InstancedMesh(new THREE.IcosahedronGeometry(1,0),new THREE.MeshBasicMaterial({color:0xffffff,transparent:true,opacity:.8,depthWrite:false,blending:THREE.AdditiveBlending}),128);
  // Bounded, shared cosmetic batches; visible only while a rocket is on screen.
  private readonly rocketBodies=new THREE.InstancedMesh(new THREE.CapsuleGeometry(.10,.35,4,10),new THREE.MeshBasicMaterial({color:0xb63f34}),64);
  private readonly rocketSmoke=new THREE.InstancedMesh(new THREE.IcosahedronGeometry(1,1),new THREE.MeshBasicMaterial({color:0xffffff,transparent:true,opacity:.32,depthWrite:false}),192);
  private readonly fxPose=new THREE.Object3D();
  private readonly fxA=new THREE.Vector3();
  private readonly fxB=new THREE.Vector3();
  private readonly fxAxis=new THREE.Vector3(0,1,0);
  private readonly fxColor=new THREE.Color();
  private previousSimulation: Simulation | null = null;
  private lastShots: unknown = null;
  private readonly disposables: (THREE.BufferGeometry | THREE.Material | THREE.Texture)[] = [];
  private readonly projected = new THREE.Vector3();
  private readonly direction = new THREE.Vector3(0, 0, -1);
  private readonly target = new THREE.Vector3();
  private readonly desired = new THREE.Vector3();
  private readonly anchor = new THREE.Vector3();
  private readonly offset = new THREE.Vector3();
  private readonly observer: ResizeObserver;
  private readonly snowGeometry = snowmanGeometry();
  private readonly accessoryGeometry = snowmanAccessories();
  private readonly gunGeometry = snowmanGun();
  private readonly pumpGeometry=snowmanGun('pump');
  private readonly sniperGeometry=snowmanGun('sniper');
  private readonly rocketGeometry=snowmanGun('rocket');
  private readonly snowTexture=surfaceTexture('snow');
  private readonly iceTexture=surfaceTexture('ice');
  private readonly groundTexture=surfaceTexture('ground');
  private readonly industrialTexture=surfaceTexture('industrial');
  private readonly snow = new THREE.MeshLambertMaterial({ color: 0xf2faf7,map:this.snowTexture });
  private readonly accessoryMaterial = new THREE.MeshLambertMaterial({vertexColors:true});
  private readonly shadowGeometry = new THREE.CircleGeometry(0.82, 16);
  private readonly shadowMaterial = new THREE.MeshBasicMaterial({ color: 0x234651, transparent: true, opacity: 0.15, depthWrite: false });

  constructor(private readonly container: HTMLElement) {
    this.renderer = new THREE.WebGLRenderer({ antialias: true, alpha: false, powerPreference: 'high-performance' });
    this.canvas = this.renderer.domElement;
    this.canvas.setAttribute('aria-label', 'Sabage 3D battle arena');
    this.canvas.style.cssText = 'display:block;width:100%;height:100%;touch-action:none';
    this.container.append(this.canvas);
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.5));
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.setClearColor(0xb7d9ee);
    this.scene.fog = new THREE.Fog(0xb7d9ee, 82, 185);
    this.scene.add(new THREE.HemisphereLight(0xdcefff, 0x647f9c, 1.8));
    const sun = new THREE.DirectionalLight(0xfff2dd, 2.0);
    sun.position.set(-30, 60, 25);
    this.scene.add(sun);
    this.scene.add(this.scenery);

    const groundGeometry = new THREE.PlaneGeometry(600, 600);
    const groundMaterial = new THREE.MeshLambertMaterial({ color: 0xdfecea,map:this.groundTexture });
    const ground = new THREE.Mesh(groundGeometry, groundMaterial);
    ground.rotation.x = -Math.PI / 2;
    ground.position.y = -0.025;
    this.scene.add(ground);
    this.disposables.push(groundGeometry, groundMaterial,this.snowTexture,this.iceTexture,this.groundTexture,this.industrialTexture);

    const grid = new THREE.GridHelper(200, 40, 0x6f9b9d, 0x98b8b7);
    const gridMaterial = grid.material as THREE.Material;
    gridMaterial.transparent = true;
    gridMaterial.opacity = 0.23;
    grid.position.y = 0.002;
    grid.name='offline-grid';
    this.scene.add(grid);
    this.disposables.push(grid.geometry, gridMaterial);

    this.zoneMaterial = new THREE.ShaderMaterial({
      uniforms: { radius: { value: 70 } },
      vertexShader: `varying vec2 world; void main(){vec4 p=modelMatrix*vec4(position,1.);world=p.xz;gl_Position=projectionMatrix*viewMatrix*p;}`,
      fragmentShader: `uniform float radius;varying vec2 world;void main(){float d=length(world);float outside=smoothstep(radius-.12,radius+.12,d);float stripe=step(.5,fract((world.x+world.y)*.13));gl_FragColor=vec4(mix(vec3(.47,.22,.51),vec3(.59,.29,.58),stripe*.18),outside*.38);}`,
      transparent: true, depthWrite: false,
    });
    this.zone = new THREE.Mesh(groundGeometry, this.zoneMaterial);
    this.zone.rotation.x = -Math.PI / 2;
    this.zone.position.y = 0.015;
    this.scene.add(this.zone);
    this.crystalBatch=new THREE.InstancedMesh(this.crystalGeometry,this.crystalMaterial,MAX_CRYSTALS);
    this.crystalBatch.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.crystalBatch.count=0;
    this.crystalBatch.frustumCulled=false;
    this.scene.add(this.crystalBatch);
    this.disposables.push(this.zoneMaterial);

    const boundaryGeometry = new THREE.RingGeometry(0.995, 1.005, 128);
    const boundaryMaterial = new THREE.MeshBasicMaterial({ color: 0x36dbd0, side: THREE.DoubleSide });
    this.boundary = new THREE.Mesh(boundaryGeometry, boundaryMaterial);
    this.boundary.rotation.x = -Math.PI / 2;
    this.boundary.position.y = 0.035;
    this.scene.add(this.boundary);
    const wallGeometry = new THREE.CylinderGeometry(1, 1, 9, 96, 1, true);
    const wallMaterial = new THREE.MeshBasicMaterial({ color: 0x7b68b2, transparent: true, opacity: 0.08, side: THREE.DoubleSide, depthWrite: false });
    this.boundaryWall = new THREE.Mesh(wallGeometry, wallMaterial);
    this.boundaryWall.position.y = 4.5;
    this.scene.add(this.boundaryWall);
    this.disposables.push(boundaryGeometry, boundaryMaterial, wallGeometry, wallMaterial,
      this.snowGeometry, this.accessoryGeometry, this.gunGeometry, this.pumpGeometry, this.sniperGeometry, this.rocketGeometry, this.snow, this.accessoryMaterial, this.shadowGeometry, this.shadowMaterial);
    this.disposables.push(this.crystalGeometry, this.crystalMaterial);
    for(const batch of [this.streaks,this.glow,this.bursts,this.rocketBodies,this.rocketSmoke]){
      batch.count=0;batch.frustumCulled=false;batch.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      this.scene.add(batch);this.disposables.push(batch.geometry,batch.material);
    }
    this.observer = new ResizeObserver(() => this.resize());
    this.observer.observe(this.container);
    this.resize();
  }

  private createActor(_isPlayer: boolean): THREE.Group {
    const group = new THREE.Group();
    group.add(new THREE.Mesh(this.snowGeometry, this.snow));
    group.add(new THREE.Mesh(this.accessoryGeometry,this.accessoryMaterial));
    for(const [name,geometry] of [['assault',this.gunGeometry],['pump',this.pumpGeometry],['sniper',this.sniperGeometry],['rocket',this.rocketGeometry]] as const){
      const gun=new THREE.Mesh(geometry,this.accessoryMaterial);gun.position.set(.48,1.82,-.84);gun.name='gun-'+name;group.add(gun);
    }
    const shadow = new THREE.Mesh(this.shadowGeometry, this.shadowMaterial);
    shadow.rotation.x = -Math.PI / 2;
    shadow.position.y = 0.025;
    shadow.name = 'ground-shadow';
    group.add(shadow);
    // Keep exact per-actor transforms and transparent shadows. Opaque parts
    // are drawn by material/geometry batches, not as independent draw calls.
    for(const child of group.children){
      if(!(child instanceof THREE.Mesh)||child===shadow)continue;
      child.visible=false;
      let materials=this.actorBatches.get(child.geometry);
      if(!materials){materials=new Map();this.actorBatches.set(child.geometry,materials);}
      const material=child.material as THREE.Material;
      if(!materials.has(material)){
        const batch=new THREE.InstancedMesh(child.geometry,material,60);
        batch.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
        batch.count=0;batch.frustumCulled=false;
        materials.set(material,batch);this.scene.add(batch);
      }
    }
    this.scene.add(group);
    return group;
  }

  private rebuildScenery(sim: Simulation): void {
    for (const child of [...this.scenery.children]) {
      if (child instanceof THREE.Mesh) {
        child.geometry.dispose();
        const materials = Array.isArray(child.material) ? child.material : [child.material];
        for (const material of materials) {if((child.name==='arena-contact-shadows'||child.name==='arena-facility-signs')&&material instanceof THREE.MeshBasicMaterial)material.map?.dispose();material.dispose();}
        if (child instanceof THREE.InstancedMesh) child.dispose();
      }
      this.scenery.remove(child);
    }
    const grid=this.scene.getObjectByName('offline-grid');if(grid)grid.visible=!sim.online;
    if(this.scene.fog instanceof THREE.Fog){this.scene.fog.near=sim.online?65:82;this.scene.fog.far=sim.online?315:185;}
    this.camera.far=sim.online?420:300;this.camera.updateProjectionMatrix();
    // Exterior-only static meshes eliminate overlapping coplanar wall faces.
    // Retain the same collision boxes and one draw per material.
    const colors = [0x5d8186, 0x708b8b, 0x476d78];
    const ice=sim.obstacles.filter(o=>o.kind==='ice');
    const cover=sim.obstacles.filter(o=>o.kind!=='ice'&&!isArtificial(o));
    const manufactured=sim.obstacles.filter(o=>isArtificial(o)&&(o.kind!=='shelter'||o.height<=(o.bottom??0)+.56&&(TIER_HEIGHTS as readonly number[]).includes(o.height)));
    const pose=new THREE.Object3D();
    const boxes=new THREE.Mesh(solidSurface(cover,(o,i)=>o.kind==='floating'?(o.width>6?0x709fc4:0x4c80aa):o.kind==='terrace'?(o.height>=8?0x829eb4:0xa5c4d6):o.height>=4.4?0x739ab5:o.height<=1.1?0xa5c4d6:colors[i%colors.length],sim.online?'ice':'legacy'),new THREE.MeshLambertMaterial({vertexColors:true,map:this.iceTexture}));
    const capBoxes=cover.filter(o=>o.kind!=='floating'||(TIER_HEIGHTS as readonly number[]).includes(o.height)).map(o=>({...o,width:o.width+.04,depth:o.depth+.04,bottom:o.height-.015,height:o.height+.065}));
    const caps=new THREE.Mesh(solidSurface(capBoxes,()=>0xe1eff8,sim.online?'snow':'legacy'),new THREE.MeshLambertMaterial({vertexColors:true,map:this.snowTexture}));
    this.scenery.add(boxes,caps);
    if(manufactured.length){
      const palette={concrete:0x8e9daa,metal:0x425b70,container:0x985a46,beam:0x9e8660,platform:0x6e8799,shelter:0xdceef0};
      const finishes={command:0x9eacb8,research:0xd0dce1,warehouse:0x788b9b,trim:0x334b61,roof:0xc3d7e4,beacon:0xdce8ed,beaconBand:0xb85a4d,lantern:0xf8ce76,balcony:0x8ca5b8,accent:0x456f89,brick:0xad7764,timber:0xa68d70,bluePanel:0x719cb2,sandPanel:0xc0b5a2,roofTile:0x526e86};
      this.scenery.add(new THREE.Mesh(solidSurface(manufactured,o=>o.finish?finishes[o.finish]:palette[o.kind as keyof typeof palette],sim.online?'industrial':'legacy'),new THREE.MeshLambertMaterial({vertexColors:true,map:sim.online?this.industrialTexture:null})));
      if(sim.online){
        const l=LIGHTHOUSE,parts=[];
        for(const z of [-.85,.85])parts.push({x:l.ladderX+.95,z:l.z+z,width:.13,depth:.13,bottom:0,height:l.deck+.75});
        for(let y=.3;y<l.deck+.5;y+=.4)parts.push({x:l.ladderX+.95,z:l.z,width:.15,depth:1.7,bottom:y-.07,height:y+.07});
        this.scenery.add(new THREE.Mesh(solidSurface(parts,()=>0xe4b866,'industrial'),new THREE.MeshLambertMaterial({vertexColors:true})));
      }
      const roofs=manufactured.filter(o=>o.finish==='roof').map(o=>({...o,width:o.width-.2,depth:o.depth-.2,bottom:o.height+.004,height:o.height+.05}));
      if(roofs.length)this.scenery.add(new THREE.Mesh(solidSurface(roofs,()=>0xe4eff5,'snow'),new THREE.MeshLambertMaterial({vertexColors:true,map:this.snowTexture})));
    }
    if(sim.online&&sim.obstacles.some(o=>o.kind==='shelter')){
      const sites=[...groundShelterSites(sim.obstacles.filter(o=>o.kind!=='shelter')),...upperShelterSites()];
      const material=new THREE.MeshLambertMaterial({color:0xe8f3f4,map:this.snowTexture});
      const walls=new THREE.InstancedMesh(shelterWallGeometry(),material,sites.length);
      // Separate material instance so scenery disposal remains simple.
      const domes=new THREE.InstancedMesh(shelterRoofGeometry(),material.clone(),sites.length);
      sites.forEach((site,i)=>{
        pose.position.set(site.x,site.y,site.z);pose.rotation.set(0,site.facing*Math.PI/2,0);pose.scale.set(1,1,1);pose.updateMatrix();
        walls.setMatrixAt(i,pose.matrix);domes.setMatrixAt(i,pose.matrix);
      });
      for(const mesh of [walls,domes]){mesh.instanceMatrix.needsUpdate=true;mesh.computeBoundingSphere();this.scenery.add(mesh);}
    }
    if(sim.online){
      const art=new THREE.Mesh(arenaArt(),new THREE.MeshBasicMaterial({vertexColors:true,side:THREE.DoubleSide}));art.name='arena-art';this.scenery.add(art);
      const signs=facilitySigns();const signMesh=new THREE.Mesh(signs.geometry,new THREE.MeshBasicMaterial({map:signs.texture,side:THREE.DoubleSide}));signMesh.name='arena-facility-signs';this.scenery.add(signMesh);
      const detailMaterial=new THREE.MeshLambertMaterial({vertexColors:true});
      this.scenery.add(new THREE.Mesh(roofDetails(),detailMaterial));
      this.scenery.add(new THREE.Mesh(buildingDetails(),detailMaterial.clone()));
      this.scenery.add(new THREE.Mesh(fortressArt(),detailMaterial.clone()));
      const terrain=snowGround();
      // Macro variation is vertex colour, not a large downloaded texture.
      const ground=new THREE.Mesh(terrain,new THREE.MeshLambertMaterial({vertexColors:true,map:this.groundTexture}));
      ground.position.y=-.009;this.scenery.add(ground);
      // Bake contact shadows to one small opaque-ground overlay texture.
      // One draw, no shadow render passes and no per-frame updates.
      const n=256,shadow=new Uint8Array(n*n*4);
      for(let iz=0;iz<n;iz++)for(let ix=0;ix<n;ix++){
        const x=(ix+.5)*172/n-86,z=(iz+.5)*172/n-86;
        let a=0;
        for(const b of sim.nearbyObstacles(x,z)){
          if(b.kind==='ice'||(b.bottom??0)>8)continue;
          const dx=Math.max(0,Math.abs(x-b.x)-b.width/2),dz=Math.max(0,Math.abs(z-b.z)-b.depth/2);
          a=Math.max(a,.26*Math.exp(-(dx*dx+dz*dz)*.42));
        }
        const i=((n-1-iz)*n+ix)*4;shadow[i]=47;shadow[i+1]=79;shadow[i+2]=109;shadow[i+3]=Math.round(a*255);
      }
      const tex=new THREE.DataTexture(shadow,n,n);tex.needsUpdate=true;tex.magFilter=THREE.LinearFilter;
      const shadeMaterial=new THREE.MeshBasicMaterial({map:tex,transparent:true,depthWrite:false});
      const shadeGeometry=new THREE.PlaneGeometry(172,172);shadeGeometry.rotateX(-Math.PI/2);
      const shade=new THREE.Mesh(shadeGeometry,shadeMaterial);shade.position.y=.005;shade.name='arena-contact-shadows';this.scenery.add(shade);
      // One static, opaque ice ribbon marks the frozen river; collision remains
      // the same flat ground. No reflection pass, animation or transparency.
      const points:number[]=[],indices:number[]=[],uv:number[]=[];
      for(let i=0;i<=24;i++){
        const x=-86+i*172/24,z=2*Math.sin(x*.055),w=3.7+.65*Math.sin(i*1.71)+.32*Math.cos(i*.63);
        points.push(x,.012,z-w,x,.012,z+w*.95);uv.push(i*.5,0,i*.5,1);
        if(i<24){const j=i*2;indices.push(j,j+1,j+2,j+1,j+3,j+2);}
      }
      const ribbon=new THREE.BufferGeometry();
      ribbon.setAttribute('position',new THREE.Float32BufferAttribute(points,3));
      ribbon.setAttribute('uv',new THREE.Float32BufferAttribute(uv,2));ribbon.setIndex(indices);ribbon.computeVertexNormals();
      this.scenery.add(new THREE.Mesh(ribbon,new THREE.MeshLambertMaterial({color:0x99cde2,map:this.iceTexture})));
    }
    if(ice.length){
      const iceMaterial=new THREE.MeshLambertMaterial({vertexColors:true,flatShading:true,map:this.iceTexture});
      const iceColors=[0x79bed8,0x9ad7ea,0x6caac9,0xb5e1ee];
      const walls=new THREE.Mesh(sim.online?glacierCliffs(ice):solidSurface(ice,(_,i)=>iceColors[i%4]),iceMaterial);
      if(sim.online)iceMaterial.side=THREE.DoubleSide;
      this.scenery.add(walls);
      const peaks=new THREE.InstancedMesh(new THREE.ConeGeometry(1,1,5,1),new THREE.MeshLambertMaterial({color:0xffffff,flatShading:true,map:this.iceTexture}),ice.length*2);
      const facets=new THREE.InstancedMesh(new THREE.DodecahedronGeometry(1,0),new THREE.MeshLambertMaterial({color:0xffffff,flatShading:true,map:this.iceTexture}),ice.length);
      ice.forEach((o,i)=>{
        const alongZ=o.depth>o.width;
        for(let j=0;j<2;j++){
          const h=8+((i*3+j*5)%10),off=(j-.5)*7;
          pose.position.set(o.x+(alongZ?0:off),o.height+h/2-.5,o.z+(alongZ?off:0));
          pose.rotation.set(0,i*.73+j,0);pose.scale.set(Math.min(o.width,8)*.53,h,Math.min(o.depth,8)*.58);pose.updateMatrix();
          peaks.setMatrixAt(i*2+j,pose.matrix);peaks.setColorAt(i*2+j,new THREE.Color(j?0xc5edf3:0x91cde3));
        }
        // Faceted ice embedded in the wall face, contained within the solid footprint.
        pose.position.set(o.x,o.height*.78,o.z);pose.rotation.set(i*.12,i*.63,i*.11);pose.scale.set(o.width*.30,o.height*.23,o.depth*.30);pose.updateMatrix();
        facets.setMatrixAt(i,pose.matrix);facets.setColorAt(i,new THREE.Color(0xb3e4ef));
      });
      for(const mesh of [peaks,facets]){mesh.instanceMatrix.needsUpdate=true;mesh.computeBoundingSphere();this.scenery.add(mesh);}
    }
  }

  /** Return how far the camera can travel from its anchor before crossing a solid box. */
  private cameraDistance(sim: Simulation, origin: THREE.Vector3, direction: THREE.Vector3, maxDistance: number): number {
    let distance = maxDistance;
    for (const box of sim.obstacles) {
      const ex=origin.x+direction.x*distance,ez=origin.z+direction.z*distance;
      if(box.x+box.width/2+.15<Math.min(origin.x,ex)||box.x-box.width/2-.15>Math.max(origin.x,ex)||box.z+box.depth/2+.15<Math.min(origin.z,ez)||box.z-box.depth/2-.15>Math.max(origin.z,ez))continue;
      const min = [box.x - box.width / 2 - 0.15, (box.bottom??0)-0.2, box.z - box.depth / 2 - 0.15];
      const max = [box.x + box.width / 2 + 0.15, box.height + 0.2, box.z + box.depth / 2 + 0.15];
      const o = [origin.x, origin.y, origin.z];
      const d = [direction.x, direction.y, direction.z];
      let near = 0;
      let far = maxDistance;
      for (let axis = 0; axis < 3; axis++) {
        if (Math.abs(d[axis]) < 1e-7) {
          if (o[axis] < min[axis] || o[axis] > max[axis]) { far = -1; break; }
        } else {
          const a = (min[axis] - o[axis]) / d[axis];
          const b = (max[axis] - o[axis]) / d[axis];
          near = Math.max(near, Math.min(a, b));
          far = Math.min(far, Math.max(a, b));
        }
      }
      if (near <= far && far > 0 && near > 0) distance = Math.min(distance, Math.max(0.2, near - 0.1));
    }
    return distance;
  }

  render(sim: Simulation, yaw: number, pitch: number, dt: number, _kick = 0, scoped = false, follow?:Actor, renderActors:readonly Actor[]=sim.actors, visualElapsed=sim.elapsed, firstPerson=false): void {
    if (sim !== this.previousSimulation) {
      this.rebuildScenery(sim);
      for (const group of this.actors.values()) this.scene.remove(group);
      this.actors.clear();this.jumpPoses.clear();
      this.crystalBatch.count=0;
      this.previousSimulation = sim;
      this.lastShots = null;
      this.tracers.length=0;
    }
    this.updateCamera(sim,yaw,pitch,scoped,follow??renderActors[0],firstPerson);
    this.viewMatrix.multiplyMatrices(this.camera.projectionMatrix,this.camera.matrixWorldInverse);
    this.viewFrustum.setFromProjectionMatrix(this.viewMatrix);
    for(const materials of this.actorBatches.values())for(const batch of materials.values())batch.count=0;
    const activeIds = new Set(renderActors.map(a=>a.id));
    for (const [id,group] of this.actors) if(!activeIds.has(id)){this.scene.remove(group);this.actors.delete(id);this.jumpPoses.delete(id);}
    for (const actor of renderActors) {
      let group = this.actors.get(actor.id);
      if (!group) { group = this.createActor(actor.isPlayer); this.actors.set(actor.id, group); }
      group.visible = actor.alive && !(actor.isPlayer && (scoped||firstPerson));
      group.position.set(actor.x, actor.y, actor.z);
      const shadow = group.getObjectByName('ground-shadow');
      const jumpPose=updateJumpPose(this.jumpPoses.get(actor.id),actor,dt);
      this.jumpPoses.set(actor.id,jumpPose);
      const squash=jumpVisualScale(jumpPose,actor.vy),height=postureScale(actor)*squash.y;
      if (shadow) {
        shadow.position.y=(sim.supportHeight(actor)+.025-actor.y)/height;
        // Counter-scale so the floor shadow does not rise or stretch with the body.
        shadow.scale.set(1/squash.x,1/squash.x,1/height);
      }
      const gun = group.getObjectByName('gun-'+validWeapon(actor.weapon));
      if (gun) gun.position.z = -0.84;
      group.scale.set(squash.x,height,squash.x);
      group.rotation.y = actor.yaw;
      group.rotation.x = 0;
      if(!group.visible)continue;
      // Conservative sphere covers the entire opaque snowman including its gun.
      this.actorBounds.center.set(actor.x,actor.y+1.7,actor.z);
      if(!this.viewFrustum.intersectsSphere(this.actorBounds))continue;
      group.updateMatrixWorld(true);
      for(const child of group.children){
        if(!(child instanceof THREE.Mesh)||child.name==='ground-shadow'||child.name.startsWith('gun-')&&child!==gun)continue;
        const batch=this.actorBatches.get(child.geometry)!.get(child.material as THREE.Material)!;
        batch.setMatrixAt(batch.count++,child.matrixWorld);
      }
    }
    for(const materials of this.actorBatches.values())for(const batch of materials.values())batch.instanceMatrix.needsUpdate=true;
    this.crystalBatch.count=0;
    const pose=this.instancePose;pose.scale.set(1,1.6,1);
    for(const c of sim.crystals){
      pose.position.set(c.x,0.85+Math.sin(visualElapsed*2.6+c.id)*0.09,c.z);
      pose.rotation.set(0,visualElapsed*1.7+c.id,0);pose.updateMatrix();
      this.crystalBatch.setMatrixAt(this.crystalBatch.count++,pose.matrix);
    }
    this.crystalBatch.instanceMatrix.needsUpdate=true;
    // Online mode had a full-screen transparent zone draw with zero alpha.
    this.zone.visible=this.boundary.visible=this.boundaryWall.visible=!sim.online;
    this.zoneMaterial.uniforms.radius.value = sim.online ? 1000 : sim.safeRadius;
    this.boundary.scale.setScalar(Math.max(sim.safeRadius, 0.01));
    this.boundaryWall.scale.set(Math.max(sim.safeRadius, 0.01), 1, Math.max(sim.safeRadius, 0.01));

    // Cosmetic flight only: server damage remains instantaneous and final.
    // A fixed budget of three instanced batches, no per-shot lights or meshes.
    for(let i=this.tracers.length-1;i>=0;i--){
      const t=this.tracers[i];t.age+=dt;if(t.age>t.duration+(t.shot.weapon==='rocket'?.72:.075))this.tracers.splice(i,1);
    }
    if(this.lastShots!==sim.shots){
      this.lastShots=sim.shots;
      for(const shot of sim.shots){
        const length=Math.hypot(shot.to.x-shot.from.x,shot.to.y-shot.from.y,shot.to.z-shot.from.z);
        if(!Number.isFinite(length)||length<.001)continue;
        if(this.tracers.length>=64)this.tracers.shift();
        const duration=shot.weapon==='rocket'?Math.max(.055,Math.min(.60,length/180)):Math.max(.035,Math.min(.30,length/(shot.weapon==='sniper'?520:430)));
        const actor=renderActors.find(a=>a.id===shot.shooterId);
        // Start a visual flash near the held muzzle. Do not alter the ray.
        const flash=actor?{x:shot.from.x+Math.cos(actor.yaw)*.48-Math.sin(actor.yaw)*1.25,y:shot.from.y+.10,z:shot.from.z-Math.sin(actor.yaw)*.48-Math.cos(actor.yaw)*1.25}:shot.from;
        this.tracers.push({shot,age:.008,duration,length,flash});
      }
    }
    this.streaks.count=this.glow.count=this.bursts.count=this.rocketBodies.count=this.rocketSmoke.count=0;
    const fxPose=this.fxPose,a=this.fxA,b=this.fxB,color=this.fxColor;
    const point=(shot:Shot,t:number,v:THREE.Vector3)=>v.set(shot.from.x+(shot.to.x-shot.from.x)*t,shot.from.y+(shot.to.y-shot.from.y)*t+(shot.arcRise??0)*t*(1-t),shot.from.z+(shot.to.z-shot.from.z)*t);
    const burst=(p:Point,r:number,c:number)=>{
      if(this.bursts.count>=128)return;
      fxPose.position.set(p.x,p.y,p.z);fxPose.quaternion.identity();fxPose.scale.setScalar(r);fxPose.updateMatrix();
      const n=this.bursts.count++;this.bursts.setMatrixAt(n,fxPose.matrix);this.bursts.setColorAt(n,color.setHex(c));
    };
    const smoke=(p:Point,r:number,c:number)=>{
      if(this.rocketSmoke.count>=192)return;
      fxPose.position.set(p.x,p.y,p.z);fxPose.quaternion.identity();fxPose.scale.set(r,r*.82,r);fxPose.updateMatrix();
      const n=this.rocketSmoke.count++;this.rocketSmoke.setMatrixAt(n,fxPose.matrix);this.rocketSmoke.setColorAt(n,color.setHex(c));
    };
    const flashed=new Set<number>();
    for(const t of this.tracers){
      const {shot,age,duration,length}=t;
      const front=Math.min(1,age/duration),back=Math.max(0,front-Math.min(.85,(shot.weapon==='sniper'?10:5)/length));
      if(shot.weapon==='rocket'){
        if(age<=duration&&this.rocketBodies.count<64){
          point(shot,front,a);point(shot,Math.max(0,front-.025),b);
          const direction=this.fxB.sub(this.fxA).negate();
          if(direction.lengthSq()>.000001){
            fxPose.position.copy(a);fxPose.quaternion.setFromUnitVectors(this.fxAxis,direction.normalize());fxPose.scale.setScalar(1);fxPose.updateMatrix();
            this.rocketBodies.setMatrixAt(this.rocketBodies.count++,fxPose.matrix);
          }
          point(shot,Math.max(0,front-.018),b);burst(b,.19,0xffc56a);
        }
        // Smoke persists for a moment behind the moving cosmetic projectile.
        for(let i=1;i<=8;i++){
          const lag=i*.042,t=(age-lag)/duration;
          if(t<0||t>1)continue;
          point(shot,t,a);a.y+=lag*.48;
          smoke(a,.13+i*.036,i<3?0x9da5aa:0x687780);
        }
      }
      if(age<=duration&&this.streaks.count<64){
        point(shot,back,a);point(shot,front,b);const span=a.distanceTo(b);
        if(span>.001){
          fxPose.position.copy(a).lerp(b,.5);fxPose.quaternion.setFromUnitVectors(this.fxAxis,b.sub(a).normalize());
          const w=shot.weapon==='rocket'?.09:shot.weapon==='pump'?.022:shot.weapon==='sniper'?.037:.028;
          fxPose.scale.set(w,span,w);fxPose.updateMatrix();
          const n=this.streaks.count++;this.streaks.setMatrixAt(n,fxPose.matrix);this.streaks.setColorAt(n,color.setHex(0xffe9b0));
          fxPose.scale.set(w*3,span,w*3);fxPose.updateMatrix();
          const g=this.glow.count++;this.glow.setMatrixAt(g,fxPose.matrix);this.glow.setColorAt(g,color.setHex(0xffa52a));
        }
      }
      if(age<.055&&!flashed.has(shot.shooterId)){
        flashed.add(shot.shooterId);burst(t.flash,.13+.22*(1-age/.055),0xffc45b);
      }
      if(shot.impact&&age>=duration){
        if(shot.weapon==='rocket'){
          const t=Math.min(1,(age-duration)/.72),fade=1-t;
          if(t<.32){burst(shot.to,.35+ROCKET_SPLASH_RADIUS*.43*Math.sin(t/.32*Math.PI*.5),0xff9b42);burst(shot.to,.22+1.5*fade,0xffe2a2);}
          for(let i=0;i<12;i++){
            const angle=i*Math.PI/6,spread=ROCKET_SPLASH_RADIUS*Math.sin(t*Math.PI*.5)*.90;
            const p={x:shot.to.x+Math.cos(angle)*spread,y:shot.to.y+.12+t*(1.1+(i%3)*.35),z:shot.to.z+Math.sin(angle)*spread};
            smoke(p,(.35+t*1.1)*Math.sqrt(fade),0x66717b);
            if(t<.65)burst(p,.14*Math.sqrt(fade),0xffae4c);
          }
        }else{
          const k=Math.max(0,1-(age-duration)/.075);
          burst(shot.to,.08+.16*k,(shot.shieldDamage??0)>0?0x56c5ff:0xffd6a0);
        }
      }
    }
    for(const batch of [this.streaks,this.glow,this.bursts,this.rocketBodies,this.rocketSmoke]){
      batch.instanceMatrix.needsUpdate=true;if(batch.instanceColor)batch.instanceColor.needsUpdate=true;
    }
    this.renderer.render(this.scene, this.camera);
  }

  /** Camera-only update so aiming never needs a second WebGL draw. */
  updateCamera(sim: Simulation, yaw: number, pitch: number, scoped = false, follow?:Actor, firstPerson=false): void {
    const player = follow ?? sim.player;
    this.direction.set(-Math.sin(yaw) * Math.cos(pitch), Math.sin(pitch), -Math.cos(yaw) * Math.cos(pitch));
    const fov = scoped ? 30 : 66;
    if (this.camera.fov !== fov) { this.camera.fov = fov; this.camera.updateProjectionMatrix(); }
    if (scoped||firstPerson) {
      // Match the authoritative firing origin, including during jump/prediction.
      this.camera.position.set(player.x, 1.72*postureScale(player) + player.y, player.z);
      this.target.copy(this.camera.position).add(this.direction);
      this.camera.lookAt(this.target);
      this.camera.updateMatrixWorld();
      return;
    }
    this.anchor.set(player.x, 2.32*postureScale(player) + player.y, player.z);
    this.desired.copy(this.anchor).addScaledVector(this.direction, -5.8);
    this.desired.x += Math.cos(yaw) * 0.7;
    this.desired.z -= Math.sin(yaw) * 0.7;
    this.desired.y = Math.max(0.55, this.desired.y + 0.5);
    this.offset.copy(this.desired).sub(this.anchor);
    const length = this.offset.length();
    this.offset.normalize();
    this.camera.position.copy(this.anchor).addScaledVector(this.offset, this.cameraDistance(sim, this.anchor, this.offset, length));
    this.target.copy(this.camera.position).add(this.direction);
    this.camera.lookAt(this.target);
    this.camera.updateMatrixWorld();
  }

  /** Project a world-space damage label using the exact rendered camera. */
  projectHead(point:Point):{x:number;y:number}|null{
    const p=this.projected.set(point.x,point.y,point.z).project(this.camera);
    if(p.z< -1||p.z>1||Math.abs(p.x)>1||Math.abs(p.y)>1)return null;
    return {x:(p.x+1)*.5*this.viewportWidth,y:(1-p.y)*.5*this.viewportHeight};
  }

  /** Names follow the rendered head, but do not give away players behind cover.
   * Frustum/distance checks and a cheap XZ bounding test avoid most ray work. */
  projectName(sim:Simulation,actor:Actor):{x:number;y:number}|null{
    const origin=this.camera.position;
    const dx=actor.x-origin.x,dy=actor.y+SNOWBALLS[2].y*postureScale(actor)-origin.y,dz=actor.z-origin.z;
    const distance=Math.hypot(dx,dy,dz);
    if(distance>100||distance<.1)return null;
    const pos=this.projectHead({x:actor.x,y:actor.y+NAME_HEIGHT*postureScale(actor)*(this.jumpPoses.has(actor.id)?jumpVisualScale(this.jumpPoses.get(actor.id)!,actor.vy).y:1),z:actor.z});
    if(!pos)return null;
    const ray={x:dx/distance,y:dy/distance,z:dz/distance};
    const x0=Math.min(origin.x,actor.x),x1=Math.max(origin.x,actor.x),z0=Math.min(origin.z,actor.z),z1=Math.max(origin.z,actor.z);
    for(const b of sim.obstacles){
      if(b.x+b.width/2<x0||b.x-b.width/2>x1||b.z+b.depth/2<z0||b.z-b.depth/2>z1)continue;
      if(rayObstacle(origin,ray,b)<distance-.25)return null;
    }
    return pos;
  }

  getAim(): { origin: Point; direction: Point } {
    return {
      origin: { x: this.camera.position.x, y: this.camera.position.y, z: this.camera.position.z },
      direction: { x: this.direction.x, y: this.direction.y, z: this.direction.z },
    };
  }

  resize(): void {
    const width = Math.max(1, this.container.clientWidth);
    const height = Math.max(1, this.container.clientHeight);
    this.viewportWidth=width;this.viewportHeight=height;
    this.camera.aspect = width / height;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(width, height, false);
  }

  dispose(): void {
    this.observer.disconnect();
    for (const disposable of this.disposables) disposable.dispose();
    for (const child of this.scenery.children) {
      if (child instanceof THREE.Mesh) {
        child.geometry.dispose();
        const materials = Array.isArray(child.material) ? child.material : [child.material];
        materials.forEach((material) => material.dispose());
        if (child instanceof THREE.InstancedMesh) child.dispose();
      }
    }
    this.crystalBatch.dispose();this.rocketBodies.dispose();this.rocketSmoke.dispose();
    for(const materials of this.actorBatches.values())for(const batch of materials.values())batch.dispose();
    this.renderer.dispose();
    this.canvas.remove();
  }
}
