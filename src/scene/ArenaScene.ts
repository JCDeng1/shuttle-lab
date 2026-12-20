import * as THREE from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { RGBELoader } from 'three/examples/jsm/loaders/RGBELoader.js';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { COURT, netHeightAt } from '../constants/court';
import { EffectiveQualityTier, QUALITY_PRESETS } from './QualityManager';

export type ArenaThemeId = 'shuttle_lab_arena' | 'azure_sky_dome' | 'amber_classic_hall';

export type ArenaLightingMode = 'evening' | 'day';

export const ARENA_LIGHTING_MODES: Record<ArenaLightingMode, { nameZh: string }> = {
  evening: { nameZh: '晚場燈光' },
  day: { nameZh: '白天場' },
};

/** Light rig values per mode; colors come from the arena theme, these are intensities. */
interface LightingLevels {
  hemi: number;
  key: number;
  fill: number;
  spot: number;
  exposure: number;
  fogDensity: number;
  /** How far background / upper walls / skylights are lifted toward daylight (0..1). */
  daylightLift: number;
}

const LIGHTING_LEVELS: Record<ArenaLightingMode, LightingLevels> = {
  // Theatrical night session: bright court pool, dim stands
  evening: { hemi: 0.5, key: 1.38, fill: 0.46, spot: 34, exposure: 0.98, fogDensity: 0.011, daylightLift: 0 },
  // Afternoon session: daylight through clerestories, flatter and brighter hall
  day: { hemi: 0.95, key: 1.5, fill: 0.72, spot: 20, exposure: 1.05, fogDensity: 0.0055, daylightLift: 0.55 },
};

export interface ArenaThemeSpec {
  id: ArenaThemeId;
  nameZh: string;
  tournamentName: string;
  venueLabel: string;
  courtColor: string;
  surroundColor: string;
  bgColor: number;
  wallLower: number;
  wallUpper: number;
  skylight: number;
  accentColor: number;
  accentCss: string;
  keyColor: number;
  spotColor: number;
  hemiSky: number;
  hemiGround: number;
}

export const ARENA_THEMES: Record<ArenaThemeId, ArenaThemeSpec> = {
  shuttle_lab_arena: {
    id: 'shuttle_lab_arena',
    nameZh: '羽球實驗室主館',
    tournamentName: 'Shuttle Lab Open',
    venueLabel: 'Shuttle Lab Arena · Court 1',
    courtColor: '#1b7a58',
    surroundColor: '#152d47',
    bgColor: 0x101826,
    wallLower: 0x162233,
    wallUpper: 0x1c2b40,
    skylight: 0x425772,
    accentColor: 0x10b981,
    accentCss: '#10b981',
    keyColor: 0xfffdf5,
    spotColor: 0xfffef8,
    hemiSky: 0xdbeafe,
    hemiGround: 0x1e293b,
  },
  azure_sky_dome: {
    id: 'azure_sky_dome',
    nameZh: '蔚藍穹頂體育館',
    tournamentName: 'Azure Dome Classic',
    venueLabel: 'Azure Sky Dome · Center Court',
    courtColor: '#1e5e8f',
    surroundColor: '#142742',
    bgColor: 0x0d192c,
    wallLower: 0x122640,
    wallUpper: 0x193456,
    skylight: 0x4d7cb0,
    accentColor: 0x38bdf8,
    accentCss: '#38bdf8',
    keyColor: 0xf0f9ff,
    spotColor: 0xe0f2fe,
    hemiSky: 0xbae6fd,
    hemiGround: 0x0f172a,
  },
  amber_classic_hall: {
    id: 'amber_classic_hall',
    nameZh: '琥珀木質經典館',
    tournamentName: 'Amber Hall Cup',
    venueLabel: 'Amber Classic Hall · Show Court',
    courtColor: '#256b50',
    surroundColor: '#3a2618',
    bgColor: 0x1c140e,
    wallLower: 0x2a1d14,
    wallUpper: 0x38271b,
    skylight: 0x7c6042,
    accentColor: 0xf59e0b,
    accentCss: '#f59e0b',
    keyColor: 0xfff1d6,
    spotColor: 0xffe8bd,
    hemiSky: 0xfde68a,
    hemiGround: 0x291a10,
  },
};

export class ArenaScene {
  public readonly scene = new THREE.Scene();
  public readonly renderer: THREE.WebGLRenderer;

  // Shuttlecock 3D visual & ground helpers
  public readonly shuttleGroup = new THREE.Group();
  private shuttleSpinGroup = new THREE.Group();
  private shuttleHalo!: THREE.Sprite;
  private shuttleTrailLine!: THREE.Line;
  private shuttleTrailHistory: THREE.Vector3[] = [];
  private shuttleShadow: THREE.Mesh;
  private heightDropLine: THREE.Line;
  private landingRing: THREE.Mesh;
  private timingShrinkRing: THREE.Mesh;
  private aimMarker: THREE.Group;
  private trajectoryLine: THREE.Line;

  // 3D Sweet-Spot Impact Shockwave Ring
  private impactRing: THREE.Mesh;
  private impactState = { active: false, time: 0, maxScale: 1 };
  // Smash contact flash (additive sprite) and the optional hit-effects master switch
  private smashFlash!: THREE.Sprite;
  private smashFlashTime = -1;
  private hitEffectsEnabled = true;
  private shuttleTrailSmash = false;

  // Dynamic Net vertices for real-time ripple physics
  private netMesh!: THREE.Mesh;
  private netBasePositions!: Float32Array;
  private netRipple = { active: false, x: 0, y: 1.4, intensity: 0, time: 0 };

  // Hawk-Eye 3D visual markers
  private hawkEyeGroup = new THREE.Group();
  private hawkEyeRing!: THREE.Mesh;
  private hawkEyeBeam!: THREE.Mesh;

  // Footwork training 3D target beacon
  private footworkTargetGroup = new THREE.Group();
  private footworkRingMesh!: THREE.Mesh;
  private footworkPulseTime = 0;

  // Courtside props groups for visual end-swap on set breaks / Set 3 interval
  private umpireGroup = new THREE.Group();
  private caddyGroup = new THREE.Group();

  // Dynamic arena theme references (switched live with zero extra draw calls)
  public currentTheme: ArenaThemeId = 'shuttle_lab_arena';
  private hemiLight!: THREE.HemisphereLight;
  private keyLight!: THREE.DirectionalLight;
  private fillLight!: THREE.DirectionalLight;
  private spot1!: THREE.SpotLight;
  private spot2!: THREE.SpotLight;
  private courtMatMaterial!: THREE.MeshStandardMaterial;
  private wallLowerMat!: THREE.MeshStandardMaterial;
  private wallUpperMat!: THREE.MeshStandardMaterial;
  private skylightMat!: THREE.MeshBasicMaterial;
  private caddyAccentMat!: THREE.MeshStandardMaterial;
  private sbCanvas!: HTMLCanvasElement;
  private sbTexture!: THREE.CanvasTexture;

  // Instanced stadium crowd state (gentle sway in updateEffects)
  private spectatorTorsoMesh: THREE.InstancedMesh | null = null;
  private spectatorHeadMesh: THREE.InstancedMesh | null = null;
  private spectatorData: Array<{
    x: number;
    y: number;
    z: number;
    rotY: number;
    phase: number;
    freq: number;
  }> = [];
  private spectatorTime = 0;
  private totalSpectatorCount = 0;
  private activeSpectatorCount = 0;
  private spectatorSwayEnabled = true;
  private lightingMode: ArenaLightingMode = 'evening';
  /** Match-start "lights up" sequence: null when idle, else elapsed seconds. */
  private lightsUpElapsed: number | null = null;
  private readonly lightsUpDuration = 1.7;
  /** While true the hall stays dimmed (match intro cards on screen) until playLightsUp(). */
  private lightsHeldDown = false;
  // Crowd reactions: lean-in during long rallies, stand & wave on a home point, slump on a lost point
  private spectatorArmsMesh: THREE.InstancedMesh | null = null;
  private crowdTension = 0;
  private crowdTensionTarget = 0;
  private crowdReaction: { kind: 'cheer' | 'groan'; intensity: number; startTime: number } | null = null;
  private readonly crowdReactionDuration = 2.4;
  private currentPixelRatioCap = 2.0;
  private readonly specDummy = new THREE.Object3D();

  constructor(canvas: HTMLCanvasElement) {
    this.renderer = new THREE.WebGLRenderer({
      canvas,
      antialias: true,
      powerPreference: 'high-performance',
    });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.setSize(window.innerWidth, window.innerHeight);
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 0.98;

    // Theatrical indoor sports hall: bright focused court pool, subdued stands
    this.scene.background = new THREE.Color(0x101826);
    this.scene.fog = new THREE.FogExp2(0x101826, 0.011);

    const pmrem = new THREE.PMREMGenerator(this.renderer);
    this.scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    this.scene.environmentIntensity = 0.42;
    pmrem.dispose();
    this.loadHallEnvironment();

    this.buildLighting();
    this.buildCourtFloor();
    this.buildNet();
    this.buildStadiumSurroundings();

    // Shuttlecock & aids
    this.buildShuttlecock();
    this.shuttleShadow = this.buildShuttleShadow();
    this.heightDropLine = this.buildHeightDropLine();
    this.landingRing = this.buildLandingRing();
    this.timingShrinkRing = this.buildTimingShrinkRing();
    this.aimMarker = this.buildAimMarker();
    this.trajectoryLine = this.buildTrajectoryLine();
    this.impactRing = this.buildImpactRing();
    this.smashFlash = this.buildSmashFlash();
    this.buildHawkEyeMarkers();
    this.buildFootworkTarget();
  }

  private static readonly ARENA_TEX = './textures/arena/';

  /** Real indoor-court HDRI (Poly Haven "Squash Court", CC0) for reflections and skin/fabric lighting. */
  private loadHallEnvironment(): void {
    if (typeof document === 'undefined') return;
    new RGBELoader().load(
      ArenaScene.ARENA_TEX + 'hall_env.hdr',
      (hdr) => {
        hdr.mapping = THREE.EquirectangularReflectionMapping;
        const pmrem = new THREE.PMREMGenerator(this.renderer);
        const env = pmrem.fromEquirectangular(hdr).texture;
        pmrem.dispose();
        hdr.dispose();
        const old = this.scene.environment;
        this.scene.environment = env;
        this.scene.environmentIntensity = 0.55;
        old?.dispose();
      },
      undefined,
      () => {
        /* keep the procedural room environment */
      },
    );
  }

  private loadArenaTexture(file: string, srgb: boolean, repeatX = 1, repeatY = 1): THREE.Texture {
    const tex = new THREE.TextureLoader().load(ArenaScene.ARENA_TEX + file);
    tex.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    tex.repeat.set(repeatX, repeatY);
    tex.anisotropy = 8;
    return tex;
  }

