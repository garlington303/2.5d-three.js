// ============================================================================
// LEVEL EDITOR - MAIN ENTRY POINT
// ============================================================================
// Combines EditorCore, ThreeAdapter, and EditorUI into a complete level editor
// ============================================================================

import * as THREE from 'three';
import { EditorCore } from './EditorCore';
import { ThreeAdapter } from './ThreeAdapter';
import { EditorUI } from './EditorUI';
import { LevelData, Entity, ModelCatalog } from './types';

/**
 * LevelEditor - Main class that combines all editor components
 * 
 * Usage:
 * ```typescript
 * const editor = new LevelEditor(scene, camera, renderer);
 * 
 * // Toggle editor on/off
 * editor.toggle(); // or editor.show() / editor.hide()
 * 
 * // Load a level
 * await editor.loadLevel('/path/to/level.json');
 * 
 * // Load level geometry
 * await editor.loadLevelGeometry('/path/to/level.obj', '/path/to/level.mtl');
 * 
 * // In your game loop
 * editor.update();
 * ```
 */
export class LevelEditor {
  private core: EditorCore;
  private adapter: ThreeAdapter;
  private ui: EditorUI;

  constructor(
    scene: THREE.Scene,
    camera: THREE.PerspectiveCamera,
    renderer: THREE.WebGLRenderer
  ) {
    // Initialize core (engine-agnostic logic)
    this.core = new EditorCore();
    
    // Initialize Three.js adapter
    this.adapter = new ThreeAdapter(this.core, scene, camera, renderer);
    
    // Initialize UI
    this.ui = new EditorUI(this.core, this.adapter);
    
    // Setup default model catalog
    this.setupDefaultCatalog();
  }

  // ===========================================================================
  // PUBLIC API
  // ===========================================================================

  /**
   * Show the editor
   */
  show(): void {
    this.ui.show();
  }

  /**
   * Hide the editor
   */
  hide(): void {
    this.ui.hide();
  }

  /**
   * Toggle editor visibility
   */
  toggle(): void {
    this.ui.toggle();
  }

  /**
   * Check if editor is visible
   */
  isVisible(): boolean {
    return this.ui.getIsVisible();
  }

  /**
   * Check if editor is active
   */
  isActive(): boolean {
    return this.core.getState().isActive;
  }

  /**
   * Update editor (call each frame)
   */
  update(): void {
    if (this.core.getState().isActive) {
      this.adapter.update();
    }
  }

  // ===========================================================================
  // LEVEL OPERATIONS
  // ===========================================================================

  /**
   * Load level from file path
   */
  async loadLevel(url: string): Promise<void> {
    const response = await fetch(url);
    const data = await response.json();
    this.core.loadLevel(data);
    
    // Also load geometry if specified
    if (data.geometry?.objPath) {
      await this.adapter.loadLevelGeometry(
        data.geometry.objPath,
        data.geometry.mtlPath,
        data.geometry.scale
      );
    }
  }

  /**
   * Load level from data object
   */
  loadLevelData(data: LevelData): void {
    this.core.loadLevel(data);
  }

  /**
   * Get current level data
   */
  getLevelData(): LevelData {
    return this.core.getLevelData();
  }

  /**
   * Export level as JSON string
   */
  exportLevel(): string {
    return this.core.exportLevel();
  }

  /**
   * Load level geometry (OBJ file)
   */
  async loadLevelGeometry(
    objPath: string, 
    mtlPath?: string, 
    scale: number = 0.05
  ): Promise<THREE.Mesh[]> {
    return this.adapter.loadLevelGeometry(objPath, mtlPath, scale);
  }

  // ===========================================================================
  // ENTITY OPERATIONS
  // ===========================================================================

  /**
   * Get all entities
   */
  getEntities(): Entity[] {
    return this.core.getEntities();
  }

  /**
   * Get default player spawn position
   */
  getPlayerSpawn(): { x: number; y: number; z: number } | null {
    const spawns = this.core.getEntitiesByType('player_spawn');
    const defaultSpawn = spawns.find(s => (s as any).isDefault);
    
    if (defaultSpawn) {
      return { ...defaultSpawn.position };
    }
    
    if (spawns.length > 0) {
      return { ...spawns[0].position };
    }
    
    return null;
  }

