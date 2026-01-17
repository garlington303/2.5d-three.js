// ============================================================================
// ENVIRONMENT - Floors, walls, props, and lighting for 2.5D scene
// ============================================================================
// Creates the diorama stage for billboarded sprites to inhabit
// ============================================================================

import * as THREE from 'three';
import { loadGLB, loadOBJ } from './ModelLoader';
import { SpriteExtractor, TX_PLANT_REGIONS, TX_PROPS_REGIONS, ExtractedSprite } from './SpriteExtractor';

export class Environment {
  scene: THREE.Scene;
  groundGroup: THREE.Group;
  wallGroup: THREE.Group;
  propGroup: THREE.Group;
  levelGroup: THREE.Group;
  
  // Sprite extraction
  private spriteExtractor: SpriteExtractor = new SpriteExtractor();
  private spriteBillboards: THREE.Mesh[] = [];
  
  // Materials (reusable)
  materials: {
    floor: THREE.MeshStandardMaterial;
    wall: THREE.MeshStandardMaterial;
    wallTop: THREE.MeshStandardMaterial;
  };

  constructor(scene: THREE.Scene) {
    this.scene = scene;
    
    // Create groups for organization
    this.groundGroup = new THREE.Group();
    this.groundGroup.name = 'ground';
    this.scene.add(this.groundGroup);
    
    this.wallGroup = new THREE.Group();
    this.wallGroup.name = 'walls';
    this.scene.add(this.wallGroup);
    
    this.propGroup = new THREE.Group();
    this.propGroup.name = 'props';
    this.scene.add(this.propGroup);

    this.levelGroup = new THREE.Group();
    this.levelGroup.name = 'level';
    this.scene.add(this.levelGroup);

    // Setup materials
    this.materials = this.createMaterials();
    
    // Build default environment
    this.createLighting();
    // Build a simple default ground plane for play/testing
    this.createGround();
    // Load and place sprite-based props (trees, bushes, stones, etc.)
    this.populateSpriteProps();
    // Decorative props/walls remain optional
    // this.createWalls();
    // this.createProps();
  }

  /**
   * Create reusable materials
   */
  private createMaterials() {
    return {
      floor: new THREE.MeshStandardMaterial({
        color: 0x3d3d5c,
        roughness: 0.9,
        metalness: 0.1
      }),
      wall: new THREE.MeshStandardMaterial({
        color: 0x4a4a6a,
        roughness: 0.8,
        metalness: 0.05
      }),
      wallTop: new THREE.MeshStandardMaterial({
        color: 0x5a5a7a,
        roughness: 0.7,
        metalness: 0.1
      })
    };
  }

