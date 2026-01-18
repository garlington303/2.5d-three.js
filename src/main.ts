// ============================================================================
// 2.5D DAGGERFALL-STYLE GAME - MAIN ENTRY POINT
// ============================================================================
// Diorama camera + billboarded sprites + HD-2D post-processing
// ============================================================================

import * as THREE from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { BokehPass } from 'three/examples/jsm/postprocessing/BokehPass.js';
import { ShaderPass } from 'three/examples/jsm/postprocessing/ShaderPass.js';
import { FXAAShader } from 'three/examples/jsm/shaders/FXAAShader.js';
import { FilmPass } from 'three/examples/jsm/postprocessing/FilmPass.js';
import { BillboardSprite } from './BillboardSprite';
import { DirectionalAnimatedSprite } from './DirectionalAnimatedSprite';
import { DioramaCamera } from './DioramaCamera';
import { Environment } from './Environment';
import { LevelEditor } from './editor';

// ============================================================================
// GAME CLASS
// ============================================================================

class Game {
  // Core Three.js
  scene: THREE.Scene;
  renderer: THREE.WebGLRenderer;
  clock: THREE.Clock;
  
  // Custom systems
  dioramaCamera: DioramaCamera;
  composer: EffectComposer;
  environment: Environment;
  bokehPass: any;
  levelEditor: LevelEditor;
  
  // Game objects
  player: DirectionalAnimatedSprite;
  enemies: BillboardSprite[] = [];
  skySphere: THREE.Mesh | null = null;
  
  // Input state
  keys: { [key: string]: boolean } = {};
  // Pointer lock for camera control
  isPointerLocked = false;
  // Sprint / dodge
  sprintMultiplier = 2.0;
  dodgeCharges = 3;
  dodgeMaxCharges = 3;
  dodgeCooldown = 2.5; // seconds per charge
  dodgeDistance = 4; // units
  privateDodgeRefillTimers: any[] = [];
  
  // Config
  playerSpeed = 5;
  // Dash state
  isDashing = false;
  dashVelocity = new THREE.Vector3();
  dashTimeLeft = 0;
  dashDuration = 0.18;
  
  // Dash particle effects
  dashParticles: THREE.Points | null = null;
  dashParticleVelocities: THREE.Vector3[] = [];
  // Enemy hit particle effects (explosion when dashed into)
  enemyHitEffects: Array<{ points: THREE.Points; velocities: THREE.Vector3[]; age: number; lifetime: number }> = [];

  // Audio
  bgMusicPrimary: THREE.Audio | null = null;
  bgMusicSecondary: THREE.Audio | null = null;
  private bgMusicIndex = 0; // 0 = primary, 1 = secondary

  // Physics
  playerVelocityY = 0;
  gravity = -25;
  jumpForce = 12;
  isGrounded = true;
  levelColliders: THREE.Mesh[] = [];
  raycaster = new THREE.Raycaster();

