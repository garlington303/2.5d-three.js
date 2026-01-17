import * as THREE from 'three';
import { loadOBJ } from './ModelLoader';

export interface DungeonOptions {
  tileScale?: number; // scale applied to OBJ models (default 0.05)
  width?: number; // tiles
  height?: number; // tiles
  roomAttempts?: number;
  minRoomSize?: number;
  maxRoomSize?: number;
  // number of rows from the southern edge (high z) to keep clear of walls
  southClearDepth?: number;
}

/**
 * Minimal procedural dungeon generator that snaps together modular OBJ parts
 * from `public/models/dungeon/modular`. Designed as a blocking, easy-to-extend
 * generator for level prototyping and blocking out spaces.
 */
export class DungeonGenerator {
  scene: THREE.Scene;
  assetsPath: string;
  cache: Map<string, THREE.Group> = new Map();

  constructor(scene: THREE.Scene, assetsPath = '/models/dungeon/modular/') {
    this.scene = scene;
    this.assetsPath = assetsPath;
  }

  async loadAssets(): Promise<void> {
    // Load a broader set of modular pieces (variants + vertical pieces)
    const filenames = [
      'floor-1x1.obj',
      'floor-2x2.obj',
      'floor-tjunction.obj',
      'corridor-1x2.obj',
      'wall-1x1.obj',
      'wall-window.obj',
      'wall-corner-inner.obj',
      'wall-corner-outer.obj',
      'doorway.obj',
      'door.obj',
      'archway.obj',
      'archway.obj',
      'pillar.obj',
      'pit.obj',
      'platform-raised.obj',
      'stairs-straight.obj',
      'ramp.obj',
      'bridge.obj'
    ];

    const mtl = this.assetsPath + 'dungeon-materials.mtl';

    await Promise.all(
      filenames.map(async (fn) => {
        try {
          const g = await loadOBJ(this.assetsPath + fn, mtl);
          // Pre-process cached asset: ensure geometries have correct normals/winding
          try {
            g.traverse((n: any) => {
              if (n.isMesh) {
                prepareMeshGeometry(n);
              }
            });
          } catch (e) {
            // ignore
          }
          // Keep raw loaded group in cache (don't scale yet)
          this.cache.set(fn, g);
        } catch (err) {
          console.warn('DungeonGenerator: failed to load', fn, err);
        }
      })
    );
  }

  private cloneAsset(name: string): THREE.Group | null {
    const src = this.cache.get(name);
    if (!src) return null;
    // Deep-ish clone: clone children but give each mesh its own geometry/material copy
    const cloned = src.clone(true) as THREE.Group;
    cloned.traverse((n: any, idx) => {
      if (n.isMesh) {
        try {
          n.geometry = n.geometry ? n.geometry.clone() : n.geometry;
          n.material = n.material ? (Array.isArray(n.material) ? n.material.map((m: any) => m.clone()) : n.material.clone()) : n.material;
          prepareMeshGeometry(n);
        } catch (e) {
          // ignore
        }
      }
    });
    return cloned;
  }

