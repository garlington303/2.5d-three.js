// ============================================================================
// LEVEL EDITOR - THREE.JS ADAPTER
// ============================================================================
// Bridges EditorCore to Three.js for rendering and interaction
// Swap this file for BabylonAdapter.ts to use with Babylon.js
// ============================================================================

import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { TransformControls } from 'three/examples/jsm/controls/TransformControls.js';
import { OBJLoader } from 'three/examples/jsm/loaders/OBJLoader.js';
import { MTLLoader } from 'three/examples/jsm/loaders/MTLLoader.js';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';

import { EditorCore } from './EditorCore';
import {
  Entity,
  EntityType,
  Vec3,
  LightEntity,
  PropEntity,
  PlayerSpawnEntity,
  EnemySpawnEntity,
  TriggerEntity,
  WaypointEntity
} from './types';

/**
 * Three.js specific adapter for the level editor
 */
export class ThreeAdapter {
  private core: EditorCore;
  private scene: THREE.Scene;
  private camera: THREE.PerspectiveCamera;
  private renderer: THREE.WebGLRenderer;
  
  // Editor-specific
  private editorScene: THREE.Scene;        // Separate scene for editor objects
  private orbitControls: OrbitControls;
  private transformControls: TransformControls;
  private gridHelper: THREE.GridHelper;
  private raycaster: THREE.Raycaster;
  private mouse: THREE.Vector2;
  
  // Entity visualization
  private entityMeshes: Map<string, THREE.Object3D> = new Map();
  private helperMeshes: Map<string, THREE.Object3D> = new Map();
  private placementPreview: THREE.Object3D | null = null;
  
  // Level geometry
  private levelGeometry: THREE.Group | null = null;
  
  // Loaders
  private objLoader: OBJLoader;
  private mtlLoader: MTLLoader;
  private gltfLoader: GLTFLoader;
  private textureLoader: THREE.TextureLoader;
  
  // State
  private isMouseDown = false;
  private isDragging = false;
  
  // Helper geometries (reusable)
  private readonly helperGeometries = {
    playerSpawn: new THREE.ConeGeometry(0.3, 0.8, 8),
    enemySpawn: new THREE.OctahedronGeometry(0.4),
    waypoint: new THREE.SphereGeometry(0.2, 8, 8),
    trigger: new THREE.BoxGeometry(1, 1, 1),
    light: new THREE.SphereGeometry(0.15, 8, 8)
  };
  
  // Helper materials (reusable)
  private readonly helperMaterials = {
    playerSpawn: new THREE.MeshBasicMaterial({ 
      color: 0x00ff00, 
      transparent: true, 
      opacity: 0.8 
    }),
    enemySpawn: new THREE.MeshBasicMaterial({ 
      color: 0xff4444, 
      transparent: true, 
      opacity: 0.8 
    }),
    waypoint: new THREE.MeshBasicMaterial({ 
      color: 0x4488ff, 
      transparent: true, 
      opacity: 0.8 
    }),
    trigger: new THREE.MeshBasicMaterial({ 
      color: 0xffff00, 
      transparent: true, 
      opacity: 0.3,
      wireframe: true 
    }),
    triggerSolid: new THREE.MeshBasicMaterial({ 
      color: 0xffff00, 
      transparent: true, 
      opacity: 0.15 
    }),
    light: new THREE.MeshBasicMaterial({ 
      color: 0xffffaa 
    }),
    lightRange: new THREE.MeshBasicMaterial({ 
      color: 0xffffaa, 
      transparent: true, 
      opacity: 0.1,
      wireframe: true 
    }),
    selected: new THREE.MeshBasicMaterial({ 
      color: 0x00ffff, 
      transparent: true, 
      opacity: 0.5,
      wireframe: true 
    }),
    waypointLine: new THREE.LineBasicMaterial({ 
      color: 0x4488ff, 
      transparent: true, 
      opacity: 0.5 
    })
  };