  constructor() {
    // Scene
    this.scene = new THREE.Scene();
    // Default fallback background/fog color
    const fallbackBg = new THREE.Color(0x252530);
    this.scene.background = fallbackBg;
    this.scene.fog = new THREE.Fog(fallbackBg.getHex(), 30, 80);

    // Try to load a clouds backdrop image and also create a distant sky-sphere.
    const texLoader = new THREE.TextureLoader();
    // Try known cloud image paths (prefer provided background file)
    texLoader.load(
      '/textures/backgrounds/Clouds-Background.jpg',
      (tex) => {
        try { (tex as any).encoding = (THREE as any).sRGBEncoding || THREE.LinearEncoding; } catch (e) { /* ignore */ }
        // Create a padded canvas (3x width) to tile horizontally and avoid visible seam edges
        try {
          const img = tex.image as HTMLImageElement | HTMLCanvasElement | any;
          if (img && img.width && img.height) {
            const w = img.width;
            const h = img.height;
            const canvas = document.createElement('canvas');
            canvas.width = w * 3;
            canvas.height = h;
            const ctx = canvas.getContext('2d')!;
            // draw three copies side-by-side so the center copy has matching neighbors
            ctx.drawImage(img, 0, 0, w, h);
            ctx.drawImage(img, w, 0, w, h);
            ctx.drawImage(img, w * 2, 0, w, h);

            const wrappedTex = new THREE.CanvasTexture(canvas);
            wrappedTex.wrapS = THREE.RepeatWrapping;
            wrappedTex.wrapT = THREE.ClampToEdgeWrapping;
            wrappedTex.repeat.set(1 / 3, 1);
            wrappedTex.offset.set(1 / 3, 0);
            try { (wrappedTex as any).encoding = (THREE as any).sRGBEncoding || THREE.LinearEncoding; } catch (e) { /* ignore */ }

            // Use the wrapped texture as the scene background and as a sky dome
            this.scene.background = wrappedTex;
            this.scene.fog = new THREE.Fog(0x87ceeb, 40, 100);

            const skyGeo = new THREE.SphereGeometry(180, 32, 32);
            const skyMat = new THREE.MeshBasicMaterial({ map: wrappedTex, side: THREE.BackSide });
            const skyMesh = new THREE.Mesh(skyGeo, skyMat);
            skyMesh.name = 'sky_sphere';
            skyMesh.frustumCulled = false;
            this.scene.add(skyMesh);
            this.skySphere = skyMesh;
            return;
          }
        } catch (e) {
          console.warn('Failed to create wrapped sky texture, falling back to raw texture:', e);
        }

        // Fallback: use raw texture if wrapping failed
        this.scene.background = tex;
        this.scene.fog = new THREE.Fog(0x87ceeb, 40, 100);
      },
      undefined,
      (err) => {
        console.warn('Clouds background not found — generating procedural sky.');
        try {
          const ptex = this.createProceduralSky(1024, 512);
          this.scene.background = ptex;
          this.scene.fog = new THREE.Fog(0x87ceeb, 40, 100);
        } catch (e) {
          console.warn('Failed to create procedural sky:', e);
        }
      }
    );
    
    // Renderer
    this.renderer = new THREE.WebGLRenderer({ antialias: true });
    this.renderer.setSize(window.innerWidth, window.innerHeight);
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    // Slightly increased exposure for brighter overall image
    this.renderer.toneMappingExposure = 1.15;
    document.body.appendChild(this.renderer.domElement);
    
    // Clock
    this.clock = new THREE.Clock();
    
    // Diorama camera - Fixed HD-2D / Octopath Traveler style
    // Camera follows player but maintains fixed angle (no rotation)
    this.dioramaCamera = new DioramaCamera(this.renderer, {
      mode: 'diorama',          // Fixed diorama view
      distance: 10.0,           // Distance from player
      height: 2.5,              // Just slightly above player eye level
      pitch: 0.15,              // Very slight tilt - almost sidescroller
      smoothing: 0.08,          // Smooth follow
      shoulderOffset: 0,        // Centered on player
      shoulderSide: 0,
      shoulderHeight: 0,
      minDistance: 5,
      maxDistance: 18
    });
    
    // Post-processing
    this.composer = this.setupPostProcessing();
    
    // Environment
    this.environment = new Environment(this.scene);

    // Audio listener + background music (defer play until user gesture if needed)
    try {
      const listener = new THREE.AudioListener();
      this.dioramaCamera.camera.add(listener);
      const audioLoader = new THREE.AudioLoader();

      const loadBuffer = (url: string) => new Promise<AudioBuffer>((resolve, reject) => {
        audioLoader.load(url, resolve, undefined, reject);
      });

      // Load primary and secondary tracks, then play them sequentially (no overlap)
      Promise.all([
        loadBuffer('/sounds/music/Medieval_exploration.wav'),
        loadBuffer('/sounds/music/medieval_creepy_exploration.wav')
      ]).then(([buf1, buf2]) => {
        try {
          const bg1 = new THREE.Audio(listener);
          const bg2 = new THREE.Audio(listener);
          bg1.setBuffer(buf1);
          bg2.setBuffer(buf2);
          // We'll handle looping by queueing tracks one after another; disable internal loop
          bg1.setLoop(false);
          bg2.setLoop(false);
          // Use the reduced volume we set earlier
          bg1.setVolume(0.165);
          bg2.setVolume(0.165);

          this.bgMusicPrimary = bg1;
          this.bgMusicSecondary = bg2;

          const ctx = (listener as any).context as AudioContext;

          // Smooth crossfade implementation
          const crossfadeSeconds = 1.2; // duration of crossfade
          const targetVolume = 0.165;

          const getGain = (aud: THREE.Audio | null) => {
            try {
              return (aud as any).getOutput() as GainNode;
            } catch (e) {
              return null;
            }
          };

          const playWithCrossfade = (current: THREE.Audio, currentBuf: AudioBuffer, next: THREE.Audio, nextBuf: AudioBuffer) => {
            const ctx = (listener as any).context as AudioContext;
            const now = ctx.currentTime;

            const curOut = getGain(current);
            const nextOut = getGain(next);

            // Ensure next starts muted and scheduled to play slightly before current ends
            if (nextOut) {
              try { nextOut.gain.cancelScheduledValues(now); } catch (e) {}
              nextOut.gain.setValueAtTime(0, now);
            }

            // Start current immediately
            try { current.play(); } catch (e) { console.warn('bg.play() failed:', e); }
            if (curOut) {
              try { curOut.gain.cancelScheduledValues(now); } catch (e) {}
              curOut.gain.setValueAtTime(0, now);
              curOut.gain.linearRampToValueAtTime(targetVolume, now + 0.25);
            }

            // Schedule crossfade
            const curDuration = currentBuf.duration || 0;
            const scheduleDelay = Math.max(0, (curDuration - crossfadeSeconds) * 1000);
            const crossfadeTimer = window.setTimeout(() => {
              // Start next muted then ramp
              try { next.play(); } catch (e) { console.warn('bg.play() failed:', e); }
              const tNow = ctx.currentTime;
              if (nextOut) {
                nextOut.gain.cancelScheduledValues(tNow);
                nextOut.gain.setValueAtTime(0, tNow);
                nextOut.gain.linearRampToValueAtTime(targetVolume, tNow + crossfadeSeconds);
              }
              if (curOut) {
                curOut.gain.cancelScheduledValues(tNow);
                curOut.gain.setValueAtTime(targetVolume, tNow);
                curOut.gain.linearRampToValueAtTime(0, tNow + crossfadeSeconds);
              }

              // Stop current after crossfade completes
              window.setTimeout(() => {
                try { current.stop(); } catch (e) { /* ignore */ }
                // swap roles and continue sequence
                this.bgMusicIndex = (this.bgMusicIndex + 1) % 2;
                // recursively schedule next crossfade
                const nextIdx = this.bgMusicIndex;
                const curAud = nextIdx === 0 ? this.bgMusicPrimary! : this.bgMusicSecondary!;
                const nextAud = nextIdx === 0 ? this.bgMusicSecondary! : this.bgMusicPrimary!;
                const curBuf = nextIdx === 0 ? buf1 : buf2;
                const nextBuf = nextIdx === 0 ? buf2 : buf1;
                playWithCrossfade(curAud, curBuf, nextAud, nextBuf);
              }, crossfadeSeconds * 1000 + 40);
            }, scheduleDelay);
          };

          const startSequence = () => {
            this.bgMusicIndex = 0;
            const first = this.bgMusicPrimary!;
            const second = this.bgMusicSecondary!;
            playWithCrossfade(first, buf1, second, buf2);
          };

          if (ctx && ctx.state === 'suspended') {
            const resumeHandler = () => {
              ctx.resume().then(() => {
                startSequence();
              }).catch((err) => console.warn('AudioContext resume failed:', err));
              window.removeEventListener('pointerdown', resumeHandler);
              window.removeEventListener('keydown', resumeHandler);
            };
            window.addEventListener('pointerdown', resumeHandler, { once: true });
            window.addEventListener('keydown', resumeHandler, { once: true });
          } else {
            startSequence();
          }
        } catch (err) {
          console.warn('Failed to prepare background music:', err);
        }
      }).catch((err) => {
        console.warn('Failed to load background music buffers:', err);
      });
    } catch (e) {
      console.warn('Audio system not available:', e);
    }

    // Using a simple default ground plane for now (procedural generator disabled)
    // Ensure level colliders reference any ground geometry created in the environment
    this.levelColliders = this.environment.getLevelColliders();

    // Player - Thief with directional animated sprites
    this.player = new DirectionalAnimatedSprite(
      this.scene,
      this.dioramaCamera.camera,
      {
        width: 2.25,
        height: 3.75,
        framesX: 5,
        framesY: 5,
        frameRate: 12,
        walkSpeedThreshold: 0.5,
        runSpeedThreshold: this.playerSpeed * this.sprintMultiplier * 0.8,
        groundOffset: -0.3,
        label: 'player'
      },
      this.dioramaCamera
    );

    // Place player on the ground plane
    this.levelColliders = this.environment.getLevelColliders();
    const startY = this.getGroundHeight(0, 0);
    this.player.setPosition(0, startY, 0);

    // Load thief sprite textures
    this.player.loadTextures().then(() => {
      console.log('Thief sprites loaded successfully');
    }).catch((err) => {
      console.error('Failed to load thief sprites:', err);
    });
    
    // Spawn menu (enemies are not spawned on start)
    this.createSpawnMenu();
    
    // Level Editor
    this.levelEditor = new LevelEditor(
      this.scene,
      this.dioramaCamera.camera,
      this.renderer
    );
    
    // Input
    this.setupInput();
    
    // Handle resize
    window.addEventListener('resize', () => this.onResize());
    
    // Start loop
    this.animate();
  }

