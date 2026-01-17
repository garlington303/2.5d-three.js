# Modular Dungeon Assets - Documentation

## Overview

A complete set of modular dungeon building blocks for level design in Three.js.
All pieces are designed to snap together on a 64-unit grid system.

## Scale Reference

- **Grid Unit**: 64 units = 1 tile
- **Recommended Scale**: 0.05 (matches existing platform-test.obj)
- **At 0.05 scale**: 1 tile = 3.2 world units

## Asset List

### Floors

| Asset      | File                  | Size    | Description        |
| ---------- | --------------------- | ------- | ------------------ |
| Floor 1x1  | `floor-1x1.obj`       | 64×64   | Basic floor tile   |
| Floor 2x2  | `floor-2x2.obj`       | 128×128 | Larger room floor  |
| T-Junction | `floor-tjunction.obj` | 128×128 | 3-way intersection |
| Pit        | `pit.obj`             | 64×64   | Floor with hole    |

### Walls

| Asset        | File                    | Size              | Description              |
| ------------ | ----------------------- | ----------------- | ------------------------ |
| Wall 1x1     | `wall-1x1.obj`          | 64 wide × 96 tall | Standard wall segment    |
| Corner Inner | `wall-corner-inner.obj` | L-shaped          | Inside corner            |
| Corner Outer | `wall-corner-outer.obj` | 16×16 pillar      | Outside corner           |
| Wall Window  | `wall-window.obj`       | 64 wide           | Wall with window opening |

### Doors & Openings

| Asset   | File          | Size    | Description              |
| ------- | ------------- | ------- | ------------------------ |
| Doorway | `doorway.obj` | 64 wide | Wall with door opening   |
| Door    | `door.obj`    | 40 wide | Door panel (rotatable)   |
| Archway | `archway.obj` | 64 wide | Decorative arch entrance |

### Vertical Elements

| Asset    | File                  | Size   | Description                      |
| -------- | --------------------- | ------ | -------------------------------- |
| Stairs   | `stairs-straight.obj` | 64×128 | 4-step staircase, rises 64 units |
| Ramp     | `ramp.obj`            | 64×128 | Smooth incline, rises 64 units   |
| Platform | `platform-raised.obj` | 64×64  | Elevated platform with support   |
| Pillar   | `pillar.obj`          | 24×24  | Decorative column                |

### Corridors & Connections

| Asset    | File               | Size   | Description                |
| -------- | ------------------ | ------ | -------------------------- |
| Corridor | `corridor-1x2.obj` | 64×128 | Hallway with walls         |
| Bridge   | `bridge.obj`       | 64×192 | Spanning bridge with rails |

## Materials

All assets use `dungeon-materials.mtl` which includes:

- `stone_floor` - Worn gray stone for walkable surfaces
- `stone_wall` - Darker stone for walls
- `stone_dark` - Dark stone for accents/trim
- `wood` - For doors and wooden elements
- `metal` - For handles and decorative metal
- `moss` - Green accent for organic details

## Usage in Three.js

```javascript
// Load a modular piece
const colliders = await environment.loadLevel(
  "/models/dungeon/modular/floor-1x1.obj",
  "/models/dungeon/modular/dungeon-materials.mtl",
  0.05 // scale
);
```

## Building Rooms

### Simple 3×3 Room

```
Position pieces on grid at multiples of 64 units (3.2 world units at 0.05 scale):

[corner] [wall] [wall] [wall] [corner]
[wall ]  floor  floor  floor  [wall ]
[wall ]  floor  floor  floor  [wall ]
[wall ]  floor  floor  floor  [wall ]
[corner] [wall] [door] [wall] [corner]
```

### Height Levels

- Floor surface: y = 16 units (0.8 world at 0.05 scale)
- Wall height: 96 units (from y=16 to y=112)
- Raised platform: y = 80 units (4.0 world at 0.05 scale)
- Stairs rise: 64 units per section

## Tips

1. **Snap all pieces to the 64-unit grid** for seamless connections
2. **Rotate pieces in 90° increments** using `Math.PI / 2`
3. **Stack stairs** to create taller elevation changes
4. **Use pillars** at intersections for structural realism
5. **Combine corridor + doorway** for gated passages