  /**
   * Generate a dungeon and return a THREE.Group that contains all placed pieces.
   * The returned group has userData.isLevelGeometry = true for compatibility.
   */
  async generate(options: DungeonOptions = {}): Promise<THREE.Group> {
    const opts: DungeonOptions = {
      tileScale: 0.05,
      width: 32,
      height: 24,
      roomAttempts: 12,
      minRoomSize: 3,
      maxRoomSize: 9,
      southClearDepth: 2,
      ...options,
    };

    // Ensure assets are loaded
    await this.loadAssets();

    const group = new THREE.Group();
    group.name = 'procedural-dungeon';
    group.userData.isLevelGeometry = true;

    const tileUnit = 64; // modeling units per tile
    const tileSize = tileUnit * (opts.tileScale!); // world units per tile (e.g. 3.2)

    const W = opts.width!;
    const H = opts.height!;

    // Grid: true = floor, false = empty
    const grid: boolean[][] = [];
    for (let x = 0; x < W; x++) {
      grid[x] = [];
      for (let z = 0; z < H; z++) grid[x][z] = false;
    }

    // Use BSP partitioning to create rooms for better structure
    type Rect = { x: number; z: number; w: number; h: number };
    const leaves: Rect[] = [];

    // initial leaf covers whole grid with 1-tile border
    const root: Rect = { x: 1, z: 1, w: W - 2, h: H - 2 };

    const minLeafSize = Math.max(opts.minRoomSize! + 2, 6);
    const maxDepth = Math.max(4, Math.floor(Math.log2(W + H)));

    const splitLeaf = (rect: Rect, depth = 0) => {
      if (depth > maxDepth) {
        leaves.push(rect);
        return;
      }
      // decide split orientation by aspect ratio
      const splitHorizontally = rect.w > rect.h ? true : rect.h > rect.w ? false : Math.random() > 0.5;
      if (splitHorizontally && rect.w <= minLeafSize * 2) {
        leaves.push(rect);
        return;
      }
      if (!splitHorizontally && rect.h <= minLeafSize * 2) {
        leaves.push(rect);
        return;
      }

      if (splitHorizontally) {
        // split along width
        const min = rect.x + minLeafSize;
        const max = rect.x + rect.w - minLeafSize;
        if (max <= min) {
          leaves.push(rect);
          return;
        }
        const splitX = randRange(min, max);
        splitLeaf({ x: rect.x, z: rect.z, w: splitX - rect.x, h: rect.h }, depth + 1);
        splitLeaf({ x: splitX, z: rect.z, w: rect.x + rect.w - splitX, h: rect.h }, depth + 1);
      } else {
        // split along height
        const min = rect.z + minLeafSize;
        const max = rect.z + rect.h - minLeafSize;
        if (max <= min) {
          leaves.push(rect);
          return;
        }
        const splitZ = randRange(min, max);
        splitLeaf({ x: rect.x, z: rect.z, w: rect.w, h: splitZ - rect.z }, depth + 1);
        splitLeaf({ x: rect.x, z: splitZ, w: rect.w, h: rect.z + rect.h - splitZ }, depth + 1);
      }
    };

    splitLeaf(root, 0);

    // Create rooms inside leaves with some margin
    const rooms: { x: number; z: number; w: number; h: number; cx: number; cz: number }[] = [];
    leaves.forEach((leaf) => {
      const margin = 1;
      const rw = randRange(Math.max(opts.minRoomSize!, 3), Math.min(opts.maxRoomSize!, leaf.w - margin));
      const rh = randRange(Math.max(opts.minRoomSize!, 3), Math.min(opts.maxRoomSize!, leaf.h - margin));
      const rx = randRange(leaf.x + margin, leaf.x + leaf.w - rw - margin);
      const rz = randRange(leaf.z + margin, leaf.z + leaf.h - rh - margin);
      for (let xx = rx; xx < rx + rw; xx++) for (let zz = rz; zz < rz + rh; zz++) grid[xx][zz] = true;
      rooms.push({ x: rx, z: rz, w: rw, h: rh, cx: rx + Math.floor(rw / 2), cz: rz + Math.floor(rh / 2) });
    });

    // Connect rooms by nearest-neighbor chaining of centers for simpler corridors
    const sorted = rooms.slice().sort((a, b) => a.cx - b.cx);
    for (let i = 1; i < sorted.length; i++) {
      const A = sorted[i - 1];
      const B = sorted[i];
      let x = A.cx, z = A.cz;
      // Randomize corridor style: sometimes horizontal-then-vertical, sometimes straight line
      if (Math.random() > 0.5) {
        while (x !== B.cx) {
          grid[x][z] = true;
          x += x < B.cx ? 1 : -1;
        }
        while (z !== B.cz) {
          grid[x][z] = true;
          z += z < B.cz ? 1 : -1;
        }
      } else {
        while (z !== B.cz) {
          grid[x][z] = true;
          z += z < B.cz ? 1 : -1;
        }
        while (x !== B.cx) {
          grid[x][z] = true;
          x += x < B.cx ? 1 : -1;
        }
      }
    }

    // Place floor tiles (use 2x2 where possible)
    const used: boolean[][] = [];
    for (let x = 0; x < W; x++) {
      used[x] = [];
      for (let z = 0; z < H; z++) used[x][z] = false;
    }

    // Choose a spawn room (prefer first carved room center or random) and compute world coords
    let spawnWx = 0;
    let spawnWz = 0;
    if (rooms.length > 0) {
      const spawnRoom = rooms[0];
      spawnWx = (spawnRoom.cx - W / 2) * tileSize + tileSize / 2;
      spawnWz = (spawnRoom.cz - H / 2) * tileSize + tileSize / 2;
    } else {
      // fallback to center
      spawnWx = 0;
      spawnWz = 0;
    }

    for (let x = 0; x < W; x++) {
      for (let z = 0; z < H; z++) {
        if (!grid[x][z] || used[x][z]) continue;

        // try 2x2 floor if all four cells available
        if (x + 1 < W && z + 1 < H && grid[x + 1][z] && grid[x][z + 1] && grid[x + 1][z + 1] && !used[x + 1][z] && !used[x][z + 1] && !used[x + 1][z + 1]) {
          const s = this.cloneAsset('floor-2x2.obj') || this.cloneAsset('floor-1x1.obj');
          if (s) {
            s.scale.setScalar(opts.tileScale!);
            // center of 2x2 block
            const wx = ((x + 0.5) - W / 2) * tileSize;
            const wz = ((z + 0.5) - H / 2) * tileSize;
            s.position.set(wx + tileSize / 2, 0, wz + tileSize / 2);
            snapGroupToGrid(s, tileSize);
            normalizeGroup(s);
            group.add(s);
          }
          used[x][z] = used[x + 1][z] = used[x][z + 1] = used[x + 1][z + 1] = true;
          continue;
        }

        // single tile
        const s = this.cloneAsset('floor-1x1.obj');
        if (s) {
          s.scale.setScalar(opts.tileScale!);
          const wx = (x - W / 2) * tileSize;
          const wz = (z - H / 2) * tileSize;
          s.position.set(wx + tileSize / 2, 0, wz + tileSize / 2);
          snapGroupToGrid(s, tileSize);
          normalizeGroup(s);
          group.add(s);
        }
        used[x][z] = true;
      }
    }

    // Walls and doors: place wall segments at empty neighbor cells around floor
    for (let x = 0; x < W; x++) {
      for (let z = 0; z < H; z++) {
        if (!grid[x][z]) continue;
        // check 4-neighbors
        const neighbors = [
          { dx: 0, dz: -1, rot: 0 },
          { dx: 0, dz: 1, rot: Math.PI },
          { dx: -1, dz: 0, rot: -Math.PI / 2 },
          { dx: 1, dz: 0, rot: Math.PI / 2 },
        ];
        neighbors.forEach((n) => {
          const nx = x + n.dx;
          const nz = z + n.dz;
          if (nx < 0 || nx >= W || nz < 0 || nz >= H || !grid[nx] || !grid[nx][nz]) {
            // If configured, avoid placing walls along the southern-most rows so the
            // scene remains viewable from the player's/camera side. Skip wall
            // placement for neighbors that are on the southern side (dz === 1)
            // when the neighbor z index is within `southClearDepth` rows of the
            // southern edge.
            const southDepth = opts.southClearDepth || 0;
            if (n.dz === 1 && southDepth > 0 && nz >= H - southDepth) {
              return;
            }
            // determine world position
            const wx = (nx - W / 2) * tileSize;
            const wz = (nz - H / 2) * tileSize;

            // Heuristic: if the opposite side is a floor tile, prefer a doorway
            const oppositeX = x - n.dx;
            const oppositeZ = z - n.dz;
            const oppositeIsFloor = oppositeX >= 0 && oppositeX < W && oppositeZ >= 0 && oppositeZ < H && grid[oppositeX] && grid[oppositeX][oppositeZ];

            if (oppositeIsFloor && Math.random() < 0.2) {
              const door = this.cloneAsset('doorway.obj') || this.cloneAsset('archway.obj');
              if (door) {
                door.scale.setScalar(opts.tileScale!);
                door.position.set(wx + tileSize / 2, 0, wz + tileSize / 2);
                if (n.dx !== 0) door.rotation.y = Math.PI / 2;
                snapGroupToGrid(door, tileSize);
                normalizeGroup(door);
                group.add(door);
                return;
              }
            }

            // 12% chance to use a windowed wall for variety
            if (Math.random() < 0.12) {
              const wallW = this.cloneAsset('wall-window.obj') || this.cloneAsset('wall-1x1.obj');
              if (wallW) {
                wallW.scale.setScalar(opts.tileScale!);
                wallW.position.set(wx + tileSize / 2, 0, wz + tileSize / 2);
                wallW.rotation.y = n.rot;
                snapGroupToGrid(wallW, tileSize);
                normalizeGroup(wallW);
                group.add(wallW);
                return;
              }
            }

            // default full wall
            const wall = this.cloneAsset('wall-1x1.obj');
            if (!wall) return;
            wall.scale.setScalar(opts.tileScale!);
            wall.position.set(wx + tileSize / 2, 0, wz + tileSize / 2);
            wall.rotation.y = n.rot;
            snapGroupToGrid(wall, tileSize);
            normalizeGroup(wall);
            group.add(wall);
          }
        });
      }
    }

    // Place props: pillars at room corners and occasional raised platforms with stairs
    rooms.forEach((r) => {
      const cornerOffsets = [
        { ox: 1, oz: 1 },
        { ox: r.w - 2, oz: 1 },
        { ox: 1, oz: r.h - 2 },
        { ox: r.w - 2, oz: r.h - 2 },
      ];
      cornerOffsets.forEach((cOff) => {
        if (Math.random() < 0.45) {
          const px = r.x + cOff.ox;
          const pz = r.z + cOff.oz;
          if (px >= 0 && px < W && pz >= 0 && pz < H && grid[px][pz]) {
            const pillar = this.cloneAsset('pillar.obj');
            if (pillar) {
              pillar.scale.setScalar(opts.tileScale!);
              const wx = (px - W / 2) * tileSize;
              const wz = (pz - H / 2) * tileSize;
              pillar.position.set(wx + tileSize / 2, 0, wz + tileSize / 2);
              normalizeGroup(pillar);
              group.add(pillar);
            }
          }
        }
      });

      // Occasionally create a raised platform in this room
      if (Math.random() < 0.18) {
        const centerX = r.cx;
        const centerZ = r.cz;
        const plat = this.cloneAsset('platform-raised.obj');
        if (plat) {
          plat.scale.setScalar(opts.tileScale!);
          const wx = (centerX - W / 2) * tileSize;
          const wz = (centerZ - H / 2) * tileSize;
          plat.position.set(wx + tileSize / 2, 0, wz + tileSize / 2);
          snapGroupToGrid(plat, tileSize);
          normalizeGroup(plat);
          group.add(plat);

          // Place a stair or ramp on one side connecting to floor
          const side = Math.random() < 0.5 ? -1 : 1;
          const stairX = centerX + (Math.random() > 0.5 ? side : 0);
          const stairZ = centerZ + (Math.random() > 0.5 ? side : 0);
          const stair = this.cloneAsset('stairs-straight.obj') || this.cloneAsset('ramp.obj');
          if (stair) {
            stair.scale.setScalar(opts.tileScale!);
            const sx = (stairX - W / 2) * tileSize;
            const sz = (stairZ - H / 2) * tileSize;
            stair.position.set(sx + tileSize / 2, 0, sz + tileSize / 2);
            if (stairX > centerX) stair.rotation.y = -Math.PI / 2;
            else if (stairX < centerX) stair.rotation.y = Math.PI / 2;
            else if (stairZ > centerZ) stair.rotation.y = Math.PI;
            else stair.rotation.y = 0;
            snapGroupToGrid(stair, tileSize);
            normalizeGroup(stair);
            group.add(stair);
          }
        }
      }
    });

    // Finalize: set shadows, mark geometry and ensure materials/normals are suitable
    group.traverse((node: any) => {
      if (node.isMesh) {
        node.castShadow = true;
        node.receiveShadow = true;
        node.userData.isLevelGeometry = true;

        // Force double-sided rendering to avoid missing faces from flipped normals
        try {
          if (node.material) {
            (node.material as any).side = THREE.DoubleSide;
            (node.material as any).needsUpdate = true;
          }
        } catch (e) {
          // ignore
        }

        // Recompute normals and ensure winding is correct
        try {
          if (node.geometry) {
            if (typeof node.geometry.computeVertexNormals === 'function') node.geometry.computeVertexNormals();
            prepareBufferGeometryForRendering(node.geometry);
          }
        } catch (e) {
          // ignore
        }
      }
    });

    // Attach spawn point to group userData for callers to use
    group.userData.spawn = { x: spawnWx, z: spawnWz };

    return group;
  }
}

