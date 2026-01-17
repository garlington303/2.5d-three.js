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

  // Audio
  bgMusic: THREE.Audio | null = null;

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
    this.scene.background = new THREE.Color(0x252530);
    this.scene.fog = new THREE.Fog(0x252530, 30, 80);
    
    // Renderer
    this.renderer = new THREE.WebGLRenderer({ antialias: true });
    this.renderer.setSize(window.innerWidth, window.innerHeight);
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    // Boost exposure slightly for brighter scene
    this.renderer.toneMappingExposure = 2.0;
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
      const bg = new THREE.Audio(listener);
      const audioLoader = new THREE.AudioLoader();
      audioLoader.load('/sounds/music/theme1.wav', (buffer) => {
        try {
          bg.setBuffer(buffer);
          bg.setLoop(true);
          bg.setVolume(0.45);
          this.bgMusic = bg;

          // If AudioContext is already running, play immediately. Otherwise wait for user gesture.
          const ctx = (listener as any).context as AudioContext;
          const tryPlay = () => {
            if (ctx && ctx.state === 'suspended') {
              // resume on first user interaction
              const resumeHandler = () => {
                ctx.resume().then(() => {
                  try { if (!bg.isPlaying) bg.play(); } catch (e) { console.warn('Play failed after resume', e); }
                }).catch((err) => console.warn('AudioContext resume failed:', err));
                window.removeEventListener('pointerdown', resumeHandler);
                window.removeEventListener('keydown', resumeHandler);
              };
              window.addEventListener('pointerdown', resumeHandler, { once: true });
              window.addEventListener('keydown', resumeHandler, { once: true });
            } else {
              try { bg.play(); } catch (e) { console.warn('bg.play() failed:', e); }
            }
          };

          tryPlay();
        } catch (err) {
          console.warn('Failed to prepare background music:', err);
        }
      }, undefined, (err) => {
        console.warn('Failed to load background music:', err);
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
    
    // Bloom for that HD-2D glow
    const bloomPass = new UnrealBloomPass(
      new THREE.Vector2(window.innerWidth, window.innerHeight),
      0.9,  // strength (boosted for nicer glow)
      0.8,  // radius
      0.75  // threshold
    );
    composer.addPass(bloomPass);
    
    // Depth of field (Bokeh) - the signature Octopath look
    const bokehPass = new BokehPass(this.scene, this.dioramaCamera.camera, {
      focus: 15,      // initial focus distance (will be updated each frame)
      aperture: 0.0006, // slightly stronger aperture for subtle DOF
      maxblur: 0.006   // max blur amount
    });
    this.bokehPass = bokehPass;
    composer.addPass(this.bokehPass);

    // Subtle film/grain and scanline for stylistic HD-2D look
    const filmPass = new FilmPass(0.02, 0.002, 648, false);
    composer.addPass(filmPass);

    // Brightness/contrast shader - simple exposure boost
    const BrightnessContrastShader = {
      uniforms: {
        tDiffuse: { value: null },
        brightness: { value: 0.08 },
        contrast: { value: 1.05 }
      },
      vertexShader: `varying vec2 vUv; void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4( position, 1.0 ); }`,
      fragmentShader: `uniform sampler2D tDiffuse; uniform float brightness; uniform float contrast; varying vec2 vUv;
      void main() {
        vec4 color = texture2D(tDiffuse, vUv);
        color.rgb += brightness;
        color.rgb = (color.rgb - 0.5) * contrast + 0.5;
        gl_FragColor = color;
      }`
    };
    const bcPass = new ShaderPass(BrightnessContrastShader as any);
    composer.addPass(bcPass);

    // FXAA anti-aliasing for cleaner edges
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

    // Jump input
    if (this.keys['Space']) {
      this.tryJump();
    }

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
      const desiredFocus = camera.position.distanceTo(focusTarget);
      const uniforms = (this.bokehPass as any).materialBokeh.uniforms;
      // Smoothly interpolate focus to avoid popping when camera moves
      const current = uniforms.focus.value || desiredFocus;
      uniforms.focus.value = THREE.MathUtils.lerp(current, desiredFocus, 0.12);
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
    
    // Update environment sprite billboards to face camera
    this.environment.updateSpriteBillboards(this.dioramaCamera.camera);
    
    // Simple enemy "AI" - slowly move toward player
    this.enemies.forEach(enemy => {
      const enemyPos = enemy.getPosition();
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
    });
    
    // Update dash particles
    this.updateDashParticles(deltaTime);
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
      // Render with post-processing using game camera but exclude sprite layer (1)
      // to avoid DOF/bokeh artifacts around sprite alpha edges. We'll render
      // the scene (layer 0) through the composer, then overlay sprites (layer 1)
      // without post-processing.

      // Ensure camera renders only layer 0 for composer passes
      this.dioramaCamera.camera.layers.set(0);
      this.composer.render();

      // Now render sprite layer on top without post-processing
      this.dioramaCamera.camera.layers.set(1);
      const prevAutoClear = this.renderer.autoClear;
      this.renderer.autoClear = false; // keep composer result
      this.renderer.render(this.scene, this.dioramaCamera.camera);
      this.renderer.autoClear = prevAutoClear;

      // Reset camera layer to 0 for next frame
      this.dioramaCamera.camera.layers.set(0);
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