  /**
   * Get all enemy spawn points
   */
  getEnemySpawns(): Array<{
    position: { x: number; y: number; z: number };
    enemyType: string;
    count: number;
    respawn: boolean;
    respawnDelay: number;
  }> {
    return this.core.getEntitiesByType('enemy_spawn').map(e => ({
      position: { ...e.position },
      ...(e as any).config
    }));
  }

  /**
   * Get all trigger zones
   */
  getTriggers(): Array<{
    id: string;
    position: { x: number; y: number; z: number };
    shape: 'box' | 'sphere';
    size: { x: number; y: number; z: number };
    radius?: number;
    event: string;
    oneShot: boolean;
    data?: Record<string, any>;
  }> {
    return this.core.getEntitiesByType('trigger').map(e => ({
      id: e.id,
      position: { ...e.position },
      ...(e as any).config
    }));
  }

  /**
   * Get all lights
   */
  getLights(): Array<{
    position: { x: number; y: number; z: number };
    type: 'point' | 'spot' | 'directional';
    color: { r: number; g: number; b: number };
    intensity: number;
    range: number;
    castShadow: boolean;
  }> {
    return this.core.getEntitiesByType('light').map(e => ({
      position: { ...e.position },
      ...(e as any).config
    }));
  }

  /**
   * Get all props
   */
  getProps(): Array<{
    position: { x: number; y: number; z: number };
    rotation: { x: number; y: number; z: number };
    scale: { x: number; y: number; z: number };
    modelPath: string;
    castShadow: boolean;
    receiveShadow: boolean;
  }> {
    return this.core.getEntitiesByType('prop').map(e => ({
      position: { ...e.position },
      rotation: { ...e.rotation },
      scale: { ...e.scale },
      modelPath: (e as any).modelPath,
      castShadow: (e as any).castShadow,
      receiveShadow: (e as any).receiveShadow
    }));
  }

  // ===========================================================================
  // MODEL CATALOG
  // ===========================================================================

  /**
   * Set model catalog
   */
  setModelCatalog(catalog: ModelCatalog): void {
    this.core.setModelCatalog(catalog);
  }

  /**
   * Add model to catalog
   */
  addModelToCatalog(
    name: string, 
    path: string, 
    category: string = 'Props',
    thumbnail?: string
  ): void {
    this.core.addModelToCatalog({
      id: `${Date.now()}-${Math.random().toString(36).substr(2, 9)}`,
      name,
      path,
      category,
      thumbnail
    });
  }

  /**
   * Setup default model catalog from existing models
   */
  private setupDefaultCatalog(): void {
    // Add known dungeon models
    this.addModelToCatalog('Dungeon Chest', '/models/dungeon/Dungeon-Chest.glb', 'Dungeon');
    
    // You can add more default models here
  }

  // ===========================================================================
  // UNDO / REDO
  // ===========================================================================

  /**
   * Undo last action
   */
  undo(): boolean {
    return this.core.undo();
  }

  /**
   * Redo last undone action
   */
  redo(): boolean {
    return this.core.redo();
  }

  // ===========================================================================
  // VALIDATION
  // ===========================================================================

  /**
   * Validate level
   */
  validate(): { valid: boolean; errors: string[] } {
    return this.core.validateLevel();
  }

  // ===========================================================================
  // INTERNAL ACCESS (for advanced usage)
  // ===========================================================================

  /**
   * Get core editor (for direct access to EditorCore)
   */
  getCore(): EditorCore {
    return this.core;
  }

  /**
   * Get adapter (for direct access to ThreeAdapter)
   */
  getAdapter(): ThreeAdapter {
    return this.adapter;
  }

  /**
   * Get the currently active camera (editor camera when editing, game camera otherwise)
   */
  getActiveCamera(): THREE.PerspectiveCamera {
    return this.adapter.getActiveCamera();
  }

  // ===========================================================================
  // CLEANUP
  // ===========================================================================

  /**
   * Dispose of all resources
   */
  dispose(): void {
    this.adapter.dispose();
  }
}

// Re-export types for convenience
export * from './types';
export { EditorCore } from './EditorCore';
export { ThreeAdapter } from './ThreeAdapter';
export { EditorUI } from './EditorUI';