  constructor(
    core: EditorCore,
    scene: THREE.Scene,
    camera: THREE.PerspectiveCamera,
    renderer: THREE.WebGLRenderer
  ) {
    this.core = core;
    this.scene = scene;
    this.camera = camera;  // This will be swapped to editor camera when active
    this.renderer = renderer;
    
    // Store reference to game camera
    (this as any).gameCamera = camera;
    
    // Create separate editor camera for free-cam mode
    (this as any).editorCamera = new THREE.PerspectiveCamera(
      60,
      window.innerWidth / window.innerHeight,
      0.1,
      1000
    );
    // Position editor camera for a good overview
    (this as any).editorCamera.position.set(0, 15, 20);
    (this as any).editorCamera.lookAt(0, 0, 0);
    
    // Create editor-specific scene for overlays
    this.editorScene = new THREE.Scene();
    
    // Initialize loaders
    this.objLoader = new OBJLoader();
    this.mtlLoader = new MTLLoader();
    this.gltfLoader = new GLTFLoader();
    this.textureLoader = new THREE.TextureLoader();
    
    // Initialize raycaster
    this.raycaster = new THREE.Raycaster();
    this.mouse = new THREE.Vector2();
    
    // Create grid
    this.gridHelper = new THREE.GridHelper(100, 100, 0x444444, 0x222222);
    this.gridHelper.visible = false;
    this.scene.add(this.gridHelper);
    
    // Create orbit controls for EDITOR camera (not game camera)
    this.orbitControls = new OrbitControls((this as any).editorCamera, this.renderer.domElement);
    this.orbitControls.enableDamping = true;
    this.orbitControls.dampingFactor = 0.1;
    this.orbitControls.enabled = false; // Disabled until editor mode
    
    // Create transform controls for EDITOR camera
    this.transformControls = new TransformControls((this as any).editorCamera, this.renderer.domElement);
    this.transformControls.visible = false;
    this.scene.add(this.transformControls);
    
    // Transform controls events
    this.transformControls.addEventListener('dragging-changed', (event: any) => {
      this.orbitControls.enabled = !event.value;
      this.isDragging = event.value as boolean;
    });
    
    this.transformControls.addEventListener('objectChange', () => {
      this.syncTransformToCore();
    });
    
    // Subscribe to core events
    this.subscribeToEvents();
    
    // Setup input handlers
    this.setupInputHandlers();
  }

  // ===========================================================================
  // INITIALIZATION
  // ===========================================================================

  /**
   * Subscribe to EditorCore events
   */
  private subscribeToEvents(): void {
    this.core.on('entity-created', (event) => {
      if (event.data) {
        this.createEntityVisualization(event.data as Entity);
      }
    });
    
    this.core.on('entity-deleted', (event) => {
      if (event.entityId) {
        this.removeEntityVisualization(event.entityId);
      }
    });
    
    this.core.on('entity-modified', (event) => {
      if (event.entityId && event.data) {
        this.updateEntityVisualization(event.entityId, event.data as Entity);
      }
    });
    
    this.core.on('entity-selected', (event) => {
      if (event.entityId) {
        this.highlightEntity(event.entityId, true);
        this.attachTransformControls(event.entityId);
      }
    });
    
    this.core.on('entity-deselected', (event) => {
      if (event.entityId) {
        this.highlightEntity(event.entityId, false);
      }
      // Detach if no selection
      if (this.core.getState().selectedEntityIds.length === 0) {
        this.transformControls.detach();
      }
    });
    
    this.core.on('level-loaded', () => {
      this.rebuildAllVisualizations();
    });
    
    this.core.on('undo', () => {
      this.rebuildAllVisualizations();
    });
    
    this.core.on('redo', () => {
      this.rebuildAllVisualizations();
    });
    
    this.core.on('tool-changed', (event) => {
      const tool = event.data?.tool;
      if (tool === 'select') {
        this.transformControls.setMode('translate');
      } else if (tool === 'rotate') {
        this.transformControls.setMode('rotate');
      } else if (tool === 'scale') {
        this.transformControls.setMode('scale');
      }
    });
  }

  /**
   * Setup input event handlers
   */
  private setupInputHandlers(): void {
    const canvas = this.renderer.domElement;
    
    canvas.addEventListener('mousedown', (e) => this.onMouseDown(e));
    canvas.addEventListener('mousemove', (e) => this.onMouseMove(e));
    canvas.addEventListener('mouseup', (e) => this.onMouseUp(e));
    canvas.addEventListener('click', (e) => this.onClick(e));
    
    window.addEventListener('keydown', (e) => this.onKeyDown(e));
  }