  /**
   * Setup scene lighting for that HD-2D look
   */
  private createLighting(): void {
    // Ambient light - stronger fill to brighten generated dungeons
    const ambient = new THREE.AmbientLight(0xffffff, 1.8);
    this.scene.add(ambient);

    // Main directional light - sun/key light (warmer)
    const mainLight = new THREE.DirectionalLight(0xfff1dd, 2.4);
    mainLight.position.set(12, 24, 10);
    mainLight.castShadow = true;
    mainLight.shadow.mapSize.width = 2048;
    mainLight.shadow.mapSize.height = 2048;
    mainLight.shadow.camera.near = 1;
    mainLight.shadow.camera.far = 50;
    mainLight.shadow.camera.left = -20;
    mainLight.shadow.camera.right = 20;
    mainLight.shadow.camera.top = 20;
    mainLight.shadow.camera.bottom = -20;
    mainLight.shadow.bias = -0.0005;
    this.scene.add(mainLight);
    
    // Fill light - soft cool fill from opposite side (increase to brighten)
    const fillLight = new THREE.DirectionalLight(0x99aaff, 1.2);
    fillLight.position.set(-18, 18, -12);
    this.scene.add(fillLight);
    
    // Rim light - subtle back rim
    const rimLight = new THREE.DirectionalLight(0xffffee, 0.5);
    rimLight.position.set(0, 6, -15);
    this.scene.add(rimLight);
    
    // Hemisphere light - sky/ground color gradient
    const hemiLight = new THREE.HemisphereLight(0x9999cc, 0x666655, 0.5);
    this.scene.add(hemiLight);

    // Sun (warm directional light) - extra warmth and fill for distant lighting
    const sun = new THREE.DirectionalLight(0xfff1b5, 1.6);
    sun.position.set(30, 50, -40);
    sun.castShadow = true;
    sun.shadow.mapSize.width = 2048;
    sun.shadow.mapSize.height = 2048;
    sun.shadow.camera.near = 1;
    sun.shadow.camera.far = 200;
    const d = 60;
    sun.shadow.camera.left = -d;
    sun.shadow.camera.right = d;
    sun.shadow.camera.top = d;
    sun.shadow.camera.bottom = -d;
    sun.shadow.bias = -0.0006;
    this.scene.add(sun);

    // Small warm fill near scene center to reduce harsh drop shadows at spawn
    const centerWarm = new THREE.PointLight(0xffcc88, 1.0, 60, 2);
    centerWarm.position.set(0, 6, 0);
    centerWarm.castShadow = true;
    centerWarm.shadow.mapSize.width = 1024;
    centerWarm.shadow.mapSize.height = 1024;
    this.scene.add(centerWarm);

    // Simple visual sun mesh placed far away (non-shadow-casting)
    const sunGeo = new THREE.SphereGeometry(3, 16, 16);
    const sunMat = new THREE.MeshBasicMaterial({ color: 0xfff1b5 });
    const sunMesh = new THREE.Mesh(sunGeo, sunMat);
    sunMesh.position.copy(sun.position);
    sunMesh.userData.isDecor = true;
    sunMesh.renderOrder = 999; // render last
    this.scene.add(sunMesh);
  }

  /**
   * Create ground plane with grid pattern
   */
  private createGround(): void {
    // Large ground plane
    const groundGeometry = new THREE.PlaneGeometry(50, 50);

    // We'll try to extract a single green grass tile from the tileset image
    // and use that tile as a repeating texture so the tileset layout isn't used as one huge image.
    const loader = new THREE.TextureLoader();

    // Start with a fallback material while the tileset is processed asynchronously
    const fallbackMat = new THREE.MeshStandardMaterial({
      color: 0x738a3b,
      roughness: 0.9,
      metalness: 0.05
    });
    const ground = new THREE.Mesh(groundGeometry, fallbackMat);
    ground.rotation.x = -Math.PI / 2;
    ground.receiveShadow = true;
    ground.position.y = 0;
    // Mark as level geometry and add to levelGroup so raycasts work
    ground.userData.isLevelGeometry = true;
    ground.userData.type = 'ground';
    this.levelGroup.add(ground);

    // Grid overlay for visual reference (kept subtle)
    const gridHelper = new THREE.GridHelper(50, 25, 0x2a4a2a, 0x243824);
    gridHelper.position.y = 0.01;
    (gridHelper.material as THREE.Material).opacity = 0.15;
    (gridHelper.material as THREE.Material).transparent = true;
    this.groundGroup.add(gridHelper);
    // Remove the old tiled plane overlay so the grass texture shows cleanly
    // this.createFloorTiles();

    // Asynchronously load the tileset and assemble a larger procedurally-generated
    // ground texture by sampling random 16×16 tiles from the image.
    loader.load('/textures/Texture/TX Tileset Grass.png', (tex) => {
      try {
        const img = tex.image as HTMLImageElement;
        const tilePx = 16; // tiles are 16×16 px
        const cols = Math.max(1, Math.floor(img.width / tilePx));
        const rows = Math.max(1, Math.floor(img.height / tilePx));

        // Determine how many tiles we want across the ground plane
        const groundSize = 50; // world units (matches plane size)
        const tileWorldSize = 2; // world units per tile (tweakable)
        const tilesX = Math.max(4, Math.ceil(groundSize / tileWorldSize));
        const tilesY = tilesX; // square grid

        // Source canvas for sampling tiles
        const src = document.createElement('canvas');
        src.width = img.width;
        src.height = img.height;
        const sctx = src.getContext('2d')!;
        sctx.drawImage(img, 0, 0);

        // Output canvas that will be used as a texture for the ground
        const out = document.createElement('canvas');
        out.width = tilesX * tilePx;
        out.height = tilesY * tilePx;
        const octx = out.getContext('2d')!;

        // Fill the output by randomly sampling tiles from the tileset.
        for (let y = 0; y < tilesY; y++) {
          for (let x = 0; x < tilesX; x++) {
            const tx = Math.floor(Math.random() * cols);
            const ty = Math.floor(Math.random() * rows);
            octx.drawImage(
              img,
              tx * tilePx,
              ty * tilePx,
              tilePx,
              tilePx,
              x * tilePx,
              y * tilePx,
              tilePx,
              tilePx
            );
          }
        }

        // Create the texture from the assembled canvas
        const assembled = new THREE.CanvasTexture(out);
        assembled.wrapS = assembled.wrapT = THREE.RepeatWrapping;
        // We match the tiling to the plane by keeping texture repeat at 1, since
        // the canvas already represents the tiled ground.
        assembled.repeat.set(1, 1);
        assembled.magFilter = THREE.NearestFilter;
        assembled.minFilter = THREE.NearestMipMapNearestFilter;
        try { (assembled as any).encoding = (THREE as any).sRGBEncoding || THREE.LinearEncoding; } catch (e) { /* ignore */ }

        const mat = new THREE.MeshStandardMaterial({ map: assembled, roughness: 0.92, metalness: 0.03 });
        ground.material = mat;
        ground.material.needsUpdate = true;
      } catch (err) {
        console.warn('Failed to assemble random ground from tileset, leaving fallback material.', err);
      }
    }, undefined, (err) => {
      console.warn('Failed to load tileset for ground:', err);
    });
  }

