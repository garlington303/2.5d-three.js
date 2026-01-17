// ============================================================================
// LEVEL EDITOR - CORE LOGIC
// ============================================================================
// Engine-agnostic editor logic - pure TypeScript, no Three.js dependencies
// ============================================================================

import {
  Entity,
  EntityType,
  LevelData,
  EditorState,
  EditorTool,
  EditorEvent,
  EditorEventType,
  EditorEventCallback,
  Vec3,
  PropEntity,
  LightEntity,
  PlayerSpawnEntity,
  EnemySpawnEntity,
  TriggerEntity,
  WaypointEntity,
  ModelCatalog,
  ModelCatalogEntry
} from './types';

/**
 * Generate unique ID
 */
function generateId(): string {
  return `${Date.now()}-${Math.random().toString(36).substr(2, 9)}`;
}

/**
 * Deep clone an object
 */
function deepClone<T>(obj: T): T {
  return JSON.parse(JSON.stringify(obj));
}

/**
 * EditorCore - Pure logic for level editing
 * No rendering dependencies - can be used with any 3D engine
 */
export class EditorCore {
  private levelData: LevelData;
  private state: EditorState;
  private eventListeners: Map<EditorEventType, EditorEventCallback[]> = new Map();
  private modelCatalog: ModelCatalog = { categories: [], models: [] };
  
  // Max undo/redo stack size
  private readonly MAX_HISTORY = 50;
  
  // LocalStorage key for persistence
  private readonly STORAGE_KEY = 'level_editor_autosave';
  
  // Auto-save debounce
  private autoSaveTimeout: number | null = null;

  constructor() {
    // Try to load from localStorage first
    const saved = this.loadFromStorage();
    if (saved) {
      this.levelData = saved;
      console.log('[LevelEditor] Loaded autosaved level:', saved.name);
    } else {
      // Initialize empty level
      this.levelData = this.createEmptyLevel();
    }
    
    // Initialize editor state
    this.state = {
      isActive: false,
      currentTool: 'select',
      selectedEntityIds: [],
      placementType: 'prop',
      gridSize: 1,
      snapToGrid: true,
      showGrid: true,
      showHelpers: true,
      undoStack: [],
      redoStack: []
    };
  }
  
  // ===========================================================================
  // PERSISTENCE (localStorage)
  // ===========================================================================
  
  /**
   * Save level to localStorage
   */
  saveToStorage(): void {
    try {
      localStorage.setItem(this.STORAGE_KEY, JSON.stringify(this.levelData));
      console.log('[LevelEditor] Autosaved to localStorage');
    } catch (e) {
      console.warn('[LevelEditor] Failed to save to localStorage:', e);
    }
  }
  
  /**
   * Load level from localStorage
   */
  loadFromStorage(): LevelData | null {
    try {
      const data = localStorage.getItem(this.STORAGE_KEY);
      if (data) {
        return JSON.parse(data);
      }
    } catch (e) {
      console.warn('[LevelEditor] Failed to load from localStorage:', e);
    }
    return null;
  }
  
  /**
   * Clear autosaved level
   */
  clearStorage(): void {
    localStorage.removeItem(this.STORAGE_KEY);
    console.log('[LevelEditor] Cleared autosave');
  }
  
  /**
   * Schedule an autosave (debounced to avoid excessive writes)
   */
  private scheduleAutoSave(): void {
    if (this.autoSaveTimeout !== null) {
      clearTimeout(this.autoSaveTimeout);
    }
    this.autoSaveTimeout = window.setTimeout(() => {
      this.saveToStorage();
      this.autoSaveTimeout = null;
    }, 1000);  // Save 1 second after last change
  }

  // ===========================================================================
  // LEVEL MANAGEMENT
  // ===========================================================================