  // ===========================================================================
  // EDITOR MODE
  // ===========================================================================

  /**
   * Enable editor mode
   */
  enable(): void {
    this.core.setActive(true);
    
    // Switch to editor camera
    this.camera = (this as any).editorCamera;
    
    this.orbitControls.enabled = true;
    this.gridHelper.visible = this.core.getState().showGrid;
    this.transformControls.visible = true;
    
    // Rebuild visualizations
    this.rebuildAllVisualizations();
  }

  /**
   * Disable editor mode
   */
  disable(): void {
    this.core.setActive(false);
    
    // Switch back to game camera
    this.camera = (this as any).gameCamera;
    
    this.orbitControls.enabled = false;
    this.gridHelper.visible = false;
    this.transformControls.visible = false;
    this.transformControls.detach();
    
    // Hide all helper meshes but keep entity meshes
    for (const helper of this.helperMeshes.values()) {
      helper.visible = false;
    }
  }

  /**
   * Get the currently active camera (editor or game)
   */
  getActiveCamera(): THREE.PerspectiveCamera {
    return this.camera;
  }

  /**
   * Update editor (call each frame)
   */
  update(): void {
    if (!this.core.getState().isActive) return;
    
    this.orbitControls.update();
    
    // Update placement preview position
    if (this.placementPreview && this.core.getState().currentTool === 'place') {
      const intersection = this.getMouseWorldPosition();
      if (intersection) {
        const pos = this.core.getState().snapToGrid 
          ? this.core.snapPosition(intersection)
          : intersection;
        this.placementPreview.position.set(pos.x, pos.y, pos.z);
      }
    }
  }

  // ===========================================================================
  // LEVEL GEOMETRY
  // ===========================================================================

  /**
   * Load level geometry from OBJ file
   */
  async loadLevelGeometry(objPath: string, mtlPath?: string, scale: number = 0.05): Promise<THREE.Mesh[]> {
    // Remove existing geometry
    if (this.levelGeometry) {
      this.scene.remove(this.levelGeometry);
      this.levelGeometry = null;
    }
    
    return new Promise((resolve, reject) => {
      const loadObj = (materials?: MTLLoader.MaterialCreator) => {
        if (materials) {
          this.objLoader.setMaterials(materials);
        }
        
        this.objLoader.load(
          objPath,
          (group) => {
            group.scale.setScalar(scale);
            
            const colliders: THREE.Mesh[] = [];
            group.traverse((child) => {
              if ((child as THREE.Mesh).isMesh) {
                const mesh = child as THREE.Mesh;
                mesh.castShadow = true;
                mesh.receiveShadow = true;
                mesh.userData.isLevelGeometry = true;
                colliders.push(mesh);
              }
            });
            
            this.levelGeometry = group;
            this.scene.add(group);
            
            // Update core
            this.core.setLevelGeometry(objPath, mtlPath, scale);
            
            resolve(colliders);
          },
          undefined,
          reject
        );
      };
      
      if (mtlPath) {
        this.mtlLoader.load(
          mtlPath,
          (materials) => {
            materials.preload();
            loadObj(materials);
          },
          undefined,
          () => loadObj() // Fallback without materials
        );
      } else {
        loadObj();
      }
    });
  }

  // ===========================================================================
  // ENTITY VISUALIZATION
  // ===========================================================================

  /**
   * Create visual representation of an entity
   */
  private async createEntityVisualization(entity: Entity): Promise<void> {
    let mesh: THREE.Object3D;
    
    switch (entity.type) {
      case 'prop':
        mesh = await this.createPropMesh(entity as PropEntity);
        break;
      case 'light':
        mesh = this.createLightMesh(entity as LightEntity);
        break;
      case 'player_spawn':
        mesh = this.createPlayerSpawnMesh(entity as PlayerSpawnEntity);
        break;
      case 'enemy_spawn':
        mesh = this.createEnemySpawnMesh(entity as EnemySpawnEntity);
        break;
      case 'trigger':
        mesh = this.createTriggerMesh(entity as TriggerEntity);
        break;
      case 'waypoint':
        mesh = this.createWaypointMesh(entity as WaypointEntity);
        break;
      default:
        console.warn(`Unknown entity type: ${(entity as any).type}`);
        return;
    }
    
    // Set transform
    mesh.position.set(entity.position.x, entity.position.y, entity.position.z);
    mesh.rotation.set(entity.rotation.x, entity.rotation.y, entity.rotation.z);
    mesh.scale.set(entity.scale.x, entity.scale.y, entity.scale.z);
    
    // Store entity ID for raycasting
    mesh.userData.entityId = entity.id;
    mesh.userData.entityType = entity.type;
    
    this.entityMeshes.set(entity.id, mesh);
    this.scene.add(mesh);
  }

