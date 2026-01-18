// ============================================================================
// DIRECTIONAL ANIMATED SPRITE - Multi-direction sprite with animation states
// ============================================================================
// For characters that need different sprites based on facing direction
// Features: direction detection, texture swapping, horizontal flip, state machine
// ============================================================================

import * as THREE from "three";
import { DioramaCamera } from "./DioramaCamera";

export type SpriteDirection = "up" | "down" | "left" | "right";
export type AnimationState = "idle" | "walk" | "run" | "dash";

export interface DirectionalSpriteConfig {
  width?: number;
  height?: number;
  framesX?: number;
  framesY?: number;
  frameRate?: number;
  walkSpeedThreshold?: number;
  runSpeedThreshold?: number;
  groundOffset?: number; // Vertical offset to adjust sprite height above ground
  label?: string;
  // Multiplier applied to `frameRate` when in `dash` state. <1 slows, >1 speeds.
  dashFrameRateMultiplier?: number;
}

interface DirectionalTextures {
  idle: { up: THREE.Texture; down: THREE.Texture; right: THREE.Texture };
  walk: { up: THREE.Texture; down: THREE.Texture; right: THREE.Texture };
  run: { up: THREE.Texture; down: THREE.Texture; right: THREE.Texture };
  dash: THREE.Texture; // Single spritesheet for all directions (2x2 grid)
}

const DEFAULT_CONFIG: DirectionalSpriteConfig = {
  width: 1,
  height: 2,
  framesX: 5,
  framesY: 5,
  frameRate: 12,
  walkSpeedThreshold: 0.5,
  runSpeedThreshold: 8.0,
  groundOffset: 0,
  label: "directional_sprite",
  dashFrameRateMultiplier: 0.5,
};

export class DirectionalAnimatedSprite {
  mesh: THREE.Mesh;
  shadow: THREE.Mesh | null = null;
  camera: THREE.Camera;
  dioramaCamera: DioramaCamera | null = null;
  config: DirectionalSpriteConfig;

  private textures: DirectionalTextures | null = null;

  private currentDirection: SpriteDirection = "up";
  private currentState: AnimationState = "idle";
  private isFlipped: boolean = false;
  private _isDashing: boolean = false;
  
  // Dash glow aura effect
  private glowMesh: THREE.Mesh | null = null;
  private glowScene: THREE.Scene | null = null;

  private currentFrame = 0;
  private frameTime = 0;
  private totalFrames: number;

  private lastPosition: THREE.Vector3 = new THREE.Vector3();
  private velocity: THREE.Vector3 = new THREE.Vector3();
  private positionInitialized = false;

  constructor(
    scene: THREE.Scene,
    camera: THREE.Camera,
    config: DirectionalSpriteConfig = {},
    dioramaCamera?: DioramaCamera
  ) {
    this.camera = camera;
    this.dioramaCamera = dioramaCamera || null;
    this.config = { ...DEFAULT_CONFIG, ...config };
    this.totalFrames = this.config.framesX! * this.config.framesY!;

    const geometry = new THREE.PlaneGeometry(
      this.config.width!,
      this.config.height!
    );

    const material = new THREE.MeshStandardMaterial({
      transparent: true,
      alphaTest: 0.5,
      side: THREE.DoubleSide,
    });

    this.mesh = new THREE.Mesh(geometry, material);
    this.mesh.castShadow = true;
    this.mesh.receiveShadow = false;
    this.mesh.userData.type = "directional_sprite";
    this.mesh.userData.label = this.config.label;

    this.mesh.position.y = this.config.height! / 2 + this.config.groundOffset!;

    this.createShadow(scene);
    this.createGlowMesh(scene);
    scene.add(this.mesh);
  }

  private createShadow(scene: THREE.Scene): void {
    const shadowGeometry = new THREE.CircleGeometry(
      this.config.width! * 0.4,
      16
    );
    const shadowMaterial = new THREE.MeshBasicMaterial({
      color: 0x000000,
      transparent: true,
      opacity: 0.3,
      depthWrite: false,
    });

    this.shadow = new THREE.Mesh(shadowGeometry, shadowMaterial);
    this.shadow.rotation.x = -Math.PI / 2;
    this.shadow.position.y = 0.01;
    this.shadow.renderOrder = -1;

    scene.add(this.shadow);
  }

