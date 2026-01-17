// ============================================================================
// SPRITE EXTRACTOR - Extract individual sprites from spritesheets
// ============================================================================
// Loads a spritesheet image, extracts regions, and creates Three.js textures
// ============================================================================

import * as THREE from 'three';

export interface SpriteRegion {
  name: string;
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface ExtractedSprite {
  name: string;
  texture: THREE.Texture;
  width: number;
  height: number;
}

/**
 * Load an image and extract sprite regions from it.
 */
export class SpriteExtractor {
  private imageCache: Map<string, HTMLImageElement> = new Map();

  /**
   * Load an image (cached).
   */
  async loadImage(url: string): Promise<HTMLImageElement> {
    if (this.imageCache.has(url)) {
      return this.imageCache.get(url)!;
    }

    return new Promise((resolve, reject) => {
      const img = new Image();
      img.crossOrigin = 'anonymous';
      img.onload = () => {
        this.imageCache.set(url, img);
        resolve(img);
      };
      img.onerror = (err) => reject(err);
      img.src = url;
    });
  }

  /**
   * Extract a single sprite region from an image and return a Three.js texture.
   */
  extractRegion(img: HTMLImageElement, region: SpriteRegion): ExtractedSprite {
    // Add a small transparent padding to avoid accidental cropping of anti-aliased edges
    const pad = 4;
    const canvas = document.createElement('canvas');
    canvas.width = region.width + pad * 2;
    canvas.height = region.height + pad * 2;
    const ctx = canvas.getContext('2d')!;
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(
      img,
      region.x,
      region.y,
      region.width,
      region.height,
      pad,
      pad,
      region.width,
      region.height
    );

    const texture = new THREE.CanvasTexture(canvas);
    texture.magFilter = THREE.NearestFilter;
    texture.minFilter = THREE.NearestMipMapNearestFilter;
    texture.generateMipmaps = true;
    // Ensure proper alpha handling for sprites
    texture.premultiplyAlpha = false;

    return {
      name: region.name,
      texture,
      width: region.width + pad * 2,
      height: region.height + pad * 2,
    };
  }

  /**
   * Extract multiple sprite regions from a single image.
   */
  async extractSprites(url: string, regions: SpriteRegion[]): Promise<ExtractedSprite[]> {
    const img = await this.loadImage(url);
    return regions.map((region) => this.extractRegion(img, region));
  }