  /**
   * Create prop mesh (load OBJ/GLB model)
   */
  private async createPropMesh(entity: PropEntity): Promise<THREE.Object3D> {
    if (!entity.modelPath) {
      // Placeholder cube
      const geo = new THREE.BoxGeometry(1, 1, 1);
      const mat = new THREE.MeshStandardMaterial({ color: 0x888888 });
      return new THREE.Mesh(geo, mat);
    }
    
    const ext = entity.modelPath.toLowerCase().split('.').pop();
    
    return new Promise((resolve) => {
      if (ext === 'glb' || ext === 'gltf') {
        this.gltfLoader.load(
          entity.modelPath,
          (gltf) => {
            gltf.scene.traverse((child) => {
              if ((child as THREE.Mesh).isMesh) {
                child.castShadow = entity.castShadow;
                child.receiveShadow = entity.receiveShadow;
              }
            });
            resolve(gltf.scene);
          },
          undefined,
          () => {
            // Fallback to placeholder
            const geo = new THREE.BoxGeometry(1, 1, 1);
            const mat = new THREE.MeshStandardMaterial({ color: 0xff0000 });
            resolve(new THREE.Mesh(geo, mat));
          }
        );
      } else {
        this.objLoader.load(
          entity.modelPath,
          (obj) => {
            obj.traverse((child) => {
              if ((child as THREE.Mesh).isMesh) {
                child.castShadow = entity.castShadow;
                child.receiveShadow = entity.receiveShadow;
              }
            });
            resolve(obj);
          },
          undefined,
          () => {
            // Fallback to placeholder
            const geo = new THREE.BoxGeometry(1, 1, 1);
            const mat = new THREE.MeshStandardMaterial({ color: 0xff0000 });
            resolve(new THREE.Mesh(geo, mat));
          }
        );
      }
    });
  }

  /**
   * Create light visualization
   */
  private createLightMesh(entity: LightEntity): THREE.Object3D {
    const group = new THREE.Group();
    
    // Light icon
    const iconMesh = new THREE.Mesh(
      this.helperGeometries.light,
      this.helperMaterials.light.clone()
    );
    (iconMesh.material as THREE.MeshBasicMaterial).color.setRGB(
      entity.config.color.r / 255,
      entity.config.color.g / 255,
      entity.config.color.b / 255
    );
    group.add(iconMesh);
    
    // Actual light
    const color = new THREE.Color(
      entity.config.color.r / 255,
      entity.config.color.g / 255,
      entity.config.color.b / 255
    );
    
    let light: THREE.Light;
    if (entity.config.type === 'point') {
      light = new THREE.PointLight(color, entity.config.intensity, entity.config.range);
      (light as THREE.PointLight).castShadow = entity.config.castShadow;
    } else if (entity.config.type === 'spot') {
      light = new THREE.SpotLight(
        color, 
        entity.config.intensity, 
        entity.config.range,
        entity.config.angle || Math.PI / 4,
        entity.config.penumbra || 0.1
      );
      (light as THREE.SpotLight).castShadow = entity.config.castShadow;
    } else {
      light = new THREE.DirectionalLight(color, entity.config.intensity);
      (light as THREE.DirectionalLight).castShadow = entity.config.castShadow;
    }
    
    group.add(light);
    
    // Range helper (for point/spot lights)
    if (entity.config.type !== 'directional' && this.core.getState().showHelpers) {
      const rangeGeo = new THREE.SphereGeometry(entity.config.range, 16, 16);
      const rangeMesh = new THREE.Mesh(rangeGeo, this.helperMaterials.lightRange);
      rangeMesh.userData.isHelper = true;
      group.add(rangeMesh);
      this.helperMeshes.set(`${entity.id}_range`, rangeMesh);
    }
    
    return group;
  }