  /**
   * Create an empty level
   */
  createEmptyLevel(): LevelData {
    const now = new Date().toISOString();
    return {
      version: 1,
      name: 'Untitled Level',
      author: 'Unknown',
      created: now,
      modified: now,
      geometry: {
        objPath: '',
        scale: 0.05
      },
      entities: [],
      editorSettings: {
        gridSize: 1,
        snapToGrid: true,
        showGrid: true
      }
    };
  }

  /**
   * Get current level data (read-only copy)
   */
  getLevelData(): LevelData {
    return deepClone(this.levelData);
  }

  /**
   * Get current editor state
   */
  getState(): EditorState {
    return { ...this.state };
  }

  /**
   * Load level from JSON
   */
  loadLevel(data: LevelData): void {
    this.saveToUndoStack();
    this.levelData = deepClone(data);
    this.levelData.modified = new Date().toISOString();
    this.state.selectedEntityIds = [];
    this.emit({ type: 'level-loaded', data: this.levelData });
  }

  /**
   * Export level as JSON string
   */
  exportLevel(): string {
    this.levelData.modified = new Date().toISOString();
    return JSON.stringify(this.levelData, null, 2);
  }

  /**
   * Set level geometry (from TrenchBroom export)
   */
  setLevelGeometry(objPath: string, mtlPath?: string, scale: number = 0.05): void {
    this.saveToUndoStack();
    this.levelData.geometry = { objPath, mtlPath, scale };
  }

  /**
   * Update level metadata
   */
  setLevelMetadata(name: string, author: string): void {
    this.levelData.name = name;
    this.levelData.author = author;
    this.levelData.modified = new Date().toISOString();
  }

  // ===========================================================================
  // ENTITY MANAGEMENT
  // ===========================================================================

  /**
   * Get all entities
   */
  getEntities(): Entity[] {
    return deepClone(this.levelData.entities);
  }

  /**
   * Get entity by ID
   */
  getEntity(id: string): Entity | undefined {
    const entity = this.levelData.entities.find(e => e.id === id);
    return entity ? deepClone(entity) : undefined;
  }

  /**
   * Get entities by type
   */
  getEntitiesByType(type: EntityType): Entity[] {
    return deepClone(this.levelData.entities.filter(e => e.type === type));
  }

  /**
   * Create default entity based on type
   */
  createDefaultEntity(type: EntityType, position: Vec3): Entity {
    const base = {
      id: generateId(),
      name: `${type}_${this.levelData.entities.length + 1}`,
      position: { ...position },
      rotation: { x: 0, y: 0, z: 0 },
      scale: { x: 1, y: 1, z: 1 },
      visible: true,
      locked: false
    };

    switch (type) {
      case 'prop':
        return {
          ...base,
          type: 'prop',
          modelPath: '',
          castShadow: true,
          receiveShadow: true
        } as PropEntity;

      case 'light':
        return {
          ...base,
          type: 'light',
          name: `light_${this.levelData.entities.length + 1}`,
          config: {
            type: 'point',
            color: { r: 255, g: 200, b: 150 },
            intensity: 1,
            range: 10,
            castShadow: true
          }
        } as LightEntity;

      case 'player_spawn':
        return {
          ...base,
          type: 'player_spawn',
          name: 'player_spawn',
          isDefault: this.getEntitiesByType('player_spawn').length === 0
        } as PlayerSpawnEntity;

      case 'enemy_spawn':
        return {
          ...base,
          type: 'enemy_spawn',
          name: `enemy_spawn_${this.levelData.entities.length + 1}`,
          config: {
            enemyType: 'basic',
            count: 1,
            respawn: false,
            respawnDelay: 30
          }
        } as EnemySpawnEntity;

      case 'trigger':
        return {
          ...base,
          type: 'trigger',
          name: `trigger_${this.levelData.entities.length + 1}`,
          config: {
            shape: 'box',
            size: { x: 2, y: 2, z: 2 },
            event: 'on_enter',
            oneShot: true
          }
        } as TriggerEntity;

      case 'waypoint':
        return {
          ...base,
          type: 'waypoint',
          name: `waypoint_${this.levelData.entities.length + 1}`,
          connections: []
        } as WaypointEntity;

      default:
        throw new Error(`Unknown entity type: ${type}`);
    }
  }