  /**
   * Create a procedural cloud texture using a 2D canvas. Returns a CanvasTexture.
   */
  private createProceduralSky(width: number = 1024, height: number = 512): THREE.Texture {
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d')!;

    // Sky gradient
    const g = ctx.createLinearGradient(0, 0, 0, height);
    g.addColorStop(0, '#4db8ff');
    g.addColorStop(0.6, '#82d4ff');
    g.addColorStop(1, '#bfe9ff');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, width, height);

    // Draw stylized cloud blobs
    ctx.fillStyle = '#ffffff';
    ctx.globalAlpha = 0.95;
    const drawCloud = (cx: number, cy: number, scale: number) => {
      ctx.beginPath();
      for (let i = 0; i < 10; i++) {
        const rx = (Math.cos(i) + 1) * 12 * scale * (0.6 + Math.random() * 0.8);
        const ry = (Math.sin(i) + 1) * 8 * scale * (0.6 + Math.random() * 0.8);
        const x = cx + (Math.random() - 0.5) * 40 * scale + rx * Math.cos(i);
        const y = cy + (Math.random() - 0.5) * 20 * scale + ry * Math.sin(i);
        ctx.moveTo(x, y);
        ctx.arc(x, y, 12 * scale * (0.8 + Math.random() * 0.5), 0, Math.PI * 2);
      }
      ctx.fill();
    };

    // Layer several clouds across the sky
    for (let y = 0; y < 5; y++) {
      for (let i = 0; i < 6; i++) {
        const cx = (i / 6) * width + (Math.random() - 0.5) * 120;
        const cy = (y / 5) * (height * 0.5) + 30 + (Math.random() - 0.5) * 40;
        const scale = 0.8 + Math.random() * 1.6;
        drawCloud(cx, cy, scale);
      }
    }

    // Soft blur to smooth pixel edges (cheap way)
    // We'll paint a semi-transparent white rectangle with slight globalAlpha to soften
    ctx.globalCompositeOperation = 'soft-light';
    ctx.fillStyle = 'rgba(255,255,255,0.02)';
    ctx.fillRect(0, 0, width, height);