  /**
   * Create player spawn visualization
   */
  private createPlayerSpawnMesh(entity: PlayerSpawnEntity): THREE.Object3D {
    const mesh = new THREE.Mesh(
      this.helperGeometries.playerSpawn,
      entity.isDefault 
        ? this.helperMaterials.playerSpawn 
        : this.helperMaterials.playerSpawn.clone()
    );
    
    if (!entity.isDefault) {
      (mesh.material as THREE.MeshBasicMaterial).opacity = 0.5;
    }
    
    // Rotate to point up
    mesh.rotation.x = Math.PI;
    
    return mesh;
  }

  /**
   * Create enemy spawn visualization
   */
  private createEnemySpawnMesh(entity: EnemySpawnEntity): THREE.Object3D {
    const mesh = new THREE.Mesh(
      this.helperGeometries.enemySpawn,
      this.helperMaterials.enemySpawn
    );
    return mesh;
  }

  /**
   * Create trigger zone visualization
   */
  private createTriggerMesh(entity: TriggerEntity): THREE.Object3D {
    const group = new THREE.Group();
    
    let geo: THREE.BufferGeometry;
    if (entity.config.shape === 'sphere') {
      geo = new THREE.SphereGeometry(entity.config.radius || 1, 16, 16);
    } else {
      geo = new THREE.BoxGeometry(
        entity.config.size.x,
        entity.config.size.y,
        entity.config.size.z
      );
    }
    
    // Wireframe
    const wireMesh = new THREE.Mesh(geo, this.helperMaterials.trigger);
    group.add(wireMesh);
    
    // Solid (very transparent)
    const solidMesh = new THREE.Mesh(geo.clone(), this.helperMaterials.triggerSolid);
    group.add(solidMesh);
    
    return group;
  }

  /**
   * Create waypoint visualization
   */
  private createWaypointMesh(entity: WaypointEntity): THREE.Object3D {
    const mesh = new THREE.Mesh(
      this.helperGeometries.waypoint,
      this.helperMaterials.waypoint
    );
    return mesh;
  }

  /**
   * Remove entity visualization
   */
  private removeEntityVisualization(entityId: string): void {
    const mesh = this.entityMeshes.get(entityId);
    if (mesh) {
      this.scene.remove(mesh);
      this.entityMeshes.delete(entityId);
    }
    
    // Remove any associated helpers
    const helper = this.helperMeshes.get(`${entityId}_range`);
    if (helper) {
      this.scene.remove(helper);
      this.helperMeshes.delete(`${entityId}_range`);
    }
  }

  /**
   * Update entity visualization
   */
  private updateEntityVisualization(entityId: string, entity: Entity): void {
    const mesh = this.entityMeshes.get(entityId);
    if (!mesh) return;
    
    mesh.position.set(entity.position.x, entity.position.y, entity.position.z);
    mesh.rotation.set(entity.rotation.x, entity.rotation.y, entity.rotation.z);
    mesh.scale.set(entity.scale.x, entity.scale.y, entity.scale.z);
    mesh.visible = entity.visible;
  }

  /**
   * Rebuild all visualizations (after undo/redo/load)
   */
  private rebuildAllVisualizations(): void {
    // Clear existing
    for (const mesh of this.entityMeshes.values()) {
      this.scene.remove(mesh);
    }
    this.entityMeshes.clear();
    
    for (const helper of this.helperMeshes.values()) {
      this.scene.remove(helper);
    }
    this.helperMeshes.clear();
    
    // Rebuild
    for (const entity of this.core.getEntities()) {
      this.createEntityVisualization(entity);
    }
  }

  /**
   * Highlight/unhighlight entity
   */
  private highlightEntity(entityId: string, highlight: boolean): void {
    const mesh = this.entityMeshes.get(entityId);
    if (!mesh) return;
    
    if (highlight) {
      // Add outline effect (simple approach: scale up slightly)
      mesh.userData.originalScale = mesh.scale.clone();
    } else {
      // Restore original scale
      if (mesh.userData.originalScale) {
        mesh.scale.copy(mesh.userData.originalScale);
      }
    }
  }