  private buildLighting(): void {
    // Lower ambient fill keeps stands & arena walls subdued so eye locks onto court
    const hemi = new THREE.HemisphereLight(0xdbeafe, 0x1e293b, 0.50);
    this.hemiLight = hemi;
    this.scene.add(hemi);

    // Overhead court key directional light: balanced intensity so white jerseys never blow out
    const keyLight = new THREE.DirectionalLight(0xfffdf5, 1.38);
    this.keyLight = keyLight;
    keyLight.position.set(5.2, 14.5, 6.2);
    keyLight.castShadow = true;
    keyLight.shadow.mapSize.set(2048, 2048);
    keyLight.shadow.camera.near = 2;
    keyLight.shadow.camera.far = 30;
    keyLight.shadow.camera.left = -7.5;
    keyLight.shadow.camera.right = 7.5;
    keyLight.shadow.camera.top = 9.0;
    keyLight.shadow.camera.bottom = -9.0;
    keyLight.shadow.bias = -0.0005;
    this.scene.add(keyLight);

    const fillLight = new THREE.DirectionalLight(0xcbd5e1, 0.46);
    this.fillLight = fillLight;
    fillLight.position.set(-7.5, 10.5, -6.5);
    this.scene.add(fillLight);

    // Tightly focused overhead court pool spotlights (bright playing surface, rapid falloff toward stands)
    const spot1 = new THREE.SpotLight(0xfffef8, 34, 22, Math.PI * 0.21, 0.58, 1.35);
    this.spot1 = spot1;
    spot1.position.set(0, 11.8, 3.0);
    spot1.target.position.set(0, 0, 2.7);
    this.scene.add(spot1, spot1.target);

    const spot2 = new THREE.SpotLight(0xfffef8, 34, 22, Math.PI * 0.21, 0.58, 1.35);
    this.spot2 = spot2;
    spot2.position.set(0, 11.8, -3.0);
    spot2.target.position.set(0, 0, -2.7);
    this.scene.add(spot2, spot2.target);
  }

  private createHardwoodTexture(): THREE.CanvasTexture {
    const canvas = document.createElement('canvas');
    canvas.width = 512;
    canvas.height = 512;
    const ctx = canvas.getContext('2d')!;

    ctx.fillStyle = '#a87243';
    ctx.fillRect(0, 0, 512, 512);

    const plankW = 32;
    const plankH = 128;
    const tones = ['#b57d4a', '#a97141', '#bd8654', '#9e6739', '#b17948'];
    for (let x = 0; x < 512; x += plankW) {
      const stagger = ((x / plankW) % 2) * 64;
      for (let y = -64; y < 512; y += plankH) {
        const tone = tones[Math.floor(Math.random() * tones.length)];
        ctx.fillStyle = tone;
        ctx.fillRect(x, y, plankW - 1, plankH - 1);

        // Subtle maple grain streaks
        ctx.fillStyle = 'rgba(70, 38, 12, 0.08)';
        for (let g = 0; g < 6; g++) {
          const gx = x + 3 + Math.random() * (plankW - 8);
          ctx.fillRect(gx, y + 4, 1.5, plankH - 8);
        }
        // Plank joint line
        ctx.fillStyle = 'rgba(55, 28, 10, 0.28)';
        ctx.fillRect(x, y + stagger, plankW, 1.5);
      }
      ctx.fillStyle = 'rgba(55, 28, 10, 0.22)';
      ctx.fillRect(x, 0, 1.5, 512);
    }

    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    tex.repeat.set(9, 11);
    tex.anisotropy = 8;
    return tex;
  }

  private buildCourtFloor(): void {
    // Varnished sports-hall maple (Poly Haven "Laminate Floor 02", CC0) around the court mat.
    // Each texture tile covers ~2 m of floor.
    const floorMat = new THREE.MeshStandardMaterial({ roughness: 0.62, metalness: 0.0, envMapIntensity: 0.9 });
    if (typeof document !== 'undefined') {
      floorMat.map = this.loadArenaTexture('hall_floor_diff.webp', true, 18, 22);
      floorMat.normalMap = this.loadArenaTexture('hall_floor_nor.webp', false, 18, 22);
      floorMat.normalScale.set(0.6, 0.6);
      floorMat.roughnessMap = this.loadArenaTexture('hall_floor_rough.webp', false, 18, 22);
    } else {
      floorMat.map = this.createHardwoodTexture();
    }
    const outerFloor = new THREE.Mesh(new THREE.PlaneGeometry(36, 44), floorMat);
    outerFloor.rotation.x = -Math.PI / 2;
    outerFloor.position.y = -0.004;
    outerFloor.receiveShadow = true;
    this.scene.add(outerFloor);

    // Rolled PVC court mat (9.2m x 16.6m) with a fine pebbled grain, laid 4 mm proud of the wood.
    const matW = 9.2;
    const matL = 16.6;
    const tex = this.createCourtTexture(matW, matL);
    const matGeo = new THREE.PlaneGeometry(matW, matL);
    const matMat = new THREE.MeshStandardMaterial({
      map: tex,
      roughness: 0.6,
      metalness: 0.0,
      envMapIntensity: 0.7,
    });
    if (typeof document !== 'undefined') {
      matMat.normalMap = this.loadArenaTexture('court_mat_nor.webp', false, matW / 0.32, matL / 0.32);
      matMat.normalScale.set(0.32, 0.32);
    }
    this.courtMatMaterial = matMat;
    const courtMat = new THREE.Mesh(matGeo, matMat);
    courtMat.rotation.x = -Math.PI / 2;
    courtMat.position.y = 0;
    courtMat.receiveShadow = true;
    this.scene.add(courtMat);
    // visible mat edge (thickness) where it meets the wood
    const edge = new THREE.Mesh(
      new THREE.BoxGeometry(matW + 0.01, 0.0045, matL + 0.01),
      new THREE.MeshStandardMaterial({ color: 0x0d1b2a, roughness: 0.7 })
    );
    edge.position.y = -0.0024;
    edge.receiveShadow = true;
    this.scene.add(edge);
  }

  private createCourtTexture(
    matW: number,
    matL: number,
    courtColor = '#1b7a58',
    surroundColor = '#152d47'
  ): THREE.CanvasTexture {
    const canvas = document.createElement('canvas');
    canvas.width = 1024;
    canvas.height = 1848;
    const ctx = canvas.getContext('2d')!;

    // Deep slate-blue mat surround
    ctx.fillStyle = surroundColor;
    ctx.fillRect(0, 0, canvas.width, canvas.height);

    const pxPerMeterX = canvas.width / matW;
    const pxPerMeterZ = canvas.height / matL;
    const cx = canvas.width / 2;
    const cz = canvas.height / 2;

    const toPxX = (x: number) => cx + x * pxPerMeterX;
    const toPxZ = (z: number) => cz + z * pxPerMeterZ;

    // Inner PVC surface
    const padX = toPxX(-COURT.DOUBLES_HALF_WIDTH) - 8;
    const padZ = toPxZ(-COURT.HALF_LENGTH) - 8;
    const innerW = COURT.DOUBLES_WIDTH * pxPerMeterX + 16;
    const innerL = COURT.LENGTH * pxPerMeterZ + 16;
    ctx.fillStyle = courtColor;
    ctx.fillRect(padX, padZ, innerW, innerL);

    // Subtle PVC rubber micro-grain noise
    ctx.fillStyle = 'rgba(255,255,255,0.018)';
    for (let i = 0; i < 6500; i++) {
      const rx = Math.random() * canvas.width;
      const rz = Math.random() * canvas.height;
      ctx.fillRect(rx, rz, 2, 2);
    }

    // Crisp 40mm regulation court lines
    ctx.strokeStyle = '#f8fafc';
    ctx.lineWidth = Math.max(3, COURT.LINE_WIDTH * pxPerMeterX);

    const drawLine = (x1: number, z1: number, x2: number, z2: number) => {
      ctx.beginPath();
      ctx.moveTo(toPxX(x1), toPxZ(z1));
      ctx.lineTo(toPxX(x2), toPxZ(z2));
      ctx.stroke();
    };

    // Doubles outer boundary
    drawLine(-COURT.DOUBLES_HALF_WIDTH, -COURT.HALF_LENGTH, COURT.DOUBLES_HALF_WIDTH, -COURT.HALF_LENGTH);
    drawLine(-COURT.DOUBLES_HALF_WIDTH, COURT.HALF_LENGTH, COURT.DOUBLES_HALF_WIDTH, COURT.HALF_LENGTH);
    drawLine(-COURT.DOUBLES_HALF_WIDTH, -COURT.HALF_LENGTH, -COURT.DOUBLES_HALF_WIDTH, COURT.HALF_LENGTH);
    drawLine(COURT.DOUBLES_HALF_WIDTH, -COURT.HALF_LENGTH, COURT.DOUBLES_HALF_WIDTH, COURT.HALF_LENGTH);

    // Singles sidelines
    drawLine(-COURT.SINGLES_HALF_WIDTH, -COURT.HALF_LENGTH, -COURT.SINGLES_HALF_WIDTH, COURT.HALF_LENGTH);
    drawLine(COURT.SINGLES_HALF_WIDTH, -COURT.HALF_LENGTH, COURT.SINGLES_HALF_WIDTH, COURT.HALF_LENGTH);

    // Short service lines
    drawLine(-COURT.DOUBLES_HALF_WIDTH, -COURT.SHORT_SERVICE_LINE, COURT.DOUBLES_HALF_WIDTH, -COURT.SHORT_SERVICE_LINE);
    drawLine(-COURT.DOUBLES_HALF_WIDTH, COURT.SHORT_SERVICE_LINE, COURT.DOUBLES_HALF_WIDTH, COURT.SHORT_SERVICE_LINE);

    // Doubles long service lines
    drawLine(-COURT.DOUBLES_HALF_WIDTH, -COURT.DOUBLES_LONG_SERVICE_LINE, COURT.DOUBLES_HALF_WIDTH, -COURT.DOUBLES_LONG_SERVICE_LINE);
    drawLine(-COURT.DOUBLES_HALF_WIDTH, COURT.DOUBLES_LONG_SERVICE_LINE, COURT.DOUBLES_HALF_WIDTH, COURT.DOUBLES_LONG_SERVICE_LINE);

    // Center lines (from short service line to baseline)
    drawLine(0, -COURT.SHORT_SERVICE_LINE, 0, -COURT.HALF_LENGTH);
    drawLine(0, COURT.SHORT_SERVICE_LINE, 0, COURT.HALF_LENGTH);

    // Mat roll seams (rolls run the full length) and play wear: scuffed footwork zones + sole marks
    ctx.save();
    ctx.strokeStyle = 'rgba(0, 0, 0, 0.16)';
    ctx.lineWidth = 2;
    for (const sx of [-2.75, -0.92, 0.92, 2.75]) {
      ctx.beginPath();
      ctx.moveTo(toPxX(sx), 0);
      ctx.lineTo(toPxX(sx), canvas.height);
      ctx.stroke();
    }
    let wr = 9127;
    const wrand = () => {
      wr = (wr * 1103515245 + 12345) >>> 0;
      return wr / 4294967296;
    };
    const scuff = (x: number, z: number, rx: number, rz: number, a: number) => {
      const g = ctx.createRadialGradient(toPxX(x), toPxZ(z), 0, toPxX(x), toPxZ(z), Math.max(rx * pxPerMeterX, rz * pxPerMeterZ));
      g.addColorStop(0, `rgba(255, 255, 255, ${a})`);
      g.addColorStop(1, 'rgba(255, 255, 255, 0)');
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.ellipse(toPxX(x), toPxZ(z), rx * pxPerMeterX, rz * pxPerMeterZ, 0, 0, Math.PI * 2);
      ctx.fill();
    };
    for (const zs of [-1, 1]) {
      scuff(0, zs * 3.4, 1.5, 1.2, 0.05); // base position
      scuff(0, zs * 2.2, 1.1, 0.6, 0.045); // serve / net rush
      scuff(-2.2, zs * 5.6, 0.9, 0.9, 0.04); // rear corners
      scuff(2.2, zs * 5.6, 0.9, 0.9, 0.04);
      for (let i = 0; i < 70; i++) {
        const x = (wrand() - 0.5) * 5.2;
        const z = zs * (1.4 + wrand() * 5.0);
        const len = (4 + wrand() * 14) * (pxPerMeterX / 110);
        ctx.strokeStyle = `rgba(20, 24, 28, ${0.05 + wrand() * 0.07})`;
        ctx.lineWidth = 1 + wrand() * 2;
        const a = wrand() * Math.PI;
        ctx.beginPath();
        ctx.moveTo(toPxX(x), toPxZ(z));
        ctx.lineTo(toPxX(x) + Math.cos(a) * len, toPxZ(z) + Math.sin(a) * len);
        ctx.stroke();
      }
    }
    ctx.restore();

    // Subtle court center watermark text
    ctx.save();
    ctx.fillStyle = 'rgba(255, 255, 255, 0.14)';
    ctx.font = '700 28px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('SHUTTLE LAB', cx, toPxZ(-7.45));
    ctx.fillText('SHUTTLE LAB PRO', cx, toPxZ(7.65));
    ctx.restore();

    const texture = new THREE.CanvasTexture(canvas);
    texture.anisotropy = 8;
    texture.colorSpace = THREE.SRGBColorSpace;
    return texture;
  }