  /**
   * Auto-detect non-empty sprite bounds from an image by scanning for non-transparent pixels.
   * Returns bounding boxes of connected regions (simple flood-fill approach).
   */
  async detectSpriteBounds(
    url: string,
    minSize: number = 8,
    padding: number = 2
  ): Promise<SpriteRegion[]> {
    const img = await this.loadImage(url);
    const canvas = document.createElement('canvas');
    canvas.width = img.width;
    canvas.height = img.height;
    const ctx = canvas.getContext('2d')!;
    ctx.drawImage(img, 0, 0);
    const imageData = ctx.getImageData(0, 0, img.width, img.height);
    const data = imageData.data;
    const visited = new Uint8Array(img.width * img.height);

    const regions: SpriteRegion[] = [];
    let regionIndex = 0;

    const getAlpha = (x: number, y: number) => {
      if (x < 0 || y < 0 || x >= img.width || y >= img.height) return 0;
      return data[(y * img.width + x) * 4 + 3];
    };

    const floodFill = (startX: number, startY: number) => {
      const stack: [number, number][] = [[startX, startY]];
      let minX = startX,
        maxX = startX,
        minY = startY,
        maxY = startY;

      while (stack.length > 0) {
        const [x, y] = stack.pop()!;
        const idx = y * img.width + x;
        if (visited[idx]) continue;
        if (getAlpha(x, y) < 10) continue; // near-transparent

        visited[idx] = 1;
        minX = Math.min(minX, x);
        maxX = Math.max(maxX, x);
        minY = Math.min(minY, y);
        maxY = Math.max(maxY, y);

        // Check 8-connected neighbors
        for (let dy = -1; dy <= 1; dy++) {
          for (let dx = -1; dx <= 1; dx++) {
            if (dx === 0 && dy === 0) continue;
            const nx = x + dx;
            const ny = y + dy;
            if (nx >= 0 && ny >= 0 && nx < img.width && ny < img.height) {
              const nidx = ny * img.width + nx;
              if (!visited[nidx] && getAlpha(nx, ny) >= 10) {
                stack.push([nx, ny]);
              }
            }
          }
        }
      }

      return { minX, maxX, minY, maxY };
    };

    for (let y = 0; y < img.height; y++) {
      for (let x = 0; x < img.width; x++) {
        const idx = y * img.width + x;
        if (!visited[idx] && getAlpha(x, y) >= 10) {
          const bounds = floodFill(x, y);
          const w = bounds.maxX - bounds.minX + 1;
          const h = bounds.maxY - bounds.minY + 1;
          if (w >= minSize && h >= minSize) {
            regions.push({
              name: `sprite_${regionIndex++}`,
              x: Math.max(0, bounds.minX - padding),
              y: Math.max(0, bounds.minY - padding),
              width: Math.min(img.width - bounds.minX + padding, w + padding * 2),
              height: Math.min(img.height - bounds.minY + padding, h + padding * 2),
            });
          }
        }
      }
    }

    // Sort by position (top-left to bottom-right) for consistent ordering
    regions.sort((a, b) => {
      const rowA = Math.floor(a.y / 32);
      const rowB = Math.floor(b.y / 32);
      if (rowA !== rowB) return rowA - rowB;
      return a.x - b.x;
    });

    return regions;
  }
}

// Pre-defined sprite regions for TX Plant.png (based on visual inspection)
export const TX_PLANT_REGIONS: SpriteRegion[] = [
  // Large trees (top row) - corrected bounds to capture full sprites
  { name: 'tree_large_1', x: 32, y: 0, width: 80, height: 112 },
  { name: 'tree_large_2', x: 144, y: 0, width: 80, height: 112 },
  { name: 'tree_large_3', x: 272, y: 0, width: 64, height: 112 },

  // Bushes (middle row, below trees)
  { name: 'bush_1', x: 32, y: 128, width: 32, height: 24 },
  { name: 'bush_2', x: 80, y: 128, width: 48, height: 24 },
  { name: 'bush_3', x: 144, y: 128, width: 48, height: 24 },
  { name: 'bush_4', x: 208, y: 128, width: 48, height: 24 },
  { name: 'bush_5', x: 272, y: 128, width: 48, height: 24 },
  { name: 'bush_6', x: 336, y: 128, width: 32, height: 24 },

  // Small grass tufts (bottom area, 4x4 grid of 16x16 sprites)
  { name: 'grass_1', x: 0, y: 336, width: 16, height: 16 },
  { name: 'grass_2', x: 32, y: 336, width: 16, height: 16 },
  { name: 'grass_3', x: 64, y: 336, width: 16, height: 16 },
  { name: 'grass_4', x: 96, y: 336, width: 16, height: 16 },
  { name: 'grass_5', x: 0, y: 368, width: 16, height: 16 },
  { name: 'grass_6', x: 32, y: 368, width: 16, height: 16 },
  { name: 'grass_7', x: 64, y: 368, width: 16, height: 16 },
  { name: 'grass_8', x: 96, y: 368, width: 16, height: 16 },
];

// Pre-defined sprite regions for TX Props.png (based on visual inspection)
export const TX_PROPS_REGIONS: SpriteRegion[] = [
  // Door
  { name: 'door', x: 0, y: 48, width: 48, height: 80 },

  // Crates
  { name: 'crate_large', x: 64, y: 32, width: 48, height: 48 },
  { name: 'crate_medium', x: 176, y: 32, width: 32, height: 32 },

  // Barrels
  { name: 'barrel', x: 128, y: 96, width: 32, height: 32 },

  // Stone items / gravestones
  { name: 'gravestone_1', x: 128, y: 32, width: 32, height: 48 },
  { name: 'gravestone_2', x: 176, y: 64, width: 32, height: 48 },
  { name: 'gravestone_3', x: 224, y: 32, width: 32, height: 64 },
  { name: 'gravestone_4', x: 272, y: 32, width: 32, height: 64 },
  { name: 'gravestone_5', x: 320, y: 32, width: 32, height: 64 },

  // Statues
  { name: 'statue_1', x: 368, y: 32, width: 48, height: 80 },
  { name: 'statue_2', x: 416, y: 48, width: 32, height: 64 },

  // Pots / vases
  { name: 'pot_small', x: 64, y: 176, width: 16, height: 24 },
  { name: 'pot_medium', x: 160, y: 176, width: 24, height: 32 },
  { name: 'vase_1', x: 112, y: 160, width: 32, height: 48 },

  // Stone blocks / wells
  { name: 'stone_block', x: 176, y: 192, width: 32, height: 32 },
  { name: 'well', x: 304, y: 160, width: 80, height: 48 },

  // Scattered rocks (bottom)
  { name: 'rocks_pile', x: 0, y: 336, width: 64, height: 48 },
  { name: 'rock_1', x: 80, y: 352, width: 16, height: 16 },
  { name: 'rock_2', x: 112, y: 352, width: 16, height: 16 },
  { name: 'rock_3', x: 144, y: 352, width: 16, height: 16 },

  // Signpost
  { name: 'signpost', x: 64, y: 96, width: 32, height: 48 },

  // Bench
  { name: 'bench', x: 224, y: 64, width: 48, height: 32 },

  // Cross
  { name: 'cross', x: 176, y: 224, width: 32, height: 48 },
];
