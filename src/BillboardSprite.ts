// ============================================================================
// BILLBOARD SPRITE - 2D sprites that always face the camera
// ============================================================================
// Core of the 2.5D visual style - pixel art sprites in 3D space
// Features: auto-billboard, spritesheet animation, shadow casting
// ============================================================================

import * as THREE from 'three';

export interface BillboardSpriteConfig {
  // Appearance
  color?: number;
  texture?: THREE.Texture;
  width?: number;
  height?: number;
  
  // Spritesheet animation
  framesX?: number;        // Columns in spritesheet
  framesY?: number;        // Rows in spritesheet
  frameRate?: number;      // Frames per second
  
  // Billboard behavior
  lockY?: boolean;         // Only rotate on Y axis (keeps sprite upright)
  
  // Metadata
  label?: string;
}

const DEFAULT_CONFIG: BillboardSpriteConfig = {
  color: 0xffffff,
  width: 1,
  height: 2,
  framesX: 1,
  framesY: 1,
  frameRate: 8,
  lockY: true,
  label: 'sprite'
};

export class BillboardSprite {
  mesh: THREE.Mesh;
  camera: THREE.Camera;
  config: BillboardSpriteConfig;
  
  // Animation state
  currentFrame = 0;
  frameTime = 0;
  currentAnimation: string = 'idle';
  animations: Map<string, { startFrame: number; endFrame: number; loop: boolean }> = new Map();
  
  // Shadow (separate mesh below sprite)
  shadow: THREE.Mesh | null = null;

  constructor(
    scene: THREE.Scene,
    camera: THREE.Camera,
    config: BillboardSpriteConfig = {}
  ) {
    this.camera = camera;
    this.config = { ...DEFAULT_CONFIG, ...config };
    
    const { width, height, color, texture, framesX, framesY } = this.config;
    
    // Create plane geometry for sprite
    const geometry = new THREE.PlaneGeometry(width!, height!);
    
    // Create material
    let material: THREE.MeshStandardMaterial;
    
    if (texture) {
      // Setup texture for spritesheet
      texture.magFilter = THREE.NearestFilter;  // Pixel-perfect scaling
      texture.minFilter = THREE.NearestFilter;
      texture.repeat.set(1 / framesX!, 1 / framesY!);
      
      material = new THREE.MeshStandardMaterial({
        map: texture,
        transparent: true,
        alphaTest: 0.5,
        side: THREE.DoubleSide
      });
    } else {
      // Solid color placeholder
      material = new THREE.MeshStandardMaterial({
        color: color,
        transparent: true,
        opacity: 0.9,
        side: THREE.DoubleSide
      });
    }
    
    // Create mesh
    this.mesh = new THREE.Mesh(geometry, material);
    this.mesh.castShadow = true;
    this.mesh.receiveShadow = false;
    this.mesh.userData.type = 'billboard';
    this.mesh.userData.label = this.config.label;
    
    // Position sprite so bottom is at y=0
    this.mesh.position.y = height! / 2;
    
    // Create shadow blob
    this.createShadow(scene);
    
    // Add to scene
    scene.add(this.mesh);
  }

  /**
   * Create a simple blob shadow under the sprite
   */
  private createShadow(scene: THREE.Scene): void {
    const shadowGeometry = new THREE.CircleGeometry(this.config.width! * 0.4, 16);
    const shadowMaterial = new THREE.MeshBasicMaterial({
      color: 0x000000,
      transparent: true,
      opacity: 0.3,
      depthWrite: false
    });
    
    this.shadow = new THREE.Mesh(shadowGeometry, shadowMaterial);
    this.shadow.rotation.x = -Math.PI / 2;
    this.shadow.position.y = 0.01;  // Just above ground
    this.shadow.renderOrder = -1;
    
    scene.add(this.shadow);
  }