  /**
   * Create floor tile pattern
   */
  private createFloorTiles(): void {
    const tileGeometry = new THREE.PlaneGeometry(2, 2);
    const tileMaterial = new THREE.MeshStandardMaterial({
      color: 0x4a4a6a,
      roughness: 0.85,
      metalness: 0.05
    });
    
    // Create alternating tile pattern
    for (let x = -12; x <= 12; x += 2) {
      for (let z = -12; z <= 12; z += 2) {
        if ((Math.abs(x) + Math.abs(z)) % 4 === 0) {
          const tile = new THREE.Mesh(tileGeometry, tileMaterial);
          tile.rotation.x = -Math.PI / 2;
          tile.position.set(x, 0.02, z);
          tile.receiveShadow = true;
          this.groundGroup.add(tile);
        }
      }
    }
  }

  /**
   * Create boundary walls
   */
  private createWalls(): void {
    const wallHeight = 3;
    const wallThickness = 0.5;
    const arenaSize = 15;
    
    // Wall positions: [x, z, width, depth, rotation]
    const walls = [
      // North wall
      { x: 0, z: -arenaSize, w: arenaSize * 2 + wallThickness, d: wallThickness, r: 0 },
      // South wall
      { x: 0, z: arenaSize, w: arenaSize * 2 + wallThickness, d: wallThickness, r: 0 },
      // East wall
      { x: arenaSize, z: 0, w: wallThickness, d: arenaSize * 2, r: 0 },
      // West wall
      { x: -arenaSize, z: 0, w: wallThickness, d: arenaSize * 2, r: 0 },
    ];
    
    walls.forEach(wall => {
      this.createWall(wall.x, wall.z, wall.w, wallHeight, wall.d);
    });
    
    // Add some interior walls for visual interest
    this.createWall(5, -5, 4, wallHeight, wallThickness);
    this.createWall(-6, 4, wallThickness, wallHeight, 5);
  }