function randRange(min: number, max: number) {
  return Math.floor(Math.random() * (max - min + 1)) + min;
}

/**
 * Normalize a group so its base sits at y=0 (shift by bounding box minY)
 */
function normalizeGroup(g: THREE.Group) {
  const box = new THREE.Box3().setFromObject(g);
  if (box.isEmpty()) return;
  const minY = box.min.y;
  g.position.y -= minY;
}

/**
 * Ensure a mesh's geometry and material are ready for in-scene instancing.
 * - compute vertex normals if missing
 * - set material to double-sided to avoid missing faces
 */
function prepareMeshGeometry(mesh: any) {
  try {
    const geom = mesh.geometry as THREE.BufferGeometry;
    if (geom) {
      if (typeof (geom as any).computeVertexNormals === 'function') {
        (geom as any).computeVertexNormals();
      }
      prepareBufferGeometryForRendering(geom);
    }
  } catch (e) {
    // ignore
  }

  try {
    if (mesh.material) {
      (mesh.material as any).side = THREE.DoubleSide;
      (mesh.material as any).needsUpdate = true;
    }
  } catch (e) {
    // ignore
  }
}

/**
 * Compute normals and normalize them for a BufferGeometry.
 */
function prepareBufferGeometryForRendering(geom: THREE.BufferGeometry) {
  try {
    if (typeof (geom as any).computeVertexNormals === 'function') (geom as any).computeVertexNormals();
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
  } catch (e) {
    // ignore
  }
}

/**
 * Snap a group's position to the tile grid to avoid tiny gaps/offsets.
 */
function snapGroupToGrid(g: THREE.Group, tileSize: number) {
  const snapUnit = tileSize / 2; // we often place objects at half-tile offsets
  g.position.x = Math.round(g.position.x / snapUnit) * snapUnit;
  g.position.z = Math.round(g.position.z / snapUnit) * snapUnit;
  // Also snap direct children meshes if they have their own local positions
  g.traverse((n: any) => {
    if (n.isMesh && n !== g) {
      n.position.x = Math.round(n.position.x / snapUnit) * snapUnit;
      n.position.z = Math.round(n.position.z / snapUnit) * snapUnit;
    }
  });
}

export default DungeonGenerator;