  /** Create a glow mesh for the dash "reverse bokeh" effect */
  private createGlowMesh(scene: THREE.Scene): void {
    this.glowScene = scene;
    
    // Create a soft radial gradient texture procedurally
    const size = 128;
    const canvas = document.createElement('canvas');
    canvas.width = size;
    canvas.height = size;
    const ctx = canvas.getContext('2d')!;
    
    // Radial gradient from white center to transparent edges
    const gradient = ctx.createRadialGradient(
      size / 2, size / 2, 0,
      size / 2, size / 2, size / 2
    );
    gradient.addColorStop(0, 'rgba(255, 255, 255, 0.8)');
    gradient.addColorStop(0.3, 'rgba(255, 255, 255, 0.4)');
    gradient.addColorStop(0.6, 'rgba(255, 255, 255, 0.15)');
    gradient.addColorStop(1, 'rgba(255, 255, 255, 0)');
    
    ctx.fillStyle = gradient;
    ctx.fillRect(0, 0, size, size);
    
    const glowTexture = new THREE.CanvasTexture(canvas);
    glowTexture.needsUpdate = true;
    
    // Slightly larger than the sprite for glow effect
    const glowGeometry = new THREE.PlaneGeometry(
      this.config.width! * 1.6,
      this.config.height! * 1.4
    );

    // Soft white glow material with additive blending and radial texture
    const glowMaterial = new THREE.MeshBasicMaterial({
      map: glowTexture,
      transparent: true,
      opacity: 0,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide
    });

    this.glowMesh = new THREE.Mesh(glowGeometry, glowMaterial);
    this.glowMesh.renderOrder = -0.5; // Render behind sprite but above shadow
    this.glowMesh.visible = false;
    
    scene.add(this.glowMesh);
  }

  async loadTextures(characterPath: string = "/sprites/thief/"): Promise<void> {
    const loader = new THREE.TextureLoader();

    const loadTexture = (filename: string): Promise<THREE.Texture> => {
      return new Promise((resolve, reject) => {
        loader.load(
          characterPath + filename,
          (texture) => {
            texture.magFilter = THREE.NearestFilter;
            texture.minFilter = THREE.NearestFilter;
            texture.colorSpace = THREE.SRGBColorSpace;
            resolve(texture);
          },
          undefined,
          reject
        );
      });
    };

    const [
      idleDown,
      idleRight,
      idleUp,
      walkDown,
      walkRight,
      walkUp,
      runDown,
      runRight,
      runUp,
      dashSheet,
    ] = await Promise.all([
      loadTexture("thief-iso_idle_down-v1.png"),
      loadTexture("thief-iso_idle_right-v1.png"),
      loadTexture("thief-iso_idle_up-v1.png"),
      loadTexture("thief-iso_walk_down-v1.png"),
      loadTexture("thief-iso_walk_right-v1.png"),
      loadTexture("thief-iso_walk_up-v1.png"),
      loadTexture("thief-iso_run_down-v1.png"),
      loadTexture("thief-iso_run_right-v1.png"),
      loadTexture("thief-iso_run_up-v1.png"),
      loadTexture("thief-dash-sheet.png"),
    ]);

    this.textures = {
      idle: {
        down: idleDown,
        right: idleRight,
        up: idleUp,
      },
      walk: {
        down: walkDown,
        right: walkRight,
        up: walkUp,
      },
      run: {
        down: runDown,
        right: runRight,
        up: runUp,
      },
      dash: dashSheet,
    };

    this.applyCurrentTexture();
  }

  private applyCurrentTexture(): void {
    if (!this.textures) return;

    const material = this.mesh.material as THREE.MeshStandardMaterial;

    // Dash uses a special 2x2 spritesheet (direction-independent)
    if (this.currentState === 'dash') {
      const texture = this.textures.dash;
      const textureChanged = material.map !== texture;
      const needsFlip = this.currentDirection === 'left';
      const flipChanged = this.isFlipped !== needsFlip;
      
      if (textureChanged || flipChanged) {
        material.map = texture;
        this.isFlipped = needsFlip;
        // Dash sheet is 2x2 grid - flip horizontally for left direction
        if (needsFlip) {
          texture.repeat.set(-1 / 2, 1 / 2);
        } else {
          texture.repeat.set(1 / 2, 1 / 2);
        }
        material.needsUpdate = true;
        if (textureChanged) {
          this.currentFrame = 0;
          this.frameTime = 0;
        }
      }
      this.updateFrameOffset();
      return;
    }

    const stateTextures = this.textures[this.currentState];

    let texture: THREE.Texture;
    let needsFlip = false;

    if (this.currentDirection === "left") {
      texture = stateTextures.right;
      needsFlip = true;
    } else {
      texture = stateTextures[this.currentDirection];
    }

    const textureChanged = material.map !== texture;
    const flipChanged = this.isFlipped !== needsFlip;

    if (textureChanged || flipChanged) {
      material.map = texture;
      this.isFlipped = needsFlip;

      const framesX = this.config.framesX!;
      const framesY = this.config.framesY!;

      if (needsFlip) {
        texture.repeat.set(-1 / framesX, 1 / framesY);
      } else {
        texture.repeat.set(1 / framesX, 1 / framesY);
      }

      material.needsUpdate = true;

      // Reset animation on state/direction change
      if (textureChanged) {
        this.currentFrame = 0;
        this.frameTime = 0;
      }

      // Apply initial frame offset
      this.updateFrameOffset();
    }
  }