  /**
   * Create a single wall segment
   */
  private createWall(x: number, z: number, width: number, height: number, depth: number): void {
    // Main wall body
    const wallGeometry = new THREE.BoxGeometry(width, height, depth);
    const wall = new THREE.Mesh(wallGeometry, this.materials.wall);
    wall.position.set(x, height / 2, z);
    wall.castShadow = true;
    wall.receiveShadow = true;
    wall.userData.type = 'wall';
    wall.userData.isCollisionMesh = true;
    this.wallGroup.add(wall);
    
    // Wall cap (slightly different color for depth)
    const capGeometry = new THREE.BoxGeometry(width + 0.1, 0.2, depth + 0.1);
    const cap = new THREE.Mesh(capGeometry, this.materials.wallTop);
    cap.position.set(x, height + 0.1, z);
    cap.castShadow = true;
    this.wallGroup.add(cap);
  }

  /**
   * Create decorative props
   */
  private createProps(): void {
    // Pillars
    this.createPillar(-8, -8);
    this.createPillar(8, -8);
    this.createPillar(-8, 8);
    this.createPillar(8, 8);
    
    // Some crates/boxes — replace two placeholders with Dungeon chests if available
    // Chest at near room center
    this.addStaticModel('/models/dungeon/Dungeon-Chest.glb', 3, 7, 1).catch(() => this.addStaticModel('/models/crate.glb', 3, 7, 1).catch(() => this.createCrate(3, 7)));
    // Secondary crate remains (fallback to old crate)
    this.addStaticModel('/models/crate.glb', 4, 7.5, 1).catch(() => this.createCrate(4, 7.5));
    // Chest near opposite corner
    this.addStaticModel('/models/dungeon/Dungeon-Chest.glb', -10, 2, 1).catch(() => this.createCrate(-10, 2));
    
    // Barrel
    this.addStaticModel('/models/barrel.glb', -3, -10, 1).catch(() => this.createBarrel(-3, -10));
    this.addStaticModel('/models/barrel.glb', -4.5, -9.5, 1).catch(() => this.createBarrel(-4.5, -9.5));
    
    // Torch/light sources
    this.createTorchLight(-14, 0, 0xffaa44);
    this.createTorchLight(14, 0, 0xffaa44);
    this.createTorchLight(0, -14, 0x44aaff);
    this.createTorchLight(0, 14, 0x44aaff);
  }

  /**
   * Try to load a GLB model and add it to the prop group. Rejects if loading fails.
   */
  async addStaticModel(url: string, x: number, z: number, scale: number = 1, rotationY: number = 0): Promise<void> {
    try {
      const group = await loadGLB(url);
      // Apply scale/rotation first so bounding box reflects final size
      group.scale.setScalar(scale);
      group.rotation.y = rotationY;

      // Compute bounding box and shift model so its bottom sits at y=0
      const bbox = new THREE.Box3().setFromObject(group);
      if (bbox && bbox.isEmpty() === false) {
        const minY = bbox.min.y;
        // Move the group up by -minY so the lowest point is at y=0
        group.position.y = -minY;
      } else {
        group.position.y = 0;
      }

      // Finally set X/Z position
      group.position.x = x;
      group.position.z = z;

      group.traverse((node: any) => {
        if (node.isMesh) {
          node.castShadow = true;
          node.receiveShadow = true;
          if (node.material) node.material.needsUpdate = true;
        }
      });

      this.propGroup.add(group);
    } catch (err) {
      // Propagate error so caller can fallback
      console.warn(`Failed to load model ${url}:`, err);
      return Promise.reject(err);
    }
  }