  /**
   * Update sprite to face camera (call every frame)
   */
  update(deltaTime: number = 0): void {
    if (this.config.lockY) {
      // Only rotate on Y axis - keeps sprite upright
      const spritePos = this.mesh.position.clone();
      const cameraPos = this.camera.position.clone();
      
      // Project to XZ plane
      spritePos.y = 0;
      cameraPos.y = 0;
      
      // Calculate angle to camera
      const direction = cameraPos.sub(spritePos).normalize();
      const angle = Math.atan2(direction.x, direction.z);
      
      this.mesh.rotation.y = angle;
    } else {
      // Full billboard - always face camera exactly
      this.mesh.lookAt(this.camera.position);
    }
    
    // Update shadow position
    if (this.shadow) {
      this.shadow.position.x = this.mesh.position.x;
      this.shadow.position.z = this.mesh.position.z;
    }
    
    // Update animation
    if (deltaTime > 0) {
      this.updateAnimation(deltaTime);
    }
  }

  /**
   * Set sprite world position
   */
  setPosition(x: number, y: number, z: number): void {
    this.mesh.position.x = x;
    this.mesh.position.y = y + (this.config.height! / 2);
    this.mesh.position.z = z;
    
    if (this.shadow) {
      this.shadow.position.x = x;
      this.shadow.position.z = z;
    }
  }

  /**
   * Get sprite world position (ground level)
   */
  getPosition(): THREE.Vector3 {
    return new THREE.Vector3(
      this.mesh.position.x,
      this.mesh.position.y - (this.config.height! / 2),
      this.mesh.position.z
    );
  }

  /**
   * Define an animation from spritesheet
   */
  defineAnimation(
    name: string,
    startFrame: number,
    endFrame: number,
    loop: boolean = true
  ): void {
    this.animations.set(name, { startFrame, endFrame, loop });
  }

  /**
   * Play an animation
   */
  playAnimation(name: string): void {
    if (this.currentAnimation !== name && this.animations.has(name)) {
      this.currentAnimation = name;
      const anim = this.animations.get(name)!;
      this.currentFrame = anim.startFrame;
      this.frameTime = 0;
    }
  }

  /**
   * Update spritesheet animation
   */
  private updateAnimation(deltaTime: number): void {
    if (!this.animations.has(this.currentAnimation)) return;
    
    const anim = this.animations.get(this.currentAnimation)!;
    const { framesX, framesY, frameRate } = this.config;
    
    this.frameTime += deltaTime;
    
    if (this.frameTime >= 1 / frameRate!) {
      this.frameTime = 0;
      this.currentFrame++;
      
      if (this.currentFrame > anim.endFrame) {
        if (anim.loop) {
          this.currentFrame = anim.startFrame;
        } else {
          this.currentFrame = anim.endFrame;
        }
      }
      
      // Update texture offset for current frame
      const material = this.mesh.material as THREE.MeshStandardMaterial;
      if (material.map) {
        const frameX = this.currentFrame % framesX!;
        const frameY = Math.floor(this.currentFrame / framesX!);
        
        material.map.offset.x = frameX / framesX!;
        material.map.offset.y = 1 - (frameY + 1) / framesY!;
      }
    }
  }

  /**
   * Set sprite color (for placeholder sprites)
   */
  setColor(color: number): void {
    const material = this.mesh.material as THREE.MeshStandardMaterial;
    material.color.setHex(color);
  }

  /**
   * Load texture from URL
   */
  loadTexture(url: string): Promise<void> {
    return new Promise((resolve, reject) => {
      const loader = new THREE.TextureLoader();
      loader.load(
        url,
        (texture) => {
          texture.magFilter = THREE.NearestFilter;
          texture.minFilter = THREE.NearestFilter;
          texture.repeat.set(1 / this.config.framesX!, 1 / this.config.framesY!);
          
          const material = this.mesh.material as THREE.MeshStandardMaterial;
          material.map = texture;
          material.needsUpdate = true;
          
          resolve();
        },
        undefined,
        reject
      );
    });
  }

  /**
   * Set sprite scale
   */
  setScale(scale: number): void {
    this.mesh.scale.set(scale, scale, 1);
    
    if (this.shadow) {
      this.shadow.scale.set(scale, scale, 1);
    }
  }

  /**
   * Remove sprite from scene
   */
  destroy(scene: THREE.Scene): void {
    scene.remove(this.mesh);
    if (this.shadow) {
      scene.remove(this.shadow);
    }
    
    const material = this.mesh.material as THREE.MeshStandardMaterial;
    material.dispose();
    this.mesh.geometry.dispose();
  }
}