  private updateFrameOffset(): void {
    const material = this.mesh.material as THREE.MeshStandardMaterial;
    if (!material.map) return;

    // Dash uses 2x2 grid with 4 frames
    if (this.currentState === 'dash') {
      const frameX = this.currentFrame % 2;
      const frameY = Math.floor(this.currentFrame / 2);
      if (this.isFlipped) {
        material.map.offset.x = (frameX + 1) / 2;
      } else {
        material.map.offset.x = frameX / 2;
      }
      material.map.offset.y = 1 - (frameY + 1) / 2;
      return;
    }

    const framesX = this.config.framesX!;
    const framesY = this.config.framesY!;

    const frameX = this.currentFrame % framesX;
    const frameY = Math.floor(this.currentFrame / framesX);

    if (this.isFlipped) {
      material.map.offset.x = (frameX + 1) / framesX;
    } else {
      material.map.offset.x = frameX / framesX;
    }
    material.map.offset.y = 1 - (frameY + 1) / framesY;
  }

  private getCameraAngle(): number {
    if (this.dioramaCamera) {
      const forward = this.dioramaCamera.getForwardDirection();
      return Math.atan2(forward.x, forward.z);
    }
    // Fallback: extract from camera
    const forward = new THREE.Vector3();
    this.camera.getWorldDirection(forward);
    forward.y = 0;
    forward.normalize();
    return Math.atan2(forward.x, forward.z);
  }

  /**
   * Set direction based on raw WASD input for 8-directional sprite rendering
   * Pure cardinals: W=up, S=down, A=left, D=right
   * Diagonals: Use horizontal animations (left/right) for more natural look
   */
  setDirectionFromInput(w: boolean, s: boolean, a: boolean, d: boolean): void {
    // If no input, keep current direction
    if (!w && !s && !a && !d) return;
    
    // Determine which axes have input
    const hasVertical = w || s;
    const hasHorizontal = a || d;
    
    // Pure vertical movement (no horizontal input)
    if (hasVertical && !hasHorizontal) {
      const newDir = w ? 'up' : 'down';
      if (this.currentDirection !== newDir) {
        this.currentDirection = newDir;
        this.applyCurrentTexture();
      }
      return;
    }
    
    // Pure horizontal OR diagonal movement - use horizontal animations
    // This gives 8-directional feel: up-left, up-right, down-left, down-right all use left/right sprites
    if (hasHorizontal) {
      // Prioritize the horizontal direction
      const newDir = d ? 'right' : 'left';
      if (this.currentDirection !== newDir) {
        this.currentDirection = newDir;
        this.applyCurrentTexture();
      }
      return;
    }
  }

  private velocityToDirection(vx: number, vz: number): SpriteDirection {
    const threshold = 0.01;
    if (Math.abs(vx) < threshold && Math.abs(vz) < threshold) {
      return this.currentDirection;
    }

    // Transform world velocity to camera-relative (screen-space)
    const cameraAngle = this.getCameraAngle();
    const cos = Math.cos(-cameraAngle);
    const sin = Math.sin(-cameraAngle);

    const screenX = vx * cos - vz * sin; // Screen-right
    const screenZ = vx * sin + vz * cos; // Screen-forward (into screen = up)

    if (Math.abs(screenX) > Math.abs(screenZ)) {
      return screenX > 0 ? "left" : "right";
    } else {
      // screenZ > 0 means moving into screen = show front (down sprite)
      // screenZ < 0 means moving out of screen = show back (up sprite)
      return screenZ > 0 ? "down" : "up";
    }
  }

  private speedToState(speed: number): AnimationState {
    // Dash state is controlled externally via setDashing()
    if (this._isDashing) {
      return "dash";
    }
    if (speed < this.config.walkSpeedThreshold!) {
      return "idle";
    } else if (speed >= this.config.runSpeedThreshold!) {
      return "run";
    } else {
      return "walk";
    }
  }

  /** Set the dashing state (controlled externally by game logic) */
  setDashing(isDashing: boolean): void {
    this._isDashing = isDashing;
    if (isDashing) {
      this.currentState = "dash";
      this.applyCurrentTexture();
      // Show glow aura
      if (this.glowMesh) {
        this.glowMesh.visible = true;
        (this.glowMesh.material as THREE.MeshBasicMaterial).opacity = 0.4;
      }
    } else {
      // Hide glow aura
      if (this.glowMesh) {
        this.glowMesh.visible = false;
        (this.glowMesh.material as THREE.MeshBasicMaterial).opacity = 0;
      }
    }
  }