  /**
   * Load an OBJ level as the main play area.
   * Returns the collision meshes for physics/raycasting.
   */
  async loadLevel(objUrl: string, mtlUrl?: string, scale: number = 1): Promise<THREE.Mesh[]> {
    // Clear existing level geometry
    while (this.levelGroup.children.length > 0) {
      const child = this.levelGroup.children[0];
      this.levelGroup.remove(child);
    }

    try {
      const group = await loadOBJ(objUrl, mtlUrl);

      // Apply scale
      group.scale.setScalar(scale);

      // Collect collision meshes and enable shadows
      const colliders: THREE.Mesh[] = [];
      group.traverse((node: any) => {
        if (node.isMesh) {
          node.castShadow = true;
          node.receiveShadow = true;
          node.userData.isLevelGeometry = true;
          colliders.push(node);

          // Apply a default material if none exists
          if (!node.material || (node.material as THREE.Material).name === '') {
            node.material = new THREE.MeshStandardMaterial({
              color: 0x666688,
              roughness: 0.8,
              metalness: 0.1
            });
          }

          // Ensure materials render both sides (some OBJ pieces have inward-facing normals)
          try {
            if (node.material) {
              (node.material as any).side = THREE.DoubleSide;
              (node.material as any).needsUpdate = true;
            }
          } catch (e) {
            // ignore if material not mutable
          }

          // Recompute normals when possible to avoid lighting artifacts from flipped normals
          try {
            if (node.geometry && typeof node.geometry.computeVertexNormals === 'function') {
              node.geometry.computeVertexNormals();
            }
          } catch (e) {
            // ignore geometry errors
          }
          // Normalize normal attribute to avoid shading artifacts
          try {
            const geom = node.geometry as THREE.BufferGeometry;
            if (geom && geom.getAttribute) {
              const normals = geom.getAttribute('normal');
              if (normals) {
                for (let i = 0; i < normals.count; i++) {
                  const x = normals.getX(i);
                  const y = normals.getY(i);
                  const z = normals.getZ(i);
                  const len = Math.sqrt(x * x + y * y + z * z) || 1e-6;
                  normals.setXYZ(i, x / len, y / len, z / len);
                }
                normals.needsUpdate = true;
              }
            }
          } catch (e) {
            // ignore
          }
        }
      });

      this.levelGroup.add(group);
      console.log(`Level loaded: ${objUrl} with ${colliders.length} collision meshes`);
      return colliders;
    } catch (err) {
      console.error(`Failed to load level ${objUrl}:`, err);
      return [];
    }
  }

  /**
   * Get all level collision meshes for raycasting
   */
  getLevelColliders(): THREE.Mesh[] {
    const colliders: THREE.Mesh[] = [];
    this.levelGroup.traverse((node: any) => {
      if (node.isMesh && node.userData.isLevelGeometry) {
        colliders.push(node);
      }
    });
    return colliders;
  }

  /**
   * Procedurally generate a dungeon using modular assets and add to the level group.
   * Returns the added group so caller can keep a reference.
   */
  async generateDungeon(width: number = 32, height: number = 24, tileScale: number = 0.05): Promise<THREE.Group | null> {
    // Deprecated: procedural dungeon generation removed. Keep method for compatibility.
    console.warn('generateDungeon: procedural generator disabled in this build.');
    return null;
  }

  /**
   * Create a pillar
   */
  private createPillar(x: number, z: number): void {
    const pillarGeometry = new THREE.CylinderGeometry(0.5, 0.6, 4, 8);
    const pillarMaterial = new THREE.MeshStandardMaterial({
      color: 0x6a6a8a,
      roughness: 0.7,
      metalness: 0.1
    });
    
    const pillar = new THREE.Mesh(pillarGeometry, pillarMaterial);
    pillar.position.set(x, 2, z);
    pillar.castShadow = true;
    pillar.receiveShadow = true;
    pillar.userData.type = 'pillar';
    pillar.userData.isCollisionMesh = true;
    this.propGroup.add(pillar);
    
    // Pillar base
    const baseGeometry = new THREE.CylinderGeometry(0.7, 0.8, 0.3, 8);
    const base = new THREE.Mesh(baseGeometry, pillarMaterial);
    base.position.set(x, 0.15, z);
    base.castShadow = true;
    this.propGroup.add(base);
    
    // Pillar cap
    const capGeometry = new THREE.CylinderGeometry(0.6, 0.5, 0.3, 8);
    const cap = new THREE.Mesh(capGeometry, pillarMaterial);
    cap.position.set(x, 4.15, z);
    cap.castShadow = true;
    this.propGroup.add(cap);
  }