  /**
   * Add entity to level
   */
  addEntity(entity: Entity): string {
    this.saveToUndoStack();
    
    // Ensure unique ID
    if (!entity.id) {
      entity.id = generateId();
    }
    
    // Snap to grid if enabled
    if (this.state.snapToGrid) {
      entity.position = this.snapPosition(entity.position);
    }
    
    this.levelData.entities.push(deepClone(entity));
    this.emit({ type: 'entity-created', entityId: entity.id, data: entity });
    
    return entity.id;
  }

  /**
   * Update entity properties
   */
  updateEntity(id: string, updates: Partial<Entity>): boolean {
    const index = this.levelData.entities.findIndex(e => e.id === id);
    if (index === -1) return false;
    
    this.saveToUndoStack();
    
    const entity = this.levelData.entities[index];
    
    // Merge updates
    Object.assign(entity, updates);
    
    // Snap position if enabled
    if (updates.position && this.state.snapToGrid) {
      entity.position = this.snapPosition(entity.position);
    }
    
    this.emit({ type: 'entity-modified', entityId: id, data: entity });
    return true;
  }

  /**
   * Delete entity
   */
  deleteEntity(id: string): boolean {
    const index = this.levelData.entities.findIndex(e => e.id === id);
    if (index === -1) return false;
    
    this.saveToUndoStack();
    
    this.levelData.entities.splice(index, 1);
    this.state.selectedEntityIds = this.state.selectedEntityIds.filter(i => i !== id);
    
    this.emit({ type: 'entity-deleted', entityId: id });
    return true;
  }

  /**
   * Delete all selected entities
   */
  deleteSelected(): number {
    const count = this.state.selectedEntityIds.length;
    if (count === 0) return 0;
    
    this.saveToUndoStack();
    
    for (const id of this.state.selectedEntityIds) {
      const index = this.levelData.entities.findIndex(e => e.id === id);
      if (index !== -1) {
        this.levelData.entities.splice(index, 1);
        this.emit({ type: 'entity-deleted', entityId: id });
      }
    }
    
    this.state.selectedEntityIds = [];
    return count;
  }

  /**
   * Duplicate selected entities
   */
  duplicateSelected(): string[] {
    const newIds: string[] = [];
    
    if (this.state.selectedEntityIds.length === 0) return newIds;
    
    this.saveToUndoStack();
    
    for (const id of this.state.selectedEntityIds) {
      const entity = this.levelData.entities.find(e => e.id === id);
      if (entity) {
        const clone = deepClone(entity);
        clone.id = generateId();
        clone.name = `${entity.name}_copy`;
        // Offset position slightly
        clone.position.x += this.state.gridSize;
        clone.position.z += this.state.gridSize;
        
        this.levelData.entities.push(clone);
        newIds.push(clone.id);
        this.emit({ type: 'entity-created', entityId: clone.id, data: clone });
      }
    }
    
    // Select the new entities
    this.state.selectedEntityIds = newIds;
    
    return newIds;
  }

  // ===========================================================================
  // SELECTION
  // ===========================================================================

  /**
   * Select entity
   */
  selectEntity(id: string, addToSelection: boolean = false): void {
    if (addToSelection) {
      if (!this.state.selectedEntityIds.includes(id)) {
        this.state.selectedEntityIds.push(id);
      }
    } else {
      this.state.selectedEntityIds = [id];
    }
    this.emit({ type: 'entity-selected', entityId: id });
  }

  /**
   * Deselect entity
   */
  deselectEntity(id: string): void {
    this.state.selectedEntityIds = this.state.selectedEntityIds.filter(i => i !== id);
    this.emit({ type: 'entity-deselected', entityId: id });
  }

