import * as THREE from 'three';
import { Simulation, SNOWBALLS } from './simulation';
import { coverGeometry, glacierGeometry } from './arena-geometry';
import { snowTexture, surfaceTexture, skyDome } from './arena-art';

type Point = { x: number; y: number; z: number };
type Tracer = { line: THREE.Line; life: number };

/** Lightweight, entirely procedural presentation. The simulation owns all gameplay. */
export class GameRenderer {
  readonly canvas: HTMLCanvasElement;
  private readonly renderer: THREE.WebGLRenderer;
  private readonly scene = new THREE.Scene();
  private readonly camera = new THREE.PerspectiveCamera(66, 1, 0.08, 300);
  private readonly actors = new Map<number, THREE.Group>();
  private readonly scenery = new THREE.Group();
  private readonly sky = skyDome();
  private readonly detailTexture = surfaceTexture();
  private readonly grid: THREE.GridHelper;
  private terrainTexture: THREE.Texture | null = null;
  private readonly crystalGeometry = new THREE.OctahedronGeometry(0.42, 0);
  private readonly crystalMaterial = new THREE.MeshLambertMaterial({ color: 0x20aaff, emissive: 0x1477c0, emissiveIntensity: 0.65, flatShading: true });
  private readonly crystalMeshes = new Map<number, THREE.Mesh>();
  private readonly boundary: THREE.Mesh;
  private readonly boundaryWall: THREE.Mesh;
  private readonly zoneMaterial: THREE.ShaderMaterial;
  private readonly tracers: Tracer[] = [];
  private previousSimulation: Simulation | null = null;
  private lastShots: unknown = null;
  private readonly disposables: (THREE.BufferGeometry | THREE.Material)[] = [];
  private readonly direction = new THREE.Vector3(0, 0, -1);
  private readonly target = new THREE.Vector3();
  private readonly desired = new THREE.Vector3();
  private readonly anchor = new THREE.Vector3();
  private readonly offset = new THREE.Vector3();
  private readonly observer: ResizeObserver;
  private readonly snowGeometry = new THREE.SphereGeometry(1, 12, 8);
  private readonly scarfGeometry = new THREE.TorusGeometry(0.32, 0.065, 4, 12);
  private readonly eyeGeometry = new THREE.SphereGeometry(0.045, 5, 4);
  private readonly gunGeometry = new THREE.BoxGeometry(0.14, 0.14, 0.7);
  private readonly snow = new THREE.MeshLambertMaterial({ color: 0xf2faf7 });
  private readonly playerAccent = new THREE.MeshLambertMaterial({ color: 0x69edcf });
  private readonly enemyAccent = new THREE.MeshLambertMaterial({ color: 0xf07c68 });
  private readonly charcoal = new THREE.MeshLambertMaterial({ color: 0x233d47 });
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
    this.renderer.setClearColor(0xc5dadd);
    this.scene.fog = new THREE.Fog(0xb3cedb, 105, 235);
    this.scene.add(this.sky);
    this.disposables.push(this.sky.geometry,this.sky.material);
    this.scene.add(new THREE.HemisphereLight(0xe4f5ff, 0x7290a5, 1.65));
    const sun = new THREE.DirectionalLight(0xfff5dc, 1.65);
    sun.position.set(-30, 60, 25);
    this.scene.add(sun);
    this.scene.add(this.scenery);

    const groundGeometry = new THREE.PlaneGeometry(600, 600);
    const groundMaterial = new THREE.MeshLambertMaterial({ color: 0xd7e8e5 });
    const ground = new THREE.Mesh(groundGeometry, groundMaterial);
    ground.rotation.x = -Math.PI / 2;
    ground.position.y = -0.025;
    this.scene.add(ground);
    this.disposables.push(groundGeometry, groundMaterial);

    const grid = this.grid = new THREE.GridHelper(200, 40, 0x6f9b9d, 0x98b8b7);
    const gridMaterial = grid.material as THREE.Material;
    gridMaterial.transparent = true;
    gridMaterial.opacity = 0.23;
    grid.position.y = 0.002;
    this.scene.add(grid);
    this.disposables.push(grid.geometry, gridMaterial);