  /**
   * Create a crate
   */
  private createCrate(x: number, z: number): void {
    const size = 0.8 + Math.random() * 0.4;
    const crateGeometry = new THREE.BoxGeometry(size, size, size);
    const crateMaterial = new THREE.MeshStandardMaterial({
      color: 0x8b6914,
      roughness: 0.9,
      metalness: 0
    });
    
    const crate = new THREE.Mesh(crateGeometry, crateMaterial);
    crate.position.set(x, size / 2, z);
    crate.rotation.y = Math.random() * Math.PI;
    crate.castShadow = true;
    crate.receiveShadow = true;
    crate.userData.type = 'crate';
    crate.userData.isCollisionMesh = true;
    this.propGroup.add(crate);
  }

  /**
   * Create a barrel
   */
  private createBarrel(x: number, z: number): void {
    const barrelGeometry = new THREE.CylinderGeometry(0.4, 0.45, 1.2, 12);
    const barrelMaterial = new THREE.MeshStandardMaterial({
      color: 0x5c4033,
      roughness: 0.85,
      metalness: 0
    });
    
    const barrel = new THREE.Mesh(barrelGeometry, barrelMaterial);
    barrel.position.set(x, 0.6, z);
    barrel.castShadow = true;
    barrel.receiveShadow = true;
    barrel.userData.type = 'barrel';
    barrel.userData.isCollisionMesh = true;
    this.propGroup.add(barrel);
  }

  /**
   * Create a torch with point light
   */
  private createTorchLight(x: number, z: number, color: number = 0xffaa44): void {
    // Point light for glow
    const light = new THREE.PointLight(color, 1, 15);
    light.position.set(x, 2, z);
    light.castShadow = true;
    light.shadow.mapSize.width = 512;
    light.shadow.mapSize.height = 512;
    this.propGroup.add(light);
    
    // Visual torch stand (simple)
    const standGeometry = new THREE.CylinderGeometry(0.08, 0.1, 2, 6);
    const standMaterial = new THREE.MeshStandardMaterial({
      color: 0x333333,
      roughness: 0.9,
      metalness: 0.3
    });
    
    const stand = new THREE.Mesh(standGeometry, standMaterial);
    stand.position.set(x, 1, z);
    stand.castShadow = true;
    this.propGroup.add(stand);
    
    // Flame glow (emissive sphere)
    const flameGeometry = new THREE.SphereGeometry(0.15, 8, 8);
    const flameMaterial = new THREE.MeshStandardMaterial({
      color: color,
      emissive: color,
      emissiveIntensity: 2,
      transparent: true,
      opacity: 0.8
    });
    
    const flame = new THREE.Mesh(flameGeometry, flameMaterial);
    flame.position.set(x, 2.1, z);
    this.propGroup.add(flame);
  }