  update(deltaTime: number): void {
    // Billboard rotation (face camera on Y axis only)
    const spritePos = this.mesh.position.clone();
    const cameraPos = this.camera.position.clone();
    spritePos.y = 0;
    cameraPos.y = 0;

    const direction = cameraPos.sub(spritePos).normalize();
    const angle = Math.atan2(direction.x, direction.z);
    this.mesh.rotation.y = angle;

    // Update shadow position
    if (this.shadow) {
      this.shadow.position.x = this.mesh.position.x;
      this.shadow.position.z = this.mesh.position.z;
    }

    // Update glow mesh position and rotation to match sprite
    if (this.glowMesh && this.glowMesh.visible) {
      this.glowMesh.position.copy(this.mesh.position);
      this.glowMesh.rotation.copy(this.mesh.rotation);
      // Pulse opacity for ethereal effect
      const pulse = 0.3 + Math.sin(Date.now() * 0.015) * 0.15;
      (this.glowMesh.material as THREE.MeshBasicMaterial).opacity = pulse;
    }

    // Calculate velocity from position change
    const currentPos = this.getPosition();

    if (!this.positionInitialized) {
      this.lastPosition.copy(currentPos);
      this.positionInitialized = true;
    }

    const dt = Math.max(deltaTime, 0.001);
    this.velocity.subVectors(currentPos, this.lastPosition).divideScalar(dt);
    this.lastPosition.copy(currentPos);

    // Determine state from velocity (direction is set externally via setDirectionFromInput)
    const speed = Math.sqrt(this.velocity.x ** 2 + this.velocity.z ** 2);
    const newState = this.speedToState(speed);

    // Update state if changed
    if (newState !== this.currentState) {
      this.currentState = newState;
      this.applyCurrentTexture();
    }

    // Update animation frames
    this.updateAnimation(deltaTime);
  }

  private updateAnimation(deltaTime: number): void {
    if (!this.textures) return;

    const { frameRate } = this.config;

    // Adjust frame rate based on animation state
    let effectiveFrameRate = frameRate!;
    let totalFramesForState = this.totalFrames;

    if (this.currentState === "dash") {
      // Dash has 4 frames in 2x2 grid. Use configurable multiplier so we can slow it for debugging.
      const mult = this.config.dashFrameRateMultiplier ?? 1.0;
      effectiveFrameRate = frameRate! * mult;
      totalFramesForState = 4;
    } else if (this.currentState === "run") {
      effectiveFrameRate = frameRate! * 1.5;
    } else if (this.currentState === "idle") {
      effectiveFrameRate = frameRate! * 0.8;
    }


    this.frameTime += deltaTime;

    if (this.frameTime >= 1 / effectiveFrameRate) {
      this.frameTime -= 1 / effectiveFrameRate;
      this.currentFrame = (this.currentFrame + 1) % totalFramesForState;
      this.updateFrameOffset();
    }
  }

  setPosition(x: number, y: number, z: number): void {
    this.mesh.position.x = x;
    this.mesh.position.y =
      y + this.config.height! / 2 + this.config.groundOffset!;
    this.mesh.position.z = z;

    if (this.shadow) {
      this.shadow.position.x = x;
      this.shadow.position.z = z;
    }
  }

  getPosition(): THREE.Vector3 {
    return new THREE.Vector3(
      this.mesh.position.x,
      this.mesh.position.y -
        this.config.height! / 2 -
        this.config.groundOffset!,
      this.mesh.position.z
    );
  }

  setScale(scale: number): void {
    this.mesh.scale.set(scale, scale, 1);
    if (this.shadow) {
      this.shadow.scale.set(scale, scale, 1);
    }
  }

  /**
   * Adjust dash frame-rate multiplier at runtime.
   * Values <1 slow the dash animation; values >1 speed it up.
   */
  setDashFrameRateMultiplier(mult: number): void {
    this.config.dashFrameRateMultiplier = mult;
  }

  destroy(scene: THREE.Scene): void {
    scene.remove(this.mesh);
    if (this.shadow) {
      scene.remove(this.shadow);
    }
    if (this.glowMesh) {
      scene.remove(this.glowMesh);
      this.glowMesh.geometry.dispose();
      (this.glowMesh.material as THREE.MeshBasicMaterial).dispose();
    }

    const material = this.mesh.material as THREE.MeshStandardMaterial;
    if (material.map) {
      material.map.dispose();
    }
    material.dispose();
    this.mesh.geometry.dispose();

    if (this.textures) {
      // Dispose directional textures (idle, walk, run)
      (['idle', 'walk', 'run'] as const).forEach((state) => {
        const stateTextures = this.textures![state];
        stateTextures.up?.dispose();
        stateTextures.down?.dispose();
        stateTextures.right?.dispose();
      });
      // Dispose dash texture
      this.textures.dash?.dispose();
    }
  }
}