  /**
   * Attach transform controls to entity
   */
  private attachTransformControls(entityId: string): void {
    const mesh = this.entityMeshes.get(entityId);
    if (mesh) {
      this.transformControls.attach(mesh);
    }
  }

  /**
   * Sync transform controls changes back to core
   */
  private syncTransformToCore(): void {
    const object = this.transformControls.object;
    if (!object || !object.userData.entityId) return;
    
    const entityId = object.userData.entityId;
    
    this.core.updateEntity(entityId, {
      position: {
        x: object.position.x,
        y: object.position.y,
        z: object.position.z
      },
      rotation: {
        x: object.rotation.x,
        y: object.rotation.y,
        z: object.rotation.z
      },
      scale: {
        x: object.scale.x,
        y: object.scale.y,
        z: object.scale.z
      }
    });
  }

  // ===========================================================================
  // INPUT HANDLING
  // ===========================================================================

  /**
   * Get world position under mouse
   */
  private getMouseWorldPosition(): Vec3 | null {
    this.raycaster.setFromCamera(this.mouse, this.camera);
    
    // First try to hit level geometry
    if (this.levelGeometry) {
      const hits = this.raycaster.intersectObject(this.levelGeometry, true);
      if (hits.length > 0) {
        return {
          x: hits[0].point.x,
          y: hits[0].point.y,
          z: hits[0].point.z
        };
      }
    }
    
    // Fallback to ground plane
    const plane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
    const intersection = new THREE.Vector3();
    this.raycaster.ray.intersectPlane(plane, intersection);
    
    if (intersection) {
      return { x: intersection.x, y: intersection.y, z: intersection.z };
    }
    
    return null;
  }

  /**
   * Get entity under mouse
   */
  private getEntityUnderMouse(): string | null {
    this.raycaster.setFromCamera(this.mouse, this.camera);
    
    const meshes = Array.from(this.entityMeshes.values());
    const hits = this.raycaster.intersectObjects(meshes, true);
    
    for (const hit of hits) {
      let obj: THREE.Object3D | null = hit.object;
      while (obj) {
        if (obj.userData.entityId) {
          return obj.userData.entityId;
        }
        obj = obj.parent;
      }
    }
    
    return null;
  }

  private updateMousePosition(event: MouseEvent): void {
    const rect = this.renderer.domElement.getBoundingClientRect();
    this.mouse.x = ((event.clientX - rect.left) / rect.width) * 2 - 1;
    this.mouse.y = -((event.clientY - rect.top) / rect.height) * 2 + 1;
  }

  private onMouseDown(event: MouseEvent): void {
    if (!this.core.getState().isActive) return;
    this.isMouseDown = true;
    this.updateMousePosition(event);
  }

  private onMouseMove(event: MouseEvent): void {
    if (!this.core.getState().isActive) return;
    this.updateMousePosition(event);
  }

  private onMouseUp(event: MouseEvent): void {
    if (!this.core.getState().isActive) return;
    this.isMouseDown = false;
  }

  private onClick(event: MouseEvent): void {
    if (!this.core.getState().isActive) return;
    if (this.isDragging) return; // Don't process clicks during drag
    
    this.updateMousePosition(event);
    
    const state = this.core.getState();
    const tool = state.currentTool;
    
    if (tool === 'select') {
      const entityId = this.getEntityUnderMouse();
      if (entityId) {
        this.core.selectEntity(entityId, event.shiftKey);
      } else {
        this.core.clearSelection();
      }
    } else if (tool === 'place') {
      const worldPos = this.getMouseWorldPosition();
      if (worldPos) {
        const entity = this.core.createDefaultEntity(state.placementType, worldPos);
        
        // Set model path for props
        if (state.placementType === 'prop' && state.placementModelPath) {
          (entity as PropEntity).modelPath = state.placementModelPath;
        }
        
        this.core.addEntity(entity);
      }
    } else if (tool === 'delete') {
      const entityId = this.getEntityUnderMouse();
      if (entityId) {
        this.core.deleteEntity(entityId);
      }
    }
  }