    const tex = new THREE.CanvasTexture(canvas);
    tex.magFilter = THREE.LinearFilter;
    tex.minFilter = THREE.LinearMipMapLinearFilter;
    try { (tex as any).encoding = (THREE as any).sRGBEncoding || THREE.LinearEncoding; } catch (e) { /* ignore */ }
    return tex;
  }

  /** Attempt a dodge: consumes a charge and teleports the player in a direction. */
  tryDodge(): void {
    if (this.dodgeCharges <= 0) return;
    // consume a charge
    this.dodgeCharges -= 1;

    // Determine dodge direction: based on input movement or camera forward
    const playerPos = this.player.getPosition();
    const forward = this.dioramaCamera.getForwardDirection();
    const right = this.dioramaCamera.getRightDirection();

    const dir = new THREE.Vector3(0, 0, 0);
    if (this.keys['KeyW'] || this.keys['ArrowUp']) dir.add(forward);
    if (this.keys['KeyS'] || this.keys['ArrowDown']) dir.addScaledVector(forward, -1);
    if (this.keys['KeyD'] || this.keys['ArrowRight']) dir.add(right);
    if (this.keys['KeyA'] || this.keys['ArrowLeft']) dir.addScaledVector(right, -1);

    if (dir.lengthSq() === 0) dir.copy(forward);
    dir.y = 0;
    dir.normalize();

    // Start a punchy dash (animated) instead of teleport
    this.isDashing = true;
    this.dashTimeLeft = this.dashDuration;
    const speed = this.dodgeDistance / Math.max(0.001, this.dashDuration);
    this.dashVelocity.copy(dir).multiplyScalar(speed);

    // Trigger dash animation on player sprite
    this.player.setDashing(true);
    
    // Spawn dash particles
    this.spawnDashParticles();

    // Camera shake for impact
    if ((this.dioramaCamera as any).addShake) {
      (this.dioramaCamera as any).addShake(0.8, this.dashDuration * 1.2);
    }

    // Slight visual squash/stretch for punch effect
    this.player.setScale(1.2);
    setTimeout(() => this.player.setScale(1.0), this.dashDuration * 500);

    // Schedule refill of one charge after cooldown
    const t = setTimeout(() => {
      this.dodgeCharges = Math.min(this.dodgeCharges + 1, this.dodgeMaxCharges);
      this.privateDodgeRefillTimers = this.privateDodgeRefillTimers.filter(x => x !== t);
    }, this.dodgeCooldown * 1000);
    this.privateDodgeRefillTimers.push(t);
  }

  setupPostProcessing(): EffectComposer {
    const composer = new EffectComposer(this.renderer);
    
    // Base render pass
    const renderPass = new RenderPass(this.scene, this.dioramaCamera.camera);
    composer.addPass(renderPass);
    
    // ============================================
    // OCTOPATH TRAVELER 2 HD-2D POST-PROCESSING
    // ============================================
    
    // 1. BLOOM - Warm, soft HD-2D glow (signature look)
    // Octopath uses a warm, diffuse bloom that makes light sources feel magical
    const bloomPass = new UnrealBloomPass(
      new THREE.Vector2(window.innerWidth, window.innerHeight),
      0.35,   // strength - subtle but present (OT2 is subtle)
      0.6,    // radius - wider for soft diffusion
      0.82    // threshold - only bright areas bloom
    );
    composer.addPass(bloomPass);
    
    // 2. DEPTH OF FIELD - Tilt-shift miniature effect (signature Octopath look)
    // Creates that diorama/toybox feel with shallow depth
    const bokehPass = new BokehPass(this.scene, this.dioramaCamera.camera, {
      focus: 12,        // Focus on player area
      aperture: 0.00012, // Much more subtle blur
      maxblur: 0.0015    // Reduced blur intensity
    });
    this.bokehPass = bokehPass;
    composer.addPass(this.bokehPass);

    // VIGNETTE REMOVED - user preference

    // 4. HD-2D COLOR GRADING - Warm midtones, rich shadows, soft highlights
    // This creates the painterly, storybook aesthetic
    const HD2DColorShader = {
      uniforms: {
        tDiffuse: { value: null },
        brightness: { value: 0.02 },
        contrast: { value: 1.08 },
        saturation: { value: 1.04 },
        // Warm color shift (slight orange/gold in midtones)
        warmth: { value: 0.08 },
        // Shadow tint (slightly blue/purple for depth)
        shadowTint: { value: new THREE.Vector3(0.02, 0.0, 0.04) }
      },
      vertexShader: `varying vec2 vUv; void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
      fragmentShader: `
        uniform sampler2D tDiffuse;
        uniform float brightness;
        uniform float contrast;
        uniform float saturation;
        uniform float warmth;
        uniform vec3 shadowTint;
        varying vec2 vUv;
        
        void main() {
          vec4 color = texture2D(tDiffuse, vUv);
          
          // Brightness
          color.rgb += brightness;
          
          // Contrast (centered on 0.5)
          color.rgb = (color.rgb - 0.5) * contrast + 0.5;
          
          // Saturation
          float luminance = dot(color.rgb, vec3(0.299, 0.587, 0.114));
          color.rgb = mix(vec3(luminance), color.rgb, saturation);
          
          // HD-2D Warmth - add golden tones to midtones
          float midtoneMask = 1.0 - abs(luminance - 0.5) * 2.0;
          color.r += warmth * midtoneMask;
          color.g += warmth * 0.6 * midtoneMask;
          
          // Shadow tint - add subtle color to dark areas
          float shadowMask = 1.0 - smoothstep(0.0, 0.4, luminance);
          color.rgb += shadowTint * shadowMask;
          
          // Soft highlight roll-off (prevents harsh whites)
          color.rgb = mix(color.rgb, smoothstep(0.0, 1.1, color.rgb), 0.15);
          
          gl_FragColor = vec4(clamp(color.rgb, 0.0, 1.0), color.a);
        }
      `
    };
    const colorGradePass = new ShaderPass(HD2DColorShader as any);
    composer.addPass(colorGradePass);

    // 5. SUBTLE FILM GRAIN - Adds texture and life to the image
    const FilmGrainShader = {
      uniforms: {
        tDiffuse: { value: null },
        time: { value: 0 },
        intensity: { value: 0.035 }  // Very subtle grain
      },
      vertexShader: `varying vec2 vUv; void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
      fragmentShader: `
        uniform sampler2D tDiffuse;
        uniform float time;
        uniform float intensity;
        varying vec2 vUv;
        
        float random(vec2 co) {
          return fract(sin(dot(co.xy, vec2(12.9898, 78.233))) * 43758.5453);
        }
        
        void main() {
          vec4 color = texture2D(tDiffuse, vUv);
          
          // Animated grain
          float grain = random(vUv + time * 0.01) * 2.0 - 1.0;
          
          // Apply grain more to midtones, less to highlights/shadows
          float luminance = dot(color.rgb, vec3(0.299, 0.587, 0.114));
          float grainMask = 1.0 - abs(luminance - 0.5) * 1.5;
          
          color.rgb += grain * intensity * grainMask;
          
          gl_FragColor = color;
        }
      `
    };
    const grainPass = new ShaderPass(FilmGrainShader as any);
    (grainPass as any).filmGrainUniforms = grainPass.uniforms;
    composer.addPass(grainPass);
    
    // Store grain pass for time updates
    (this as any).grainPass = grainPass;

    // 6. CHROMATIC ABERRATION - Very subtle color fringing at edges
    const ChromaticAberrationShader = {
      uniforms: {
        tDiffuse: { value: null },
        amount: { value: 0.0008 }  // Very subtle
      },
      vertexShader: `varying vec2 vUv; void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
      fragmentShader: `
        uniform sampler2D tDiffuse;
        uniform float amount;
        varying vec2 vUv;
        
        void main() {
          vec2 direction = vUv - vec2(0.5);
          float dist = length(direction);
          vec2 offset = direction * dist * amount;
          
          vec4 color;
          color.r = texture2D(tDiffuse, vUv + offset).r;
          color.g = texture2D(tDiffuse, vUv).g;
          color.b = texture2D(tDiffuse, vUv - offset).b;
          color.a = 1.0;
          
          gl_FragColor = color;
        }
      `
    };
    const chromaPass = new ShaderPass(ChromaticAberrationShader as any);
    composer.addPass(chromaPass);

    // 7. FXAA - Anti-aliasing for clean edges (last pass)
    const fxaaPass = new ShaderPass(FXAAShader as any);
    const pixelRatio = this.renderer.getPixelRatio();
    fxaaPass.material.uniforms['resolution'].value.x = 1 / (window.innerWidth * pixelRatio);
    fxaaPass.material.uniforms['resolution'].value.y = 1 / (window.innerHeight * pixelRatio);
    composer.addPass(fxaaPass);
    
    return composer;
  }

  spawnEnemies(): void {
    const enemyPositions = [
      { x: 5, z: 5 },
      { x: -4, z: 3 },
      { x: 6, z: -4 },
      { x: -5, z: -6 },
      { x: 8, z: 0 },
    ];
    
    enemyPositions.forEach((pos, i) => {
      const enemy = new BillboardSprite(this.scene, this.dioramaCamera.camera, {
        color: 0xff5252,
        width: 1,
        height: 1.8,
        label: `enemy_${i}`
      });
      enemy.setPosition(pos.x, 0, pos.z);
      this.enemies.push(enemy);
    });
  }

  setupInput(): void {
    window.addEventListener('keydown', (e) => {
      this.keys[e.code] = true;
      if (e.code === 'Space') {
        e.preventDefault();
        this.tryDodge();
      }
      if (e.code === 'F1') {
        e.preventDefault();
        this.toggleSpawnMenu();
      }
      // F2 = Toggle Level Editor
      if (e.code === 'F2') {
        e.preventDefault();
        this.levelEditor.toggle();
        // Show/hide cursor based on editor state
        if (this.levelEditor.isActive()) {
          document.exitPointerLock();
          this.renderer.domElement.style.cursor = 'default';
        } else {
          this.renderer.domElement.style.cursor = 'none';
        }
      }
    });

    window.addEventListener('keyup', (e) => {
      this.keys[e.code] = false;
    });

    const canvas = this.renderer.domElement;
    canvas.style.touchAction = 'none';
    // Show cursor - no pointer lock since camera is fixed
    canvas.style.cursor = 'crosshair';

    // Create center crosshair
    this.createCrosshair();

    // No pointer lock - fixed camera perspective
    // Keep wheel zoom only
    canvas.addEventListener('contextmenu', (e) => e.preventDefault());

    canvas.addEventListener('wheel', (e: WheelEvent) => {
      const zoomSpeed = 0.02;
      this.dioramaCamera.zoom(e.deltaY * zoomSpeed);
      e.preventDefault();
    }, { passive: false });
  }

  handleInput(deltaTime: number): void {
    const baseMoveSpeed = this.playerSpeed * deltaTime;
    const playerPos = this.player.getPosition();
    
    // Get camera-relative directions
    const forward = this.dioramaCamera.getForwardDirection();
    const right = this.dioramaCamera.getRightDirection();
    
    let moveX = 0;
    let moveZ = 0;
    
    // WASD movement relative to camera view
    if (this.keys['KeyW'] || this.keys['ArrowUp']) {
      moveX += forward.x;
      moveZ += forward.z;
    }
    if (this.keys['KeyS'] || this.keys['ArrowDown']) {
      moveX -= forward.x;
      moveZ -= forward.z;
    }
    if (this.keys['KeyA'] || this.keys['ArrowLeft']) {
      moveX -= right.x;
      moveZ -= right.z;
    }
    if (this.keys['KeyD'] || this.keys['ArrowRight']) {
      moveX += right.x;
      moveZ += right.z;
    }
    
    // Sprint modifier
    const isSprinting = !!(this.keys['ShiftLeft'] || this.keys['ShiftRight']);
    const sprintMul = isSprinting ? this.sprintMultiplier : 1.0;

    // Normalize diagonal movement
    if (moveX !== 0 || moveZ !== 0) {
      const length = Math.sqrt(moveX * moveX + moveZ * moveZ);
      moveX = (moveX / length) * baseMoveSpeed * sprintMul;
      moveZ = (moveZ / length) * baseMoveSpeed * sprintMul;
    }

    // Jump removed from Space - Space is now exclusively for dash

    // Apply gravity
    this.playerVelocityY += this.gravity * deltaTime;

    // Calculate new Y position
    let newY = playerPos.y + this.playerVelocityY * deltaTime;

    // Get ground height at new XZ position
    const newX = playerPos.x + moveX;
    const newZ = playerPos.z + moveZ;
    const groundY = this.getGroundHeight(newX, newZ);

    // Ground collision
    if (newY <= groundY) {
      newY = groundY;
      this.playerVelocityY = 0;
      this.isGrounded = true;
    } else {
      this.isGrounded = false;
    }

    // Update player position
    this.player.setPosition(newX, newY, newZ);

    // Camera controls moved to pointer interactions (wheel/right-drag/left-drag)
  }

  /**
   * Get the ground height at a given XZ position via raycasting
   */
  getGroundHeight(x: number, z: number): number {
    if (this.levelColliders.length === 0) {
      return 0; // No level loaded, use flat ground
    }

    // Cast ray from high above, straight down
    this.raycaster.set(
      new THREE.Vector3(x, 100, z),
      new THREE.Vector3(0, -1, 0)
    );

    const hits = this.raycaster.intersectObjects(this.levelColliders, true);
    if (hits.length > 0) {
      return hits[0].point.y;
    }

    return -100; // No ground found (falling into void)
  }

  /**
   * Try to jump if grounded
   */
  tryJump(): void {
    if (this.isGrounded) {
      this.playerVelocityY = this.jumpForce;
      this.isGrounded = false;
    }
  }

  update(deltaTime: number): void {
    // If level editor is active, only update the editor
    if (this.levelEditor.isActive()) {
      this.levelEditor.update();
      return;  // Skip all game logic when in editor mode
    }
    
    // Input
    this.handleInput(deltaTime);
    
    // Camera follows player (pivot at neck/shoulder height ~80% of sprite height)
    const playerPos = this.player.getPosition();
    const neckHeight = playerPos.y + (this.player.config.height! * 0.75);
    this.dioramaCamera.setTarget(playerPos.x, playerPos.z, neckHeight);
    this.dioramaCamera.update(deltaTime);
    
    // Move sky sphere with camera to create infinite background effect
    if (this.skySphere) {
      this.skySphere.position.copy(this.dioramaCamera.camera.position);
    }
    
    // 
    // Update dash movement if active (smooth, non-instant)
    if (this.dashTimeLeft > 0) {
      const move = this.dashVelocity.clone().multiplyScalar(deltaTime);
      const pos = this.player.getPosition();
      const newX = pos.x + move.x;
      const newZ = pos.z + move.z;
      // Keep player grounded during dash
      const groundY = this.getGroundHeight(newX, newZ);
      const newY = Math.max(pos.y, groundY);
      this.player.setPosition(newX, newY, newZ);
      this.dashTimeLeft -= deltaTime;
      if (this.dashTimeLeft <= 0) {
        this.isDashing = false;
        this.dashVelocity.set(0, 0, 0);
        // End dash animation
        this.player.setDashing(false);
      }
    }
    
    // Update depth-of-field focus to follow the player so sprites remain sharp.
    if (this.bokehPass && (this.bokehPass as any).materialBokeh && (this.bokehPass as any).materialBokeh.uniforms) {
      const camera = this.dioramaCamera.camera;
      const focusTarget = new THREE.Vector3(playerPos.x, playerPos.y + 1.0, playerPos.z);
      // Compute desired focus and clamp to reasonable bounds to avoid extreme blur
      let desiredFocus = camera.position.distanceTo(focusTarget);
      desiredFocus = Math.max(3, Math.min(40, desiredFocus));
      const uniforms = (this.bokehPass as any).materialBokeh.uniforms;
      // Smoothly interpolate focus to avoid popping when camera moves (slower smoothing)
      const current = uniforms.focus.value || desiredFocus;
      uniforms.focus.value = THREE.MathUtils.lerp(current, desiredFocus, 0.06);
    }
    
    // Set sprite direction based on WASD input (before update)
    const w = this.keys['KeyW'] || this.keys['ArrowUp'];
    const s = this.keys['KeyS'] || this.keys['ArrowDown'];
    const a = this.keys['KeyA'] || this.keys['ArrowLeft'];
    const d = this.keys['KeyD'] || this.keys['ArrowRight'];
    this.player.setDirectionFromInput(w, s, a, d);
    
    // Update all billboard sprites to face camera
    this.player.update(deltaTime);
    this.enemies.forEach(enemy => enemy.update(deltaTime));
    
    // Update environment sprite billboards to face camera and handle occlusion
    const playerPosVec = new THREE.Vector3(playerPos.x, playerPos.y, playerPos.z);
    this.environment.updateSpriteBillboards(this.dioramaCamera.camera, playerPosVec);
    
    // Simple enemy "AI" - slowly move toward player
    this.enemies.forEach(enemy => {
      const enemyPos = enemy.getPosition();
      // If enemy has active knockback, apply that instead of AI movement
      const kb = (enemy.mesh.userData && (enemy.mesh.userData as any).knockback) as any | undefined;
      if (kb && kb.timeLeft > 0) {
        // Move enemy according to knockback velocity
        const moveX = kb.vx * deltaTime;
        const moveZ = kb.vz * deltaTime;
        enemy.setPosition(enemyPos.x + moveX, enemyPos.y, enemyPos.z + moveZ);
        // Dampen velocity and reduce time
        kb.vx *= 0.88;
        kb.vz *= 0.88;
        kb.timeLeft -= deltaTime;
        if (kb.timeLeft <= 0) {
          delete (enemy.mesh.userData as any).knockback;
        }
      } else {
        const dx = playerPos.x - enemyPos.x;
        const dz = playerPos.z - enemyPos.z;
        const dist = Math.sqrt(dx * dx + dz * dz);
        if (dist > 2) {
          const speed = 1.5 * deltaTime;
          enemy.setPosition(
            enemyPos.x + (dx / dist) * speed,
            enemyPos.y,
            enemyPos.z + (dz / dist) * speed
          );
        }
      }
    });

    // Collision: simple circular colliders between player and enemies
    // Uses a small ground-plane radius derived from sprite width to separate overlaps
    const playerRadius = Math.max(0.30, this.player.config.width! * 0.45);
    const now = performance.now();
    this.enemies.forEach(enemy => {
      const enemyPos = enemy.getPosition();
      const dx = playerPos.x - enemyPos.x;
      const dz = playerPos.z - enemyPos.z;
      const dist = Math.sqrt(dx * dx + dz * dz);
      const enemyRadius = Math.max(0.35, (enemy.config.width || 1) * 0.6);

      const minDist = playerRadius + enemyRadius;
      if (dist < minDist && dist > 0.0001) {
        const overlap = minDist - dist;
        const nx = dx / dist;
        const nz = dz / dist;

        if (this.isDashing) {
          // Player is charging into the enemy -> launch enemy away
          const flyDistance = 3.6; // how far enemy will be launched in units (stronger)
          const knockbackDuration = 0.6; // seconds over which knockback applies
          // Set initial knockback velocity on the enemy mesh userData (away from player)
          (enemy.mesh.userData as any).knockback = {
            vx: -nx * (flyDistance / Math.max(0.001, knockbackDuration)),
            vz: -nz * (flyDistance / Math.max(0.001, knockbackDuration)),
            timeLeft: knockbackDuration
          };

          // Spawn hit particles at enemy location
          this.spawnEnemyHitEffect(enemyPos.x, enemyPos.y + 0.6, enemyPos.z);

          // Small camera shake for impact if available
          if ((this.dioramaCamera as any).addShake) {
            (this.dioramaCamera as any).addShake(0.6, 0.25);
          }

          // Optionally bounce the player slightly forward (retain dash state)
          // Nudge player a small amount so they pass through the enemy
          this.player.setPosition(playerPos.x + nx * 0.08, playerPos.y, playerPos.z + nz * 0.08);
        } else {
          // Non-dashing collision: separation behavior (push player out)
          const pushX = nx * overlap;
          const pushZ = nz * overlap;
          const newPlayerX = playerPos.x + pushX;
          const newPlayerZ = playerPos.z + pushZ;
          const groundY = this.getGroundHeight(newPlayerX, newPlayerZ);
          this.player.setPosition(newPlayerX, Math.max(playerPos.y, groundY), newPlayerZ);

          // Minor reactive nudge to enemy so they don't stick
          const kb = 0.12;
          enemy.setPosition(enemyPos.x - nx * kb, enemyPos.y, enemyPos.z - nz * kb);

          // Cancel dash if it was active
          if (this.isDashing) {
            this.isDashing = false;
            this.dashTimeLeft = 0;
            this.dashVelocity.set(0, 0, 0);
            this.player.setDashing(false);
          }
        }
      }
    });
    
    // Update dash particles
    this.updateDashParticles(deltaTime);
    // Update enemy hit effects (particle bursts)
    this.updateEnemyHitEffects(deltaTime);
  }

    /** Create a simple spawn menu overlay (hidden by default) */
    createSpawnMenu(): void {
      const menu = document.createElement('div');
      menu.id = 'spawnMenu';
      Object.assign(menu.style, {
        position: 'fixed',
        left: '12px',
        top: '12px',
        padding: '10px',
        background: 'rgba(0,0,0,0.6)',
        color: '#fff',
        fontFamily: 'monospace',
        fontSize: '13px',
        borderRadius: '6px',
        display: 'none',
        zIndex: '9999'
      });

      const title = document.createElement('div');
      title.textContent = 'Spawn Menu (F1)';
      title.style.marginBottom = '8px';
      menu.appendChild(title);

      const spawnBtn = document.createElement('button');
      spawnBtn.textContent = 'Spawn Enemy Near Player';
      spawnBtn.onclick = () => {
        const p = this.player.getPosition();
        const rx = p.x + (Math.random() * 4 - 2);
        const rz = p.z + (Math.random() * 4 - 2);
        this.spawnEnemyAt(rx, rz);
      };
      menu.appendChild(spawnBtn);

      const spawnMany = document.createElement('button');
      spawnMany.textContent = 'Spawn 5 Enemies';
      spawnMany.style.marginLeft = '8px';
      spawnMany.onclick = () => {
        for (let i = 0; i < 5; i++) {
          const p = this.player.getPosition();
          const rx = p.x + (Math.random() * 12 - 6);
          const rz = p.z + (Math.random() * 12 - 6);
          this.spawnEnemyAt(rx, rz);
        }
      };
      menu.appendChild(spawnMany);

      // Procedural generation removed; use default plane instead.

      const close = document.createElement('button');
      close.textContent = 'Close';
      close.style.display = 'block';
      close.style.marginTop = '8px';
      close.onclick = () => this.toggleSpawnMenu();
      menu.appendChild(close);

      document.body.appendChild(menu);
    }

    toggleSpawnMenu(): void {
      const menu = document.getElementById('spawnMenu');
      if (!menu) return;
      if (menu.style.display === 'none' || menu.style.display === '') {
        menu.style.display = 'block';
      } else {
        menu.style.display = 'none';
      }
    }

    /** Create a simple center crosshair */
    createCrosshair(): void {
      const crosshair = document.createElement('div');
      crosshair.id = 'crosshair';
      Object.assign(crosshair.style, {
        position: 'fixed',
        left: '50%',
        top: '50%',
        transform: 'translate(-50%, -50%)',
        width: '4px',
        height: '4px',
        background: 'rgba(255, 255, 255, 0.6)',
        borderRadius: '50%',
        pointerEvents: 'none',
        zIndex: '9998',
        boxShadow: '0 0 4px rgba(0, 0, 0, 0.5)'
      });
      document.body.appendChild(crosshair);
    }

    spawnEnemyAt(x: number, z: number): void {
      const enemy = new BillboardSprite(this.scene, this.dioramaCamera.camera, {
        color: 0xff5252,
        width: 1,
        height: 1.8,
        label: `enemy_${this.enemies.length}`
      });
      enemy.setPosition(x, 0, z);
      this.enemies.push(enemy);
    }

  /** Spawn white glow particles during dash */
  spawnDashParticles(): void {
    // Clean up existing particles if any
    if (this.dashParticles) {
      this.scene.remove(this.dashParticles);
      this.dashParticles.geometry.dispose();
      (this.dashParticles.material as THREE.PointsMaterial).dispose();
    }

    const particleCount = 30;
    const positions = new Float32Array(particleCount * 3);
    const sizes = new Float32Array(particleCount);
    this.dashParticleVelocities = [];

    const playerPos = this.player.getPosition();
    const dashDir = this.dashVelocity.clone().normalize();

    for (let i = 0; i < particleCount; i++) {
      // Spawn particles around the player with slight random offset
      const spread = 0.6;
      positions[i * 3] = playerPos.x + (Math.random() - 0.5) * spread;
      positions[i * 3 + 1] = playerPos.y + 0.5 + Math.random() * 1.5; // Vertical spread
      positions[i * 3 + 2] = playerPos.z + (Math.random() - 0.5) * spread;

      // Random size for variety
      sizes[i] = 0.15 + Math.random() * 0.25;

      // Velocity: opposite to dash direction + some randomness for ambient feel
      const vel = new THREE.Vector3(
        -dashDir.x * (1 + Math.random()) + (Math.random() - 0.5) * 0.8,
        Math.random() * 0.5 + 0.2, // Float upward
        -dashDir.z * (1 + Math.random()) + (Math.random() - 0.5) * 0.8
      );
      this.dashParticleVelocities.push(vel);
    }

    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    geometry.setAttribute('size', new THREE.BufferAttribute(sizes, 1));

    // White glowing material with additive blending for bloom interaction
    const material = new THREE.PointsMaterial({
      color: 0xffffff,
      size: 0.3,
      transparent: true,
      opacity: 0.9,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      sizeAttenuation: true
    });

    this.dashParticles = new THREE.Points(geometry, material);
    this.dashParticles.userData.lifetime = 0.5; // Particles last 0.5 seconds
    this.dashParticles.userData.age = 0;
    this.scene.add(this.dashParticles);
  }

  /** Spawn a short-lived hit particle effect when an enemy is struck */
  spawnEnemyHitEffect(x: number, y: number, z: number): void {
    const particleCount = 22;
    const positions = new Float32Array(particleCount * 3);
    const velocities: THREE.Vector3[] = [];

    for (let i = 0; i < particleCount; i++) {
      positions[i * 3] = x + (Math.random() - 0.5) * 0.2;
      positions[i * 3 + 1] = y + Math.random() * 0.4;
      positions[i * 3 + 2] = z + (Math.random() - 0.5) * 0.2;

      // Velocity outward + a bit upwards
      const angle = Math.random() * Math.PI * 2;
      const speed = 1.8 + Math.random() * 1.2;
      velocities.push(new THREE.Vector3(Math.cos(angle) * speed, 0.9 + Math.random() * 1.0, Math.sin(angle) * speed));
    }

    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));

    const material = new THREE.PointsMaterial({
      color: 0xffb366,
      size: 0.16,
      transparent: true,
      opacity: 0.98,
      depthWrite: false,
      blending: THREE.AdditiveBlending
    });

    const points = new THREE.Points(geometry, material);
    points.userData.age = 0;
    this.scene.add(points);
    this.enemyHitEffects.push({ points, velocities, age: 0, lifetime: 0.8 });
  }

  updateEnemyHitEffects(deltaTime: number): void {
    for (let i = this.enemyHitEffects.length - 1; i >= 0; i--) {
      const effect = this.enemyHitEffects[i];
      effect.age += deltaTime;
      const positions = effect.points.geometry.attributes.position.array as Float32Array;

      for (let p = 0; p < effect.velocities.length; p++) {
        const v = effect.velocities[p];
        positions[p * 3] += v.x * deltaTime;
        positions[p * 3 + 1] += v.y * deltaTime;
        positions[p * 3 + 2] += v.z * deltaTime;

        // Apply gravity and damping
        v.y -= 2.4 * deltaTime;
        v.multiplyScalar(0.96);
      }

      (effect.points.geometry.attributes.position as any).needsUpdate = true;
      const mat = effect.points.material as THREE.PointsMaterial;
      mat.opacity = Math.max(0, 1 - effect.age / effect.lifetime);

      if (effect.age >= effect.lifetime) {
        this.scene.remove(effect.points);
        effect.points.geometry.dispose();
        (effect.points.material as THREE.Material).dispose();
        this.enemyHitEffects.splice(i, 1);
      }
    }
  }

  /** Update dash particles */
  updateDashParticles(deltaTime: number): void {
    if (!this.dashParticles) return;

    this.dashParticles.userData.age += deltaTime;
    const progress = this.dashParticles.userData.age / this.dashParticles.userData.lifetime;

    if (progress >= 1) {
      // Remove particles when lifetime is over
      this.scene.remove(this.dashParticles);
      this.dashParticles.geometry.dispose();
      (this.dashParticles.material as THREE.PointsMaterial).dispose();
      this.dashParticles = null;
      this.dashParticleVelocities = [];
      return;
    }

    // Update positions and fade out
    const positions = this.dashParticles.geometry.attributes.position.array as Float32Array;
    const material = this.dashParticles.material as THREE.PointsMaterial;

    // Fade out opacity
    material.opacity = 0.9 * (1 - progress);

    // Move particles
    for (let i = 0; i < this.dashParticleVelocities.length; i++) {
      const vel = this.dashParticleVelocities[i];
      positions[i * 3] += vel.x * deltaTime;
      positions[i * 3 + 1] += vel.y * deltaTime;
      positions[i * 3 + 2] += vel.z * deltaTime;

      // Slow down velocity over time
      vel.multiplyScalar(0.95);
    }

    this.dashParticles.geometry.attributes.position.needsUpdate = true;
  }

  animate = (): void => {
    requestAnimationFrame(this.animate);
    
    const deltaTime = this.clock.getDelta();
    
    this.update(deltaTime);
    
    // When in editor mode, use editor camera directly (skip post-processing for performance)
    if (this.levelEditor.isActive()) {
      this.renderer.render(this.scene, this.levelEditor.getActiveCamera());
    } else {
      // Update film grain time for animated effect
      const grainPass = (this as any).grainPass;
      if (grainPass && grainPass.uniforms && grainPass.uniforms.time) {
        grainPass.uniforms.time.value = performance.now() * 0.001;
      }
      // Render with post-processing using game camera
      this.composer.render();
    }
  };

  onResize(): void {
    const width = window.innerWidth;
    const height = window.innerHeight;
    
    this.dioramaCamera.resize(width, height);
    this.renderer.setSize(width, height);
    this.composer.setSize(width, height);
  }
}

// ============================================================================
// START GAME
// ============================================================================

new Game();