  /**
   * Load environment from JSON level data
   */
  loadFromJSON(levelData: any): void {
    // Clear existing
    this.clearWalls();
    this.clearProps();
    
    const { map, config } = levelData;
    const { width, height, tileSize = 1 } = config;
    
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        const tileType = map[y][x];
        const worldX = (x - width / 2) * tileSize;
        const worldZ = (y - height / 2) * tileSize;
        
        if (tileType === 'wall' || tileType === 1) {
          this.createWall(worldX, worldZ, tileSize, 3, tileSize);
        }
      }
    }
  }

  /**
   * Clear all walls
   */
  clearWalls(): void {
    while (this.wallGroup.children.length > 0) {
      const child = this.wallGroup.children[0];
      this.wallGroup.remove(child);
      if ((child as THREE.Mesh).geometry) {
        (child as THREE.Mesh).geometry.dispose();
      }
    }
  }

  /**
   * Clear all props
   */
  clearProps(): void {
    while (this.propGroup.children.length > 0) {
      const child = this.propGroup.children[0];
      this.propGroup.remove(child);
      if ((child as THREE.Mesh).geometry) {
        (child as THREE.Mesh).geometry.dispose();
      }
    }
  }

  /**
   * Get all collision meshes
   */
  getCollisionMeshes(): THREE.Mesh[] {
    const meshes: THREE.Mesh[] = [];
    
    this.wallGroup.traverse(obj => {
      if (obj.userData.isCollisionMesh) {
        meshes.push(obj as THREE.Mesh);
      }
    });
    
    this.propGroup.traverse(obj => {
      if (obj.userData.isCollisionMesh) {
        meshes.push(obj as THREE.Mesh);
      }
    });
    
    return meshes;
  }

  /**
   * Populate the scene with sprite-based props extracted from TX Plant and TX Props spritesheets.
   */
  private async populateSpriteProps(): Promise<void> {
    try {
      // Extract sprites from both spritesheets
      const plantSprites = await this.spriteExtractor.extractSprites(
        '/textures/Texture/TX Plant.png',
        TX_PLANT_REGIONS
      );
      const propSprites = await this.spriteExtractor.extractSprites(
        '/textures/Texture/TX Props.png',
        TX_PROPS_REGIONS
      );

      // Separate by type
      const trees = plantSprites.filter(s => s.name.startsWith('tree_'));
      const bushes = plantSprites.filter(s => s.name.startsWith('bush_'));
      const grasses = plantSprites.filter(s => s.name.startsWith('grass_'));

      const doors = propSprites.filter(s => s.name === 'door');
      const crates = propSprites.filter(s => s.name.startsWith('crate_'));
      const barrels = propSprites.filter(s => s.name === 'barrel');
      const gravestones = propSprites.filter(s => s.name.startsWith('gravestone_'));
      const statues = propSprites.filter(s => s.name.startsWith('statue_'));
      const pots = propSprites.filter(s => s.name.startsWith('pot_') || s.name.startsWith('vase_'));
      const rocks = propSprites.filter(s => s.name.startsWith('rock'));
      const misc = propSprites.filter(s => 
        ['signpost', 'bench', 'cross', 'well', 'stone_block'].includes(s.name)
      );

      // --- Place Trees around the perimeter ---
      const treePositions = [
        { x: -20, z: -18 }, { x: -15, z: -20 }, { x: -8, z: -22 },
        { x: 5, z: -20 }, { x: 12, z: -18 }, { x: 18, z: -15 },
        { x: 20, z: -8 }, { x: 22, z: 2 }, { x: 20, z: 10 },
        { x: 18, z: 18 }, { x: 10, z: 20 }, { x: 0, z: 22 },
        { x: -10, z: 20 }, { x: -18, z: 18 }, { x: -22, z: 10 },
        { x: -20, z: 0 }, { x: -22, z: -8 },
      ];
      treePositions.forEach((pos, i) => {
        const tree = trees[i % trees.length];
        this.placeSpriteAt(tree, pos.x + (Math.random() - 0.5) * 2, pos.z + (Math.random() - 0.5) * 2, 0.06);
      });

      // --- Place Bushes scattered around ---
      const bushPositions = [
        { x: -12, z: -10 }, { x: -14, z: 5 }, { x: 8, z: -12 },
        { x: 14, z: 8 }, { x: -6, z: 14 }, { x: 10, z: 14 },
        { x: -18, z: -5 }, { x: 16, z: -10 },
      ];
      bushPositions.forEach((pos, i) => {
        const bush = bushes[i % bushes.length];
        this.placeSpriteAt(bush, pos.x + (Math.random() - 0.5), pos.z + (Math.random() - 0.5), 0.04);
      });

      // --- Place grass tufts randomly ---
      for (let i = 0; i < 30; i++) {
        const grass = grasses[Math.floor(Math.random() * grasses.length)];
        const x = (Math.random() - 0.5) * 40;
        const z = (Math.random() - 0.5) * 40;
        this.placeSpriteAt(grass, x, z, 0.025);
      }

      // --- Place stone props (gravestones, statues) in a cluster ---
      const stoneClusterCenter = { x: 12, z: -5 };
      gravestones.forEach((gs, i) => {
        const angle = (i / gravestones.length) * Math.PI * 2;
        const radius = 2 + Math.random() * 2;
        this.placeSpriteAt(
          gs,
          stoneClusterCenter.x + Math.cos(angle) * radius,
          stoneClusterCenter.z + Math.sin(angle) * radius,
          0.035
        );
      });

      // Place a statue or two
      if (statues.length > 0) {
        this.placeSpriteAt(statues[0], stoneClusterCenter.x, stoneClusterCenter.z, 0.04);
        if (statues.length > 1) {
          this.placeSpriteAt(statues[1], -15, -12, 0.04);
        }
      }

      // --- Place crates and barrels near a "camp" area ---
      const campCenter = { x: -8, z: 8 };
      crates.forEach((crate, i) => {
        this.placeSpriteAt(crate, campCenter.x + i * 1.5, campCenter.z, 0.035);
      });
      barrels.forEach((barrel, i) => {
        this.placeSpriteAt(barrel, campCenter.x - 1, campCenter.z + 1.5 + i, 0.035);
      });

      // --- Place pots/vases ---
      pots.forEach((pot, i) => {
        this.placeSpriteAt(pot, campCenter.x + 3 + i * 0.8, campCenter.z + 1, 0.03);
      });

      // --- Place a door (as if leading to something) ---
      if (doors.length > 0) {
        this.placeSpriteAt(doors[0], 0, -18, 0.05);
      }

      // --- Place misc props (signpost, bench, well) ---
      misc.forEach((m, i) => {
        const positions = [
          { x: -5, z: -5 },
          { x: 5, z: 5 },
          { x: -10, z: 0 },
          { x: 10, z: -10 },
          { x: 0, z: 10 },
        ];
        const pos = positions[i % positions.length];
        this.placeSpriteAt(m, pos.x, pos.z, 0.035);
      });

      // --- Place some rocks ---
      rocks.forEach((rock, i) => {
        const x = (Math.random() - 0.5) * 35;
        const z = (Math.random() - 0.5) * 35;
        this.placeSpriteAt(rock, x, z, 0.03);
      });

      console.log(`Placed ${this.spriteBillboards.length} sprite props in scene.`);
    } catch (err) {
      console.warn('Failed to populate sprite props:', err);
    }
  }

  /**
   * Place a single extracted sprite as a billboard mesh at the given position.
   */
  private placeSpriteAt(sprite: ExtractedSprite, x: number, z: number, scale: number = 0.05): void {
    const width = sprite.width * scale;
    const height = sprite.height * scale;

    const geometry = new THREE.PlaneGeometry(width, height);
    const material = new THREE.MeshStandardMaterial({
      map: sprite.texture,
      transparent: true,
      alphaTest: 0.1,
      side: THREE.DoubleSide,
      roughness: 0.9,
      metalness: 0.0,
    });

    const mesh = new THREE.Mesh(geometry, material);
    mesh.position.set(x, height / 2, z);
    mesh.castShadow = true;
    mesh.receiveShadow = false;
    mesh.userData.type = 'spriteProp';
    mesh.userData.spriteName = sprite.name;

    // Add a simple shadow blob under the sprite
    const shadowGeo = new THREE.CircleGeometry(width * 0.4, 12);
    const shadowMat = new THREE.MeshBasicMaterial({
      color: 0x000000,
      transparent: true,
      opacity: 0.25,
      depthWrite: false,
    });
    const shadow = new THREE.Mesh(shadowGeo, shadowMat);
    shadow.rotation.x = -Math.PI / 2;
    shadow.position.set(x, 0.02, z);
    shadow.renderOrder = -1;
    this.propGroup.add(shadow);

    // Put sprite and its shadow onto a dedicated sprite layer so post-processing
    // effects that rely on scene depth (like Bokeh/DOF) can be skipped.
    mesh.layers.set(1);
    shadow.layers.set(1);

    this.propGroup.add(mesh);
    this.spriteBillboards.push(mesh);
  }

  /**
   * Update all sprite billboards to face a given camera. Call each frame.
   */
  updateSpriteBillboards(camera: THREE.Camera): void {
    for (const mesh of this.spriteBillboards) {
      // Y-axis locked billboard: only rotate around Y to face camera
      const camPos = camera.position.clone();
      const meshPos = mesh.position.clone();
      camPos.y = 0;
      meshPos.y = 0;
      const dir = camPos.sub(meshPos).normalize();
      const angle = Math.atan2(dir.x, dir.z);
      mesh.rotation.y = angle;
    }
  }
}