  private onKeyDown(event: KeyboardEvent): void {
    if (!this.core.getState().isActive) return;
    
    // Don't capture when typing in input fields
    if (event.target instanceof HTMLInputElement || event.target instanceof HTMLTextAreaElement) {
      return;
    }
    
    switch (event.code) {
      case 'Delete':
      case 'Backspace':
        this.core.deleteSelected();
        break;
        
      case 'KeyD':
        if (event.ctrlKey) {
          event.preventDefault();
          this.core.duplicateSelected();
        }
        break;
        
      case 'KeyZ':
        if (event.ctrlKey) {
          event.preventDefault();
          if (event.shiftKey) {
            this.core.redo();
          } else {
            this.core.undo();
          }
        }
        break;
        
      case 'KeyY':
        if (event.ctrlKey) {
          event.preventDefault();
          this.core.redo();
        }
        break;
        
      case 'KeyA':
        if (event.ctrlKey) {
          event.preventDefault();
          this.core.selectAll();
        }
        break;
        
      case 'Escape':
        this.core.clearSelection();
        this.core.setTool('select');
        break;
        
      case 'KeyQ':
        this.core.setTool('select');
        break;
        
      case 'KeyW':
        this.transformControls.setMode('translate');
        break;
        
      case 'KeyE':
        this.transformControls.setMode('rotate');
        break;
        
      case 'KeyR':
        this.transformControls.setMode('scale');
        break;
        
      case 'KeyG':
        this.core.setShowGrid(!this.core.getState().showGrid);
        this.gridHelper.visible = this.core.getState().showGrid;
        break;
        
      case 'KeyH':
        this.core.setShowHelpers(!this.core.getState().showHelpers);
        break;
    }
  }

  // ===========================================================================
  // FILE IMPORT
  // ===========================================================================

  /**
   * Import OBJ file and add as prop
   */
  async importOBJ(file: File): Promise<string> {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = (e) => {
        const contents = e.target?.result as string;
        const blob = new Blob([contents], { type: 'text/plain' });
        const url = URL.createObjectURL(blob);
        
        // Create prop entity
        const entity = this.core.createDefaultEntity('prop', { x: 0, y: 0, z: 0 });
        (entity as PropEntity).modelPath = url;
        (entity as PropEntity).name = file.name.replace(/\.[^.]+$/, '');
        
        this.core.addEntity(entity);
        
        // Add to catalog
        this.core.addModelToCatalog({
          id: entity.id,
          name: file.name.replace(/\.[^.]+$/, ''),
          path: url,
          category: 'Imported'
        });
        
        resolve(entity.id);
      };
      reader.onerror = reject;
      reader.readAsText(file);
    });
  }

  /**
   * Import GLB file and add as prop
   */
  async importGLB(file: File): Promise<string> {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = (e) => {
        const contents = e.target?.result as ArrayBuffer;
        const blob = new Blob([contents], { type: 'model/gltf-binary' });
        const url = URL.createObjectURL(blob);
        
        // Create prop entity
        const entity = this.core.createDefaultEntity('prop', { x: 0, y: 0, z: 0 });
        (entity as PropEntity).modelPath = url;
        (entity as PropEntity).name = file.name.replace(/\.[^.]+$/, '');
        
        this.core.addEntity(entity);
        
        // Add to catalog
        this.core.addModelToCatalog({
          id: entity.id,
          name: file.name.replace(/\.[^.]+$/, ''),
          path: url,
          category: 'Imported'
        });
        
        resolve(entity.id);
      };
      reader.onerror = reject;
      reader.readAsArrayBuffer(file);
    });
  }

  // ===========================================================================
  // CLEANUP
  // ===========================================================================

  /**
   * Dispose of all resources
   */
  dispose(): void {
    this.disable();
    
    // Remove all meshes
    for (const mesh of this.entityMeshes.values()) {
      this.scene.remove(mesh);
    }
    this.entityMeshes.clear();
    
    for (const helper of this.helperMeshes.values()) {
      this.scene.remove(helper);
    }
    this.helperMeshes.clear();
    
    // Remove grid
    this.scene.remove(this.gridHelper);
    
    // Remove transform controls
    this.transformControls.dispose();
    this.scene.remove(this.transformControls);
    
    // Dispose orbit controls
    this.orbitControls.dispose();
    
    // Dispose geometries
    Object.values(this.helperGeometries).forEach(g => g.dispose());
  }
}
