// ============================================================================
// LEVEL EDITOR - TYPE DEFINITIONS
// ============================================================================
// Engine-agnostic types for maximum portability
// ============================================================================

/**
 * 3D Vector (engine-agnostic)
 */
export interface Vec3 {
  x: number;
  y: number;
  z: number;
}

/**
 * RGB Color
 */
export interface Color3 {
  r: number;
  g: number;
  b: number;
}

/**
 * Entity types that can be placed in the editor
 */
export type EntityType = 
  | 'prop'           // 3D model (OBJ/GLB)
  | 'light'          // Point/spot light
  | 'player_spawn'   // Player start position
  | 'enemy_spawn'    // Enemy spawn point
  | 'trigger'        // Event trigger zone
  | 'waypoint';      // AI navigation point

/**
 * Light configuration
 */
export interface LightConfig {
  type: 'point' | 'spot' | 'directional';
  color: Color3;
  intensity: number;
  range: number;
  castShadow: boolean;
  // Spot light specific
  angle?: number;
  penumbra?: number;
}

/**
 * Trigger configuration
 */
export interface TriggerConfig {
  shape: 'box' | 'sphere';
  size: Vec3;          // For box
  radius?: number;     // For sphere
  event: string;       // Event name to fire
  oneShot: boolean;    // Fire once or repeatable
  data?: Record<string, any>; // Custom event data
}

/**
 * Enemy spawn configuration
 */
export interface EnemySpawnConfig {
  enemyType: string;
  count: number;
  respawn: boolean;
  respawnDelay: number; // seconds
}

/**
 * Base entity that all placed objects share
 */
export interface BaseEntity {
  id: string;
  type: EntityType;
  name: string;
  position: Vec3;
  rotation: Vec3;      // Euler angles in radians
  scale: Vec3;
  visible: boolean;
  locked: boolean;     // Prevent accidental edits
}

/**
 * Prop entity (3D model)
 */
export interface PropEntity extends BaseEntity {
  type: 'prop';
  modelPath: string;   // Path to OBJ/GLB file
  castShadow: boolean;
  receiveShadow: boolean;
}

/**
 * Light entity
 */
export interface LightEntity extends BaseEntity {
  type: 'light';
  config: LightConfig;
}

/**
 * Player spawn entity
 */
export interface PlayerSpawnEntity extends BaseEntity {
  type: 'player_spawn';
  isDefault: boolean;  // Is this the default spawn?
}

/**
 * Enemy spawn entity
 */
export interface EnemySpawnEntity extends BaseEntity {
  type: 'enemy_spawn';
  config: EnemySpawnConfig;
}

/**
 * Trigger entity
 */
export interface TriggerEntity extends BaseEntity {
  type: 'trigger';
  config: TriggerConfig;
}

/**
 * Waypoint entity
 */
export interface WaypointEntity extends BaseEntity {
  type: 'waypoint';
  connections: string[]; // IDs of connected waypoints
}

/**
 * Union type of all entities
 */
export type Entity = 
  | PropEntity 
  | LightEntity 
  | PlayerSpawnEntity 
  | EnemySpawnEntity 
  | TriggerEntity 
  | WaypointEntity;

/**
 * Level data structure (what gets saved/loaded)
 */
export interface LevelData {
  version: number;
  name: string;
  author: string;
  created: string;
  modified: string;
  
  // Level geometry (from TrenchBroom)
  geometry: {
    objPath: string;
    mtlPath?: string;
    scale: number;
  };
  
  // All placed entities
  entities: Entity[];
  
  // Editor metadata (not used at runtime)
  editorSettings?: {
    gridSize: number;
    snapToGrid: boolean;
    showGrid: boolean;
    cameraPosition?: Vec3;
    cameraTarget?: Vec3;
  };
}

/**
 * Editor tool modes
 */
export type EditorTool = 
  | 'select'     // Select and move entities
  | 'place'      // Place new entities
  | 'rotate'     // Rotate selected
  | 'scale'      // Scale selected
  | 'delete';    // Delete on click

/**
 * Editor state
 */
export interface EditorState {
  isActive: boolean;
  currentTool: EditorTool;
  selectedEntityIds: string[];
  placementType: EntityType;
  placementModelPath?: string; // For props
  gridSize: number;
  snapToGrid: boolean;
  showGrid: boolean;
  showHelpers: boolean;  // Show light ranges, trigger zones, etc.
  undoStack: LevelData[];
  redoStack: LevelData[];
}

/**
 * Editor events for UI communication
 */
export type EditorEventType = 
  | 'entity-selected'
  | 'entity-deselected'
  | 'entity-created'
  | 'entity-deleted'
  | 'entity-modified'
  | 'level-loaded'
  | 'level-saved'
  | 'tool-changed'
  | 'undo'
  | 'redo';

export interface EditorEvent {
  type: EditorEventType;
  entityId?: string;
  data?: any;
}

/**
 * Callback for editor events
 */
export type EditorEventCallback = (event: EditorEvent) => void;

/**
 * Model catalog entry
 */
export interface ModelCatalogEntry {
  id: string;
  name: string;
  path: string;
  thumbnail?: string;
  category: string;
}

/**
 * Model catalog (available props)
 */
export interface ModelCatalog {
  categories: string[];
  models: ModelCatalogEntry[];
}