    this.zoneMaterial = new THREE.ShaderMaterial({
      uniforms: { radius: { value: 70 } },
      vertexShader: `varying vec2 world; void main(){vec4 p=modelMatrix*vec4(position,1.);world=p.xz;gl_Position=projectionMatrix*viewMatrix*p;}`,
      fragmentShader: `uniform float radius;varying vec2 world;void main(){float d=length(world);float outside=smoothstep(radius-.12,radius+.12,d);float stripe=step(.5,fract((world.x+world.y)*.13));gl_FragColor=vec4(mix(vec3(.47,.22,.51),vec3(.59,.29,.58),stripe*.18),outside*.38);}`,
      transparent: true, depthWrite: false,
    });
    const zone = new THREE.Mesh(groundGeometry, this.zoneMaterial);
    zone.rotation.x = -Math.PI / 2;
    zone.position.y = 0.015;
    this.scene.add(zone);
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
      this.snowGeometry, this.scarfGeometry, this.eyeGeometry, this.gunGeometry, this.snow, this.playerAccent, this.enemyAccent, this.charcoal, this.shadowGeometry, this.shadowMaterial);
    this.disposables.push(this.crystalGeometry, this.crystalMaterial);
    this.observer = new ResizeObserver(() => this.resize());
    this.observer.observe(this.container);
    this.resize();
  }

  private createActor(isPlayer: boolean): THREE.Group {
    const group = new THREE.Group();
    for (const ball of SNOWBALLS) {
      const mesh = new THREE.Mesh(this.snowGeometry, this.snow);
      mesh.position.y = ball.y;
      mesh.scale.setScalar(ball.radius);
      group.add(mesh);
    }
    const accent = isPlayer ? this.playerAccent : this.enemyAccent;
    const scarf = new THREE.Mesh(this.scarfGeometry, accent);
    scarf.rotation.x = Math.PI / 2;
    scarf.position.y = 2.07;
    group.add(scarf);
    // A simple band and two eyes keep the three spherical hit regions legible.
    for (const x of [-0.105, 0.105]) {
      const eye = new THREE.Mesh(this.eyeGeometry, this.charcoal);
      eye.position.set(x, 2.42, -0.32);
      group.add(eye);
    }
    const gun = new THREE.Mesh(this.gunGeometry, this.charcoal);
    gun.position.set(0.38, 1.65, -0.54);
    gun.name = 'gun';
    group.add(gun);
    const shadow = new THREE.Mesh(this.shadowGeometry, this.shadowMaterial);
    shadow.rotation.x = -Math.PI / 2;
    shadow.position.y = 0.025;
    shadow.name = 'ground-shadow';
    group.add(shadow);
    this.scene.add(group);
    return group;
  }

  private rebuildScenery(sim: Simulation): void {
    for (const child of [...this.scenery.children]) {
      if (child instanceof THREE.Mesh) {
        child.geometry.dispose();
        const materials = Array.isArray(child.material) ? child.material : [child.material];
        for (const material of materials) material.dispose();
        if (child instanceof THREE.InstancedMesh) child.dispose();
      }
      this.scenery.remove(child);
    }
    this.terrainTexture?.dispose();this.terrainTexture=null;
    this.grid.visible=!sim.online;
    const material=new THREE.MeshLambertMaterial({vertexColors:true,map:this.detailTexture});
    const cover=new THREE.Mesh(coverGeometry(sim.obstacles),material);
    cover.name='exposed-cover';this.scenery.add(cover);
    if(sim.online){
      this.terrainTexture=snowTexture(sim.obstacles);
      const ground=new THREE.Mesh(new THREE.PlaneGeometry(200,200),new THREE.MeshLambertMaterial({map:this.terrainTexture}));
      ground.name='snow-terrain';ground.rotation.x=-Math.PI/2;ground.position.y=-.01;
      this.scenery.add(ground);
      const glacier=new THREE.Mesh(glacierGeometry(),new THREE.MeshLambertMaterial({vertexColors:true,map:this.detailTexture}));
      glacier.name='continuous-glacier';this.scenery.add(glacier);
    }
  }

  /** Return how far the camera can travel from its anchor before crossing a solid box. */
  private cameraDistance(sim: Simulation, origin: THREE.Vector3, direction: THREE.Vector3, maxDistance: number): number {
    let distance = maxDistance;
    for (const box of sim.obstacles) {
      const min = [box.x - box.width / 2 - 0.15, -0.2, box.z - box.depth / 2 - 0.15];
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

  render(sim: Simulation, yaw: number, pitch: number, dt: number, kick = 0, scoped = false): void {
    if (sim !== this.previousSimulation) {
      this.rebuildScenery(sim);
      for (const group of this.actors.values()) this.scene.remove(group);
      this.actors.clear();
      for (const mesh of this.crystalMeshes.values()) this.scene.remove(mesh);
      this.crystalMeshes.clear();
      this.previousSimulation = sim;
      this.lastShots = null;
      for (const tracer of this.tracers) { tracer.life = 0; tracer.line.visible = false; }
    }
    const activeIds = new Set(sim.actors.map(a=>a.id));
    for (const [id,group] of this.actors) if(!activeIds.has(id)){this.scene.remove(group);this.actors.delete(id);}
    for (const actor of sim.actors) {
      let group = this.actors.get(actor.id);
      if (!group) { group = this.createActor(actor.isPlayer); this.actors.set(actor.id, group); }
      group.visible = actor.alive && !(actor.isPlayer && scoped);
      group.position.set(actor.x, actor.y, actor.z);
      const shadow = group.getObjectByName('ground-shadow');
      if (shadow) shadow.position.y = sim.supportHeight(actor) + 0.025 - actor.y;
      const gun = group.getObjectByName('gun');
      if (gun) gun.position.z = -0.54 + (actor.isPlayer ? kick * 0.35 : 0);
      group.rotation.y = actor.yaw;
      group.rotation.x = actor.isPlayer ? -kick * 0.08 : 0;
    }
    const crystalIds = new Set(sim.crystals.map(c => c.id));
    for (const [id, mesh] of this.crystalMeshes) {
      if (!crystalIds.has(id)) { this.scene.remove(mesh); this.crystalMeshes.delete(id); }
    }
    for (const c of sim.crystals) {
      let mesh = this.crystalMeshes.get(c.id);
      if (!mesh) {
        mesh = new THREE.Mesh(this.crystalGeometry, this.crystalMaterial);
        mesh.scale.set(1, 1.6, 1);
        this.scene.add(mesh); this.crystalMeshes.set(c.id, mesh);
      }
      mesh.position.set(c.x, 0.85 + Math.sin(sim.elapsed * 2.6 + c.id) * 0.09, c.z);
      mesh.rotation.y = sim.elapsed * 1.7 + c.id;
    }
    this.boundary.visible = this.boundaryWall.visible = !sim.online;
    this.zoneMaterial.uniforms.radius.value = sim.online ? 1000 : sim.safeRadius;
    this.boundary.scale.setScalar(Math.max(sim.safeRadius, 0.01));
    this.boundaryWall.scale.set(Math.max(sim.safeRadius, 0.01), 1, Math.max(sim.safeRadius, 0.01));

    const player = sim.player;
    this.updateCamera(sim, yaw, pitch, scoped);
    this.sky.position.copy(this.camera.position);

    for (const tracer of this.tracers) {
      tracer.life -= dt;
      tracer.line.visible = tracer.life > 0;
    }
    if (this.lastShots !== sim.shots) {
      this.lastShots = sim.shots;
      for (const shot of sim.shots) {
        let tracer = this.tracers.find((item) => item.life <= 0);
        if (!tracer && this.tracers.length < 36) {
          const geometry = new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(), new THREE.Vector3()]);
          const material = new THREE.LineBasicMaterial({ color: 0xffd89b, transparent: true, opacity: 0.8, depthWrite: false });
          const line = new THREE.Line(geometry, material);
          this.scene.add(line);
          tracer = { line, life: 0 };
          this.tracers.push(tracer);
          this.disposables.push(geometry, material);
        }
        if (tracer) {
          const position = tracer.line.geometry.getAttribute('position');
          position.setXYZ(0, shot.from.x, shot.from.y, shot.from.z);
          position.setXYZ(1, shot.to.x, shot.to.y, shot.to.z);
          position.needsUpdate = true;
          tracer.line.geometry.computeBoundingSphere();
          tracer.life = 0.08;
          tracer.line.visible = true;
          (tracer.line.material as THREE.LineBasicMaterial).color.set(shot.shooterId === player.id ? 0xc8fff3 : 0xffb587);
        }
      }
    }
    this.renderer.render(this.scene, this.camera);
  }

  /** Camera-only update so aiming never needs a second WebGL draw. */
  updateCamera(sim: Simulation, yaw: number, pitch: number, scoped = false): void {
    const player = sim.player;
    this.direction.set(-Math.sin(yaw) * Math.cos(pitch), Math.sin(pitch), -Math.cos(yaw) * Math.cos(pitch));
    const fov = scoped ? 30 : 66;
    if (this.camera.fov !== fov) { this.camera.fov = fov; this.camera.updateProjectionMatrix(); }
    if (scoped) {
      this.camera.position.set(player.x, 1.72 + player.y, player.z);
      this.target.copy(this.camera.position).add(this.direction);
      this.camera.lookAt(this.target);
      this.camera.updateMatrixWorld();
      return;
    }
    this.anchor.set(player.x, 2.05 + player.y, player.z);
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

  getAim(): { origin: Point; direction: Point } {
    return {
      origin: { x: this.camera.position.x, y: this.camera.position.y, z: this.camera.position.z },
      direction: { x: this.direction.x, y: this.direction.y, z: this.direction.z },
    };
  }

  resize(): void {
    const width = Math.max(1, this.container.clientWidth);
    const height = Math.max(1, this.container.clientHeight);
    this.camera.aspect = width / height;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(width, height, false);
  }

  dispose(): void {
    this.observer.disconnect();
    this.terrainTexture?.dispose();this.detailTexture.dispose();
    for (const disposable of this.disposables) disposable.dispose();
    for (const child of this.scenery.children) {
      if (child instanceof THREE.Mesh) {
        child.geometry.dispose();
        const materials = Array.isArray(child.material) ? child.material : [child.material];
        materials.forEach((material) => material.dispose());
        if (child instanceof THREE.InstancedMesh) child.dispose();
      }
    }
    this.renderer.dispose();
    this.canvas.remove();
  }
}