  /**
   * Clear selection
   */
  clearSelection(): void {
    const ids = [...this.state.selectedEntityIds];
    this.state.selectedEntityIds = [];
    for (const id of ids) {
      this.emit({ type: 'entity-deselected', entityId: id });
    }
  }

  /**
   * Select all entities
   */
  selectAll(): void {
    this.state.selectedEntityIds = this.levelData.entities.map(e => e.id);
    for (const id of this.state.selectedEntityIds) {
      this.emit({ type: 'entity-selected', entityId: id });
    }
  }

  /**
   * Get selected entities
   */
  getSelectedEntities(): Entity[] {
    return this.state.selectedEntityIds
      .map(id => this.levelData.entities.find(e => e.id === id))
      .filter((e): e is Entity => e !== undefined)
      .map(e => deepClone(e));
  }

  // ===========================================================================
  // TOOLS & STATE
  // ===========================================================================

  /**
   * Set current tool
   */
  setTool(tool: EditorTool): void {
    this.state.currentTool = tool;
    this.emit({ type: 'tool-changed', data: { tool } });
  }

  /**
   * Set placement type for place tool
   */
  setPlacementType(type: EntityType, modelPath?: string): void {
    this.state.placementType = type;
    this.state.placementModelPath = modelPath;
  }

  /**
   * Toggle grid snapping
   */
  setSnapToGrid(enabled: boolean): void {
    this.state.snapToGrid = enabled;
  }

  /**
   * Set grid size
   */
  setGridSize(size: number): void {
    this.state.gridSize = Math.max(0.1, size);
  }

  /**
   * Toggle grid visibility
   */
  setShowGrid(visible: boolean): void {
    this.state.showGrid = visible;
  }

  /**
   * Toggle helper visibility (light ranges, triggers, etc.)
   */
  setShowHelpers(visible: boolean): void {
    this.state.showHelpers = visible;
  }

  /**
   * Activate/deactivate editor mode
   */
  setActive(active: boolean): void {
    this.state.isActive = active;
    if (!active) {
      this.clearSelection();
    }
  }

  // ===========================================================================
  // GRID & SNAPPING
  // ===========================================================================

  /**
   * Snap position to grid
   */
  snapPosition(position: Vec3): Vec3 {
    const grid = this.state.gridSize;
    return {
      x: Math.round(position.x / grid) * grid,
      y: Math.round(position.y / grid) * grid,
      z: Math.round(position.z / grid) * grid
    };
  }

  /**
   * Snap rotation to 45-degree increments
   */
  snapRotation(rotation: Vec3, increment: number = Math.PI / 4): Vec3 {
    return {
      x: Math.round(rotation.x / increment) * increment,
      y: Math.round(rotation.y / increment) * increment,
      z: Math.round(rotation.z / increment) * increment
    };
  }

  // ===========================================================================
  // UNDO / REDO
  // ===========================================================================

  /**
   * Save current state to undo stack
   */
  private saveToUndoStack(): void {
    this.state.undoStack.push(deepClone(this.levelData));
    
    // Limit stack size
    if (this.state.undoStack.length > this.MAX_HISTORY) {
      this.state.undoStack.shift();
    }
    
    // Clear redo stack on new action
    this.state.redoStack = [];
    
    // Auto-save to localStorage
    this.scheduleAutoSave();
  }

  /**
   * Undo last action
   */
  undo(): boolean {
    if (this.state.undoStack.length === 0) return false;
    
    // Save current state to redo stack
    this.state.redoStack.push(deepClone(this.levelData));
    
    // Restore previous state
    this.levelData = this.state.undoStack.pop()!;
    this.state.selectedEntityIds = [];
    
    this.emit({ type: 'undo' });
    return true;
  }