  private buildNet(): void {
    // Posts at x = +-3.05
    const postMat = new THREE.MeshStandardMaterial({ color: 0x334155, metalness: 0.7, roughness: 0.3 });
    const baseMat = new THREE.MeshStandardMaterial({ color: 0x1e293b, metalness: 0.5, roughness: 0.4 });

    for (const sign of [-1, 1]) {
      const post = new THREE.Mesh(
        new THREE.CylinderGeometry(0.024, 0.024, COURT.NET_POST_HEIGHT, 12),
        postMat
      );
      post.position.set(sign * COURT.NET_POST_X, COURT.NET_POST_HEIGHT / 2, 0);
      post.castShadow = true;
      this.scene.add(post);

      const weight = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.12, 0.28), baseMat);
      weight.position.set(sign * (COURT.NET_POST_X + 0.14), 0.06, 0);
      weight.castShadow = true;
      this.scene.add(weight);
    }

    // Net mesh texture (criss-cross nylon cord)
    const netCanvas = document.createElement('canvas');
    netCanvas.width = 128;
    netCanvas.height = 128;
    const nctx = netCanvas.getContext('2d')!;
    nctx.clearRect(0, 0, 128, 128);
    // Dark twisted-nylon cords on a ~19 mm square mesh with small knots at every crossing
    nctx.strokeStyle = 'rgba(28, 24, 22, 0.95)';
    nctx.lineWidth = 3.2;
    for (let i = 0; i <= 128; i += 16) {
      nctx.beginPath();
      nctx.moveTo(i, 0);
      nctx.lineTo(i, 128);
      nctx.stroke();
      nctx.beginPath();
      nctx.moveTo(0, i);
      nctx.lineTo(128, i);
      nctx.stroke();
    }
    nctx.fillStyle = 'rgba(20, 17, 15, 1)';
    for (let x = 0; x <= 128; x += 16) {
      for (let y = 0; y <= 128; y += 16) {
        nctx.beginPath();
        nctx.arc(x, y, 2.6, 0, Math.PI * 2);
        nctx.fill();
      }
    }
    const netTex = new THREE.CanvasTexture(netCanvas);
    netTex.wrapS = THREE.RepeatWrapping;
    netTex.wrapT = THREE.RepeatWrapping;
    netTex.repeat.set(40, 5);
    netTex.anisotropy = 8;

    const netHeightSpan = COURT.NET_POST_HEIGHT - COURT.NET_BOTTOM_HEIGHT;
    const netGeo = new THREE.PlaneGeometry(COURT.DOUBLES_WIDTH, netHeightSpan, 48, 10);

    // Curve top edge subtly to match regulation sag (1.55m at posts -> 1.524m at center)
    const posAttr = netGeo.attributes.position as THREE.BufferAttribute;
    for (let i = 0; i < posAttr.count; i++) {
      const vx = posAttr.getX(i);
      const vy = posAttr.getY(i);
      const normY = (vy + netHeightSpan / 2) / netHeightSpan; // 0 at bottom, 1 at top
      const targetTop = netHeightAt(vx);
      const worldY = COURT.NET_BOTTOM_HEIGHT + normY * (targetTop - COURT.NET_BOTTOM_HEIGHT);
      posAttr.setY(i, worldY);
    }
    netGeo.computeVertexNormals();
    this.netBasePositions = new Float32Array(posAttr.array as Float32Array);

    // Blended (not alpha-tested) so the mesh reads as a dark translucent band at distance, like on TV
    const netMat = new THREE.MeshStandardMaterial({
      map: netTex,
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      color: 0xffffff,
      roughness: 0.9,
    });

    this.netMesh = new THREE.Mesh(netGeo, netMat);
    this.netMesh.castShadow = true;
    this.scene.add(this.netMesh);

    // Crisp white 75mm top tape ribbon
    const tapePoints: THREE.Vector3[] = [];
    for (let i = 0; i <= 32; i++) {
      const x = -COURT.NET_POST_X + (i / 32) * COURT.DOUBLES_WIDTH;
      tapePoints.push(new THREE.Vector3(x, netHeightAt(x) - 0.018, 0));
    }
    const tapeCurve = new THREE.CatmullRomCurve3(tapePoints);
    const tapeGeo = new THREE.TubeGeometry(tapeCurve, 32, 0.022, 6, false);
    const tapeMat = new THREE.MeshStandardMaterial({ color: 0xf8fafc, roughness: 0.5 });
    const tapeMesh = new THREE.Mesh(tapeGeo, tapeMat);
    tapeMesh.castShadow = true;
    this.scene.add(tapeMesh);
  }

  private buildStadiumSurroundings(): void {
    // Court-side sponsor A-boards around outer perimeter
    const boardMat = new THREE.MeshStandardMaterial({ color: 0x102036, roughness: 0.6 });
    const trimMat = new THREE.MeshStandardMaterial({ color: 0x10b981, emissive: 0x064e3b, emissiveIntensity: 0.35 });

    const sideConfigs: Array<[number, number, number, number, number]> = [
      [0, 0.38, -9.2, 11.4, 0],
      [0, 0.38, 9.2, 11.4, Math.PI],
      [-5.6, 0.38, 0, 17.6, Math.PI / 2],
      [5.6, 0.38, 0, 17.6, -Math.PI / 2],
    ];
    for (const [x, y, z, len, rotY] of sideConfigs) {
      const board = new THREE.Mesh(new THREE.BoxGeometry(len, 0.76, 0.14), boardMat);
      board.position.set(x, y, z);
      board.rotation.y = rotY;
      this.scene.add(board);

      const stripe = new THREE.Mesh(new THREE.BoxGeometry(len, 0.06, 0.16), trimMat);
      stripe.position.set(x, 0.72, z);
      stripe.rotation.y = rotY;
      this.scene.add(stripe);
    }

    const normalizeGeo = (g: THREE.BufferGeometry): THREE.BufferGeometry => {
      if (g.attributes.tangent) g.deleteAttribute('tangent');
      return g.index ? g.toNonIndexed() : g;
    };
    const pushGeom = (
      bucket: THREE.BufferGeometry[],
      geo: THREE.BufferGeometry,
      px: number,
      py: number,
      pz: number,
      rx = 0,
      ry = 0,
      rz = 0
    ) => {
      const q = new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz));
      geo.applyMatrix4(new THREE.Matrix4().compose(new THREE.Vector3(px, py, pz), q, new THREE.Vector3(1, 1, 1)));
      bucket.push(normalizeGeo(geo));
    };
    const pushStrut = (
      bucket: THREE.BufferGeometry[],
      ax: number,
      ay: number,
      az: number,
      bx: number,
      by: number,
      bz: number,
      rBottom: number,
      rTop: number,
      segs = 7
    ) => {
      const a = new THREE.Vector3(ax, ay, az);
      const b = new THREE.Vector3(bx, by, bz);
      const dir = b.clone().sub(a);
      const len = dir.length();
      if (len < 1e-4) return;
      const mid = a.clone().add(b).multiplyScalar(0.5);
      const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.normalize());
      const geo = new THREE.CylinderGeometry(rTop, rBottom, len, segs, 1);
      geo.applyMatrix4(new THREE.Matrix4().compose(mid, q, new THREE.Vector3(1, 1, 1)));
      bucket.push(normalizeGeo(geo));
    };

    // Realistic low-poly tournament Umpire High-Chair on -X sideline (facing +X net)
    const umpireGroup = this.umpireGroup;
    umpireGroup.position.set(-4.15, 0, 0);
    const frameMat = new THREE.MeshStandardMaterial({ color: 0x64748b, metalness: 0.55, roughness: 0.36 });
    const seatMat = new THREE.MeshStandardMaterial({ color: 0x1e40af, roughness: 0.58 });
    const darkRubberMat = new THREE.MeshStandardMaterial({ color: 0x0f172a, roughness: 0.78 });
    const sheetMat = new THREE.MeshStandardMaterial({ color: 0xf1f5f9, roughness: 0.65 });

    const uFrameParts: THREE.BufferGeometry[] = [];
    const uSeatParts: THREE.BufferGeometry[] = [];
    const uDarkParts: THREE.BufferGeometry[] = [];
    const uSheetParts: THREE.BufferGeometry[] = [];

    for (const sz of [-1, 1]) {
      const zBot = sz * 0.27;
      const zTop = sz * 0.23;
      // Front & rear A-frame legs
      pushStrut(uFrameParts, 0.27, 0.02, zBot, 0.17, 1.54, zTop, 0.024, 0.020);
      pushStrut(uFrameParts, -0.48, 0.02, zBot, -0.22, 1.54, zTop, 0.024, 0.020);
      // Lower & mid side brace bars
      pushStrut(uFrameParts, 0.24, 0.42, sz * 0.26, -0.41, 0.42, sz * 0.26, 0.015, 0.015, 6);
      pushStrut(uFrameParts, 0.21, 0.96, sz * 0.24, -0.32, 0.96, sz * 0.24, 0.015, 0.015, 6);
      // Upper side safety rail + seat support rail
      pushStrut(uFrameParts, 0.17, 1.54, zTop, -0.22, 1.54, zTop, 0.016, 0.016, 6);
      pushStrut(uFrameParts, -0.22, 1.54, zTop, -0.22, 1.98, zTop, 0.016, 0.016, 6);
      pushStrut(uFrameParts, 0.16, 1.78, zTop, -0.22, 1.78, zTop, 0.015, 0.015, 6);
      pushStrut(uFrameParts, 0.16, 1.54, zTop, 0.16, 1.78, zTop, 0.015, 0.015, 6);
      // Rubber floor feet
      pushGeom(uDarkParts, new THREE.CylinderGeometry(0.032, 0.036, 0.04, 8), 0.27, 0.02, zBot);
      pushGeom(uDarkParts, new THREE.CylinderGeometry(0.032, 0.036, 0.04, 8), -0.48, 0.02, zBot);
    }
    // Cross-braces & 4 climbing ladder steps on rear -X rail
    pushStrut(uFrameParts, 0.24, 0.42, -0.25, 0.24, 0.42, 0.25, 0.015, 0.015, 6);
    pushStrut(uFrameParts, 0.17, 1.52, -0.23, 0.17, 1.52, 0.23, 0.016, 0.016, 6);
    for (let step = 0; step < 4; step++) {
      const t = 0.22 + step * 0.22;
      const sx = THREE.MathUtils.lerp(-0.48, -0.22, t);
      const sy = THREE.MathUtils.lerp(0.02, 1.54, t);
      pushStrut(uFrameParts, sx, sy, -0.25, sx, sy, 0.25, 0.014, 0.014, 6);
      pushGeom(uDarkParts, new THREE.BoxGeometry(0.11, 0.026, 0.48), sx + 0.02, sy + 0.012, 0);
    }
    // Front desk arm & small scoreboard shelf
    pushStrut(uFrameParts, 0.17, 1.54, 0, 0.29, 1.77, 0, 0.014, 0.014, 6);
    pushGeom(uDarkParts, new THREE.BoxGeometry(0.22, 0.024, 0.34), 0.31, 1.79, 0, 0, 0, -0.18);
    pushGeom(uSheetParts, new THREE.BoxGeometry(0.16, 0.008, 0.22), 0.31, 1.805, 0, 0, 0, -0.18);
    // Tiny gooseneck mic near umpire desk
    pushStrut(uDarkParts, 0.28, 1.80, 0.14, 0.20, 1.98, 0.10, 0.006, 0.006, 5);

    // Molded seat cushion + front rounded roll + ergonomic backrest + armrests
    pushGeom(uSeatParts, new THREE.BoxGeometry(0.38, 0.075, 0.44), -0.01, 1.575, 0);
    pushGeom(uSeatParts, new THREE.CylinderGeometry(0.038, 0.038, 0.44, 8), 0.18, 1.575, 0, Math.PI / 2, 0, 0);
    pushGeom(uSeatParts, new THREE.BoxGeometry(0.075, 0.42, 0.42), -0.21, 1.82, 0, 0, 0, 0.10);
    pushGeom(uSeatParts, new THREE.BoxGeometry(0.30, 0.038, 0.055), -0.02, 1.795, 0.23);
    pushGeom(uSeatParts, new THREE.BoxGeometry(0.30, 0.038, 0.055), -0.02, 1.795, -0.23);

    const uFrameMesh = new THREE.Mesh(mergeGeometries(uFrameParts, false), frameMat);
    uFrameMesh.castShadow = true;
    const uSeatMesh = new THREE.Mesh(mergeGeometries(uSeatParts, false), seatMat);
    uSeatMesh.castShadow = true;
    const uDarkMesh = new THREE.Mesh(mergeGeometries(uDarkParts, false), darkRubberMat);
    const uSheetMesh = new THREE.Mesh(mergeGeometries(uSheetParts, false), sheetMat);
    umpireGroup.add(uFrameMesh, uSeatMesh, uDarkMesh, uSheetMesh);
    this.scene.add(umpireGroup);

    // Low-poly Courtside Caddy Stations, Bottles, Towels & Shuttle Tubes on +X sideline
    const caddyFrameMat = new THREE.MeshStandardMaterial({ color: 0x111827, roughness: 0.68 });
    const caddyAccentMat = new THREE.MeshStandardMaterial({ color: 0x10b981, roughness: 0.48 });
    this.caddyAccentMat = caddyAccentMat;
    const tubeBodyMat = new THREE.MeshStandardMaterial({ color: 0xe2e8f0, roughness: 0.44 });
    const bottleMat = new THREE.MeshStandardMaterial({ color: 0x0ea5e9, roughness: 0.32, metalness: 0.1 });
    const towelMat = new THREE.MeshStandardMaterial({ color: 0xcbd5e1, roughness: 0.9 });

    const cDarkParts: THREE.BufferGeometry[] = [];
    const cAccentParts: THREE.BufferGeometry[] = [];
    const cTubeParts: THREE.BufferGeometry[] = [];
    const cBottleParts: THREE.BufferGeometry[] = [];
    const cTowelParts: THREE.BufferGeometry[] = [];

    for (const zBox of [-2.4, 2.4]) {
      const cx = 4.15;
      // Open caddy tray base + 4 legs + side rails + racket bag leaning outside
      pushGeom(cDarkParts, new THREE.BoxGeometry(0.42, 0.04, 0.72), cx, 0.18, zBox);
      pushGeom(cDarkParts, new THREE.BoxGeometry(0.42, 0.04, 0.72), cx, 0.03, zBox);
      for (const lx of [-0.18, 0.18]) {
        for (const lz of [-0.33, 0.33]) {
          pushGeom(cDarkParts, new THREE.BoxGeometry(0.04, 0.32, 0.04), cx + lx, 0.16, zBox + lz);
        }
      }
      // Tray rim & emerald top accent bar
      pushGeom(cDarkParts, new THREE.BoxGeometry(0.03, 0.11, 0.72), cx - 0.195, 0.255, zBox);
      pushGeom(cDarkParts, new THREE.BoxGeometry(0.03, 0.11, 0.72), cx + 0.195, 0.255, zBox);
      pushGeom(cDarkParts, new THREE.BoxGeometry(0.42, 0.11, 0.03), cx, 0.255, zBox - 0.345);
      pushGeom(cDarkParts, new THREE.BoxGeometry(0.42, 0.11, 0.03), cx, 0.255, zBox + 0.345);
      pushGeom(cAccentParts, new THREE.BoxGeometry(0.036, 0.026, 0.74), cx - 0.195, 0.315, zBox);
      pushGeom(cAccentParts, new THREE.BoxGeometry(0.036, 0.026, 0.74), cx + 0.195, 0.315, zBox);

      // Leaning thermo tournament racket bag beside caddy (+X side)
      pushGeom(cDarkParts, new THREE.BoxGeometry(0.14, 0.30, 0.68), cx + 0.29, 0.16, zBox, 0, 0, 0.16);
      pushGeom(cAccentParts, new THREE.BoxGeometry(0.03, 0.18, 0.56), cx + 0.35, 0.18, zBox, 0, 0, 0.16);

      // Banded shuttlecock tube standing upright in caddy
      pushGeom(cTubeParts, new THREE.CylinderGeometry(0.034, 0.034, 0.36, 10), cx - 0.05, 0.38, zBox - 0.20);
      pushGeom(cDarkParts, new THREE.CylinderGeometry(0.036, 0.036, 0.03, 10), cx - 0.05, 0.57, zBox - 0.20);
      pushGeom(cAccentParts, new THREE.CylinderGeometry(0.035, 0.035, 0.06, 10), cx - 0.05, 0.44, zBox - 0.20);

      // Insulated sports water bottle (body + tapered shoulder + nozzle cap)
      pushGeom(cBottleParts, new THREE.CylinderGeometry(0.036, 0.035, 0.18, 10), cx + 0.06, 0.29, zBox - 0.02);
      pushGeom(cDarkParts, new THREE.CylinderGeometry(0.022, 0.035, 0.04, 10), cx + 0.06, 0.40, zBox - 0.02);
      pushGeom(cDarkParts, new THREE.CylinderGeometry(0.011, 0.013, 0.025, 8), cx + 0.06, 0.43, zBox - 0.02);

      // Folded courtside towel inside tray
      pushGeom(cTowelParts, new THREE.BoxGeometry(0.24, 0.055, 0.22), cx - 0.02, 0.23, zBox + 0.18);
      pushGeom(cTowelParts, new THREE.BoxGeometry(0.22, 0.04, 0.09), cx - 0.02, 0.275, zBox + 0.14);
    }

    const cDarkMesh = new THREE.Mesh(mergeGeometries(cDarkParts, false), caddyFrameMat);
    cDarkMesh.castShadow = true;
    const cAccentMesh = new THREE.Mesh(mergeGeometries(cAccentParts, false), caddyAccentMat);
    const cTubeMesh = new THREE.Mesh(mergeGeometries(cTubeParts, false), tubeBodyMat);
    const cBottleMesh = new THREE.Mesh(mergeGeometries(cBottleParts, false), bottleMat);
    const cTowelMesh = new THREE.Mesh(mergeGeometries(cTowelParts, false), towelMat);
    this.caddyGroup.add(cDarkMesh, cAccentMesh, cTubeMesh, cBottleMesh, cTowelMesh);
    this.scene.add(this.caddyGroup);

    // Overhead stadium truss & glowing LED light bars
    const trussMat = new THREE.MeshStandardMaterial({ color: 0x1e293b, metalness: 0.6, roughness: 0.4 });
    const ledMat = new THREE.MeshBasicMaterial({ color: 0xf8fafc });
    for (const zOff of [-4.5, 0, 4.5]) {
      const rig = new THREE.Mesh(new THREE.BoxGeometry(10, 0.25, 0.35), trussMat);
      rig.position.set(0, 11.5, zOff);
      this.scene.add(rig);

      for (const xOff of [-3.2, 0, 3.2]) {
        const panel = new THREE.Mesh(new THREE.PlaneGeometry(1.8, 0.5), ledMat);
        panel.rotation.x = Math.PI / 2;
        panel.position.set(xOff, 11.35, zOff);
        this.scene.add(panel);
      }
    }

    // Subdued indoor gymnasium perimeter walls & dimmed clerestory bands so high shuttles pop
    const wallLowerMat = new THREE.MeshStandardMaterial({ color: 0x162233, roughness: 0.84 });
    const wallUpperMat = new THREE.MeshStandardMaterial({ color: 0x1c2b40, roughness: 0.86 });
    const skylightMat = new THREE.MeshBasicMaterial({ color: 0x425772 });
    this.wallLowerMat = wallLowerMat;
    this.wallUpperMat = wallUpperMat;
    this.skylightMat = skylightMat;

    // Back & side architectural arena walls (clean & bright like Pure Badminton)
    const backWall = new THREE.Mesh(new THREE.BoxGeometry(34, 10, 0.4), wallLowerMat);
    backWall.position.set(0, 5, -16.5);
    this.scene.add(backWall);

    const backSkylight = new THREE.Mesh(new THREE.PlaneGeometry(28, 1.4), skylightMat);
    backSkylight.position.set(0, 8.6, -16.25);
    this.scene.add(backSkylight);

    // Crisp illuminated tournament scoreboard wall behind AI court
    const sbCanvas = document.createElement('canvas');
    sbCanvas.width = 512;
    sbCanvas.height = 128;
    this.sbCanvas = sbCanvas;
    const sbTex = new THREE.CanvasTexture(sbCanvas);
    sbTex.colorSpace = THREE.SRGBColorSpace;
    this.sbTexture = sbTex;
    this.paintScoreboardBanner(ARENA_THEMES.shuttle_lab_arena);
    const sbSign = new THREE.Mesh(
      new THREE.PlaneGeometry(6.8, 1.7),
      new THREE.MeshBasicMaterial({ map: sbTex })
    );
    sbSign.position.set(0, 4.9, -16.2);
    this.scene.add(sbSign);

    for (const s of [-1, 1]) {
      const sideWall = new THREE.Mesh(new THREE.BoxGeometry(0.4, 10, 38), wallUpperMat);
      sideWall.position.set(s * 14.5, 5, 0);
      this.scene.add(sideWall);

      const sideSkylight = new THREE.Mesh(new THREE.PlaneGeometry(32, 1.1), skylightMat);
      sideSkylight.rotation.y = -s * Math.PI / 2;
      sideSkylight.position.set(s * 14.25, 8.5, 0);
      this.scene.add(sideSkylight);
    }

    // Tiered indoor spectator seating (muted slate steps + InstancedMesh seats & crowd)
    const standMat = new THREE.MeshStandardMaterial({ color: 0x162233, roughness: 0.88 });
    const seatTransforms: Array<{ x: number; y: number; z: number; rotY: number }> = [];

    for (let tier = 0; tier < 3; tier++) {
      const y = 0.75 + tier * 0.78;
      const stepTopY = y + 0.37;
      const zDist = 11.4 + tier * 1.35;
      const backStand = new THREE.Mesh(new THREE.BoxGeometry(22, 0.74, 1.25), standMat);
      backStand.position.set(0, y, -zDist);
      this.scene.add(backStand);

      for (let x = -9.6; x <= 9.61; x += 0.74) {
        seatTransforms.push({ x, y: stepTopY, z: -zDist + 0.14, rotY: 0 });
      }

      for (const s of [-1, 1]) {
        const xStand = s * (8.4 + tier * 1.35);
        const sideStand = new THREE.Mesh(new THREE.BoxGeometry(1.25, 0.74, 24), standMat);
        sideStand.position.set(xStand, y, 0);
        this.scene.add(sideStand);

        const facingRot = s < 0 ? Math.PI / 2 : -Math.PI / 2;
        for (let z = -9.4; z <= 9.41; z += 0.78) {
          seatTransforms.push({
            x: xStand - s * 0.14,
            y: stepTopY,
            z,
            rotY: facingRot,
          });
        }
      }
    }

    // Seat pans & backs via InstancedMesh (+2 draw calls)
    const seatCount = seatTransforms.length;
    const seatPanGeo = new THREE.BoxGeometry(0.46, 0.06, 0.42);
    const seatBackGeo = new THREE.BoxGeometry(0.44, 0.40, 0.06);
    const seatPanMat = new THREE.MeshStandardMaterial({ color: 0x1e2d42, roughness: 0.78 });
    const seatBackMat = new THREE.MeshStandardMaterial({ color: 0x263954, roughness: 0.74 });
    const seatPanInst = new THREE.InstancedMesh(seatPanGeo, seatPanMat, seatCount);
    const seatBackInst = new THREE.InstancedMesh(seatBackGeo, seatBackMat, seatCount);
    seatPanInst.castShadow = false;
    seatPanInst.receiveShadow = false;
    seatBackInst.castShadow = false;
    seatBackInst.receiveShadow = false;

    const dummy = new THREE.Object3D();
    const specList: Array<{ x: number; y: number; z: number; rotY: number; phase: number; freq: number }> = [];
    // Deterministic pseudo-random helper so crowd distribution stays consistent
    let rng = 133742;
    const nextRand = () => {
      rng = (rng * 1664525 + 1013904223) >>> 0;
      return rng / 4294967296;
    };

    for (let i = 0; i < seatCount; i++) {
      const s = seatTransforms[i];
      const cosR = Math.cos(s.rotY);
      const sinR = Math.sin(s.rotY);

      dummy.position.set(s.x + sinR * 0.05, s.y + 0.04, s.z + cosR * 0.05);
      dummy.rotation.set(0, s.rotY, 0);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      seatPanInst.setMatrixAt(i, dummy.matrix);

      dummy.position.set(s.x - sinR * 0.16, s.y + 0.24, s.z - cosR * 0.16);
      dummy.rotation.set(0, s.rotY, 0);
      dummy.updateMatrix();
      seatBackInst.setMatrixAt(i, dummy.matrix);

      if (nextRand() < 0.64) {
        specList.push({
          x: s.x + sinR * 0.01,
          y: s.y,
          z: s.z + cosR * 0.01,
          rotY: s.rotY + (nextRand() - 0.5) * 0.18,
          phase: nextRand() * Math.PI * 2,
          freq: 1.15 + nextRand() * 0.85,
        });
      }
    }
    seatPanInst.instanceMatrix.needsUpdate = true;
    seatBackInst.instanceMatrix.needsUpdate = true;
    this.scene.add(seatPanInst, seatBackInst);

    // Simplified low-poly cartoon spectators via InstancedMesh (+2 draw calls)
    if (specList.length > 0) {
      this.spectatorData = specList;
      const torsoGeo = new THREE.CylinderGeometry(0.135, 0.165, 0.42, 8, 1);
      const headGeo = new THREE.SphereGeometry(0.11, 8, 6);
      const torsoMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.86 });
      const headMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.82 });

      const torsoInst = new THREE.InstancedMesh(torsoGeo, torsoMat, specList.length);
      const headInst = new THREE.InstancedMesh(headGeo, headMat, specList.length);
      torsoInst.castShadow = false;
      torsoInst.receiveShadow = false;
      headInst.castShadow = false;
      headInst.receiveShadow = false;

      const mutedShirtPalette = [
        0x314357, // muted slate navy
        0x3b4958, // cool charcoal
        0x2e4c56, // subdued deep teal
        0x4a4354, // muted plum slate
        0x475049, // sage charcoal
        0x52463d, // warm umber
        0x374c63, // faded denim
      ];
      const mutedHeadPalette = [0x8a6d5b, 0x6f5749, 0x997c69, 0x474f5c, 0x374151];
      const color = new THREE.Color();

      for (let i = 0; i < specList.length; i++) {
        const sp = specList[i];
        color.setHex(mutedShirtPalette[Math.floor(nextRand() * mutedShirtPalette.length)]);
        torsoInst.setColorAt(i, color);
        color.setHex(mutedHeadPalette[Math.floor(nextRand() * mutedHeadPalette.length)]);
        headInst.setColorAt(i, color);

        dummy.position.set(sp.x, sp.y + 0.28, sp.z);
        dummy.rotation.set(0, sp.rotY, 0);
        dummy.scale.set(1, 1, 1);
        dummy.updateMatrix();
        torsoInst.setMatrixAt(i, dummy.matrix);

        dummy.position.set(sp.x, sp.y + 0.58, sp.z);
        dummy.rotation.set(0, sp.rotY, 0);
        dummy.updateMatrix();
        headInst.setMatrixAt(i, dummy.matrix);
      }
      torsoInst.instanceMatrix.needsUpdate = true;
      headInst.instanceMatrix.needsUpdate = true;
      if (torsoInst.instanceColor) torsoInst.instanceColor.needsUpdate = true;
      if (headInst.instanceColor) headInst.instanceColor.needsUpdate = true;

      // Raised-arms "V" (two thin forearms) shown only while a fan is cheering: +1 draw call
      const armL = new THREE.CylinderGeometry(0.028, 0.032, 0.34, 6, 1);
      armL.translate(0, 0.17, 0);
      armL.rotateZ(0.42);
      armL.translate(-0.12, 0, 0);
      const armR = new THREE.CylinderGeometry(0.028, 0.032, 0.34, 6, 1);
      armR.translate(0, 0.17, 0);
      armR.rotateZ(-0.42);
      armR.translate(0.12, 0, 0);
      const armsGeo = mergeGeometries([armL, armR], false);
      armL.dispose();
      armR.dispose();
      const armsInst = new THREE.InstancedMesh(armsGeo, torsoMat, specList.length);
      armsInst.castShadow = false;
      armsInst.receiveShadow = false;
      const zero = new THREE.Matrix4().makeScale(0, 0, 0);
      for (let i = 0; i < specList.length; i++) {
        armsInst.setMatrixAt(i, zero);
        torsoInst.getColorAt(i, color);
        armsInst.setColorAt(i, color);
      }
      armsInst.instanceMatrix.needsUpdate = true;
      if (armsInst.instanceColor) armsInst.instanceColor.needsUpdate = true;
      this.spectatorArmsMesh = armsInst;
      this.scene.add(armsInst);

      this.spectatorTorsoMesh = torsoInst;
      this.spectatorHeadMesh = headInst;
      this.totalSpectatorCount = specList.length;
      this.activeSpectatorCount = specList.length;
      this.scene.add(torsoInst, headInst);
    }
  }

  private buildShuttlecock(): void {
    // Nose points along +Z locally inside shuttleSpinGroup, then shuttleGroup orients +Z to noseDir
    const corkMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.42 });
    const bandMat = new THREE.MeshStandardMaterial({ color: 0xdc2626, roughness: 0.48 });
    const goldMat = new THREE.MeshStandardMaterial({ color: 0xfacc15, roughness: 0.35 });
    const featherMat = new THREE.MeshStandardMaterial({
      color: 0xf8fafc,
      roughness: 0.55,
      side: THREE.DoubleSide,
    });
    const threadMat = new THREE.MeshBasicMaterial({ color: 0xe2e8f0 });

    // Cork hemisphere + cylinder + red/gold tournament tape band
    const corkDome = new THREE.Mesh(new THREE.SphereGeometry(0.0145, 16, 12), corkMat);
    corkDome.position.z = 0.012;
    const corkBand = new THREE.Mesh(new THREE.CylinderGeometry(0.015, 0.015, 0.008, 16), bandMat);
    corkBand.rotation.x = Math.PI / 2;
    corkBand.position.z = 0.003;
    const goldBand = new THREE.Mesh(new THREE.CylinderGeometry(0.0152, 0.0152, 0.003, 16), goldMat);
    goldBand.rotation.x = Math.PI / 2;
    goldBand.position.z = -0.002;
    this.shuttleSpinGroup.add(corkDome, corkBand, goldBand);

    // 16 individual overlapping goose-feather vanes flaring backward (-Z)
    const featherCount = 16;
    const vaneGeo = new THREE.PlaneGeometry(0.012, 0.062);
    for (let i = 0; i < featherCount; i++) {
      const angle = (i / featherCount) * Math.PI * 2;
      const vanePivot = new THREE.Group();
      vanePivot.rotation.z = angle;

      const vaneTilt = new THREE.Group();
      vaneTilt.position.set(0.014, 0, -0.005);
      vaneTilt.rotation.y = THREE.MathUtils.degToRad(-21); // Flare outward toward rear skirt

      const vane = new THREE.Mesh(vaneGeo, featherMat);
      vane.rotation.x = Math.PI / 2;
      vane.rotation.y = Math.PI / 2 + 0.16; // Slight natural feather overlap twist
      vane.position.z = -0.031;
      vaneTilt.add(vane);
      vanePivot.add(vaneTilt);
      this.shuttleSpinGroup.add(vanePivot);
    }

    // Two crisp binding thread rings around feather shafts
    for (const [zPos, radius] of [
      [-0.016, 0.0185],
      [-0.028, 0.023],
    ]) {
      const ring = new THREE.Mesh(new THREE.TorusGeometry(radius, 0.0012, 6, 20), threadMat);
      ring.position.z = zPos;
      this.shuttleSpinGroup.add(ring);
    }

    // Visual readability scale (~1.95x real size so shuttle is unmissable on phones/tablets)
    this.shuttleSpinGroup.scale.setScalar(1.95);
    this.shuttleGroup.add(this.shuttleSpinGroup);

    // Subtle see-through silhouette marker so player body never hides the shuttle
    const xrayBeacon = new THREE.Mesh(
      new THREE.SphereGeometry(0.036, 10, 8),
      new THREE.MeshBasicMaterial({
        color: 0xfef08a,
        transparent: true,
        opacity: 0.14,
        depthTest: false,
        depthWrite: false,
      })
    );
    xrayBeacon.renderOrder = 9;
    this.shuttleGroup.add(xrayBeacon);

    // Compact radial rim glow halo around shuttle (clear contrast without washing out hand/racket)
    const haloCanvas = document.createElement('canvas');
    haloCanvas.width = 64;
    haloCanvas.height = 64;
    const hctx = haloCanvas.getContext('2d')!;
    const grad = hctx.createRadialGradient(32, 32, 3, 32, 32, 30);
    grad.addColorStop(0, 'rgba(255, 250, 224, 0.44)');
    grad.addColorStop(0.38, 'rgba(253, 224, 71, 0.22)');
    grad.addColorStop(0.75, 'rgba(250, 204, 21, 0.05)');
    grad.addColorStop(1, 'rgba(250, 204, 21, 0)');
    hctx.fillStyle = grad;
    hctx.fillRect(0, 0, 64, 64);
    const haloTex = new THREE.CanvasTexture(haloCanvas);
    this.shuttleHalo = new THREE.Sprite(
      new THREE.SpriteMaterial({
        map: haloTex,
        transparent: true,
        opacity: 0.52,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
      })
    );
    this.shuttleHalo.scale.set(0.20, 0.20, 1);
    this.shuttleGroup.add(this.shuttleHalo);
    this.scene.add(this.shuttleGroup);

    // Short luminous aerodynamic flight trail behind shuttle
    const trailGeo = new THREE.BufferGeometry();
    trailGeo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(14 * 3), 3));
    const trailMat = new THREE.LineBasicMaterial({
      color: 0xfef08a,
      transparent: true,
      opacity: 0.72,
    });
    this.shuttleTrailLine = new THREE.Line(trailGeo, trailMat);
    this.shuttleTrailLine.frustumCulled = false;
    this.shuttleTrailLine.visible = false;
    this.scene.add(this.shuttleTrailLine);
  }

  private buildHeightDropLine(): THREE.Line {
    const geo = new THREE.BufferGeometry().setFromPoints([
      new THREE.Vector3(0, 0, 0),
      new THREE.Vector3(0, 1, 0),
    ]);
    const mat = new THREE.LineBasicMaterial({
      color: 0xf8fafc,
      transparent: true,
      opacity: 0.22,
    });
    const line = new THREE.Line(geo, mat);
    line.visible = false;
    this.scene.add(line);
    return line;
  }

  private buildImpactRing(): THREE.Mesh {
    const geo = new THREE.RingGeometry(0.08, 0.14, 28);
    const mat = new THREE.MeshBasicMaterial({
      color: 0xfef08a,
      transparent: true,
      opacity: 0,
      side: THREE.DoubleSide,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    const ring = new THREE.Mesh(geo, mat);
    ring.visible = false;
    this.scene.add(ring);
    return ring;
  }

  private buildShuttleShadow(): THREE.Mesh {
    const geo = new THREE.CircleGeometry(0.09, 16);
    geo.rotateX(-Math.PI / 2);
    const mat = new THREE.MeshBasicMaterial({
      color: 0x040a14,
      transparent: true,
      opacity: 0.48,
      depthWrite: false,
    });
    const mesh = new THREE.Mesh(geo, mat);
    mesh.position.y = 0.005;
    this.scene.add(mesh);
    return mesh;
  }

  private buildLandingRing(): THREE.Mesh {
    const geo = new THREE.RingGeometry(0.20, 0.27, 32);
    geo.rotateX(-Math.PI / 2);
    const mat = new THREE.MeshBasicMaterial({
      color: 0x38bdf8,
      transparent: true,
      opacity: 0.75,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    const mesh = new THREE.Mesh(geo, mat);
    mesh.position.y = 0.007;
    mesh.visible = false;
    this.scene.add(mesh);
    return mesh;
  }

  private buildTimingShrinkRing(): THREE.Mesh {
    const geo = new THREE.RingGeometry(0.22, 0.28, 36);
    geo.rotateX(-Math.PI / 2);
    const mat = new THREE.MeshBasicMaterial({
      color: 0xfacc15,
      transparent: true,
      opacity: 0.9,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    const mesh = new THREE.Mesh(geo, mat);
    mesh.position.y = 0.009;
    mesh.visible = false;
    this.scene.add(mesh);
    return mesh;
  }

  private buildAimMarker(): THREE.Group {
    const group = new THREE.Group();
    const ringGeo = new THREE.RingGeometry(0.16, 0.22, 28);
    ringGeo.rotateX(-Math.PI / 2);
    const mat = new THREE.MeshBasicMaterial({
      color: 0xfacc15,
      transparent: true,
      opacity: 0.72,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    const ring = new THREE.Mesh(ringGeo, mat);
    const bar1 = new THREE.Mesh(new THREE.PlaneGeometry(0.32, 0.025), mat);
    bar1.rotation.x = -Math.PI / 2;
    const bar2 = new THREE.Mesh(new THREE.PlaneGeometry(0.025, 0.32), mat);
    bar2.rotation.x = -Math.PI / 2;
    group.add(ring, bar1, bar2);
    group.position.y = 0.009;
    group.visible = false;
    this.scene.add(group);
    return group;
  }

  private buildTrajectoryLine(): THREE.Line {
    const geo = new THREE.BufferGeometry();
    const mat = new THREE.LineBasicMaterial({
      color: 0x38bdf8,
      transparent: true,
      opacity: 0.28,
    });
    const line = new THREE.Line(geo, mat);
    line.visible = false;
    this.scene.add(line);
    return line;
  }

  private buildHawkEyeMarkers(): void {
    const ringGeo = new THREE.RingGeometry(0.03, 0.075, 28);
    ringGeo.rotateX(-Math.PI / 2);
    const ringMat = new THREE.MeshBasicMaterial({
      color: 0x22c55e,
      side: THREE.DoubleSide,
      transparent: true,
      opacity: 0.9,
    });
    this.hawkEyeRing = new THREE.Mesh(ringGeo, ringMat);
    this.hawkEyeRing.position.y = 0.01;

    const beamGeo = new THREE.CylinderGeometry(0.015, 0.024, 1.4, 14);
    const beamMat = new THREE.MeshBasicMaterial({
      color: 0x22c55e,
      transparent: true,
      opacity: 0.45,
    });
    this.hawkEyeBeam = new THREE.Mesh(beamGeo, beamMat);
    this.hawkEyeBeam.position.y = 0.7;

    this.hawkEyeGroup.add(this.hawkEyeRing, this.hawkEyeBeam);
    this.hawkEyeGroup.visible = false;
    this.scene.add(this.hawkEyeGroup);
  }

  /** Stands lean in as a rally grows (0..1). */
  public setCrowdTension(t: number): void {
    this.crowdTensionTarget = Math.max(0, Math.min(1, t));
  }

  /** Fans stand & wave (cheer) or slump (groan) after a point; intensity 0..1. */
  public triggerCrowdReaction(kind: 'cheer' | 'groan', intensity: number): void {
    this.crowdReaction = {
      kind,
      intensity: Math.max(0, Math.min(1, intensity)),
      startTime: this.spectatorTime,
    };
  }

  public getCrowdReactionState(): { kind: 'cheer' | 'groan'; intensity: number } | null {
    return this.crowdReaction ? { kind: this.crowdReaction.kind, intensity: this.crowdReaction.intensity } : null;
  }

  public triggerNetRipple(x: number, y: number, intensity: number): void {
    this.netRipple = { active: true, x, y, intensity: Math.max(0.25, intensity), time: 0 };
  }

  public updateNetRipple(dt: number): void {
    if (!this.netRipple.active) return;
    this.netRipple.time += dt;
    const t = this.netRipple.time;
    const decay = Math.exp(-5.5 * t);
    if (decay < 0.02) {
      this.netRipple.active = false;
      const posAttr = this.netMesh.geometry.attributes.position as THREE.BufferAttribute;
      (posAttr.array as Float32Array).set(this.netBasePositions);
      posAttr.needsUpdate = true;
      return;
    }

    const posAttr = this.netMesh.geometry.attributes.position as THREE.BufferAttribute;
    const arr = posAttr.array as Float32Array;
    for (let i = 0; i < posAttr.count; i++) {
      const bx = this.netBasePositions[i * 3];
      const by = this.netBasePositions[i * 3 + 1];
      const dist = Math.hypot(bx - this.netRipple.x, by - this.netRipple.y);
      const wave = Math.sin(t * 28 - dist * 4.5) * Math.exp(-dist * 1.4) * decay * this.netRipple.intensity * 0.14;
      arr[i * 3 + 2] = wave;
    }
    posAttr.needsUpdate = true;
  }

  private buildSmashFlash(): THREE.Sprite {
    const c = document.createElement('canvas');
    c.width = 128;
    c.height = 128;
    const g = c.getContext('2d')!;
    const grad = g.createRadialGradient(64, 64, 2, 64, 64, 62);
    grad.addColorStop(0, 'rgba(255,255,255,1)');
    grad.addColorStop(0.25, 'rgba(255,244,200,0.85)');
    grad.addColorStop(0.6, 'rgba(255,190,80,0.25)');
    grad.addColorStop(1, 'rgba(255,160,40,0)');
    g.fillStyle = grad;
    g.fillRect(0, 0, 128, 128);
    const tex = new THREE.CanvasTexture(c);
    const mat = new THREE.SpriteMaterial({
      map: tex,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    const sprite = new THREE.Sprite(mat);
    sprite.visible = false;
    sprite.renderOrder = 5;
    this.scene.add(sprite);
    return sprite;
  }

  /** Master switch for racket-contact flashes, rings and the shuttle flight streak. */
  public setHitEffectsEnabled(on: boolean): void {
    this.hitEffectsEnabled = on;
    if (!on) {
      this.impactState.active = false;
      this.impactRing.visible = false;
      this.smashFlash.visible = false;
      this.smashFlashTime = -1;
      this.resetShuttleTrail();
    }
  }

  public isShuttleTrailSmash(): boolean {
    return this.shuttleTrailSmash;
  }

  public getHitEffectsEnabled(): boolean {
    return this.hitEffectsEnabled;
  }

  /** Smashes leave a hotter, more opaque streak behind the shuttle for that flight. */
  public setShuttleTrailSmash(isSmash: boolean): void {
    this.shuttleTrailSmash = isSmash;
    const mat = this.shuttleTrailLine.material as THREE.LineBasicMaterial;
    mat.color.setHex(isSmash ? 0xfb923c : 0xfef08a);
    mat.opacity = isSmash ? 0.95 : 0.72;
  }

  public triggerImpactBurst(pos: THREE.Vector3, isSmash: boolean, lookAtCam: THREE.Camera): void {
    if (!this.hitEffectsEnabled) return;
    if (isSmash) {
      this.smashFlash.position.copy(pos);
      this.smashFlash.scale.setScalar(0.1);
      this.smashFlash.visible = true;
      this.smashFlashTime = 0;
    }
    this.impactState = { active: true, time: 0, maxScale: isSmash ? 3.2 : 1.9 };
    this.impactRing.position.copy(pos);
    this.impactRing.lookAt(lookAtCam.position);
    this.impactRing.scale.setScalar(0.5);
    this.impactRing.visible = true;
    (this.impactRing.material as THREE.MeshBasicMaterial).color.setHex(
      isSmash ? 0xfacc15 : 0x60a5fa
    );
  }

  public updateEffects(dt: number): void {
    if (this.lightsUpElapsed !== null && !this.lightsHeldDown) {
      this.lightsUpElapsed += dt;
      if (this.lightsUpElapsed >= this.lightsUpDuration) this.lightsUpElapsed = null;
      this.applyLightsUpFactor();
    }
    if (
      this.spectatorSwayEnabled &&
      this.spectatorTorsoMesh &&
      this.spectatorHeadMesh &&
      this.activeSpectatorCount > 0
    ) {
      this.spectatorTime += dt;
      const d = this.specDummy;
      const count = Math.min(this.activeSpectatorCount, this.spectatorData.length);
      // Ease rally tension toward its target so the lean-in builds and releases smoothly
      this.crowdTension += (this.crowdTensionTarget - this.crowdTension) * Math.min(1, dt * 1.6);
      const tension = this.crowdTension;
      const react = this.crowdReaction;
      const reactAge = react ? this.spectatorTime - react.startTime : 0;
      if (react && reactAge > this.crowdReactionDuration + 0.6) this.crowdReaction = null;
      const arms = this.spectatorArmsMesh;
      let armsDirty = false;
      for (let i = 0; i < count; i++) {
        const sp = this.spectatorData[i];
        const wave = Math.sin(this.spectatorTime * sp.freq + sp.phase);
        let bob = Math.abs(wave) * 0.014;
        const swayZ = wave * 0.045;
        let nodX = Math.cos(this.spectatorTime * sp.freq * 0.8 + sp.phase) * 0.025;
        // Lean toward the court (local -X tilt reads as leaning forward for every stand side)
        nodX -= tension * 0.12;
        let lift = 0;
        let headDrop = 0;
        let armAmt = 0;
        if (react) {
          // Each fan joins with a small delay; more fans join for bigger moments
          const seed = (Math.sin(i * 12.9898) * 43758.5453) % 1;
          const pick = seed < 0 ? seed + 1 : seed;
          const joins = pick < 0.3 + react.intensity * 0.65;
          if (joins) {
            const local = reactAge - pick * 0.35;
            const dur = this.crowdReactionDuration * (0.75 + pick * 0.25);
            if (local > 0 && local < dur) {
              const u = local / dur;
              const env = Math.min(1, u / 0.12) * Math.min(1, (1 - u) / 0.3);
              if (react.kind === 'cheer') {
                lift = 0.2 * env;
                bob += Math.abs(Math.sin(local * 9.5 + sp.phase)) * 0.06 * env * react.intensity;
                armAmt = env;
              } else {
                nodX += 0.16 * env; // slump back in the seat
                headDrop = 0.32 * env;
              }
            }
          }
        }

        d.position.set(sp.x, sp.y + 0.28 + bob + lift, sp.z);
        d.rotation.set(nodX, sp.rotY, swayZ);
        d.scale.set(1, 1, 1);
        d.updateMatrix();
        this.spectatorTorsoMesh.setMatrixAt(i, d.matrix);

        d.position.set(sp.x, sp.y + 0.58 + bob * 1.35 + lift, sp.z);
        d.rotation.set(nodX * 1.3 + headDrop, sp.rotY, swayZ * 1.15);
        d.updateMatrix();
        this.spectatorHeadMesh.setMatrixAt(i, d.matrix);

        if (arms && (armAmt > 0.001 || react)) {
          const waveZ = Math.sin(this.spectatorTime * 8 + sp.phase) * 0.28 * armAmt;
          d.position.set(sp.x, sp.y + 0.44 + bob + lift, sp.z);
          d.rotation.set(nodX, sp.rotY, waveZ);
          const sc = armAmt > 0.001 ? 0.35 + armAmt * 0.65 : 0;
          d.scale.set(sc, sc, sc);
          d.updateMatrix();
          arms.setMatrixAt(i, d.matrix);
          armsDirty = true;
        }
      }
      if (arms && armsDirty) arms.instanceMatrix.needsUpdate = true;
      this.spectatorTorsoMesh.instanceMatrix.needsUpdate = true;
      this.spectatorHeadMesh.instanceMatrix.needsUpdate = true;
    }

    if (this.footworkTargetGroup.visible) {
      this.footworkPulseTime += dt;
      const pulse = 1.0 + Math.sin(this.footworkPulseTime * 6.5) * 0.14;
      this.footworkRingMesh.scale.set(pulse, pulse, 1);
    }

    if (this.smashFlashTime >= 0) {
      this.smashFlashTime += dt;
      const u = this.smashFlashTime / 0.2;
      if (u >= 1) {
        this.smashFlash.visible = false;
        this.smashFlashTime = -1;
      } else {
        // Snap open fast, fade out quickly
        const grow = Math.min(1, u / 0.25);
        this.smashFlash.scale.setScalar(0.15 + grow * 0.75);
        (this.smashFlash.material as THREE.SpriteMaterial).opacity = (1 - u) * (1 - u);
      }
    }

    if (!this.impactState.active) return;
    this.impactState.time += dt;
    const norm = this.impactState.time / 0.22;
    if (norm >= 1) {
      this.impactState.active = false;
      this.impactRing.visible = false;
      return;
    }
    const scale = THREE.MathUtils.lerp(0.5, this.impactState.maxScale, norm);
    this.impactRing.scale.setScalar(scale);
    (this.impactRing.material as THREE.MeshBasicMaterial).opacity = (1 - norm) * 0.8;
  }

  public resetShuttleTrail(): void {
    this.shuttleTrailHistory.length = 0;
    this.shuttleTrailLine.visible = false;
  }

  public updateShuttleVisual(
    pos: THREE.Vector3,
    noseDir: THREE.Vector3,
    spinAngle: number,
    visible: boolean,
    showHeightLine = false,
    isServingHold = false,
    shuttleSpeed = 0
  ): void {
    this.shuttleGroup.visible = visible;
    this.shuttleShadow.visible = visible;
    this.heightDropLine.visible = visible && showHeightLine && pos.y > 0.15;
    if (!visible) {
      this.shuttleTrailLine.visible = false;
      return;
    }

    this.shuttleGroup.position.copy(pos);
    const targetQuat = new THREE.Quaternion().setFromUnitVectors(
      new THREE.Vector3(0, 0, 1),
      noseDir.clone().normalize()
    );
    this.shuttleGroup.quaternion.copy(targetQuat);
    this.shuttleSpinGroup.rotation.z = spinAngle;

    // Subtle pulse when waiting to serve so player spots shuttle without washing out hand/racket
    const haloScale = isServingHold
      ? 0.25 + Math.sin(performance.now() * 0.008) * 0.032
      : 0.19;
    this.shuttleHalo.scale.set(haloScale, haloScale, 1);
    const haloMat = this.shuttleHalo.material as THREE.SpriteMaterial;
    haloMat.opacity = isServingHold ? 0.68 : shuttleSpeed > 18 ? 0.58 : 0.46;

    // Short luminous aerodynamic trail behind fast flying shuttle
    if (this.hitEffectsEnabled && shuttleSpeed > 5.0 && !isServingHold) {
      this.shuttleTrailHistory.unshift(pos.clone());
      if (this.shuttleTrailHistory.length > 14) {
        this.shuttleTrailHistory.pop();
      }
      if (this.shuttleTrailHistory.length >= 2) {
        const attr = this.shuttleTrailLine.geometry.attributes.position as THREE.BufferAttribute;
        for (let i = 0; i < 14; i++) {
          const p = this.shuttleTrailHistory[Math.min(i, this.shuttleTrailHistory.length - 1)];
          attr.setXYZ(i, p.x, p.y, p.z);
        }
        attr.needsUpdate = true;
        this.shuttleTrailLine.visible = true;
      }
    } else if (this.shuttleTrailHistory.length > 0) {
      this.resetShuttleTrail();
    }

    this.shuttleShadow.position.set(pos.x, 0.005, pos.z);
    const heightScale = THREE.MathUtils.clamp(1.1 - pos.y * 0.12, 0.35, 1.0);
    this.shuttleShadow.scale.setScalar(heightScale);
    (this.shuttleShadow.material as THREE.MeshBasicMaterial).opacity = 0.45 * heightScale;

    if (this.heightDropLine.visible) {
      const attr = this.heightDropLine.geometry.attributes.position as THREE.BufferAttribute;
      attr.setXYZ(0, pos.x, 0.01, pos.z);
      attr.setXYZ(1, pos.x, pos.y, pos.z);
      attr.needsUpdate = true;
    }
  }

  public setLandingAid(
    visible: boolean,
    x: number,
    z: number,
    isOnPlayerSide: boolean,
    points?: THREE.Vector3[],
    timeToImpact: number | null = null
  ): void {
    this.landingRing.visible = visible;
    if (visible) {
      this.landingRing.position.set(x, 0.007, z);
      const pulse = 1 + Math.sin(performance.now() * 0.01) * 0.06;
      this.landingRing.scale.setScalar(pulse);
      (this.landingRing.material as THREE.MeshBasicMaterial).color.setHex(
        isOnPlayerSide ? 0x38bdf8 : 0x34d399
      );
    }

    // Diegetic shrinking sweet-spot timing circle directly on the landing spot!
    // Synced directly with ±60ms (PERFECT = green) and ±140ms (GOOD = yellow) timing thresholds.
    if (visible && isOnPlayerSide && timeToImpact !== null && timeToImpact <= 0.95 && timeToImpact >= -0.35) {
      this.timingShrinkRing.visible = true;
      this.timingShrinkRing.position.set(x, 0.009, z);
      const scale =
        timeToImpact >= 0
          ? 1.0 + THREE.MathUtils.clamp(timeToImpact / 0.85, 0, 1) * 2.8
          : Math.max(0.76, 1.0 + timeToImpact * 0.85);
      this.timingShrinkRing.scale.setScalar(scale);

      const absDelta = Math.abs(timeToImpact);
      const mat = this.timingShrinkRing.material as THREE.MeshBasicMaterial;
      if (absDelta <= 0.060) {
        // ±60ms PERFECT sweet-spot emerald flash
        mat.color.setHex(0x22c55e);
        mat.opacity = 0.96;
      } else if (absDelta <= 0.140) {
        // ±140ms GOOD yellow zone
        mat.color.setHex(0xfacc15);
        mat.opacity = 0.88;
      } else if (timeToImpact > 0.140) {
        mat.color.setHex(0x38bdf8);
        mat.opacity = 0.68;
      } else {
        // Past optimal (-140ms LATE)
        mat.color.setHex(0xef4444);
        mat.opacity = 0.84;
      }
    } else {
      this.timingShrinkRing.visible = false;
    }

    if (visible && points && points.length > 2) {
      this.trajectoryLine.geometry.setFromPoints(points);
      this.trajectoryLine.visible = true;
    } else {
      this.trajectoryLine.visible = false;
    }
  }

  public setAimMarker(visible: boolean, x: number, z: number): void {
    this.aimMarker.visible = visible;
    if (visible) {
      this.aimMarker.position.set(x, 0.008, z);
    }
  }

  public showHawkEyeMarker(visible: boolean, x = 0, z = 0, isIn = true): void {
    this.hawkEyeGroup.visible = visible;
    if (visible) {
      this.hawkEyeGroup.position.set(x, 0, z);
      const color = isIn ? 0x22c55e : 0xef4444;
      (this.hawkEyeRing.material as THREE.MeshBasicMaterial).color.setHex(color);
      (this.hawkEyeBeam.material as THREE.MeshBasicMaterial).color.setHex(color);
    }
  }

  private paintScoreboardBanner(spec: ArenaThemeSpec): void {
    const sbCtx = this.sbCanvas.getContext('2d')!;
    sbCtx.fillStyle = '#0f1d32';
    sbCtx.fillRect(0, 0, 512, 128);
    sbCtx.strokeStyle = spec.accentCss;
    sbCtx.lineWidth = 4;
    sbCtx.strokeRect(4, 4, 504, 120);
    sbCtx.fillStyle = '#f8fafc';
    sbCtx.font = '800 32px system-ui, sans-serif';
    sbCtx.textAlign = 'center';
    sbCtx.fillText(spec.tournamentName.toUpperCase(), 256, 56);
    sbCtx.fillStyle = spec.accentCss;
    sbCtx.font = '700 20px system-ui, sans-serif';
    sbCtx.fillText(spec.venueLabel.toUpperCase(), 256, 94);
    this.sbTexture.needsUpdate = true;
  }

  public setArenaTheme(id: ArenaThemeId): void {
    const spec = ARENA_THEMES[id] ?? ARENA_THEMES.shuttle_lab_arena;
    this.currentTheme = spec.id;
    (this.scene.background as THREE.Color).setHex(spec.bgColor);
    if (this.scene.fog instanceof THREE.FogExp2) {
      this.scene.fog.color.setHex(spec.bgColor);
    }
    this.hemiLight.color.setHex(spec.hemiSky);
    this.hemiLight.groundColor.setHex(spec.hemiGround);
    this.keyLight.color.setHex(spec.keyColor);
    this.fillLight.color.setHex(spec.hemiSky);
    this.spot1.color.setHex(spec.spotColor);
    this.spot2.color.setHex(spec.spotColor);
    this.wallLowerMat.color.setHex(spec.wallLower);
    this.wallUpperMat.color.setHex(spec.wallUpper);
    this.skylightMat.color.setHex(spec.skylight);
    this.caddyAccentMat.color.setHex(spec.accentColor);
    this.paintScoreboardBanner(spec);

    const oldMap = this.courtMatMaterial.map;
    this.courtMatMaterial.map = this.createCourtTexture(9.2, 16.6, spec.courtColor, spec.surroundColor);
    this.courtMatMaterial.needsUpdate = true;
    oldMap?.dispose();
    this.applyLighting();
  }

  public setLightingMode(mode: ArenaLightingMode): void {
    this.lightingMode = mode === 'day' ? 'day' : 'evening';
    this.applyLighting();
  }

  public getLightingMode(): ArenaLightingMode {
    return this.lightingMode;
  }

  /** Re-applies intensities and daylight-tinted surfaces for the current theme + mode. */
  private applyLighting(): void {
    const spec = ARENA_THEMES[this.currentTheme] ?? ARENA_THEMES.shuttle_lab_arena;
    const lv = LIGHTING_LEVELS[this.lightingMode];
    const lift = (hex: number, amt: number) => {
      const c = new THREE.Color(hex);
      const sky = new THREE.Color(0xdbe7f3);
      return c.lerp(sky, amt);
    };
    const bg = lift(spec.bgColor, lv.daylightLift * 0.55);
    (this.scene.background as THREE.Color).copy(bg);
    if (this.scene.fog instanceof THREE.FogExp2) {
      this.scene.fog.color.copy(bg);
      this.scene.fog.density = lv.fogDensity;
    }
    this.wallUpperMat.color.copy(lift(spec.wallUpper, lv.daylightLift * 0.45));
    this.wallLowerMat.color.copy(lift(spec.wallLower, lv.daylightLift * 0.2));
    this.skylightMat.color.copy(lift(spec.skylight, lv.daylightLift));
    this.hemiLight.intensity = lv.hemi;
    this.keyLight.intensity = lv.key;
    this.fillLight.intensity = lv.fill;
    this.applyLightsUpFactor();
  }

  /** Dim the hall (court banks off) and hold it there, e.g. while intro cards show. */
  public holdLightsDown(): void {
    this.lightsHeldDown = true;
    this.lightsUpElapsed = 0;
    this.applyLightsUpFactor();
  }

  /** Bring the court lights up over ~1.7 s (match start). */
  public playLightsUp(): void {
    this.lightsHeldDown = false;
    this.lightsUpElapsed = 0;
    this.applyLightsUpFactor();
  }

  /** Cancel any lights sequence and snap to full lighting (leaving a match, menus). */
  public releaseLights(): void {
    this.lightsHeldDown = false;
    this.lightsUpElapsed = null;
    this.applyLightsUpFactor();
  }

  public isLightsUpActive(): boolean {
    return this.lightsUpElapsed !== null;
  }

  private applyLightsUpFactor(): void {
    const lv = LIGHTING_LEVELS[this.lightingMode];
    if (this.lightsUpElapsed === null) {
      this.renderer.toneMappingExposure = lv.exposure;
      this.spot1.intensity = lv.spot;
      this.spot2.intensity = lv.spot;
      return;
    }
    const t = this.lightsUpElapsed / this.lightsUpDuration;
    const ease = (x: number) => {
      const c = Math.max(0, Math.min(1, x));
      return c * c * (3 - 2 * c);
    };
    // House lights fade up; the two court banks "clunk" on one after another
    this.renderer.toneMappingExposure = lv.exposure * (0.22 + 0.78 * ease(t));
    this.spot1.intensity = lv.spot * ease((t - 0.12) / 0.3);
    this.spot2.intensity = lv.spot * ease((t - 0.34) / 0.3);
  }

  private buildFootworkTarget(): void {
    const ringGeo = new THREE.RingGeometry(0.36, 0.56, 32);
    ringGeo.rotateX(-Math.PI / 2);
    const ringMat = new THREE.MeshBasicMaterial({
      color: 0xfacc15,
      side: THREE.DoubleSide,
      transparent: true,
      opacity: 0.92,
      depthWrite: false,
    });
    this.footworkRingMesh = new THREE.Mesh(ringGeo, ringMat);
    this.footworkRingMesh.position.y = 0.024;

    const diskGeo = new THREE.CircleGeometry(0.34, 24);
    diskGeo.rotateX(-Math.PI / 2);
    const diskMat = new THREE.MeshBasicMaterial({
      color: 0xfef08a,
      transparent: true,
      opacity: 0.28,
      depthWrite: false,
    });
    const disk = new THREE.Mesh(diskGeo, diskMat);
    disk.position.y = 0.02;

    const pillarGeo = new THREE.CylinderGeometry(0.18, 0.34, 1.35, 16, 1, true);
    const pillarMat = new THREE.MeshBasicMaterial({
      color: 0xfacc15,
      transparent: true,
      opacity: 0.18,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    const pillar = new THREE.Mesh(pillarGeo, pillarMat);
    pillar.position.y = 0.68;

    this.footworkTargetGroup.add(this.footworkRingMesh, disk, pillar);
    this.footworkTargetGroup.visible = false;
    this.scene.add(this.footworkTargetGroup);
  }

  public setFootworkTarget(visible: boolean, x = 0, z = 3.0): void {
    this.footworkTargetGroup.visible = visible;
    if (visible) {
      this.footworkTargetGroup.position.set(x, 0, z);
      this.footworkPulseTime = 0;
    }
  }

  public setEndsSwapped(swapped: boolean): void {
    this.umpireGroup.position.x = swapped ? 4.15 : -4.15;
    this.umpireGroup.rotation.y = swapped ? Math.PI : 0;
    this.caddyGroup.scale.x = swapped ? -1 : 1;
  }

  public applyQualityTier(tier: EffectiveQualityTier): void {
    const spec = QUALITY_PRESETS[tier];
    this.currentPixelRatioCap = spec.pixelRatioCap;
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, spec.pixelRatioCap));
    this.renderer.setSize(window.innerWidth, window.innerHeight, false);
    this.renderer.shadowMap.enabled = spec.shadowsEnabled;
    if (this.keyLight) {
      this.keyLight.castShadow = spec.shadowsEnabled;
    }
    this.spectatorSwayEnabled = spec.spectatorSway;
    const count = Math.max(1, Math.round(this.totalSpectatorCount * spec.spectatorRatio));
    this.activeSpectatorCount = this.totalSpectatorCount > 0 ? Math.min(this.totalSpectatorCount, count) : 0;
    if (this.spectatorTorsoMesh && this.spectatorHeadMesh) {
      this.spectatorTorsoMesh.count = this.activeSpectatorCount;
      this.spectatorHeadMesh.count = this.activeSpectatorCount;
      if (this.spectatorArmsMesh) this.spectatorArmsMesh.count = this.activeSpectatorCount;
    }
  }

  public resize(width: number, height: number): void {
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, this.currentPixelRatioCap));
    this.renderer.setSize(width, height);
  }

  /** Callbacks run right before every render (e.g. copying gameplay poses onto realistic bodies). */
  public readonly preRenderHooks: Array<() => void> = [];

  public render(camera: THREE.Camera): void {
    for (const hook of this.preRenderHooks) hook();
    this.renderer.render(this.scene, camera);
  }
}
