// ============================================================================
// ENVIRONMENT - Floors, walls, props, and lighting for 2.5D scene
// ============================================================================
// Creates the diorama stage for billboarded sprites to inhabit
// ============================================================================

import * as THREE from 'three';
import { loadGLB, loadOBJ } from './ModelLoader';

export class Environment {
  scene: THREE.Scene;
  groundGroup: THREE.Group;
  wallGroup: THREE.Group;
  propGroup: THREE.Group;
  levelGroup: THREE.Group;
  
  // Sprite billboards (tree/frame sprites)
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
    // Load and place sprite-based props (trees from individual frames)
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
        roughness: 1.0,
        metalness: 0.0
      }),
      wall: new THREE.MeshStandardMaterial({
        color: 0x4a4a6a,
        roughness: 1.0,
        metalness: 0.0
      }),
      wallTop: new THREE.MeshStandardMaterial({
        color: 0x5a5a7a,
        roughness: 1.0,
        metalness: 0.0
      })
    };
  }

  /**
   * Setup scene lighting for that HD-2D look
   */
  private createLighting(): void {
    // Ambient light - stronger fill to brighten generated dungeons
    const ambient = new THREE.AmbientLight(0xffffff, 1.5);
    this.scene.add(ambient);

    // Main directional light - sun/key light (warmer)
    const mainLight = new THREE.DirectionalLight(0xfff1dd, 1.6);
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
    const fillLight = new THREE.DirectionalLight(0x99aaff, 0.7);
    fillLight.position.set(-18, 18, -12);
    this.scene.add(fillLight);
    
    // Rim light - subtle back rim
    const rimLight = new THREE.DirectionalLight(0xffffee, 0.35);
    rimLight.position.set(0, 6, -15);
    this.scene.add(rimLight);
    
    // Hemisphere light - sky/ground color gradient
    const hemiLight = new THREE.HemisphereLight(0x9999cc, 0x666655, 0.45);
    this.scene.add(hemiLight);

    // Sun (warm directional light) - extra warmth and fill for distant lighting
    const sun = new THREE.DirectionalLight(0xfff1b5, 0.9);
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
    const centerWarm = new THREE.PointLight(0xffcc88, 0.6, 60, 2);
    centerWarm.position.set(0, 6, 0);
    centerWarm.castShadow = true;
    centerWarm.shadow.mapSize.width = 1024;
    centerWarm.shadow.mapSize.height = 1024;
    this.scene.add(centerWarm);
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
      roughness: 1.0,
      metalness: 0.0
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

        const mat = new THREE.MeshStandardMaterial({ map: assembled, roughness: 1.0, metalness: 0.0 });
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
      roughness: 1.0,
      metalness: 0.0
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
   * Clear all props
   */
  clearProps(): void {
    // Dispose of geometries, materials and textures for props
    while (this.propGroup.children.length > 0) {
      const child = this.propGroup.children[0] as any;
      this.propGroup.remove(child);
      try {
        if (child.geometry) {
          child.geometry.dispose();
        }
        if (child.material) {
          const mats = Array.isArray(child.material) ? child.material : [child.material];
          for (const m of mats) {
            try {
              if (m.map) m.map.dispose();
            } catch (e) { /* ignore */ }
            try { m.dispose(); } catch (e) { /* ignore */ }
          }
        }
      } catch (e) {
        // ignore disposal errors
      }
    }
    // Clear sprite billboard references
    this.spriteBillboards.length = 0;
  }

  /**
   * Create decorative props
   */
  private createProps(): void {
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
   * Populate the scene with individual tree-frame images found in the
   * public/textures/Texture/Extra/tree sprites/ folder. This clears previous
   * props and scatters tree billboards randomly across the ground.
   */
  private async populateSpriteProps(): Promise<void> {
    try {
      // Remove any existing props first
      this.clearProps();

      // Discover tree frame image URLs.
      const frameUrls = await this.discoverTreeFrameUrls();
      if (frameUrls.length === 0) {
        console.warn('No tree frames discovered; skipping sprite prop population.');
        return;
      }

      // Load textures for discovered frames (load lazily while placing)
      const desiredCount = 40; // how many tree props to spawn
      for (let i = 0; i < desiredCount; i++) {
        const url = frameUrls[Math.floor(Math.random() * frameUrls.length)];
        try {
          const tex = await this.loadTexture(url);
          // Random world position inside a roughly 40x40 area
          const x = (Math.random() - 0.5) * 40;
          const z = (Math.random() - 0.5) * 40;
          let scale = 0.06 + Math.random() * 0.04; // vary sizes a bit
          // Reduce tree sprite scale by 25% to better match scene
          scale *= 0.75;
          this.placeTextureAt(tex, x, z, scale, url);
        } catch (e) {
          // Skip failed textures
          console.warn('Failed to load tree frame:', url, e);
        }
      }

      console.log(`Placed ${this.spriteBillboards.length} tree-frame props in scene.`);
    } catch (err) {
      console.warn('Failed to populate sprite props:', err);
    }
  }

  /**
   * Try to discover tree-frame image URLs. Prefer a manifest file if present,
   * otherwise probe common filename patterns until several consecutive misses.
   */
  private async discoverTreeFrameUrls(): Promise<string[]> {
    const base = '/textures/Texture/Extra/tree sprites/';
    // Try manifest first
    try {
      const res = await fetch(base + 'frames.json');
      if (res.ok) {
        const list = await res.json();
        if (Array.isArray(list) && list.length > 0) {
          return list.map((f: string) => base + encodeURIComponent(f));
        }
      }
    } catch (e) {
      // ignore
    }

    // Probe filename patterns: tree_0..tree_63, tree0..tree63, frame_0..frame_63
    const patterns = ['tree_', 'tree', 'frame_', 'frame', 'sprite_'];
    const urls: string[] = [];
    for (const p of patterns) {
      let misses = 0;
      for (let i = 0; i < 64 && misses < 6; i++) {
        const name = `${p}${i}.png`;
        const url = base + name;
        try {
          const ok = await this.urlExists(url);
          if (ok) {
            urls.push(url);
            misses = 0;
          } else {
            misses++;
          }
        } catch (e) { misses++; }
      }
    }

    // Remove duplicates
    return Array.from(new Set(urls));
  }

  private async urlExists(url: string): Promise<boolean> {
    try {
      const res = await fetch(url, { method: 'HEAD' });
      return res.ok;
    } catch (e) {
      return false;
    }
  }

  private loadTexture(url: string): Promise<THREE.Texture> {
    return new Promise((resolve, reject) => {
      const loader = new THREE.TextureLoader();
      loader.load(url, (tex) => {
        tex.magFilter = THREE.NearestFilter;
        tex.minFilter = THREE.LinearMipMapLinearFilter;
        try { (tex as any).encoding = (THREE as any).sRGBEncoding || THREE.LinearEncoding; } catch (e) { /* ignore */ }
        resolve(tex);
      }, undefined, (err) => reject(err));
    });
  }

  /**
   * Place a loaded texture as a Y-locked billboard at the given x/z position.
   */
  private placeTextureAt(tex: THREE.Texture, x: number, z: number, scale: number, sourceUrl?: string): void {
    // Determine size in world units from pixel dimensions and scale
    const img = tex.image as HTMLImageElement | HTMLCanvasElement | any;
    const pxW = (img && img.width) ? img.width : 32;
    const pxH = (img && img.height) ? img.height : 32;
    const width = pxW * scale;
    const height = pxH * scale;

    const geometry = new THREE.PlaneGeometry(width, height);
    // Use alpha-tested, non-blended material so depth testing works reliably.
    const material = new THREE.MeshStandardMaterial({
      map: tex,
      transparent: false, // avoid blending; we'll use alphaTest for binary transparency
      alphaTest: 0.1,
      depthTest: true,
      depthWrite: false, // do not write sprite fragments into depth buffer
      side: THREE.DoubleSide,
      roughness: 0.9,
      metalness: 0.0,
    });

    const mesh = new THREE.Mesh(geometry, material);
    mesh.position.set(x, height / 2, z);
    mesh.castShadow = false;
    mesh.receiveShadow = false;
    mesh.userData.type = 'spriteProp';
    if (sourceUrl) mesh.userData.spriteSource = sourceUrl;
    // Per-sprite occlusion distance (player within this distance -> draw sprite on top)
    mesh.userData.occlusionDistance = 3 + Math.random() * 2; // world units
    mesh.userData.baseScale = 1.0; // Store for fade-scale effect

    const shadowGeo = new THREE.CircleGeometry(width * 0.4, 12);
    const shadowMat = new THREE.MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: 0.08, depthWrite: false });
    const shadow = new THREE.Mesh(shadowGeo, shadowMat);
    shadow.rotation.x = -Math.PI / 2;
    shadow.position.set(x, 0.02, z);
    shadow.renderOrder = -1;
    shadow.receiveShadow = false;
    this.propGroup.add(shadow);
    // Link shadow to mesh for runtime adjustments
    (mesh.userData as any).shadow = shadow;

    this.propGroup.add(mesh);
    this.spriteBillboards.push(mesh);
  }

  /**
   * Place a single extracted sprite as a billboard mesh at the given position.
   */
  private placeSpriteAt(sprite: any, x: number, z: number, scale: number = 0.05): void {
    const width = (sprite.width || 32) * scale;
    const height = (sprite.height || 32) * scale;

    const geometry = new THREE.PlaneGeometry(width, height);
    const material = new THREE.MeshStandardMaterial({
      map: sprite.texture || null,
      transparent: false,
      alphaTest: 0.1,
      depthTest: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      roughness: 0.9,
      metalness: 0.0,
    });

    const mesh = new THREE.Mesh(geometry, material);
    mesh.position.set(x, height / 2, z);
    mesh.castShadow = false;
    mesh.receiveShadow = false;
    mesh.userData.type = 'spriteProp';
    mesh.userData.spriteName = sprite.name || sprite.source || 'unknown';
    mesh.userData.occlusionDistance = 3 + Math.random() * 2;
    mesh.userData.baseScale = 1.0; // Store for fade-scale effect

    const shadowGeo = new THREE.CircleGeometry(width * 0.4, 12);
    const shadowMat = new THREE.MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: 0.10, depthWrite: false });
    const shadow = new THREE.Mesh(shadowGeo, shadowMat);
    shadow.rotation.x = -Math.PI / 2;
    shadow.position.set(x, 0.02, z);
    shadow.renderOrder = -1;
    shadow.receiveShadow = false;
    this.propGroup.add(shadow);
    (mesh.userData as any).shadow = shadow;

    this.propGroup.add(mesh);
    this.spriteBillboards.push(mesh);
  }
  // Occlusion configuration
  private occlusionConfig = {
    // Layer 1: Fade + Scale + Alpha
    playerOcclusionRadius: 4.0,      // Distance from player at which sprites fade
    maxRenderDistance: 55,           // Beyond this, sprites hidden completely
    fadeStartDistance: 45,           // Begin fading before max distance
    fadeSpeed: 4.0,                  // Opacity transition speed (lower = smoother)
    minOpacity: 0.05,                // Minimum opacity when faded (nearly invisible)
    
    // Layer 2: Camera Collision - sprites yield to camera space
    nearCameraFadeDistance: 8.0,     // Sprites closer than this to camera fade aggressively
    cameraRayFadeRadius: 5.0,        // Width of camera-to-player sightline cone
    cameraSafeZoneRadius: 3.0,       // Hard fade zone directly around camera
    
    // Layer 3: Player Priority - player always visible over canopy
    blockedOpacity: 0.08,            // Opacity for sprites blocking camera-player sightline
    playerSightlinePriority: true,   // Enable aggressive sightline fade
  };

  // Track target opacity for smooth transitions (keyed by mesh uuid)
  private spriteTargetOpacity: Map<string, number> = new Map();

  /**
   * Update all sprite billboards to face camera and handle occlusion/visibility.
   * Implements:
   * - Y-axis locked billboard rotation
   * - Camera-ray blocking detection (fades sprites between camera and player)
   * - Proximity-based transparency (fades sprites close to player)
   * - Distance-based culling with smooth fade
   * - Frustum culling for performance
   */
  updateSpriteBillboards(camera: THREE.Camera, playerPos?: THREE.Vector3): void {
    // Build frustum from camera for culling
    const frustum = new THREE.Frustum();
    const projScreenMatrix = new THREE.Matrix4();
    projScreenMatrix.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
    frustum.setFromProjectionMatrix(projScreenMatrix);

    // Fallback player position if not provided (use camera target as approximation)
    const playerPosition = playerPos || new THREE.Vector3(0, 0, 0);

    // Camera-to-player ray for blocking detection
    const cameraPos = camera.position.clone();
    const rayDir = playerPosition.clone().sub(cameraPos).normalize();
    const rayLength = cameraPos.distanceTo(playerPosition);

    for (const mesh of this.spriteBillboards) {
      const mat = mesh.material as THREE.MeshStandardMaterial;
      const shadow = (mesh.userData as any).shadow as THREE.Mesh | undefined;

      // === Frustum Culling ===
      // Quick bounding sphere check - skip entirely if outside camera view
      const boundingSphere = new THREE.Sphere(mesh.position, 3); // Approximate radius
      if (!frustum.intersectsSphere(boundingSphere)) {
        mesh.visible = false;
        if (shadow) shadow.visible = false;
        continue;
      }
      mesh.visible = true;

      // === Y-axis Locked Billboard Rotation ===
      const camPosFlat = cameraPos.clone();
      const meshPosFlat = mesh.position.clone();
      camPosFlat.y = 0;
      meshPosFlat.y = 0;
      const dir = camPosFlat.sub(meshPosFlat).normalize();
      const angle = Math.atan2(dir.x, dir.z);
      mesh.rotation.y = angle;

      // === Calculate Target Opacity Based on Multiple Factors ===
      let targetOpacity = 1.0;

      // 1. Distance-based fade (far sprites fade out)
      const distToCamera = cameraPos.distanceTo(mesh.position);
      if (distToCamera > this.occlusionConfig.maxRenderDistance) {
        targetOpacity = 0;
      } else if (distToCamera > this.occlusionConfig.fadeStartDistance) {
        const fadeRange = this.occlusionConfig.maxRenderDistance - this.occlusionConfig.fadeStartDistance;
        const fadeProgress = (distToCamera - this.occlusionConfig.fadeStartDistance) / fadeRange;
        targetOpacity = Math.max(0, 1 - fadeProgress);
      }

      // === LAYER 2: Camera Collision - sprites yield to camera space ===
      
      // 2a. Camera Safe Zone - hard fade for sprites too close to camera
      if (distToCamera < this.occlusionConfig.cameraSafeZoneRadius) {
        // Inside camera safe zone = nearly invisible
        targetOpacity = Math.min(targetOpacity, this.occlusionConfig.minOpacity);
      } else if (distToCamera < this.occlusionConfig.nearCameraFadeDistance) {
        // Gradual fade as sprites approach camera
        const nearFade = (distToCamera - this.occlusionConfig.cameraSafeZoneRadius) / 
                         (this.occlusionConfig.nearCameraFadeDistance - this.occlusionConfig.cameraSafeZoneRadius);
        targetOpacity = Math.min(targetOpacity, Math.max(this.occlusionConfig.minOpacity, nearFade * nearFade));
      }

      // === LAYER 3: Player Priority - player always visible over canopy ===
      
      // 3a. Proximity-based fade (sprites near player fade to keep player visible)
      const distToPlayer = mesh.position.distanceTo(playerPosition);
      const occlusionRadius = mesh.userData.occlusionDistance || this.occlusionConfig.playerOcclusionRadius;
      if (distToPlayer < occlusionRadius) {
        const proximityFade = distToPlayer / occlusionRadius;
        // Use cubic falloff for smoother player visibility zone
        targetOpacity = Math.min(targetOpacity, Math.max(this.occlusionConfig.minOpacity, proximityFade * proximityFade * proximityFade));
      }

      // 3b. Camera-ray blocking detection (sprites between camera and player fade)
      // Player sightline priority: sprites blocking line of sight become nearly invisible
      if (this.occlusionConfig.playerSightlinePriority) {
        const distCameraToSprite = cameraPos.distanceTo(mesh.position);
        if (distCameraToSprite < rayLength && distCameraToSprite > 1) {
          // Project sprite position onto camera-player ray
          const toSprite = mesh.position.clone().sub(cameraPos);
          const projLength = toSprite.dot(rayDir);
          
          if (projLength > 0 && projLength < rayLength) {
            // Point on ray closest to sprite
            const closestPoint = cameraPos.clone().add(rayDir.clone().multiplyScalar(projLength));
            const distToRay = mesh.position.distanceTo(closestPoint);
            
            if (distToRay < this.occlusionConfig.cameraRayFadeRadius) {
              // Sprite is blocking the sightline
              // Depth priority: sprites closer to player (further along ray) fade more
              const depthRatio = projLength / rayLength; // 0 = near camera, 1 = near player
              const depthPriority = Math.pow(depthRatio, 0.5); // Sqrt makes near-player sprites fade harder
              
              // Combine distance-to-ray with depth priority
              const blockingFade = (distToRay / this.occlusionConfig.cameraRayFadeRadius);
              const blockingOpacity = Math.max(
                this.occlusionConfig.blockedOpacity,
                blockingFade * (1 - depthPriority * 0.7) // 70% stronger fade near player
              );
              targetOpacity = Math.min(targetOpacity, blockingOpacity);
            }
          }
        }
      }

      // === Smooth Opacity Transition ===
      const currentOpacity = this.spriteTargetOpacity.get(mesh.uuid) ?? 1.0;
      // Use exponential lerp for smooth, natural-feeling transitions
      // Lower values = slower, smoother fade (0.08 = very smooth)
      const lerpFactor = this.occlusionConfig.fadeSpeed * 0.012;
      const newOpacity = THREE.MathUtils.lerp(currentOpacity, targetOpacity, lerpFactor);
      this.spriteTargetOpacity.set(mesh.uuid, newOpacity);

      // === Apply Opacity + Scale for Atmospheric Fade ===
      if (newOpacity < 0.01) {
        mesh.visible = false;
        if (shadow) shadow.visible = false;
      } else {
        mesh.visible = true;
        
        // Ensure material is transparent for opacity to work
        if (!mat.transparent) {
          mat.transparent = true;
          mat.needsUpdate = true;
        }
        mat.opacity = newOpacity;

        // === Scale-down effect: sprites shrink slightly as they fade ===
        // This creates atmospheric depth instead of binary pop
        // Full opacity = scale 1.0, faded = scale 0.85 (subtle shrink)
        const baseScale = mesh.userData.baseScale ?? 1.0;
        const scaleMultiplier = 0.85 + (0.15 * newOpacity); // 0.85 to 1.0 range
        mesh.scale.setScalar(baseScale * scaleMultiplier);

        // Adjust render order - faded sprites render behind everything
        mesh.renderOrder = newOpacity < 0.5 ? -10 : (newOpacity < 0.9 ? -1 : 0);

        // Shadow fades with sprite but disappears faster
        if (shadow) {
          shadow.visible = newOpacity > 0.3;
          const shadowMat = shadow.material as THREE.MeshBasicMaterial;
          if (shadowMat.opacity !== undefined) {
            // Shadow fades faster than sprite for cleaner look
            shadowMat.opacity = Math.min(0.08, 0.08 * Math.pow(newOpacity, 2));
          }
          // Shadow also scales down
          shadow.scale.setScalar(scaleMultiplier);
        }
      }
    }
  }
}