  /**
   * Redo last undone action
   */
  redo(): boolean {
    if (this.state.redoStack.length === 0) return false;
    
    // Save current state to undo stack
    this.state.undoStack.push(deepClone(this.levelData));
    
    // Restore state from redo stack
    this.levelData = this.state.redoStack.pop()!;
    this.state.selectedEntityIds = [];
    
    this.emit({ type: 'redo' });
    return true;
  }

  /**
   * Check if undo is available
   */
  canUndo(): boolean {
    return this.state.undoStack.length > 0;
  }

  /**
   * Check if redo is available
   */
  canRedo(): boolean {
    return this.state.redoStack.length > 0;
  }

  // ===========================================================================
  // MODEL CATALOG
  // ===========================================================================

  /**
   * Set model catalog (available props)
   */
  setModelCatalog(catalog: ModelCatalog): void {
    this.modelCatalog = catalog;
  }

  /**
   * Get model catalog
   */
  getModelCatalog(): ModelCatalog {
    return deepClone(this.modelCatalog);
  }

  /**
   * Add model to catalog
   */
  addModelToCatalog(entry: ModelCatalogEntry): void {
    // Ensure unique ID
    if (!entry.id) {
      entry.id = generateId();
    }
    
    // Add category if new
    if (!this.modelCatalog.categories.includes(entry.category)) {
      this.modelCatalog.categories.push(entry.category);
    }
    
    this.modelCatalog.models.push(entry);
  }

  /**
   * Get models by category
   */
  getModelsByCategory(category: string): ModelCatalogEntry[] {
    return this.modelCatalog.models.filter(m => m.category === category);
  }

  // ===========================================================================
  // EVENTS
  // ===========================================================================

  /**
   * Subscribe to editor events
   */
  on(eventType: EditorEventType, callback: EditorEventCallback): void {
    if (!this.eventListeners.has(eventType)) {
      this.eventListeners.set(eventType, []);
    }
    this.eventListeners.get(eventType)!.push(callback);
  }

  /**
   * Unsubscribe from editor events
   */
  off(eventType: EditorEventType, callback: EditorEventCallback): void {
    const listeners = this.eventListeners.get(eventType);
    if (listeners) {
      const index = listeners.indexOf(callback);
      if (index !== -1) {
        listeners.splice(index, 1);
      }
    }
  }

  /**
   * Emit an event
   */
  private emit(event: EditorEvent): void {
    const listeners = this.eventListeners.get(event.type);
    if (listeners) {
      for (const callback of listeners) {
        callback(event);
      }
    }
  }

  // ===========================================================================
  // VALIDATION
  // ===========================================================================

  /**
   * Validate level data
   */
  validateLevel(): { valid: boolean; errors: string[] } {
    const errors: string[] = [];
    
    // Check for player spawn
    const playerSpawns = this.getEntitiesByType('player_spawn');
    if (playerSpawns.length === 0) {
      errors.push('Level has no player spawn point');
    }
    
    // Check for default player spawn
    const defaultSpawn = playerSpawns.find(
      (e) => (e as PlayerSpawnEntity).isDefault
    );
    if (playerSpawns.length > 0 && !defaultSpawn) {
      errors.push('No default player spawn point set');
    }
    
    // Check for level geometry
    if (!this.levelData.geometry.objPath) {
      errors.push('Level has no geometry (OBJ file)');
    }
    
    // Check for orphaned waypoint connections
    const waypointIds = new Set(
      this.getEntitiesByType('waypoint').map(e => e.id)
    );
    for (const entity of this.getEntitiesByType('waypoint')) {
      const waypoint = entity as WaypointEntity;
      for (const connectionId of waypoint.connections) {
        if (!waypointIds.has(connectionId)) {
          errors.push(`Waypoint ${waypoint.name} has invalid connection: ${connectionId}`);
        }
      }
    }
    
    return {
      valid: errors.length === 0,
      errors
    };
  }
}
